import json
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.config import CATEGORIES, SUPPORTED_EXTENSIONS
from app.database import export_metadata_json, get_all_settings, log_activity, utc_now
from app.services.audio_processor import inspect_audio_file


def validate_single_recording(
    conn,
    recording_row: dict[str, Any],
    settings: dict[str, Any],
    seen_file_hashes: dict[str, list[dict[str, Any]]] | None = None,
    seen_audio_hashes: dict[str, list[dict[str, Any]]] | None = None,
    seen_name_durations: dict[str, list[dict[str, Any]]] | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """
    Validate one recording row and return (status, issues_list).
    status is one of: 'valid', 'warning', 'invalid'.
    """
    issues: list[dict[str, Any]] = []
    rec_id = recording_row["id"]
    filename = recording_row["filename"]
    file_path = Path(recording_row["file_path"])
    ext = file_path.suffix.lower()

    min_dur = float(settings.get("min_duration_sec", 0.4))
    max_dur = float(settings.get("max_duration_sec", 120.0))
    min_sr = int(settings.get("min_sample_rate", 8000))
    silence_thresh = float(settings.get("silence_rms_threshold", 0.0005))

    # 1. Missing file
    if not file_path.exists() or not file_path.is_file():
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "missing_file",
                "severity": "error",
                "message": f"Audio file missing on disk: {file_path}",
                "related_recording_id": None,
            }
        )
        return "invalid", issues

    # 2. Empty file
    file_size = int(file_path.stat().st_size)
    if file_size == 0:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "empty_file",
                "severity": "error",
                "message": "Audio file is empty (0 bytes).",
                "related_recording_id": None,
            }
        )
        return "invalid", issues

    # 3. Unsupported format
    if ext not in SUPPORTED_EXTENSIONS:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "unsupported_format",
                "severity": "error",
                "message": f"Unsupported file format '{ext or 'unknown'}'. Supported: {', '.join(sorted(SUPPORTED_EXTENSIONS))}",
                "related_recording_id": None,
            }
        )
        return "invalid", issues

    # 4. Inspect & decode audio (checks corruption)
    meta = inspect_audio_file(file_path)
    if meta.is_corrupted:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "corrupted_audio",
                "severity": "error",
                "message": meta.error_detail or "Audio stream could not be decoded cleanly.",
                "related_recording_id": None,
            }
        )
        return "invalid", issues

    # Sync freshly inspected technical metadata back to DB
    conn.execute(
        """
        UPDATE recordings
        SET duration = ?, file_size = ?, sample_rate = ?, channels = ?,
            format = ?, file_hash = ?, audio_hash = ?, rms_energy = ?
        WHERE id = ?
        """,
        (
            meta.duration,
            meta.file_size,
            meta.sample_rate,
            meta.channels,
            meta.file_format,
            meta.file_hash,
            meta.audio_hash,
            meta.rms_energy,
            rec_id,
        ),
    )

    # Category check
    if recording_row["category"] not in CATEGORIES:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "invalid_category",
                "severity": "error",
                "message": f"Invalid category '{recording_row['category']}'. Expected Speech, Music, or Alarm.",
                "related_recording_id": None,
            }
        )

    # 5. Duration checks
    if meta.duration < min_dur:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "duration_too_short",
                "severity": "error",
                "message": f"Duration {meta.duration:.2f}s is below minimum threshold ({min_dur:.2f}s).",
                "related_recording_id": None,
            }
        )
    elif meta.duration > max_dur:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "duration_too_long",
                "severity": "warning",
                "message": f"Duration {meta.duration:.2f}s exceeds recommended max ({max_dur:.2f}s); peak window will be used.",
                "related_recording_id": None,
            }
        )

    # Silent / near-zero energy warning
    if meta.rms_energy < silence_thresh:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "silent_audio",
                "severity": "warning",
                "message": f"Audio appears silent or near-silent (RMS {meta.rms_energy:.6f} < {silence_thresh}).",
                "related_recording_id": None,
            }
        )

    # 6. Sample rate check
    if meta.sample_rate <= 0:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "low_sample_rate",
                "severity": "error",
                "message": "Invalid sample rate (0 Hz).",
                "related_recording_id": None,
            }
        )
    elif meta.sample_rate < min_sr:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "low_sample_rate",
                "severity": "warning",
                "message": f"Low sample rate {meta.sample_rate} Hz (recommended >= {min_sr} Hz).",
                "related_recording_id": None,
            }
        )

    # 7. Channel count check
    if meta.channels <= 0:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "channel_issue",
                "severity": "error",
                "message": "Audio has 0 channels.",
                "related_recording_id": None,
            }
        )
    elif meta.channels > 2:
        issues.append(
            {
                "recording_id": rec_id,
                "filename": filename,
                "issue_type": "channel_issue",
                "severity": "warning",
                "message": f"Multi-channel audio ({meta.channels} channels) will be downmixed to mono.",
                "related_recording_id": None,
            }
        )

    # 8. Duplicate file check (exact SHA-256)
    if seen_file_hashes is not None and meta.file_hash:
        matches = [m for m in seen_file_hashes.get(meta.file_hash, []) if m["id"] != rec_id]
        if matches:
            other = matches[0]
            conflict = other["category"] != recording_row["category"]
            issues.append(
                {
                    "recording_id": rec_id,
                    "filename": filename,
                    "issue_type": "duplicate_file",
                    "severity": "error" if conflict else "warning",
                    "message": (
                        f"Exact duplicate file of '{other['filename']}' ({other['id']})"
                        + (
                            f" with conflicting label ({other['category']} vs {recording_row['category']})."
                            if conflict
                            else "."
                        )
                    ),
                    "related_recording_id": other["id"],
                }
            )

    # 9. Duplicate recording check (identical audio fingerprint, e.g. re-encoded or renamed)
    if seen_audio_hashes is not None and meta.audio_hash:
        audio_matches = [
            m
            for m in seen_audio_hashes.get(meta.audio_hash, [])
            if m["id"] != rec_id and m.get("file_hash") != meta.file_hash
        ]
        if audio_matches:
            other = audio_matches[0]
            conflict = other["category"] != recording_row["category"]
            issues.append(
                {
                    "recording_id": rec_id,
                    "filename": filename,
                    "issue_type": "duplicate_audio",
                    "severity": "error" if conflict else "warning",
                    "message": (
                        f"Duplicate audio content matching '{other['filename']}' ({other['id']})"
                        + (
                            f" with conflicting label ({other['category']} vs {recording_row['category']})."
                            if conflict
                            else "."
                        )
                    ),
                    "related_recording_id": other["id"],
                }
            )

    # 10. Duplicate recording metadata check (same filename & near-identical duration)
    if seen_name_durations is not None:
        key = f"{filename.lower()}::{round(meta.duration, 1)}"
        meta_matches = [
            m
            for m in seen_name_durations.get(key, [])
            if m["id"] != rec_id
            and m.get("file_hash") != meta.file_hash
            and m.get("audio_hash") != meta.audio_hash
        ]
        if meta_matches:
            other = meta_matches[0]
            conflict = other["category"] != recording_row["category"]
            issues.append(
                {
                    "recording_id": rec_id,
                    "filename": filename,
                    "issue_type": "duplicate_recording_metadata",
                    "severity": "error" if conflict else "warning",
                    "message": (
                        f"Possible duplicate recording matching filename '{other['filename']}' and duration ({meta.duration:.2f}s)"
                        + (
                            f" with conflicting label ({other['category']} vs {recording_row['category']})."
                            if conflict
                            else "."
                        )
                    ),
                    "related_recording_id": other["id"],
                }
            )

    has_error = any(i["severity"] == "error" for i in issues)
    has_warning = any(i["severity"] == "warning" for i in issues)
    status = "invalid" if has_error else ("warning" if has_warning else "valid")
    return status, issues


def run_full_dataset_validation(conn) -> dict[str, Any]:
    """Validate every recording in the database, including cross-dataset duplicate detection."""
    settings = get_all_settings(conn)
    rows = conn.execute(
        "SELECT * FROM recordings ORDER BY upload_timestamp ASC"
    ).fetchall()
    recordings = [dict(r) for r in rows]

    # First pass: ensure hashes exist for existing files so duplicate detection catches everything
    file_hash_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    audio_hash_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    name_dur_map: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for rec in recordings:
        p = Path(rec["file_path"])
        if p.exists() and p.is_file() and p.stat().st_size > 0 and p.suffix.lower() in SUPPORTED_EXTENSIONS:
            if not rec.get("file_hash") or not rec.get("audio_hash"):
                meta = inspect_audio_file(p)
                if not meta.is_corrupted:
                    rec["file_hash"] = meta.file_hash
                    rec["audio_hash"] = meta.audio_hash
                    rec["duration"] = meta.duration
                    conn.execute(
                        """
                        UPDATE recordings
                        SET duration=?, file_size=?, sample_rate=?, channels=?, format=?,
                            file_hash=?, audio_hash=?, rms_energy=?
                        WHERE id=?
                        """,
                        (
                            meta.duration,
                            meta.file_size,
                            meta.sample_rate,
                            meta.channels,
                            meta.file_format,
                            meta.file_hash,
                            meta.audio_hash,
                            meta.rms_energy,
                            rec["id"],
                        ),
                    )
        if rec.get("file_hash"):
            file_hash_map[rec["file_hash"]].append(rec)
        if rec.get("audio_hash"):
            audio_hash_map[rec["audio_hash"]].append(rec)
        if rec.get("filename") and rec.get("duration"):
            nd_key = f"{str(rec['filename']).lower()}::{round(float(rec['duration']), 1)}"
            name_dur_map[nd_key].append(rec)

    run_id = f"val_{uuid.uuid4().hex[:10]}"
    run_at = utc_now()

    valid_count = 0
    warning_count = 0
    invalid_count = 0
    duplicate_file_count = 0
    duplicate_audio_count = 0
    all_issues: list[dict[str, Any]] = []
    issue_breakdown: dict[str, int] = defaultdict(int)

    for rec in recordings:
        status, issues = validate_single_recording(
            conn,
            rec,
            settings,
            seen_file_hashes=file_hash_map,
            seen_audio_hashes=audio_hash_map,
            seen_name_durations=name_dur_map,
        )
        if status == "valid":
            valid_count += 1
        elif status == "warning":
            warning_count += 1
        else:
            invalid_count += 1

        notes = [i["message"] for i in issues]
        conn.execute(
            "UPDATE recordings SET validation_status = ?, validation_notes = ? WHERE id = ?",
            (status, json.dumps(notes), rec["id"]),
        )

        for iss in issues:
            issue_breakdown[iss["issue_type"]] += 1
            if iss["issue_type"] == "duplicate_file":
                duplicate_file_count += 1
            elif iss["issue_type"] == "duplicate_audio":
                duplicate_audio_count += 1
            all_issues.append(iss)

    summary = {
        "issue_breakdown": dict(issue_breakdown),
        "ready_for_training_count": valid_count + warning_count,
    }

    conn.execute(
        """
        INSERT INTO validation_runs
        (id, run_at, total_checked, valid_count, warning_count, invalid_count,
         duplicate_file_count, duplicate_audio_count, summary_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            run_id,
            run_at,
            len(recordings),
            valid_count,
            warning_count,
            invalid_count,
            duplicate_file_count,
            duplicate_audio_count,
            json.dumps(summary),
        ),
    )

    for iss in all_issues:
        conn.execute(
            """
            INSERT INTO validation_issues
            (validation_run_id, recording_id, filename, issue_type, severity, message, related_recording_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                run_id,
                iss["recording_id"],
                iss["filename"],
                iss["issue_type"],
                iss["severity"],
                iss["message"],
                iss["related_recording_id"],
            ),
        )

    log_activity(
        conn,
        "validation",
        "Dataset validation completed",
        f"Checked {len(recordings)} files: {valid_count} valid, {warning_count} warnings, {invalid_count} invalid.",
        "success" if invalid_count == 0 else "warning",
    )
    export_metadata_json(conn)

    return {
        "id": run_id,
        "run_at": run_at,
        "total_checked": len(recordings),
        "valid_count": valid_count,
        "warning_count": warning_count,
        "invalid_count": invalid_count,
        "duplicate_file_count": duplicate_file_count,
        "duplicate_audio_count": duplicate_audio_count,
        "summary": summary,
        "issues": all_issues,
    }


def cleanup_invalid_recordings(conn) -> dict[str, Any]:
    """Delete all recordings currently marked invalid from SQLite and disk."""
    rows = conn.execute(
        "SELECT id, filename, file_path FROM recordings WHERE validation_status = 'invalid'"
    ).fetchall()
    removed_ids: list[str] = []
    for row in rows:
        fpath = Path(row["file_path"])
        conn.execute("DELETE FROM recordings WHERE id = ?", (row["id"],))
        if fpath.exists() and fpath.is_file():
            try:
                fpath.unlink()
            except Exception:
                pass
        removed_ids.append(row["id"])

    if removed_ids:
        log_activity(
            conn,
            "validation_cleanup",
            "Removed invalid recordings",
            f"Cleaned up {len(removed_ids)} invalid recording(s) from dataset.",
            "warning",
        )
        export_metadata_json(conn)

    return {"removed_count": len(removed_ids), "removed_ids": removed_ids}
