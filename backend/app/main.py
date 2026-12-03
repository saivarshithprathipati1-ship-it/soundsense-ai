import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response

from app.config import CATEGORIES, DEFAULT_SETTINGS, ensure_storage_dirs
from app.database import (
    db_session,
    export_metadata_json,
    get_all_settings,
    init_db,
    log_activity,
    update_settings,
    utc_now,
)
from app.schemas import (
    EvaluationRequest,
    ModelDeployRequest,
    PredictionFeedbackRequest,
    RecordingUpdate,
    SettingsUpdate,
    TrainingRequest,
)
from app.services.audio_processor import extract_waveform_preview
from app.services.dataset_manager import (
    delete_recording,
    import_compatible_metadata_json,
    save_new_recording,
    serialize_recording,
    update_recording_label,
)
from app.services.evaluator import evaluate_model_on_records
from app.services.predictor import clear_model_cache, predict_audio_bytes
from app.services.trainer import (
    is_training_active,
    request_cancel_training,
    serialize_training_run,
    start_training_job,
)
from app.services.validation_engine import (
    cleanup_invalid_recordings,
    run_full_dataset_validation,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_storage_dirs()
    init_db()
    with db_session() as conn:
        import_compatible_metadata_json(conn)
    yield


app = FastAPI(
    title="SoundSense AI API",
    description="AI-powered audio classification platform (Speech, Music, Alarm)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _serialize_model(row: Any) -> dict[str, Any]:
    item = dict(row)
    item["is_active"] = bool(item.get("is_active"))
    for jf, tf_name, default in (
        ("categories_json", "categories", list(CATEGORIES)),
        ("input_shape_json", "input_shape", []),
        ("config_json", "config", {}),
    ):
        try:
            item[tf_name] = json.loads(item.pop(jf) or json.dumps(default))
        except Exception:
            item[tf_name] = default
    return item


def _serialize_evaluation(row: Any) -> dict[str, Any]:
    item = dict(row)
    for jf, tf_name, default in (
        ("per_class_json", "per_class", {}),
        ("confusion_matrix_json", "confusion_matrix", []),
        ("misclassified_json", "misclassified", []),
    ):
        try:
            item[tf_name] = json.loads(item.pop(jf) or json.dumps(default))
        except Exception:
            item[tf_name] = default
    item["categories"] = list(CATEGORIES)
    item["plot_url"] = f"/api/evaluations/{item['id']}/plot" if item.get("plot_path") else None
    return item


def _serialize_prediction(row: Any) -> dict[str, Any]:
    item = dict(row)
    try:
        item["probabilities"] = json.loads(item.pop("probabilities_json") or "{}")
    except Exception:
        item["probabilities"] = {}
    item["has_audio"] = bool(item.get("audio_path") and Path(item["audio_path"]).exists())
    return item


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "SoundSense AI",
        "categories": list(CATEGORIES),
        "training_active": is_training_active(),
        "timestamp": utc_now(),
    }


@app.get("/api/overview")
def get_overview() -> dict[str, Any]:
    with db_session() as conn:
        total_recordings = conn.execute("SELECT COUNT(*) FROM recordings").fetchone()[0]
        cat_rows = conn.execute(
            "SELECT category, COUNT(*) as cnt FROM recordings GROUP BY category"
        ).fetchall()
        category_counts = {c: 0 for c in CATEGORIES}
        for r in cat_rows:
            if r["category"] in category_counts:
                category_counts[r["category"]] = int(r["cnt"])

        val_rows = conn.execute(
            "SELECT validation_status, COUNT(*) as cnt FROM recordings GROUP BY validation_status"
        ).fetchall()
        validation_counts = {"valid": 0, "warning": 0, "invalid": 0, "pending": 0}
        for r in val_rows:
            if r["validation_status"] in validation_counts:
                validation_counts[r["validation_status"]] = int(r["cnt"])

        latest_val_row = conn.execute(
            "SELECT * FROM validation_runs ORDER BY run_at DESC LIMIT 1"
        ).fetchone()
        latest_validation = None
        if latest_val_row:
            latest_validation = dict(latest_val_row)
            try:
                latest_validation["summary"] = json.loads(
                    latest_validation.pop("summary_json") or "{}"
                )
            except Exception:
                latest_validation["summary"] = {}

        active_model_row = conn.execute(
            "SELECT * FROM models WHERE is_active = 1 ORDER BY created_at DESC LIMIT 1"
        ).fetchone()
        active_model = _serialize_model(active_model_row) if active_model_row else None

        latest_training_row = conn.execute(
            "SELECT * FROM training_runs ORDER BY started_at DESC LIMIT 1"
        ).fetchone()
        latest_training = (
            serialize_training_run(latest_training_row) if latest_training_row else None
        )

        latest_eval_row = conn.execute(
            "SELECT * FROM evaluations ORDER BY evaluated_at DESC LIMIT 1"
        ).fetchone()
        latest_evaluation = (
            _serialize_evaluation(latest_eval_row) if latest_eval_row else None
        )

        prediction_count = conn.execute("SELECT COUNT(*) FROM predictions").fetchone()[0]
        pred_cat_rows = conn.execute(
            "SELECT predicted_category, COUNT(*) as cnt FROM predictions GROUP BY predicted_category"
        ).fetchall()
        prediction_distribution = {c: 0 for c in CATEGORIES}
        for r in pred_cat_rows:
            if r["predicted_category"] in prediction_distribution:
                prediction_distribution[r["predicted_category"]] = int(r["cnt"])

        # Model accuracy history across models/runs
        model_history_rows = conn.execute(
            """
            SELECT version, train_accuracy, val_accuracy, test_accuracy, f1_score, created_at
            FROM models
            ORDER BY created_at ASC
            """
        ).fetchall()
        model_accuracy_history = [dict(r) for r in model_history_rows]

        # Recent predictions for timeline
        recent_preds = conn.execute(
            """
            SELECT id, filename, predicted_category, confidence, source, created_at, inference_time_ms
            FROM predictions
            ORDER BY created_at DESC
            LIMIT 20
            """
        ).fetchall()

        # Dataset split distribution
        split_rows = conn.execute(
            "SELECT split_group, COUNT(*) as cnt FROM recordings GROUP BY split_group"
        ).fetchall()
        split_distribution = {r["split_group"]: int(r["cnt"]) for r in split_rows}

        # Source distribution
        source_rows = conn.execute(
            "SELECT source, COUNT(*) as cnt FROM recordings GROUP BY source"
        ).fetchall()
        source_distribution = {r["source"]: int(r["cnt"]) for r in source_rows}

        # Recent activity
        activity_rows = conn.execute(
            "SELECT * FROM activity_logs ORDER BY id DESC LIMIT 15"
        ).fetchall()

        return {
            "total_recordings": int(total_recordings),
            "speech_recordings": category_counts["Speech"],
            "music_recordings": category_counts["Music"],
            "alarm_recordings": category_counts["Alarm"],
            "category_counts": category_counts,
            "validation_counts": validation_counts,
            "latest_validation": latest_validation,
            "active_model": active_model,
            "latest_training": latest_training,
            "latest_evaluation": latest_evaluation,
            "prediction_count": int(prediction_count),
            "prediction_distribution": prediction_distribution,
            "model_accuracy_history": model_accuracy_history,
            "prediction_history": [dict(r) for r in recent_preds],
            "split_distribution": split_distribution,
            "source_distribution": source_distribution,
            "recent_activity": [dict(r) for r in activity_rows],
        }


# ---------------- DATA COLLECTION & RECORDINGS ---------------- #


@app.get("/api/recordings")
def list_recordings(
    search: str = Query(default=""),
    category: str = Query(default="all"),
    validation_status: str = Query(default="all"),
    source: str = Query(default="all"),
) -> dict[str, Any]:
    with db_session() as conn:
        query = "SELECT * FROM recordings WHERE 1=1"
        params: list[Any] = []
        if search.strip():
            query += " AND (LOWER(filename) LIKE ? OR LOWER(id) LIKE ?)"
            q = f"%{search.strip().lower()}%"
            params.extend([q, q])
        if category != "all":
            query += " AND category = ?"
            params.append(category)
        if validation_status != "all":
            query += " AND validation_status = ?"
            params.append(validation_status)
        if source != "all":
            query += " AND source = ?"
            params.append(source)

        query += " ORDER BY upload_timestamp DESC"
        rows = conn.execute(query, params).fetchall()
        items = [serialize_recording(r) for r in rows]

        return {
            "recordings": items,
            "total": len(items),
        }


@app.post("/api/recordings/upload")
async def upload_recordings(
    files: list[UploadFile] = File(...),
    category: str = Form(...),
    source: str = Form(default="upload"),
) -> dict[str, Any]:
    if category not in CATEGORIES:
        raise HTTPException(
            status_code=400, detail=f"Category must be one of {list(CATEGORIES)}"
        )
    if not files:
        raise HTTPException(status_code=400, detail="No files provided.")

    saved: list[dict[str, Any]] = []
    with db_session() as conn:
        for f in files:
            raw = await f.read()
            rec = save_new_recording(
                conn,
                raw_bytes=raw,
                original_filename=f.filename or "recording.wav",
                category=category,
                source=source,
            )
            saved.append(rec)

    return {"uploaded": saved, "count": len(saved)}


@app.get("/api/recordings/{recording_id}")
def get_recording_details(recording_id: str) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM recordings WHERE id = ?", (recording_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Recording not found.")
        item = serialize_recording(row)
        history_rows = conn.execute(
            "SELECT * FROM label_history WHERE recording_id = ? ORDER BY id DESC",
            (recording_id,),
        ).fetchall()
        item["label_history"] = [dict(h) for h in history_rows]
        item["waveform"] = extract_waveform_preview(Path(item["file_path"]), num_points=120)
        return item


@app.get("/api/recordings/{recording_id}/audio")
def stream_recording_audio(recording_id: str):
    with db_session() as conn:
        row = conn.execute(
            "SELECT file_path, filename FROM recordings WHERE id = ?", (recording_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Recording not found.")
        fpath = Path(row["file_path"])
        if not fpath.exists():
            raise HTTPException(status_code=404, detail="Audio file missing on disk.")
        return FileResponse(str(fpath), filename=row["filename"])


@app.patch("/api/recordings/{recording_id}")
def patch_recording_label(recording_id: str, body: RecordingUpdate) -> dict[str, Any]:
    with db_session() as conn:
        updated = update_recording_label(
            conn, recording_id, body.category, body.reason
        )
        if not updated:
            raise HTTPException(status_code=404, detail="Recording not found.")
        return updated


@app.delete("/api/recordings/{recording_id}")
def remove_recording(recording_id: str) -> dict[str, Any]:
    with db_session() as conn:
        deleted = delete_recording(conn, recording_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Recording not found.")
        return {"deleted": True, "id": recording_id}


@app.post("/api/recordings/export-json")
def sync_metadata_json() -> dict[str, Any]:
    with db_session() as conn:
        export_metadata_json(conn)
        return {"status": "exported"}


@app.post("/api/recordings/import-json")
def import_metadata_json() -> dict[str, Any]:
    with db_session() as conn:
        result = import_compatible_metadata_json(conn)
        return result


# ---------------- DATASET VALIDATION ---------------- #


@app.post("/api/validation/run")
def trigger_validation() -> dict[str, Any]:
    with db_session() as conn:
        return run_full_dataset_validation(conn)


@app.post("/api/validation/cleanup-invalid")
def cleanup_invalid() -> dict[str, Any]:
    with db_session() as conn:
        return cleanup_invalid_recordings(conn)


@app.get("/api/validation/latest")
def get_latest_validation() -> dict[str, Any]:
    with db_session() as conn:
        run_row = conn.execute(
            "SELECT * FROM validation_runs ORDER BY run_at DESC LIMIT 1"
        ).fetchone()
        if not run_row:
            return {"latest": None, "history": []}

        run_dict = dict(run_row)
        try:
            run_dict["summary"] = json.loads(run_dict.pop("summary_json") or "{}")
        except Exception:
            run_dict["summary"] = {}

        issues_rows = conn.execute(
            "SELECT * FROM validation_issues WHERE validation_run_id = ? ORDER BY id ASC",
            (run_dict["id"],),
        ).fetchall()
        run_dict["issues"] = [dict(i) for i in issues_rows]

        history_rows = conn.execute(
            "SELECT id, run_at, total_checked, valid_count, warning_count, invalid_count, duplicate_file_count, duplicate_audio_count FROM validation_runs ORDER BY run_at DESC LIMIT 10"
        ).fetchall()

        return {"latest": run_dict, "history": [dict(h) for h in history_rows]}


# ---------------- MODEL TRAINING ---------------- #


@app.post("/api/training/start")
def start_training(body: TrainingRequest) -> dict[str, Any]:
    try:
        return start_training_job(body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@app.get("/api/training/runs")
def list_training_runs() -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM training_runs ORDER BY started_at DESC"
        ).fetchall()
        return {
            "runs": [serialize_training_run(r) for r in rows],
            "training_active": is_training_active(),
        }


@app.get("/api/training/runs/{run_id}")
def get_training_run(run_id: str) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM training_runs WHERE id = ?", (run_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Training run not found.")
        return serialize_training_run(row)


@app.post("/api/training/runs/{run_id}/cancel")
def cancel_training_run(run_id: str) -> dict[str, Any]:
    cancelled = request_cancel_training(run_id)
    if not cancelled:
        raise HTTPException(
            status_code=400, detail="Training run is not currently active."
        )
    return {"cancel_requested": True, "run_id": run_id}


# ---------------- MODEL EVALUATION ---------------- #


@app.get("/api/evaluations")
def list_evaluations() -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM evaluations ORDER BY evaluated_at DESC"
        ).fetchall()
        return {"evaluations": [_serialize_evaluation(r) for r in rows]}


@app.post("/api/evaluations/run")
def run_evaluation(body: EvaluationRequest) -> dict[str, Any]:
    with db_session() as conn:
        model_row = conn.execute(
            "SELECT * FROM models WHERE id = ?", (body.model_id,)
        ).fetchone()
        if not model_row:
            raise HTTPException(status_code=404, detail="Model version not found.")
        try:
            return evaluate_model_on_records(
                conn, dict(model_row), dataset_split=body.dataset_split
            )
        except (ValueError, FileNotFoundError) as exc:
            raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/evaluations/{eval_id}/plot")
def get_evaluation_plot(eval_id: str):
    with db_session() as conn:
        row = conn.execute(
            "SELECT plot_path FROM evaluations WHERE id = ?", (eval_id,)
        ).fetchone()
        if not row or not row["plot_path"]:
            raise HTTPException(status_code=404, detail="Evaluation plot not found.")
        p = Path(row["plot_path"])
        if not p.exists():
            raise HTTPException(status_code=404, detail="Plot file missing on disk.")
        return FileResponse(str(p), media_type="image/png")


# ---------------- MODELS, DEPLOYMENT & HISTORY ---------------- #


@app.get("/api/models")
def list_models() -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM models ORDER BY created_at DESC"
        ).fetchall()
        models = [_serialize_model(r) for r in rows]
        active = next((m for m in models if m["is_active"]), None)
        return {"models": models, "active_model": active}


@app.post("/api/models/{model_id}/deploy")
def deploy_model(model_id: str, body: ModelDeployRequest | None = None) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Model not found.")
        if not Path(row["file_path"]).exists():
            raise HTTPException(status_code=400, detail="Model file missing on disk.")

        conn.execute(
            "UPDATE models SET is_active = 0, status = CASE WHEN status = 'deployed' THEN 'ready' ELSE status END"
        )
        conn.execute(
            "UPDATE models SET is_active = 1, status = 'deployed' WHERE id = ?",
            (model_id,),
        )
        if body and body.notes is not None:
            conn.execute(
                "UPDATE models SET notes = ? WHERE id = ?", (body.notes, model_id)
            )

        clear_model_cache()
        log_activity(
            conn,
            "deployment",
            f"Deployed model {row['version']}",
            f"Model {row['name']} ({row['version']}) is now the active inference endpoint.",
            "success",
        )
        updated = conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone()
        return _serialize_model(updated)


@app.post("/api/models/{model_id}/archive")
def archive_model(model_id: str) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Model not found.")
        if row["is_active"]:
            raise HTTPException(
                status_code=400, detail="Cannot archive the currently active deployed model."
            )
        conn.execute(
            "UPDATE models SET status = 'archived' WHERE id = ?", (model_id,)
        )
        log_activity(
            conn,
            "model_archive",
            f"Archived model {row['version']}",
            f"Moved {row['version']} to archived state.",
            "info",
        )
        updated = conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone()
        return _serialize_model(updated)


@app.delete("/api/models/{model_id}")
def delete_model(model_id: str) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Model not found.")
        if row["is_active"]:
            raise HTTPException(
                status_code=400, detail="Deploy another model before deleting the active model."
            )
        fpath = Path(row["file_path"])
        conn.execute("DELETE FROM models WHERE id = ?", (model_id,))
        if fpath.exists():
            try:
                fpath.unlink()
            except Exception:
                pass
        log_activity(
            conn,
            "model_deleted",
            f"Deleted model {row['version']}",
            f"Removed model version {row['version']} from local storage.",
            "warning",
        )
        return {"deleted": True, "id": model_id}


# ---------------- LIVE RECOGNITION & PREDICTIONS ---------------- #


@app.post("/api/predictions/classify")
async def classify_audio(
    file: UploadFile = File(...),
    source: str = Form(default="upload"),
    model_id: str | None = Form(default=None),
) -> dict[str, Any]:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded audio is empty.")
    with db_session() as conn:
        try:
            return predict_audio_bytes(
                conn,
                raw_bytes=raw,
                filename=file.filename or "live_audio.wav",
                source=source,
                model_id=model_id,
            )
        except RuntimeError as exc:
            raise HTTPException(status_code=409, detail=str(exc))
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Classification failed: {exc}")


@app.get("/api/predictions")
def list_predictions(limit: int = Query(default=50, ge=1, le=500)) -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM predictions ORDER BY created_at DESC LIMIT ?", (limit,)
        ).fetchall()
        return {"predictions": [_serialize_prediction(r) for r in rows]}


@app.get("/api/predictions/{pred_id}/audio")
def stream_prediction_audio(pred_id: str):
    with db_session() as conn:
        row = conn.execute(
            "SELECT audio_path, filename FROM predictions WHERE id = ?", (pred_id,)
        ).fetchone()
        if not row or not row["audio_path"]:
            raise HTTPException(status_code=404, detail="Prediction audio not found.")
        p = Path(row["audio_path"])
        if not p.exists():
            raise HTTPException(status_code=404, detail="Prediction audio missing on disk.")
        return FileResponse(str(p), filename=row["filename"] or f"{pred_id}.wav")


# ---------------- CONTINUOUS LEARNING ---------------- #


@app.get("/api/continuous-learning/queue")
def get_continuous_learning_queue() -> dict[str, Any]:
    with db_session() as conn:
        settings = get_all_settings(conn)
        threshold = float(settings.get("confidence_threshold", 0.65))
        rows = conn.execute(
            "SELECT * FROM predictions ORDER BY created_at DESC LIMIT 200"
        ).fetchall()
        preds = [_serialize_prediction(r) for r in rows]

        pending_review = [
            p
            for p in preds
            if p["feedback_status"] == "none" and p["has_audio"]
        ]
        low_confidence = [
            p
            for p in pending_review
            if p["confidence"] < threshold
        ]
        reviewed = [p for p in preds if p["feedback_status"] != "none"]

        return {
            "confidence_threshold": threshold,
            "pending_review": pending_review,
            "low_confidence": low_confidence,
            "reviewed": reviewed,
            "stats": {
                "total_predictions": len(preds),
                "pending_count": len(pending_review),
                "low_confidence_count": len(low_confidence),
                "confirmed_count": sum(1 for p in reviewed if p["feedback_status"] == "confirmed"),
                "corrected_count": sum(1 for p in reviewed if p["feedback_status"] == "corrected"),
            },
        }


@app.post("/api/predictions/{pred_id}/feedback")
def submit_prediction_feedback(
    pred_id: str, body: PredictionFeedbackRequest
) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM predictions WHERE id = ?", (pred_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Prediction not found.")

        if body.action == "correct":
            if not body.corrected_category:
                raise HTTPException(
                    status_code=400,
                    detail="corrected_category is required when action is 'correct'.",
                )
            target_category = body.corrected_category
            feedback_status = "corrected"
        else:
            target_category = row["predicted_category"]
            feedback_status = "confirmed"

        conn.execute(
            """
            UPDATE predictions
            SET feedback_status = ?, corrected_category = ?
            WHERE id = ?
            """,
            (feedback_status, target_category, pred_id),
        )

        promoted_recording = None
        if body.add_to_dataset and row["audio_path"]:
            p = Path(row["audio_path"])
            if p.exists() and p.is_file():
                promoted_recording = save_new_recording(
                    conn,
                    raw_bytes=p.read_bytes(),
                    original_filename=row["filename"] or f"{pred_id}.wav",
                    category=target_category,
                    source="continuous_learning",
                )

        log_activity(
            conn,
            "continuous_learning",
            f"Feedback ({feedback_status}): {target_category}",
            f"Prediction {pred_id} labeled as {target_category}"
            + (
                f" and added to dataset ({promoted_recording['id']})."
                if promoted_recording
                else "."
            ),
            "success",
        )

        updated = conn.execute(
            "SELECT * FROM predictions WHERE id = ?", (pred_id,)
        ).fetchone()
        return {
            "prediction": _serialize_prediction(updated),
            "promoted_recording": promoted_recording,
        }


# ---------------- SETTINGS ---------------- #


@app.get("/api/settings")
def read_settings() -> dict[str, Any]:
    with db_session() as conn:
        return {
            "settings": get_all_settings(conn),
            "defaults": DEFAULT_SETTINGS,
        }


@app.put("/api/settings")
def write_settings(body: SettingsUpdate) -> dict[str, Any]:
    with db_session() as conn:
        updated = update_settings(conn, body.settings)
        log_activity(
            conn,
            "settings",
            "Updated platform settings",
            "Updated audio preprocessing, validation, or training hyperparameters.",
            "info",
        )
        return {"settings": updated}


@app.post("/api/settings/reset")
def reset_settings() -> dict[str, Any]:
    with db_session() as conn:
        updated = update_settings(conn, DEFAULT_SETTINGS)
        log_activity(
            conn,
            "settings",
            "Reset settings to defaults",
            "Restored default audio, validation, and CNN training settings.",
            "warning",
        )
        return {"settings": updated}
