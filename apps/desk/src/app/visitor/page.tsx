'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  VisitorRequestDetailDto,
  VisitorRequestDto,
  VisitorSiteDto,
  VisitorZoneDto,
} from '@lemail/shared-types';
import { visitorApi } from '../../lib/visitorApi';
import { SelectDropdown, type SelectDropdownOption } from '../../components/common/SelectDropdown';
import { VisitorInviteModal } from '../../components/visitor/VisitorInviteModal';
import { VISITOR_STATUS_BADGE } from '../../components/visitor/VisitorDetailDrawer';
import { VisitorDetailPane } from '../../components/visitor/VisitorDetailPane';
import { VisitorCancelReasonModal } from '../../components/visitor/VisitorCancelReasonModal';

const STATUS_OPTIONS: SelectDropdownOption<string>[] = [
  { value: 'ALL', label: '전체 상태' },
  { value: 'REQUESTED', label: '승인 대기' },
  { value: 'APPROVED', label: '방문 확정' },
  { value: 'CHECKED_IN', label: '체크인 중' },
  { value: 'CHECKED_OUT', label: '체크아웃 완료' },
  { value: 'REJECTED', label: '반려' },
  { value: 'CANCELLED', label: '취소됨' },
];

export default function VisitorSchedulePage() {
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [sites, setSites] = useState<VisitorSiteDto[]>([]);
  const [zones, setZones] = useState<VisitorZoneDto[]>([]);
  const [allowVehicleRegistration, setAllowVehicleRegistration] = useState(true);
  const [requireDeviceDeclaration, setRequireDeviceDeclaration] = useState(false);
  const [items, setItems] = useState<VisitorRequestDto[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);
  const [cancelTarget, setCancelTarget] = useState<VisitorRequestDetailDto | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadData = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const [meta, list] = await Promise.all([
          visitorApi.getMeta(),
          visitorApi.listMyVisitors({
            status: statusFilter,
            search: search.trim() || undefined,
          }),
        ]);
        setSites(meta.sites);
        setZones(meta.zones);
        setAllowVehicleRegistration(meta.allowVehicleRegistration ?? true);
        setRequireDeviceDeclaration(meta.requireDeviceDeclaration ?? false);
        setItems(list);
        setSelectedId((prev) => {
          if (prev && list.some((i) => i.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      } catch (err) {
        setToast({
          type: 'error',
          message: err instanceof Error ? err.message : '방문 일정을 불러오지 못했습니다.',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, search],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectVisitor = (item: VisitorRequestDto) => {
    setSelectedId(item.id);
    setMobileDetailOpen(true);
  };

  const handleConfirmCancel = async (reason: string) => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await visitorApi.cancelInvite(cancelTarget.id, reason);
      setCancelTarget(null);
      setDetailRefreshKey((k) => k + 1);
      setToast({
        type: 'success',
        message: '방문 예약이 취소되었으며 내 캘린더에서도 제거되었습니다.',
      });
      window.dispatchEvent(new Event('visitor:refresh'));
      await loadData(true);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '방문 취소에 실패했습니다.',
      });
    } finally {
      setCancelling(false);
    }
  };

  const formatLocalDay = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const formatLocalShortDateTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(5, 16).replace('-', '.').replace('T', ' ');
    return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const formatLocalTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const groupedByDate = items.reduce<Record<string, VisitorRequestDto[]>>((acc, item) => {
    const day = formatLocalDay(item.plannedStartAt);
    if (!acc[day]) acc[day] = [];
    acc[day].push(item);
    return acc;
  }, {});

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 (booking/my/page.tsx 동일 규격) */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        {/* 상단 타이틀 & 액션 */}
        <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">방문 일정</h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">전체 {items.length}건</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode((prev) => (prev === 'list' ? 'calendar' : 'list'))}
              title={viewMode === 'calendar' ? '일반 목록 보기' : '날짜별 구분 보기'}
              aria-label={viewMode === 'calendar' ? '일반 목록 보기' : '날짜별 구분 보기'}
              className={`rounded-lg p-1.5 transition ${
                viewMode === 'calendar'
                  ? 'bg-[#0071e3]/10 text-[#0071e3]'
                  : 'text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]'
              }`}
            >
              <CalendarDays className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#0071e3] hover:bg-[#0071e3]/10 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>방문 초청</span>
            </button>
            <button
              type="button"
              onClick={() => void loadData(true)}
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
        </div>

        {/* 필터 바 */}
        <div className="border-b border-black/[0.06] px-3.5 pb-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="방문자/소속/예약번호 검색"
                className="h-8 w-full rounded-lg border border-black/[0.1] bg-white pl-8 pr-3 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
              />
            </div>
            <div className="w-28 shrink-0">
              <SelectDropdown
                size="sm"
                fullWidth
                value={statusFilter}
                options={STATUS_OPTIONS}
                onChange={setStatusFilter}
              />
            </div>
          </div>
        </div>

        {/* 스크롤 목록 */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#86868b]">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
              <span>불러오는 중...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              <UserCheck className="mx-auto mb-2 h-7 w-7 text-[#86868b]/50" />
              <p className="font-semibold text-[#1d1d1f]">등록된 방문 일정이 없습니다</p>
              <p className="mt-1 text-[11px] text-[#6e6e73]">
                우측 상단의 방문 초청 버튼으로 방문객을 초대해 보세요.
              </p>
            </div>
          ) : viewMode === 'list' ? (
            <div className="px-2.5 py-2 space-y-1">
              {items.map((item) => {
                const badge = VISITOR_STATUS_BADGE[item.status] || {
                  label: item.status,
                  className: 'border-slate-200 bg-slate-100 text-slate-700',
                };
                const isSelected = selectedId === item.id;
                const isPending = item.status === 'REQUESTED';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectVisitor(item)}
                    className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                      isSelected ? 'bg-[#f2f2f7]' : 'hover:bg-[#f5f5f7]/70'
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        isPending ? 'bg-[#0071e3]' : 'bg-[#d1d1d6]'
                      }`}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-[#1d1d1f]">
                          {item.visitorName}
                          {item.visitorCompany ? ` (${item.visitorCompany})` : ''}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#86868b]">
                            {formatLocalShortDateTime(item.plannedStartAt)}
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
          ) : (
            <div className="px-2.5 py-2 space-y-3">
              {Object.entries(groupedByDate).map(([day, dayItems]) => (
                <div key={day} className="space-y-1">
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-[#6e6e73]">
                    {day} ({dayItems.length}건)
                  </div>
                  <div className="space-y-1">
                    {dayItems.map((item) => {
                      const badge = VISITOR_STATUS_BADGE[item.status] || {
                        label: item.status,
                        className: 'border-slate-200 bg-slate-100 text-slate-700',
                      };
                      const isSelected = selectedId === item.id;
                      const isPending = item.status === 'REQUESTED';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectVisitor(item)}
                          className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                            isSelected ? 'bg-[#f2f2f7]' : 'hover:bg-[#f5f5f7]/70'
                          }`}
                        >
                          <span
                            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                              isPending ? 'bg-[#0071e3]' : 'bg-[#d1d1d6]'
                            }`}
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13px] font-semibold text-[#1d1d1f]">
                                {item.visitorName}
                                {item.visitorCompany ? ` (${item.visitorCompany})` : ''}
                              </span>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span
                                  className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="font-mono text-[11px] text-[#86868b]">
                                  {formatLocalTime(item.plannedStartAt)}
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
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 하단 요약 */}
        <div className="flex items-center justify-between border-t border-black/[0.06] bg-[#f5f5f7]/40 px-4 py-2 text-[11px] text-[#6e6e73] shrink-0">
          <span>{items.length > 0 ? `총 ${items.length}건` : '0건'}</span>
        </div>
      </section>

      {/* 우측 인라인 상세 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <VisitorDetailPane
          requestId={selectedId}
          refreshKey={detailRefreshKey}
          onRequestCancel={(detail) => setCancelTarget(detail)}
        />
      </section>

      {/* 모바일 상세 오버레이 */}
      {mobileDetailOpen && selectedId && (
        <div className="fixed inset-0 z-40 bg-white md:hidden">
          <VisitorDetailPane
            requestId={selectedId}
            refreshKey={detailRefreshKey}
            onCloseMobile={() => setMobileDetailOpen(false)}
            onRequestCancel={(detail) => setCancelTarget(detail)}
          />
        </div>
      )}

      <VisitorInviteModal
        open={inviteOpen}
        sites={sites}
        zones={zones}
        allowVehicleRegistration={allowVehicleRegistration}
        requireDeviceDeclaration={requireDeviceDeclaration}
        onClose={() => setInviteOpen(false)}
        onCreated={() => {
          setToast({
            type: 'success',
            message: '방문 초청이 등록되었으며 내 캘린더에도 반영되었습니다.',
          });
          void loadData(true);
        }}
      />

      <VisitorCancelReasonModal
        open={Boolean(cancelTarget)}
        mode="cancel"
        visitorName={cancelTarget?.visitorName}
        reservationCode={cancelTarget?.reservationCode}
        submitting={cancelling}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleConfirmCancel}
      />

      {/* Floating Toast Notification */}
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
