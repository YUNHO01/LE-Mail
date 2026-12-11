'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { FacilityBookingDto } from '@lemail/shared-types';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { adminFacilityBookingsApi } from '@/lib/facilityApi';
import { formatDateTimeRange } from './BookingHistoryModal';

export type BookingActionModalMode = 'cancel' | 'reject' | 'approve';

interface BookingForceCancelModalProps {
  open: boolean;
  mode: BookingActionModalMode;
  booking: FacilityBookingDto | null;
  onClose: () => void;
  onCompleted: (updated: FacilityBookingDto, mode: BookingActionModalMode) => void;
}

const MAX_REASON_LENGTH = 500;

export const BookingForceCancelModal: React.FC<BookingForceCancelModalProps> = ({
  open,
  mode,
  booking,
  onClose,
  onCompleted,
}) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
      setBusy(false);
    }
  }, [open, mode, booking?.id]);

  const requiresReason = mode === 'cancel' || mode === 'reject';
  const trimmedReason = reason.trim();
  const isReasonMissing = requiresReason && trimmedReason.length === 0;
  const isOverLimit = reason.length > MAX_REASON_LENGTH;
  const isSubmitDisabled = busy || !booking || isReasonMissing || isOverLimit;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;

    if (requiresReason && trimmedReason.length === 0) {
      setError(
        mode === 'cancel'
          ? '직권 취소 사유를 입력해 주세요. (공백만 입력할 수 없습니다.)'
          : '반려 사유를 입력해 주세요. (공백만 입력할 수 없습니다.)',
      );
      return;
    }

    setBusy(true);
    setError(null);
    try {
      let updated: FacilityBookingDto;
      if (mode === 'cancel') {
        updated = await adminFacilityBookingsApi.cancel(booking.id, {
          cancelReason: trimmedReason,
        });
      } else if (mode === 'reject') {
        updated = await adminFacilityBookingsApi.reject(booking.id, {
          rejectReason: trimmedReason,
        });
      } else {
        updated = await adminFacilityBookingsApi.approve(
          booking.id,
          trimmedReason ? { note: trimmedReason } : undefined,
        );
      }
      onCompleted(updated, mode);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '예약 상태 변경 처리 중 오류가 발생했습니다.',
      );
    } finally {
      setBusy(false);
    }
  };

  const modalConfig =
    mode === 'cancel'
      ? {
          icon: <AlertTriangle className="h-4 w-4" />,
          iconBgClassName: 'bg-rose-50 text-rose-600',
          title: '관리자 직권 예약 취소',
          warningText:
            '관리자 직권 취소는 시작 시간이 지난 예약에도 즉시 적용되며, 감사 이력(ADMIN)과 신청자 알림에 사유가 기록됩니다.',
          warningBoxClass: 'border-rose-200 bg-rose-50 text-rose-700',
          fieldLabel: '직권 취소 사유',
          placeholder: '예: 긴급 시설 점검으로 인해 부득이하게 예약을 취소합니다.',
          submitLabel: busy ? '취소 처리 중...' : '직권 취소 확정',
          submitBtnClass: 'bg-rose-600 hover:bg-rose-700 text-white',
        }
      : mode === 'reject'
        ? {
            icon: <XCircle className="h-4 w-4" />,
            iconBgClassName: 'bg-rose-50 text-rose-600',
            title: '예약 신청 반려',
            warningText:
              '반려 처리 시 예약은 즉시 반려(REJECTED) 상태로 전환되며, 감사 이력(ADMIN)과 신청자 알림에 사유가 기록됩니다.',
            warningBoxClass: 'border-amber-200 bg-amber-50 text-amber-800',
            fieldLabel: '반려 사유',
            placeholder: '예: 동일 시간대 사내 전체 행사가 예정되어 있어 반려합니다.',
            submitLabel: busy ? '반려 처리 중...' : '반려 확정',
            submitBtnClass: 'bg-rose-600 hover:bg-rose-700 text-white',
          }
        : {
            icon: <CheckCircle2 className="h-4 w-4" />,
            iconBgClassName: 'bg-emerald-50 text-emerald-600',
            title: '예약 신청 승인',
            warningText:
              '승인 처리 시 예약이 확정(APPROVED) 상태로 전환되며, 신청자에게 승인 알림이 발송됩니다.',
            warningBoxClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
            fieldLabel: '승인 메모 (선택)',
            placeholder: '필요 시 신청자에게 전달할 안내 메모를 입력하세요.',
            submitLabel: busy ? '승인 처리 중...' : '예약 승인 확정',
            submitBtnClass: 'bg-[#0071e3] hover:bg-[#0077ed] text-white',
          };

  return (
    <ConsoleModal
      open={open}
      onClose={onClose}
      closeDisabled={busy}
      maxWidthClass="max-w-lg"
      icon={modalConfig.icon}
      iconBgClassName={modalConfig.iconBgClassName}
      title={modalConfig.title}
      subtitle={booking ? `${booking.facilityName} · ${booking.title}` : undefined}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] disabled:opacity-50"
          >
            닫기
          </button>
          <button
            type="submit"
            form="booking-action-form"
            disabled={isSubmitDisabled}
            className={`rounded-lg px-4 py-2 text-xs font-medium transition disabled:opacity-40 disabled:cursor-not-allowed ${modalConfig.submitBtnClass}`}
          >
            {modalConfig.submitLabel}
          </button>
        </>
      }
    >
      <form id="booking-action-form" onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
        {booking && (
          <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/70 p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#1d1d1f] truncate">{booking.title}</span>
              <span className="shrink-0 text-[11px] text-[#6e6e73]">{booking.facilityName}</span>
            </div>
            <div className="text-[11px] text-[#424245]">
              신청자: <span className="font-medium">{booking.requesterName}</span>
              {booking.requesterDepartment ? ` (${booking.requesterDepartment})` : ''}
            </div>
            <div className="text-[11px] text-[#6e6e73]">
              일시: {formatDateTimeRange(booking.startAt, booking.endAt)}
            </div>
          </div>
        )}

        <div className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${modalConfig.warningBoxClass}`}>
          {modalConfig.warningText}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="booking-action-reason"
              className="text-xs font-semibold text-[#1d1d1f]"
            >
              {modalConfig.fieldLabel}
              {requiresReason && <span className="ml-1 text-rose-600">*</span>}
            </label>
            <span
              className={`text-[11px] font-mono ${
                isOverLimit ? 'text-rose-600 font-semibold' : 'text-[#86868b]'
              }`}
            >
              {reason.length} / {MAX_REASON_LENGTH}
            </span>
          </div>
          <textarea
            id="booking-action-reason"
            rows={4}
            maxLength={MAX_REASON_LENGTH}
            value={reason}
            disabled={busy}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError(null);
            }}
            placeholder={modalConfig.placeholder}
            className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/15 disabled:bg-[#f5f5f7]"
          />
          {isReasonMissing && (
            <p className="text-[11px] text-rose-600">
              {mode === 'cancel' ? '취소 사유' : '반려 사유'}는 필수 입력 항목입니다. 공백만 입력할 수 없습니다.
            </p>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}
      </form>
    </ConsoleModal>
  );
};
