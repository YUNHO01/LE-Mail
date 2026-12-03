'use client';

import React from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'danger' | 'warning';
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = '확인',
  cancelLabel = '취소',
  variant = 'default',
  loading = false,
}: ConfirmDialogProps) {
  const iconWrapClass =
    variant === 'danger'
      ? 'bg-rose-50 text-rose-600'
      : variant === 'warning'
        ? 'bg-amber-50 text-amber-600'
        : 'bg-[#0071e3]/10 text-[#0071e3]';

  const confirmBtnClass =
    variant === 'danger' ? 'btn btn-danger px-4' : 'btn btn-primary px-4';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      maxWidthClass="max-w-md"
      closeDisabled={loading}
    >
      <div className="p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconWrapClass}`}
          >
            {variant === 'default' ? (
              <Info className="h-4 w-4" />
            ) : (
              <AlertTriangle className="h-4 w-4" />
            )}
          </div>
          <div className="text-xs leading-relaxed text-[#424245] pt-0.5">{description}</div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-black/[0.06]">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="btn btn-secondary"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={confirmBtnClass}
          >
            {loading ? '처리 중...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
