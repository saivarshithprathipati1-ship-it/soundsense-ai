"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Archive, History, Rocket, Trash2 } from "lucide-react";
import { MultiLineChart } from "@/components/Charts";
import { ConfirmModal } from "@/components/ConfirmModal";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch, formatPercent, formatTimestamp } from "@/lib/api";
import type { ModelVersion } from "@/lib/types";

export default function ModelHistoryPage() {
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelVersion | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ models: ModelVersion[] }>("/api/models");
      setModels(res.models);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load model history."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadModels();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadModels]);

  const handleDeploy = async (m: ModelVersion) => {
    setError(null);
    setBanner(null);
    try {
      await apiFetch(`/api/models/${m.id}/deploy`, { method: "POST" });
      setBanner(`Deployed model ${m.version} as active.`);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Deploy failed.");
    }
  };

  const handleArchive = async (m: ModelVersion) => {
    setError(null);
    setBanner(null);
    try {
      await apiFetch(`/api/models/${m.id}/archive`, { method: "POST" });
      setBanner(`Archived model ${m.version}.`);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive failed.");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/models/${deleteTarget.id}`, { method: "DELETE" });
      setBanner(`Deleted model ${deleteTarget.version}.`);
      setDeleteTarget(null);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  };

  const chronological = [...models].reverse();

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

      {/* Version Performance Trend */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            Version Performance Trend
          </h2>
          <span className="text-xs text-[#94A3B8]">
            Chronological Comparison
          </span>
        </div>
        <MultiLineChart
          labels={chronological.map((m) => m.version)}
          yMin={0}
          yMax={1}
          valueFormatter={(v) => `${(v * 100).toFixed(0)}%`}
          series={[
            {
              name: "Val Accuracy",
              color: "#00D4FF",
              values: chronological.map((m) => m.val_accuracy),
            },
            {
              name: "Eval Accuracy",
              color: "#22C55E",
              values: chronological.map((m) => m.test_accuracy),
            },
            {
              name: "Macro F1",
              color: "#A855F7",
              values: chronological.map((m) => m.f1_score),
            },
          ]}
          emptyMessage="No model versions recorded yet."
        />
      </div>

      {/* Model Registry Table */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-[#00D4FF]" />
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            Model Registry ({models.length})
          </h2>
        </div>

        {loading ? (
          <div className="h-40 rounded-lg bg-[#071426]/40 animate-pulse" />
        ) : models.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#1E3A5F] bg-[#071426]/40 p-10 text-center text-xs text-[#94A3B8]">
            No model versions have been trained yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1D33] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Architecture</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Train Acc</th>
                  <th className="px-4 py-3">Val Acc</th>
                  <th className="px-4 py-3">Eval Acc</th>
                  <th className="px-4 py-3">Macro F1</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3A5F]">
                {models.map((m) => (
                  <tr key={m.id} className="bg-[#071426]/30">
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-[#00D4FF]">
                        {m.version}
                      </div>
                      <div className="text-[#94A3B8]">{m.name}</div>
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8] max-w-[200px]">
                      <div>{m.architecture}</div>
                      <div className="font-mono text-[11px]">
                        Input: [{m.input_shape.join("×")}]
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={m.is_active ? "deployed" : m.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-[#F1F5F9]">
                      {formatPercent(m.train_accuracy)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#00D4FF]">
                      {formatPercent(m.val_accuracy)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#22C55E]">
                      {formatPercent(m.test_accuracy)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#F1F5F9]">
                      {formatPercent(m.f1_score)}
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8]">
                      {formatTimestamp(m.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!m.is_active && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDeploy(m)}
                              className="p-1.5 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-[#22C55E] hover:border-[#22C55E]"
                              title="Deploy this version"
                            >
                              <Rocket className="w-3.5 h-3.5" />
                            </button>
                            {m.status !== "archived" && (
                              <button
                                type="button"
                                onClick={() => handleArchive(m)}
                                className="p-1.5 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-[#F59E0B] hover:border-[#F59E0B]"
                                title="Archive version"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(m)}
                              className="p-1.5 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-[#EF4444] hover:border-[#EF4444]"
                              title="Delete version"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {m.is_active && (
                          <span className="text-[11px] text-[#22C55E] font-medium">
                            Serving Live
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete Model Version"
        message={`Permanently delete model ${deleteTarget?.version} (${deleteTarget?.name}) and its saved .keras weights?`}
        confirmLabel="Delete Model"
        busy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
