'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  History,
  MapPin,
  RefreshCw,
  Repeat,
  User,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  FacilityBookingAction,
  FacilityBookingActorRole,
  FacilityBookingStatus,
  type FacilityBookingDetailDto,
  type FacilityBookingDto,
  type FacilityBookingHistoryDto,
} from '@lemail/shared-types';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { adminFacilityBookingsApi } from '@/lib/facilityApi';

interface BookingHistoryModalProps {
  open: boolean;
  booking: FacilityBookingDto | null;
  onClose: () => void;
  onAction?: (booking: FacilityBookingDto, mode: 'approve' | 'reject' | 'cancel') => void;
}

const BOOKING_STATUS_META: Record<
  FacilityBookingStatus,
  { label: string; className: string }
> = {
  APPROVED: {
    label: '확정',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  PENDING: {
    label: '승인 대기',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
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

const ACTION_META: Record<
  FacilityBookingAction,
  { label: string; dotClass: string }
> = {
  CREATED: { label: '예약 신청', dotClass: 'bg-sky-500 ring-sky-100' },
  APPROVED: { label: '예약 승인', dotClass: 'bg-emerald-500 ring-emerald-100' },
  REJECTED: { label: '예약 반려', dotClass: 'bg-rose-500 ring-rose-100' },
  CANCELLED: { label: '예약 취소', dotClass: 'bg-slate-500 ring-slate-200' },
  UPDATED: { label: '정보 수정', dotClass: 'bg-indigo-500 ring-indigo-100' },
};

const ACTOR_ROLE_LABEL: Record<FacilityBookingActorRole, { label: string; className: string }> = {
  REQUESTER: {
    label: '신청자',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  FACILITY_MANAGER: {
    label: '시설 담당자',
    className: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  ADMIN: {
    label: '관리자',
    className: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  SYSTEM: {
    label: '시스템',
    className: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function formatDateTimeRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} ~ ${endIso}`;
  }
  const sDate = `${s.getFullYear()}-${pad2(s.getMonth() + 1)}-${pad2(s.getDate())}`;
  const sTime = `${pad2(s.getHours())}:${pad2(s.getMinutes())}`;
  const eDate = `${e.getFullYear()}-${pad2(e.getMonth() + 1)}-${pad2(e.getDate())}`;
  const eTime = `${pad2(e.getHours())}:${pad2(e.getMinutes())}`;
  if (sDate === eDate) {
    return `${sDate} ${sTime} ~ ${eTime}`;
  }
  return `${sDate} ${sTime} ~ ${eDate} ${eTime}`;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export const BookingHistoryModal: React.FC<BookingHistoryModalProps> = ({
  open,
  booking,
  onClose,
  onAction,
}) => {
  const [detail, setDetail] = useState<FacilityBookingDetailDto | null>(null);
  const [histories, setHistories] = useState<FacilityBookingHistoryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDetailAndHistories = useCallback(async (bookingId: string) => {
    setLoading(true);
    setError(null);
    try {
      const [detailRes, historiesRes] = await Promise.all([
        adminFacilityBookingsApi.get(bookingId),
        adminFacilityBookingsApi.histories(bookingId),
      ]);
      setDetail(detailRes);
      setHistories(
        historiesRes.length > 0 ? historiesRes : (detailRes.histories ?? []),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : '예약 상세 및 변경 이력을 불러오지 못했습니다.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !booking?.id) {
      setDetail(null);
      setHistories([]);
      setError(null);
      return;
    }
    void loadDetailAndHistories(booking.id);
  }, [open, booking?.id, booking?.status, booking?.updatedAt, loadDetailAndHistories]);

  const activeBooking = detail ?? booking;
  const statusMeta = activeBooking
    ? BOOKING_STATUS_META[activeBooking.status]
    : null;

  const canApproveOrReject =
    Boolean(onAction) && activeBooking?.status === FacilityBookingStatus.PENDING;
  const canForceCancel =
    Boolean(onAction) &&
    (activeBooking?.status === FacilityBookingStatus.PENDING ||
      activeBooking?.status === FacilityBookingStatus.APPROVED);

  return (
    <ConsoleModal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      icon={<History className="h-4 w-4" />}
      title="예약 상세 및 감사 이력"
      subtitle={
        activeBooking
          ? `${activeBooking.facilityName} · ${activeBooking.title}`
          : undefined
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {canApproveOrReject && activeBooking && onAction && (
              <>
                <button
                  type="button"
                  onClick={() => onAction(activeBooking, 'approve')}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 transition"
                >
                  <Check className="h-3.5 w-3.5" />
                  승인
                </button>
                <button
                  type="button"
                  onClick={() => onAction(activeBooking, 'reject')}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 transition"
                >
                  <X className="h-3.5 w-3.5" />
                  반려
                </button>
              </>
            )}
            {canForceCancel && activeBooking && onAction && (
              <button
                type="button"
                onClick={() => onAction(activeBooking, 'cancel')}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 transition"
              >
                <Ban className="h-3.5 w-3.5" />
                직권 취소
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ed] transition"
          >
            닫기
          </button>
        </div>
      }
    >
      <div className="p-6 space-y-5">
        {loading && !detail ? (
          <div className="py-12 text-center text-xs text-[#86868b]">
            예약 상세 정보와 변경 이력을 불러오는 중...
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            {booking?.id && (
              <button
                type="button"
                onClick={() => void loadDetailAndHistories(booking.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100/60 transition shrink-0"
              >
                <RefreshCw className="h-3 w-3" />
                다시 시도
              </button>
            )}
          </div>
        ) : null}

        {activeBooking && (
          <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-[#1d1d1f]">
                    {activeBooking.title}
                  </h4>
                  {(activeBooking.recurrenceGroupId || activeBooking.recurrenceRule) && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                      <Repeat className="h-3 w-3" />
                      반복 예약
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6e6e73]">
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5 text-[#86868b]" />
                    {activeBooking.facilityName}
                    {activeBooking.groupName ? ` (${activeBooking.groupName})` : ''}
                  </span>
                  {activeBooking.facilityLocation && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[#86868b]" />
                      {activeBooking.facilityLocation}
                    </span>
                  )}
                </div>
              </div>
              {statusMeta && (
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.className}`}
                >
                  {statusMeta.label}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-black/[0.06] text-xs text-[#424245]">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
                <span>{formatDateTimeRange(activeBooking.startAt, activeBooking.endAt)}</span>
              </div>
              <div className="flex items-center gap-2">
                <User className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
                <span>
                  {activeBooking.requesterName}
                  {activeBooking.requesterDepartment
                    ? ` (${activeBooking.requesterDepartment})`
                    : ''}
                </span>
              </div>
              {activeBooking.attendeeCount !== null &&
                activeBooking.attendeeCount !== undefined && (
                  <div className="flex items-center gap-2">
                    <Users className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
                    <span>참석 인원 {activeBooking.attendeeCount}명</span>
                  </div>
                )}
              {activeBooking.approvedByName && activeBooking.approvedAt && (
                <div className="flex items-center gap-2 text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    승인: {activeBooking.approvedByName} ({formatTimestamp(activeBooking.approvedAt)})
                  </span>
                </div>
              )}
            </div>

            {activeBooking.purpose && (
              <div className="flex items-start gap-2 pt-2 border-t border-black/[0.06] text-xs text-[#424245]">
                <FileText className="h-3.5 w-3.5 text-[#86868b] shrink-0 mt-0.5" />
                <p className="whitespace-pre-wrap leading-relaxed">{activeBooking.purpose}</p>
              </div>
            )}

            {activeBooking.rejectReason && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <span className="font-semibold">반려 사유: </span>
                <span>{activeBooking.rejectReason}</span>
              </div>
            )}

            {activeBooking.cancelReason && (
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#424245]">
                <span className="font-semibold text-[#1d1d1f]">취소 사유: </span>
                <span>{activeBooking.cancelReason}</span>
              </div>
            )}
          </div>
        )}

        {/* 상태 변경 감사 이력 타임라인 */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-semibold text-[#1d1d1f] flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#0071e3]" />
              상태 변경 감사 이력
              <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]">
                {histories.length}건
              </span>
            </h5>
          </div>

          {loading ? (
            <div className="py-6 text-center text-xs text-[#86868b]">
              이력을 불러오는 중...
            </div>
          ) : histories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-black/[0.1] py-8 text-center text-xs text-[#86868b]">
              기록된 상태 변경 이력이 없습니다.
            </div>
          ) : (
            <div className="relative pl-5 space-y-4">
              <div className="absolute left-[7px] top-2 bottom-2 w-px bg-black/[0.08]" />
              {histories.map((h) => {
                const actionMeta = ACTION_META[h.action] ?? {
                  label: h.action,
                  dotClass: 'bg-slate-400 ring-slate-100',
                };
                const roleMeta = ACTOR_ROLE_LABEL[h.actorRole] ?? {
                  label: h.actorRole,
                  className: 'border-slate-200 bg-slate-100 text-slate-600',
                };
                const fromLabel = h.fromStatus
                  ? BOOKING_STATUS_META[h.fromStatus]?.label ?? h.fromStatus
                  : null;
                const toLabel = BOOKING_STATUS_META[h.toStatus]?.label ?? h.toStatus;

                return (
                  <div key={h.id} className="relative">
                    <span
                      className={`absolute -left-5 top-1.5 h-3.5 w-3.5 rounded-full ring-4 ${actionMeta.dotClass}`}
                    />
                    <div className="rounded-xl border border-black/[0.08] bg-white p-3.5 shadow-2xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#1d1d1f]">
                            {actionMeta.label}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded bg-[#f5f5f7] px-2 py-0.5 text-[10px] font-medium text-[#424245]">
                            {fromLabel ? `${fromLabel} → ${toLabel}` : toLabel}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#86868b] font-mono">
                          {formatTimestamp(h.createdAt)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#424245]">
                        <span className="font-medium text-[#1d1d1f]">
                          {h.actorName || '시스템'}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${roleMeta.className}`}
                        >
                          {roleMeta.label}
                        </span>
                      </div>

                      {h.reason && (
                        <div className="mt-1.5 rounded-lg bg-[#f5f5f7] px-3 py-2 text-xs text-[#424245] whitespace-pre-wrap">
                          {h.reason}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </ConsoleModal>
  );
};

export { BOOKING_STATUS_META, formatDateTimeRange };
export type { BookingHistoryModalProps };
void XCircle;
