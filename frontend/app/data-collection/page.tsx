"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileAudio,
  History,
  Mic,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AudioRecorderWidget } from "@/components/AudioRecorderWidget";
import { WaveformBars } from "@/components/Charts";
import { ConfirmModal } from "@/components/ConfirmModal";
import { CategoryBadge, StatusBadge } from "@/components/StatusBadge";
import {
  API_BASE,
  apiFetch,
  CATEGORIES,
  CATEGORY_COLORS,
  formatBytes,
  formatDuration,
  formatTimestamp,
} from "@/lib/api";
import type { Category, Recording, ValidationRun } from "@/lib/types";

interface StagedFile {
  id: string;
  file: File;
  previewUrl: string;
}

export default function DataCollectionPage() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [validationFilter, setValidationFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");

  // Upload state
  const [uploadCategory, setUploadCategory] = useState<Category>("Speech");
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Mic capture state
  const [micCategory, setMicCategory] = useState<Category>("Speech");
  const [capturedMic, setCapturedMic] = useState<{
    blob: Blob;
    filename: string;
    durationSec: number;
  } | null>(null);
  const [savingMic, setSavingMic] = useState(false);

  // Validation state
  const [validationRun, setValidationRun] = useState<ValidationRun | null>(null);
  const [validating, setValidating] = useState(false);

  // Details & label correction state
  const [selectedRec, setSelectedRec] = useState<Recording | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [editCategory, setEditCategory] = useState<Category>("Speech");
  const [editReason, setEditReason] = useState("");
  const [savingLabel, setSavingLabel] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<Recording | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmCleanupInvalid, setConfirmCleanupInvalid] = useState(false);
  const [cleaningInvalid, setCleaningInvalid] = useState(false);

  const fetchRecordings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (validationFilter !== "all")
        params.set("validation_status", validationFilter);
      if (sourceFilter !== "all") params.set("source", sourceFilter);

      const [recRes, valRes] = await Promise.all([
        apiFetch<{ recordings: Recording[] }>(
          `/api/recordings?${params.toString()}`
        ),
        apiFetch<{ latest: ValidationRun | null }>("/api/validation/latest"),
      ]);
      setRecordings(recRes.recordings);
      setValidationRun(valRes.latest);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load recordings."
      );
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, validationFilter, sourceFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchRecordings();
    }, 0);
    return () => window.clearTimeout(t);
  }, [fetchRecordings]);

  const stageFiles = (files: FileList | File[]) => {
    const incoming: StagedFile[] = Array.from(files).map((file, idx) => ({
      id: `${Date.now()}_${idx}_${file.name}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setStagedFiles((prev) => [...prev, ...incoming]);
  };

  const removeStaged = (id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleUploadStaged = async () => {
    if (stagedFiles.length === 0) return;
    setUploading(true);
    setError(null);
    setBanner(null);
    try {
      const formData = new FormData();
      stagedFiles.forEach((sf) => formData.append("files", sf.file));
      formData.append("category", uploadCategory);
      formData.append("source", "upload");

      const res = await apiFetch<{ count: number }>("/api/recordings/upload", {
        method: "POST",
        body: formData,
      });

      stagedFiles.forEach((sf) => URL.revokeObjectURL(sf.previewUrl));
      setStagedFiles([]);
      setBanner(
        `Uploaded ${res.count} recording(s) to ${uploadCategory} without overwriting existing files.`
      );
      await fetchRecordings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleSaveMicCapture = async () => {
    if (!capturedMic) return;
    setSavingMic(true);
    setError(null);
    setBanner(null);
    try {
      const formData = new FormData();
      formData.append("files", capturedMic.blob, capturedMic.filename);
      formData.append("category", micCategory);
      formData.append("source", "microphone");

      await apiFetch("/api/recordings/upload", {
        method: "POST",
        body: formData,
      });
      setCapturedMic(null);
      setBanner(`Saved microphone recording (${capturedMic.filename}) as ${micCategory}.`);
      await fetchRecordings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save mic recording."
      );
    } finally {
      setSavingMic(false);
    }
  };

  const handleRunValidation = async () => {
    setValidating(true);
    setError(null);
    setBanner(null);
    try {
      const run = await apiFetch<ValidationRun>("/api/validation/run", {
        method: "POST",
      });
      setValidationRun(run);
      setBanner(
        `Validation complete: ${run.valid_count} valid, ${run.warning_count} warnings, ${run.invalid_count} invalid.`
      );
      await fetchRecordings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to run validation."
      );
    } finally {
      setValidating(false);
    }
  };

  const openDetails = async (rec: Recording) => {
    setSelectedRec(rec);
    setEditCategory(rec.category);
    setEditReason("");
    setLoadingDetails(true);
    try {
      const full = await apiFetch<Recording>(`/api/recordings/${rec.id}`);
      setSelectedRec(full);
      setEditCategory(full.category);
    } catch {
      // Keep basic info if detail fetch fails
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleSaveLabel = async () => {
    if (!selectedRec) return;
    setSavingLabel(true);
    setError(null);
    try {
      await apiFetch(`/api/recordings/${selectedRec.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: editCategory,
          reason: editReason.trim() || "Manual label correction",
        }),
      });
      const full = await apiFetch<Recording>(
        `/api/recordings/${selectedRec.id}`
      );
      setSelectedRec(full);
      setEditReason("");
      setBanner(`Updated label for ${full.filename} to ${full.category}.`);
      await fetchRecordings();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update recording label."
      );
    } finally {
      setSavingLabel(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/recordings/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (selectedRec?.id === deleteTarget.id) {
        setSelectedRec(null);
      }
      setBanner(`Deleted recording ${deleteTarget.filename}.`);
      setDeleteTarget(null);
      await fetchRecordings();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  };

  const handleCleanupInvalid = async () => {
    setCleaningInvalid(true);
    setError(null);
    setBanner(null);
    try {
      const res = await apiFetch<{ removed_count: number }>(
        "/api/validation/cleanup-invalid",
        { method: "POST" }
      );
      setConfirmCleanupInvalid(false);
      setBanner(`Removed ${res.removed_count} invalid recording(s) from disk and SQLite.`);
      await handleRunValidation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cleanup failed.");
    } finally {
      setCleaningInvalid(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 px-4 py-3 text-sm text-[#F87171] flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {banner && (
        <div className="rounded-xl bg-[#22C55E]/10 border border-[#22C55E]/40 px-4 py-3 text-sm text-[#4ADE80] flex items-center justify-between">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Upload + Microphone Capture Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upload Card */}
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Upload className="w-5 h-5 text-[#00D4FF]" />
              <h2 className="text-base font-semibold text-[#F1F5F9]">
                Upload Audio Recordings
              </h2>
            </div>
            <span className="text-xs text-[#94A3B8]">
              WAV, MP3, FLAC, OGG, M4A, WebM
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#94A3B8] mr-1">Assign Category:</span>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setUploadCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                  uploadCategory === cat
                    ? "text-white border-transparent shadow"
                    : "bg-[#071426]/60 text-[#94A3B8] border-[#1E3A5F] hover:text-[#F1F5F9]"
                }`}
                style={
                  uploadCategory === cat
                    ? { backgroundColor: CATEGORY_COLORS[cat] }
                    : undefined
                }
              >
                {cat}
              </button>
            ))}
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                stageFiles(e.dataTransfer.files);
              }
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 cursor-pointer transition-colors ${
              isDragging
                ? "border-[#00D4FF] bg-[#00D4FF]/10"
                : "border-[#1E3A5F] bg-[#071426]/50 hover:border-[#00D4FF]/60"
            }`}
          >
            <FileAudio className="w-8 h-8 text-[#00D4FF] mb-2" />
            <span className="text-sm font-medium text-[#F1F5F9]">
              Drag & drop single or multiple audio files here
            </span>
            <span className="text-xs text-[#94A3B8] mt-1">
              or click to browse local files (never overwrites existing files)
            </span>
            <input
              type="file"
              multiple
              accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac,.webm,.opus"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) stageFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>

          {stagedFiles.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs font-medium text-[#94A3B8]">
                Preview Staged Files ({stagedFiles.length})
              </div>
              <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                {stagedFiles.map((sf) => (
                  <div
                    key={sf.id}
                    className="rounded-lg bg-[#071426]/70 border border-[#1E3A5F] p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#F1F5F9] truncate">
                        {sf.file.name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[#94A3B8]">
                          {formatBytes(sf.file.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeStaged(sf.id)}
                          className="text-[#94A3B8] hover:text-[#EF4444]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <audio src={sf.previewUrl} controls className="w-full h-8" />
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleUploadStaged}
                disabled={uploading}
                className="w-full py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
              >
                {uploading
                  ? "Uploading & Validating..."
                  : `Upload ${stagedFiles.length} File(s) as ${uploadCategory}`}
              </button>
            </div>
          )}
        </div>

        {/* Microphone Capture Card */}
        <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Mic className="w-5 h-5 text-[#00D4FF]" />
              <h2 className="text-base font-semibold text-[#F1F5F9]">
                Microphone Dataset Recording
              </h2>
            </div>
            <span className="text-xs text-[#94A3B8]">16-bit PCM WAV</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#94A3B8] mr-1">Assign Category:</span>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setMicCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                  micCategory === cat
                    ? "text-white border-transparent shadow"
                    : "bg-[#071426]/60 text-[#94A3B8] border-[#1E3A5F] hover:text-[#F1F5F9]"
                }`}
                style={
                  micCategory === cat
                    ? { backgroundColor: CATEGORY_COLORS[cat] }
                    : undefined
                }
              >
                {cat}
              </button>
            ))}
          </div>

          <AudioRecorderWidget
            onRecorded={(blob, filename, durationSec) =>
              setCapturedMic({ blob, filename, durationSec })
            }
          />

          {capturedMic && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[#94A3B8] truncate">
                Ready: {capturedMic.filename} (
                {formatDuration(capturedMic.durationSec)})
              </span>
              <button
                type="button"
                onClick={handleSaveMicCapture}
                disabled={savingMic}
                className="px-4 py-2 rounded-lg bg-[#22C55E] hover:bg-green-500 text-[#071426] font-semibold text-xs transition-colors disabled:opacity-50 shrink-0"
              >
                {savingMic ? "Saving..." : `Save as ${micCategory}`}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Dataset Validation Engine Panel */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#22C55E]" />
              <h2 className="text-base font-semibold text-[#F1F5F9]">
                Dataset Validation Engine
              </h2>
            </div>
            <p className="text-xs text-[#94A3B8] mt-1">
              Checks missing files, corrupted audio, unsupported formats, empty files,
              duration, sample rate, channels, duplicate files, and duplicate recordings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {validationRun && validationRun.invalid_count > 0 && (
              <button
                type="button"
                onClick={() => setConfirmCleanupInvalid(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/50 hover:bg-[#EF4444]/25 text-[#F87171] text-xs font-medium transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Invalid ({validationRun.invalid_count})
              </button>
            )}
            <button
              type="button"
              onClick={handleRunValidation}
              disabled={validating}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {validating ? "Validating Dataset..." : "Run Full Validation"}
            </button>
          </div>
        </div>

        {validationRun ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3">
                <div className="text-[11px] text-[#94A3B8]">Total Checked</div>
                <div className="text-lg font-bold text-[#F1F5F9]">
                  {validationRun.total_checked}
                </div>
              </div>
              <div className="rounded-lg bg-[#071426]/60 border border-[#22C55E]/30 p-3">
                <div className="text-[11px] text-[#94A3B8]">Valid</div>
                <div className="text-lg font-bold text-[#22C55E]">
                  {validationRun.valid_count}
                </div>
              </div>
              <div className="rounded-lg bg-[#071426]/60 border border-[#F59E0B]/30 p-3">
                <div className="text-[11px] text-[#94A3B8]">Warnings</div>
                <div className="text-lg font-bold text-[#F59E0B]">
                  {validationRun.warning_count}
                </div>
              </div>
              <div className="rounded-lg bg-[#071426]/60 border border-[#EF4444]/30 p-3">
                <div className="text-[11px] text-[#94A3B8]">Invalid</div>
                <div className="text-lg font-bold text-[#EF4444]">
                  {validationRun.invalid_count}
                </div>
              </div>
              <div className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3">
                <div className="text-[11px] text-[#94A3B8]">Dup. Files</div>
                <div className="text-lg font-bold text-[#F1F5F9]">
                  {validationRun.duplicate_file_count}
                </div>
              </div>
              <div className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3">
                <div className="text-[11px] text-[#94A3B8]">Dup. Audio</div>
                <div className="text-lg font-bold text-[#F1F5F9]">
                  {validationRun.duplicate_audio_count}
                </div>
              </div>
            </div>

            {validationRun.issues && validationRun.issues.length > 0 ? (
              <div className="max-h-56 overflow-y-auto rounded-lg border border-[#1E3A5F]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#0B1D33] text-[#94A3B8] sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Severity</th>
                      <th className="px-3 py-2">File</th>
                      <th className="px-3 py-2">Check</th>
                      <th className="px-3 py-2">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E3A5F]">
                    {validationRun.issues.map((iss, idx) => (
                      <tr key={idx} className="bg-[#071426]/40">
                        <td className="px-3 py-2">
                          <StatusBadge status={iss.severity} />
                        </td>
                        <td className="px-3 py-2 font-medium text-[#F1F5F9]">
                          {iss.filename || iss.recording_id || "—"}
                        </td>
                        <td className="px-3 py-2 font-mono text-[#00D4FF]">
                          {iss.issue_type}
                        </td>
                        <td className="px-3 py-2 text-[#94A3B8]">{iss.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-[#22C55E] bg-[#22C55E]/10 border border-[#22C55E]/30 rounded-lg px-3 py-2">
                <CheckCircle2 className="w-4 h-4" />
                All checked recordings passed validation with zero issues.
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-[#94A3B8] bg-[#071426]/40 border border-dashed border-[#1E3A5F] rounded-lg p-4">
            No validation run recorded yet. Click &ldquo;Run Full Validation&rdquo; to inspect all dataset files.
          </div>
        )}
      </div>

      {/* Dataset Explorer & Recordings Table */}
      <div className="rounded-xl bg-[#12345A] border border-[#1E3A5F] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#F1F5F9]">
            Dataset Recordings ({recordings.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search filename or ID..."
                className="pl-9 pr-3 py-1.5 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none focus:border-[#00D4FF]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
            >
              <option value="all">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={validationFilter}
              onChange={(e) => setValidationFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
            >
              <option value="all">All Statuses</option>
              <option value="valid">Valid</option>
              <option value="warning">Warning</option>
              <option value="invalid">Invalid</option>
              <option value="pending">Pending</option>
            </select>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[#071426] border border-[#1E3A5F] text-sm text-[#F1F5F9]"
            >
              <option value="all">All Sources</option>
              <option value="upload">Upload</option>
              <option value="microphone">Microphone</option>
              <option value="continuous_learning">Continuous Learning</option>
              <option value="imported">Imported</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="h-40 rounded-lg bg-[#071426]/40 animate-pulse" />
        ) : recordings.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#1E3A5F] bg-[#071426]/40 p-10 text-center space-y-2">
            <AlertTriangle className="w-7 h-7 text-[#94A3B8] mx-auto" />
            <div className="text-sm font-medium text-[#F1F5F9]">
              No matching audio recordings found
            </div>
            <p className="text-xs text-[#94A3B8]">
              Upload audio files or record via microphone above to populate the dataset.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#1E3A5F]">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#0B1D33] text-xs uppercase text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3">Recording</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Playback</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Audio Specs</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Validation</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3A5F]">
                {recordings.map((rec) => (
                  <tr
                    key={rec.id}
                    className="bg-[#071426]/30 hover:bg-[#0B1D33]/70 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#F1F5F9] max-w-[190px] truncate">
                        {rec.filename}
                      </div>
                      <div className="text-[11px] font-mono text-[#94A3B8]">
                        {rec.id} • {formatTimestamp(rec.upload_timestamp)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <CategoryBadge category={rec.category} />
                    </td>
                    <td className="px-4 py-3 min-w-[200px]">
                      <audio
                        src={`${API_BASE}/api/recordings/${rec.id}/audio`}
                        controls
                        preload="none"
                        className="h-8 w-48"
                      />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#F1F5F9]">
                      {formatDuration(rec.duration)}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#94A3B8]">
                      <div>
                        {rec.sample_rate ? `${rec.sample_rate} Hz` : "—"} •{" "}
                        {rec.channels ? `${rec.channels}ch` : "—"}
                      </div>
                      <div>{formatBytes(rec.file_size)}</div>
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-[#94A3B8]">
                      {rec.source.replace(/_/g, " ")}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={rec.validation_status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetails(rec)}
                          className="p-1.5 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-[#00D4FF] hover:border-[#00D4FF]"
                          title="Inspect details & label history"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rec)}
                          className="p-1.5 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-[#EF4444] hover:border-[#EF4444]"
                          title="Delete recording"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recording Details & Label Correction Modal */}
      {selectedRec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#0B1D33] border border-[#1E3A5F] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#1E3A5F]">
              <div>
                <h3 className="text-base font-semibold text-[#F1F5F9]">
                  Recording Details
                </h3>
                <p className="text-xs font-mono text-[#94A3B8]">
                  {selectedRec.id}
                </p>
              </div>
              <button
                onClick={() => setSelectedRec(null)}
                className="text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3">
                  <div className="text-[#94A3B8]">Duration</div>
                  <div className="font-semibold text-[#F1F5F9] mt-0.5">
                    {formatDuration(selectedRec.duration)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3">
                  <div className="text-[#94A3B8]">Sample Rate</div>
                  <div className="font-semibold text-[#F1F5F9] mt-0.5">
                    {selectedRec.sample_rate} Hz
                  </div>
                </div>
                <div className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3">
                  <div className="text-[#94A3B8]">Channels</div>
                  <div className="font-semibold text-[#F1F5F9] mt-0.5">
                    {selectedRec.channels}
                  </div>
                </div>
                <div className="rounded-lg bg-[#071426]/60 border border-[#1E3A5F] p-3">
                  <div className="text-[#94A3B8]">File Size</div>
                  <div className="font-semibold text-[#F1F5F9] mt-0.5">
                    {formatBytes(selectedRec.file_size)}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-[#94A3B8]">
                  Waveform & Playback
                </div>
                {loadingDetails ? (
                  <div className="h-16 rounded-lg bg-[#071426]/50 animate-pulse" />
                ) : (
                  <WaveformBars
                    peaks={selectedRec.waveform || []}
                    color={CATEGORY_COLORS[selectedRec.category]}
                  />
                )}
                <audio
                  src={`${API_BASE}/api/recordings/${selectedRec.id}/audio`}
                  controls
                  className="w-full h-10"
                />
              </div>

              {selectedRec.validation_notes?.length > 0 && (
                <div className="rounded-lg bg-[#071426]/60 border border-[#F59E0B]/40 p-3 space-y-1">
                  <div className="text-xs font-semibold text-[#F59E0B]">
                    Validation Notes
                  </div>
                  <ul className="list-disc list-inside text-xs text-[#94A3B8] space-y-0.5">
                    {selectedRec.validation_notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Label Correction */}
              <div className="rounded-lg bg-[#12345A]/50 border border-[#1E3A5F] p-4 space-y-3">
                <div className="text-xs font-semibold text-[#F1F5F9]">
                  Label Assignment & Correction
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setEditCategory(cat)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                        editCategory === cat
                          ? "text-white border-transparent"
                          : "bg-[#071426] text-[#94A3B8] border-[#1E3A5F]"
                      }`}
                      style={
                        editCategory === cat
                          ? { backgroundColor: CATEGORY_COLORS[cat] }
                          : undefined
                      }
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Reason for label change (optional)"
                    className="flex-1 px-3 py-2 rounded-lg bg-[#071426] border border-[#1E3A5F] text-xs text-[#F1F5F9]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveLabel}
                    disabled={savingLabel || editCategory === selectedRec.category}
                    className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50"
                  >
                    {savingLabel ? "Saving..." : "Update Label"}
                  </button>
                </div>
              </div>

              {/* Label History */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#94A3B8]">
                  <History className="w-3.5 h-3.5" />
                  Label Correction History
                </div>
                {selectedRec.label_history &&
                selectedRec.label_history.length > 0 ? (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {selectedRec.label_history.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between text-xs bg-[#071426]/60 border border-[#1E3A5F] rounded-lg px-3 py-2"
                      >
                        <div>
                          <span className="text-[#94A3B8]">
                            {h.old_category ? `${h.old_category} → ` : "Initial: "}
                          </span>
                          <span className="font-semibold text-[#00D4FF]">
                            {h.new_category}
                          </span>
                          {h.reason && (
                            <span className="text-[#94A3B8] ml-2">
                              ({h.reason})
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[#94A3B8]">
                          {formatTimestamp(h.changed_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#94A3B8]">
                    No label changes recorded.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete Recording"
        message={`Are you sure you want to permanently delete "${deleteTarget?.filename}" (${deleteTarget?.category}) from disk and SQLite? This cannot be undone.`}
        confirmLabel="Delete Recording"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmModal
        open={confirmCleanupInvalid}
        title="Remove All Invalid Recordings"
        message={`Permanently delete all ${validationRun?.invalid_count ?? 0} invalid recording(s) from SQLite and local disk? Valid and warning recordings will be preserved.`}
        confirmLabel="Remove Invalid"
        busy={cleaningInvalid}
        onConfirm={handleCleanupInvalid}
        onCancel={() => setConfirmCleanupInvalid(false)}
      />
    </div>
  );
}
