"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  BrainCircuit,
  Play,
  Square,
} from "lucide-react";
import { MultiLineChart } from "@/components/Charts";
import { StatusBadge } from "@/components/StatusBadge";
import {
  apiFetch,
  CATEGORY_COLORS,
  formatPercent,
  formatTimestamp,
} from "@/lib/api";
import type { AppSettings, OverviewData, TrainingRun } from "@/lib/types";

export default function ModelTrainingPage() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [runs, setRuns] = useState<TrainingRun[]>([]);
  const [selectedRun, setSelectedRun] = useState<TrainingRun | null>(null);
  const [trainingActive, setTrainingActive] = useState(false);

  // Training form
  const [modelName, setModelName] = useState("SoundSense CNN");
  const [epochs, setEpochs] = useState(15);
  const [batchSize, setBatchSize] = useState(16);
  const [learningRate, setLearningRate] = useState(0.001);
  const [valSplit, setValSplit] = useState(0.2);
  const [testSplit, setTestSplit] = useState(0.15);
  const [useAugmentation, setUseAugmentation] = useState(true);
  const [notes, setNotes] = useState("");

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [ov, runsRes] = await Promise.all([
        apiFetch<OverviewData>("/api/overview"),
        apiFetch<{ runs: TrainingRun[]; training_active: boolean }>(
          "/api/training/runs"
        ),
      ]);
      setOverview(ov);
      setRuns(runsRes.runs);
      setTrainingActive(runsRes.training_active);
      if (runsRes.runs.length > 0) {
        setSelectedRun((prev) => {
          if (!prev) return runsRes.runs[0];
          return runsRes.runs.find((r) => r.id === prev.id) || runsRes.runs[0];
        });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load training state."
      );
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData();
    }, 0);
    if (!settingsLoaded) {
      apiFetch<{ settings: AppSettings }>("/api/settings")
        .then((res) => {
          setEpochs(res.settings.default_epochs);
          setBatchSize(res.settings.default_batch_size);
          setLearningRate(res.settings.default_learning_rate);
          setValSplit(res.settings.validation_split);
          setTestSplit(res.settings.test_split);
          setSettingsLoaded(true);
        })
        .catch(() => {});
    }
    return () => window.clearTimeout(t);
  }, [loadData, settingsLoaded]);

  useEffect(() => {
    if (!trainingActive) return;
    const id = window.setInterval(loadData, 1500);
    return () => window.clearInterval(id);
  }, [trainingActive, loadData]);

  const handleStartTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    setStarting(true);
    setError(null);
    try {
      const run = await apiFetch<TrainingRun>("/api/training/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model_name: modelName.trim() || "SoundSense CNN",
          epochs,
          batch_size: batchSize,
          learning_rate: learningRate,
          validation_split: valSplit,
          test_split: testSplit,
          use_augmentation: useAugmentation,
          notes,
        }),
      });
      setSelectedRun(run);
      setTrainingActive(true);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to start training."
      );
    } finally {
      setStarting(false);
    }
  };

  const handleCancel = async (runId: string) => {
    try {
      await apiFetch(`/api/training/runs/${runId}/cancel`, { method: "POST" });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to cancel.");
    }
  };

  const activeRun =
    runs.find((r) => r.status === "preparing" || r.status === "training") ||
    null;
  const displayedRun = activeRun || selectedRun;
  const history = displayedRun?.history || [];

  const speechCount = overview?.speech_recordings || 0;
  const musicCount = overview?.music_recordings || 0;
  const alarmCount = overview?.alarm_recordings || 0;
  const datasetReady = speechCount >= 2 && musicCount >= 2 && alarmCount >= 2;

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 px-4 py-3 text-sm text-[#F87171] flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Dataset Readiness Bar */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Training Dataset Readiness
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Requires at least 2 non-invalid recordings per category (Speech, Music, Alarm).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {(
              [
                ["Speech", speechCount],
                ["Music", musicCount],
                ["Alarm", alarmCount],
              ] as const
            ).map(([cat, count]) => (
              <div
                key={cat}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#071426]/60 border border-[#1E3A5F]"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: CATEGORY_COLORS[cat] }}
                />
                <span className="text-[#94A3B8]">{cat}:</span>
                <span
                  className={`font-bold ${
                    count >= 2 ? "text-[#F1F5F9]" : "text-[#F59E0B]"
                  }`}
                >
                  {count}
                </span>
              </div>
            ))}
            <StatusBadge status={datasetReady ? "valid" : "warning"} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Training Config Form */}
        <form
          onSubmit={handleStartTraining}
          className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <BrainCircuit className="w-5 h-5 text-[#00D4FF]" />
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              CNN Training Configuration
            </h2>
          </div>

          <div className="space-y-3 text-sm">
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">
                Model Name
              </label>
              <input
                type="text"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-[#F1F5F9]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">
                  Epochs
                </label>
                <input
                  type="number"
                  min={2}
                  max={200}
                  value={epochs}
                  onChange={(e) => setEpochs(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">
                  Batch Size
                </label>
                <input
                  type="number"
                  min={2}
                  max={128}
                  value={batchSize}
                  onChange={(e) => setBatchSize(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-[#F1F5F9]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">
                  Learning Rate
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min={0.00001}
                  max={0.1}
                  value={learningRate}
                  onChange={(e) => setLearningRate(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-[#F1F5F9] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">
                  Val Split
                </label>
                <input
                  type="number"
                  step="0.05"
                  min={0.1}
                  max={0.4}
                  value={valSplit}
                  onChange={(e) => setValSplit(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-[#F1F5F9] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">
                  Test Split
                </label>
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  max={0.3}
                  value={testSplit}
                  onChange={(e) => setTestSplit(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-[#F1F5F9] text-xs"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 pt-1 text-xs text-[#F1F5F9] cursor-pointer">
              <input
                type="checkbox"
                checked={useAugmentation}
                onChange={(e) => setUseAugmentation(e.target.checked)}
                className="rounded border-[#1E3A5F] bg-[#071426]"
              />
              Enable waveform augmentation (time shift, gain, Gaussian noise)
            </label>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">
                Training Notes (optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Added ambient alarm samples..."
                className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-xs text-[#F1F5F9]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={starting || trainingActive || !datasetReady}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            {trainingActive
              ? "Training In Progress..."
              : starting
              ? "Launching Job..."
              : "Start CNN Training"}
          </button>
        </form>

        {/* Live Monitor & Charts */}
        <div className="xl:col-span-2 space-y-6">
          <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
            {displayedRun ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Activity className="w-5 h-5 text-[#00D4FF]" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#F1F5F9]">
                          {displayedRun.model_version || displayedRun.id}
                        </span>
                        <StatusBadge status={displayedRun.status} />
                      </div>
                      <div className="text-xs text-[#94A3B8]">
                        Train: {displayedRun.train_count} tensors • Val:{" "}
                        {displayedRun.val_count} • Test: {displayedRun.test_count}
                      </div>
                    </div>
                  </div>

                  {(displayedRun.status === "preparing" ||
                    displayedRun.status === "training") && (
                    <button
                      type="button"
                      onClick={() => handleCancel(displayedRun.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EF4444] hover:bg-red-600 text-white text-xs font-medium"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      Stop Training
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-[#94A3B8]">
                    <span>
                      Epoch {displayedRun.current_epoch} /{" "}
                      {displayedRun.epochs_requested}
                    </span>
                    <span className="font-mono text-[#00D4FF]">
                      Val Acc: {formatPercent(displayedRun.final_val_accuracy)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#071426] border border-[#1E3A5F] overflow-hidden">
                    <div
                      className="h-full bg-[#00D4FF] transition-all duration-300"
                      style={{
                        width: `${
                          displayedRun.epochs_requested
                            ? (displayedRun.current_epoch /
                                displayedRun.epochs_requested) *
                              100
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {displayedRun.error_message && (
                  <div className="rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 p-3 text-xs text-[#F87171]">
                    {displayedRun.error_message}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2">
                  <div>
                    <div className="text-xs font-medium text-[#94A3B8] mb-2">
                      Accuracy Curve
                    </div>
                    <MultiLineChart
                      labels={history.map((h) => `E${h.epoch}`)}
                      yMin={0}
                      yMax={1}
                      valueFormatter={(v) => `${(v * 100).toFixed(0)}%`}
                      series={[
                        {
                          name: "Train Acc",
                          color: "#2563EB",
                          values: history.map((h) => h.accuracy),
                        },
                        {
                          name: "Val Acc",
                          color: "#00D4FF",
                          values: history.map((h) => h.val_accuracy),
                        },
                      ]}
                      emptyMessage="Waiting for first completed epoch..."
                    />
                  </div>

                  <div>
                    <div className="text-xs font-medium text-[#94A3B8] mb-2">
                      Loss Curve
                    </div>
                    <MultiLineChart
                      labels={history.map((h) => `E${h.epoch}`)}
                      yMin={0}
                      valueFormatter={(v) => v.toFixed(3)}
                      series={[
                        {
                          name: "Train Loss",
                          color: "#F59E0B",
                          values: history.map((h) => h.loss),
                        },
                        {
                          name: "Val Loss",
                          color: "#A855F7",
                          values: history.map((h) => h.val_loss),
                        },
                      ]}
                      emptyMessage="Waiting for first completed epoch..."
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center space-y-2">
                <BrainCircuit className="w-8 h-8 text-[#94A3B8] mx-auto" />
                <div className="text-sm font-medium text-[#F1F5F9]">
                  No training runs recorded yet
                </div>
                <p className="text-xs text-[#94A3B8]">
                  Configure parameters on the left and start your first TensorFlow CNN training run.
                </p>
              </div>
            )}
          </div>

          {/* Past Training Runs Table */}
          <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">
              Training Runs ({runs.length})
            </h3>
            {runs.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">
                Completed and running jobs will appear here.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#0B1D33] text-[#94A3B8]">
                    <tr>
                      <th className="px-3 py-2.5">Version</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Epochs</th>
                      <th className="px-3 py-2.5">Train Acc</th>
                      <th className="px-3 py-2.5">Val Acc</th>
                      <th className="px-3 py-2.5">Started</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E3A5F]">
                    {runs.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => setSelectedRun(r)}
                        className={`cursor-pointer transition-colors ${
                          displayedRun?.id === r.id
                            ? "bg-[#2563EB]/20"
                            : "bg-[#071426]/30 hover:bg-[#0B1D33]/70"
                        }`}
                      >
                        <td className="px-3 py-2.5 font-mono text-[#00D4FF]">
                          {r.model_version || r.id}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="px-3 py-2.5 text-[#F1F5F9]">
                          {r.current_epoch}/{r.epochs_requested}
                        </td>
                        <td className="px-3 py-2.5 text-[#F1F5F9]">
                          {formatPercent(r.final_accuracy)}
                        </td>
                        <td className="px-3 py-2.5 text-[#22C55E] font-semibold">
                          {formatPercent(r.final_val_accuracy)}
                        </td>
                        <td className="px-3 py-2.5 text-[#94A3B8]">
                          {formatTimestamp(r.started_at)}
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
    </div>
  );
}
