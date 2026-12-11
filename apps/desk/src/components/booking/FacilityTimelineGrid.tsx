'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import type {
  FacilityDto,
  FacilityGroupDto,
  FacilityTimelineItemDto,
  FacilityTimelineSlotDto,
} from '@lemail/shared-types';
import {
  DEFAULT_GROUP_COLOR,
  hexToRgba,
  normalizeHexColor,
} from '../../lib/color';
import { DatePicker } from '../common/DatePicker';

export type TimelineViewMode = 'day' | 'week';

export interface SlotRangeSelection {
  facility: FacilityDto;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  startAt: string; // ISO 8601
  endAt: string; // ISO 8601
}

export interface FacilityTimelineGridProps {
  items: FacilityTimelineItemDto[];
  groups?: FacilityGroupDto[];
  selectedDate: string; // YYYY-MM-DD
  onDateChange: (date: string) => void;
  viewMode: TimelineViewMode;
  onViewModeChange: (mode: TimelineViewMode) => void;
  loading?: boolean;
  error?: string | null;
  highlightedFacilityId?: string | null;
  onOpenMobileFilter?: () => void;
  onSelectSlotRange?: (selection: SlotRangeSelection) => void;
  onSelectBooking?: (slot: FacilityTimelineSlotDto, facility: FacilityDto) => void;
  onSelectFacilityInfo?: (facility: FacilityDto) => void;
}

const DAY_START_HOUR = 8;
const DAY_END_HOUR = 21;
const TOTAL_MINUTES = (DAY_END_HOUR - DAY_START_HOUR) * 60; // 780 mins
const SLOT_COUNT = 26; // 26 * 30min = 13h (08:00 ~ 21:00)
const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDaysYmd(ymd: string, delta: number): string {
  const d = parseYmd(ymd);
  d.setDate(d.getDate() + delta);
  return formatYmd(d);
}

function getWeekDays(ymd: string): string[] {
  const d = parseYmd(ymd);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setDate(d.getDate() + diffToMon);
  return Array.from({ length: 7 }, (_, i) => {
    const cur = new Date(mon);
    cur.setDate(mon.getDate() + i);
    return formatYmd(cur);
  });
}

function parseHhmmToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToHhmm(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function formatDurationLabel(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}시간 ${m}분`;
  if (h > 0) return `${h}시간`;
  return `${m}분`;
}

function buildLocalDate(ymd: string, minsFromMidnight: number): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  const h = Math.floor(minsFromMidnight / 60);
  const min = minsFromMidnight % 60;
  return new Date(y, (m || 1) - 1, d || 1, h, min, 0, 0);
}

function formatTimeFromIso(iso: string): string {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export const FacilityTimelineGrid: React.FC<FacilityTimelineGridProps> = ({
  items,
  groups = [],
  selectedDate,
  onDateChange,
  viewMode,
  onViewModeChange,
  loading = false,
  error = null,
  highlightedFacilityId = null,
  onOpenMobileFilter,
  onSelectSlotRange,
  onSelectBooking,
  onSelectFacilityInfo,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [dragState, setDragState] = useState<{
    facilityId: string;
    anchorIdx: number;
    currentIdx: number;
  } | null>(null);

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!highlightedFacilityId) return;
    const el = rowRefs.current.get(highlightedFacilityId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [highlightedFacilityId]);

  const todayYmd = useMemo(() => formatYmd(now), [now]);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);

  const groupColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.id, normalizeHexColor(g.color));
    }
    return map;
  }, [groups]);

  const getFacilityGroupColor = useCallback(
    (facility: FacilityDto): string => {
      if (!facility.groupId) return DEFAULT_GROUP_COLOR;
      return groupColorMap.get(facility.groupId) ?? DEFAULT_GROUP_COLOR;
    },
    [groupColorMap],
  );

  const isCellAvailable = useCallback(
    (item: FacilityTimelineItemDto, slotIdx: number): boolean => {
      const { facility, slots } = item;
      if (facility.status !== 'ACTIVE') return false;

      const slotStartMin = DAY_START_HOUR * 60 + slotIdx * 30;
      const slotEndMin = slotStartMin + 30;

      const opStart = parseHhmmToMinutes(facility.operatingStartTime);
      const opEnd = parseHhmmToMinutes(facility.operatingEndTime);
      if (opStart !== null && slotStartMin < opStart) return false;
      if (opEnd !== null && slotEndMin > opEnd) return false;

      const slotStartDate = buildLocalDate(selectedDate, slotStartMin);
      if (slotStartDate.getTime() <= now.getTime()) return false;

      const slotEndDate = buildLocalDate(selectedDate, slotEndMin);
      for (const s of slots) {
        if (s.status !== 'APPROVED' && s.status !== 'PENDING') continue;
        const sStart = new Date(s.startAt).getTime();
        const sEnd = new Date(s.endAt).getTime();
        if (sStart < slotEndDate.getTime() && sEnd > slotStartDate.getTime()) {
          return false;
        }
      }

      return true;
    },
    [now, selectedDate],
  );

  // Finalize drag selection on mouseup
  useEffect(() => {
    if (!dragState) return;

    const handleMouseUp = () => {
      const item = items.find((i) => i.facility.id === dragState.facilityId);
      if (item && onSelectSlotRange) {
        const minIdx = Math.min(dragState.anchorIdx, dragState.currentIdx);
        const maxIdx = Math.max(dragState.anchorIdx, dragState.currentIdx);
        const startMin = DAY_START_HOUR * 60 + minIdx * 30;
        const endMin = DAY_START_HOUR * 60 + (maxIdx + 1) * 30;
        const startDate = buildLocalDate(selectedDate, startMin);
        const endDate = buildLocalDate(selectedDate, endMin);

        onSelectSlotRange({
          facility: item.facility,
          date: selectedDate,
          startTime: minutesToHhmm(startMin),
          endTime: minutesToHhmm(endMin),
          startAt: startDate.toISOString(),
          endAt: endDate.toISOString(),
        });
      }
      setDragState(null);
    };

    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, [dragState, items, onSelectSlotRange, selectedDate]);

  const handleCellMouseDown = (item: FacilityTimelineItemDto, idx: number) => {
    if (!isCellAvailable(item, idx)) return;
    setDragState({
      facilityId: item.facility.id,
      anchorIdx: idx,
      currentIdx: idx,
    });
  };

  const handleCellMouseEnter = (item: FacilityTimelineItemDto, idx: number) => {
    if (!dragState || dragState.facilityId !== item.facility.id) return;
    // Check all cells between anchorIdx and idx are available
    const step = idx >= dragState.anchorIdx ? 1 : -1;
    let validIdx = dragState.anchorIdx;
    for (let i = dragState.anchorIdx; step > 0 ? i <= idx : i >= idx; i += step) {
      if (!isCellAvailable(item, i)) break;
      validIdx = i;
    }
    setDragState((prev) => (prev ? { ...prev, currentIdx: validIdx } : null));
  };

  const handleWeekCellClick = (facility: FacilityDto, dayYmd: string) => {
    if (facility.status !== 'ACTIVE' || !onSelectSlotRange) return;
    if (dayYmd < todayYmd) return;

    let startMin = 9 * 60;
    if (dayYmd === todayYmd) {
      const nextHalfHour = Math.ceil((nowMinutes + 1) / 30) * 30;
      startMin = Math.max(9 * 60, nextHalfHour);
      if (startMin >= 20 * 60 + 30) {
        startMin = 20 * 60;
      }
    }
    const opStart = parseHhmmToMinutes(facility.operatingStartTime);
    if (opStart !== null && startMin < opStart) {
      startMin = opStart;
    }
    let endMin = startMin + 60;
    const opEnd = parseHhmmToMinutes(facility.operatingEndTime);
    if (opEnd !== null && endMin > opEnd) {
      endMin = opEnd;
    }
    if (endMin <= startMin) return;

    const startDate = buildLocalDate(dayYmd, startMin);
    const endDate = buildLocalDate(dayYmd, endMin);

    onSelectSlotRange({
      facility,
      date: dayYmd,
      startTime: minutesToHhmm(startMin),
      endTime: minutesToHhmm(endMin),
      startAt: startDate.toISOString(),
      endAt: endDate.toISOString(),
    });
  };

  const showNowLine =
    viewMode === 'day' &&
    selectedDate === todayYmd &&
    nowMinutes >= DAY_START_HOUR * 60 &&
    nowMinutes <= DAY_END_HOUR * 60;
  const nowLineLeftPct = ((nowMinutes - DAY_START_HOUR * 60) / TOTAL_MINUTES) * 100;

  const renderFacilityHeaderCell = (facility: FacilityDto) => {
    const isMaintenance = facility.status === 'MAINTENANCE';
    const isHighlighted = highlightedFacilityId === facility.id;
    const groupColor = getFacilityGroupColor(facility);
    const tint = hexToRgba(groupColor, 0.14);

    return (
      <div
        style={
          isHighlighted
            ? {
                backgroundColor: '#ffffff',
                backgroundImage: `linear-gradient(${tint}, ${tint})`,
                boxShadow: `inset 3px 0 0 ${groupColor}`,
              }
            : undefined
        }
        className={`w-44 sm:w-52 shrink-0 sticky left-0 z-20 border-r border-black/[0.08] px-3 py-2.5 transition ${
          isHighlighted
            ? ''
            : isMaintenance
              ? 'bg-slate-50'
              : 'bg-white'
        }`}
      >
        <div className="flex items-start justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onSelectFacilityInfo?.(facility)}
            className="group flex min-w-0 items-center gap-1 text-left"
            title="시설 상세 정보 보기"
          >
            <span className="truncate text-xs font-bold text-[#1d1d1f] group-hover:text-[#0071e3] transition">
              {facility.name}
            </span>
            <Info className="h-3 w-3 shrink-0 text-[#86868b] opacity-0 group-hover:opacity-100 transition" />
          </button>
          {isMaintenance ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
              <Wrench className="h-2.5 w-2.5" />
              점검중
            </span>
          ) : (
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                facility.approvalPolicy === 'INSTANT'
                  ? 'bg-sky-50 text-sky-700 border border-sky-200/70'
                  : 'bg-indigo-50 text-indigo-700 border border-indigo-200/70'
              }`}
            >
              {facility.approvalPolicy === 'INSTANT' ? '즉시확정' : '승인필요'}
            </span>
          )}
        </div>
        <div className="mt-1 flex items-center gap-1.5 truncate text-[10px] text-[#86868b]">
          {facility.location && <span className="truncate">{facility.location}</span>}
          {facility.location && facility.capacity !== null && <span>·</span>}
          {facility.capacity !== null && <span className="shrink-0">{facility.capacity}명</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-1 flex-col min-w-0 min-h-0 bg-white">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-black/[0.08] bg-white px-4 py-2.5">
        {/* Left: Mobile Filter + Date Nav + DatePicker */}
        <div className="flex items-center gap-2">
          {onOpenMobileFilter && (
            <button
              type="button"
              onClick={onOpenMobileFilter}
              className="inline-flex lg:hidden h-8 items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#1d1d1f] shadow-xs hover:bg-black/[0.03]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#6e6e73]" />
              <span>필터</span>
            </button>
          )}

          <div className="inline-flex items-center rounded-lg border border-black/[0.1] bg-white shadow-xs">
            <button
              type="button"
              onClick={() => onDateChange(addDaysYmd(selectedDate, viewMode === 'week' ? -7 : -1))}
              className="flex h-8 w-7 items-center justify-center rounded-l-lg text-[#424245] hover:bg-black/[0.04] transition"
              title={viewMode === 'week' ? '이전 주' : '이전 날'}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDateChange(todayYmd)}
              className="h-8 border-x border-black/[0.08] px-2.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.04] transition"
            >
              오늘
            </button>
            <button
              type="button"
              onClick={() => onDateChange(addDaysYmd(selectedDate, viewMode === 'week' ? 7 : 1))}
              className="flex h-8 w-7 items-center justify-center rounded-r-lg text-[#424245] hover:bg-black/[0.04] transition"
              title={viewMode === 'week' ? '다음 주' : '다음 날'}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="w-36">
            <DatePicker value={selectedDate} onChange={onDateChange} size="sm" />
          </div>
        </div>

        {/* Center: Day / Week Switcher */}
        <div className="inline-flex rounded-lg bg-[#f5f5f7] p-0.5 border border-black/[0.06]">
          <button
            type="button"
            onClick={() => onViewModeChange('day')}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
              viewMode === 'day'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            일간
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('week')}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
              viewMode === 'week'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            주간
          </button>
        </div>

        {/* Right: Legend + New Booking Button */}
        <div className="flex items-center gap-3">
          <div className="hidden xl:flex items-center gap-2.5 text-[11px] text-[#6e6e73]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs border border-black/[0.15] bg-white" />
              가능
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0071e3]/20 border-l-2 border-[#0071e3]" />
              확정
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0071e3]" />
              내 예약
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-amber-100 border border-dashed border-amber-400" />
              승인대기
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-slate-200" />
              점검중
            </span>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* Timeline Content */}
      <div className="relative flex-1 overflow-auto select-none">
        {loading && items.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-[#86868b]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
            <span>타임라인을 불러오는 중입니다...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
            <Clock className="h-8 w-8 text-[#86868b]/50" />
            <p className="text-sm font-semibold text-[#1d1d1f]">표시할 시설이 없습니다</p>
            <p className="text-xs text-[#86868b]">
              좌측 그룹 필터나 검색 조건을 변경해 보세요.
            </p>
          </div>
        ) : viewMode === 'day' ? (
          /* ================= DAY VIEW ================= */
          <div className="flex min-h-full min-w-[960px] flex-col">
            {/* Sticky Time Header */}
            <div className="sticky top-0 z-30 flex shrink-0 border-b border-black/[0.08] bg-[#f5f5f7]">
              <div className="w-44 sm:w-52 shrink-0 sticky left-0 z-40 border-r border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] font-semibold text-[#6e6e73]">
                시설 / 자원 ({items.length})
              </div>
              <div className="relative flex flex-1">
                {Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => {
                  const hour = DAY_START_HOUR + i;
                  return (
                    <div
                      key={hour}
                      className="flex-1 border-r border-black/[0.06] px-1.5 py-2 text-[11px] font-semibold text-[#6e6e73]"
                    >
                      {pad2(hour)}:00
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Facility Rows */}
            <div className="relative flex flex-1 flex-col divide-y divide-black/[0.06]">
              {items.map((item) => {
                const { facility, slots } = item;
                const isMaintenance = facility.status === 'MAINTENANCE';
                const isHighlighted = highlightedFacilityId === facility.id;
                const groupColor = getFacilityGroupColor(facility);
                const isDraggingThis = dragState?.facilityId === facility.id;
                const dragMin = isDraggingThis
                  ? Math.min(dragState.anchorIdx, dragState.currentIdx)
                  : -1;
                const dragMax = isDraggingThis
                  ? Math.max(dragState.anchorIdx, dragState.currentIdx)
                  : -1;

                const dayStartDate = buildLocalDate(selectedDate, DAY_START_HOUR * 60);
                const dayEndDate = buildLocalDate(selectedDate, DAY_END_HOUR * 60);

                return (
                  <div
                    key={facility.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(facility.id, el);
                      else rowRefs.current.delete(facility.id);
                    }}
                    style={
                      isHighlighted
                        ? { boxShadow: `inset 0 0 0 1px ${hexToRgba(groupColor, 0.35)}` }
                        : undefined
                    }
                    className="flex min-h-[64px] transition-colors"
                  >
                    {renderFacilityHeaderCell(facility)}

                    {/* 26 Half-Hour Slots + Overlaid Booking Blocks */}
                    <div
                      style={
                        isHighlighted
                          ? { backgroundColor: hexToRgba(groupColor, 0.06) }
                          : undefined
                      }
                      className="relative flex flex-1"
                      title={
                        isMaintenance ? '점검 중인 시설은 예약할 수 없습니다.' : undefined
                      }
                    >
                      {/* Background Grid Cells */}
                      {Array.from({ length: SLOT_COUNT }, (_, idx) => {
                        const available = isCellAvailable(item, idx);
                        const inDrag = isDraggingThis && idx >= dragMin && idx <= dragMax;
                        const isHourBorder = idx % 2 === 1;

                        return (
                          <div
                            key={idx}
                            onMouseDown={() => handleCellMouseDown(item, idx)}
                            onMouseEnter={() => handleCellMouseEnter(item, idx)}
                            className={`relative flex-1 border-r ${
                              isHourBorder ? 'border-black/[0.07]' : 'border-black/[0.03]'
                            } transition-colors ${
                              isMaintenance
                                ? isHighlighted
                                  ? 'bg-slate-200/75 cursor-not-allowed'
                                  : 'bg-slate-200/85 cursor-not-allowed'
                                : inDrag
                                  ? 'bg-[#0071e3]/20 border-y border-[#0071e3] cursor-pointer'
                                  : available
                                    ? isHighlighted
                                      ? 'bg-transparent hover:bg-black/[0.04] cursor-pointer'
                                      : 'bg-white hover:bg-[#0071e3]/[0.06] cursor-pointer'
                                    : isHighlighted
                                      ? 'bg-slate-200/50 cursor-not-allowed'
                                      : 'bg-slate-200/60 cursor-not-allowed'
                            }`}
                          />
                        );
                      })}

                      {/* Drag Tooltip */}
                      {isDraggingThis && (
                        <div
                          style={{
                            left: `${(dragMin / SLOT_COUNT) * 100}%`,
                          }}
                          className="pointer-events-none absolute top-1 z-30 rounded-md bg-[#1d1d1f] px-2 py-0.5 text-[10px] font-semibold text-white shadow-md whitespace-nowrap"
                        >
                          {minutesToHhmm(DAY_START_HOUR * 60 + dragMin * 30)} ~{' '}
                          {minutesToHhmm(DAY_START_HOUR * 60 + (dragMax + 1) * 30)} (
                          {formatDurationLabel((dragMax - dragMin + 1) * 30)})
                        </div>
                      )}

                      {/* Current Time Line */}
                      {showNowLine && (
                        <div
                          style={{ left: `${nowLineLeftPct}%` }}
                          className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-rose-500"
                        />
                      )}

                      {/* Booking Slot Blocks */}
                      {slots.map((slot) => {
                        const sStart = new Date(slot.startAt);
                        const sEnd = new Date(slot.endAt);
                        const clampedStart = Math.max(sStart.getTime(), dayStartDate.getTime());
                        const clampedEnd = Math.min(sEnd.getTime(), dayEndDate.getTime());
                        if (clampedEnd <= clampedStart) return null;

                        const startOffsetMins =
                          (clampedStart - dayStartDate.getTime()) / 60_000;
                        const durationMins = (clampedEnd - clampedStart) / 60_000;
                        const leftPct = (startOffsetMins / TOTAL_MINUTES) * 100;
                        const widthPct = (durationMins / TOTAL_MINUTES) * 100;

                        const isPending = slot.status === 'PENDING';
                        const isMine = Boolean(slot.isMine);

                        return (
                          <button
                            key={slot.bookingId}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectBooking?.(slot, facility);
                            }}
                            style={{
                              left: `calc(${leftPct}% + 1px)`,
                              width: `calc(${widthPct}% - 2px)`,
                            }}
                            title={`${slot.title} (${formatTimeFromIso(slot.startAt)}~${formatTimeFromIso(slot.endAt)} · ${slot.requesterName})`}
                            className={`absolute top-1.5 bottom-1.5 z-10 flex flex-col justify-center overflow-hidden rounded-md px-2 text-left transition hover:brightness-95 ${
                              isPending
                                ? 'bg-amber-50 border border-dashed border-amber-400 text-amber-900'
                                : isMine
                                  ? 'bg-[#0071e3] text-white shadow-xs'
                                  : 'bg-[#0071e3]/12 border border-[#0071e3]/30 text-[#1d1d1f]'
                            }`}
                          >
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="truncate text-[11px] font-semibold leading-tight">
                                {slot.title}
                              </span>
                              {isMine && !isPending && (
                                <span className="shrink-0 rounded bg-white/20 px-1 py-0.2 text-[9px] font-bold text-white">
                                  내 예약
                                </span>
                              )}
                              {isPending && (
                                <span className="shrink-0 rounded bg-amber-200/80 px-1 py-0.2 text-[9px] font-bold text-amber-900">
                                  승인대기
                                </span>
                              )}
                            </div>
                            <span
                              className={`truncate text-[10px] leading-tight ${
                                isMine && !isPending ? 'text-white/80' : 'text-[#6e6e73]'
                              }`}
                            >
                              {formatTimeFromIso(slot.startAt)}~{formatTimeFromIso(slot.endAt)} ·{' '}
                              {slot.requesterName}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Filler Row: 남은 세로 여백까지 시간축 구분선 및 현재 시각선 연장 */}
              <div className="flex flex-1">
                <div className="sticky left-0 z-20 w-44 shrink-0 border-r border-black/[0.08] bg-white sm:w-52" />
                <div className="relative flex flex-1">
                  {Array.from({ length: SLOT_COUNT }, (_, idx) => {
                    const isHourBorder = idx % 2 === 1;
                    return (
                      <div
                        key={idx}
                        className={`flex-1 border-r ${
                          isHourBorder ? 'border-black/[0.07]' : 'border-black/[0.03]'
                        } bg-white`}
                      />
                    );
                  })}
                  {showNowLine && (
                    <div
                      style={{ left: `${nowLineLeftPct}%` }}
                      className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-rose-500"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ================= WEEK VIEW ================= */
          <div className="flex min-h-full min-w-[960px] flex-col">
            {/* Sticky Week Header */}
            <div className="sticky top-0 z-30 flex shrink-0 border-b border-black/[0.08] bg-[#f5f5f7]">
              <div className="w-44 sm:w-52 shrink-0 sticky left-0 z-40 border-r border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] font-semibold text-[#6e6e73]">
                시설 / 자원 ({items.length})
              </div>
              <div className="grid flex-1 grid-cols-7">
                {weekDays.map((ymd) => {
                  const d = parseYmd(ymd);
                  const isToday = ymd === todayYmd;
                  const weekday = WEEKDAY_KO[d.getDay()];
                  return (
                    <div
                      key={ymd}
                      className={`border-r border-black/[0.06] px-2 py-2 text-center text-[11px] font-semibold ${
                        isToday ? 'bg-[#0071e3]/10 text-[#0071e3]' : 'text-[#6e6e73]'
                      }`}
                    >
                      <span>
                        {d.getMonth() + 1}/{d.getDate()} ({weekday})
                      </span>
                      {isToday && (
                        <span className="ml-1 rounded bg-[#0071e3] px-1 py-0.2 text-[9px] font-bold text-white">
                          오늘
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Facility Rows */}
            <div className="flex flex-1 flex-col divide-y divide-black/[0.06]">
              {items.map((item) => {
                const { facility, slots } = item;
                const isMaintenance = facility.status === 'MAINTENANCE';
                const isHighlighted = highlightedFacilityId === facility.id;
                const groupColor = getFacilityGroupColor(facility);

                return (
                  <div
                    key={facility.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(facility.id, el);
                      else rowRefs.current.delete(facility.id);
                    }}
                    style={
                      isHighlighted
                        ? { boxShadow: `inset 0 0 0 1px ${hexToRgba(groupColor, 0.35)}` }
                        : undefined
                    }
                    className="flex min-h-[84px]"
                  >
                    {renderFacilityHeaderCell(facility)}

                    <div
                      style={
                        isHighlighted
                          ? { backgroundColor: hexToRgba(groupColor, 0.06) }
                          : undefined
                      }
                      className="grid flex-1 grid-cols-7"
                    >
                      {weekDays.map((ymd) => {
                        const isPastDay = ymd < todayYmd;
                        const dayStartMs = buildLocalDate(ymd, 0).getTime();
                        const dayEndMs = buildLocalDate(addDaysYmd(ymd, 1), 0).getTime();

                        const daySlots = slots
                          .filter((s) => {
                            const sStart = new Date(s.startAt).getTime();
                            const sEnd = new Date(s.endAt).getTime();
                            return sStart < dayEndMs && sEnd > dayStartMs;
                          })
                          .sort(
                            (a, b) =>
                              new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
                          );

                        const canClickCell = !isMaintenance && !isPastDay;

                        return (
                          <div
                            key={ymd}
                            onClick={() => canClickCell && handleWeekCellClick(facility, ymd)}
                            title={
                              isMaintenance
                                ? '점검 중인 시설은 예약할 수 없습니다.'
                                : isPastDay
                                  ? '과거 날짜는 예약할 수 없습니다.'
                                  : '클릭하여 예약 신청'
                            }
                            className={`border-r border-black/[0.06] p-1.5 space-y-1 transition-colors ${
                              isMaintenance
                                ? isHighlighted
                                  ? 'bg-slate-200/75 cursor-not-allowed'
                                  : 'bg-slate-200/85 cursor-not-allowed'
                                : isPastDay
                                  ? isHighlighted
                                    ? 'bg-slate-200/50 cursor-not-allowed'
                                    : 'bg-slate-200/60 cursor-not-allowed'
                                  : isHighlighted
                                    ? 'bg-transparent hover:bg-black/[0.03] cursor-pointer'
                                    : 'bg-white hover:bg-[#0071e3]/[0.04] cursor-pointer'
                            }`}
                          >
                            {daySlots.map((slot) => {
                              const isPending = slot.status === 'PENDING';
                              const isMine = Boolean(slot.isMine);

                              return (
                                <button
                                  key={slot.bookingId}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectBooking?.(slot, facility);
                                  }}
                                  className={`w-full rounded px-1.5 py-1 text-left transition hover:brightness-95 ${
                                    isPending
                                      ? 'bg-amber-50 border border-dashed border-amber-400 text-amber-900'
                                      : isMine
                                        ? 'bg-[#0071e3] text-white shadow-xs'
                                        : 'bg-[#0071e3]/12 border border-[#0071e3]/30 text-[#1d1d1f]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1 text-[10px] font-bold leading-tight">
                                    <span className="truncate">
                                      {formatTimeFromIso(slot.startAt)}~
                                      {formatTimeFromIso(slot.endAt)}
                                    </span>
                                    {isPending && (
                                      <span className="shrink-0 text-[9px] text-amber-700">
                                        대기
                                      </span>
                                    )}
                                  </div>
                                  <div className="truncate text-[10px] leading-tight opacity-90">
                                    {slot.title}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Filler Row: 남은 세로 여백까지 요일 축 구분선 연장 */}
              <div className="flex flex-1">
                <div className="sticky left-0 z-20 w-44 shrink-0 border-r border-black/[0.08] bg-white sm:w-52" />
                <div className="grid flex-1 grid-cols-7">
                  {weekDays.map((ymd) => {
                    const isToday = ymd === todayYmd;
                    const isPastDay = ymd < todayYmd;
                    return (
                      <div
                        key={ymd}
                        className={`border-r border-black/[0.06] ${
                          isToday
                            ? 'bg-[#0071e3]/[0.03]'
                            : isPastDay
                              ? 'bg-[#f5f5f7]/60'
                              : 'bg-white'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
