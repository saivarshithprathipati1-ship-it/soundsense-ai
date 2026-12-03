"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Cpu, Radio, Rocket, Server } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { API_BASE, apiFetch, formatPercent, formatTimestamp } from "@/lib/api";
import type { ModelVersion } from "@/lib/types";

export default function DeploymentPage() {
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [activeModel, setActiveModel] = useState<ModelVersion | null>(null);
  const [loading, setLoading] = useState(true);
  const [deployingId, setDeployingId] = useState<string | null>(null);
  const [deployNotes, setDeployNotes] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        models: ModelVersion[];
        active_model: ModelVersion | null;
      }>("/api/models");
      setModels(res.models);
      setActiveModel(res.active_model);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load models."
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

  const handleDeploy = async (model: ModelVersion) => {
    setDeployingId(model.id);
    setError(null);
    setBanner(null);
    try {
      await apiFetch(`/api/models/${model.id}/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notes: deployNotes.trim() || model.notes || undefined,
        }),
      });
      setDeployNotes("");
      setBanner(
        `Model ${model.version} (${model.name}) is now deployed and serving predictions.`
      );
      await loadModels();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to deploy model."
      );
    } finally {
      setDeployingId(null);
    }
  };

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

      {/* Active Deployment Hero Card */}
      <div className="rounded-xl bg-[#12345A] border border-[#00D4FF]/40 p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <Server className="w-5 h-5 text-[#00D4FF]" />
              <span className="text-xs uppercase tracking-wider font-semibold text-[#00D4FF]">
                Active Local Inference Endpoint
              </span>
              {activeModel && <StatusBadge status="deployed" />}
            </div>

            {activeModel ? (
              <>
                <h2 className="text-2xl font-bold text-[#F1F5F9]">
                  {activeModel.version} — {activeModel.name}
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Architecture: {activeModel.architecture} • Input Shape:{" "}
                  <span className="font-mono text-[#F1F5F9]">
                    [{activeModel.input_shape.join(", ")}]
                  </span>
                </p>
                <div className="text-xs font-mono text-[#00D4FF] bg-[#071426] border border-[#1E3A5F] rounded-lg px-3 py-2 inline-block">
                  POST {API_BASE}/api/predictions/classify
                </div>
              </>
            ) : (
              <>
                <h2 className="text-xl font-bold text-[#F1F5F9]">
                  No Model Currently Deployed
                </h2>
                <p className="text-sm text-[#94A3B8]">
                  Train a CNN model and deploy a version below to enable Live Recognition.
                </p>
              </>
            )}
          </div>

          {activeModel && (
            <div className="grid grid-cols-3 gap-3 shrink-0">
              <div className="rounded-lg bg-[#071426]/70 border border-[#1E3A5F] px-4 py-3 text-center">
                <div className="text-[11px] text-[#94A3B8]">Val Acc</div>
                <div className="text-lg font-bold text-[#22C55E]">
                  {formatPercent(activeModel.val_accuracy)}
                </div>
              </div>
              <div className="rounded-lg bg-[#071426]/70 border border-[#1E3A5F] px-4 py-3 text-center">
                <div className="text-[11px] text-[#94A3B8]">Eval Acc</div>
                <div className="text-lg font-bold text-[#00D4FF]">
                  {formatPercent(activeModel.test_accuracy)}
                </div>
              </div>
              <div className="rounded-lg bg-[#071426]/70 border border-[#1E3A5F] px-4 py-3 text-center">
                <div className="text-[11px] text-[#94A3B8]">Macro F1</div>
                <div className="text-lg font-bold text-[#F1F5F9]">
                  {formatPercent(activeModel.f1_score)}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 pt-4 border-t border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[#94A3B8]">
            Switching active versions immediately reloads the in-memory TensorFlow Keras graph.
          </span>
          <Link
            href="/live-recognition"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium"
          >
            <Radio className="w-4 h-4" />
            Test in Live Recognition
          </Link>
        </div>
      </div>

      {/* Candidate Versions */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-[#00D4FF]" />
            <h3 className="text-base font-semibold text-[#F1F5F9]">
              Available Model Versions ({models.length})
            </h3>
          </div>
          <input
            type="text"
            value={deployNotes}
            onChange={(e) => setDeployNotes(e.target.value)}
            placeholder="Optional deployment release note..."
            className="px-3 py-1.5 rounded-lg bg-[#071426] border border-[#1E3A5F] text-xs text-[#F1F5F9] sm:w-72"
          />
        </div>

        {loading ? (
          <div className="h-36 rounded-lg bg-[#071426]/40 animate-pulse" />
        ) : models.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#1E3A5F] bg-[#071426]/40 p-10 text-center space-y-2">
            <Rocket className="w-7 h-7 text-[#94A3B8] mx-auto" />
            <div className="text-sm font-medium text-[#F1F5F9]">
              No trained models available for deployment
            </div>
            <Link
              href="/training"
              className="inline-block text-xs text-[#00D4FF] hover:underline"
            >
              Go to Model Training →
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1D33] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Train / Val Acc</th>
                  <th className="px-4 py-3">Eval Acc / F1</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3A5F]">
                {models.map((m) => (
                  <tr key={m.id} className="bg-[#071426]/30">
                    <td className="px-4 py-3">
                      <div className="font-mono font-semibold text-[#00D4FF]">
                        {m.version}
                      </div>
                      <div className="text-[#94A3B8]">{m.name}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={m.is_active ? "deployed" : m.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-[#F1F5F9]">
                      {formatPercent(m.train_accuracy)} /{" "}
                      {formatPercent(m.val_accuracy)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#22C55E]">
                      {formatPercent(m.test_accuracy)} /{" "}
                      {formatPercent(m.f1_score)}
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8]">
                      {formatTimestamp(m.created_at)}
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8] max-w-[180px] truncate">
                      {m.notes || "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {m.is_active ? (
                        <span className="inline-flex items-center gap-1 text-[#22C55E] font-medium">
                          <CheckCircle2 className="w-4 h-4" /> Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDeploy(m)}
                          disabled={deployingId === m.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white font-medium disabled:opacity-50"
                        >
                          <Rocket className="w-3.5 h-3.5" />
                          {deployingId === m.id ? "Deploying..." : "Deploy"}
                        </button>
                      )}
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
