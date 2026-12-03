"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { CategoryBadge, StatusBadge } from "@/components/StatusBadge";
import {
  API_BASE,
  apiFetch,
  CATEGORIES,
  formatPercent,
  formatTimestamp,
} from "@/lib/api";
import type { Category, PredictionResult } from "@/lib/types";

interface QueueResponse {
  confidence_threshold: number;
  pending_review: PredictionResult[];
  low_confidence: PredictionResult[];
  reviewed: PredictionResult[];
  stats: {
    total_predictions: number;
    pending_count: number;
    low_confidence_count: number;
    confirmed_count: number;
    corrected_count: number;
  };
}

export default function ContinuousLearningPage() {
  const [queue, setQueue] = useState<QueueResponse | null>(null);
  const [tab, setTab] = useState<"low" | "pending" | "reviewed">("low");
  const [addToDataset, setAddToDataset] = useState(true);
  const [labelSelections, setLabelSelections] = useState<Record<string, Category>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<QueueResponse>("/api/continuous-learning/queue");
      setQueue(res);
      const initial: Record<string, Category> = {};
      [...res.pending_review, ...res.low_confidence].forEach((p) => {
        initial[p.id] = p.predicted_category;
      });
      setLabelSelections((prev) => ({ ...initial, ...prev }));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load continuous learning queue."
      );
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadQueue();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadQueue]);

  const handleFeedback = async (
    pred: PredictionResult,
    action: "confirm" | "correct"
  ) => {
    setBusyId(pred.id);
    setError(null);
    setBanner(null);
    try {
      const chosen = labelSelections[pred.id] || pred.predicted_category;
      const res = await apiFetch<{
        prediction: PredictionResult;
        promoted_recording: { id: string } | null;
      }>(`/api/predictions/${pred.id}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          corrected_category: action === "correct" ? chosen : undefined,
          add_to_dataset: addToDataset,
        }),
      });
      setBanner(
        res.promoted_recording
          ? `Saved feedback (${res.prediction.feedback_status}) and added sample ${res.promoted_recording.id} to dataset.`
          : `Saved feedback (${res.prediction.feedback_status}).`
      );
      await loadQueue();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit feedback."
      );
    } finally {
      setBusyId(null);
    }
  };

  const activeList =
    !queue
      ? []
      : tab === "low"
      ? queue.low_confidence
      : tab === "pending"
      ? queue.pending_review
      : queue.reviewed;

  return (
    <div className="space-y-6">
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

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4">
          <div className="text-xs text-[#94A3B8]">Total Predictions</div>
          <div className="text-2xl font-bold text-[#F1F5F9] mt-1">
            {queue?.stats.total_predictions ?? 0}
          </div>
        </div>
        <div className="rounded-xl bg-[#12345A] border border-[#F59E0B]/40 p-4">
          <div className="text-xs text-[#94A3B8]">
            Low Confidence (&lt; {formatPercent(queue?.confidence_threshold ?? 0.65)})
          </div>
          <div className="text-2xl font-bold text-[#F59E0B] mt-1">
            {queue?.stats.low_confidence_count ?? 0}
          </div>
        </div>
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4">
          <div className="text-xs text-[#94A3B8]">Pending Review</div>
          <div className="text-2xl font-bold text-[#00D4FF] mt-1">
            {queue?.stats.pending_count ?? 0}
          </div>
        </div>
        <div className="rounded-xl bg-[#12345A] border border-[#22C55E]/40 p-4">
          <div className="text-xs text-[#94A3B8]">Confirmed</div>
          <div className="text-2xl font-bold text-[#22C55E] mt-1">
            {queue?.stats.confirmed_count ?? 0}
          </div>
        </div>
        <div className="rounded-xl bg-[#12345A] border border-[#A855F7]/40 p-4">
          <div className="text-xs text-[#94A3B8]">Corrected</div>
          <div className="text-2xl font-bold text-[#C084FC] mt-1">
            {queue?.stats.corrected_count ?? 0}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["low", `Low Confidence (${queue?.low_confidence.length ?? 0})`],
                ["pending", `All Pending (${queue?.pending_review.length ?? 0})`],
                ["reviewed", `Reviewed (${queue?.reviewed.length ?? 0})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                  tab === key
                    ? "bg-[#2563EB] text-white border-transparent"
                    : "bg-[#071426]/60 text-[#94A3B8] border-[#1E3A5F] hover:text-[#F1F5F9]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-[#F1F5F9] cursor-pointer">
              <input
                type="checkbox"
                checked={addToDataset}
                onChange={(e) => setAddToDataset(e.target.checked)}
              />
              Promote labeled samples to training dataset
            </label>
            <Link
              href="/training"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1D33] border border-[#00D4FF]/40 text-xs font-medium text-[#00D4FF]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retrain Model
            </Link>
          </div>
        </div>

        {activeList.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#1E3A5F] bg-[#071426]/40 p-10 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-[#22C55E] mx-auto" />
            <div className="text-sm font-medium text-[#F1F5F9]">
              No items in this review queue
            </div>
            <p className="text-xs text-[#94A3B8]">
              Run predictions in Live Recognition to populate the continuous learning feedback loop.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1D33] text-[#94A3B8]">
                <tr>
                  <th className="px-3 py-2.5">Audio</th>
                  <th className="px-3 py-2.5">Playback</th>
                  <th className="px-3 py-2.5">Model Prediction</th>
                  <th className="px-3 py-2.5">Confidence</th>
                  <th className="px-3 py-2.5">Status / Action</th>
                  <th className="px-3 py-2.5">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3A5F]">
                {activeList.map((p) => (
                  <tr key={p.id} className="bg-[#071426]/30">
                    <td className="px-3 py-3 text-[#F1F5F9] max-w-[160px] truncate">
                      {p.filename}
                    </td>
                    <td className="px-3 py-3">
                      {p.has_audio ? (
                        <audio
                          src={`${API_BASE}/api/predictions/${p.id}/audio`}
                          controls
                          preload="none"
                          className="h-8 w-44"
                        />
                      ) : (
                        <span className="text-[#94A3B8]">Unavailable</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <CategoryBadge category={p.predicted_category} />
                    </td>
                    <td className="px-3 py-3 font-mono text-[#F1F5F9]">
                      {formatPercent(p.confidence)}
                    </td>
                    <td className="px-3 py-3">
                      {p.feedback_status === "none" ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handleFeedback(p, "confirm")}
                            className="px-2.5 py-1.5 rounded bg-[#22C55E] hover:bg-green-500 text-[#071426] font-semibold"
                          >
                            Confirm
                          </button>
                          <select
                            value={labelSelections[p.id] || p.predicted_category}
                            onChange={(e) =>
                              setLabelSelections((prev) => ({
                                ...prev,
                                [p.id]: e.target.value as Category,
                              }))
                            }
                            className="px-2 py-1.5 rounded bg-[#0B1D33] border border-[#1E3A5F] text-[#F1F5F9]"
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handleFeedback(p, "correct")}
                            className="px-2.5 py-1.5 rounded bg-[#2563EB] hover:bg-blue-500 text-white font-medium"
                          >
                            Correct
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <StatusBadge status={p.feedback_status} />
                          {p.corrected_category && (
                            <CategoryBadge category={p.corrected_category} />
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-[#94A3B8]">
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
