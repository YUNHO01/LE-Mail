'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Building2,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Loader2,
  MapPin,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  VisitorRequestDetailDto,
  VisitorRequestDto,
  VisitorSiteDto,
  VisitorZoneDto,
} from '@lemail/shared-types';
import { visitorApi } from '../../../lib/visitorApi';
import { VisitorDetailPane } from '../../../components/visitor/VisitorDetailPane';
import { VisitorCancelReasonModal } from '../../../components/visitor/VisitorCancelReasonModal';
import { VisitorFacilityTreeSelect } from '../../../components/visitor/VisitorFacilityTreeSelect';

export default function VisitorApprovalsPage() {
  const [items, setItems] = useState<VisitorRequestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);

  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approveTarget, setApproveTarget] = useState<{
    detail: VisitorRequestDetailDto;
    refresh: () => Promise<void>;
  } | null>(null);
  const [approveSiteId, setApproveSiteId] = useState('');
  const [approveZoneId, setApproveZoneId] = useState('');
  const [sites, setSites] = useState<VisitorSiteDto[]>([]);
  const [zones, setZones] = useState<VisitorZoneDto[]>([]);
  const [rejectTarget, setRejectTarget] = useState<VisitorRequestDetailDto | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadApprovals = useCallback(async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const list = await visitorApi.listPendingApprovals();
      setItems(list);
      setSelectedId((prev) => {
        if (prev && list.some((i) => i.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '승인 대기 목록을 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadApprovals();
    visitorApi
      .getMeta()
      .then((meta) => {
        setSites(meta.sites);
        setZones(meta.zones);
      })
      .catch(() => {});
  }, [loadApprovals]);

  const openApproveModal = (
    detail: VisitorRequestDetailDto,
    refresh: () => Promise<void>,
  ) => {
    setApproveTarget({ detail, refresh });
    setApproveSiteId(detail.siteId || sites[0]?.id || '');
    setApproveZoneId(detail.zoneId || '');
  };

  const handleConfirmApprove = async () => {
    if (!approveTarget) return;
    const { detail, refresh } = approveTarget;
    setApprovingId(detail.id);
    try {
      const res = await visitorApi.approveRequest(
        detail.id,
        approveZoneId
          ? { siteId: approveSiteId || undefined, zoneId: approveZoneId }
          : undefined,
      );
      setApproveTarget(null);
      setToast({
        type: 'success',
        message:
          res.status === 'APPROVED'
            ? `${detail.visitorName} 방문 요청이 최종 승인되었습니다.`
            : `${detail.visitorName} 방문 요청의 1차 승인이 완료되었습니다. (보안관리자 2차 승인 대기)`,
      });
      setDetailRefreshKey((k) => k + 1);
      window.dispatchEvent(new Event('visitor:refresh'));
      await refresh();
      await loadApprovals(true);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '승인 처리에 실패했습니다.',
      });
    } finally {
      setApprovingId(null);
    }
  };

  const handleConfirmReject = async (reason: string) => {
    if (!rejectTarget) return;
    setRejecting(true);
    try {
      await visitorApi.rejectRequest(rejectTarget.id, reason);
      setRejectTarget(null);
      setDetailRefreshKey((k) => k + 1);
      setToast({ type: 'success', message: '방문 요청이 반려되었습니다.' });
      window.dispatchEvent(new Event('visitor:refresh'));
      await loadApprovals(true);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '반려 처리에 실패했습니다.',
      });
    } finally {
      setRejecting(false);
    }
  };

  const renderApprovalActions = (
    detail: VisitorRequestDetailDto,
    { refresh }: { refresh: () => Promise<void> },
  ) => {
    if (detail.status !== 'REQUESTED') return null;
    return (
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={approvingId === detail.id}
          onClick={() => openApproveModal(detail, refresh)}
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-[#0071e3]/10 hover:text-[#0071e3] disabled:opacity-40"
        >
          {approvingId === detail.id ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-[#0071e3]" />
          )}
          <span>{approvingId === detail.id ? '처리 중...' : '승인'}</span>
        </button>
        <button
          type="button"
          onClick={() => setRejectTarget(detail)}
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-rose-50 hover:text-rose-600"
        >
          <Ban className="h-3.5 w-3.5 text-rose-500" />
          <span>반려</span>
        </button>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 승인 대기 목록 (booking/approvals/page.tsx 동일 규격) */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        <div className="flex items-start justify-between border-b border-black/[0.06] px-4 pt-3.5 pb-3">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">방문 승인 대기</h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              대기 {items.length}건 · 보안담당자 승인
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadApprovals(true)}
            disabled={refreshing || loading}
            title="새로고침"
            aria-label="새로고침"
            className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing || loading ? 'animate-spin text-[#0071e3]' : ''}`}
            />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#86868b]">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
              <span>불러오는 중...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              <CheckSquare className="mx-auto mb-2 h-7 w-7 text-[#86868b]/50" />
              <p className="font-semibold text-[#1d1d1f]">승인 대기 중인 요청이 없습니다</p>
              <p className="mt-1 text-[11px] text-[#6e6e73]">
                배정된 방문 승인 요청이 도착하면 이곳에 표시됩니다.
              </p>
            </div>
          ) : (
            <div className="px-2.5 py-2 space-y-1">
              {items.map((item) => {
                const stageLabel =
                  item.visitType === 'WALK_IN' && !item.hostApprovedAt
                    ? '접견인 승인 대기'
                    : item.approvalPolicySnapshot === 'SECURITY_ONLY' ||
                        item.approvalPolicySnapshot === 'HOST_AND_SECURITY'
                      ? '보안담당자 승인 대기'
                      : '승인 대기';
                const isSelected = selectedId === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setMobileDetailOpen(true);
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                      isSelected ? 'bg-[#f2f2f7]' : 'hover:bg-[#f5f5f7]/70'
                    }`}
                  >
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#0071e3]" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-[#1d1d1f]">
                          {item.visitorName}
                          {item.visitorCompany ? ` (${item.visitorCompany})` : ''}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="inline-flex shrink-0 items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            {stageLabel}
                          </span>
                          <span className="font-mono text-[11px] text-[#86868b]">
                            {(() => {
                              const d = new Date(item.plannedStartAt);
                              if (Number.isNaN(d.getTime())) {
                                return item.plannedStartAt.slice(5, 16).replace('-', '.').replace('T', ' ');
                              }
                              return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                            })()}
                          </span>
                        </div>
                      </div>
                      <div className="truncate text-xs text-[#424245]">{item.purpose}</div>
                      <div className="flex items-center gap-1 truncate text-[11px] text-[#86868b]">
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {item.siteName} · {item.zoneName}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-black/[0.06] bg-[#f5f5f7]/40 px-4 py-2 text-[11px] text-[#6e6e73] shrink-0">
          <span>{items.length > 0 ? `대기 ${items.length}건` : '0건'}</span>
        </div>
      </section>

      {/* 우측 인라인 상세 & 승인/반려 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <VisitorDetailPane
          requestId={selectedId}
          refreshKey={detailRefreshKey}
          renderActions={renderApprovalActions}
        />
      </section>

      {/* 모바일 상세 오버레이 */}
      {mobileDetailOpen && selectedId && (
        <div className="fixed inset-0 z-40 bg-white md:hidden">
          <VisitorDetailPane
            requestId={selectedId}
            refreshKey={detailRefreshKey}
            onCloseMobile={() => setMobileDetailOpen(false)}
            renderActions={renderApprovalActions}
          />
        </div>
      )}

      <VisitorCancelReasonModal
        open={Boolean(rejectTarget)}
        mode="reject"
        visitorName={rejectTarget?.visitorName}
        reservationCode={rejectTarget?.reservationCode}
        submitting={rejecting}
        onClose={() => setRejectTarget(null)}
        onConfirm={handleConfirmReject}
      />

      {approveTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
          onClick={() => !approvingId && setApproveTarget(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-[14px] font-semibold text-[#1d1d1f]">
                    방문 승인 및 접견 장소 지정
                  </h3>
                  <p className="text-[11px] text-[#6e6e73]">
                    {approveTarget.detail.visitorName}
                    {approveTarget.detail.visitorCompany
                      ? ` (${approveTarget.detail.visitorCompany})`
                      : ''}
                    님의 방문 요청을 승인합니다.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(approvingId)}
                onClick={() => setApproveTarget(null)}
                className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <MapPin className="h-3.5 w-3.5 text-sky-600" />
                  <span>{approveTarget.detail.purpose}</span>
                </div>
                <p className="mt-1 text-[11px] opacity-90">
                  방문을 접견할 시설(회의실/접견실)을 지정하거나, 지정할 수 없는 경우 &lsquo;선택 안함&rsquo;으로 승인할 수 있습니다.
                </p>
              </div>

              <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                  <span className="flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-[#0071e3]" />
                    <span>접견 장소 (시설)</span>
                  </span>
                  <span className="text-[11px] font-normal text-[#86868b]">선택</span>
                </div>
                <div className="p-3.5">
                  <VisitorFacilityTreeSelect
                    sites={sites}
                    zones={zones}
                    value={approveZoneId}
                    onChange={(zId, sId) => {
                      setApproveZoneId(zId);
                      setApproveSiteId(sId);
                    }}
                    allowEmpty
                    emptyLabel="선택 안함"
                    headerLabel="접견 장소 선택"
                    placeholder="선택 안함"
                    size="md"
                    fullWidth
                  />
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3">
              <button
                type="button"
                disabled={Boolean(approvingId)}
                onClick={() => setApproveTarget(null)}
                className="h-8 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={Boolean(approvingId)}
                onClick={() => void handleConfirmApprove()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0077ed] disabled:opacity-50"
              >
                {approvingId && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{approvingId ? '승인 처리 중...' : '승인'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[70] flex max-w-sm items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg animate-in fade-in slide-in-from-bottom-2 duration-150 ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-white text-[#1d1d1f]'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span className="leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 rounded p-0.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
