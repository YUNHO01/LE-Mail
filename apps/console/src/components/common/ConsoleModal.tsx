'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ConsoleModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  iconBgClassName?: string;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  children: React.ReactNode;
}

export function ConsoleModal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  iconBgClassName = 'bg-[#0071e3]/12 text-[#0071e3]',
  footer,
  maxWidthClass = 'max-w-lg',
  closeDisabled = false,
  closeOnBackdrop = false,
  children,
}: ConsoleModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !closeDisabled) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, closeDisabled]);

  if (!open) return null;

  return (
    <div
      className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
      onClick={() => {
        if (closeOnBackdrop && !closeDisabled) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`flex w-full ${maxWidthClass} max-h-[90vh] flex-col rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7]">
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && (
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-xl shrink-0 ${iconBgClassName}`}
              >
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-[14px] font-semibold text-[#1d1d1f] truncate">{title}</h3>
              {subtitle && <p className="text-[11px] text-[#86868b] mt-0.5 truncate">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            disabled={closeDisabled}
            onClick={onClose}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{children}</div>

        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 px-6 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
