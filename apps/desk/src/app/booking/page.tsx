'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  X,
} from 'lucide-react';
import type {
  CreateFacilityBookingResponse,
  FacilityBookingDetailDto,
  FacilityDto,
  FacilityGroupDto,
  FacilityTimelineItemDto,
  FacilityTimelineSlotDto,
} from '@lemail/shared-types';
import { FacilityApiError, facilityApi } from '../../lib/facilityApi';
import { FacilityTreeSidebar } from '../../components/booking/FacilityTreeSidebar';
import {
  FacilityTimelineGrid,
  type SlotRangeSelection,
  type TimelineViewMode,
} from '../../components/booking/FacilityTimelineGrid';
import { BookingCreateModal } from '../../components/booking/BookingCreateModal';
import { BookingDetailDrawer } from '../../components/booking/BookingDetailDrawer';
import {
  CancelReasonModal,
  type CancelReasonModalMode,
} from '../../components/booking/CancelReasonModal';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getTodayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function getTimelineRangeIso(
  selectedDate: string,
  viewMode: TimelineViewMode,
): { startAt: string; endAt: string } {
  const base = parseYmd(selectedDate);
  if (viewMode === 'day') {
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0);
    const end = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 0, 0, 0, 0);
    return { startAt: start.toISOString(), endAt: end.toISOString() };
  }

  const day = base.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(base.getFullYear(), base.getMonth(), base.getDate() + diffToMon, 0, 0, 0, 0);
  const nextMon = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 7, 0, 0, 0, 0);
  return { startAt: mon.toISOString(), endAt: nextMon.toISOString() };
}

export default function BookingPage() {
  // Sidebar & filter state
  const [groups, setGroups] = useState<FacilityGroupDto[]>([]);
  const [allFacilities, setAllFacilities] = useState<FacilityDto[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedFacility, setSelectedFacility] = useState<FacilityDto | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Timeline state
  const [selectedDate, setSelectedDate] = useState<string>(getTodayYmd);
  const [viewMode, setViewMode] = useState<TimelineViewMode>('day');
  const [timelineItems, setTimelineItems] = useState<FacilityTimelineItemDto[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(true);
  const [timelineError, setTimelineError] = useState<string | null>(null);

  // Selection hooks for modals & drawers
  const [slotSelection, setSlotSelection] = useState<SlotRangeSelection | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  // Manager drawer action state (approve / reject / managerCancel)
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

  const loadMetadata = useCallback(async () => {
    try {
      const [groupList, facilityList] = await Promise.all([
        facilityApi.listGroups(),
        facilityApi.listFacilities(),
      ]);
      setGroups(groupList);
      setAllFacilities(facilityList);
    } catch {
      // Initial metadata failure is surfaced via timeline or silent fallback
    }
  }, []);

  const loadTimeline = useCallback(async () => {
    setTimelineLoading(true);
    setTimelineError(null);
    try {
      const { startAt, endAt } = getTimelineRangeIso(selectedDate, viewMode);
      const res = await facilityApi.getTimeline({
        startAt,
        endAt,
        groupId: selectedGroupId ?? undefined,
      });
      setTimelineItems(res.facilities);
    } catch (err) {
      setTimelineError(
        err instanceof Error ? err.message : '타임라인을 불러오지 못했습니다.',
      );
    } finally {
      setTimelineLoading(false);
    }
  }, [selectedDate, viewMode, selectedGroupId]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadTimeline();
  }, [loadTimeline]);

  const filteredTimelineItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return timelineItems.filter(({ facility }) => {
      if (onlyAvailable && facility.status !== 'ACTIVE') return false;
      if (!q) return true;
      return (
        facility.name.toLowerCase().includes(q) ||
        (facility.location ?? '').toLowerCase().includes(q) ||
        (facility.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [timelineItems, onlyAvailable, searchQuery]);

  const handleSelectSlotRange = useCallback((selection: SlotRangeSelection) => {
    setSlotSelection(selection);
  }, []);

  const handleSelectBooking = useCallback(
    (slot: FacilityTimelineSlotDto, _facility: FacilityDto) => {
      setSelectedBookingId(slot.bookingId);
    },
    [],
  );

  const handleBookingCreated = useCallback(
    (res: CreateFacilityBookingResponse, facility: FacilityDto) => {
      setSlotSelection(null);
      const message =
        facility.approvalPolicy === 'APPROVAL' || res.booking.status === 'PENDING'
          ? '예약 신청이 접수되었습니다. 담당자 승인 후 확정됩니다.'
          : '예약이 즉시 확정되었습니다.';
      setToast({ type: 'success', message });
      loadMetadata();
      loadTimeline();
      window.dispatchEvent(new CustomEvent('facility:refresh'));
    },
    [loadMetadata, loadTimeline],
  );

  const handleBookingChanged = useCallback(() => {
    loadMetadata();
    loadTimeline();
    window.dispatchEvent(new CustomEvent('facility:refresh'));
  }, [loadMetadata, loadTimeline]);

  const managerCancelBooking = useCallback(
    (bookingId: string, cancelReason: string) =>
      facilityApi.cancelBooking(bookingId, { cancelReason }),
    [],
  );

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
          await managerCancelBooking(booking.id, reason);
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
    [drawerReasonModal, handleBookingChanged, managerCancelBooking],
  );

  const handleClickNewBooking = useCallback(() => {
    const targetFacility =
      selectedFacility && selectedFacility.status === 'ACTIVE'
        ? selectedFacility
        : allFacilities.find((f) => f.status === 'ACTIVE') ?? null;

    if (!targetFacility) return;
    const base = parseYmd(selectedDate);
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 9, 0, 0, 0);
    const end = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 10, 0, 0, 0);
    setSlotSelection({
      facility: targetFacility,
      date: selectedDate,
      startTime: '09:00',
      endTime: '10:00',
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    });
  }, [allFacilities, selectedDate, selectedFacility]);

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden bg-white">
      {/* Main Content */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <FacilityTreeSidebar
          groups={groups}
          facilities={allFacilities}
          selectedGroupId={selectedGroupId}
          onSelectGroup={setSelectedGroupId}
          selectedFacility={selectedFacility}
          onSelectFacility={setSelectedFacility}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onlyAvailable={onlyAvailable}
          onOnlyAvailableChange={setOnlyAvailable}
          onRefresh={() => {
            loadMetadata();
            loadTimeline();
          }}
          refreshing={timelineLoading}
          onClickNewBooking={handleClickNewBooking}
          mobileOpen={mobileFilterOpen}
          onCloseMobile={() => setMobileFilterOpen(false)}
        />

        <FacilityTimelineGrid
          items={filteredTimelineItems}
          groups={groups}
          selectedDate={selectedDate}
          onDateChange={setSelectedDate}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          loading={timelineLoading}
          error={timelineError}
          highlightedFacilityId={selectedFacility?.id ?? null}
          onOpenMobileFilter={() => setMobileFilterOpen(true)}
          onSelectSlotRange={handleSelectSlotRange}
          onSelectBooking={handleSelectBooking}
          onSelectFacilityInfo={(facility) => setSelectedFacility(facility)}
        />
      </div>

      {/* Booking Create Modal */}
      <BookingCreateModal
        open={Boolean(slotSelection)}
        initialSelection={slotSelection}
        facilities={allFacilities}
        onClose={() => setSlotSelection(null)}
        onCreated={handleBookingCreated}
        onConflict={loadTimeline}
      />

      {/* Booking Detail & History Drawer */}
      <BookingDetailDrawer
        bookingId={selectedBookingId}
        onClose={() => setSelectedBookingId(null)}
        onChanged={handleBookingChanged}
        onToast={setToast}
        renderManagerActions={(detail, { refresh }) => {
          if (!detail.canManage) return null;
          if (detail.status === 'PENDING') {
            return (
              <>
                <button
                  type="button"
                  disabled={drawerApproveLoading}
                  onClick={() => handleDrawerApprove(detail, refresh)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0071e3] px-3 text-xs font-semibold text-white transition hover:bg-[#0077ed] disabled:opacity-50"
                >
                  {drawerApproveLoading && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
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
                  className="h-8 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                >
                  반려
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
                  className="h-8 rounded-lg border border-black/[0.1] bg-white px-3 text-xs font-semibold text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-50"
                >
                  직권 취소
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
                className="h-8 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
              >
                담당자 취소
              </button>
            );
          }
          return null;
        }}
      />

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
