'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  Repeat,
  X,
} from 'lucide-react';
import type {
  FacilityBookingDto,
  FacilityBookingStatus,
} from '@lemail/shared-types';
import { facilityApi } from '../../../lib/facilityApi';
import { DatePicker } from '../../../components/common/DatePicker';
import { SelectDropdown, type SelectDropdownOption } from '../../../components/common/SelectDropdown';
import { ToggleSwitch } from '../../../components/common/ToggleSwitch';
import { MyBookingDetailPane } from '../../../components/booking/MyBookingDetailPane';

type StatusFilterValue = '' | FacilityBookingStatus;

const STATUS_FILTER_OPTIONS: SelectDropdownOption<StatusFilterValue>[] = [
  { value: '', label: '전체 상태' },
  { value: 'PENDING', label: '승인 대기' },
  { value: 'APPROVED', label: '확정' },
  { value: 'REJECTED', label: '반려' },
  { value: 'CANCELLED', label: '취소됨' },
];

const STATUS_BADGE_MAP: Record<
  FacilityBookingStatus,
  { label: string; className: string }
> = {
  APPROVED: {
    label: '확정',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  PENDING: {
    label: '승인 대기',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  REJECTED: {
    label: '반려',
    className: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  CANCELLED: {
    label: '취소됨',
    className: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
const PAGE_SIZE = 20;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatCompactRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} ~ ${endIso}`;
  }
  const datePart = `${pad2(s.getMonth() + 1)}/${pad2(s.getDate())} (${WEEKDAY_KO[s.getDay()]})`;
  const startTime = `${pad2(s.getHours())}:${pad2(s.getMinutes())}`;
  const endTime = `${pad2(e.getHours())}:${pad2(e.getMinutes())}`;
  return `${datePart} ${startTime}~${endTime}`;
}

function toStartOfDayIso(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).toISOString();
}

function toEndOfDayIso(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).toISOString();
}

export default function MyBookingsPage() {
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('');
  const [upcomingOnly, setUpcomingOnly] = useState<boolean>(true);
  const [startFrom, setStartFrom] = useState<string>('');
  const [endTo, setEndTo] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const [items, setItems] = useState<FacilityBookingDto[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);
  const [detailRefreshKey, setDetailRefreshKey] = useState<number>(0);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadBookings = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await facilityApi.listMyBookings({
          status: statusFilter || undefined,
          upcomingOnly,
          startFrom: startFrom ? toStartOfDayIso(startFrom) : undefined,
          endTo: endTo ? toEndOfDayIso(endTo) : undefined,
          page,
          pageSize: PAGE_SIZE,
        });
        setItems(res.items);
        setTotal(res.total);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : '내 예약 목록을 불러오지 못했습니다.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, upcomingOnly, startFrom, endTo, page],
  );

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(total / PAGE_SIZE)),
    [total],
  );

  const handleSelectBooking = (booking: FacilityBookingDto) => {
    setSelectedBookingId(booking.id);
    setMobileDetailOpen(true);
  };

  const handleBookingChanged = useCallback(() => {
    void loadBookings(true);
    setDetailRefreshKey((k) => k + 1);
    window.dispatchEvent(new CustomEvent('facility:refresh'));
  }, [loadBookings]);

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 (board/page.tsx와 동일 규격) */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        {/* 상단 타이틀 & 새로고침 */}
        <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">내 예약</h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              전체 {total}건{upcomingOnly ? ' · 다가오는 예약' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadBookings(true)}
            disabled={refreshing || loading}
            title="새로고침"
            aria-label="새로고침"
            className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing || loading ? 'animate-spin text-[#0071e3]' : ''}`}
            />
          </button>
        </div>

        {/* 필터 바 */}
        <div className="space-y-2 border-b border-black/[0.06] px-3.5 pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="w-36">
              <SelectDropdown
                options={STATUS_FILTER_OPTIONS}
                value={statusFilter}
                onChange={(val) => {
                  setStatusFilter(val);
                  setPage(1);
                }}
                size="sm"
                fullWidth
              />
            </div>

            <ToggleSwitch
              checked={upcomingOnly}
              onChange={(val) => {
                setUpcomingOnly(val);
                setPage(1);
              }}
              label={<span className="text-[11px] font-medium text-[#424245]">다가오는 예약</span>}
              showStatusText={false}
              size="sm"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex-1 min-w-0">
              <DatePicker
                value={startFrom}
                onChange={(v) => {
                  setStartFrom(v);
                  setPage(1);
                }}
                placeholder="시작일"
                size="sm"
                allowClear
              />
            </div>
            <span className="text-xs text-[#86868b]">~</span>
            <div className="flex-1 min-w-0">
              <DatePicker
                value={endTo}
                onChange={(v) => {
                  setEndTo(v);
                  setPage(1);
                }}
                minDate={startFrom || undefined}
                placeholder="종료일"
                size="sm"
                allowClear
              />
            </div>
          </div>
        </div>

        {/* 스크롤 목록 */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#86868b]">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
              <span>불러오는 중...</span>
            </div>
          ) : error ? (
            <div className="m-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>목록 조회 실패</span>
              </div>
              <p className="mt-1">{error}</p>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              <Calendar className="mx-auto mb-2 h-7 w-7 text-[#86868b]/50" />
              <p className="font-semibold text-[#1d1d1f]">조건에 맞는 예약이 없습니다</p>
              <p className="mt-1 text-[11px] text-[#6e6e73]">
                필터를 변경하거나{' '}
                <Link href="/booking" className="font-semibold text-[#0071e3] hover:underline">
                  시설현황
                </Link>
                에서 새 예약을 등록해 보세요.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.05]">
              {items.map((booking) => {
                const badge = STATUS_BADGE_MAP[booking.status];
                const isSelected = selectedBookingId === booking.id;
                return (
                  <button
                    key={booking.id}
                    type="button"
                    onClick={() => handleSelectBooking(booking)}
                    className={`flex w-full flex-col gap-1.5 px-4 py-2.5 text-left transition ${
                      isSelected ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 truncate text-[11px] font-semibold text-[#0071e3]">
                        <Building2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">{booking.facilityName}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {(booking.recurrenceGroupId || booking.recurrenceRule) && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]">
                            <Repeat className="h-2.5 w-2.5" />
                            반복
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                    </div>

                    <div className="truncate text-xs font-semibold text-[#1d1d1f]">
                      {booking.title}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#86868b]">
                      <span className="inline-flex items-center gap-1 truncate">
                        <Clock className="h-3 w-3 shrink-0" />
                        {formatCompactRange(booking.startAt, booking.endAt)}
                      </span>
                      {booking.facilityLocation && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 truncate max-w-[100px]">
                          <MapPin className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate">{booking.facilityLocation}</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 하단 건수 & 페이지네이션 바 */}
        <div className="flex h-9 shrink-0 items-center justify-between border-t border-black/[0.08] px-3.5 text-[11px] text-[#86868b]">
          <span>
            {total > 0 ? `총 ${total}건 · ${page}/${totalPages}p` : '0건'}
          </span>
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-black/[0.1] bg-white text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-40"
                title="이전 페이지"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-black/[0.1] bg-white text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-40"
                title="다음 페이지"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 우측 인라인 상세 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <MyBookingDetailPane
          bookingId={selectedBookingId}
          refreshKey={detailRefreshKey}
          onChanged={handleBookingChanged}
          onToast={setToast}
        />
      </section>

      {/* 모바일 상세 오버레이 */}
      {mobileDetailOpen && selectedBookingId && (
        <div className="fixed inset-0 z-40 bg-white md:hidden">
          <MyBookingDetailPane
            bookingId={selectedBookingId}
            refreshKey={detailRefreshKey}
            onChanged={handleBookingChanged}
            onToast={setToast}
            onCloseMobile={() => setMobileDetailOpen(false)}
          />
        </div>
      )}

      {/* Floating Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[70] flex max-w-sm items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg animate-in fade-in slide-in-from-bottom-2 duration-150 ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-white text-[#1d1d1f]'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span className="leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 rounded p-0.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
