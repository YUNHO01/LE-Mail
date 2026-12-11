'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Loader2,
  RefreshCw,
  Repeat,
  Search,
  ShieldAlert,
  User,
  X,
  XCircle,
} from 'lucide-react';
import type {
  FacilityBookingDetailDto,
  FacilityBookingDto,
  FacilityDto,
} from '@lemail/shared-types';
import { FacilityApiError, facilityApi } from '../../../lib/facilityApi';
import { SelectDropdown, type SelectDropdownOption } from '../../../components/common/SelectDropdown';
import { MyBookingDetailPane } from '../../../components/booking/MyBookingDetailPane';
import {
  CancelReasonModal,
  type CancelReasonModalMode,
} from '../../../components/booking/CancelReasonModal';

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
const PAGE_SIZE = 20;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatCompactRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} ~ ${endIso}`;
  }
  const datePart = `${pad2(s.getMonth() + 1)}.${pad2(s.getDate())}(${WEEKDAY_KO[s.getDay()]})`;
  const startTime = `${pad2(s.getHours())}:${pad2(s.getMinutes())}`;
  const endTime = `${pad2(e.getHours())}:${pad2(e.getMinutes())}`;
  return `${datePart} ${startTime}~${endTime}`;
}

export default function BookingApprovalsPage() {
  const [manageableFacilities, setManageableFacilities] = useState<FacilityDto[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);

  const [facilityFilter, setFacilityFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const [items, setItems] = useState<FacilityBookingDto[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);
  const [detailRefreshKey, setDetailRefreshKey] = useState<number>(0);

  // Manager action state (approve / reject / managerCancel)
  const [drawerApproveLoading, setDrawerApproveLoading] = useState(false);
  const [drawerReasonModal, setDrawerReasonModal] = useState<{
    booking: FacilityBookingDetailDto;
    mode: CancelReasonModalMode;
    refresh: () => Promise<void>;
  } | null>(null);
  const [drawerReasonSubmitting, setDrawerReasonSubmitting] = useState(false);
  const [drawerReasonError, setDrawerReasonError] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadManageable = useCallback(async () => {
    setLoadingMeta(true);
    try {
      const list = await facilityApi.listFacilities({ onlyManageable: true });
      setManageableFacilities(list);
    } catch {
      setManageableFacilities([]);
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    void loadManageable();
  }, [loadManageable]);

  const facilityOptions = useMemo<SelectDropdownOption<string>[]>(() => {
    const base: SelectDropdownOption<string>[] = [
      { value: '', label: '전체 담당 시설' },
    ];
    for (const f of manageableFacilities) {
      base.push({ value: f.id, label: f.name });
    }
    return base;
  }, [manageableFacilities]);

  const loadApprovals = useCallback(
    async (isRefresh = false) => {
      if (manageableFacilities.length === 0) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await facilityApi.listPendingApprovals({
          facilityId: facilityFilter || undefined,
          page,
          pageSize: PAGE_SIZE,
        });
        setItems(res.items);
        setTotal(res.total);
        setSelectedBookingId((prev) => {
          if (prev && res.items.some((b) => b.id === prev)) return prev;
          return res.items[0]?.id ?? null;
        });
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : '승인 대기 목록을 불러오지 못했습니다.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [manageableFacilities.length, facilityFilter, page],
  );

  useEffect(() => {
    if (!loadingMeta && manageableFacilities.length > 0) {
      void loadApprovals();
    }
  }, [loadingMeta, manageableFacilities.length, loadApprovals]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.facilityName.toLowerCase().includes(q) ||
        b.requesterName.toLowerCase().includes(q) ||
        (b.requesterDepartment ?? '').toLowerCase().includes(q),
    );
  }, [items, searchQuery]);

  const handleSelectBooking = (booking: FacilityBookingDto) => {
    setSelectedBookingId(booking.id);
    setMobileDetailOpen(true);
  };

  const handleBookingChanged = useCallback(() => {
    setDetailRefreshKey((k) => k + 1);
    void loadApprovals(true);
    window.dispatchEvent(new CustomEvent('facility:refresh'));
  }, [loadApprovals]);

  const handleDrawerApprove = useCallback(
    async (booking: FacilityBookingDetailDto, refresh: () => Promise<void>) => {
      if (drawerApproveLoading) return;
      setDrawerApproveLoading(true);
      try {
        await facilityApi.approveBooking(booking.id);
        setToast({ type: 'success', message: '예약이 승인되었습니다.' });
        await refresh();
        handleBookingChanged();
      } catch (err) {
        if (err instanceof FacilityApiError && err.status === 409) {
          setToast({
            type: 'error',
            message:
              err.message ||
              '해당 시간대에 이미 확정된 다른 예약과 시간이 겹쳐 승인할 수 없습니다.',
          });
          await refresh();
          handleBookingChanged();
        } else {
          setToast({
            type: 'error',
            message:
              err instanceof Error ? err.message : '예약 승인에 실패했습니다.',
          });
        }
      } finally {
        setDrawerApproveLoading(false);
      }
    },
    [drawerApproveLoading, handleBookingChanged],
  );

  const handleConfirmDrawerReason = useCallback(
    async (reason: string) => {
      if (!drawerReasonModal) return;
      const { booking, mode, refresh } = drawerReasonModal;
      setDrawerReasonError(null);
      setDrawerReasonSubmitting(true);
      try {
        if (mode === 'reject') {
          await facilityApi.rejectBooking(booking.id, { rejectReason: reason });
          setToast({ type: 'success', message: '예약이 반려되었습니다.' });
        } else {
          await facilityApi.cancelBooking(booking.id, { cancelReason: reason });
          setToast({ type: 'success', message: '예약이 취소되었습니다.' });
        }
        setDrawerReasonModal(null);
        await refresh();
        handleBookingChanged();
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : mode === 'reject'
              ? '예약 반려에 실패했습니다.'
              : '예약 취소에 실패했습니다.';
        setDrawerReasonError(msg);
        setToast({ type: 'error', message: msg });
      } finally {
        setDrawerReasonSubmitting(false);
      }
    },
    [drawerReasonModal, handleBookingChanged],
  );

  const renderManagerActions = (
    detail: FacilityBookingDetailDto,
    { refresh }: { refresh: () => Promise<void> },
  ) => {
    if (!detail.canManage) return null;
    if (detail.status === 'PENDING') {
      return (
        <>
          <button
            type="button"
            disabled={drawerApproveLoading}
            onClick={() => void handleDrawerApprove(detail, refresh)}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.05] disabled:opacity-40"
          >
            {drawerApproveLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-[#0071e3]" />
            )}
            <span>승인</span>
          </button>
          <button
            type="button"
            disabled={drawerApproveLoading}
            onClick={() => {
              setDrawerReasonError(null);
              setDrawerReasonModal({
                booking: detail,
                mode: 'reject',
                refresh,
              });
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
          >
            <Ban className="h-3.5 w-3.5 text-rose-500" />
            <span>반려</span>
          </button>
          <button
            type="button"
            disabled={drawerApproveLoading}
            onClick={() => {
              setDrawerReasonError(null);
              setDrawerReasonModal({
                booking: detail,
                mode: 'managerCancel',
                refresh,
              });
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#6e6e73] transition hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-40"
          >
            <XCircle className="h-3.5 w-3.5" />
            <span>직권 취소</span>
          </button>
        </>
      );
    }
    if (detail.status === 'APPROVED') {
      return (
        <button
          type="button"
          onClick={() => {
            setDrawerReasonError(null);
            setDrawerReasonModal({
              booking: detail,
              mode: 'managerCancel',
              refresh,
            });
          }}
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-rose-50 hover:text-rose-600"
        >
          <XCircle className="h-3.5 w-3.5 text-rose-500" />
          <span>담당자 취소</span>
        </button>
      );
    }
    return null;
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (loadingMeta) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-white text-xs text-[#86868b]">
        <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
        <span>담당 시설 권한을 확인하는 중...</span>
      </div>
    );
  }

  if (manageableFacilities.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-white p-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#86868b]">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-base font-bold text-[#1d1d1f]">
          승인 권한이 있는 시설이 없습니다
        </h1>
        <p className="mt-1.5 max-w-sm text-xs text-[#6e6e73] leading-relaxed">
          시설 담당자로 지정된 사용자만 승인 대기 목록을 확인하고 예약을 승인·반려할 수 있습니다.
        </p>
        <Link
          href="/booking"
          className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
        >
          시설현황으로 이동
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 (board/page.tsx와 동일 규격) */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        {/* 상단 타이틀 & 새로고침 */}
        <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">승인 대기 목록</h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              승인 대기 {total}건 · 담당 시설 {manageableFacilities.length}곳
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

        {/* 검색 & 담당 시설 필터 바 */}
        <div className="flex items-center gap-2 border-b border-black/[0.06] px-3.5 pb-3">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#86868b]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="제목, 시설, 신청자 검색..."
              className="w-full rounded-lg border border-black/[0.08] bg-[#f5f5f7]/60 py-1.5 pl-8 pr-2.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="w-36 shrink-0">
            <SelectDropdown
              size="sm"
              triggerIcon={<Filter className="h-3.5 w-3.5 text-[#86868b]" />}
              options={facilityOptions}
              value={facilityFilter}
              onChange={(val) => {
                setFacilityFilter(val);
                setPage(1);
              }}
              align="right"
              fullWidth
            />
          </div>
        </div>

        {/* 스크롤 목록 */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#86868b]">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
              <span>불러오는 중...</span>
            </div>
          ) : error ? (
            <div className="m-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>목록 조회 실패</span>
              </div>
              <p className="mt-1">{error}</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              <CheckSquare className="mx-auto mb-2 h-7 w-7 text-[#86868b]/50" />
              <p className="font-semibold text-[#1d1d1f]">
                승인 대기 중인 예약이 없습니다
              </p>
              <p className="mt-1 text-[11px] text-[#6e6e73]">
                {searchQuery.trim() || facilityFilter
                  ? '검색 또는 시설 필터 조건에 맞는 요청이 없습니다.'
                  : '담당 시설에 새로운 승인 요청이 접수되면 이곳에 표시됩니다.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.05]">
              {filteredItems.map((booking) => {
                const isSelected = selectedBookingId === booking.id;
                return (
                  <button
                    key={booking.id}
                    type="button"
                    onClick={() => handleSelectBooking(booking)}
                    className={`flex w-full flex-col gap-1.5 px-4 py-2.5 text-left transition ${
                      isSelected ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 truncate text-[11px] font-semibold text-[#0071e3]">
                        <Building2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">{booking.facilityName}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        {(booking.recurrenceGroupId || booking.recurrenceRule) && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]">
                            <Repeat className="h-2.5 w-2.5" />
                            반복
                          </span>
                        )}
                        <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          승인 대기
                        </span>
                      </div>
                    </div>

                    <div className="truncate text-xs font-semibold text-[#1d1d1f]">
                      {booking.title}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#86868b]">
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="h-3 w-3 shrink-0" />
                        <span className="truncate">{booking.requesterName}</span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1">
                        <Clock className="h-3 w-3 shrink-0" />
                        {formatCompactRange(booking.startAt, booking.endAt)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 하단 건수 & 페이지네이션 바 */}
        <div className="flex h-9 shrink-0 items-center justify-between border-t border-black/[0.08] px-3.5 text-[11px] text-[#86868b]">
          <span>
            {total > 0 ? `총 ${total}건 · ${page}/${totalPages}p` : '0건'}
          </span>
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-black/[0.1] bg-white text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-40"
                title="이전 페이지"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-black/[0.1] bg-white text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-40"
                title="다음 페이지"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 우측 인라인 상세 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <MyBookingDetailPane
          bookingId={selectedBookingId}
          refreshKey={detailRefreshKey}
          allowSelfCancel={false}
          renderActions={renderManagerActions}
          onChanged={handleBookingChanged}
          onToast={setToast}
        />
      </section>

      {/* 모바일 상세 오버레이 */}
      {mobileDetailOpen && selectedBookingId && (
        <div className="fixed inset-0 z-40 bg-white md:hidden">
          <MyBookingDetailPane
            bookingId={selectedBookingId}
            refreshKey={detailRefreshKey}
            allowSelfCancel={false}
            renderActions={renderManagerActions}
            onChanged={handleBookingChanged}
            onToast={setToast}
            onCloseMobile={() => setMobileDetailOpen(false)}
          />
        </div>
      )}

      {/* Manager Reject / Cancel Reason Modal */}
      <CancelReasonModal
        open={Boolean(drawerReasonModal)}
        mode={drawerReasonModal?.mode ?? 'managerCancel'}
        booking={drawerReasonModal?.booking ?? null}
        submitting={drawerReasonSubmitting}
        error={drawerReasonError}
        onClose={() => {
          if (!drawerReasonSubmitting) setDrawerReasonModal(null);
        }}
        onConfirm={handleConfirmDrawerReason}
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
