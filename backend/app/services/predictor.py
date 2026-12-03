import json
import threading
import time
import uuid
from pathlib import Path
from typing import Any

import numpy as np
import tensorflow as tf

from app.config import CATEGORIES, PREDICTION_AUDIO_DIR
from app.database import get_all_settings, log_activity, utc_now
from app.services.audio_processor import (
    decode_audio_file,
    extract_waveform_preview,
    extract_windowed_spectrograms,
)

_model_lock = threading.Lock()
_cached_model_id: str | None = None
_cached_model: tf.keras.Model | None = None


def clear_model_cache() -> None:
    global _cached_model_id, _cached_model
    with _model_lock:
        _cached_model_id = None
        _cached_model = None


def get_loaded_model(model_row: dict[str, Any]) -> tf.keras.Model:
    global _cached_model_id, _cached_model
    with _model_lock:
        if _cached_model is not None and _cached_model_id == model_row["id"]:
            return _cached_model
        model_path = Path(model_row["file_path"])
        if not model_path.exists():
            raise FileNotFoundError(f"Model file not found at {model_path}")
        _cached_model = tf.keras.models.load_model(str(model_path))
        _cached_model_id = model_row["id"]
        return _cached_model


def get_active_model_row(conn) -> dict[str, Any] | None:
    row = conn.execute(
        "SELECT * FROM models WHERE is_active = 1 ORDER BY created_at DESC LIMIT 1"
    ).fetchone()
    return dict(row) if row else None


def predict_audio_bytes(
    conn,
    raw_bytes: bytes,
    filename: str,
    source: str = "upload",
    model_id: str | None = None,
    recording_id: str | None = None,
    save_audio_copy: bool = True,
) -> dict[str, Any]:
    if model_id:
        row = conn.execute("SELECT * FROM models WHERE id = ?", (model_id,)).fetchone()
        model_row = dict(row) if row else None
    else:
        model_row = get_active_model_row(conn)

    if not model_row:
        raise RuntimeError(
            "No deployed model is currently active. Please train and deploy a model first."
        )

    settings = get_all_settings(conn)
    try:
        model_cfg = json.loads(model_row.get("config_json") or "{}")
    except Exception:
        model_cfg = {}
    pred_settings = {**settings, **model_cfg}

    PREDICTION_AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    pred_id = f"pred_{uuid.uuid4().hex[:12]}"
    ext = Path(filename).suffix.lower() or ".wav"
    audio_path = PREDICTION_AUDIO_DIR / f"{pred_id}{ext}"
    audio_path.write_bytes(raw_bytes)

    try:
        t0 = time.perf_counter()
        target_sr = int(pred_settings.get("sample_rate", 22050))
        waveform, sr, native_sr, native_channels = decode_audio_file(
            audio_path, target_sr=target_sr
        )
        if waveform.size == 0:
            raise ValueError("Decoded audio contains 0 samples.")

        duration = round(float(len(waveform) / sr), 3)
        specs = extract_windowed_spectrograms(
            waveform=waveform, sr=sr, settings=pred_settings, max_windows=3
        )
        batch = np.array(specs, dtype=np.float32)

        model = get_loaded_model(model_row)
        probs_batch = model.predict(batch, verbose=0)
        probs_arr = np.mean(probs_batch, axis=0)
        inference_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        probabilities = {
            cat: round(float(probs_arr[idx]), 4) for idx, cat in enumerate(CATEGORIES)
        }
        best_idx = int(np.argmax(probs_arr))
        predicted_category = CATEGORIES[best_idx]
        confidence = round(float(probs_arr[best_idx]), 4)
        waveform_preview = extract_waveform_preview(audio_path, num_points=100)

        if not save_audio_copy and not settings.get("save_live_predictions", True):
            stored_audio = ""
            if audio_path.exists():
                audio_path.unlink()
        else:
            stored_audio = str(audio_path)

        created_at = utc_now()
        conn.execute(
            """
            INSERT INTO predictions (
                id, model_id, model_version, recording_id, filename, source,
                predicted_category, confidence, probabilities_json,
                inference_time_ms, created_at, feedback_status, audio_path
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', ?)
            """,
            (
                pred_id,
                model_row["id"],
                model_row["version"],
                recording_id,
                filename,
                source,
                predicted_category,
                confidence,
                json.dumps(probabilities),
                inference_ms,
                created_at,
                stored_audio,
            ),
        )

        log_activity(
            conn,
            "prediction",
            f"Predicted {predicted_category} ({confidence * 100:.1f}%)",
            f"Source: {source} | File: {filename} | Model: {model_row['version']}",
            "info",
        )

        threshold = float(settings.get("confidence_threshold", 0.65))
        return {
            "id": pred_id,
            "model_id": model_row["id"],
            "model_version": model_row["version"],
            "filename": filename,
            "source": source,
            "predicted_category": predicted_category,
            "confidence": confidence,
            "low_confidence": confidence < threshold,
            "confidence_threshold": threshold,
            "probabilities": probabilities,
            "inference_time_ms": inference_ms,
            "duration": duration,
            "sample_rate": native_sr or sr,
            "channels": native_channels or 1,
            "waveform": waveform_preview,
            "created_at": created_at,
            "feedback_status": "none",
            "has_audio": bool(stored_audio),
        }
    except Exception:
        if audio_path.exists():
            try:
                audio_path.unlink()
            except Exception:
                pass
        raise
