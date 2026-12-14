'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Building2,
  Calendar,
  Car,
  Check,
  Copy,
  History,
  Info,
  Laptop,
  Loader2,
  Mail,
  MapPin,
  Phone,
  QrCode,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import type { VisitorRequestDetailDto } from '@lemail/shared-types';
import { visitorApi } from '../../lib/visitorApi';
import {
  VISITOR_ACTION_LABEL_MAP,
  VISITOR_ROLE_LABEL_MAP,
  VISITOR_STATUS_BADGE,
} from './VisitorDetailDrawer';

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTimeRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} ~ ${endIso}`;
  }
  const sDate = `${s.getFullYear()}-${pad2(s.getMonth() + 1)}-${pad2(s.getDate())} (${WEEKDAY_KO[s.getDay()]})`;
  const sTime = `${pad2(s.getHours())}:${pad2(s.getMinutes())}`;
  const eTime = `${pad2(e.getHours())}:${pad2(e.getMinutes())}`;
  return `${sDate} ${sTime} ~ ${eTime}`;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export interface VisitorDetailPaneProps {
  requestId: string | null;
  refreshKey?: number;
  onCloseMobile?: () => void;
  onRequestCancel?: (detail: VisitorRequestDetailDto) => void;
  renderActions?: (
    detail: VisitorRequestDetailDto,
    helpers: { refresh: () => Promise<void> },
  ) => React.ReactNode;
}

export const VisitorDetailPane: React.FC<VisitorDetailPaneProps> = ({
  requestId,
  refreshKey = 0,
  onCloseMobile,
  onRequestCancel,
  renderActions,
}) => {
  const [detail, setDetail] = useState<VisitorRequestDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!requestId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    try {
      const res = await visitorApi.getDetail(requestId);
      setDetail(res);
    } catch {
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, refreshKey]);

  const copyPassUrl = () => {
    if (!detail?.qrPassUrl) return;
    const fullUrl = `${window.location.origin}${detail.qrPassUrl}`;
    navigator.clipboard.writeText(fullUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  if (!requestId) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#f5f5f7]/30 px-6 text-center">
        <UserCheck className="mb-3 h-10 w-10 text-[#86868b]/40" />
        <p className="text-sm font-semibold text-[#1d1d1f]">목록에서 방문 일정을 선택하세요</p>
        <p className="mt-1 text-xs text-[#86868b]">
          방문 건을 선택하면 상세 정보와 변경 이력을 확인할 수 있습니다.
        </p>
      </div>
    );
  }

  if (loading && !detail) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-white text-xs text-[#86868b]">
        <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
        <span>방문 상세 정보를 불러오는 중...</span>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-white p-8 text-center text-xs text-[#86868b]">
        <p>방문 정보를 불러올 수 없습니다.</p>
      </div>
    );
  }

  const badge = VISITOR_STATUS_BADGE[detail.status] || {
    label: detail.status,
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  };
  const canSelfCancel = detail.status === 'REQUESTED' || detail.status === 'APPROVED';

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* 상단 툴바 (MyBookingDetailPane 규격과 통일) */}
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
            {detail.zoneName}
          </span>
          {detail.siteName && (
            <span className="hidden sm:inline truncate text-[11px] text-[#86868b]">
              · {detail.siteName}
            </span>
          )}
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold border ${badge.className}`}
          >
            {badge.label}
          </span>
          <span className="hidden sm:inline font-mono text-[11px] text-[#86868b]">
            {detail.reservationCode}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {renderActions ? (
            renderActions(detail, { refresh: loadDetail })
          ) : (
            canSelfCancel &&
            onRequestCancel && (
              <button
                type="button"
                onClick={() => onRequestCancel(detail)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-rose-50 hover:text-rose-600"
              >
                <Ban className="h-3.5 w-3.5 text-rose-500" />
                <span>초청 취소</span>
              </button>
            )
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

      {/* 본문 + 변경 이력 스크롤 영역 (MyBookingDetailPane 규격과 통일) */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        {/* 제목 & 메타 헤더 */}
        <div className="border-b border-black/[0.07] pb-4">
          <h2 className="text-lg font-bold text-[#1d1d1f] leading-snug">
            {detail.purpose || `${detail.visitorName} 방문`}
          </h2>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#86868b]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#1d1d1f]">{detail.hostName}</span>
              <span>· 신청 {formatTimestamp(detail.createdAt)}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <User className="h-3.5 w-3.5" />
              <span className="font-medium text-[#424245]">
                방문자 {detail.visitorName}
                {detail.visitorCompany ? ` (${detail.visitorCompany})` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* 방문 일시 & 시설 요약 바 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#0071e3]/20 bg-[#0071e3]/[0.04] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1d1d1f]">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[#0071e3]" />
              {formatDateTimeRange(detail.plannedStartAt, detail.plannedEndAt)}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#424245]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[#6e6e73]" />
              <span>{detail.zoneName}</span>
              {detail.siteName && (
                <span className="inline-flex items-center gap-0.5 text-[#86868b]">
                  (<MapPin className="h-3 w-3" />
                  {detail.siteName})
                </span>
              )}
            </span>
          </div>
        </div>

        {/* 방문자 상세 정보 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs text-[#424245]">
          <div className="flex items-center gap-2">
            <Mail className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
            <span className="text-[#86868b]">이메일:</span>
            <span className="text-[#1d1d1f]">{detail.visitorEmail}</span>
          </div>
          <div className="flex items-center gap-2">
            <Phone className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
            <span className="text-[#86868b]">연락처:</span>
            <span className="text-[#1d1d1f]">{detail.visitorPhone}</span>
          </div>
          {detail.vehicleNumber && (
            <div className="flex items-center gap-2">
              <Car className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
              <span className="text-[#86868b]">차량번호:</span>
              <span className="text-[#1d1d1f]">{detail.vehicleNumber}</span>
            </div>
          )}
          {detail.passBadgeNumber && (
            <div className="flex items-center gap-2">
              <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
              <span className="text-[#86868b]">방문증 번호:</span>
              <span className="font-mono font-semibold text-[#1d1d1f]">
                {detail.passBadgeNumber}
              </span>
            </div>
          )}
          {detail.devices.length > 0 && (
            <div className="sm:col-span-2 flex items-start gap-2">
              <Laptop className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#86868b]" />
              <span className="text-[#86868b] shrink-0">반입 물품:</span>
              <span className="text-[#1d1d1f]">
                {detail.devices
                  .map((d) => `${d.name}${d.quantity && d.quantity > 1 ? ` x${d.quantity}` : ''}`)
                  .join(', ')}
              </span>
            </div>
          )}
        </div>

        {/* 반려 / 취소 사유 배너 */}
        {detail.terminatedReason && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              detail.status === 'REJECTED'
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : 'border-slate-200 bg-slate-100 text-slate-800'
            }`}
          >
            {detail.status === 'REJECTED' ? (
              <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
            )}
            <div>
              <span className="font-semibold">
                {detail.status === 'REJECTED' ? '반려 사유' : '취소 사유'}
              </span>
              <p className="mt-0.5 whitespace-pre-wrap text-[11px]">{detail.terminatedReason}</p>
            </div>
          </div>
        )}

        {/* 외부 방문객 패스 링크 */}
        {detail.qrPassUrl && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-sky-900">
                <QrCode className="h-3.5 w-3.5 text-sky-700" />
                외부 방문객 사전등록 / QR 패스 링크
              </span>
              <button
                type="button"
                onClick={copyPassUrl}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-medium text-sky-700 hover:bg-sky-50 transition"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? '복사됨' : '링크 복사'}</span>
              </button>
            </div>
            <div className="truncate font-mono text-[11px] text-sky-800">{detail.qrPassUrl}</div>
          </div>
        )}

        {/* 변경 이력 타임라인 (MyBookingDetailPane 규격과 통일) */}
        <section className="border-t border-black/[0.07] pt-4 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#1d1d1f]">
            <History className="h-3.5 w-3.5 text-[#6e6e73]" />
            <span>변경 이력 ({detail.auditLogs.length})</span>
          </div>

          {detail.auditLogs.length === 0 ? (
            <div className="rounded-xl border border-black/[0.06] bg-[#f5f5f7]/40 px-4 py-5 text-center text-xs text-[#86868b]">
              기록된 변경 이력이 없습니다.
            </div>
          ) : (
            <ol className="relative ml-2 space-y-4 border-l border-black/[0.1] pl-4">
              {detail.auditLogs.map((log) => {
                const actionLabel = VISITOR_ACTION_LABEL_MAP[log.action] ?? log.action;
                const roleLabel = VISITOR_ROLE_LABEL_MAP[log.actorRole] ?? log.actorRole;
                const fromLabel = log.fromStatus
                  ? (VISITOR_STATUS_BADGE[log.fromStatus]?.label ?? log.fromStatus)
                  : null;
                const toLabel = log.toStatus
                  ? (VISITOR_STATUS_BADGE[log.toStatus]?.label ?? log.toStatus)
                  : null;

                return (
                  <li key={log.id} className="relative">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#0071e3] ring-1 ring-[#0071e3]/30" />
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#1d1d1f]">
                          {actionLabel}
                        </span>
                        <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]">
                          {roleLabel}
                        </span>
                      </div>
                      <span className="text-[10px] text-[#86868b]">
                        {formatTimestamp(log.createdAt)}
                      </span>
                    </div>
                    {(fromLabel || toLabel) && (
                      <div className="mt-0.5 text-[11px] text-[#6e6e73]">
                        {fromLabel ? `${fromLabel} → ` : ''}
                        {toLabel ?? ''}
                      </div>
                    )}
                    {log.reason && (
                      <div className="mt-1.5 rounded-lg border border-black/[0.06] bg-[#f5f5f7]/60 px-2.5 py-1.5 text-[11px] text-[#424245] whitespace-pre-wrap">
                        {log.reason}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
};
