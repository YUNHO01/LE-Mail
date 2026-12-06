'use client';

import React, { useRef, useState } from 'react';
import { Sparkles, Sun, Moon, Minus, Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import type { DeskThemeMode } from '@lemail/shared-types';

interface ThemeEditorProps {
  colors: string[];
  mode: DeskThemeMode;
  intensity: number;
  grain: number;
  disabled?: boolean;
  onChange: (next: {
    colors: string[];
    mode: DeskThemeMode;
    intensity: number;
    grain: number;
  }) => void;
}

const PRESET_SWATCHES = [
  '#ef4444',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#14b8a6',
  '#0091ff',
  '#3b5bdb',
  '#8b5cf6',
  '#ec4899',
];

function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`.toUpperCase();
}

export const ThemeEditor: React.FC<ThemeEditorProps> = ({
  colors,
  mode,
  intensity,
  grain,
  disabled = false,
  onChange,
}) => {
  const safeColors = colors.length > 0 ? colors.slice(0, 3) : ['#8b5cf6', '#d946ef'];
  const [activeIndex, setActiveIndex] = useState(0);
  const [puckPositions, setPuckPositions] = useState<{ x: number; y: number }[]>([
    { x: 0.45, y: 0.42 },
    { x: 0.56, y: 0.5 },
    { x: 0.36, y: 0.54 },
  ]);
  const gridRef = useRef<HTMLDivElement>(null);
  const draggingIdx = useRef<number | null>(null);

  const updateColorAt = (idx: number, hex: string, x?: number, y?: number) => {
    const next = [...safeColors];
    next[idx] = hex;
    if (x !== undefined && y !== undefined) {
      setPuckPositions((prev) => prev.map((p, i) => (i === idx ? { x, y } : p)));
    }
    onChange({ colors: next, mode, intensity, grain });
  };

  const handleGridPointer = (clientX: number, clientY: number, idx: number) => {
    if (disabled || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const x = Math.max(0.05, Math.min(0.95, (clientX - rect.left) / rect.width));
    const y = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height));
    // 2D 색상 매핑: 가로=Hue(200°~360°~120°), 세로=Lightness(58%~76%)
    const hue = Math.round((210 + x * 240) % 360);
    const sat = Math.round(78 - y * 16);
    const light = Math.round(58 + (1 - y) * 14);
    updateColorAt(idx, hslToHex(hue, sat, light), x, y);
  };

  const addColor = () => {
    if (disabled || safeColors.length >= 3) return;
    const next = [...safeColors, PRESET_SWATCHES[(safeColors.length + 5) % PRESET_SWATCHES.length]];
    setActiveIndex(next.length - 1);
    onChange({ colors: next, mode, intensity, grain });
  };

  const removeColor = () => {
    if (disabled || safeColors.length <= 1) return;
    const next = safeColors.slice(0, -1);
    setActiveIndex(Math.min(activeIndex, next.length - 1));
    onChange({ colors: next, mode, intensity, grain });
  };

  // 도트 그리드 15 x 11 생성
  const rows = 11;
  const cols = 15;
  const dots: { r: number; c: number; color: string }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c / (cols - 1);
      const y = r / (rows - 1);
      const hue = Math.round((210 + x * 240) % 360);
      const sat = Math.round(80 - y * 15);
      const light = Math.round(56 + (1 - y) * 16);
      dots.push({ r, c, color: hslToHex(hue, sat, light) });
    }
  }

  return (
    <div className="w-full max-w-[260px] select-none rounded-2xl border border-black/[0.08] bg-[#ececef] p-3.5 shadow-sm space-y-3">
      {/* 상단 모드 선택 (자동 / 라이트 / 다크) */}
      <div className="flex items-center justify-center gap-3">
        {(
          [
            { id: 'auto', icon: Sparkles, title: '자동' },
            { id: 'light', icon: Sun, title: '라이트' },
            { id: 'dark', icon: Moon, title: '다크' },
          ] as const
        ).map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              title={m.title}
              onClick={() => onChange({ colors: safeColors, mode: m.id, intensity, grain })}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                active
                  ? 'bg-black/[0.08] text-[#1d1d1f] shadow-2xs'
                  : 'text-[#6e6e73] hover:bg-black/[0.04]'
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>

      {/* 중앙 2D 도트 컬러 그리드 + 겹친 컬러 퍽 */}
      <div
        ref={gridRef}
        onPointerMove={(e) => {
          if (draggingIdx.current !== null) {
            handleGridPointer(e.clientX, e.clientY, draggingIdx.current);
          }
        }}
        onPointerUp={() => {
          draggingIdx.current = null;
        }}
        onPointerLeave={() => {
          draggingIdx.current = null;
        }}
        onClick={(e) => {
          if (draggingIdx.current === null) {
            handleGridPointer(e.clientX, e.clientY, activeIndex);
          }
        }}
        className="relative grid cursor-crosshair rounded-xl bg-white/40 p-3"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gap: '8px',
        }}
      >
        {dots.map((d) => (
          <span
            key={`${d.r}-${d.c}`}
            className="mx-auto h-1 w-1 rounded-full"
            style={{ backgroundColor: d.color }}
          />
        ))}

        {/* 컬러 퍽들 (1~3개) */}
        {safeColors.map((hex, idx) => {
          const pos = puckPositions[idx] || { x: 0.5, y: 0.5 };
          const isActive = idx === activeIndex;
          return (
            <button
              key={idx}
              type="button"
              disabled={disabled}
              onPointerDown={(e) => {
                e.stopPropagation();
                setActiveIndex(idx);
                draggingIdx.current = idx;
              }}
              style={{
                left: `${pos.x * 100}%`,
                top: `${pos.y * 100}%`,
                backgroundColor: hex,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-md transition-transform ${
                isActive ? 'h-9 w-9 z-20 scale-105' : 'h-7 w-7 z-10'
              }`}
              title={`테마 색상 ${idx + 1}: ${hex}`}
            />
          );
        })}
      </div>

      {/* - / + 색상 개수 조절 */}
      <div className="flex items-center justify-center gap-6 text-[#424245]">
        <button
          type="button"
          disabled={disabled || safeColors.length <= 1}
          onClick={removeColor}
          className="rounded-md p-1 hover:bg-black/[0.06] disabled:opacity-30"
          title="색상 제거"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={disabled || safeColors.length >= 3}
          onClick={addColor}
          className="rounded-md p-1 hover:bg-black/[0.06] disabled:opacity-30"
          title="색상 추가 (최대 3개)"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 하단 9색 원형 프리셋 스와치 바 */}
      <div className="flex items-center justify-between gap-1">
        <ChevronLeft className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
        <div className="flex items-center gap-1">
          {PRESET_SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              disabled={disabled}
              onClick={() => updateColorAt(activeIndex, swatch)}
              style={{ backgroundColor: swatch }}
              className="h-4.5 w-4.5 rounded-full shadow-2xs hover:scale-110 transition-transform"
              title={swatch}
            />
          ))}
        </div>
        <ChevronRight className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
      </div>

      {/* 최하단: 웨이브 강도 슬라이더 + 원형 그레인 다이얼 */}
      <div className="flex items-center gap-3 pt-1">
        <div className="relative flex h-8 flex-1 items-center rounded-full bg-black/[0.08] px-2">
          <svg
            viewBox="0 0 140 24"
            className="h-5 w-full text-[#86868b]/50 pointer-events-none"
            fill="none"
          >
            <path
              d="M2 12 Q 10 4, 18 12 T 34 12 T 50 12 T 66 12 T 82 12 T 98 12 T 114 12 T 130 12"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <input
            type="range"
            min={0}
            max={100}
            disabled={disabled}
            value={intensity}
            onChange={(e) =>
              onChange({
                colors: safeColors,
                mode,
                intensity: Number(e.target.value),
                grain,
              })
            }
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            title={`테마 강도: ${intensity}%`}
          />
          <div
            className="pointer-events-none absolute top-1/2 h-9 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-md"
            style={{ left: `${Math.max(8, Math.min(92, intensity))}%` }}
          />
        </div>

        {/* 원형 그레인 다이얼 */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            const nextGrain = (grain + 25) % 125;
            onChange({
              colors: safeColors,
              mode,
              intensity,
              grain: nextGrain > 100 ? 0 : nextGrain,
            });
          }}
          title={`그레인 질감: ${grain}% (클릭하여 조절)`}
          className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dashed border-[#86868b]/50"
        >
          <div className="h-6 w-6 rounded-full border border-black/[0.1] bg-white/60 shadow-2xs" />
          <div
            className="absolute h-1.5 w-2.5 rounded-full bg-white shadow-sm"
            style={{
              transform: `rotate(${(grain / 100) * 270 - 135}deg) translateY(-13px)`,
            }}
          />
        </button>
      </div>
    </div>
  );
};
