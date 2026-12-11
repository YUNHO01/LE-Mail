'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  CalendarRange,
  Check,
  History,
  List,
  MapPin,
  RefreshCw,
  Repeat,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  FacilityBookingStatus,
  type FacilityBookingDto,
  type FacilityDto,
  type FacilityGroupDto,
} from '@lemail/shared-types';
import { DatePicker } from '@/components/common/DatePicker';
import { SearchInput } from '@/components/common/SearchInput';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { TableUtilityButtons } from '@/components/common/TableUtilityButtons';
import { adminFacilitiesApi, adminFacilityBookingsApi } from '@/lib/facilityApi';
import {
  AdminFacilityTimelineGrid,
  addDaysYmd,
  formatYmd,
  getWeekDays,
  type AdminFacilityTimelineItem,
  type TimelineViewMode,
} from './AdminFacilityTimelineGrid';
import {
  BOOKING_STATUS_META,
  BookingHistoryModal,
  formatDateTimeRange,
} from './BookingHistoryModal';
import {
  BookingForceCancelModal,
  type BookingActionModalMode,
} from './BookingForceCancelModal';

interface BookingsManagementTabProps {
  groups: FacilityGroupDto[];
  defaultGroupId?: string;
  defaultFacilityId?: string;
  refreshTrigger?: number;
  onBanner?: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
}

type DisplayMode = 'timeline' | 'list';
type TimelineStatusFilter = 'ACTIVE' | 'APPROVED' | 'PENDING';

const BOOKING_STATUS_OPTIONS: SelectDropdownOption<string>[] = [
  { value: 'ALL', label: '전체 상태' },
  { value: FacilityBookingStatus.PENDING, label: '승인 대기' },
  { value: FacilityBookingStatus.APPROVED, label: '확정' },
  { value: FacilityBookingStatus.REJECTED, label: '반려' },
  { value: FacilityBookingStatus.CANCELLED, label: '취소됨' },
];

function toStartOfDayIso(dateStr: string): string | undefined {
  if (!dateStr) return undefined;
  const d = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function toEndOfDayIso(dateStr: string): string | undefined {
  if (!dateStr) return undefined;
  const d = new Date(`${dateStr}T23:59:59.999`);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export const BookingsManagementTab: React.FC<BookingsManagementTabProps> = ({
  groups,
  defaultGroupId,
  defaultFacilityId,
  refreshTrigger = 0,
  onBanner,
}) => {
  const [displayMode, setDisplayMode] = useState<DisplayMode>('timeline');
  const [allFacilities, setAllFacilities] = useState<FacilityDto[]>([]);

  // ==================== 타임라인 뷰 상태 ====================
  const [timelineDate, setTimelineDate] = useState<string>(() => formatYmd(new Date()));
  const [timelineViewMode, setTimelineViewMode] = useState<TimelineViewMode>('day');
  const [timelineStatusFilter, setTimelineStatusFilter] =
    useState<TimelineStatusFilter>('ACTIVE');
  const [timelineBookings, setTimelineBookings] = useState<FacilityBookingDto[]>([]);
  const [timelineLoading, setTimelineLoading] = useState<boolean>(true);
  const [timelineError, setTimelineError] = useState<string | null>(null);

  // ==================== 목록 뷰 상태 ====================
  const [bookings, setBookings] = useState<FacilityBookingDto[]>([]);
  const [totalBookings, setTotalBookings] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [filterGroupId, setFilterGroupId] = useState<string>(defaultGroupId || 'ALL');
  const [filterFacilityId, setFilterFacilityId] = useState<string>(defaultFacilityId || 'ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // ==================== 공통 모달 상태 ====================
  const [historyBooking, setHistoryBooking] = useState<FacilityBookingDto | null>(null);
  const [actionModal, setActionModal] = useState<{
    open: boolean;
    mode: BookingActionModalMode;
    booking: FacilityBookingDto | null;
  }>({
    open: false,
    mode: 'cancel',
    booking: null,
  });

  // defaultGroupId / defaultFacilityId 변경 시 필터 동기화
  useEffect(() => {
    setFilterGroupId(defaultGroupId || 'ALL');
    setFilterFacilityId(defaultFacilityId || 'ALL');
    setPage(1);
  }, [defaultGroupId, defaultFacilityId]);

  const loadAllFacilities = useCallback(async () => {
    try {
      const res = await adminFacilitiesApi.list({ page: 1, pageSize: 500 });
      setAllFacilities(res.items);
    } catch {
      // 시설 목록 로드 실패 시에도 예약 조회는 계속 동작
    }
  }, []);

  const loadTimelineBookings = useCallback(async () => {
    setTimelineLoading(true);
    setTimelineError(null);
    try {
      let rangeStartYmd = timelineDate;
      let rangeEndYmd = timelineDate;
      if (timelineViewMode === 'week') {
        const weekDays = getWeekDays(timelineDate);
        rangeStartYmd = weekDays[0] ?? timelineDate;
        rangeEndYmd = weekDays[6] ?? addDaysYmd(timelineDate, 6);
      }

      const res = await adminFacilityBookingsApi.list({
        groupId: defaultFacilityId ? undefined : defaultGroupId || undefined,
        facilityId: defaultFacilityId || undefined,
        status:
          timelineStatusFilter === 'ACTIVE'
            ? undefined
            : (timelineStatusFilter as unknown as FacilityBookingStatus),
        startFrom: toStartOfDayIso(rangeStartYmd),
        endTo: toEndOfDayIso(rangeEndYmd),
        page: 1,
        pageSize: 500,
      });
      setTimelineBookings(res.items);
    } catch (err) {
      setTimelineError(
        err instanceof Error ? err.message : '타임라인 예약 현황을 불러오지 못했습니다.',
      );
    } finally {
      setTimelineLoading(false);
    }
  }, [
    timelineDate,
    timelineViewMode,
    defaultGroupId,
    defaultFacilityId,
    timelineStatusFilter,
  ]);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    try {
      const effectiveGroupId = defaultFacilityId
        ? undefined
        : defaultGroupId || (filterGroupId === 'ALL' ? undefined : filterGroupId);
      const effectiveFacilityId =
        defaultFacilityId || (filterFacilityId === 'ALL' ? undefined : filterFacilityId);

      const res = await adminFacilityBookingsApi.list({
        groupId: effectiveGroupId,
        facilityId: effectiveFacilityId,
        status:
          filterStatus === 'ALL' ? undefined : (filterStatus as FacilityBookingStatus),
        startFrom: toStartOfDayIso(startDate),
        endTo: toEndOfDayIso(endDate),
        search: searchQuery.trim() || undefined,
        page,
        pageSize,
      });
      setBookings(res.items);
      setTotalBookings(res.total);
    } catch (err) {
      onBanner?.({
        type: 'err',
        text: err instanceof Error ? err.message : '예약 목록을 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, [
    defaultGroupId,
    defaultFacilityId,
    filterGroupId,
    filterFacilityId,
    filterStatus,
    startDate,
    endDate,
    searchQuery,
    page,
    onBanner,
  ]);

  useEffect(() => {
    void loadAllFacilities();
  }, [loadAllFacilities, refreshTrigger]);

  useEffect(() => {
    if (displayMode === 'timeline') {
      void loadTimelineBookings();
    }
  }, [displayMode, loadTimelineBookings, refreshTrigger]);

  useEffect(() => {
    if (displayMode === 'list') {
      void loadBookings();
    }
  }, [displayMode, loadBookings, refreshTrigger]);

  // 타임라인 아이템 계산 (부모 컨텍스트 + 상태 필터 반영)
  const timelineItems = useMemo<AdminFacilityTimelineItem[]>(() => {
    const filteredFacilities = allFacilities.filter((f) => {
      if (defaultFacilityId) {
        return f.id === defaultFacilityId;
      }
      if (defaultGroupId) {
        return f.groupId === defaultGroupId;
      }
      return true;
    });

    const bookingsByFacility = new Map<string, FacilityBookingDto[]>();
    for (const b of timelineBookings) {
      if (
        b.status !== FacilityBookingStatus.APPROVED &&
        b.status !== FacilityBookingStatus.PENDING
      ) {
        continue;
      }
      if (
        timelineStatusFilter === 'APPROVED' &&
        b.status !== FacilityBookingStatus.APPROVED
      ) {
        continue;
      }
      if (
        timelineStatusFilter === 'PENDING' &&
        b.status !== FacilityBookingStatus.PENDING
      ) {
        continue;
      }
      const list = bookingsByFacility.get(b.facilityId) ?? [];
      list.push(b);
      bookingsByFacility.set(b.facilityId, list);
    }

    return filteredFacilities.map((facility) => ({
      facility,
      bookings: bookingsByFacility.get(facility.id) ?? [],
    }));
  }, [
    allFacilities,
    timelineBookings,
    defaultGroupId,
    defaultFacilityId,
    timelineStatusFilter,
  ]);

  const timelineActiveBookingCount = useMemo(
    () => timelineItems.reduce((sum, item) => sum + item.bookings.length, 0),
    [timelineItems],
  );

  const groupMap = useMemo(() => {
    const map = new Map<string, FacilityGroupDto>();
    groups.forEach((g) => map.set(g.id, g));
    return map;
  }, [groups]);

  const groupFilterOptions = useMemo<SelectDropdownOption<string>[]>(
    () => [
      { value: 'ALL', label: '전체 그룹' },
      ...groups.map((g) => ({
        value: g.id,
        label: g.isActive ? g.name : `${g.name} (비활성)`,
      })),
    ],
    [groups],
  );

  const filteredFacilitiesForSelect = useMemo(() => {
    if (filterGroupId === 'ALL') return allFacilities;
    return allFacilities.filter((f) => f.groupId === filterGroupId);
  }, [allFacilities, filterGroupId]);

  const facilityFilterOptions = useMemo<SelectDropdownOption<string>[]>(
    () => [
      { value: 'ALL', label: '전체 시설' },
      ...filteredFacilitiesForSelect.map((f) => ({
        value: f.id,
        label: f.code ? `${f.name} (${f.code})` : f.name,
      })),
    ],
    [filteredFacilitiesForSelect],
  );

  const handleGroupChange = (nextGroupId: string) => {
    setFilterGroupId(nextGroupId);
    if (nextGroupId !== 'ALL' && filterFacilityId !== 'ALL') {
      const stillMatches = allFacilities.some(
        (f) => f.id === filterFacilityId && f.groupId === nextGroupId,
      );
      if (!stillMatches) {
        setFilterFacilityId('ALL');
      }
    }
    setPage(1);
  };

  const hasActiveFilters =
    (!defaultGroupId && !defaultFacilityId && filterGroupId !== 'ALL') ||
    (!defaultFacilityId && filterFacilityId !== 'ALL') ||
    filterStatus !== 'ALL' ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    Boolean(searchQuery.trim());

  const handleResetFilters = () => {
    setFilterGroupId(defaultGroupId || 'ALL');
    setFilterFacilityId(defaultFacilityId || 'ALL');
    setFilterStatus('ALL');
    setStartDate('');
    setEndDate('');
    setSearchQuery('');
    setPage(1);
  };

  const handleCopyBookings = async () => {
    const header = ['예약일시', '시설', '그룹', '예약제목', '신청자', '부서', '상태'].join('\t');
    const rows = bookings.map((b) =>
      [
        formatDateTimeRange(b.startAt, b.endAt),
        b.facilityName,
        b.groupName || (b.groupId ? groupMap.get(b.groupId)?.name : null) || '-',
        b.title,
        b.requesterName,
        b.requesterDepartment || '-',
        BOOKING_STATUS_META[b.status]?.label ?? b.status,
      ].join('\t'),
    );
    try {
      await navigator.clipboard.writeText([header, ...rows].join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onBanner?.({ type: 'err', text: '클립보드 복사에 실패했습니다.' });
    }
  };

  const handleExportCsv = () => {
    const escapeCsv = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = ['예약일시', '시설', '그룹', '예약제목', '신청자', '부서', '상태', '비고/사유'];
    const rows = bookings.map((b) => [
      formatDateTimeRange(b.startAt, b.endAt),
      b.facilityName,
      b.groupName || (b.groupId ? groupMap.get(b.groupId)?.name : '') || '-',
      b.title,
      b.requesterName,
      b.requesterDepartment || '',
      BOOKING_STATUS_META[b.status]?.label ?? b.status,
      b.cancelReason || b.rejectReason || '',
    ]);
    const csv = [header, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `facility_bookings_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleActionCompleted = (
    updated: FacilityBookingDto,
    mode: BookingActionModalMode,
  ) => {
    setBookings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    setTimelineBookings((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    setHistoryBooking((prev) => (prev?.id === updated.id ? updated : prev));

    const actionText =
      mode === 'cancel'
        ? '직권 취소'
        : mode === 'reject'
          ? '반려'
          : '승인';
    onBanner?.({
      type: 'ok',
      text: `"${updated.title}" 예약이 ${actionText} 처리되었습니다.`,
    });
  };

  const totalPages = Math.max(1, Math.ceil(totalBookings / pageSize));

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      {/* 상단 뷰 전환 바 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-xl border border-black/[0.08] bg-[#f5f5f7] p-0.5">
          <button
            type="button"
            onClick={() => setDisplayMode('timeline')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              displayMode === 'timeline'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <CalendarRange className="h-3.5 w-3.5" />
            타임라인
          </button>
          <button
            type="button"
            onClick={() => setDisplayMode('list')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              displayMode === 'list'
                ? 'bg-white text-[#1d1d1f] shadow-xs'
                : 'text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            목록
          </button>
        </div>

        {displayMode === 'timeline' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-black/[0.08] bg-white p-0.5 text-[11px]">
              {(
                [
                  { key: 'ACTIVE', label: '전체 (확정+대기)' },
                  { key: 'PENDING', label: '승인대기만' },
                  { key: 'APPROVED', label: '확정만' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTimelineStatusFilter(opt.key)}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    timelineStatusFilter === opt.key
                      ? 'bg-[#0071e3]/12 text-[#0071e3] font-semibold'
                      : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <span className="text-[11px] text-[#6e6e73]">
              시설 <strong className="text-[#1d1d1f]">{timelineItems.length}</strong>개 · 예약{' '}
              <strong className="text-[#1d1d1f]">{timelineActiveBookingCount}</strong>건
            </span>

            <button
              type="button"
              onClick={() => void loadTimelineBookings()}
              disabled={timelineLoading}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#424245] hover:bg-black/[0.03] disabled:opacity-50 transition"
              title="타임라인 새로고침"
            >
              <RefreshCw
                className={`h-3 w-3 ${timelineLoading ? 'animate-spin' : ''}`}
              />
              새로고침
            </button>
          </div>
        )}
      </div>

      {displayMode === 'timeline' ? (
        /* ==================== 타임라인 뷰 ==================== */
        <div className="flex flex-1 min-h-[500px] overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
          <AdminFacilityTimelineGrid
            items={timelineItems}
            selectedDate={timelineDate}
            onDateChange={setTimelineDate}
            viewMode={timelineViewMode}
            onViewModeChange={setTimelineViewMode}
            loading={timelineLoading}
            error={timelineError}
            onSelectBooking={(booking) => setHistoryBooking(booking)}
          />
        </div>
      ) : (
        /* ==================== 목록 뷰 ==================== */
        <>
          {/* 필터 바 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/[0.08] bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {!defaultGroupId && !defaultFacilityId && (
                <div className="w-40">
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={filterGroupId}
                    onChange={handleGroupChange}
                    options={groupFilterOptions}
                    headerLabel="그룹 필터"
                  />
                </div>
              )}

              {!defaultFacilityId && (
                <div className="w-44">
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={filterFacilityId}
                    onChange={(v) => {
                      setFilterFacilityId(v);
                      setPage(1);
                    }}
                    options={facilityFilterOptions}
                    headerLabel="시설 필터"
                  />
                </div>
              )}

              <div className="w-32">
                <SelectDropdown
                  size="sm"
                  fullWidth
                  value={filterStatus}
                  onChange={(v) => {
                    setFilterStatus(v);
                    setPage(1);
                  }}
                  options={BOOKING_STATUS_OPTIONS}
                  headerLabel="예약 상태"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <div className="w-[148px]">
                  <DatePicker
                    size="sm"
                    allowClear
                    placeholder="시작일"
                    value={startDate}
                    maxDate={endDate || undefined}
                    onChange={(v) => {
                      setStartDate(v);
                      setPage(1);
                    }}
                  />
                </div>
                <span className="text-[11px] text-[#86868b]">~</span>
                <div className="w-[148px]">
                  <DatePicker
                    size="sm"
                    allowClear
                    placeholder="종료일"
                    value={endDate}
                    minDate={startDate || undefined}
                    onChange={(v) => {
                      setEndDate(v);
                      setPage(1);
                    }}
                  />
                </div>
              </div>

              <div className="w-52">
                <SearchInput
                  size="sm"
                  value={searchQuery}
                  onChange={(v) => {
                    setSearchQuery(v);
                    setPage(1);
                  }}
                  placeholder="예약 제목, 시설, 신청자..."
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

            <TableUtilityButtons
              onCopy={() => void handleCopyBookings()}
              onExcel={handleExportCsv}
              copied={copied}
              disabled={bookings.length === 0}
            />
          </div>

          {/* 예약 목록 테이블 */}
          <div className="overflow-x-auto rounded-2xl border border-black/[0.08] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-black/[0.06] bg-[#f5f5f7]/70 text-[11px] font-semibold text-[#6e6e73]">
                <tr>
                  <th className="w-52 px-4 py-3">예약 일시</th>
                  <th className="w-48 px-4 py-3">시설 / 그룹</th>
                  <th className="px-4 py-3">예약 제목 / 신청자</th>
                  <th className="w-32 px-4 py-3">상태</th>
                  <th className="w-56 px-4 py-3 text-right">관리자 액션</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05]">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-[#86868b]">
                      전체 예약 현황을 불러오는 중...
                    </td>
                  </tr>
                ) : bookings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-[#86868b]">
                      조건에 해당하는 예약 내역이 없습니다.
                    </td>
                  </tr>
                ) : (
                  bookings.map((b) => {
                    const statusMeta = BOOKING_STATUS_META[b.status];
                    const group = b.groupId ? groupMap.get(b.groupId) : null;
                    const groupName = b.groupName || group?.name || null;
                    const isRecurring = Boolean(b.recurrenceGroupId || b.recurrenceRule);
                    const canApproveOrReject = b.status === FacilityBookingStatus.PENDING;
                    const canForceCancel =
                      b.status === FacilityBookingStatus.PENDING ||
                      b.status === FacilityBookingStatus.APPROVED;

                    return (
                      <tr
                        key={b.id}
                        onClick={() => setHistoryBooking(b)}
                        className="cursor-pointer transition hover:bg-black/[0.015]"
                      >
                        <td className="px-4 py-3 align-top">
                          <div className="font-mono text-[11px] font-medium text-[#1d1d1f]">
                            {formatDateTimeRange(b.startAt, b.endAt)}
                          </div>
                          {isRecurring && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                              <Repeat className="h-2.5 w-2.5" />
                              반복 예약
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="flex items-center gap-1.5 font-semibold text-[#1d1d1f]">
                            <Building2 className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
                            <span className="truncate">{b.facilityName}</span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6e6e73]">
                            {groupName && (
                              <span className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]">
                                {groupName}
                              </span>
                            )}
                            {b.facilityLocation && (
                              <span className="inline-flex items-center gap-0.5 truncate text-[#86868b]">
                                <MapPin className="h-3 w-3 shrink-0" />
                                {b.facilityLocation}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="font-semibold text-[#1d1d1f]">{b.title}</div>
                          <div className="mt-0.5 text-[11px] text-[#6e6e73]">
                            {b.requesterName}
                            {b.requesterDepartment ? ` · ${b.requesterDepartment}` : ''}
                          </div>
                          {(b.rejectReason || b.cancelReason) && (
                            <div className="mt-1 max-w-md truncate text-[11px] text-[#86868b]">
                              사유: {b.rejectReason || b.cancelReason}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 align-top">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                        </td>

                        <td
                          className="px-4 py-3 text-right align-top"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex flex-wrap items-center justify-end gap-1">
                            {canApproveOrReject && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActionModal({ open: true, mode: 'approve', booking: b })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 transition hover:bg-emerald-100"
                                  title="예약 승인"
                                >
                                  <Check className="h-3 w-3" />
                                  승인
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActionModal({ open: true, mode: 'reject', booking: b })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 transition hover:bg-rose-100"
                                  title="예약 반려"
                                >
                                  <X className="h-3 w-3" />
                                  반려
                                </button>
                              </>
                            )}

                            {canForceCancel && (
                              <button
                                type="button"
                                onClick={() =>
                                  setActionModal({ open: true, mode: 'cancel', booking: b })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-600 transition hover:bg-rose-50"
                                title="관리자 직권 취소"
                              >
                                <Ban className="h-3 w-3" />
                                직권 취소
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setHistoryBooking(b)}
                              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2 py-1 text-[11px] font-medium text-[#424245] transition hover:bg-black/[0.04]"
                              title="상세 및 감사 이력 보기"
                            >
                              <History className="h-3 w-3" />
                              상세/이력
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 페이지네이션 */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#6e6e73]">
              <span>
                전체 {totalBookings}건 중 {(page - 1) * pageSize + 1}-
                {Math.min(page * pageSize, totalBookings)}건 표시
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-black/[0.08] bg-white px-3 py-1.5 font-medium hover:bg-black/[0.03] disabled:opacity-40"
                >
                  이전
                </button>
                <span className="px-2 font-medium text-[#1d1d1f]">
                  {page} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-black/[0.08] bg-white px-3 py-1.5 font-medium hover:bg-black/[0.03] disabled:opacity-40"
                >
                  다음
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* 예약 상세 & 감사 이력 모달 */}
      <BookingHistoryModal
        open={Boolean(historyBooking)}
        booking={historyBooking}
        onClose={() => setHistoryBooking(null)}
        onAction={(targetBooking, mode) =>
          setActionModal({ open: true, mode, booking: targetBooking })
        }
      />

      {/* 관리자 직권 취소 / 승인·반려 모달 */}
      <BookingForceCancelModal
        open={actionModal.open}
        mode={actionModal.mode}
        booking={actionModal.booking}
        onClose={() =>
          setActionModal((prev) => ({ ...prev, open: false, booking: null }))
        }
        onCompleted={handleActionCompleted}
      />
    </div>
  );
};
