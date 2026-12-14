'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Loader2, X } from 'lucide-react';

export type VisitorReasonModalMode = 'reject' | 'cancel';

interface VisitorCancelReasonModalProps {
  open: boolean;
  mode: VisitorReasonModalMode;
  visitorName?: string;
  reservationCode?: string;
  submitting?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}

export const VisitorCancelReasonModal: React.FC<VisitorCancelReasonModalProps> = ({
  open,
  mode,
  visitorName,
  reservationCode,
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
  }, [open]);

  if (!open) return null;

  const isReject = mode === 'reject';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setLocalError(isReject ? '반려 사유를 입력해 주세요.' : '취소 사유를 입력해 주세요.');
      return;
    }
    setLocalError(null);
    await onConfirm(reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              {isReject ? <AlertTriangle className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#1d1d1f]">
                {isReject ? '방문 요청 반려' : '방문 예약 취소'}
              </h3>
              {(visitorName || reservationCode) && (
                <p className="text-[11px] text-[#86868b]">
                  {visitorName} {reservationCode ? `(${reservationCode})` : ''}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {(localError || error) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {localError || error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">
              {isReject ? '반려 사유 (필수) *' : '취소 사유 (필수) *'}
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder={
                isReject
                  ? '방문객 및 신청자에게 전달될 반려 사유를 입력하세요.'
                  : '방문 취소 사유를 입력하세요.'
              }
              className="w-full rounded-lg border border-black/[0.12] px-3 py-2 text-xs text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-black/[0.12] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-[#f5f5f7]"
            >
              닫기
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isReject ? '반려 확정' : '취소 확정'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
