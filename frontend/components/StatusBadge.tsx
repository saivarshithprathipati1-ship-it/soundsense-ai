"use client";

import React from "react";
import type { Category } from "@/lib/types";

export function CategoryBadge({ category }: { category: Category | string }) {
  const styles: Record<string, string> = {
    Speech: "bg-[#2563EB]/20 text-[#60A5FA] border-[#2563EB]/50",
    Music: "bg-[#A855F7]/20 text-[#C084FC] border-[#A855F7]/50",
    Alarm: "bg-[#F59E0B]/20 text-[#FBBF24] border-[#F59E0B]/50",
  };
  const dotColors: Record<string, string> = {
    Speech: "bg-[#2563EB]",
    Music: "bg-[#A855F7]",
    Alarm: "bg-[#F59E0B]",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
        styles[category] || "bg-slate-700/40 text-slate-300 border-slate-600"
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          dotColors[category] || "bg-slate-400"
        }`}
      />
      {category}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    valid: "bg-[#22C55E]/15 text-[#4ADE80] border-[#22C55E]/40",
    completed: "bg-[#22C55E]/15 text-[#4ADE80] border-[#22C55E]/40",
    deployed: "bg-[#22C55E]/15 text-[#4ADE80] border-[#22C55E]/40",
    confirmed: "bg-[#22C55E]/15 text-[#4ADE80] border-[#22C55E]/40",
    warning: "bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/40",
    preparing: "bg-[#00D4FF]/15 text-[#00D4FF] border-[#00D4FF]/40",
    training: "bg-[#00D4FF]/15 text-[#00D4FF] border-[#00D4FF]/40",
    ready: "bg-[#2563EB]/15 text-[#60A5FA] border-[#2563EB]/40",
    corrected: "bg-[#A855F7]/15 text-[#C084FC] border-[#A855F7]/40",
    invalid: "bg-[#EF4444]/15 text-[#F87171] border-[#EF4444]/40",
    failed: "bg-[#EF4444]/15 text-[#F87171] border-[#EF4444]/40",
    error: "bg-[#EF4444]/15 text-[#F87171] border-[#EF4444]/40",
    cancelled: "bg-slate-700/40 text-slate-300 border-slate-600",
    archived: "bg-slate-700/40 text-slate-400 border-slate-600",
    pending: "bg-slate-700/40 text-slate-300 border-slate-600",
    none: "bg-slate-700/40 text-slate-300 border-slate-600",
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border capitalize ${
        map[status] || "bg-slate-700/40 text-slate-300 border-slate-600"
      }`}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}
