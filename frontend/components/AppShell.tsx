"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AudioWaveform,
  BarChart3,
  BrainCircuit,
  Database,
  History,
  LayoutDashboard,
  Menu,
  Radio,
  RefreshCw,
  Rocket,
  Settings,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { ModelVersion } from "@/lib/types";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/data-collection", label: "Data Collection", icon: Database },
  { href: "/training", label: "Model Training", icon: BrainCircuit },
  { href: "/evaluation", label: "Model Evaluation", icon: BarChart3 },
  { href: "/deployment", label: "Deployment", icon: Rocket },
  { href: "/live-recognition", label: "Live Recognition", icon: Radio },
  { href: "/continuous-learning", label: "Continuous Learning", icon: RefreshCw },
  { href: "/model-history", label: "Model History", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  "/": {
    title: "Overview",
    subtitle: "Real-time dataset telemetry, CNN training metrics, and prediction analytics",
  },
  "/data-collection": {
    title: "Data Collection",
    subtitle: "Upload audio files, record microphone samples, validate quality, and curate labels",
  },
  "/training": {
    title: "Model Training",
    subtitle: "Configure and train 2D CNN classifiers on log-mel spectrograms",
  },
  "/evaluation": {
    title: "Model Evaluation",
    subtitle: "Confusion matrices, macro F1, per-class metrics, and misclassification inspection",
  },
  "/deployment": {
    title: "Deployment",
    subtitle: "Promote validated model versions to the active local inference endpoint",
  },
  "/live-recognition": {
    title: "Live Recognition",
    subtitle: "Classify uploaded recordings or live microphone audio into Speech, Music, or Alarm",
  },
  "/continuous-learning": {
    title: "Continuous Learning",
    subtitle: "Review predictions, correct mislabels, and feed samples back into the dataset",
  },
  "/model-history": {
    title: "Model History",
    subtitle: "Inspect trained CNN versions, compare accuracy trends, archive or remove models",
  },
  "/settings": {
    title: "Settings",
    subtitle: "Audio preprocessing, validation thresholds, and default CNN training parameters",
  },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [backendOk, setBackendOk] = useState<boolean | null>(null);
  const [trainingActive, setTrainingActive] = useState(false);
  const [activeModel, setActiveModel] = useState<ModelVersion | null>(null);

  const fetchShellStatus = async () => {
    try {
      const [health, modelsRes] = await Promise.all([
        apiFetch<{ status: string; training_active: boolean }>("/api/health"),
        apiFetch<{ active_model: ModelVersion | null }>("/api/models"),
      ]);
      setBackendOk(health.status === "ok");
      setTrainingActive(health.training_active);
      setActiveModel(modelsRes.active_model);
    } catch {
      setBackendOk(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchShellStatus();
    }, 0);
    const id = window.setInterval(() => {
      void fetchShellStatus();
    }, 10000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(id);
    };
  }, [pathname]);

  const pageMeta = PAGE_TITLES[pathname] || PAGE_TITLES["/"];

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1D33] border-r border-[#1E3A5F]">
      <div className="px-5 py-5 border-b border-[#1E3A5F] flex items-center justify-between">
        <Link href="/" className="flex items-center gap-3 group">
          <div className="w-9 h-9 rounded-xl bg-[#2563EB]/20 border border-[#00D4FF]/40 flex items-center justify-center text-[#00D4FF] shadow-inner">
            <AudioWaveform className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-wide text-[#F1F5F9] group-hover:text-[#00D4FF] transition-colors">
              SoundSense AI
            </div>
            <div className="text-[11px] text-[#94A3B8]">
              Audio Classification
            </div>
          </div>
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden text-[#94A3B8] hover:text-[#F1F5F9] p-1"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                active
                  ? "bg-[#2563EB] text-white shadow-md shadow-[#2563EB]/20"
                  : "text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#12345A]/60"
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? "text-[#00D4FF]" : "text-[#94A3B8]"
                }`}
              />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#1E3A5F] space-y-2.5 bg-[#071426]/40">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#94A3B8]">Inference Engine</span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span
              className={`w-2 h-2 rounded-full ${
                backendOk === true
                  ? "bg-[#22C55E]"
                  : backendOk === false
                  ? "bg-[#EF4444]"
                  : "bg-[#F59E0B]"
              }`}
            />
            <span className="text-[#F1F5F9]">
              {backendOk === true
                ? "Online"
                : backendOk === false
                ? "Offline"
                : "Checking"}
            </span>
          </span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#94A3B8]">Active Model</span>
          <span className="font-mono text-[#00D4FF]">
            {activeModel ? activeModel.version : "None"}
          </span>
        </div>
        {trainingActive && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#00D4FF]/10 border border-[#00D4FF]/30 text-xs text-[#00D4FF]">
            <Activity className="w-3.5 h-3.5 animate-pulse" />
            <span>CNN training in progress</span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#071426] text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 h-full">{SidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-[#071426]/90 backdrop-blur-md border-b border-[#1E3A5F] px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-2 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-[#F1F5F9]"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-[#F1F5F9] truncate">
                  {pageMeta.title}
                </h1>
                <p className="text-xs sm:text-sm text-[#94A3B8] truncate">
                  {pageMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="hidden sm:flex items-center gap-3 shrink-0">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B1D33] border border-[#1E3A5F] text-xs">
                <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
                <span className="text-[#94A3B8]">Speech</span>
                <span className="w-2 h-2 rounded-full bg-[#A855F7] ml-1" />
                <span className="text-[#94A3B8]">Music</span>
                <span className="w-2 h-2 rounded-full bg-[#F59E0B] ml-1" />
                <span className="text-[#94A3B8]">Alarm</span>
              </div>
              {activeModel ? (
                <Link
                  href="/deployment"
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#12345A] border border-[#00D4FF]/30 text-xs font-medium text-[#00D4FF] hover:border-[#00D4FF] transition-colors"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                  Active: {activeModel.version}
                </Link>
              ) : (
                <Link
                  href="/training"
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#12345A] border border-[#1E3A5F] text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
                >
                  No Active Model
                </Link>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
