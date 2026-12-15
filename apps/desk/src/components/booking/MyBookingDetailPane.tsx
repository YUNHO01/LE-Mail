'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Info,
  Loader2,
  MapPin,
  Repeat,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  FacilityBookingAction,
  FacilityBookingActorRole,
  FacilityBookingDetailDto,
  FacilityBookingHistoryDto,
  FacilityBookingStatus,
} from '@lemail/shared-types';
import { facilityApi } from '../../lib/facilityApi';

export interface MyBookingDetailPaneProps {
  bookingId: string | null;
  refreshKey?: number;
  onChanged?: () => void;
  onToast?: (toast: { type: 'success' | 'error'; message: string }) => void;
  onCloseMobile?: () => void;
  allowSelfCancel?: boolean;
  renderActions?: (
    detail: FacilityBookingDetailDto,
    helpers: { refresh: () => Promise<void> },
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

export const MyBookingDetailPane: React.FC<MyBookingDetailPaneProps> = ({
  bookingId,
  refreshKey = 0,
  onChanged,
  onToast,
  onCloseMobile,
  allowSelfCancel = true,
  renderActions,
}) => {
  const [detail, setDetail] = useState<FacilityBookingDetailDto | null>(null);
  const [histories, setHistories] = useState<FacilityBookingHistoryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    void loadDetail();
  }, [bookingId, refreshKey, loadDetail]);

  const isStartedApproved = useMemo(() => {
    if (!detail) return false;
    return (
      detail.status === 'APPROVED' &&
      new Date(detail.startAt).getTime() <= Date.now()
    );
  }, [detail]);

  const canSelfCancel = useMemo(() => {
    if (!allowSelfCancel || !detail) return false;
    return detail.status === 'PENDING' || detail.status === 'APPROVED';
  }, [allowSelfCancel, detail]);

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || cancelling) return;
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

  if (!bookingId) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#f5f5f7]/30 px-6 text-center">
        <CalendarCheck2 className="mb-3 h-10 w-10 text-[#86868b]/40" />
        <p className="text-sm font-semibold text-[#1d1d1f]">목록에서 예약을 선택하세요</p>
        <p className="mt-1 text-xs text-[#86868b]">
          예약을 선택하면 상세 내용과 변경 이력을 확인할 수 있습니다.
        </p>
      </div>
    );
  }

  const statusMeta = detail ? STATUS_BADGE_MAP[detail.status] : null;
  const trimmedReasonLen = cancelReason.trim().length;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* 상단 툴바 (BoardPostDetailPane 헤더 규격과 통일) */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] px-5">
        <div className="flex min-w-0 items-center gap-2">
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] md:hidden"
              aria-label="목록으로 돌아가기"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0071e3]" />
          <span className="truncate text-xs font-semibold text-[#1d1d1f]">
            {detail?.facilityName ?? '시설 예약'}
          </span>
          {detail?.groupName && (
            <span className="hidden sm:inline truncate text-[11px] text-[#86868b]">
              · {detail.groupName}
            </span>
          )}
          {statusMeta && (
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold border ${statusMeta.className}`}
            >
              {statusMeta.label}
            </span>
          )}
          {(detail?.recurrenceGroupId || detail?.recurrenceRule) && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]">
              <Repeat className="h-2.5 w-2.5" />
              반복
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {detail && renderActions?.(detail, { refresh: loadDetail })}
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
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <XCircle className="h-3.5 w-3.5 text-rose-500" />
              <span>예약 취소</span>
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] md:hidden"
              aria-label="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* 본문 + 변경 이력 스크롤 영역 (BoardPostDetailPane 규격) */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-xs text-[#86868b]">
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
            {/* 제목 & 메타 헤더 */}
            <div className="border-b border-black/[0.07] pb-4">
              <h2 className="text-lg font-bold text-[#1d1d1f] leading-snug">
                {detail.title}
              </h2>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#86868b]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#1d1d1f]">
                    {detail.requesterName}
                  </span>
                  {detail.requesterDepartment && (
                    <span>· {detail.requesterDepartment}</span>
                  )}
                  <span>· 신청 {formatTimestamp(detail.createdAt)}</span>
                </div>
              </div>
            </div>

            {/* 2-Column Structured Info Cards (주소록 상세보기 그룹핑 규격) */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Card 1: 일정 · 시설 정보 */}
              <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                  일정 · 시설 정보
                </div>
                <div className="divide-y divide-black/[0.06] text-xs">
                  <div className="px-5 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#86868b] w-20 shrink-0">일정</span>
                    <span className="text-[#1d1d1f] font-medium text-right">
                      {formatDateTimeRange(detail.startAt, detail.endAt)}
                    </span>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#86868b] w-20 shrink-0">시설</span>
                    <span className="text-[#1d1d1f] font-medium text-right">
                      {detail.facilityName}
                      {detail.facilityLocation ? ` (${detail.facilityLocation})` : ''}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 2: 참석자 · 승인 정보 */}
              <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                  참석자 · 승인 정보
                </div>
                <div className="divide-y divide-black/[0.06] text-xs">
                  <div className="px-5 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#86868b] w-20 shrink-0">신청자</span>
                    <span className="text-[#1d1d1f] text-right">
                      {detail.requesterName}
                      {detail.requesterDepartment ? ` (${detail.requesterDepartment})` : ''}
                    </span>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#86868b] w-20 shrink-0">참석 인원</span>
                    <span className="text-[#1d1d1f] tabular-nums text-right">
                      {detail.attendeeCount !== null && detail.attendeeCount !== undefined
                        ? `${detail.attendeeCount}명`
                        : '-'}
                    </span>
                  </div>
                  <div className="px-5 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#86868b] w-20 shrink-0">승인 처리</span>
                    <span className="text-[#1d1d1f] text-right">
                      {detail.approvedAt
                        ? `${detail.approvedByName ? `${detail.approvedByName} · ` : ''}${formatTimestamp(detail.approvedAt)}`
                        : detail.status === 'PENDING'
                          ? '승인 대기 중'
                          : '-'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 3: 메모 · 기타 */}
            <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
              <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                메모 · 기타
              </div>
              <div className="divide-y divide-black/[0.06] text-xs">
                <div className="px-5 py-3 flex items-start justify-between gap-4">
                  <span className="text-[#86868b] w-20 shrink-0">메모</span>
                  <span className="text-[#1d1d1f] whitespace-pre-wrap text-right leading-relaxed">
                    {detail.purpose || '작성된 메모가 없습니다.'}
                  </span>
                </div>
              </div>
            </div>

            {/* Status Reason Banners */}
            {detail.status === 'APPROVED' && detail.approvedAt && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <span className="font-semibold">예약 확정됨</span>
                  <p className="mt-0.5 text-[11px] opacity-90">
                    {detail.approvedByName ? `${detail.approvedByName} · ` : ''}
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

            {/* Started Approved Booking Warning */}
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
                className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 space-y-2.5"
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
                  autoFocus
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
                    className="h-8 rounded-lg border border-black/[0.1] bg-white px-3 text-xs font-medium text-[#424245] hover:bg-black/[0.03] disabled:opacity-50"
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
            )}

            {/* History Timeline (게시물 댓글 섹션 구획 스타일) */}
            <section className="border-t border-black/[0.07] pt-4 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#1d1d1f]">
                <History className="h-3.5 w-3.5 text-[#6e6e73]" />
                <span>변경 이력 ({histories.length})</span>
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
    </div>
  );
};
