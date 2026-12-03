"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  BellRing,
  CheckCircle2,
  Database,
  Mic,
  Music,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  BarDistributionChart,
  DonutChart,
  EmptyChartState,
  MultiLineChart,
} from "@/components/Charts";
import { CategoryBadge, StatusBadge } from "@/components/StatusBadge";
import {
  apiFetch,
  CATEGORY_COLORS,
  formatPercent,
  formatTimestamp,
} from "@/lib/api";
import type { OverviewData } from "@/lib/types";

export default function OverviewPage() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<OverviewData>("/api/overview");
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load overview metrics."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div
            key={idx}
            className="h-32 rounded-xl bg-[#12345A]/60 border border-[#1E3A5F] animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl bg-[#12345A] border border-[#EF4444]/40 p-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AlertCircle className="w-6 h-6 text-[#EF4444]" />
          <div>
            <h2 className="font-semibold text-[#F1F5F9]">
              Unable to reach SoundSense AI backend
            </h2>
            <p className="text-sm text-[#94A3B8]">{error}</p>
          </div>
        </div>
        <button
          onClick={loadOverview}
          className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const categorySlices = [
    {
      label: "Speech",
      value: data.speech_recordings,
      color: CATEGORY_COLORS.Speech,
    },
    {
      label: "Music",
      value: data.music_recordings,
      color: CATEGORY_COLORS.Music,
    },
    {
      label: "Alarm",
      value: data.alarm_recordings,
      color: CATEGORY_COLORS.Alarm,
    },
  ];

  const datasetValidationSlices = [
    {
      label: "Valid",
      value: data.validation_counts.valid || 0,
      color: "#22C55E",
    },
    {
      label: "Warning",
      value: data.validation_counts.warning || 0,
      color: "#F59E0B",
    },
    {
      label: "Invalid",
      value: data.validation_counts.invalid || 0,
      color: "#EF4444",
    },
    {
      label: "Pending",
      value: data.validation_counts.pending || 0,
      color: "#94A3B8",
    },
  ];

  const trainingHistory = data.latest_training?.history || [];
  const predictionDistSlices = [
    {
      label: "Speech",
      value: data.prediction_distribution.Speech || 0,
      color: CATEGORY_COLORS.Speech,
    },
    {
      label: "Music",
      value: data.prediction_distribution.Music || 0,
      color: CATEGORY_COLORS.Music,
    },
    {
      label: "Alarm",
      value: data.prediction_distribution.Alarm || 0,
      color: CATEGORY_COLORS.Alarm,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="text-xs text-[#94A3B8]">
          All metrics reflect live SQLite state and local model artifacts.
        </div>
        <button
          onClick={loadOverview}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#12345A] border border-[#1E3A5F] hover:border-[#00D4FF]/50 text-xs font-medium text-[#F1F5F9] transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Primary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-[#94A3B8] font-medium">
              Total Recordings
            </span>
            <Database className="w-4 h-4 text-[#00D4FF]" />
          </div>
          <div className="mt-2 text-3xl font-bold text-[#F1F5F9]">
            {data.total_recordings}
          </div>
          <div className="mt-2 text-xs text-[#94A3B8]">
            {data.validation_counts.valid || 0} valid •{" "}
            {data.validation_counts.invalid || 0} invalid
          </div>
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-[#94A3B8] font-medium">
              Speech Recordings
            </span>
            <Mic className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="mt-2 text-3xl font-bold text-[#F1F5F9]">
            {data.speech_recordings}
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-[#071426] overflow-hidden">
            <div
              className="h-full bg-[#2563EB]"
              style={{
                width: `${
                  data.total_recordings
                    ? (data.speech_recordings / data.total_recordings) * 100
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-[#94A3B8] font-medium">
              Music Recordings
            </span>
            <Music className="w-4 h-4 text-[#A855F7]" />
          </div>
          <div className="mt-2 text-3xl font-bold text-[#F1F5F9]">
            {data.music_recordings}
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-[#071426] overflow-hidden">
            <div
              className="h-full bg-[#A855F7]"
              style={{
                width: `${
                  data.total_recordings
                    ? (data.music_recordings / data.total_recordings) * 100
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-[#94A3B8] font-medium">
              Alarm Recordings
            </span>
            <BellRing className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div className="mt-2 text-3xl font-bold text-[#F1F5F9]">
            {data.alarm_recordings}
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-[#071426] overflow-hidden">
            <div
              className="h-full bg-[#F59E0B]"
              style={{
                width: `${
                  data.total_recordings
                    ? (data.alarm_recordings / data.total_recordings) * 100
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* System Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Dataset Validation</span>
            <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
          </div>
          {data.latest_validation ? (
            <>
              <div className="text-lg font-bold text-[#F1F5F9]">
                {data.latest_validation.valid_count}/
                {data.latest_validation.total_checked} Valid
              </div>
              <div className="text-xs text-[#94A3B8]">
                {data.latest_validation.warning_count} warnings •{" "}
                {data.latest_validation.invalid_count} invalid
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                {formatTimestamp(data.latest_validation.run_at)}
              </div>
            </>
          ) : (
            <div className="text-sm text-[#94A3B8] py-2">
              Not validated yet.{" "}
              <Link href="/data-collection" className="text-[#00D4FF] underline">
                Run check
              </Link>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Active Model</span>
            <Rocket className="w-4 h-4 text-[#00D4FF]" />
          </div>
          {data.active_model ? (
            <>
              <div className="text-lg font-bold text-[#00D4FF]">
                {data.active_model.version}
              </div>
              <div className="text-xs text-[#F1F5F9] truncate">
                {data.active_model.name}
              </div>
              <div className="text-xs text-[#94A3B8]">
                Val Acc: {formatPercent(data.active_model.val_accuracy)}
              </div>
            </>
          ) : (
            <div className="text-sm text-[#94A3B8] py-2">
              No active model.{" "}
              <Link href="/training" className="text-[#00D4FF] underline">
                Train CNN
              </Link>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Latest Training Run</span>
            <Activity className="w-4 h-4 text-[#2563EB]" />
          </div>
          {data.latest_training ? (
            <>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-[#F1F5F9]">
                  {data.latest_training.model_version || data.latest_training.id}
                </span>
                <StatusBadge status={data.latest_training.status} />
              </div>
              <div className="text-xs text-[#94A3B8]">
                Epoch {data.latest_training.current_epoch}/
                {data.latest_training.epochs_requested}
              </div>
              <div className="text-xs text-[#94A3B8]">
                Val Acc: {formatPercent(data.latest_training.final_val_accuracy)}
              </div>
            </>
          ) : (
            <div className="text-sm text-[#94A3B8] py-2">
              No training runs recorded.
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Latest Evaluation</span>
            <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
          </div>
          {data.latest_evaluation ? (
            <>
              <div className="text-lg font-bold text-[#22C55E]">
                {formatPercent(data.latest_evaluation.accuracy)}
              </div>
              <div className="text-xs text-[#94A3B8]">
                Macro F1: {formatPercent(data.latest_evaluation.f1_macro)}
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                {data.latest_evaluation.model_version} (
                {data.latest_evaluation.sample_count} samples)
              </div>
            </>
          ) : (
            <div className="text-sm text-[#94A3B8] py-2">
              No evaluations recorded.
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Prediction Count</span>
            <Sparkles className="w-4 h-4 text-[#A855F7]" />
          </div>
          <div className="text-lg font-bold text-[#F1F5F9]">
            {data.prediction_count}
          </div>
          <div className="text-xs text-[#94A3B8]">
            {data.prediction_count > 0
              ? `Speech ${data.prediction_distribution.Speech || 0} • Music ${
                  data.prediction_distribution.Music || 0
                } • Alarm ${data.prediction_distribution.Alarm || 0}`
              : "No predictions logged yet"}
          </div>
        </div>
      </div>

      {/* Distribution Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Category Distribution
            </h2>
            <span className="text-xs text-[#94A3B8]">Speech / Music / Alarm</span>
          </div>
          <DonutChart
            data={categorySlices}
            centerLabel="Recordings"
            centerValue={data.total_recordings}
            emptyMessage="No recordings in dataset yet. Upload or record audio in Data Collection."
          />
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Dataset Distribution (Validation Status)
            </h2>
            <span className="text-xs text-[#94A3B8]">Quality Gate</span>
          </div>
          <DonutChart
            data={datasetValidationSlices}
            centerLabel="Checked"
            centerValue={data.total_recordings}
            emptyMessage="Dataset is empty. Add audio files to view validation distribution."
          />
        </div>
      </div>

      {/* Model Accuracy & Training Loss Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Model Accuracy History
            </h2>
            <span className="text-xs text-[#94A3B8]">Across Versions</span>
          </div>
          <MultiLineChart
            labels={data.model_accuracy_history.map((m) => m.version)}
            yMin={0}
            yMax={1}
            valueFormatter={(v) => `${(v * 100).toFixed(0)}%`}
            series={[
              {
                name: "Train Acc",
                color: "#2563EB",
                values: data.model_accuracy_history.map((m) => m.train_accuracy),
              },
              {
                name: "Val Acc",
                color: "#00D4FF",
                values: data.model_accuracy_history.map((m) => m.val_accuracy),
              },
              {
                name: "Test Acc",
                color: "#22C55E",
                values: data.model_accuracy_history.map((m) => m.test_accuracy),
              },
            ]}
            emptyMessage="No trained models yet. Train a CNN model to track accuracy across versions."
          />
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Training Loss ({data.latest_training?.model_version || "Latest Run"})
            </h2>
            <span className="text-xs text-[#94A3B8]">Per Epoch</span>
          </div>
          <MultiLineChart
            labels={trainingHistory.map((h) => `E${h.epoch}`)}
            yMin={0}
            valueFormatter={(v) => v.toFixed(3)}
            series={[
              {
                name: "Train Loss",
                color: "#F59E0B",
                values: trainingHistory.map((h) => h.loss),
              },
              {
                name: "Val Loss",
                color: "#A855F7",
                values: trainingHistory.map((h) => h.val_loss),
              },
            ]}
            emptyMessage="No training loss history yet. Start a training job in Model Training."
          />
        </div>
      </div>

      {/* Prediction History & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Prediction History
            </h2>
            <Link
              href="/live-recognition"
              className="text-xs text-[#00D4FF] hover:underline"
            >
              Classify Audio →
            </Link>
          </div>

          {data.prediction_count === 0 ? (
            <EmptyChartState message="No predictions recorded yet. Run inference in Live Recognition." />
          ) : (
            <div className="space-y-4">
              <BarDistributionChart
                data={predictionDistSlices}
                valueFormatter={(v) => `${v} predictions`}
              />
              <div className="overflow-x-auto border border-[#1E3A5F] rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#0B1D33] text-[#94A3B8]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Audio</th>
                      <th className="px-3 py-2 font-medium">Prediction</th>
                      <th className="px-3 py-2 font-medium">Confidence</th>
                      <th className="px-3 py-2 font-medium">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E3A5F]">
                    {data.prediction_history.slice(0, 6).map((p) => (
                      <tr key={p.id} className="bg-[#071426]/30">
                        <td className="px-3 py-2 text-[#F1F5F9] truncate max-w-[150px]">
                          {p.filename}
                        </td>
                        <td className="px-3 py-2">
                          <CategoryBadge category={p.predicted_category} />
                        </td>
                        <td className="px-3 py-2 text-[#F1F5F9] font-mono">
                          {formatPercent(p.confidence)}
                        </td>
                        <td className="px-3 py-2 text-[#94A3B8]">
                          {formatTimestamp(p.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Recent Activity
            </h2>
            <span className="text-xs text-[#94A3B8]">Audit Log</span>
          </div>

          {data.recent_activity.length === 0 ? (
            <EmptyChartState message="No platform activity yet." />
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {data.recent_activity.map((act) => (
                <div
                  key={act.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg bg-[#071426]/50 border border-[#1E3A5F]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={act.status} />
                      <span className="text-sm font-medium text-[#F1F5F9] truncate">
                        {act.title}
                      </span>
                    </div>
                    {act.description && (
                      <p className="text-xs text-[#94A3B8] line-clamp-2">
                        {act.description}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] text-[#94A3B8] whitespace-nowrap">
                    {formatTimestamp(act.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
