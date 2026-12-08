'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ColorPickerPopoverProps {
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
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

export const ColorPickerPopover: React.FC<ColorPickerPopoverProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [puckPos, setPuckPos] = useState<{ x: number; y: number }>({ x: 0.52, y: 0.45 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setCoords({
        top: Math.min(window.innerHeight - 300, rect.bottom + 8),
        left: Math.min(window.innerWidth - 260, rect.left),
      });
    }

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const pickAt = (clientX: number, clientY: number) => {
    if (!gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const x = Math.max(0.05, Math.min(0.95, (clientX - rect.left) / rect.width));
    const y = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height));
    setPuckPos({ x, y });
    const hue = Math.round((210 + x * 240) % 360);
    const sat = Math.round(78 - y * 16);
    const light = Math.round(58 + (1 - y) * 14);
    onChange(hslToHex(hue, sat, light));
  };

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
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        title={`색상 선택 (${value})`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-black/[0.12] bg-white hover:bg-[#f5f5f7] transition"
      >
        <span
          className="h-5 w-5 rounded-full border border-black/[0.1] shadow-2xs"
          style={{ backgroundColor: value }}
        />
      </button>

      {mounted &&
        open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[60] w-[244px] select-none rounded-2xl border border-black/[0.1] bg-[#ececef] p-3.5 shadow-2xl space-y-3"
          >
            {/* 2D 도트 컬러 그리드 + 퍽 */}
            <div
              ref={gridRef}
              onPointerDown={(e) => {
                dragging.current = true;
                pickAt(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (dragging.current) pickAt(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                dragging.current = false;
              }}
              onPointerLeave={() => {
                dragging.current = false;
              }}
              className="relative grid cursor-crosshair rounded-xl bg-white/40 p-3"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                gap: '7px',
              }}
            >
              {dots.map((d) => (
                <span
                  key={`${d.r}-${d.c}`}
                  className="mx-auto h-1 w-1 rounded-full"
                  style={{ backgroundColor: d.color }}
                />
              ))}
              <div
                style={{
                  left: `${puckPos.x * 100}%`,
                  top: `${puckPos.y * 100}%`,
                  backgroundColor: value,
                }}
                className="pointer-events-none absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-md"
              />
            </div>

            {/* 9색 원형 프리셋 스와치 바 */}
            <div className="flex items-center justify-between gap-1">
              <ChevronLeft className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
              <div className="flex items-center gap-1">
                {PRESET_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => {
                      onChange(swatch);
                      setOpen(false);
                    }}
                    style={{ backgroundColor: swatch }}
                    className="h-4.5 w-4.5 rounded-full shadow-2xs hover:scale-110 transition-transform"
                    title={swatch}
                  />
                ))}
              </div>
              <ChevronRight className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
