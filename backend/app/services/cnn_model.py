from pathlib import Path
from typing import Any

import numpy as np
import tensorflow as tf
from sklearn.model_selection import train_test_split

from app.config import CATEGORIES
from app.services.audio_processor import (
    decode_audio_file,
    extract_log_mel_spectrogram,
    extract_windowed_spectrograms,
)


def build_sound_cnn(
    input_shape: tuple[int, int, int],
    num_classes: int = len(CATEGORIES),
    learning_rate: float = 0.001,
) -> tf.keras.Model:
    """Build a compact, well-regularized 2D CNN for log-mel spectrogram classification."""
    inputs = tf.keras.Input(shape=input_shape, name="mel_spectrogram")

    x = tf.keras.layers.Conv2D(24, (3, 3), padding="same")(inputs)
    x = tf.keras.layers.LayerNormalization()(x)
    x = tf.keras.layers.Activation("relu")(x)
    x = tf.keras.layers.MaxPooling2D((2, 2))(x)
    x = tf.keras.layers.Dropout(0.15)(x)

    x = tf.keras.layers.Conv2D(48, (3, 3), padding="same")(x)
    x = tf.keras.layers.LayerNormalization()(x)
    x = tf.keras.layers.Activation("relu")(x)
    x = tf.keras.layers.MaxPooling2D((2, 2))(x)
    x = tf.keras.layers.Dropout(0.2)(x)

    x = tf.keras.layers.Conv2D(96, (3, 3), padding="same")(x)
    x = tf.keras.layers.LayerNormalization()(x)
    x = tf.keras.layers.Activation("relu")(x)
    x = tf.keras.layers.GlobalAveragePooling2D()(x)
    x = tf.keras.layers.Dropout(0.25)(x)

    x = tf.keras.layers.Dense(64, activation="relu")(x)
    x = tf.keras.layers.Dropout(0.2)(x)
    outputs = tf.keras.layers.Dense(num_classes, activation="softmax", name="category_probs")(x)

    model = tf.keras.Model(inputs=inputs, outputs=outputs, name="SoundSenseCNN")
    model.compile(
        optimizer=tf.keras.optimizers.Adam(learning_rate=learning_rate),
        loss="sparse_categorical_crossentropy",
        metrics=["accuracy"],
    )
    return model


def augment_waveform(y: np.ndarray, sr: int, rng: np.random.Generator) -> list[np.ndarray]:
    """Generate lightweight waveform augmentations (time shift, gentle noise, gain)."""
    augmented: list[np.ndarray] = []
    if y.size == 0:
        return augmented

    # 1. Time shift + gain scaling
    shift = int(rng.uniform(-0.15, 0.15) * len(y))
    shifted = np.roll(y, shift)
    gain = float(rng.uniform(0.8, 1.15))
    augmented.append(np.clip(shifted * gain, -1.0, 1.0).astype(np.float32))

    # 2. Subtle additive Gaussian noise
    noise_level = float(rng.uniform(0.002, 0.012)) * max(float(np.std(y)), 1e-4)
    noisy = y + rng.normal(0.0, noise_level, size=len(y)).astype(np.float32)
    augmented.append(np.clip(noisy, -1.0, 1.0).astype(np.float32))

    return augmented


def prepare_dataset_tensors(
    recordings: list[dict[str, Any]],
    settings: dict[str, Any],
    validation_split: float = 0.2,
    test_split: float = 0.15,
    use_augmentation: bool = True,
) -> dict[str, Any]:
    """
    Load valid recordings, split into train/val/test stratified when possible,
    and extract log-mel spectrograms.
    """
    label_to_idx = {cat: idx for idx, cat in enumerate(CATEGORIES)}
    target_sr = int(settings.get("sample_rate", 22050))

    items: list[dict[str, Any]] = []
    class_counts = {cat: 0 for cat in CATEGORIES}

    for rec in recordings:
        cat = rec.get("category")
        if cat not in label_to_idx:
            continue
        fpath = Path(rec["file_path"])
        if not fpath.exists() or not fpath.is_file():
            continue
        items.append(rec)
        class_counts[cat] += 1

    missing_classes = [c for c, cnt in class_counts.items() if cnt == 0]
    if missing_classes:
        raise ValueError(
            f"Cannot train 3-class CNN: missing valid recordings for {', '.join(missing_classes)}. "
            "Please upload or record at least 2 valid samples per category."
        )

    low_classes = [c for c, cnt in class_counts.items() if cnt < 2]
    if low_classes:
        raise ValueError(
            f"Each category needs at least 2 valid recordings for stratified splitting. "
            f"Categories with fewer than 2 samples: {', '.join(low_classes)}."
        )

    indices = np.arange(len(items))
    labels = np.array([label_to_idx[r["category"]] for r in items], dtype=np.int32)

    # Split test set first if requested and dataset is large enough
    test_idx = np.array([], dtype=int)
    train_val_idx = indices
    if test_split > 0 and len(items) >= 9:
        n_test = max(len(CATEGORIES), int(round(len(items) * test_split)))
        if len(items) - n_test >= len(CATEGORIES) * 2:
            strat = labels if n_test >= len(CATEGORIES) else None
            train_val_idx, test_idx = train_test_split(
                indices, test_size=n_test, random_state=42, stratify=strat
            )

    # Split train and val
    train_val_labels = labels[train_val_idx]
    n_val = max(len(CATEGORIES), int(round(len(train_val_idx) * validation_split)))
    if len(train_val_idx) - n_val < len(CATEGORIES):
        n_val = min(len(CATEGORIES), max(1, len(train_val_idx) // 3))

    strat_tv = (
        train_val_labels
        if n_val >= len(CATEGORIES) and (len(train_val_idx) - n_val) >= len(CATEGORIES)
        else None
    )
    train_idx, val_idx = train_test_split(
        train_val_idx, test_size=n_val, random_state=42, stratify=strat_tv
    )

    rng = np.random.default_rng(42)

    def load_features(idx_list: np.ndarray, augment: bool) -> tuple[np.ndarray, np.ndarray, list[dict[str, Any]]]:
        X_list: list[np.ndarray] = []
        y_list: list[int] = []
        meta_list: list[dict[str, Any]] = []
        for idx in idx_list:
            rec = items[int(idx)]
            fpath = Path(rec["file_path"])
            waveform, sr, _, _ = decode_audio_file(fpath, target_sr=target_sr)
            lbl = int(labels[int(idx)])
            specs = (
                extract_windowed_spectrograms(waveform, sr, settings=settings, max_windows=3)
                if augment
                else [extract_log_mel_spectrogram(waveform=waveform, sr=sr, settings=settings)]
            )
            for sp in specs:
                X_list.append(sp)
                y_list.append(lbl)
            meta_list.append(rec)

            if augment:
                for aug_y in augment_waveform(waveform, sr, rng):
                    aug_spec = extract_log_mel_spectrogram(
                        waveform=aug_y, sr=sr, settings=settings
                    )
                    X_list.append(aug_spec)
                    y_list.append(lbl)
        return np.array(X_list, dtype=np.float32), np.array(y_list, dtype=np.int32), meta_list

    X_train, y_train, train_recs = load_features(train_idx, augment=use_augmentation)
    X_val, y_val, val_recs = load_features(val_idx, augment=False)
    if len(test_idx) > 0:
        X_test, y_test, test_recs = load_features(test_idx, augment=False)
    else:
        X_test = np.empty((0, *X_train.shape[1:]), dtype=np.float32)
        y_test = np.empty((0,), dtype=np.int32)
        test_recs = []

    return {
        "X_train": X_train,
        "y_train": y_train,
        "X_val": X_val,
        "y_val": y_val,
        "X_test": X_test,
        "y_test": y_test,
        "train_recs": train_recs,
        "val_recs": val_recs,
        "test_recs": test_recs,
        "class_counts": class_counts,
        "total_source_recordings": len(items),
        "input_shape": tuple(int(d) for d in X_train.shape[1:]),
    }
