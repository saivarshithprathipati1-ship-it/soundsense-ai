"use client";

import React, { useEffect, useState } from "react";
import { FileJson, RotateCcw, Save, Settings as SettingsIcon } from "lucide-react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { apiFetch } from "@/lib/api";
import type { AppSettings } from "@/lib/types";

export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSettings = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ settings: AppSettings }>("/api/settings");
      setSettings(res.settings);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load settings."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadSettings();
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiFetch<{ settings: AppSettings }>("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      setSettings(res.settings);
      setBanner("Platform settings saved to SQLite.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save settings."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiFetch<{ settings: AppSettings }>(
        "/api/settings/reset",
        { method: "POST" }
      );
      setSettings(res.settings);
      setConfirmReset(false);
      setBanner("Settings restored to defaults.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = async () => {
    setExporting(true);
    setError(null);
    setBanner(null);
    try {
      await apiFetch("/api/recordings/export-json", { method: "POST" });
      setBanner("Synced compatible local metadata.json on disk.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="h-64 rounded-xl bg-[#12345A]/50 border border-[#1E3A5F] animate-pulse" />
    );
  }

  const updateNum = (key: keyof AppSettings, value: string) => {
    setSettings((prev) => (prev ? { ...prev, [key]: Number(value) } : prev));
  };

  const updateBool = (key: keyof AppSettings, value: boolean) => {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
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

      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Audio Preprocessing */}
          <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <SettingsIcon className="w-5 h-5 text-[#00D4FF]" />
              <h2 className="text-base font-semibold text-[#F1F5F9]">
                Audio Preprocessing & Spectrograms
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Target Sample Rate (Hz)
                </label>
                <input
                  type="number"
                  value={settings.sample_rate}
                  onChange={(e) => updateNum("sample_rate", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Clip Window Duration (sec)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={settings.clip_duration_sec}
                  onChange={(e) =>
                    updateNum("clip_duration_sec", e.target.value)
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">Mel Bands</label>
                <input
                  type="number"
                  value={settings.n_mels}
                  onChange={(e) => updateNum("n_mels", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">FFT Size</label>
                <input
                  type="number"
                  value={settings.n_fft}
                  onChange={(e) => updateNum("n_fft", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">Hop Length</label>
                <input
                  type="number"
                  value={settings.hop_length}
                  onChange={(e) => updateNum("hop_length", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
            </div>
          </div>

          {/* Dataset Validation Thresholds */}
          <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Dataset Validation Rules
            </h2>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Min Duration (sec)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={settings.min_duration_sec}
                  onChange={(e) => updateNum("min_duration_sec", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Max Duration (sec)
                </label>
                <input
                  type="number"
                  step="1"
                  value={settings.max_duration_sec}
                  onChange={(e) => updateNum("max_duration_sec", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Min Sample Rate (Hz)
                </label>
                <input
                  type="number"
                  value={settings.min_sample_rate}
                  onChange={(e) => updateNum("min_sample_rate", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Silence RMS Threshold
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={settings.silence_rms_threshold}
                  onChange={(e) =>
                    updateNum("silence_rms_threshold", e.target.value)
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-[#F1F5F9] pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.auto_validate_on_upload}
                onChange={(e) =>
                  updateBool("auto_validate_on_upload", e.target.checked)
                }
              />
              Automatically validate recordings upon upload or capture
            </label>
          </div>

          {/* Training Defaults */}
          <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Default Training Hyperparameters
            </h2>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Default Epochs
                </label>
                <input
                  type="number"
                  value={settings.default_epochs}
                  onChange={(e) => updateNum("default_epochs", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Default Batch Size
                </label>
                <input
                  type="number"
                  value={settings.default_batch_size}
                  onChange={(e) =>
                    updateNum("default_batch_size", e.target.value)
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Learning Rate
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={settings.default_learning_rate}
                  onChange={(e) =>
                    updateNum("default_learning_rate", e.target.value)
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Validation Split
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={settings.validation_split}
                  onChange={(e) => updateNum("validation_split", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-[#94A3B8] mb-1">Test Split</label>
                <input
                  type="number"
                  step="0.05"
                  value={settings.test_split}
                  onChange={(e) => updateNum("test_split", e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>
            </div>
          </div>

          {/* Recognition & Storage */}
          <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Inference, Continuous Learning & Local Storage
            </h2>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[#94A3B8] mb-1">
                  Low-Confidence Review Threshold (0.0 – 1.0)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min={0.1}
                  max={0.99}
                  value={settings.confidence_threshold}
                  onChange={(e) =>
                    updateNum("confidence_threshold", e.target.value)
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[#F1F5F9] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.save_live_predictions}
                  onChange={(e) =>
                    updateBool("save_live_predictions", e.target.checked)
                  }
                />
                Persist predicted audio copies locally for Continuous Learning review
              </label>

              <div className="pt-2 border-t border-[#1E3A5F] flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[#F1F5F9]">
                    Local JSON Metadata Sync
                  </div>
                  <div className="text-[#94A3B8]">
                    Exports recording metadata to local storage/metadata.json
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportJson}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] hover:border-[#00D4FF] text-[#00D4FF] font-medium"
                >
                  <FileJson className="w-4 h-4" />
                  {exporting ? "Syncing..." : "Sync JSON"}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#1E3A5F] bg-[#0B1D33] hover:bg-[#12345A] text-sm text-[#94A3B8] hover:text-[#F1F5F9]"
          >
            <RotateCcw className="w-4 h-4" />
            Reset Defaults
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </form>

      <ConfirmModal
        open={confirmReset}
        title="Reset Platform Settings"
        message="Restore all audio preprocessing, validation, and training parameters back to factory defaults?"
        confirmLabel="Reset Defaults"
        danger={false}
        busy={saving}
        onConfirm={handleReset}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
