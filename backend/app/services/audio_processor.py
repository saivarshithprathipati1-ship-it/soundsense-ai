import hashlib
import math
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import librosa
import numpy as np
import soundfile as sf

from app.config import DEFAULT_SETTINGS, SUPPORTED_EXTENSIONS


@dataclass
class AudioMetadata:
    duration: float
    sample_rate: int
    channels: int
    file_size: int
    file_format: str
    file_hash: str
    audio_hash: str
    rms_energy: float
    is_corrupted: bool
    error_detail: str = ""


def _get_ffmpeg_exe() -> str | None:
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def compute_file_sha256(file_path: Path) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def compute_audio_fingerprint(y: np.ndarray, sr: int) -> str:
    """Compute a deterministic perceptual/PCM hash on normalized 16kHz mono audio."""
    if y.size == 0:
        return ""
    y_mono = y.astype(np.float32)
    if sr != 16000:
        y_mono = librosa.resample(y_mono, orig_sr=sr, target_sr=16000)
    peak = float(np.max(np.abs(y_mono)))
    if peak > 1e-7:
        y_mono = y_mono / peak
    # Quantize to 8-bit signed representation at fixed frame bins for robust duplicate detection
    quantized = np.clip(np.round(y_mono * 64.0), -64, 64).astype(np.int8)
    # Use downsampled slice + summary statistics so tiny codec padding doesn't break identical matches
    step = max(1, len(quantized) // 4096)
    sampled = quantized[::step][:4096]
    return hashlib.sha256(sampled.tobytes()).hexdigest()


def decode_audio_file(
    file_path: Path, target_sr: int | None = None
) -> tuple[np.ndarray, int, int, int]:
    """
    Decode an audio file into mono float32 waveform, returning:
    (waveform_mono, native_or_target_sr, native_sr, native_channels)
    """
    ext = file_path.suffix.lower()
    native_sr = 0
    native_channels = 0

    # 1. Try soundfile first (fast and exact for WAV/FLAC/OGG)
    try:
        info = sf.info(str(file_path))
        native_sr = int(info.samplerate)
        native_channels = int(info.channels)
        data, sr = sf.read(str(file_path), dtype="float32", always_2d=True)
        mono = np.mean(data, axis=1).astype(np.float32)
        if target_sr and sr != target_sr and mono.size > 0:
            mono = librosa.resample(mono, orig_sr=sr, target_sr=target_sr).astype(np.float32)
            return mono, target_sr, native_sr, native_channels
        return mono, int(sr), native_sr, native_channels
    except Exception:
        pass

    # 2. Try ffmpeg conversion via imageio-ffmpeg (handles MP3, WebM, Opus, M4A, AAC reliably)
    ffmpeg_exe = _get_ffmpeg_exe()
    if ffmpeg_exe:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            tmp_wav = Path(tmp.name)
        try:
            cmd = [
                ffmpeg_exe,
                "-y",
                "-v",
                "error",
                "-i",
                str(file_path),
                "-f",
                "wav",
                "-acodec",
                "pcm_f32le",
                str(tmp_wav),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
            if proc.returncode == 0 and tmp_wav.exists() and tmp_wav.stat().st_size > 44:
                info = sf.info(str(tmp_wav))
                native_sr = int(info.samplerate)
                native_channels = int(info.channels)
                data, sr = sf.read(str(tmp_wav), dtype="float32", always_2d=True)
                mono = np.mean(data, axis=1).astype(np.float32)
                if target_sr and sr != target_sr and mono.size > 0:
                    mono = librosa.resample(mono, orig_sr=sr, target_sr=target_sr).astype(
                        np.float32
                    )
                    return mono, target_sr, native_sr, native_channels
                return mono, int(sr), native_sr, native_channels
        except Exception:
            pass
        finally:
            if tmp_wav.exists():
                try:
                    tmp_wav.unlink()
                except Exception:
                    pass

    # 3. Fallback to librosa / audioread
    y, sr = librosa.load(str(file_path), sr=None, mono=False)
    if y.ndim == 1:
        native_channels = 1
        mono = y.astype(np.float32)
    else:
        native_channels = int(y.shape[0])
        mono = np.mean(y, axis=0).astype(np.float32)
    native_sr = int(sr)
    if target_sr and sr != target_sr and mono.size > 0:
        mono = librosa.resample(mono, orig_sr=int(sr), target_sr=target_sr).astype(np.float32)
        return mono, target_sr, native_sr, native_channels
    return mono, int(sr), native_sr, native_channels


def inspect_audio_file(file_path: Path) -> AudioMetadata:
    """Inspect an audio file on disk and extract real metadata & hashes."""
    ext = file_path.suffix.lower()
    if not file_path.exists() or not file_path.is_file():
        return AudioMetadata(
            duration=0.0,
            sample_rate=0,
            channels=0,
            file_size=0,
            file_format=ext.lstrip("."),
            file_hash="",
            audio_hash="",
            rms_energy=0.0,
            is_corrupted=True,
            error_detail="File does not exist on disk.",
        )

    file_size = int(file_path.stat().st_size)
    if file_size == 0:
        return AudioMetadata(
            duration=0.0,
            sample_rate=0,
            channels=0,
            file_size=0,
            file_format=ext.lstrip("."),
            file_hash=compute_file_sha256(file_path),
            audio_hash="",
            rms_energy=0.0,
            is_corrupted=True,
            error_detail="File is empty (0 bytes).",
        )

    file_hash = compute_file_sha256(file_path)

    if ext not in SUPPORTED_EXTENSIONS:
        return AudioMetadata(
            duration=0.0,
            sample_rate=0,
            channels=0,
            file_size=file_size,
            file_format=ext.lstrip("."),
            file_hash=file_hash,
            audio_hash="",
            rms_energy=0.0,
            is_corrupted=True,
            error_detail=f"Unsupported audio extension: {ext or 'none'}",
        )

    try:
        y, sr, native_sr, native_channels = decode_audio_file(file_path, target_sr=None)
        if y.size == 0 or sr <= 0:
            return AudioMetadata(
                duration=0.0,
                sample_rate=native_sr,
                channels=native_channels,
                file_size=file_size,
                file_format=ext.lstrip("."),
                file_hash=file_hash,
                audio_hash="",
                rms_energy=0.0,
                is_corrupted=True,
                error_detail="Decoded audio stream contains 0 samples.",
            )

        if not np.all(np.isfinite(y)):
            return AudioMetadata(
                duration=float(len(y) / sr),
                sample_rate=native_sr or sr,
                channels=native_channels or 1,
                file_size=file_size,
                file_format=ext.lstrip("."),
                file_hash=file_hash,
                audio_hash="",
                rms_energy=0.0,
                is_corrupted=True,
                error_detail="Audio contains NaN or Inf sample values.",
            )

        duration = float(len(y) / sr)
        rms = float(np.sqrt(np.mean(np.square(y, dtype=np.float64))))
        audio_hash = compute_audio_fingerprint(y, sr)

        return AudioMetadata(
            duration=round(duration, 4),
            sample_rate=native_sr or sr,
            channels=native_channels or 1,
            file_size=file_size,
            file_format=ext.lstrip("."),
            file_hash=file_hash,
            audio_hash=audio_hash,
            rms_energy=round(rms, 6),
            is_corrupted=False,
            error_detail="",
        )
    except Exception as exc:
        return AudioMetadata(
            duration=0.0,
            sample_rate=0,
            channels=0,
            file_size=file_size,
            file_format=ext.lstrip("."),
            file_hash=file_hash,
            audio_hash="",
            rms_energy=0.0,
            is_corrupted=True,
            error_detail=f"Failed to decode audio: {exc}",
        )


def expected_mel_frames(
    sample_rate: int, clip_duration_sec: float, hop_length: int
) -> int:
    target_samples = int(round(sample_rate * clip_duration_sec))
    return 1 + math.floor(target_samples / hop_length)


def prepare_fixed_waveform(
    y: np.ndarray, sr: int, target_sr: int, clip_duration_sec: float
) -> np.ndarray:
    """Resample, normalize peak, and pad/crop waveform to exact target sample count."""
    if sr != target_sr and y.size > 0:
        y = librosa.resample(y.astype(np.float32), orig_sr=sr, target_sr=target_sr)
    y = y.astype(np.float32)

    target_samples = int(round(target_sr * clip_duration_sec))
    if len(y) == 0:
        return np.zeros(target_samples, dtype=np.float32)

    # Normalize amplitude gently without amplifying pure silence noise floor
    peak = float(np.max(np.abs(y)))
    if peak > 1e-5:
        y = y / peak

    if len(y) > target_samples:
        # Take highest-energy window so important event isn't lost in leading silence
        hop = max(1, target_samples // 4)
        best_start = 0
        best_energy = -1.0
        for start in range(0, len(y) - target_samples + 1, hop):
            seg = y[start : start + target_samples]
            energy = float(np.mean(seg * seg))
            if energy > best_energy:
                best_energy = energy
                best_start = start
        y = y[best_start : best_start + target_samples]
    elif len(y) < target_samples:
        pad_total = target_samples - len(y)
        pad_left = pad_total // 2
        pad_right = pad_total - pad_left
        y = np.pad(y, (pad_left, pad_right), mode="constant")

    return y


def extract_log_mel_spectrogram(
    file_path: Path | None = None,
    waveform: np.ndarray | None = None,
    sr: int | None = None,
    settings: dict[str, Any] | None = None,
) -> np.ndarray:
    """
    Extract normalized 2D log-mel spectrogram of shape (n_mels, n_frames, 1).
    """
    cfg = {**DEFAULT_SETTINGS, **(settings or {})}
    target_sr = int(cfg["sample_rate"])
    clip_dur = float(cfg["clip_duration_sec"])
    n_mels = int(cfg["n_mels"])
    n_fft = int(cfg["n_fft"])
    hop_length = int(cfg["hop_length"])

    if waveform is None:
        if file_path is None:
            raise ValueError("Either file_path or waveform must be provided.")
        waveform, sr, _, _ = decode_audio_file(file_path, target_sr=target_sr)
    elif sr is None:
        sr = target_sr

    fixed = prepare_fixed_waveform(waveform, sr, target_sr, clip_dur)
    mel = librosa.feature.melspectrogram(
        y=fixed,
        sr=target_sr,
        n_fft=n_fft,
        hop_length=hop_length,
        n_mels=n_mels,
        fmax=target_sr // 2,
    )
    mel_db = librosa.power_to_db(mel, ref=np.max)

    # Standardize per spectrogram into [0, 1] or zero-mean unit-var (min-max to [0, 1] over [-80, 0] dB)
    mel_norm = np.clip((mel_db + 80.0) / 80.0, 0.0, 1.0).astype(np.float32)

    expected_frames = expected_mel_frames(target_sr, clip_dur, hop_length)
    if mel_norm.shape[1] < expected_frames:
        mel_norm = np.pad(
            mel_norm, ((0, 0), (0, expected_frames - mel_norm.shape[1])), mode="constant"
        )
    elif mel_norm.shape[1] > expected_frames:
        mel_norm = mel_norm[:, :expected_frames]

    return np.expand_dims(mel_norm, axis=-1)


def extract_windowed_spectrograms(
    waveform: np.ndarray,
    sr: int,
    settings: dict[str, Any] | None = None,
    max_windows: int = 3,
) -> list[np.ndarray]:
    """
    Extract up to `max_windows` non-silent log-mel spectrogram windows across longer clips
    so both training and inference leverage the full recording rather than a single crop.
    """
    cfg = {**DEFAULT_SETTINGS, **(settings or {})}
    target_sr = int(cfg["sample_rate"])
    clip_dur = float(cfg["clip_duration_sec"])
    if sr != target_sr and waveform.size > 0:
        waveform = librosa.resample(
            waveform.astype(np.float32), orig_sr=sr, target_sr=target_sr
        )
        sr = target_sr

    target_samples = int(round(target_sr * clip_dur))
    if len(waveform) <= int(target_samples * 1.25) or max_windows <= 1:
        return [extract_log_mel_spectrogram(waveform=waveform, sr=sr, settings=cfg)]

    max_start = len(waveform) - target_samples
    starts = np.linspace(0, max_start, num=max_windows, dtype=int)
    specs: list[np.ndarray] = []
    for s in starts:
        seg = waveform[int(s) : int(s) + target_samples]
        if float(np.sqrt(np.mean(seg * seg))) < 1e-5:
            continue
        specs.append(extract_log_mel_spectrogram(waveform=seg, sr=sr, settings=cfg))

    if not specs:
        return [extract_log_mel_spectrogram(waveform=waveform, sr=sr, settings=cfg)]
    return specs


def extract_waveform_preview(file_path: Path, num_points: int = 120) -> list[float]:
    """Return compact normalized amplitude envelope points for UI waveform preview."""
    try:
        y, _, _, _ = decode_audio_file(file_path, target_sr=16000)
        if y.size == 0:
            return []
        y = np.abs(y)
        peak = float(np.max(y))
        if peak > 0:
            y = y / peak
        chunks = np.array_split(y, min(num_points, len(y)))
        return [round(float(np.max(c)), 4) for c in chunks]
    except Exception:
        return []
