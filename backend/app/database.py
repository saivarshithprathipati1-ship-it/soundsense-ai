import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Generator

from app.config import DB_PATH, DEFAULT_SETTINGS, METADATA_JSON_PATH, ensure_storage_dirs


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    path = db_path or DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session(db_path: Path | None = None) -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path | None = None) -> None:
    ensure_storage_dirs()
    with db_session(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS recordings (
                id TEXT PRIMARY KEY,
                filename TEXT NOT NULL,
                stored_filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                category TEXT NOT NULL,
                duration REAL DEFAULT 0.0,
                file_size INTEGER DEFAULT 0,
                sample_rate INTEGER DEFAULT 0,
                channels INTEGER DEFAULT 0,
                format TEXT DEFAULT '',
                upload_timestamp TEXT NOT NULL,
                source TEXT NOT NULL,
                validation_status TEXT NOT NULL DEFAULT 'pending',
                validation_notes TEXT NOT NULL DEFAULT '[]',
                file_hash TEXT DEFAULT '',
                audio_hash TEXT DEFAULT '',
                rms_energy REAL DEFAULT 0.0,
                split_group TEXT NOT NULL DEFAULT 'unassigned'
            );

            CREATE TABLE IF NOT EXISTS label_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                recording_id TEXT NOT NULL,
                old_category TEXT,
                new_category TEXT NOT NULL,
                reason TEXT DEFAULT '',
                changed_at TEXT NOT NULL,
                FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS validation_runs (
                id TEXT PRIMARY KEY,
                run_at TEXT NOT NULL,
                total_checked INTEGER NOT NULL,
                valid_count INTEGER NOT NULL,
                warning_count INTEGER NOT NULL,
                invalid_count INTEGER NOT NULL,
                duplicate_file_count INTEGER NOT NULL,
                duplicate_audio_count INTEGER NOT NULL,
                summary_json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS validation_issues (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                validation_run_id TEXT NOT NULL,
                recording_id TEXT,
                filename TEXT,
                issue_type TEXT NOT NULL,
                severity TEXT NOT NULL,
                message TEXT NOT NULL,
                related_recording_id TEXT,
                FOREIGN KEY (validation_run_id) REFERENCES validation_runs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS training_runs (
                id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                model_version TEXT,
                started_at TEXT NOT NULL,
                completed_at TEXT,
                epochs_requested INTEGER NOT NULL,
                current_epoch INTEGER NOT NULL DEFAULT 0,
                batch_size INTEGER NOT NULL,
                learning_rate REAL NOT NULL,
                dataset_count INTEGER NOT NULL DEFAULT 0,
                train_count INTEGER NOT NULL DEFAULT 0,
                val_count INTEGER NOT NULL DEFAULT 0,
                test_count INTEGER NOT NULL DEFAULT 0,
                class_counts_json TEXT NOT NULL DEFAULT '{}',
                history_json TEXT NOT NULL DEFAULT '[]',
                final_accuracy REAL,
                final_val_accuracy REAL,
                final_loss REAL,
                final_val_loss REAL,
                error_message TEXT,
                config_json TEXT NOT NULL DEFAULT '{}'
            );

            CREATE TABLE IF NOT EXISTS models (
                id TEXT PRIMARY KEY,
                version TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                training_run_id TEXT,
                file_path TEXT NOT NULL,
                created_at TEXT NOT NULL,
                architecture TEXT NOT NULL,
                categories_json TEXT NOT NULL,
                input_shape_json TEXT NOT NULL,
                train_accuracy REAL,
                val_accuracy REAL,
                test_accuracy REAL,
                f1_score REAL,
                is_active INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'ready',
                notes TEXT DEFAULT '',
                config_json TEXT NOT NULL DEFAULT '{}'
            );

            CREATE TABLE IF NOT EXISTS evaluations (
                id TEXT PRIMARY KEY,
                model_id TEXT NOT NULL,
                model_version TEXT NOT NULL,
                evaluated_at TEXT NOT NULL,
                dataset_split TEXT NOT NULL,
                sample_count INTEGER NOT NULL,
                accuracy REAL NOT NULL,
                precision_macro REAL NOT NULL,
                recall_macro REAL NOT NULL,
                f1_macro REAL NOT NULL,
                per_class_json TEXT NOT NULL,
                confusion_matrix_json TEXT NOT NULL,
                misclassified_json TEXT NOT NULL,
                plot_path TEXT,
                FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS predictions (
                id TEXT PRIMARY KEY,
                model_id TEXT,
                model_version TEXT,
                recording_id TEXT,
                filename TEXT,
                source TEXT NOT NULL,
                predicted_category TEXT NOT NULL,
                confidence REAL NOT NULL,
                probabilities_json TEXT NOT NULL,
                inference_time_ms REAL NOT NULL,
                created_at TEXT NOT NULL,
                feedback_status TEXT NOT NULL DEFAULT 'none',
                corrected_category TEXT,
                audio_path TEXT
            );

            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT DEFAULT '',
                status TEXT NOT NULL DEFAULT 'info',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )

        # Ensure default settings exist
        now = utc_now()
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                """
                INSERT OR IGNORE INTO app_settings (key, value_json, updated_at)
                VALUES (?, ?, ?)
                """,
                (key, json.dumps(value), now),
            )


def get_all_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value_json FROM app_settings").fetchall()
    settings = dict(DEFAULT_SETTINGS)
    for row in rows:
        try:
            settings[row["key"]] = json.loads(row["value_json"])
        except json.JSONDecodeError:
            pass
    return settings


def update_settings(conn: sqlite3.Connection, updates: dict[str, Any]) -> dict[str, Any]:
    now = utc_now()
    for key, value in updates.items():
        if key in DEFAULT_SETTINGS:
            conn.execute(
                """
                INSERT INTO app_settings (key, value_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
                """,
                (key, json.dumps(value), now),
            )
    return get_all_settings(conn)


def log_activity(
    conn: sqlite3.Connection,
    event_type: str,
    title: str,
    description: str = "",
    status: str = "info",
) -> None:
    conn.execute(
        """
        INSERT INTO activity_logs (event_type, title, description, status, created_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (event_type, title, description, status, utc_now()),
    )


def export_metadata_json(conn: sqlite3.Connection, target_path: Path | None = None) -> None:
    """Persist compatible local JSON recording metadata mirror."""
    path = target_path or METADATA_JSON_PATH
    rows = conn.execute(
        """
        SELECT id, filename, stored_filename, file_path, category, duration, file_size,
               sample_rate, channels, format, upload_timestamp, source,
               validation_status, validation_notes, file_hash, audio_hash, rms_energy, split_group
        FROM recordings
        ORDER BY upload_timestamp DESC
        """
    ).fetchall()
    records = []
    for r in rows:
        item = dict(r)
        try:
            item["validation_notes"] = json.loads(item["validation_notes"])
        except Exception:
            item["validation_notes"] = []
        records.append(item)

    payload = {
        "schema_version": "1.0",
        "exported_at": utc_now(),
        "total_recordings": len(records),
        "recordings": records,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
