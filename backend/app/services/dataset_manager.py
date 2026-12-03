import json
import re
import uuid
from pathlib import Path
from typing import Any

from app.config import AUDIO_DIR, CATEGORIES, METADATA_JSON_PATH
from app.database import export_metadata_json, get_all_settings, log_activity, utc_now
from app.services.audio_processor import inspect_audio_file
from app.services.validation_engine import validate_single_recording


def _safe_filename(name: str) -> str:
    base = Path(name).name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "recording.wav"


def generate_unique_stored_path(original_filename: str, rec_id: str) -> tuple[str, Path]:
    """Never overwrite an existing recording file on disk."""
    safe = _safe_filename(original_filename)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    candidate_name = f"{rec_id}_{safe}"
    candidate_path = AUDIO_DIR / candidate_name
    counter = 1
    while candidate_path.exists():
        stem = Path(safe).stem
        suffix = Path(safe).suffix
        candidate_name = f"{rec_id}_{counter}_{stem}{suffix}"
        candidate_path = AUDIO_DIR / candidate_name
        counter += 1
    return candidate_name, candidate_path


def serialize_recording(row: Any) -> dict[str, Any]:
    item = dict(row)
    try:
        item["validation_notes"] = json.loads(item.get("validation_notes") or "[]")
    except Exception:
        item["validation_notes"] = []
    return item


def save_new_recording(
    conn,
    raw_bytes: bytes,
    original_filename: str,
    category: str,
    source: str = "upload",
) -> dict[str, Any]:
    if category not in CATEGORIES:
        raise ValueError(f"Invalid category '{category}'. Must be one of {CATEGORIES}.")

    rec_id = f"rec_{uuid.uuid4().hex[:12]}"
    stored_filename, file_path = generate_unique_stored_path(original_filename, rec_id)
    file_path.write_bytes(raw_bytes)

    meta = inspect_audio_file(file_path)
    now = utc_now()

    conn.execute(
        """
        INSERT INTO recordings (
            id, filename, stored_filename, file_path, category, duration, file_size,
            sample_rate, channels, format, upload_timestamp, source,
            validation_status, validation_notes, file_hash, audio_hash, rms_energy, split_group
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '[]', ?, ?, ?, 'unassigned')
        """,
        (
            rec_id,
            Path(original_filename).name or stored_filename,
            stored_filename,
            str(file_path),
            category,
            meta.duration,
            meta.file_size if meta.file_size else len(raw_bytes),
            meta.sample_rate,
            meta.channels,
            meta.file_format,
            now,
            source,
            meta.file_hash,
            meta.audio_hash,
            meta.rms_energy,
        ),
    )

    # Initial label history entry
    conn.execute(
        """
        INSERT INTO label_history (recording_id, old_category, new_category, reason, changed_at)
        VALUES (?, NULL, ?, ?, ?)
        """,
        (rec_id, category, f"Initial assignment via {source}", now),
    )

    settings = get_all_settings(conn)
    if settings.get("auto_validate_on_upload", True):
        # Gather existing hashes for duplicate detection
        existing = conn.execute(
            "SELECT id, filename, category, file_hash, audio_hash FROM recordings WHERE id != ?",
            (rec_id,),
        ).fetchall()
        file_map: dict[str, list[dict[str, Any]]] = {}
        audio_map: dict[str, list[dict[str, Any]]] = {}
        for row in existing:
            r = dict(row)
            if r["file_hash"]:
                file_map.setdefault(r["file_hash"], []).append(r)
            if r["audio_hash"]:
                audio_map.setdefault(r["audio_hash"], []).append(r)

        rec_row = dict(conn.execute("SELECT * FROM recordings WHERE id = ?", (rec_id,)).fetchone())
        status, issues = validate_single_recording(
            conn, rec_row, settings, seen_file_hashes=file_map, seen_audio_hashes=audio_map
        )
        notes = [i["message"] for i in issues]
        conn.execute(
            "UPDATE recordings SET validation_status = ?, validation_notes = ? WHERE id = ?",
            (status, json.dumps(notes), rec_id),
        )

    log_activity(
        conn,
        "dataset_upload",
        f"Added {category} recording",
        f"{Path(original_filename).name} ({meta.duration:.2f}s) added via {source}.",
        "success",
    )
    export_metadata_json(conn)

    final_row = conn.execute("SELECT * FROM recordings WHERE id = ?", (rec_id,)).fetchone()
    return serialize_recording(final_row)


def update_recording_label(
    conn, recording_id: str, new_category: str, reason: str = "Manual label correction"
) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM recordings WHERE id = ?", (recording_id,)).fetchone()
    if not row:
        return None
    old_category = row["category"]
    if old_category == new_category:
        return serialize_recording(row)

    now = utc_now()
    conn.execute(
        "UPDATE recordings SET category = ? WHERE id = ?",
        (new_category, recording_id),
    )
    conn.execute(
        """
        INSERT INTO label_history (recording_id, old_category, new_category, reason, changed_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (recording_id, old_category, new_category, reason, now),
    )
    log_activity(
        conn,
        "label_correction",
        f"Relabeled {row['filename']}",
        f"Changed category from {old_category} to {new_category}. Reason: {reason}",
        "info",
    )
    export_metadata_json(conn)
    updated = conn.execute("SELECT * FROM recordings WHERE id = ?", (recording_id,)).fetchone()
    return serialize_recording(updated)


def delete_recording(conn, recording_id: str) -> bool:
    row = conn.execute("SELECT * FROM recordings WHERE id = ?", (recording_id,)).fetchone()
    if not row:
        return False
    file_path = Path(row["file_path"])
    conn.execute("DELETE FROM recordings WHERE id = ?", (recording_id,))
    if file_path.exists() and file_path.is_file():
        try:
            file_path.unlink()
        except Exception:
            pass
    log_activity(
        conn,
        "dataset_delete",
        f"Deleted recording {row['filename']}",
        f"Removed {row['category']} recording ({recording_id}) from dataset.",
        "warning",
    )
    export_metadata_json(conn)
    return True


def import_compatible_metadata_json(conn, json_path: Path | None = None) -> dict[str, int]:
    """
    Import compatible existing recording metadata JSON into SQLite without overwriting
    existing recordings.
    """
    path = json_path or METADATA_JSON_PATH
    if not path.exists():
        return {"imported": 0, "skipped": 0}

    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {"imported": 0, "skipped": 0}

    records = payload if isinstance(payload, list) else payload.get("recordings", [])
    imported = 0
    skipped = 0
    for item in records:
        rec_id = item.get("id") or f"rec_{uuid.uuid4().hex[:12]}"
        exists = conn.execute("SELECT 1 FROM recordings WHERE id = ?", (rec_id,)).fetchone()
        if exists:
            skipped += 1
            continue
        file_path = Path(item.get("file_path", ""))
        category = item.get("category", "Speech")
        if category not in CATEGORIES:
            skipped += 1
            continue
        filename = item.get("filename") or file_path.name or f"{rec_id}.wav"
        stored_filename = item.get("stored_filename") or file_path.name or filename
        conn.execute(
            """
            INSERT INTO recordings (
                id, filename, stored_filename, file_path, category, duration, file_size,
                sample_rate, channels, format, upload_timestamp, source,
                validation_status, validation_notes, file_hash, audio_hash, rms_energy, split_group
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec_id,
                filename,
                stored_filename,
                str(file_path),
                category,
                float(item.get("duration", 0.0)),
                int(item.get("file_size", 0)),
                int(item.get("sample_rate", 0)),
                int(item.get("channels", 0)),
                item.get("format", file_path.suffix.lstrip(".")),
                item.get("upload_timestamp") or utc_now(),
                item.get("source", "imported"),
                item.get("validation_status", "pending"),
                json.dumps(item.get("validation_notes", [])),
                item.get("file_hash", ""),
                item.get("audio_hash", ""),
                float(item.get("rms_energy", 0.0)),
                item.get("split_group", "unassigned"),
            ),
        )
        imported += 1

    if imported > 0:
        log_activity(
            conn,
            "dataset_import",
            "Imported local JSON metadata",
            f"Imported {imported} recording(s) from {path.name}.",
            "info",
        )
    return {"imported": imported, "skipped": skipped}
