"use client";

import React, { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { AlertCircle, BarChart3, Play } from "lucide-react";
import { BarDistributionChart } from "@/components/Charts";
import { CategoryBadge } from "@/components/StatusBadge";
import {
  API_BASE,
  apiFetch,
  CATEGORY_COLORS,
  formatPercent,
  formatTimestamp,
} from "@/lib/api";
import type { EvaluationResult, ModelVersion } from "@/lib/types";

export default function ModelEvaluationPage() {
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [evaluations, setEvaluations] = useState<EvaluationResult[]>([]);
  const [selectedModelId, setSelectedModelId] = useState("");
  const [datasetSplit, setDatasetSplit] = useState<
    "test_split" | "valid_only" | "all"
  >("test_split");
  const [selectedEval, setSelectedEval] = useState<EvaluationResult | null>(
    null
  );

  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, eRes] = await Promise.all([
        apiFetch<{ models: ModelVersion[] }>("/api/models"),
        apiFetch<{ evaluations: EvaluationResult[] }>("/api/evaluations"),
      ]);
      setModels(mRes.models);
      setEvaluations(eRes.evaluations);
      if (mRes.models.length > 0 && !selectedModelId) {
        const active = mRes.models.find((m) => m.is_active) || mRes.models[0];
        setSelectedModelId(active.id);
      }
      if (eRes.evaluations.length > 0) {
        setSelectedEval((prev) => prev || eRes.evaluations[0]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load evaluation data."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedModelId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadData]);

  const handleRunEvaluation = async () => {
    if (!selectedModelId) return;
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<EvaluationResult>("/api/evaluations/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model_id: selectedModelId,
          dataset_split: datasetSplit,
        }),
      });
      setSelectedEval(res);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evaluation failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 px-4 py-3 text-sm text-[#F87171] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Trigger Evaluation Bar */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1.5">
              Model Version
            </label>
            <select
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
              disabled={models.length === 0}
              className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
            >
              {models.length === 0 ? (
                <option value="">No trained models available</option>
              ) : (
                models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.version} — {m.name} {m.is_active ? "(Active)" : ""}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1.5">
              Evaluation Dataset Split
            </label>
            <select
              value={datasetSplit}
              onChange={(e) =>
                setDatasetSplit(
                  e.target.value as "test_split" | "valid_only" | "all"
                )
              }
              className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
            >
              <option value="test_split">Held-out Test Split (fallback Valid)</option>
              <option value="valid_only">All Valid Recordings</option>
              <option value="all">All Readable Recordings</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRunEvaluation}
          disabled={running || !selectedModelId}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50 shrink-0"
        >
          <Play className="w-4 h-4" />
          {running ? "Evaluating..." : "Run Evaluation"}
        </button>
      </div>

      {loading && !selectedEval ? (
        <div className="h-64 rounded-xl bg-[#12345A]/50 animate-pulse" />
      ) : !selectedEval ? (
        <div className="rounded-xl bg-[#12345A] border border-dashed border-[#1E3A5F] p-12 text-center space-y-2">
          <BarChart3 className="w-8 h-8 text-[#94A3B8] mx-auto" />
          <div className="text-sm font-medium text-[#F1F5F9]">
            No evaluation results yet
          </div>
          <p className="text-xs text-[#94A3B8]">
            Train a CNN model and run evaluation to inspect confusion matrices and F1 scores.
          </p>
        </div>
      ) : (
        <>
          {/* Summary Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4">
              <div className="text-xs text-[#94A3B8]">Model Version</div>
              <div className="text-xl font-bold text-[#00D4FF] mt-1">
                {selectedEval.model_version}
              </div>
              <div className="text-[11px] text-[#94A3B8] mt-1">
                {selectedEval.sample_count} samples ({selectedEval.dataset_split})
              </div>
            </div>
            <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4">
              <div className="text-xs text-[#94A3B8]">Accuracy</div>
              <div className="text-2xl font-bold text-[#22C55E] mt-1">
                {formatPercent(selectedEval.accuracy)}
              </div>
            </div>
            <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4">
              <div className="text-xs text-[#94A3B8]">Macro Precision</div>
              <div className="text-2xl font-bold text-[#F1F5F9] mt-1">
                {formatPercent(selectedEval.precision_macro)}
              </div>
            </div>
            <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4">
              <div className="text-xs text-[#94A3B8]">Macro Recall</div>
              <div className="text-2xl font-bold text-[#F1F5F9] mt-1">
                {formatPercent(selectedEval.recall_macro)}
              </div>
            </div>
            <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4">
              <div className="text-xs text-[#94A3B8]">Macro F1 Score</div>
              <div className="text-2xl font-bold text-[#00D4FF] mt-1">
                {formatPercent(selectedEval.f1_macro)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Confusion Matrix */}
            <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#F1F5F9]">
                  Confusion Matrix
                </h3>
                <span className="text-xs text-[#94A3B8]">
                  Rows: True • Cols: Predicted
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-center border-collapse">
                  <thead>
                    <tr>
                      <th className="p-2 text-left text-[#94A3B8]">True \ Pred</th>
                      {selectedEval.categories.map((c) => (
                        <th key={c} className="p-2 text-[#F1F5F9] font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {selectedEval.confusion_matrix.map((row, i) => (
                      <tr key={i} className="border-t border-[#1E3A5F]">
                        <td className="p-2 text-left font-semibold text-[#F1F5F9]">
                          {selectedEval.categories[i]}
                        </td>
                        {row.map((val, j) => (
                          <td
                            key={j}
                            className={`p-3 font-mono font-bold rounded ${
                              i === j
                                ? "bg-[#22C55E]/20 text-[#4ADE80]"
                                : val > 0
                                ? "bg-[#EF4444]/15 text-[#F87171]"
                                : "bg-[#071426]/40 text-[#94A3B8]"
                            }`}
                          >
                            {val}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedEval.plot_url && (
                <div className="pt-2">
                  <div className="text-xs text-[#94A3B8] mb-2">
                    Matplotlib Confusion Matrix Export
                  </div>
                  <Image
                    src={`${API_BASE}${selectedEval.plot_url}`}
                    alt={`Confusion Matrix ${selectedEval.model_version}`}
                    width={676}
                    height={572}
                    className="w-full max-w-md mx-auto rounded-lg border border-[#1E3A5F] h-auto"
                  />
                </div>
              )}
            </div>

            {/* Per-Class Metrics */}
            <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-5">
              <h3 className="text-base font-semibold text-[#F1F5F9]">
                Per-Category Performance
              </h3>

              <BarDistributionChart
                data={selectedEval.categories.map((cat) => ({
                  label: `${cat} (F1)`,
                  value: selectedEval.per_class[cat]?.f1_score || 0,
                  color: CATEGORY_COLORS[cat],
                }))}
                valueFormatter={(v) => `${(v * 100).toFixed(1)}%`}
              />

              <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#0B1D33] text-[#94A3B8]">
                    <tr>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5">Precision</th>
                      <th className="px-3 py-2.5">Recall</th>
                      <th className="px-3 py-2.5">F1 Score</th>
                      <th className="px-3 py-2.5">Support</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E3A5F]">
                    {selectedEval.categories.map((cat) => {
                      const m = selectedEval.per_class[cat];
                      return (
                        <tr key={cat} className="bg-[#071426]/30">
                          <td className="px-3 py-2.5">
                            <CategoryBadge category={cat} />
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[#F1F5F9]">
                            {formatPercent(m?.precision)}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[#F1F5F9]">
                            {formatPercent(m?.recall)}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[#00D4FF] font-semibold">
                            {formatPercent(m?.f1_score)}
                          </td>
                          <td className="px-3 py-2.5 text-[#94A3B8]">
                            {m?.support ?? 0}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Misclassified Samples */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Misclassified Samples ({selectedEval.misclassified.length})
                </h4>
                {selectedEval.misclassified.length === 0 ? (
                  <p className="text-xs text-[#22C55E]">
                    Zero misclassifications on this evaluation split.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-[#1E3A5F]">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#0B1D33] text-[#94A3B8]">
                        <tr>
                          <th className="px-3 py-2">File</th>
                          <th className="px-3 py-2">True</th>
                          <th className="px-3 py-2">Predicted</th>
                          <th className="px-3 py-2">Conf.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E3A5F]">
                        {selectedEval.misclassified.map((mc, i) => (
                          <tr key={i} className="bg-[#071426]/30">
                            <td className="px-3 py-2 text-[#F1F5F9] truncate max-w-[140px]">
                              {mc.filename}
                            </td>
                            <td className="px-3 py-2">
                              <CategoryBadge category={mc.true_category} />
                            </td>
                            <td className="px-3 py-2">
                              <CategoryBadge category={mc.predicted_category} />
                            </td>
                            <td className="px-3 py-2 font-mono text-[#F1F5F9]">
                              {formatPercent(mc.confidence)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Past Evaluation Runs */}
          <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">
              Evaluation History ({evaluations.length})
            </h3>
            <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#0B1D33] text-[#94A3B8]">
                  <tr>
                    <th className="px-3 py-2">Model</th>
                    <th className="px-3 py-2">Split</th>
                    <th className="px-3 py-2">Samples</th>
                    <th className="px-3 py-2">Accuracy</th>
                    <th className="px-3 py-2">Macro F1</th>
                    <th className="px-3 py-2">Evaluated At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3A5F]">
                  {evaluations.map((ev) => (
                    <tr
                      key={ev.id}
                      onClick={() => setSelectedEval(ev)}
                      className={`cursor-pointer ${
                        selectedEval.id === ev.id
                          ? "bg-[#2563EB]/20"
                          : "bg-[#071426]/30 hover:bg-[#0B1D33]/70"
                      }`}
                    >
                      <td className="px-3 py-2 font-mono text-[#00D4FF]">
                        {ev.model_version}
                      </td>
                      <td className="px-3 py-2 text-[#F1F5F9]">
                        {ev.dataset_split}
                      </td>
                      <td className="px-3 py-2 text-[#94A3B8]">
                        {ev.sample_count}
                      </td>
                      <td className="px-3 py-2 text-[#22C55E] font-semibold">
                        {formatPercent(ev.accuracy)}
                      </td>
                      <td className="px-3 py-2 text-[#F1F5F9]">
                        {formatPercent(ev.f1_macro)}
                      </td>
                      <td className="px-3 py-2 text-[#94A3B8]">
                        {formatTimestamp(ev.evaluated_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
