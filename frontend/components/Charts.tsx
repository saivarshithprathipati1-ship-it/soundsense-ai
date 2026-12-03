"use client";

import React, { useState } from "react";

export interface ChartSlice {
  label: string;
  value: number;
  color: string;
}

export function EmptyChartState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center h-48 rounded-lg border border-dashed border-[#1E3A5F] bg-[#071426]/40 text-center px-4">
      <div className="w-8 h-8 rounded-full bg-[#12345A] flex items-center justify-center mb-2">
        <div className="w-2.5 h-2.5 rounded-full bg-[#00D4FF]/60" />
      </div>
      <p className="text-sm text-[#94A3B8]">{message}</p>
    </div>
  );
}

export function DonutChart({
  data,
  centerLabel,
  centerValue,
  emptyMessage = "No data recorded yet.",
}: {
  data: ChartSlice[];
  centerLabel?: string;
  centerValue?: string | number;
  emptyMessage?: string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const total = data.reduce((acc, d) => acc + d.value, 0);

  if (total === 0) {
    return <EmptyChartState message={emptyMessage} />;
  }

  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const segments = data.reduce<
    Array<ChartSlice & { dash: number; dashOffset: number; idx: number }>
  >((acc, slice, idx) => {
    if (slice.value <= 0) return acc;
    const prevEnd =
      acc.length > 0
        ? -acc[acc.length - 1].dashOffset + acc[acc.length - 1].dash
        : 0;
    const dash = (slice.value / total) * circumference;
    acc.push({ ...slice, dash, dashOffset: -prevEnd, idx });
    return acc;
  }, []);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-44 h-44 shrink-0">
        <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke="#0B1D33"
            strokeWidth="22"
          />
          {segments.map((seg) => {
            const isActive = hovered === seg.idx;

            return (
              <circle
                key={seg.label}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isActive ? 26 : 22}
                strokeDasharray={`${seg.dash} ${circumference - seg.dash}`}
                strokeDashoffset={seg.dashOffset}
                className="transition-all duration-200 cursor-pointer"
                onMouseEnter={() => setHovered(seg.idx)}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-2xl font-bold text-[#F1F5F9]">
            {hovered !== null ? data[hovered].value : centerValue ?? total}
          </span>
          <span className="text-xs text-[#94A3B8]">
            {hovered !== null ? data[hovered].label : centerLabel ?? "Total"}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5">
        {data.map((slice, idx) => {
          const pct = total > 0 ? ((slice.value / total) * 100).toFixed(1) : "0.0";
          return (
            <div
              key={slice.label}
              onMouseEnter={() => setHovered(idx)}
              onMouseLeave={() => setHovered(null)}
              className={`flex items-center justify-between px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                hovered === idx
                  ? "bg-[#0B1D33] border-[#00D4FF]/50"
                  : "bg-[#071426]/40 border-[#1E3A5F]"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="w-3 h-3 rounded-sm shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="text-sm font-medium text-[#F1F5F9]">
                  {slice.label}
                </span>
              </div>
              <div className="text-right">
                <span className="text-sm font-semibold text-[#F1F5F9]">
                  {slice.value}
                </span>
                <span className="text-xs text-[#94A3B8] ml-2">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BarDistributionChart({
  data,
  emptyMessage = "No data available.",
  valueFormatter = (v: number) => String(v),
}: {
  data: ChartSlice[];
  emptyMessage?: string;
  valueFormatter?: (v: number) => string;
}) {
  const maxVal = Math.max(0, ...data.map((d) => d.value));
  if (data.length === 0 || maxVal === 0) {
    return <EmptyChartState message={emptyMessage} />;
  }

  return (
    <div className="space-y-3.5">
      {data.map((item) => {
        const pct = maxVal > 0 ? Math.max(2, (item.value / maxVal) * 100) : 0;
        return (
          <div key={item.label} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#F1F5F9]">{item.label}</span>
              <span className="font-semibold text-[#94A3B8]">
                {valueFormatter(item.value)}
              </span>
            </div>
            <div className="h-3 w-full rounded-full bg-[#071426] border border-[#1E3A5F] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${pct}%`,
                  backgroundColor: item.color,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface LineSeries {
  name: string;
  color: string;
  values: (number | null)[];
}

export function MultiLineChart({
  labels,
  series,
  yMin = 0,
  yMax,
  valueFormatter = (v: number) => v.toFixed(2),
  emptyMessage = "No history available yet.",
}: {
  labels: string[];
  series: LineSeries[];
  yMin?: number;
  yMax?: number;
  valueFormatter?: (v: number) => string;
  emptyMessage?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const allValues = series.flatMap((s) =>
    s.values.filter((v): v is number => v !== null && !Number.isNaN(v))
  );
  if (labels.length === 0 || allValues.length === 0) {
    return <EmptyChartState message={emptyMessage} />;
  }

  const computedMax =
    yMax !== undefined ? yMax : Math.max(yMin + 0.1, ...allValues) * 1.08;
  const span = Math.max(1e-6, computedMax - yMin);

  const width = 560;
  const height = 220;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const getX = (idx: number) =>
    labels.length === 1
      ? padL + plotW / 2
      : padL + (idx / (labels.length - 1)) * plotW;

  const getY = (val: number) =>
    padT + plotH - ((val - yMin) / span) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * span);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs">
        {series.map((s) => (
          <div key={s.name} className="flex items-center gap-1.5">
            <span
              className="w-3 h-1 rounded-full"
              style={{ backgroundColor: s.color }}
            />
            <span className="text-[#94A3B8]">{s.name}</span>
          </div>
        ))}
        {hoverIdx !== null && (
          <div className="ml-auto flex flex-wrap items-center gap-3 text-xs bg-[#0B1D33] border border-[#1E3A5F] px-2.5 py-1 rounded-md">
            <span className="font-semibold text-[#00D4FF]">
              {labels[hoverIdx]}
            </span>
            {series.map((s) => {
              const v = s.values[hoverIdx];
              return (
                <span key={s.name} className="text-[#F1F5F9]">
                  {s.name}:{" "}
                  <strong>{v !== null && v !== undefined ? valueFormatter(v) : "—"}</strong>
                </span>
              );
            })}
          </div>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52">
          {yTicks.map((tick, i) => {
            const y = getY(tick);
            return (
              <g key={i}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="#1E3A5F"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="#94A3B8"
                  fontSize="10"
                >
                  {valueFormatter(tick)}
                </text>
              </g>
            );
          })}

          {hoverIdx !== null && (
            <line
              x1={getX(hoverIdx)}
              y1={padT}
              x2={getX(hoverIdx)}
              y2={height - padB}
              stroke="#00D4FF"
              strokeOpacity="0.4"
              strokeWidth="1.5"
            />
          )}

          {series.map((s) => {
            const pts = s.values
              .map((v, i) =>
                v !== null && v !== undefined ? `${getX(i)},${getY(v)}` : null
              )
              .filter((p): p is string => p !== null);
            return (
              <g key={s.name}>
                {pts.length > 1 && (
                  <polyline
                    fill="none"
                    stroke={s.color}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={pts.join(" ")}
                  />
                )}
                {s.values.map((v, i) =>
                  v !== null && v !== undefined ? (
                    <circle
                      key={i}
                      cx={getX(i)}
                      cy={getY(v)}
                      r={hoverIdx === i ? 5 : 3.2}
                      fill={s.color}
                      stroke="#071426"
                      strokeWidth="1.5"
                    />
                  ) : null
                )}
              </g>
            );
          })}

          {labels.map((lbl, i) => {
            const step = Math.max(1, Math.ceil(labels.length / 8));
            const showLabel = i % step === 0 || i === labels.length - 1;
            return (
              <g key={i}>
                {showLabel && (
                  <text
                    x={getX(i)}
                    y={height - 8}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="10"
                  >
                    {lbl}
                  </text>
                )}
                <rect
                  x={
                    labels.length === 1
                      ? padL
                      : getX(i) - plotW / Math.max(2, (labels.length - 1) * 2)
                  }
                  y={padT}
                  width={
                    labels.length === 1
                      ? plotW
                      : plotW / Math.max(1, labels.length - 1)
                  }
                  height={plotH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function WaveformBars({
  peaks,
  color = "#00D4FF",
  heightClass = "h-16",
}: {
  peaks: number[];
  color?: string;
  heightClass?: string;
}) {
  if (!peaks || peaks.length === 0) {
    return (
      <div
        className={`${heightClass} w-full rounded-lg bg-[#071426]/60 border border-[#1E3A5F] flex items-center justify-center text-xs text-[#94A3B8]`}
      >
        Waveform preview unavailable
      </div>
    );
  }

  return (
    <div
      className={`${heightClass} w-full rounded-lg bg-[#071426]/70 border border-[#1E3A5F] px-2 py-2 flex items-center gap-[2px] overflow-hidden`}
    >
      {peaks.map((amp, idx) => {
        const pct = Math.max(6, Math.min(100, amp * 100));
        return (
          <div
            key={idx}
            className="flex-1 rounded-full transition-all"
            style={{
              height: `${pct}%`,
              backgroundColor: color,
              opacity: 0.45 + 0.55 * amp,
            }}
          />
        );
      })}
    </div>
  );
}
