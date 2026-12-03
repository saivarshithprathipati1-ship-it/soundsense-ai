import json
import uuid
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import tensorflow as tf
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    precision_recall_fscore_support,
)

from app.config import CATEGORIES, PLOTS_DIR
from app.database import get_all_settings, log_activity, utc_now
from app.services.audio_processor import extract_log_mel_spectrogram


def _generate_confusion_matrix_plot(
    cm: np.ndarray, model_version: str, eval_id: str
) -> Path:
    PLOTS_DIR.mkdir(parents=True, exist_ok=True)
    plot_path = PLOTS_DIR / f"cm_{model_version}_{eval_id}.png"

    fig, ax = plt.subplots(figsize=(5.2, 4.4), dpi=130)
    fig.patch.set_facecolor("#0B1D33")
    ax.set_facecolor("#12345A")

    im = ax.imshow(cm, interpolation="nearest", cmap="Blues")
    cbar = fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    cbar.ax.tick_params(colors="#94A3B8", labelsize=8)

    ax.set(
        xticks=np.arange(len(CATEGORIES)),
        yticks=np.arange(len(CATEGORIES)),
        xticklabels=CATEGORIES,
        yticklabels=CATEGORIES,
        ylabel="True Category",
        xlabel="Predicted Category",
        title=f"Confusion Matrix — {model_version}",
    )
    ax.title.set_color("#F1F5F9")
    ax.xaxis.label.set_color("#94A3B8")
    ax.yaxis.label.set_color("#94A3B8")
    ax.tick_params(colors="#F1F5F9", labelsize=9)

    thresh = cm.max() / 2.0 if cm.max() > 0 else 0.5
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            ax.text(
                j,
                i,
                format(int(cm[i, j]), "d"),
                ha="center",
                va="center",
                color="#FFFFFF" if cm[i, j] > thresh else "#071426" if cm[i, j] == 0 else "#F1F5F9",
                fontweight="bold",
                fontsize=11,
            )

    plt.tight_layout()
    fig.savefig(str(plot_path), facecolor=fig.get_facecolor())
    plt.close(fig)
    return plot_path


def evaluate_model_on_records(
    conn,
    model_row: dict[str, Any],
    dataset_split: str = "valid_only",
    loaded_model: tf.keras.Model | None = None,
) -> dict[str, Any]:
    model_path = Path(model_row["file_path"])
    if not model_path.exists():
        raise FileNotFoundError(f"Model weights not found at {model_path}")

    settings = get_all_settings(conn)
    try:
        model_cfg = json.loads(model_row.get("config_json") or "{}")
    except Exception:
        model_cfg = {}
    eval_settings = {**settings, **model_cfg}

    if dataset_split == "test_split":
        rows = conn.execute(
            "SELECT * FROM recordings WHERE split_group = 'test' AND validation_status != 'invalid'"
        ).fetchall()
        if not rows:
            rows = conn.execute(
                "SELECT * FROM recordings WHERE validation_status != 'invalid'"
            ).fetchall()
            dataset_split = "valid_only"
    elif dataset_split == "all":
        rows = conn.execute("SELECT * FROM recordings").fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM recordings WHERE validation_status != 'invalid'"
        ).fetchall()

    records = [dict(r) for r in rows if Path(r["file_path"]).exists()]
    if not records:
        raise ValueError("No readable audio recordings available for evaluation.")

    label_to_idx = {c: i for i, c in enumerate(CATEGORIES)}
    X_list: list[np.ndarray] = []
    y_true: list[int] = []
    valid_records: list[dict[str, Any]] = []

    for rec in records:
        if rec["category"] not in label_to_idx:
            continue
        try:
            spec = extract_log_mel_spectrogram(
                file_path=Path(rec["file_path"]), settings=eval_settings
            )
            X_list.append(spec)
            y_true.append(label_to_idx[rec["category"]])
            valid_records.append(rec)
        except Exception:
            continue

    if not X_list:
        raise ValueError("Failed to extract features from any recording for evaluation.")

    model = loaded_model or tf.keras.models.load_model(str(model_path))
    X = np.array(X_list, dtype=np.float32)
    y_true_arr = np.array(y_true, dtype=np.int32)
    probs = model.predict(X, verbose=0)
    y_pred_arr = np.argmax(probs, axis=1)

    acc = float(accuracy_score(y_true_arr, y_pred_arr))
    prec_macro, rec_macro, f1_macro, _ = precision_recall_fscore_support(
        y_true_arr, y_pred_arr, average="macro", zero_division=0
    )
    cm = confusion_matrix(y_true_arr, y_pred_arr, labels=list(range(len(CATEGORIES))))

    report = classification_report(
        y_true_arr,
        y_pred_arr,
        labels=list(range(len(CATEGORIES))),
        target_names=list(CATEGORIES),
        output_dict=True,
        zero_division=0,
    )

    per_class = {}
    for cat in CATEGORIES:
        entry = report.get(cat, {})
        per_class[cat] = {
            "precision": round(float(entry.get("precision", 0.0)), 4),
            "recall": round(float(entry.get("recall", 0.0)), 4),
            "f1_score": round(float(entry.get("f1-score", 0.0)), 4),
            "support": int(entry.get("support", 0)),
        }

    misclassified = []
    for idx, (yt, yp) in enumerate(zip(y_true_arr, y_pred_arr)):
        if yt != yp:
            rec = valid_records[idx]
            misclassified.append(
                {
                    "recording_id": rec["id"],
                    "filename": rec["filename"],
                    "true_category": CATEGORIES[int(yt)],
                    "predicted_category": CATEGORIES[int(yp)],
                    "confidence": round(float(probs[idx][int(yp)]), 4),
                }
            )

    eval_id = f"eval_{uuid.uuid4().hex[:10]}"
    eval_at = utc_now()
    plot_path = _generate_confusion_matrix_plot(cm, model_row["version"], eval_id)

    conn.execute(
        """
        INSERT INTO evaluations (
            id, model_id, model_version, evaluated_at, dataset_split, sample_count,
            accuracy, precision_macro, recall_macro, f1_macro,
            per_class_json, confusion_matrix_json, misclassified_json, plot_path
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            eval_id,
            model_row["id"],
            model_row["version"],
            eval_at,
            dataset_split,
            len(valid_records),
            round(acc, 4),
            round(float(prec_macro), 4),
            round(float(rec_macro), 4),
            round(float(f1_macro), 4),
            json.dumps(per_class),
            json.dumps(cm.tolist()),
            json.dumps(misclassified[:50]),
            str(plot_path),
        ),
    )

    # Update model metrics summary
    conn.execute(
        "UPDATE models SET test_accuracy = ?, f1_score = ? WHERE id = ?",
        (round(acc, 4), round(float(f1_macro), 4), model_row["id"]),
    )

    log_activity(
        conn,
        "evaluation",
        f"Evaluated model {model_row['version']}",
        f"Split: {dataset_split} ({len(valid_records)} samples) — Accuracy {acc * 100:.1f}%, Macro F1 {float(f1_macro) * 100:.1f}%.",
        "success",
    )

    return {
        "id": eval_id,
        "model_id": model_row["id"],
        "model_version": model_row["version"],
        "evaluated_at": eval_at,
        "dataset_split": dataset_split,
        "sample_count": len(valid_records),
        "accuracy": round(acc, 4),
        "precision_macro": round(float(prec_macro), 4),
        "recall_macro": round(float(rec_macro), 4),
        "f1_macro": round(float(f1_macro), 4),
        "per_class": per_class,
        "confusion_matrix": cm.tolist(),
        "categories": list(CATEGORIES),
        "misclassified": misclassified[:50],
        "plot_url": f"/api/evaluations/{eval_id}/plot",
    }
