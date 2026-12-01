'use client';

import React, { useState } from 'react';

export interface TrafficPoint {
  timestamp: string;
  label: string;
  total: number;
  s2xx: number;
  s3xx: number;
  s4xx: number;
  s5xx: number;
  avgLatencyMs: number;
  cpuPct: number;
  memMb: number;
}

export function TrafficStackedChart({ series }: { series: TrafficPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!series || series.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center text-xs text-slate-400">
        수집된 트래픽 데이터가 없습니다.
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padL = 42;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVal = Math.max(
    4,
    ...series.map((p) => p.s2xx + p.s3xx + p.s4xx + p.s5xx),
  );
  const barSlot = innerW / series.length;
  const barW = Math.max(2, Math.min(18, barSlot * 0.72));

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(maxVal * r));
  const xStep = Math.max(1, Math.floor(series.length / 6));
  const activePoint = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal grid lines */}
        {yTicks.map((tick, i) => {
          const y = padT + innerH - (tick / maxVal) * innerH;
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.18)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Stacked bars */}
        {series.map((p, idx) => {
          const x = padL + idx * barSlot + (barSlot - barW) / 2;
          const okCount = p.s2xx + p.s3xx;
          const hOk = (okCount / maxVal) * innerH;
          const h4 = (p.s4xx / maxVal) * innerH;
          const h5 = (p.s5xx / maxVal) * innerH;

          const yOk = padT + innerH - hOk;
          const y4 = yOk - h4;
          const y5 = y4 - h5;

          const isHover = hoverIdx === idx;

          return (
            <g
              key={p.timestamp + idx}
              onMouseEnter={() => setHoverIdx(idx)}
              className="cursor-crosshair"
            >
              <rect
                x={padL + idx * barSlot}
                y={padT}
                width={barSlot}
                height={innerH}
                fill={isHover ? 'rgba(56,189,248,0.08)' : 'transparent'}
              />
              {hOk > 0 && (
                <rect x={x} y={yOk} width={barW} height={hOk} rx={1} fill="#10b981" />
              )}
              {h4 > 0 && (
                <rect x={x} y={y4} width={barW} height={h4} rx={1} fill="#f59e0b" />
              )}
              {h5 > 0 && (
                <rect x={x} y={y5} width={barW} height={h5} rx={1} fill="#f43f5e" />
              )}
              {idx % xStep === 0 && (
                <text
                  x={padL + idx * barSlot + barSlot / 2}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-slate-400 text-[9px] font-mono"
                >
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className="mt-2 min-h-[30px] flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-900/95 px-3 py-1.5 text-[11px] text-slate-200 font-mono">
        <span className="text-slate-400">
          {hoverIdx !== null ? activePoint.label : `최신 (${activePoint.label})`}
        </span>
        <span>Total: <strong className="text-white">{activePoint.total}</strong></span>
        <span className="text-emerald-400">2xx/3xx: {activePoint.s2xx + activePoint.s3xx}</span>
        <span className="text-amber-400">4xx: {activePoint.s4xx}</span>
        <span className="text-rose-400">5xx: {activePoint.s5xx}</span>
      </div>
    </div>
  );
}

export function LatencyResourceChart({ series }: { series: TrafficPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!series || series.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center text-xs text-slate-400">
        수집된 지연시간/리소스 데이터가 없습니다.
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padL = 42;
  const padR = 38;
  const padT = 14;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxLatency = Math.max(20, ...series.map((p) => p.avgLatencyMs));
  const maxCpu = Math.max(100, ...series.map((p) => p.cpuPct));
  const xStep = Math.max(1, Math.floor(series.length / 6));

  const getX = (idx: number) =>
    series.length === 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;

  const latPoints = series
    .map((p, idx) => {
      const x = getX(idx);
      const y = padT + innerH - (p.avgLatencyMs / maxLatency) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const cpuPoints = series
    .map((p, idx) => {
      const x = getX(idx);
      const y = padT + innerH - (p.cpuPct / maxCpu) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const latArea = `${padL},${padT + innerH} ${latPoints} ${getX(series.length - 1).toFixed(1)},${padT + innerH}`;
  const activePoint = hoverIdx !== null ? series[hoverIdx] : series[series.length - 1];
  const slotW = innerW / Math.max(1, series.length);

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
          const y = padT + innerH - r * innerH;
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.18)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-sky-400 text-[10px] font-mono"
              >
                {Math.round(maxLatency * r)}ms
              </text>
              <text
                x={width - padR + 6}
                y={y + 3}
                textAnchor="start"
                className="fill-violet-400 text-[10px] font-mono"
              >
                {Math.round(maxCpu * r)}%
              </text>
            </g>
          );
        })}

        <polygon points={latArea} fill="rgba(56,189,248,0.14)" />
        <polyline
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2"
          strokeLinejoin="round"
          points={latPoints}
        />
        <polyline
          fill="none"
          stroke="#a78bfa"
          strokeWidth="1.75"
          strokeDasharray="4 2"
          strokeLinejoin="round"
          points={cpuPoints}
        />

        {series.map((p, idx) => (
          <g key={p.timestamp + idx} onMouseEnter={() => setHoverIdx(idx)}>
            <rect
              x={padL + idx * slotW - slotW / 2}
              y={padT}
              width={slotW}
              height={innerH}
              fill="transparent"
              className="cursor-crosshair"
            />
            {hoverIdx === idx && (
              <line
                x1={getX(idx)}
                x2={getX(idx)}
                y1={padT}
                y2={padT + innerH}
                stroke="rgba(148,163,184,0.5)"
                strokeWidth="1"
              />
            )}
            {idx % xStep === 0 && (
              <text
                x={getX(idx)}
                y={height - 6}
                textAnchor="middle"
                className="fill-slate-400 text-[9px] font-mono"
              >
                {p.label}
              </text>
            )}
          </g>
        ))}
      </svg>

      <div className="mt-2 min-h-[30px] flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-900/95 px-3 py-1.5 text-[11px] text-slate-200 font-mono">
        <span className="text-slate-400">
          {hoverIdx !== null ? activePoint.label : `최신 (${activePoint.label})`}
        </span>
        <span className="text-sky-400">Avg Latency: {activePoint.avgLatencyMs} ms</span>
        <span className="text-violet-400">CPU: {activePoint.cpuPct}%</span>
        <span className="text-emerald-400">Memory: {activePoint.memMb} MB</span>
      </div>
    </div>
  );
}
