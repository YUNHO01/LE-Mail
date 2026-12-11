'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  Wrench,
} from 'lucide-react';
import {
  FacilityApprovalPolicy,
  FacilityBookingStatus,
  FacilityStatus,
  type FacilityBookingDto,
  type FacilityDto,
} from '@lemail/shared-types';
import { DatePicker } from '@/components/common/DatePicker';

export type TimelineViewMode = 'day' | 'week';

export interface AdminFacilityTimelineItem {
  facility: FacilityDto;
  bookings: FacilityBookingDto[];
}

export interface AdminFacilityTimelineGridProps {
  items: AdminFacilityTimelineItem[];
  selectedDate: string; // YYYY-MM-DD
  onDateChange: (date: string) => void;
  viewMode: TimelineViewMode;
  onViewModeChange: (mode: TimelineViewMode) => void;
  loading?: boolean;
  error?: string | null;
  highlightedFacilityId?: string | null;
  onSelectBooking?: (booking: FacilityBookingDto, facility: FacilityDto) => void;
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

export function formatYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDaysYmd(ymd: string, delta: number): string {
  const d = parseYmd(ymd);
  d.setDate(d.getDate() + delta);
  return formatYmd(d);
}

export function getWeekDays(ymd: string): string[] {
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

export const AdminFacilityTimelineGrid: React.FC<AdminFacilityTimelineGridProps> = ({
  items,
  selectedDate,
  onDateChange,
  viewMode,
  onViewModeChange,
  loading = false,
  error = null,
  highlightedFacilityId = null,
  onSelectBooking,
  onSelectFacilityInfo,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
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

  const isCellAvailable = useCallback(
    (item: AdminFacilityTimelineItem, slotIdx: number): boolean => {
      const { facility, bookings } = item;
      if (facility.status !== FacilityStatus.ACTIVE) return false;

      const slotStartMin = DAY_START_HOUR * 60 + slotIdx * 30;
      const slotEndMin = slotStartMin + 30;

      const opStart = parseHhmmToMinutes(facility.operatingStartTime);
      const opEnd = parseHhmmToMinutes(facility.operatingEndTime);
      if (opStart !== null && slotStartMin < opStart) return false;
      if (opEnd !== null && slotEndMin > opEnd) return false;

      const slotStartDate = buildLocalDate(selectedDate, slotStartMin);
      const slotEndDate = buildLocalDate(selectedDate, slotEndMin);

      for (const b of bookings) {
        if (
          b.status !== FacilityBookingStatus.APPROVED &&
          b.status !== FacilityBookingStatus.PENDING
        ) {
          continue;
        }
        const bStart = new Date(b.startAt).getTime();
        const bEnd = new Date(b.endAt).getTime();
        if (bStart < slotEndDate.getTime() && bEnd > slotStartDate.getTime()) {
          return false;
        }
      }

      return true;
    },
    [selectedDate],
  );

  const showNowLine =
    viewMode === 'day' &&
    selectedDate === todayYmd &&
    nowMinutes >= DAY_START_HOUR * 60 &&
    nowMinutes <= DAY_END_HOUR * 60;
  const nowLineLeftPct = ((nowMinutes - DAY_START_HOUR * 60) / TOTAL_MINUTES) * 100;

  const renderFacilityHeaderCell = (facility: FacilityDto) => {
    const isMaintenance = facility.status === FacilityStatus.MAINTENANCE;
    const isInactive = facility.status === FacilityStatus.INACTIVE;
    const isHighlighted = highlightedFacilityId === facility.id;

    return (
      <div
        className={`sticky left-0 z-20 w-44 shrink-0 border-r border-black/[0.08] px-3 py-2.5 transition sm:w-52 ${
          isHighlighted
            ? 'bg-sky-50/90'
            : isMaintenance || isInactive
              ? 'bg-slate-50'
              : 'bg-white'
        }`}
      >
        <div className="flex items-start justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onSelectFacilityInfo?.(facility)}
            className="group flex min-w-0 items-center gap-1 text-left"
            title="시설 정보 선택"
          >
            <span className="truncate text-xs font-bold text-[#1d1d1f] transition group-hover:text-[#0071e3]">
              {facility.name}
            </span>
            <Info className="h-3 w-3 shrink-0 text-[#86868b] opacity-0 transition group-hover:opacity-100" />
          </button>
          {isMaintenance ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
              <Wrench className="h-2.5 w-2.5" />
              점검중
            </span>
          ) : isInactive ? (
            <span className="inline-flex shrink-0 items-center rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">
              비활성
            </span>
          ) : (
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                facility.approvalPolicy === FacilityApprovalPolicy.INSTANT
                  ? 'border border-sky-200/70 bg-sky-50 text-sky-700'
                  : 'border border-indigo-200/70 bg-indigo-50 text-indigo-700'
              }`}
            >
              {facility.approvalPolicy === FacilityApprovalPolicy.INSTANT
                ? '즉시확정'
                : '승인필요'}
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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-black/[0.08] bg-white px-4 py-2.5">
        {/* Left: Date Nav + DatePicker */}
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-black/[0.1] bg-white shadow-xs">
            <button
              type="button"
              onClick={() => onDateChange(addDaysYmd(selectedDate, viewMode === 'week' ? -7 : -1))}
              className="flex h-8 w-7 items-center justify-center rounded-l-lg text-[#424245] transition hover:bg-black/[0.04]"
              title={viewMode === 'week' ? '이전 주' : '이전 날'}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDateChange(todayYmd)}
              className="h-8 border-x border-black/[0.08] px-2.5 text-xs font-semibold text-[#1d1d1f] transition hover:bg-black/[0.04]"
            >
              오늘
            </button>
            <button
              type="button"
              onClick={() => onDateChange(addDaysYmd(selectedDate, viewMode === 'week' ? 7 : 1))}
              className="flex h-8 w-7 items-center justify-center rounded-r-lg text-[#424245] transition hover:bg-black/[0.04]"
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
        <div className="inline-flex rounded-lg border border-black/[0.06] bg-[#f5f5f7] p-0.5">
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

        {/* Right: Status Legend */}
        <div className="hidden items-center gap-2.5 text-[11px] text-[#6e6e73] md:flex">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-black/[0.15] bg-white" />
            가능
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-[#0071e3]/40 bg-[#0071e3]/15" />
            확정
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-dashed border-amber-400 bg-amber-100" />
            승인대기
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-slate-200" />
            점검중
          </span>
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
              선택한 그룹 또는 시설에 표시할 항목이 없습니다.
            </p>
          </div>
        ) : viewMode === 'day' ? (
          /* ================= DAY VIEW ================= */
          <div className="flex min-h-full min-w-[960px] flex-col">
            {/* Sticky Time Header */}
            <div className="sticky top-0 z-30 flex shrink-0 border-b border-black/[0.08] bg-[#f5f5f7]">
              <div className="sticky left-0 z-40 w-44 shrink-0 border-r border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] font-semibold text-[#6e6e73] sm:w-52">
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
                const { facility, bookings } = item;
                const isMaintenance = facility.status === FacilityStatus.MAINTENANCE;
                const isInactive = facility.status === FacilityStatus.INACTIVE;

                const dayStartDate = buildLocalDate(selectedDate, DAY_START_HOUR * 60);
                const dayEndDate = buildLocalDate(selectedDate, DAY_END_HOUR * 60);

                return (
                  <div
                    key={facility.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(facility.id, el);
                      else rowRefs.current.delete(facility.id);
                    }}
                    className={`flex min-h-[64px] transition-colors ${
                      highlightedFacilityId === facility.id
                        ? 'ring-1 ring-inset ring-[#0071e3]/40'
                        : ''
                    }`}
                  >
                    {renderFacilityHeaderCell(facility)}

                    {/* 26 Half-Hour Slots + Overlaid Booking Blocks */}
                    <div
                      className="relative flex flex-1"
                      title={
                        isMaintenance
                          ? '점검 중인 시설입니다.'
                          : isInactive
                            ? '비활성화된 시설입니다.'
                            : undefined
                      }
                    >
                      {/* Background Grid Cells */}
                      {Array.from({ length: SLOT_COUNT }, (_, idx) => {
                        const available = isCellAvailable(item, idx);
                        const isHourBorder = idx % 2 === 1;

                        return (
                          <div
                            key={idx}
                            className={`relative flex-1 border-r ${
                              isHourBorder ? 'border-black/[0.07]' : 'border-black/[0.03]'
                            } ${
                              isMaintenance || isInactive
                                ? 'bg-slate-100/80'
                                : available
                                  ? 'bg-white'
                                  : 'bg-[#f5f5f7]/70'
                            }`}
                          />
                        );
                      })}

                      {/* Current Time Line */}
                      {showNowLine && (
                        <div
                          style={{ left: `${nowLineLeftPct}%` }}
                          className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-rose-500"
                        />
                      )}

                      {/* Booking Slot Blocks */}
                      {bookings.map((booking) => {
                        const bStart = new Date(booking.startAt);
                        const bEnd = new Date(booking.endAt);
                        const clampedStart = Math.max(bStart.getTime(), dayStartDate.getTime());
                        const clampedEnd = Math.min(bEnd.getTime(), dayEndDate.getTime());
                        if (clampedEnd <= clampedStart) return null;

                        const startOffsetMins =
                          (clampedStart - dayStartDate.getTime()) / 60_000;
                        const durationMins = (clampedEnd - clampedStart) / 60_000;
                        const leftPct = (startOffsetMins / TOTAL_MINUTES) * 100;
                        const widthPct = (durationMins / TOTAL_MINUTES) * 100;

                        const isPending = booking.status === FacilityBookingStatus.PENDING;

                        return (
                          <button
                            key={booking.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectBooking?.(booking, facility);
                            }}
                            style={{
                              left: `calc(${leftPct}% + 1px)`,
                              width: `calc(${widthPct}% - 2px)`,
                            }}
                            title={`${booking.title} (${formatTimeFromIso(booking.startAt)}~${formatTimeFromIso(booking.endAt)} · ${booking.requesterName}) — 클릭하여 상세/처리`}
                            className={`absolute top-1.5 bottom-1.5 z-10 flex flex-col justify-center overflow-hidden rounded-md px-2 text-left transition hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-[#0071e3]/40 ${
                              isPending
                                ? 'border border-dashed border-amber-400 bg-amber-50 text-amber-900'
                                : 'border border-[#0071e3]/30 bg-[#0071e3]/12 text-[#1d1d1f]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-1">
                              <span className="truncate text-[11px] font-semibold leading-tight">
                                {booking.title}
                              </span>
                              {isPending && (
                                <span className="shrink-0 rounded bg-amber-200/80 px-1 py-0.2 text-[9px] font-bold text-amber-900">
                                  승인대기
                                </span>
                              )}
                            </div>
                            <span className="truncate text-[10px] leading-tight text-[#6e6e73]">
                              {formatTimeFromIso(booking.startAt)}~{formatTimeFromIso(booking.endAt)}{' '}
                              · {booking.requesterName}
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
              <div className="sticky left-0 z-40 w-44 shrink-0 border-r border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] font-semibold text-[#6e6e73] sm:w-52">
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
                const { facility, bookings } = item;
                const isMaintenance = facility.status === FacilityStatus.MAINTENANCE;
                const isInactive = facility.status === FacilityStatus.INACTIVE;

                return (
                  <div
                    key={facility.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(facility.id, el);
                      else rowRefs.current.delete(facility.id);
                    }}
                    className={`flex min-h-[84px] ${
                      highlightedFacilityId === facility.id
                        ? 'ring-1 ring-inset ring-[#0071e3]/40'
                        : ''
                    }`}
                  >
                    {renderFacilityHeaderCell(facility)}

                    <div className="grid flex-1 grid-cols-7">
                      {weekDays.map((ymd) => {
                        const isPastDay = ymd < todayYmd;
                        const dayStartMs = buildLocalDate(ymd, 0).getTime();
                        const dayEndMs = buildLocalDate(addDaysYmd(ymd, 1), 0).getTime();

                        const dayBookings = bookings
                          .filter((b) => {
                            const bStart = new Date(b.startAt).getTime();
                            const bEnd = new Date(b.endAt).getTime();
                            return bStart < dayEndMs && bEnd > dayStartMs;
                          })
                          .sort(
                            (a, b) =>
                              new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
                          );

                        return (
                          <div
                            key={ymd}
                            className={`space-y-1 border-r border-black/[0.06] p-1.5 transition-colors ${
                              isMaintenance || isInactive
                                ? 'bg-slate-100/80'
                                : isPastDay
                                  ? 'bg-[#f5f5f7]/60'
                                  : 'bg-white'
                            }`}
                          >
                            {dayBookings.map((booking) => {
                              const isPending = booking.status === FacilityBookingStatus.PENDING;

                              return (
                                <button
                                  key={booking.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectBooking?.(booking, facility);
                                  }}
                                  title={`${booking.title} (${formatTimeFromIso(booking.startAt)}~${formatTimeFromIso(booking.endAt)} · ${booking.requesterName})`}
                                  className={`w-full rounded px-1.5 py-1 text-left transition hover:brightness-95 ${
                                    isPending
                                      ? 'border border-dashed border-amber-400 bg-amber-50 text-amber-900'
                                      : 'border border-[#0071e3]/30 bg-[#0071e3]/12 text-[#1d1d1f]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1 text-[10px] font-bold leading-tight">
                                    <span className="truncate">
                                      {formatTimeFromIso(booking.startAt)}~
                                      {formatTimeFromIso(booking.endAt)}
                                    </span>
                                    {isPending && (
                                      <span className="shrink-0 text-[9px] text-amber-700">
                                        대기
                                      </span>
                                    )}
                                  </div>
                                  <div className="truncate text-[10px] leading-tight opacity-90">
                                    {booking.title}
                                  </div>
                                  <div className="truncate text-[9px] leading-tight text-[#6e6e73]">
                                    {booking.requesterName}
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

              {/* Filler Row: 남은 세로 여백까지 일간(요일) 축 구분선 연장 */}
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
