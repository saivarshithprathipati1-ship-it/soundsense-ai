import json
import threading
import uuid
from typing import Any

import numpy as np
import tensorflow as tf
from sklearn.utils.class_weight import compute_class_weight

from app.config import CATEGORIES, MODELS_DIR
from app.database import db_session, get_all_settings, log_activity, utc_now
from app.services.cnn_model import build_sound_cnn, prepare_dataset_tensors
from app.services.evaluator import evaluate_model_on_records

_train_lock = threading.Lock()
_active_run_id: str | None = None
_cancel_requested = False


def is_training_active() -> bool:
    return _active_run_id is not None


def request_cancel_training(run_id: str) -> bool:
    global _cancel_requested
    if _active_run_id == run_id:
        _cancel_requested = True
        return True
    return False


def _next_model_version(conn) -> str:
    rows = conn.execute("SELECT version FROM models").fetchall()
    max_minor = 0
    for r in rows:
        ver = str(r["version"]).lstrip("v")
        parts = ver.split(".")
        if len(parts) >= 2 and parts[0] == "1" and parts[1].isdigit():
            max_minor = max(max_minor, int(parts[1]) + 1)
    if not rows:
        return "v1.0.0"
    candidate = f"v1.{max_minor}.0"
    existing = {r["version"] for r in rows}
    while candidate in existing:
        max_minor += 1
        candidate = f"v1.{max_minor}.0"
    return candidate


class _LiveProgressCallback(tf.keras.callbacks.Callback):
    def __init__(self, run_id: str, total_epochs: int):
        super().__init__()
        self.run_id = run_id
        self.total_epochs = total_epochs
        self.history_points: list[dict[str, Any]] = []

    def on_epoch_end(self, epoch: int, logs: dict[str, Any] | None = None) -> None:
        global _cancel_requested
        logs = logs or {}
        point = {
            "epoch": epoch + 1,
            "loss": round(float(logs.get("loss", 0.0)), 4),
            "accuracy": round(float(logs.get("accuracy", 0.0)), 4),
            "val_loss": round(float(logs.get("val_loss", 0.0)), 4),
            "val_accuracy": round(float(logs.get("val_accuracy", 0.0)), 4),
        }
        self.history_points.append(point)
        with db_session() as conn:
            conn.execute(
                """
                UPDATE training_runs
                SET current_epoch = ?, history_json = ?,
                    final_loss = ?, final_accuracy = ?,
                    final_val_loss = ?, final_val_accuracy = ?
                WHERE id = ?
                """,
                (
                    epoch + 1,
                    json.dumps(self.history_points),
                    point["loss"],
                    point["accuracy"],
                    point["val_loss"],
                    point["val_accuracy"],
                    self.run_id,
                ),
            )
        if _cancel_requested:
            self.model.stop_training = True


def start_training_job(params: dict[str, Any]) -> dict[str, Any]:
    global _active_run_id, _cancel_requested

    with _train_lock:
        if _active_run_id is not None:
            raise RuntimeError(f"Training run {_active_run_id} is already in progress.")

        with db_session() as conn:
            settings = get_all_settings(conn)
            valid_rows = conn.execute(
                "SELECT * FROM recordings WHERE validation_status != 'invalid'"
            ).fetchall()
            valid_recs = [dict(r) for r in valid_rows]

            # Quick pre-check before spawning thread so immediate errors return 400 cleanly
            counts = {cat: 0 for cat in CATEGORIES}
            for r in valid_recs:
                if r["category"] in counts:
                    counts[r["category"]] += 1
            missing = [c for c, cnt in counts.items() if cnt == 0]
            low = [c for c, cnt in counts.items() if cnt < 2]
            if missing:
                raise ValueError(
                    f"Missing valid recordings for: {', '.join(missing)}. At least 2 valid recordings per category are required."
                )
            if low:
                raise ValueError(
                    f"Need at least 2 valid recordings per category. Currently low: {', '.join(low)}."
                )

            run_id = f"trn_{uuid.uuid4().hex[:10]}"
            version = _next_model_version(conn)
            started_at = utc_now()

            cfg_snapshot = {
                "sample_rate": settings["sample_rate"],
                "clip_duration_sec": settings["clip_duration_sec"],
                "n_mels": settings["n_mels"],
                "n_fft": settings["n_fft"],
                "hop_length": settings["hop_length"],
                "use_augmentation": bool(params.get("use_augmentation", True)),
                "validation_split": float(params.get("validation_split", 0.2)),
                "test_split": float(params.get("test_split", 0.15)),
            }

            conn.execute(
                """
                INSERT INTO training_runs (
                    id, status, model_version, started_at, epochs_requested, current_epoch,
                    batch_size, learning_rate, dataset_count, class_counts_json, config_json
                ) VALUES (?, 'preparing', ?, ?, ?, 0, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    version,
                    started_at,
                    int(params["epochs"]),
                    int(params["batch_size"]),
                    float(params["learning_rate"]),
                    len(valid_recs),
                    json.dumps(counts),
                    json.dumps(cfg_snapshot),
                ),
            )
            log_activity(
                conn,
                "training_started",
                f"Started training {version}",
                f"Training on {len(valid_recs)} recordings for {params['epochs']} epochs.",
                "info",
            )

        _active_run_id = run_id
        _cancel_requested = False

        thread = threading.Thread(
            target=_run_training_worker,
            args=(run_id, version, params, cfg_snapshot),
            daemon=True,
        )
        thread.start()

        with db_session() as conn:
            row = conn.execute("SELECT * FROM training_runs WHERE id = ?", (run_id,)).fetchone()
            return serialize_training_run(row)


def _run_training_worker(
    run_id: str, version: str, params: dict[str, Any], cfg_snapshot: dict[str, Any]
) -> None:
    global _active_run_id, _cancel_requested
    try:
        with db_session() as conn:
            settings = get_all_settings(conn)
            merged_settings = {**settings, **cfg_snapshot}
            rows = conn.execute(
                "SELECT * FROM recordings WHERE validation_status != 'invalid'"
            ).fetchall()
            recordings = [dict(r) for r in rows]

        prepared = prepare_dataset_tensors(
            recordings=recordings,
            settings=merged_settings,
            validation_split=float(params.get("validation_split", 0.2)),
            test_split=float(params.get("test_split", 0.15)),
            use_augmentation=bool(params.get("use_augmentation", True)),
        )

        X_train = prepared["X_train"]
        y_train = prepared["y_train"]
        X_val = prepared["X_val"]
        y_val = prepared["y_val"]
        X_test = prepared["X_test"]
        y_test = prepared["y_test"]
        input_shape = prepared["input_shape"]

        with db_session() as conn:
            conn.execute(
                """
                UPDATE training_runs
                SET status = 'training',
                    train_count = ?, val_count = ?, test_count = ?,
                    class_counts_json = ?
                WHERE id = ?
                """,
                (
                    len(X_train),
                    len(X_val),
                    len(X_test),
                    json.dumps(prepared["class_counts"]),
                    run_id,
                ),
            )
            # Persist split assignments on recordings for transparent evaluation
            for r in prepared["train_recs"]:
                conn.execute(
                    "UPDATE recordings SET split_group = 'train' WHERE id = ?", (r["id"],)
                )
            for r in prepared["val_recs"]:
                conn.execute(
                    "UPDATE recordings SET split_group = 'val' WHERE id = ?", (r["id"],)
                )
            for r in prepared["test_recs"]:
                conn.execute(
                    "UPDATE recordings SET split_group = 'test' WHERE id = ?", (r["id"],)
                )

        tf.keras.backend.clear_session()
        model = build_sound_cnn(
            input_shape=input_shape,
            num_classes=len(CATEGORIES),
            learning_rate=float(params["learning_rate"]),
        )

        MODELS_DIR.mkdir(parents=True, exist_ok=True)
        model_path = MODELS_DIR / f"{version}.keras"

        callbacks = [
            _LiveProgressCallback(run_id, int(params["epochs"])),
            tf.keras.callbacks.ReduceLROnPlateau(
                monitor="val_loss", factor=0.5, patience=3, min_lr=1e-5, verbose=0
            ),
            tf.keras.callbacks.ModelCheckpoint(
                filepath=str(model_path),
                monitor="val_accuracy",
                save_best_only=True,
                mode="max",
                verbose=0,
            ),
        ]

        unique_classes = np.unique(y_train)
        weights_arr = compute_class_weight(
            class_weight="balanced", classes=unique_classes, y=y_train
        )
        class_weight_dict = {
            int(cls): float(w) for cls, w in zip(unique_classes, weights_arr)
        }

        batch_size = min(int(params["batch_size"]), max(1, len(X_train)))
        model.fit(
            X_train,
            y_train,
            validation_data=(X_val, y_val),
            epochs=int(params["epochs"]),
            batch_size=batch_size,
            class_weight=class_weight_dict,
            shuffle=True,
            callbacks=callbacks,
            verbose=0,
        )

        if not model_path.exists():
            model.save(str(model_path))

        best_model = tf.keras.models.load_model(str(model_path))
        train_loss, train_acc = best_model.evaluate(X_train, y_train, verbose=0)
        val_loss, val_acc = best_model.evaluate(X_val, y_val, verbose=0)
        test_acc = None
        if len(X_test) > 0:
            _, t_acc = best_model.evaluate(X_test, y_test, verbose=0)
            test_acc = round(float(t_acc), 4)

        with db_session() as conn:
            final_status = "cancelled" if _cancel_requested else "completed"
            conn.execute(
                """
                UPDATE training_runs
                SET status = ?, completed_at = ?,
                    final_accuracy = ?, final_val_accuracy = ?,
                    final_loss = ?, final_val_loss = ?
                WHERE id = ?
                """,
                (
                    final_status,
                    utc_now(),
                    round(float(train_acc), 4),
                    round(float(val_acc), 4),
                    round(float(train_loss), 4),
                    round(float(val_loss), 4),
                    run_id,
                ),
            )

            # Register model version
            active_exists = conn.execute(
                "SELECT 1 FROM models WHERE is_active = 1"
            ).fetchone()
            should_activate = 0 if active_exists else 1

            model_id = f"mdl_{uuid.uuid4().hex[:10]}"
            conn.execute(
                """
                INSERT INTO models (
                    id, version, name, training_run_id, file_path, created_at,
                    architecture, categories_json, input_shape_json,
                    train_accuracy, val_accuracy, test_accuracy, f1_score,
                    is_active, status, notes, config_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    model_id,
                    version,
                    params.get("model_name") or "SoundSense CNN",
                    run_id,
                    str(model_path),
                    utc_now(),
                    "2D Log-Mel CNN (Conv24-48-96 + GAP + Dense64)",
                    json.dumps(list(CATEGORIES)),
                    json.dumps(list(input_shape)),
                    round(float(train_acc), 4),
                    round(float(val_acc), 4),
                    test_acc,
                    None,
                    should_activate,
                    "deployed" if should_activate else "ready",
                    params.get("notes") or "",
                    json.dumps(cfg_snapshot),
                ),
            )

            model_row = dict(
                conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone()
            )
            # Run initial evaluation on test_split (or valid_only if no test split)
            eval_split = "test_split" if len(X_test) > 0 else "valid_only"
            evaluate_model_on_records(
                conn, model_row, dataset_split=eval_split, loaded_model=best_model
            )

            log_activity(
                conn,
                "training_completed",
                f"Training {final_status}: {version}",
                f"Val accuracy {float(val_acc) * 100:.1f}%"
                + (" (auto-deployed as active model)" if should_activate else ""),
                "success" if final_status == "completed" else "warning",
            )
    except Exception as exc:
        with db_session() as conn:
            conn.execute(
                """
                UPDATE training_runs
                SET status = 'failed', completed_at = ?, error_message = ?
                WHERE id = ?
                """,
                (utc_now(), str(exc), run_id),
            )
            log_activity(
                conn,
                "training_failed",
                f"Training failed ({version})",
                str(exc),
                "error",
            )
    finally:
        _active_run_id = None
        _cancel_requested = False


def serialize_training_run(row: Any) -> dict[str, Any]:
    item = dict(row)
    for json_field, target_field, default in (
        ("class_counts_json", "class_counts", {}),
        ("history_json", "history", []),
        ("config_json", "config", {}),
    ):
        try:
            item[target_field] = json.loads(item.pop(json_field) or json.dumps(default))
        except Exception:
            item[target_field] = default
    return item
