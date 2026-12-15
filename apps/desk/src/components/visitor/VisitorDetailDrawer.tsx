'use client';

import React, { useEffect, useState } from 'react';
import {
  Building2,
  Calendar,
  Car,
  Check,
  Copy,
  History,
  Laptop,
  Loader2,
  MapPin,
  User,
  X,
} from 'lucide-react';
import type { VisitorRequestDetailDto } from '@lemail/shared-types';
import { visitorApi } from '../../lib/visitorApi';

export const VISITOR_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  RECEPTION_PENDING: { label: '안내데스크 확인 대기', className: 'border-violet-200 bg-violet-50 text-violet-700' },
  REQUESTED: { label: '승인 대기', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  APPROVED: { label: '방문 확정', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  CHECKED_IN: { label: '체크인 중', className: 'border-sky-200 bg-sky-50 text-sky-700' },
  CHECKED_OUT: { label: '체크아웃 완료', className: 'border-slate-200 bg-slate-100 text-slate-700' },
  REJECTED: { label: '반려', className: 'border-rose-200 bg-rose-50 text-rose-700' },
  CANCELLED: { label: '취소됨', className: 'border-slate-200 bg-slate-100 text-slate-600' },
  NO_SHOW: { label: '미방문', className: 'border-orange-200 bg-orange-50 text-orange-700' },
};

export const VISITOR_ROLE_LABEL_MAP: Record<string, string> = {
  HOST: '접견인',
  SECURITY: '보안담당자',
  RECEPTION: '안내데스크',
  ADMIN: '관리자',
  VISITOR: '방문객',
  SYSTEM: '시스템',
};

export const VISITOR_ACTION_LABEL_MAP: Record<string, string> = {
  CREATED: '방문 초청 등록',
  WALK_IN_REGISTERED: '현장 방문 등록',
  DISPATCHED_TO_HOST: '담당자 승인 요청',
  HOST_APPROVED: '접견인 승인',
  SECURITY_APPROVED: '보안담당자 승인',
  APPROVED: '방문 승인',
  REJECTED: '방문 반려',
  CANCELLED: '방문 취소',
  CHECKED_IN: '체크인 완료',
  CHECKED_OUT: '체크아웃 완료',
  CONSENT_SIGNED: '약관·서약서 동의',
  NO_SHOW: '미방문 처리',
};

interface VisitorDetailDrawerProps {
  requestId: string | null;
  onClose: () => void;
  onRequestCancel?: (detail: VisitorRequestDetailDto) => void;
}

export const VisitorDetailDrawer: React.FC<VisitorDetailDrawerProps> = ({
  requestId,
  onClose,
  onRequestCancel,
}) => {
  const [detail, setDetail] = useState<VisitorRequestDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!requestId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    visitorApi
      .getDetail(requestId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [requestId]);

  if (!requestId) return null;

  const badge = detail
    ? VISITOR_STATUS_BADGE[detail.status] || {
        label: detail.status,
        className: 'border-slate-200 bg-slate-100 text-slate-700',
      }
    : null;

  const copyPassUrl = () => {
    if (!detail?.qrPassUrl) return;
    const fullUrl = `${window.location.origin}${detail.qrPassUrl}`;
    navigator.clipboard.writeText(fullUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/20 backdrop-blur-[1px]" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-lg flex-col border-l border-black/[0.08] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-[#6e6e73]">{detail?.reservationCode || '...'}</span>
              {badge && (
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                  {badge.label}
                </span>
              )}
            </div>
            <h3 className="mt-1 text-base font-bold text-[#1d1d1f] truncate">
              {detail ? `${detail.visitorName}${detail.visitorCompany ? ` (${detail.visitorCompany})` : ''}` : '방문 상세'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {loading || !detail ? (
            <div className="flex items-center justify-center py-12 text-[#86868b] gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>불러오는 중...</span>
            </div>
          ) : (
            <>
              {detail.qrPassUrl && (detail.status === 'REQUESTED' || detail.status === 'APPROVED') && (
                <div className="rounded-xl border border-[#0071e3]/25 bg-[#0071e3]/[0.05] p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#0071e3]">외부 방문객 사전등록 / QR 패스 링크</div>
                    <div className="text-[11px] text-[#6e6e73] truncate mt-0.5">{detail.qrPassUrl}</div>
                  </div>
                  <button
                    type="button"
                    onClick={copyPassUrl}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0077ed]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? '복사됨' : '링크 복사'}</span>
                  </button>
                </div>
              )}

              <div className="space-y-3">
                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-4 py-2 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    방문 일정 · 시설 정보
                  </div>
                  <div className="divide-y divide-black/[0.06]">
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">일정</span>
                      <span className="text-[#1d1d1f] font-medium text-right">
                        {(() => {
                          const s = new Date(detail.plannedStartAt);
                          const e = new Date(detail.plannedEndAt);
                          if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
                            return `${detail.plannedStartAt.slice(0, 16).replace('T', ' ')} ~ ${detail.plannedEndAt.slice(11, 16)}`;
                          }
                          const p = (n: number) => String(n).padStart(2, '0');
                          return `${s.getFullYear()}-${p(s.getMonth() + 1)}-${p(s.getDate())} ${p(s.getHours())}:${p(s.getMinutes())} ~ ${p(e.getHours())}:${p(e.getMinutes())}`;
                        })()}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">시설</span>
                      <span className="text-[#1d1d1f] font-medium text-right">
                        {detail.siteName ? `${detail.siteName} · ` : ''}
                        {detail.zoneName || '접견 장소 미지정'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-4 py-2 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    방문자 · 참석자 정보
                  </div>
                  <div className="divide-y divide-black/[0.06]">
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">방문자</span>
                      <span className="text-[#1d1d1f] font-medium text-right">
                        {detail.visitorName}
                        {detail.visitorCompany || detail.visitorPosition
                          ? ` (${[detail.visitorCompany, detail.visitorPosition].filter(Boolean).join(' · ')})`
                          : ''}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">이메일</span>
                      <span className="text-[#1d1d1f] text-right break-all">{detail.visitorEmail}</span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">연락처</span>
                      <span className="text-[#1d1d1f] tabular-nums text-right">{detail.visitorPhone}</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-4 py-2 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    메모 · 기타
                  </div>
                  <div className="divide-y divide-black/[0.06]">
                    <div className="px-4 py-2.5 flex items-start justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">메모</span>
                      <span className="text-[#1d1d1f] whitespace-pre-wrap text-right">
                        {detail.memo || '작성된 메모가 없습니다.'}
                      </span>
                    </div>
                    <div className="px-4 py-2.5 flex items-start justify-between gap-3">
                      <span className="text-[#86868b] w-16 shrink-0">방문 목적</span>
                      <span className="text-[#1d1d1f] text-right">{detail.purpose || '-'}</span>
                    </div>
                    {detail.vehicleNumber && (
                      <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <span className="text-[#86868b] w-16 shrink-0">차량번호</span>
                        <span className="text-[#1d1d1f] text-right">{detail.vehicleNumber}</span>
                      </div>
                    )}
                    {detail.devices && detail.devices.length > 0 && (
                      <div className="px-4 py-2.5 flex items-start justify-between gap-3">
                        <span className="text-[#86868b] w-16 shrink-0">반입 물품</span>
                        <span className="text-[#1d1d1f] text-right">
                          {detail.devices
                            .map((d) => `${d.name}${d.serialNumber ? `(${d.serialNumber})` : ''}`)
                            .join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {detail.terminatedReason && (
                  <div className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700">
                    <span className="font-semibold">취소/반려 사유: </span>
                    {detail.terminatedReason}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center gap-1.5 font-semibold text-[#1d1d1f] mb-2">
                  <History className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>처리 이력 ({detail.auditLogs.length})</span>
                </div>
                <div className="space-y-2">
                  {detail.auditLogs.map((l) => (
                    <div
                      key={l.id}
                      className="rounded-lg border border-black/[0.06] bg-[#f5f5f7]/60 px-3 py-2"
                    >
                      <div className="flex justify-between font-medium text-[#1d1d1f]">
                        <span>
                          [{VISITOR_ROLE_LABEL_MAP[l.actorRole] ?? l.actorRole}] {VISITOR_ACTION_LABEL_MAP[l.action] ?? l.action}
                        </span>
                        <span className="text-[11px] text-[#86868b]">
                          {l.createdAt.slice(0, 19).replace('T', ' ')}
                        </span>
                      </div>
                      {l.reason && <div className="mt-0.5 text-[#6e6e73]">사유: {l.reason}</div>}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {detail && (detail.status === 'REQUESTED' || detail.status === 'APPROVED') && onRequestCancel && (
          <div className="border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3 flex justify-end">
            <button
              type="button"
              onClick={() => onRequestCancel(detail)}
              className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              방문 취소
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
