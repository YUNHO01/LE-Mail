'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Info,
  Loader2,
  MapPin,
  Repeat,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  FacilityBookingAction,
  FacilityBookingActorRole,
  FacilityBookingDetailDto,
  FacilityBookingHistoryDto,
  FacilityBookingStatus,
} from '@lemail/shared-types';
import { facilityApi } from '../../lib/facilityApi';

export interface BookingDetailDrawerProps {
  bookingId: string | null;
  onClose: () => void;
  onChanged?: () => void;
  onToast?: (toast: { type: 'success' | 'error'; message: string }) => void;
  /** Extensibility slot for FAC-13 manager approve/reject/cancel actions */
  renderManagerActions?: (
    booking: FacilityBookingDetailDto,
    helpers: { close: () => void; refresh: () => Promise<void> },
  ) => React.ReactNode;
}

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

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

const ACTION_LABEL_MAP: Record<FacilityBookingAction, string> = {
  CREATED: '예약 신청',
  APPROVED: '예약 승인',
  REJECTED: '예약 반려',
  CANCELLED: '예약 취소',
  UPDATED: '예약 수정',
};

const ROLE_LABEL_MAP: Record<FacilityBookingActorRole, string> = {
  REQUESTER: '신청자',
  FACILITY_MANAGER: '시설 담당자',
  ADMIN: '관리자',
  SYSTEM: '시스템',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTimeRange(startIso: string, endIso: string): string {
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

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export const BookingDetailDrawer: React.FC<BookingDetailDrawerProps> = ({
  bookingId,
  onClose,
  onChanged,
  onToast,
  renderManagerActions,
}) => {
  const [detail, setDetail] = useState<FacilityBookingDetailDto | null>(null);
  const [histories, setHistories] = useState<FacilityBookingHistoryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Self-cancel form state
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!bookingId) return;
    setLoading(true);
    setError(null);
    try {
      const [bookingRes, historyRes] = await Promise.all([
        facilityApi.getBooking(bookingId),
        facilityApi.listBookingHistories(bookingId),
      ]);
      setDetail(bookingRes);
      setHistories(
        historyRes.length > 0 ? historyRes : bookingRes.histories ?? [],
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : '예약 상세 정보를 불러오지 못했습니다.',
      );
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    if (!bookingId) {
      setDetail(null);
      setHistories([]);
      setCancelOpen(false);
      setCancelReason('');
      setCancelError(null);
      return;
    }
    setCancelOpen(false);
    setCancelReason('');
    setCancelError(null);
    loadDetail();
  }, [bookingId, loadDetail]);

  useEffect(() => {
    if (!bookingId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cancelling) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [bookingId, cancelling, onClose]);

  const isStartedApproved = useMemo(() => {
    if (!detail) return false;
    return (
      detail.status === 'APPROVED' &&
      new Date(detail.startAt).getTime() <= Date.now()
    );
  }, [detail]);

  const canSelfCancel = useMemo(() => {
    if (!detail) return false;
    if (detail.isMine !== true) return false;
    return detail.status === 'PENDING' || detail.status === 'APPROVED';
  }, [detail]);

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const trimmed = cancelReason.trim();
    if (!trimmed || trimmed.length > 500) {
      setCancelError('취소 사유를 1자 이상 500자 이내로 입력해 주세요.');
      return;
    }

    setCancelError(null);
    setCancelling(true);
    try {
      await facilityApi.cancelBooking(detail.id, { cancelReason: trimmed });
      setCancelOpen(false);
      setCancelReason('');
      onToast?.({ type: 'success', message: '예약이 취소되었습니다.' });
      await loadDetail();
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

  if (!bookingId) return null;

  const statusMeta = detail ? STATUS_BADGE_MAP[detail.status] : null;
  const trimmedReasonLen = cancelReason.trim().length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[2px]"
      onClick={() => {
        if (!cancelling) onClose();
      }}
    >
      <aside
        className="flex h-full w-full max-w-lg flex-col border-l border-black/[0.08] bg-white shadow-2xl animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
          <div className="min-w-0 flex-1 pr-3">
            <div className="flex items-center gap-2">
              {statusMeta && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusMeta.className}`}
                >
                  {statusMeta.label}
                </span>
              )}
              {detail?.isMine && (
                <span className="rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0071e3]">
                  내 예약
                </span>
              )}
              {(detail?.recurrenceGroupId || detail?.recurrenceRule) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#424245]">
                  <Repeat className="h-2.5 w-2.5" />
                  반복
                </span>
              )}
            </div>
            <h2 className="mt-1 truncate text-sm font-bold text-[#1d1d1f]">
              {detail?.title ?? '예약 상세'}
            </h2>
          </div>
          <button
            type="button"
            disabled={cancelling}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-xs text-[#86868b]">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
              <span>예약 상세 정보를 불러오는 중...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>조회 실패</span>
              </div>
              <p className="mt-1">{error}</p>
            </div>
          ) : detail ? (
            <>
              {/* Grouped Info Cards */}
              <div className="space-y-3 text-xs">
                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-4 py-2 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    일정 · 시설 정보
                  </div>
                  <div className="divide-y divide-black/[0.06]">
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">일정</span>
                      <span className="text-[#1d1d1f] font-medium text-right">
                        {formatDateTimeRange(detail.startAt, detail.endAt)}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">시설</span>
                      <span className="text-[#1d1d1f] font-medium text-right">
                        {detail.groupName ? `${detail.groupName} · ` : ''}
                        {detail.facilityName}
                        {detail.facilityLocation ? ` (${detail.facilityLocation})` : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-4 py-2 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    참석자 정보
                  </div>
                  <div className="divide-y divide-black/[0.06]">
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">신청자</span>
                      <span className="text-[#1d1d1f] text-right">
                        {detail.requesterName}
                        {detail.requesterDepartment ? ` (${detail.requesterDepartment})` : ''}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">참석 인원</span>
                      <span className="text-[#1d1d1f] tabular-nums text-right">
                        {detail.attendeeCount !== null && detail.attendeeCount !== undefined
                          ? `${detail.attendeeCount}명`
                          : '-'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-4 py-2 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    메모 · 기타
                  </div>
                  <div className="px-4 py-2.5 flex items-start justify-between gap-3">
                    <span className="text-[#86868b] w-16 shrink-0">메모</span>
                    <span className="text-[#1d1d1f] whitespace-pre-wrap text-right leading-relaxed">
                      {detail.purpose || '작성된 메모가 없습니다.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Status Reason Banner (Approved / Rejected / Cancelled) */}
              {detail.status === 'APPROVED' && detail.approvedAt && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div>
                    <span className="font-semibold">예약 확정됨</span>
                    <p className="mt-0.5 text-[11px] opacity-90">
                      {detail.approvedByName
                        ? `${detail.approvedByName} · `
                        : ''}
                      {formatTimestamp(detail.approvedAt)}
                    </p>
                  </div>
                </div>
              )}

              {detail.status === 'REJECTED' && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                  <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <span className="font-semibold">
                      반려 사유
                      {detail.rejectedByName ? ` (${detail.rejectedByName})` : ''}
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap text-[11px]">
                      {detail.rejectReason || '사유가 기록되지 않았습니다.'}
                    </p>
                  </div>
                </div>
              )}

              {detail.status === 'CANCELLED' && (
                <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs text-slate-800">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
                  <div>
                    <span className="font-semibold">
                      취소 사유
                      {detail.cancelledByName ? ` (${detail.cancelledByName})` : ''}
                    </span>
                    <p className="mt-0.5 whitespace-pre-wrap text-[11px]">
                      {detail.cancelReason || '사유가 기록되지 않았습니다.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Started Approved Booking Warning for Requester */}
              {canSelfCancel && isStartedApproved && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <p className="leading-relaxed">
                    이미 시작된 확정 예약은 신청자 본인이 취소할 수 없습니다.
                    시설 담당자 또는 관리자만 취소할 수 있습니다.
                  </p>
                </div>
              )}

              {/* Inline Self-Cancel Form */}
              {canSelfCancel && !isStartedApproved && cancelOpen && (
                <form
                  onSubmit={handleConfirmCancel}
                  className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-rose-900">
                      예약 취소 사유 <span className="text-rose-600">*</span>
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
                    className="w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-200 resize-none"
                  />
                  {cancelError && (
                    <p className="text-[11px] font-medium text-rose-600">
                      {cancelError}
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={() => {
                        setCancelOpen(false);
                        setCancelError(null);
                      }}
                      className="h-7 rounded-lg border border-black/[0.1] bg-white px-3 text-xs font-medium text-[#424245] hover:bg-black/[0.03] disabled:opacity-50"
                    >
                      닫기
                    </button>
                    <button
                      type="submit"
                      disabled={cancelling || trimmedReasonLen === 0 || trimmedReasonLen > 500}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                    >
                      {cancelling && <Loader2 className="h-3 w-3 animate-spin" />}
                      <span>예약 취소 확정</span>
                    </button>
                  </div>
                </form>
              )}

              {/* History Timeline */}
              <section className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#1d1d1f]">
                  <History className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>변경 이력</span>
                </div>

                {histories.length === 0 ? (
                  <div className="rounded-xl border border-black/[0.06] bg-[#f5f5f7]/40 px-4 py-5 text-center text-xs text-[#86868b]">
                    기록된 변경 이력이 없습니다.
                  </div>
                ) : (
                  <ol className="relative ml-2 space-y-4 border-l border-black/[0.1] pl-4">
                    {histories.map((h) => (
                      <li key={h.id} className="relative">
                        <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#0071e3] ring-1 ring-[#0071e3]/30" />
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#1d1d1f]">
                              {ACTION_LABEL_MAP[h.action] ?? h.action}
                            </span>
                            <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]">
                              {ROLE_LABEL_MAP[h.actorRole] ?? h.actorRole}
                            </span>
                          </div>
                          <span className="text-[10px] text-[#86868b]">
                            {formatTimestamp(h.createdAt)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#6e6e73]">
                          {h.actorName ? `${h.actorName} · ` : ''}
                          {h.fromStatus
                            ? `${STATUS_BADGE_MAP[h.fromStatus]?.label ?? h.fromStatus} → `
                            : ''}
                          {STATUS_BADGE_MAP[h.toStatus]?.label ?? h.toStatus}
                        </div>
                        {h.reason && (
                          <div className="mt-1.5 rounded-lg border border-black/[0.06] bg-[#f5f5f7]/60 px-2.5 py-1.5 text-[11px] text-[#424245] whitespace-pre-wrap">
                            {h.reason}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3">
          <div className="flex items-center gap-2">
            {detail &&
              renderManagerActions?.(detail, {
                close: onClose,
                refresh: loadDetail,
              })}
          </div>

          <div className="flex items-center gap-2">
            {canSelfCancel && !cancelOpen && (
              <button
                type="button"
                disabled={isStartedApproved}
                title={
                  isStartedApproved
                    ? '이미 시작된 확정 예약은 시설 담당자 또는 관리자만 취소할 수 있습니다.'
                    : '예약 취소'
                }
                onClick={() => setCancelOpen(true)}
                className="h-8 rounded-lg border border-rose-200 bg-white px-3.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                예약 취소
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#424245] transition hover:bg-black/[0.03]"
            >
              닫기
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
