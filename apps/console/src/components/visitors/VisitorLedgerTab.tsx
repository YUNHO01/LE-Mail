'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Download, History, RotateCcw } from 'lucide-react';
import type { VisitorAuditLogDto, VisitorSiteDto } from '@lemail/shared-types';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { DatePicker } from '@/components/common/DatePicker';
import { SearchInput } from '@/components/common/SearchInput';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { TableUtilityButtons } from '@/components/common/TableUtilityButtons';
import { exportTableToExcel } from '@/lib/excel';
import { adminVisitorsApi, type VisitorLedgerItemDto } from '@/lib/visitorApi';

interface VisitorLedgerTabProps {
  sites: VisitorSiteDto[];
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
}

const STATUS_OPTIONS: SelectDropdownOption<string>[] = [
  { value: 'ALL', label: '전체 상태' },
  { value: 'REQUESTED', label: '승인 대기' },
  { value: 'APPROVED', label: '방문 확정' },
  { value: 'CHECKED_IN', label: '체크인 중' },
  { value: 'CHECKED_OUT', label: '체크아웃 완료' },
  { value: 'REJECTED', label: '반려' },
  { value: 'CANCELLED', label: '취소됨' },
  { value: 'NO_SHOW', label: '미방문' },
];

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  RECEPTION_PENDING: { label: '안내데스크 확인 대기', className: 'border-violet-200 bg-violet-50 text-violet-700' },
  REQUESTED: { label: '승인 대기', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  APPROVED: { label: '방문 확정', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  CHECKED_IN: { label: '체크인 중', className: 'border-sky-200 bg-sky-50 text-sky-700' },
  CHECKED_OUT: { label: '체크아웃 완료', className: 'border-slate-200 bg-slate-100 text-slate-700' },
  REJECTED: { label: '반려', className: 'border-rose-200 bg-rose-50 text-rose-700' },
  CANCELLED: { label: '취소됨', className: 'border-slate-200 bg-slate-100 text-slate-600' },
  NO_SHOW: { label: '미방문', className: 'border-orange-200 bg-orange-50 text-orange-700' },
};

const VISITOR_ROLE_LABEL_MAP: Record<string, string> = {
  HOST: '접견인',
  SECURITY: '보안담당자',
  RECEPTION: '안내데스크',
  ADMIN: '관리자',
  VISITOR: '방문객',
  SYSTEM: '시스템',
};

const VISITOR_ACTION_LABEL_MAP: Record<string, string> = {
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
  PII_MASKED: '개인정보 자동 파기',
};

function formatLocalDateTime(iso: string, withSeconds = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso.slice(0, withSeconds ? 19 : 16).replace('T', ' ');
  }
  const p = (n: number) => String(n).padStart(2, '0');
  const base = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  return withSeconds ? `${base}:${p(d.getSeconds())}` : base;
}

export const VisitorLedgerTab: React.FC<VisitorLedgerTabProps> = ({ sites, onBanner }) => {
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<VisitorLedgerItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [historyTarget, setHistoryTarget] = useState<VisitorLedgerItemDto | null>(null);
  const [auditLogs, setAuditLogs] = useState<VisitorAuditLogDto[]>([]);
  const [cancelTarget, setCancelTarget] = useState<VisitorLedgerItemDto | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminVisitorsApi.listRequests({
        siteId: siteId || undefined,
        status,
        startFrom: startDate ? `${startDate}T00:00:00Z` : undefined,
        endTo: endDate ? `${endDate}T23:59:59Z` : undefined,
        search: search.trim() || undefined,
        page,
        pageSize: 20,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '출입 대장 조회 실패' });
    } finally {
      setLoading(false);
    }
  }, [siteId, status, startDate, endDate, search, page, onBanner]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const siteOptions: SelectDropdownOption<string>[] = [
    { value: '', label: '전체 방문 그룹' },
    ...sites.map((s) => ({ value: s.id, label: s.name })),
  ];

  const hasActiveFilters = Boolean(siteId || status !== 'ALL' || startDate || endDate || search.trim());

  const handleResetFilters = () => {
    setSiteId('');
    setStatus('ALL');
    setStartDate('');
    setEndDate('');
    setSearch('');
    setPage(1);
  };

  const handleCopyLedger = async () => {
    const header = [
      '예약번호',
      '상태',
      '방문 시설',
      '방문자',
      '소속',
      '접견인',
      '방문목적',
      '방문 예정',
    ].join('\t');
    const lines = items.map((i) =>
      [
        i.reservationCode,
        STATUS_BADGE[i.status]?.label || i.status,
        i.zoneName || '-',
        i.visitorName,
        i.visitorCompany || '',
        i.hostName,
        i.purpose,
        formatLocalDateTime(i.plannedStartAt),
      ].join('\t'),
    );
    try {
      await navigator.clipboard.writeText([header, ...lines].join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onBanner({ type: 'err', text: '클립보드 복사에 실패했습니다.' });
    }
  };

  const handleExportExcel = async () => {
    await exportTableToExcel({
      filename: `visitor-ledger-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: '출입대장',
      headers: [
        '예약번호',
        '상태',
        '방문 시설',
        '방문자',
        '소속',
        '접견인',
        '방문목적',
        '예정시작',
        '체크인시각',
        '체크아웃시각',
      ],
      rows: items.map((i) => [
        i.reservationCode,
        STATUS_BADGE[i.status]?.label || i.status,
        i.zoneName || '-',
        i.visitorName,
        i.visitorCompany || '',
        i.hostName,
        i.purpose,
        formatLocalDateTime(i.plannedStartAt),
        i.checkedInAt ? formatLocalDateTime(i.checkedInAt) : '',
        i.checkedOutAt ? formatLocalDateTime(i.checkedOutAt) : '',
      ]),
    });
  };

  const openHistory = async (item: VisitorLedgerItemDto) => {
    setHistoryTarget(item);
    try {
      const logs = await adminVisitorsApi.getAuditLogs(item.id);
      setAuditLogs(logs);
    } catch {
      setAuditLogs([]);
    }
  };

  const handleForceCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      onBanner({ type: 'err', text: '직권 취소 사유를 반드시 입력해 주세요.' });
      return;
    }
    setCancelling(true);
    try {
      await adminVisitorsApi.forceCancelRequest(cancelTarget.id, cancelReason.trim());
      setCancelTarget(null);
      setCancelReason('');
      onBanner({ type: 'ok', text: '방문 예약이 관리자 직권으로 취소되었습니다.' });
      await loadLedger();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '직권 취소 실패' });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      {/* 필터 바 (BookingsManagementTab 동일 규격) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-40">
            <SelectDropdown
              size="sm"
              fullWidth
              value={siteId}
              options={siteOptions}
              onChange={(v) => {
                setSiteId(v);
                setPage(1);
              }}
              headerLabel="방문 그룹"
            />
          </div>
          <div className="w-32">
            <SelectDropdown
              size="sm"
              fullWidth
              value={status}
              options={STATUS_OPTIONS}
              onChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
              headerLabel="방문 상태"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-[148px]">
              <DatePicker
                size="sm"
                allowClear
                value={startDate}
                maxDate={endDate || undefined}
                onChange={(v) => {
                  setStartDate(v);
                  setPage(1);
                }}
                placeholder="시작일"
              />
            </div>
            <span className="text-[11px] text-[#86868b]">~</span>
            <div className="w-[148px]">
              <DatePicker
                size="sm"
                allowClear
                value={endDate}
                minDate={startDate || undefined}
                onChange={(v) => {
                  setEndDate(v);
                  setPage(1);
                }}
                placeholder="종료일"
              />
            </div>
          </div>
          <div className="w-52">
            <SearchInput
              size="sm"
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="방문자/소속/예약번호 검색"
            />
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.03] hover:text-[#1d1d1f] transition"
              title="필터 초기화"
            >
              <RotateCcw className="h-3 w-3" />
              초기화
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <TableUtilityButtons
            onCopy={() => void handleCopyLedger()}
            onExcel={handleExportExcel}
            copied={copied}
            disabled={loading || items.length === 0}
          />
          <a
            href="/api/admin/visitors/requests/export.csv"
            className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.04] transition"
            download
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </a>
        </div>
      </div>

      <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex-1 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                <th className="px-4 py-3 whitespace-nowrap">예약번호</th>
                <th className="px-4 py-3 whitespace-nowrap">상태</th>
                <th className="px-4 py-3 whitespace-nowrap">방문 시설</th>
                <th className="px-4 py-3 whitespace-nowrap">방문자 (소속)</th>
                <th className="px-4 py-3 whitespace-nowrap">접견인</th>
                <th className="px-4 py-3 whitespace-nowrap">방문 예정</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    불러오는 중...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    조회된 방문 이력이 없습니다.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const badge = STATUS_BADGE[item.status] || {
                    label: item.status,
                    className: 'border-slate-200 bg-slate-100 text-slate-700',
                  };
                  const canCancel = item.status === 'REQUESTED' || item.status === 'APPROVED';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors duration-100">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {item.reservationCode}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {item.zoneName || '-'}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {item.visitorName}
                        {item.visitorCompany ? ` (${item.visitorCompany})` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{item.hostName}</td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                        {formatLocalDateTime(item.plannedStartAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openHistory(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0071e3] transition"
                          >
                            <History className="h-3 w-3" />
                            <span>이력</span>
                          </button>
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelTarget(item);
                                setCancelReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 transition"
                            >
                              <Ban className="h-3 w-3" />
                              <span>직권 취소</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-auto shrink-0 px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between text-xs text-slate-500">
          <span>
            총 <span className="font-semibold text-slate-800">{total}</span>건
          </span>
          {total > 20 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                이전
              </button>
              <span className="font-mono text-[11px] text-slate-600">
                {page} / {Math.max(1, Math.ceil(total / 20))}
              </span>
              <button
                type="button"
                disabled={page >= Math.ceil(total / 20)}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                다음
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 감사 이력 모달 */}
      <ConsoleModal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title="방문 감사 이력"
        subtitle={historyTarget?.reservationCode}
        icon={<History className="h-4 w-4" />}
      >
        <div className="space-y-2.5">
          {auditLogs.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#86868b]">이력이 없습니다.</div>
          ) : (
            auditLogs.map((l) => (
              <div
                key={l.id}
                className="rounded-lg border border-black/[0.06] bg-[#f5f5f7]/60 px-3 py-2 text-xs"
              >
                <div className="flex justify-between font-semibold text-[#1d1d1f]">
                  <span>
                    [{VISITOR_ROLE_LABEL_MAP[l.actorRole] || l.actorRole}]{' '}
                    {VISITOR_ACTION_LABEL_MAP[l.action] || l.action}
                  </span>
                  <span className="text-[11px] font-normal text-[#86868b]">
                    {formatLocalDateTime(l.createdAt, true)}
                  </span>
                </div>
                {l.reason && <div className="mt-1 text-[#6e6e73]">사유: {l.reason}</div>}
              </div>
            ))
          )}
        </div>
      </ConsoleModal>

      {/* 직권 취소 모달 */}
      <ConsoleModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="방문 예약 직권 취소"
        subtitle={cancelTarget ? `${cancelTarget.visitorName} (${cancelTarget.reservationCode})` : ''}
        icon={<Ban className="h-4 w-4" />}
        iconBgClassName="bg-rose-100 text-rose-600"
        closeDisabled={cancelling}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCancelTarget(null)}
              disabled={cancelling}
              className="btn btn-secondary"
            >
              닫기
            </button>
            <button type="submit" form="force-cancel-form" disabled={cancelling} className="btn btn-danger">
              {cancelling ? '처리 중...' : '직권 취소 확정'}
            </button>
          </div>
        }
      >
        <form id="force-cancel-form" onSubmit={handleForceCancel} className="space-y-3">
          <label className="block text-xs font-semibold text-[#1d1d1f]">취소 사유 (필수) *</label>
          <textarea
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            rows={3}
            required
            placeholder="관리자 직권 취소 사유를 입력하세요."
            className="form-textarea w-full"
          />
        </form>
      </ConsoleModal>
    </div>
  );
};
