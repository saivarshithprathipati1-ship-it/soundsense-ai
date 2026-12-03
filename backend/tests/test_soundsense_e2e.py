import io
import time
import wave
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient


def make_wav_bytes(
    freq_hz: float = 440.0,
    duration_sec: float = 1.2,
    sample_rate: int = 16000,
    mode: str = "tone",
) -> bytes:
    t = np.linspace(0, duration_sec, int(sample_rate * duration_sec), endpoint=False)
    if mode == "speech":
        # Amplitude-modulated formant-like signal
        env = 0.5 + 0.5 * np.sin(2 * np.pi * 4.0 * t)
        sig = 0.45 * env * (np.sin(2 * np.pi * 180 * t) + 0.5 * np.sin(2 * np.pi * 540 * t))
    elif mode == "music":
        # Rich harmonic major triad
        sig = 0.3 * (
            np.sin(2 * np.pi * 261.63 * t)
            + np.sin(2 * np.pi * 329.63 * t)
            + np.sin(2 * np.pi * 392.00 * t)
        )
    elif mode == "alarm":
        # High-frequency alternating siren
        square = np.sign(np.sin(2 * np.pi * 6.0 * t))
        f = np.where(square >= 0, 1400.0, 2100.0)
        sig = 0.65 * np.sin(2 * np.pi * f * t)
    else:
        sig = 0.5 * np.sin(2 * np.pi * freq_hz * t)

    pcm = np.clip(sig * 32767.0, -32767, 32767).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())
    return buf.getvalue()


@pytest.fixture()
def isolated_client(tmp_path: Path, monkeypatch):
    storage_dir = tmp_path / "storage"
    audio_dir = storage_dir / "audio"
    pred_dir = storage_dir / "prediction_audio"
    models_dir = storage_dir / "models"
    plots_dir = storage_dir / "plots"
    db_path = storage_dir / "soundsense.db"
    meta_path = storage_dir / "metadata.json"

    import app.config as cfg
    import app.database as db
    import app.services.dataset_manager as dm
    import app.services.evaluator as ev
    import app.services.predictor as pr
    import app.services.trainer as tr

    monkeypatch.setattr(cfg, "STORAGE_DIR", storage_dir)
    monkeypatch.setattr(cfg, "AUDIO_DIR", audio_dir)
    monkeypatch.setattr(cfg, "PREDICTION_AUDIO_DIR", pred_dir)
    monkeypatch.setattr(cfg, "MODELS_DIR", models_dir)
    monkeypatch.setattr(cfg, "PLOTS_DIR", plots_dir)
    monkeypatch.setattr(cfg, "DB_PATH", db_path)
    monkeypatch.setattr(cfg, "METADATA_JSON_PATH", meta_path)

    monkeypatch.setattr(db, "DB_PATH", db_path)
    monkeypatch.setattr(db, "METADATA_JSON_PATH", meta_path)
    monkeypatch.setattr(dm, "AUDIO_DIR", audio_dir)
    monkeypatch.setattr(dm, "METADATA_JSON_PATH", meta_path)
    monkeypatch.setattr(ev, "PLOTS_DIR", plots_dir)
    monkeypatch.setattr(pr, "PREDICTION_AUDIO_DIR", pred_dir)
    monkeypatch.setattr(tr, "MODELS_DIR", models_dir)

    pr.clear_model_cache()
    for d in (storage_dir, audio_dir, pred_dir, models_dir, plots_dir):
        d.mkdir(parents=True, exist_ok=True)
    db.init_db(db_path)

    from app.main import app

    with TestClient(app) as client:
        yield client, storage_dir


def test_empty_overview_and_settings(isolated_client):
    client, _ = isolated_client
    res = client.get("/api/overview")
    assert res.status_code == 200
    data = res.json()
    assert data["total_recordings"] == 0
    assert data["prediction_count"] == 0
    assert data["active_model"] is None

    s_res = client.get("/api/settings")
    assert s_res.status_code == 200
    assert s_res.json()["settings"]["sample_rate"] == 22050


def test_validation_engine_catches_all_error_modes(isolated_client):
    client, storage_dir = isolated_client

    # 1. Valid upload
    valid_wav = make_wav_bytes(mode="speech", duration_sec=1.1)
    r1 = client.post(
        "/api/recordings/upload",
        data={"category": "Speech", "source": "upload"},
        files=[("files", ("good_speech.wav", valid_wav, "audio/wav"))],
    )
    assert r1.status_code == 200
    rec1 = r1.json()["uploaded"][0]
    assert rec1["validation_status"] == "valid"

    # 2. Exact duplicate file with conflicting label
    r_dup = client.post(
        "/api/recordings/upload",
        data={"category": "Music", "source": "upload"},
        files=[("files", ("good_speech.wav", valid_wav, "audio/wav"))],
    )
    assert r_dup.status_code == 200
    rec_dup = r_dup.json()["uploaded"][0]
    # Must never overwrite existing file
    assert rec_dup["stored_filename"] != rec1["stored_filename"]
    assert rec_dup["validation_status"] == "invalid"

    # 3. Empty file (0 bytes)
    r_empty = client.post(
        "/api/recordings/upload",
        data={"category": "Alarm", "source": "upload"},
        files=[("files", ("empty.wav", b"", "audio/wav"))],
    )
    assert r_empty.json()["uploaded"][0]["validation_status"] == "invalid"

    # 4. Corrupted audio
    r_corrupt = client.post(
        "/api/recordings/upload",
        data={"category": "Alarm", "source": "upload"},
        files=[("files", ("broken.wav", b"not_real_audio_bytes", "audio/wav"))],
    )
    assert r_corrupt.json()["uploaded"][0]["validation_status"] == "invalid"

    # 5. Unsupported format
    r_unsup = client.post(
        "/api/recordings/upload",
        data={"category": "Music", "source": "upload"},
        files=[("files", ("notes.txt", b"hello", "text/plain"))],
    )
    assert r_unsup.json()["uploaded"][0]["validation_status"] == "invalid"

    # 6. Too short duration (0.1s)
    short_wav = make_wav_bytes(mode="alarm", duration_sec=0.1)
    r_short = client.post(
        "/api/recordings/upload",
        data={"category": "Alarm", "source": "upload"},
        files=[("files", ("short.wav", short_wav, "audio/wav"))],
    )
    assert r_short.json()["uploaded"][0]["validation_status"] == "invalid"

    # 7. Missing file on disk
    Path(rec1["file_path"]).unlink()
    val_res = client.post("/api/validation/run")
    assert val_res.status_code == 200
    val_data = val_res.json()
    issue_types = {i["issue_type"] for i in val_data["issues"]}
    assert "missing_file" in issue_types
    assert "empty_file" in issue_types
    assert "corrupted_audio" in issue_types
    assert "unsupported_format" in issue_types
    assert "duration_too_short" in issue_types
    assert "duplicate_file" in issue_types

    # 8. Cleanup invalid recordings removes invalid rows
    clean_res = client.post("/api/validation/cleanup-invalid")
    assert clean_res.status_code == 200
    assert clean_res.json()["removed_count"] >= 5
    remaining = client.get("/api/recordings").json()["recordings"]
    assert all(r["validation_status"] != "invalid" for r in remaining)


def test_full_ml_lifecycle_train_eval_deploy_predict_feedback(isolated_client):
    client, _ = isolated_client

    # Upload 3 valid recordings per category (Speech, Music, Alarm)
    for cat, mode in (("Speech", "speech"), ("Music", "music"), ("Alarm", "alarm")):
        files = []
        for idx in range(3):
            wav = make_wav_bytes(
                freq_hz=200 + idx * 50,
                mode=mode,
                duration_sec=1.2 + idx * 0.15,
            )
            files.append(("files", (f"{cat.lower()}_{idx}.wav", wav, "audio/wav")))
        res = client.post(
            "/api/recordings/upload",
            data={"category": cat, "source": "upload"},
            files=files,
        )
        assert res.status_code == 200
        assert res.json()["count"] == 3

    # Test label update & label history
    recs = client.get("/api/recordings?category=Speech").json()["recordings"]
    target_id = recs[0]["id"]
    patch_res = client.patch(
        f"/api/recordings/{target_id}",
        json={"category": "Music", "reason": "Test correction"},
    )
    assert patch_res.status_code == 200
    # Revert back to Speech so classes stay balanced
    client.patch(
        f"/api/recordings/{target_id}",
        json={"category": "Speech", "reason": "Restore label"},
    )
    detail = client.get(f"/api/recordings/{target_id}").json()
    assert len(detail["label_history"]) == 3

    # Start CNN training (2 epochs for fast test)
    trn_res = client.post(
        "/api/training/start",
        json={
            "epochs": 2,
            "batch_size": 4,
            "learning_rate": 0.001,
            "validation_split": 0.2,
            "test_split": 0.2,
            "use_augmentation": True,
            "model_name": "TestSoundCNN",
        },
    )
    assert trn_res.status_code == 200
    run_id = trn_res.json()["id"]

    # Poll until training completes
    status = "preparing"
    for _ in range(90):
        run_data = client.get(f"/api/training/runs/{run_id}").json()
        status = run_data["status"]
        if status in ("completed", "failed", "cancelled"):
            break
        time.sleep(0.5)
    assert status == "completed", f"Training ended with status={status}: {run_data}"
    assert len(run_data["history"]) == 2

    # Verify model was registered & auto-deployed as first model
    models_res = client.get("/api/models").json()
    assert len(models_res["models"]) == 1
    model_id = models_res["models"][0]["id"]
    assert models_res["active_model"]["id"] == model_id

    # Verify initial evaluation & plot exist
    evals_res = client.get("/api/evaluations").json()
    assert len(evals_res["evaluations"]) >= 1
    eval_id = evals_res["evaluations"][0]["id"]
    plot_res = client.get(f"/api/evaluations/{eval_id}/plot")
    assert plot_res.status_code == 200
    assert plot_res.headers["content-type"] == "image/png"

    # Run Live Recognition prediction
    test_wav = make_wav_bytes(mode="alarm", duration_sec=1.3)
    pred_res = client.post(
        "/api/predictions/classify",
        data={"source": "upload"},
        files={"file": ("siren_test.wav", test_wav, "audio/wav")},
    )
    assert pred_res.status_code == 200
    pred_data = pred_res.json()
    assert pred_data["predicted_category"] in ("Speech", "Music", "Alarm")
    assert abs(sum(pred_data["probabilities"].values()) - 1.0) < 0.02

    # Submit Continuous Learning feedback and promote sample to dataset
    fb_res = client.post(
        f"/api/predictions/{pred_data['id']}/feedback",
        json={
            "action": "correct",
            "corrected_category": "Alarm",
            "add_to_dataset": True,
        },
    )
    assert fb_res.status_code == 200
    assert fb_res.json()["promoted_recording"]["category"] == "Alarm"

    # Overview reflects real counts
    ov = client.get("/api/overview").json()
    assert ov["total_recordings"] == 10
    assert ov["prediction_count"] == 1
    assert ov["active_model"]["id"] == model_id

    # Active model cannot be deleted or archived while deployed
    assert client.delete(f"/api/models/{model_id}").status_code == 400
    assert client.post(f"/api/models/{model_id}/archive").status_code == 400

    # Manual evaluation run on valid_only split
    ev_run = client.post(
        "/api/evaluations/run",
        json={"model_id": model_id, "dataset_split": "valid_only"},
    )
    assert ev_run.status_code == 200
    assert ev_run.json()["sample_count"] == 10

    # Settings update & reset + JSON metadata sync/import
    upd = client.put("/api/settings", json={"settings": {"default_epochs": 25}})
    assert upd.status_code == 200
    assert upd.json()["settings"]["default_epochs"] == 25
    rst = client.post("/api/settings/reset")
    assert rst.status_code == 200
    assert rst.json()["settings"]["default_epochs"] == 15
    assert client.post("/api/recordings/export-json").status_code == 200
    assert client.post("/api/recordings/import-json").status_code == 200
