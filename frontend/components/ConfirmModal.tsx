"use client";

import React from "react";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl bg-[#0B1D33] border border-[#1E3A5F] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1E3A5F]">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-lg ${
                danger ? "bg-[#EF4444]/15 text-[#EF4444]" : "bg-[#2563EB]/20 text-[#00D4FF]"
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-[#F1F5F9]">{title}</h3>
          </div>
          <button
            onClick={onCancel}
            disabled={busy}
            className="text-[#94A3B8] hover:text-[#F1F5F9] p-1 rounded-lg transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 text-sm text-[#94A3B8] leading-relaxed">
          {message}
        </div>

        <div className="flex items-center justify-end gap-3 px-5 py-3.5 bg-[#071426]/60 border-t border-[#1E3A5F]">
          <button
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-[#1E3A5F] text-[#F1F5F9] hover:bg-[#12345A] transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 text-sm font-medium rounded-lg text-white transition-colors disabled:opacity-50 ${
              danger
                ? "bg-[#EF4444] hover:bg-red-600"
                : "bg-[#2563EB] hover:bg-blue-500"
            }`}
          >
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
