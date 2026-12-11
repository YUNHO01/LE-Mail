'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Loader2,
  MapPin,
  RefreshCw,
  Repeat,
  Users,
  X,
} from 'lucide-react';
import type {
  FacilityBookingDto,
  FacilityBookingStatus,
} from '@lemail/shared-types';
import { facilityApi } from '../../lib/facilityApi';
import { DatePicker } from '../common/DatePicker';
import { SelectDropdown, type SelectDropdownOption } from '../common/SelectDropdown';
import { ToggleSwitch } from '../common/ToggleSwitch';

export interface MyBookingsTabProps {
  refreshTrigger?: number;
  onOpenDetail: (bookingId: string) => void;
  onChanged?: () => void;
  onToast?: (toast: { type: 'success' | 'error'; message: string }) => void;
}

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
const PAGE_SIZE = 15;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatBookingRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} ~ ${endIso}`;
  }
  const datePart = `${s.getFullYear()}-${pad2(s.getMonth() + 1)}-${pad2(s.getDate())} (${WEEKDAY_KO[s.getDay()]})`;
  const startTime = `${pad2(s.getHours())}:${pad2(s.getMinutes())}`;
  const endTime = `${pad2(e.getHours())}:${pad2(e.getMinutes())}`;
  return `${datePart} ${startTime} ~ ${endTime}`;
}

function toStartOfDayIso(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).toISOString();
}

function toEndOfDayIso(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).toISOString();
}

export const MyBookingsTab: React.FC<MyBookingsTabProps> = ({
  refreshTrigger = 0,
  onOpenDetail,
  onChanged,
  onToast,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('');
  const [upcomingOnly, setUpcomingOnly] = useState<boolean>(true);
  const [startFrom, setStartFrom] = useState<string>('');
  const [endTo, setEndTo] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const [items, setItems] = useState<FacilityBookingDto[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState<FacilityBookingDto | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<boolean>(false);

  const loadBookings = useCallback(async () => {
    setLoading(true);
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
    }
  }, [statusFilter, upcomingOnly, startFrom, endTo, page]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings, refreshTrigger]);

  // Esc key to close cancel modal
  useEffect(() => {
    if (!cancelTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cancelling) {
        setCancelTarget(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [cancelTarget, cancelling]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(total / PAGE_SIZE)),
    [total],
  );

  const openCancelModal = (booking: FacilityBookingDto) => {
    setCancelTarget(booking);
    setCancelReason('');
    setCancelError(null);
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    const trimmed = cancelReason.trim();
    if (!trimmed || trimmed.length > 500) {
      setCancelError('취소 사유를 1자 이상 500자 이내로 입력해 주세요.');
      return;
    }

    setCancelError(null);
    setCancelling(true);
    try {
      await facilityApi.cancelBooking(cancelTarget.id, { cancelReason: trimmed });
      setCancelTarget(null);
      setCancelReason('');
      onToast?.({ type: 'success', message: '예약이 취소되었습니다.' });
      await loadBookings();
      onChanged?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : '예약 취소에 실패했습니다.';
      setCancelError(msg);
      onToast?.({ type: 'error', message: msg });
    } finally {
      setCancelling(false);
    }
  };

  const trimmedReasonLen = cancelReason.trim().length;

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden bg-white">
      {/* Filter Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] bg-[#f5f5f7]/50 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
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

          <div className="flex items-center gap-1.5">
            <div className="w-32">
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
            <div className="w-32">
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

          <div className="pl-1">
            <ToggleSwitch
              checked={upcomingOnly}
              onChange={(val) => {
                setUpcomingOnly(val);
                setPage(1);
              }}
              label={<span className="text-xs font-medium text-[#424245]">다가오는 예약만</span>}
              showStatusText={false}
              size="sm"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={loadBookings}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#424245] shadow-xs transition hover:bg-black/[0.03] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>새로고침</span>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-xs text-[#86868b]">
            <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
            <span>내 예약 목록을 불러오는 중...</span>
          </div>
        ) : error ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-5 text-xs text-rose-800">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>목록 조회 실패</span>
            </div>
            <p className="mt-1">{error}</p>
          </div>
        ) : items.length === 0 ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 p-8 text-center">
            <Calendar className="mx-auto mb-2.5 h-8 w-8 text-[#86868b]" />
            <h3 className="text-sm font-bold text-[#1d1d1f]">
              조건에 맞는 예약이 없습니다
            </h3>
            <p className="mt-1 text-xs text-[#6e6e73]">
              필터를 변경하거나 &apos;예약 현황 &amp; 신청&apos; 탭에서 새 예약을 등록해 보세요.
            </p>
          </div>
        ) : (
          <div className="mx-auto max-w-5xl space-y-2.5">
            {items.map((booking) => {
              const badge = STATUS_BADGE_MAP[booking.status];
              const isCancellableStatus =
                booking.status === 'PENDING' || booking.status === 'APPROVED';
              const isStartedApproved =
                booking.status === 'APPROVED' &&
                new Date(booking.startAt).getTime() <= Date.now();

              return (
                <div
                  key={booking.id}
                  className="flex flex-col gap-3 rounded-xl border border-black/[0.08] bg-white p-4 shadow-2xs transition hover:border-black/[0.14] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {(booking.recurrenceGroupId || booking.recurrenceRule) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#424245]">
                          <Repeat className="h-2.5 w-2.5" />
                          반복
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1d1d1f]">
                        <Clock className="h-3.5 w-3.5 text-[#0071e3]" />
                        {formatBookingRange(booking.startAt, booking.endAt)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(booking.id)}
                        className="truncate text-left text-sm font-bold text-[#1d1d1f] hover:text-[#0071e3] transition"
                      >
                        {booking.title}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6e6e73]">
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="h-3 w-3" />
                        {booking.facilityName}
                      </span>
                      {booking.facilityLocation && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {booking.facilityLocation}
                        </span>
                      )}
                      {booking.attendeeCount !== null &&
                        booking.attendeeCount !== undefined && (
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3 w-3" />
                            {booking.attendeeCount}명
                          </span>
                        )}
                    </div>

                    {booking.status === 'REJECTED' && booking.rejectReason && (
                      <div className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
                        <strong className="font-semibold">반려 사유:</strong>{' '}
                        {booking.rejectReason}
                      </div>
                    )}
                    {booking.status === 'CANCELLED' && booking.cancelReason && (
                      <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] text-slate-700">
                        <strong className="font-semibold">취소 사유:</strong>{' '}
                        {booking.cancelReason}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(booking.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-3 text-xs font-medium text-[#424245] transition hover:bg-black/[0.03]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>상세/이력</span>
                    </button>

                    {isCancellableStatus && (
                      <button
                        type="button"
                        disabled={isStartedApproved}
                        title={
                          isStartedApproved
                            ? '이미 시작된 확정 예약은 시설 담당자 또는 관리자만 취소할 수 있습니다.'
                            : '예약 취소'
                        }
                        onClick={() => openCancelModal(booking)}
                        className="h-8 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        예약 취소
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pagination Footer */}
      {total > 0 && (
        <div className="flex shrink-0 items-center justify-between border-t border-black/[0.08] bg-[#f5f5f7]/60 px-4 py-2 text-xs text-[#6e6e73]">
          <span>
            총 <strong className="text-[#1d1d1f]">{total}</strong>건 · {page} /{' '}
            {totalPages} 페이지
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/[0.1] bg-white text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-40"
              title="이전 페이지"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/[0.1] bg-white text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-40"
              title="다음 페이지"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Self-Cancel Reason Modal */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
          onClick={() => {
            if (!cancelling) setCancelTarget(null);
          }}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#1d1d1f]">
                    예약 취소
                  </h3>
                  <p className="text-[11px] text-[#6e6e73]">
                    취소 사유를 입력하면 예약이 즉시 취소됩니다.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelTarget(null)}
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancel}>
              <div className="space-y-3 p-5">
                <div className="rounded-xl border border-black/[0.06] bg-[#f5f5f7]/60 p-3 text-xs space-y-1">
                  <div className="font-semibold text-[#1d1d1f]">
                    {cancelTarget.title}
                  </div>
                  <div className="text-[11px] text-[#6e6e73]">
                    {cancelTarget.facilityName} ·{' '}
                    {formatBookingRange(cancelTarget.startAt, cancelTarget.endAt)}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#1d1d1f]">
                      취소 사유 <span className="text-rose-500">*</span>
                    </label>
                    <span className="text-[10px] font-medium text-[#6e6e73]">
                      {trimmedReasonLen} / 500
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={cancelReason}
                    onChange={(e) => {
                      setCancelReason(e.target.value);
                      if (cancelError) setCancelError(null);
                    }}
                    placeholder="취소 사유를 1자 이상 500자 이내로 입력해 주세요."
                    className="w-full rounded-lg border border-black/[0.1] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-200 resize-none"
                  />
                  {cancelError && (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      {cancelError}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => setCancelTarget(null)}
                  className="h-8 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#424245] hover:bg-black/[0.03] disabled:opacity-50"
                >
                  닫기
                </button>
                <button
                  type="submit"
                  disabled={cancelling || trimmedReasonLen === 0 || trimmedReasonLen > 500}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                >
                  {cancelling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>예약 취소 확정</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
