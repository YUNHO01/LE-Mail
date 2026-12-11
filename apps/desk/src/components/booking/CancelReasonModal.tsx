'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Loader2, X } from 'lucide-react';

export type CancelReasonModalMode = 'reject' | 'managerCancel';

export interface CancelReasonBookingSummary {
  id: string;
  title: string;
  facilityName: string;
  startAt: string;
  endAt: string;
  requesterName?: string | null;
}

export interface CancelReasonModalProps {
  open: boolean;
  mode: CancelReasonModalMode;
  booking: CancelReasonBookingSummary | null;
  submitting?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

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

export const CancelReasonModal: React.FC<CancelReasonModalProps> = ({
  open,
  mode,
  booking,
  submitting = false,
  error = null,
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setLocalError(null);
    }
  }, [open, booking?.id, mode]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, submitting, onClose]);

  if (!open || !booking) return null;

  const trimmed = reason.trim();
  const trimmedLen = trimmed.length;
  const isInvalid = trimmedLen === 0 || trimmedLen > 500;
  const displayError = localError || error;

  const isReject = mode === 'reject';
  const titleText = isReject ? '예약 반려' : '담당자 예약 취소';
  const subtitleText = isReject
    ? '반려 사유를 입력하면 예약이 반려 상태로 변경됩니다.'
    : '취소 사유를 입력하면 예약이 즉시 취소됩니다.';
  const fieldLabel = isReject ? '반려 사유' : '취소 사유';
  const placeholderText = isReject
    ? '반려 사유를 1자 이상 500자 이내로 입력해 주세요.'
    : '취소 사유를 1자 이상 500자 이내로 입력해 주세요.';
  const confirmLabel = isReject ? '반려 확정' : '예약 취소 확정';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (isInvalid) {
      setLocalError('사유를 1자 이상 500자 이내로 입력해 주세요.');
      return;
    }
    setLocalError(null);
    await onConfirm(trimmed);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              {isReject ? (
                <Ban className="h-4 w-4" />
              ) : (
                <AlertTriangle className="h-4 w-4" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#1d1d1f]">{titleText}</h3>
              <p className="text-[11px] text-[#6e6e73]">{subtitleText}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit}>
          <div className="space-y-3 p-5">
            <div className="rounded-xl border border-black/[0.06] bg-[#f5f5f7]/60 p-3 text-xs space-y-1">
              <div className="font-semibold text-[#1d1d1f]">{booking.title}</div>
              <div className="text-[11px] text-[#6e6e73]">
                {booking.facilityName} · {formatBookingRange(booking.startAt, booking.endAt)}
              </div>
              {booking.requesterName && (
                <div className="text-[11px] text-[#6e6e73]">
                  신청자: <span className="font-medium text-[#424245]">{booking.requesterName}</span>
                </div>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-semibold text-[#1d1d1f]">
                  {fieldLabel} <span className="text-rose-500">*</span>
                </label>
                <span className="text-[10px] font-medium text-[#6e6e73]">
                  {trimmedLen} / 500
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder={placeholderText}
                autoFocus
                className="w-full rounded-lg border border-black/[0.1] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-200 resize-none"
              />
              {displayError && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  {displayError}
                </p>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-8 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-50"
            >
              닫기
            </button>
            <button
              type="submit"
              disabled={submitting || isInvalid}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
