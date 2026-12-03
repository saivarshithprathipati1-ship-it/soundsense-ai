import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
_env_storage = os.environ.get("SOUNDSENSE_STORAGE_DIR")
STORAGE_DIR = Path(_env_storage) if _env_storage else BASE_DIR / "storage"
AUDIO_DIR = STORAGE_DIR / "audio"
PREDICTION_AUDIO_DIR = STORAGE_DIR / "prediction_audio"
MODELS_DIR = STORAGE_DIR / "models"
PLOTS_DIR = STORAGE_DIR / "plots"
DB_PATH = STORAGE_DIR / "soundsense.db"
METADATA_JSON_PATH = STORAGE_DIR / "metadata.json"

CATEGORIES = ("Speech", "Music", "Alarm")
SUPPORTED_EXTENSIONS = {
    ".wav",
    ".mp3",
    ".flac",
    ".ogg",
    ".m4a",
    ".aac",
    ".webm",
    ".opus",
}

DEFAULT_SETTINGS = {
    "sample_rate": 22050,
    "clip_duration_sec": 3.0,
    "n_mels": 64,
    "n_fft": 2048,
    "hop_length": 512,
    "min_duration_sec": 0.4,
    "max_duration_sec": 120.0,
    "min_sample_rate": 8000,
    "silence_rms_threshold": 0.0005,
    "default_epochs": 15,
    "default_batch_size": 16,
    "default_learning_rate": 0.001,
    "validation_split": 0.2,
    "test_split": 0.15,
    "confidence_threshold": 0.65,
    "auto_validate_on_upload": True,
    "save_live_predictions": True,
}


def ensure_storage_dirs() -> None:
    """Create all required local storage directories."""
    for directory in (
        STORAGE_DIR,
        AUDIO_DIR,
        PREDICTION_AUDIO_DIR,
        MODELS_DIR,
        PLOTS_DIR,
    ):
        directory.mkdir(parents=True, exist_ok=True)
