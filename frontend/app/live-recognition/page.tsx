"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  FileAudio,
  Mic,
  Radio,
  Sparkles,
  Upload,
} from "lucide-react";
import { AudioRecorderWidget } from "@/components/AudioRecorderWidget";
import { WaveformBars } from "@/components/Charts";
import { CategoryBadge, StatusBadge } from "@/components/StatusBadge";
import {
  API_BASE,
  apiFetch,
  CATEGORIES,
  CATEGORY_COLORS,
  formatDuration,
  formatPercent,
  formatTimestamp,
} from "@/lib/api";
import type { Category, ModelVersion, PredictionResult } from "@/lib/types";

export default function LiveRecognitionPage() {
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [activeModel, setActiveModel] = useState<ModelVersion | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string>("active");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [micCapture, setMicCapture] = useState<{
    blob: Blob;
    filename: string;
  } | null>(null);

  const [classifying, setClassifying] = useState(false);
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [recentPredictions, setRecentPredictions] = useState<PredictionResult[]>([]);
  const [correctCategory, setCorrectCategory] = useState<Category>("Speech");
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      const [mRes, pRes] = await Promise.all([
        apiFetch<{ models: ModelVersion[]; active_model: ModelVersion | null }>(
          "/api/models"
        ),
        apiFetch<{ predictions: PredictionResult[] }>(
          "/api/predictions?limit=20"
        ),
      ]);
      setModels(mRes.models);
      setActiveModel(mRes.active_model);
      setRecentPredictions(pRes.predictions);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load recognition state."
      );
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadState();
    }, 0);
    return () => {
      window.clearTimeout(t);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [loadState, previewUrl]);

  const handleSelectFile = (file: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const runClassify = async (
    blobOrFile: Blob,
    filename: string,
    source: "upload" | "live_mic"
  ) => {
    setClassifying(true);
    setError(null);
    setBanner(null);
    try {
      const formData = new FormData();
      formData.append("file", blobOrFile, filename);
      formData.append("source", source);
      if (selectedModelId !== "active") {
        formData.append("model_id", selectedModelId);
      }

      const pred = await apiFetch<PredictionResult>(
        "/api/predictions/classify",
        {
          method: "POST",
          body: formData,
        }
      );
      setResult(pred);
      setCorrectCategory(pred.predicted_category);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Classification failed.");
    } finally {
      setClassifying(false);
    }
  };

  const submitQuickFeedback = async (action: "confirm" | "correct") => {
    if (!result) return;
    setFeedbackSaving(true);
    setError(null);
    try {
      const res = await apiFetch<{
        prediction: PredictionResult;
        promoted_recording: { id: string } | null;
      }>(`/api/predictions/${result.id}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          corrected_category:
            action === "correct" ? correctCategory : undefined,
          add_to_dataset: true,
        }),
      });
      setResult((prev) =>
        prev
          ? {
              ...prev,
              feedback_status: res.prediction.feedback_status,
              corrected_category: res.prediction.corrected_category,
            }
          : null
      );
      setBanner(
        res.promoted_recording
          ? `Feedback recorded (${res.prediction.feedback_status}) and sample promoted to dataset (${res.promoted_recording.id}).`
          : `Feedback recorded (${res.prediction.feedback_status}).`
      );
      await loadState();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save feedback."
      );
    } finally {
      setFeedbackSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {!activeModel && models.length === 0 && (
        <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-[#FBBF24]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>
              No trained CNN model is available yet. Train and deploy a model first to run Live Recognition.
            </span>
          </div>
          <Link
            href="/training"
            className="px-4 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-medium shrink-0"
          >
            Go to Training
          </Link>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 px-4 py-3 text-sm text-[#F87171]">
          {error}
        </div>
      )}
      {banner && (
        <div className="rounded-xl bg-[#22C55E]/10 border border-[#22C55E]/40 px-4 py-3 text-sm text-[#4ADE80]">
          {banner}
        </div>
      )}

      {/* Model Selector */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-[#F1F5F9]">
          <Radio className="w-4 h-4 text-[#00D4FF]" />
          Target Inference Model
        </div>
        <select
          value={selectedModelId}
          onChange={(e) => setSelectedModelId(e.target.value)}
          className="px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
        >
          <option value="active">
            {activeModel
              ? `Active Deployed (${activeModel.version} — ${activeModel.name})`
              : "Active Deployed (None)"}
          </option>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.version} — {m.name} ({m.status})
            </option>
          ))}
        </select>
      </div>

      {/* Input Methods */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* File Upload Inference */}
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Upload className="w-5 h-5 text-[#00D4FF]" />
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Classify Uploaded Audio
            </h2>
          </div>

          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#1E3A5F] bg-[#071426]/50 hover:border-[#00D4FF]/60 p-6 cursor-pointer transition-colors">
            <FileAudio className="w-8 h-8 text-[#00D4FF] mb-2" />
            <span className="text-sm font-medium text-[#F1F5F9]">
              {selectedFile ? selectedFile.name : "Choose an audio file to classify"}
            </span>
            <span className="text-xs text-[#94A3B8] mt-1">
              WAV, MP3, FLAC, OGG, M4A, WebM
            </span>
            <input
              type="file"
              accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac,.webm,.opus"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleSelectFile(f);
                e.target.value = "";
              }}
            />
          </label>

          {previewUrl && (
            <audio src={previewUrl} controls className="w-full h-10" />
          )}

          <button
            type="button"
            disabled={!selectedFile || classifying || (!activeModel && selectedModelId === "active")}
            onClick={() =>
              selectedFile &&
              runClassify(selectedFile, selectedFile.name, "upload")
            }
            className="w-full py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50"
          >
            {classifying ? "Running CNN Inference..." : "Classify Uploaded Audio"}
          </button>
        </div>

        {/* Live Microphone Inference */}
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Mic className="w-5 h-5 text-[#00D4FF]" />
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Classify Microphone Capture
            </h2>
          </div>

          <AudioRecorderWidget
            onRecorded={(blob, filename) => {
              setMicCapture({ blob, filename });
              if (activeModel || selectedModelId !== "active") {
                runClassify(blob, filename, "live_mic");
              }
            }}
          />

          {micCapture && (
            <button
              type="button"
              disabled={classifying || (!activeModel && selectedModelId === "active")}
              onClick={() =>
                runClassify(micCapture.blob, micCapture.filename, "live_mic")
              }
              className="w-full py-2 rounded-lg bg-[#00D4FF] hover:bg-cyan-300 text-[#071426] font-semibold text-sm disabled:opacity-50"
            >
              {classifying ? "Classifying..." : "Re-run Classification on Mic Capture"}
            </button>
          )}
        </div>
      </div>

      {/* Classification Result Card */}
      {result && (
        <div className="rounded-xl bg-[#12345A] border border-[#00D4FF]/50 p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-[#00D4FF] uppercase tracking-wider font-semibold">
                <Sparkles className="w-4 h-4" />
                Prediction Result
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className="text-3xl font-bold"
                  style={{ color: CATEGORY_COLORS[result.predicted_category] }}
                >
                  {result.predicted_category}
                </span>
                <span className="text-xl font-mono font-semibold text-[#F1F5F9]">
                  {formatPercent(result.confidence)}
                </span>
                {result.low_confidence && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs bg-[#F59E0B]/20 text-[#FBBF24] border border-[#F59E0B]/40">
                    Low Confidence (&lt; {formatPercent(result.confidence_threshold)})
                  </span>
                )}
              </div>
              <div className="text-xs text-[#94A3B8]">
                File: {result.filename} • Model: {result.model_version} • Latency:{" "}
                {result.inference_time_ms} ms • Duration:{" "}
                {formatDuration(result.duration || 0)}
              </div>
            </div>

            {result.feedback_status === "none" ? (
              <div className="flex flex-wrap items-center gap-2 bg-[#071426]/60 border border-[#1E3A5F] p-2.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => submitQuickFeedback("confirm")}
                  disabled={feedbackSaving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#22C55E] hover:bg-green-500 text-[#071426] font-semibold text-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  Confirm & Add to Dataset
                </button>
                <select
                  value={correctCategory}
                  onChange={(e) => setCorrectCategory(e.target.value as Category)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-xs text-[#F1F5F9]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => submitQuickFeedback("correct")}
                  disabled={feedbackSaving}
                  className="px-3 py-1.5 rounded-lg bg-[#A855F7] hover:bg-purple-500 text-white text-xs font-medium"
                >
                  Correct Label
                </button>
              </div>
            ) : (
              <StatusBadge status={result.feedback_status} />
            )}
          </div>

          <WaveformBars
            peaks={result.waveform || []}
            color={CATEGORY_COLORS[result.predicted_category]}
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {CATEGORIES.map((cat) => {
              const prob = result.probabilities[cat] ?? 0;
              return (
                <div
                  key={cat}
                  className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F1F5F9]">{cat}</span>
                    <span className="font-mono text-[#F1F5F9]">
                      {formatPercent(prob)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#0B1D33] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(2, prob * 100)}%`,
                        backgroundColor: CATEGORY_COLORS[cat],
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recent Predictions Log */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-3">
        <h3 className="text-base font-semibold text-[#F1F5F9]">
          Recent Predictions ({recentPredictions.length})
        </h3>
        {recentPredictions.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">
            No classifications recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1D33] text-[#94A3B8]">
                <tr>
                  <th className="px-3 py-2.5">Audio</th>
                  <th className="px-3 py-2.5">Playback</th>
                  <th className="px-3 py-2.5">Predicted</th>
                  <th className="px-3 py-2.5">Confidence</th>
                  <th className="px-3 py-2.5">Model</th>
                  <th className="px-3 py-2.5">Latency</th>
                  <th className="px-3 py-2.5">Feedback</th>
                  <th className="px-3 py-2.5">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3A5F]">
                {recentPredictions.map((p) => (
                  <tr key={p.id} className="bg-[#071426]/30">
                    <td className="px-3 py-2.5 text-[#F1F5F9] max-w-[160px] truncate">
                      {p.filename}
                    </td>
                    <td className="px-3 py-2.5">
                      {p.has_audio ? (
                        <audio
                          src={`${API_BASE}/api/predictions/${p.id}/audio`}
                          controls
                          preload="none"
                          className="h-7 w-40"
                        />
                      ) : (
                        <span className="text-[#94A3B8]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <CategoryBadge category={p.predicted_category} />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[#F1F5F9]">
                      {formatPercent(p.confidence)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[#00D4FF]">
                      {p.model_version || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-[#94A3B8]">
                      {p.inference_time_ms} ms
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={p.feedback_status} />
                    </td>
                    <td className="px-3 py-2.5 text-[#94A3B8]">
                      {formatTimestamp(p.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
