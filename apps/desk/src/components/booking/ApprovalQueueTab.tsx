'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Loader2,
  MapPin,
  RefreshCw,
  Repeat,
  User,
  Users,
  X,
} from 'lucide-react';
import type { FacilityBookingDto, FacilityDto } from '@lemail/shared-types';
import { FacilityApiError, facilityApi } from '../../lib/facilityApi';
import { SelectDropdown, type SelectDropdownOption } from '../common/SelectDropdown';
import { CancelReasonModal } from './CancelReasonModal';

export interface ApprovalQueueTabProps {
  manageableFacilities: FacilityDto[];
  refreshTrigger?: number;
  onOpenDetail: (bookingId: string) => void;
  onChanged?: () => void;
  onToast?: (toast: { type: 'success' | 'error'; message: string }) => void;
}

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

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export const ApprovalQueueTab: React.FC<ApprovalQueueTabProps> = ({
  manageableFacilities,
  refreshTrigger = 0,
  onOpenDetail,
  onChanged,
  onToast,
}) => {
  const [facilityFilter, setFacilityFilter] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const [items, setItems] = useState<FacilityBookingDto[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Approve confirm modal state
  const [approveTarget, setApproveTarget] = useState<FacilityBookingDto | null>(null);
  const [approveNote, setApproveNote] = useState<string>('');
  const [approveError, setApproveError] = useState<string | null>(null);
  const [approveConflict, setApproveConflict] = useState<boolean>(false);
  const [approving, setApproving] = useState<boolean>(false);

  // Reject modal state (via CancelReasonModal)
  const [rejectTarget, setRejectTarget] = useState<FacilityBookingDto | null>(null);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<boolean>(false);

  const facilityOptions = useMemo<SelectDropdownOption<string>[]>(() => {
    const base: SelectDropdownOption<string>[] = [
      { value: '', label: '전체 담당 시설' },
    ];
    for (const f of manageableFacilities) {
      base.push({
        value: f.id,
        label: f.name,
      });
    }
    return base;
  }, [manageableFacilities]);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await facilityApi.listPendingApprovals({
        facilityId: facilityFilter || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '승인 대기 목록을 불러오지 못했습니다.',
      );
    } finally {
      setLoading(false);
    }
  }, [facilityFilter, page]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals, refreshTrigger]);

  // Esc key to close approve modal
  useEffect(() => {
    if (!approveTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !approving) {
        setApproveTarget(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [approveTarget, approving]);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(total / PAGE_SIZE)),
    [total],
  );

  const openApproveModal = (booking: FacilityBookingDto) => {
    setApproveTarget(booking);
    setApproveNote('');
    setApproveError(null);
    setApproveConflict(false);
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget || approving) return;

    setApproveError(null);
    setApproveConflict(false);
    setApproving(true);
    try {
      const trimmedNote = approveNote.trim();
      await facilityApi.approveBooking(
        approveTarget.id,
        trimmedNote ? { note: trimmedNote } : undefined,
      );
      setApproveTarget(null);
      setApproveNote('');
      onToast?.({ type: 'success', message: '예약이 승인되었습니다.' });
      await loadApprovals();
      onChanged?.();
    } catch (err) {
      if (err instanceof FacilityApiError && err.status === 409) {
        const conflictMsg =
          err.message ||
          '해당 시간대에 이미 확정된 다른 예약과 시간이 겹쳐 승인할 수 없습니다.';
        setApproveConflict(true);
        setApproveError(conflictMsg);
        onToast?.({ type: 'error', message: conflictMsg });
        await loadApprovals();
        onChanged?.();
      } else {
        const msg =
          err instanceof Error ? err.message : '예약 승인에 실패했습니다.';
        setApproveError(msg);
        onToast?.({ type: 'error', message: msg });
      }
    } finally {
      setApproving(false);
    }
  };

  const openRejectModal = (booking: FacilityBookingDto) => {
    setRejectTarget(booking);
    setRejectError(null);
  };

  const handleConfirmReject = async (reason: string) => {
    if (!rejectTarget) return;
    setRejectError(null);
    setRejecting(true);
    try {
      await facilityApi.rejectBooking(rejectTarget.id, { rejectReason: reason });
      setRejectTarget(null);
      onToast?.({ type: 'success', message: '예약이 반려되었습니다.' });
      await loadApprovals();
      onChanged?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : '예약 반려에 실패했습니다.';
      setRejectError(msg);
      onToast?.({ type: 'error', message: msg });
    } finally {
      setRejecting(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden bg-white">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-black/[0.08] bg-[#f5f5f7]/60 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <SelectDropdown
              options={facilityOptions}
              value={facilityFilter}
              onChange={(val) => {
                setFacilityFilter(val);
                setPage(1);
              }}
              headerLabel="담당 시설 필터"
              triggerIcon={<Building2 className="h-3.5 w-3.5 text-[#6e6e73]" />}
              fullWidth
            />
          </div>

          <span className="text-xs text-[#6e6e73]">
            승인 대기 <strong className="text-[#1d1d1f]">{total}</strong>건
          </span>
        </div>

        <button
          type="button"
          onClick={loadApprovals}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#424245] shadow-xs transition hover:bg-black/[0.03] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>새로고침</span>
        </button>
      </div>

      {/* List Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-xs text-[#86868b]">
            <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
            <span>승인 대기 목록을 불러오는 중...</span>
          </div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>목록 조회 실패</span>
            </div>
            <p className="mt-1">{error}</p>
          </div>
        ) : items.length === 0 ? (
          <div className="mx-auto max-w-md rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/50 p-8 text-center">
            <CheckSquare className="mx-auto mb-2.5 h-8 w-8 text-[#86868b]" />
            <h3 className="text-sm font-semibold text-[#1d1d1f]">
              승인 대기 중인 예약이 없습니다
            </h3>
            <p className="mt-1 text-xs text-[#6e6e73]">
              {facilityFilter
                ? '선택한 시설에 대기 중인 예약 요청이 없습니다.'
                : '담당 시설에 새로운 승인 요청이 접수되면 이곳에 표시됩니다.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((booking) => (
              <div
                key={booking.id}
                onClick={() => onOpenDetail(booking.id)}
                className="flex cursor-pointer flex-col gap-3 rounded-xl border border-black/[0.08] bg-white p-4 transition hover:border-black/[0.15] hover:shadow-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      승인 대기
                    </span>
                    {(booking.recurrenceGroupId || booking.recurrenceRule) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#424245]">
                        <Repeat className="h-2.5 w-2.5" />
                        반복
                      </span>
                    )}
                    <h4 className="truncate text-sm font-semibold text-[#1d1d1f]">
                      {booking.title}
                    </h4>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6e6e73]">
                    <span className="inline-flex items-center gap-1 font-medium text-[#424245]">
                      <Building2 className="h-3.5 w-3.5 text-[#86868b]" />
                      {booking.facilityName}
                      {booking.facilityLocation && (
                        <span className="inline-flex items-center gap-0.5 font-normal text-[#86868b]">
                          (<MapPin className="h-3 w-3" />
                          {booking.facilityLocation})
                        </span>
                      )}
                    </span>

                    <span className="inline-flex items-center gap-1 font-medium text-[#1d1d1f]">
                      <Calendar className="h-3.5 w-3.5 text-[#0071e3]" />
                      {formatBookingRange(booking.startAt, booking.endAt)}
                    </span>

                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-[#86868b]" />
                      <strong className="font-medium text-[#1d1d1f]">
                        {booking.requesterName}
                      </strong>
                      {booking.requesterDepartment && (
                        <span className="text-[#86868b]">
                          ({booking.requesterDepartment})
                        </span>
                      )}
                    </span>

                    {booking.attendeeCount !== null &&
                      booking.attendeeCount !== undefined && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5 text-[#86868b]" />
                          {booking.attendeeCount}명
                        </span>
                      )}

                    <span className="inline-flex items-center gap-1 text-[11px] text-[#86868b]">
                      <Clock className="h-3 w-3" />
                      신청 {formatTimestamp(booking.createdAt)}
                    </span>
                  </div>

                  {booking.purpose && (
                    <div className="flex items-start gap-1.5 rounded-lg bg-[#f5f5f7]/70 px-2.5 py-1.5 text-[11px] text-[#424245]">
                      <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#86868b]" />
                      <span className="line-clamp-2 whitespace-pre-wrap">
                        {booking.purpose}
                      </span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div
                  className="flex shrink-0 items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onOpenDetail(booking.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#424245] transition hover:bg-black/[0.03]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>상세</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openRejectModal(booking)}
                    className="h-8 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                  >
                    반려
                  </button>

                  <button
                    type="button"
                    onClick={() => openApproveModal(booking)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0071e3] px-3 text-xs font-semibold text-white transition hover:bg-[#0077ed]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>승인</span>
                  </button>
                </div>
              </div>
            ))}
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

      {/* Approve Confirm Modal */}
      {approveTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
          onClick={() => {
            if (!approving) setApproveTarget(null);
          }}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#1d1d1f]">
                    예약 승인 확인
                  </h3>
                  <p className="text-[11px] text-[#6e6e73]">
                    승인 시 해당 시간대의 예약이 즉시 확정됩니다.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={approving}
                onClick={() => setApproveTarget(null)}
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmApprove}>
              <div className="space-y-3 p-5">
                {approveError && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                      approveConflict
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <div className="font-semibold">
                        {approveConflict ? '예약 시간 충돌 (409)' : '승인 실패'}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed">
                        {approveError}
                      </p>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-black/[0.06] bg-[#f5f5f7]/60 p-3 text-xs space-y-1">
                  <div className="font-semibold text-[#1d1d1f]">
                    {approveTarget.title}
                  </div>
                  <div className="text-[11px] text-[#6e6e73]">
                    {approveTarget.facilityName} ·{' '}
                    {formatBookingRange(approveTarget.startAt, approveTarget.endAt)}
                  </div>
                  <div className="text-[11px] text-[#6e6e73]">
                    신청자:{' '}
                    <span className="font-medium text-[#424245]">
                      {approveTarget.requesterName}
                    </span>
                    {approveTarget.requesterDepartment && (
                      <span> ({approveTarget.requesterDepartment})</span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                    승인 메모 <span className="font-normal text-[#86868b]">(선택)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={approveNote}
                    onChange={(e) => setApproveNote(e.target.value)}
                    placeholder="신청자 또는 이력에 남길 승인 메모가 있으면 입력해 주세요."
                    className="w-full rounded-lg border border-black/[0.1] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 resize-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3">
                <button
                  type="button"
                  disabled={approving}
                  onClick={() => setApproveTarget(null)}
                  className="h-8 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#424245] hover:bg-black/[0.03] disabled:opacity-50"
                >
                  닫기
                </button>
                <button
                  type="submit"
                  disabled={approving}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0071e3] px-3.5 text-xs font-semibold text-white transition hover:bg-[#0077ed] disabled:opacity-50"
                >
                  {approving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>승인 확정</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      <CancelReasonModal
        open={Boolean(rejectTarget)}
        mode="reject"
        booking={rejectTarget}
        submitting={rejecting}
        error={rejectError}
        onClose={() => {
          if (!rejecting) setRejectTarget(null);
        }}
        onConfirm={handleConfirmReject}
      />
    </div>
  );
};
