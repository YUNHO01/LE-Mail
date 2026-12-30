'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckSquare,
  Filter,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import type {
  LeaveAdjustmentDto,
  LeaveAnnualGrantLogDto,
  LeaveCompGrantDto,
  LeaveUsageDto,
  UserLeaveBalanceDto,
  UserLeaveGrantHistoryDto,
} from '@lemail/shared-types';
import { useAuth } from '../../contexts/AuthContext';
import { leaveApi } from '../../lib/leaveApi';
import {
  SelectDropdown,
  type SelectDropdownOption,
} from '../../components/common/SelectDropdown';

function formatDaysHours(minutes: number, dailyMinutes: number) {
  const d = dailyMinutes > 0 ? dailyMinutes : 480;
  const days = Math.round((minutes / d) * 100) / 100;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${days}일 (${hours}h)`;
}

function formatTs(iso?: string | null) {
  if (!iso) return '-';
  return iso.slice(0, 16).replace('T', ' ');
}

type QuickFilterValue =
  | 'ALL'
  | 'ANNUAL'
  | 'COMPENSATORY'
  | 'PAID'
  | 'UNPAID'
  | 'CONFIRMED'
  | 'RESERVED'
  | 'CANCELLED';

const FILTER_OPTIONS: SelectDropdownOption<QuickFilterValue>[] = [
  { value: 'ALL', label: '전체' },
  { value: 'ANNUAL', label: '연차 차감' },
  { value: 'COMPENSATORY', label: '대체휴가 차감' },
  { value: 'PAID', label: '유급' },
  { value: 'UNPAID', label: '무급' },
  { value: 'CONFIRMED', label: '확정' },
  { value: 'RESERVED', label: '예약' },
  { value: 'CANCELLED', label: '취소됨' },
];

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  CONFIRMED: { label: '확정', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  RESERVED: { label: '예약', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  CANCELLED: { label: '취소됨', cls: 'bg-slate-100 text-slate-500 border-slate-200 line-through' },
};

type GrantListItem =
  | { kind: 'ANNUAL_LOG'; id: string; createdAt: string; data: LeaveAnnualGrantLogDto }
  | { kind: 'ADJUSTMENT'; id: string; createdAt: string; data: LeaveAdjustmentDto }
  | { kind: 'COMP_GRANT'; id: string; createdAt: string; data: LeaveCompGrantDto };

export default function DeskLeavePage() {
  const { user } = useAuth();
  const currentYear = new Date().getFullYear();

  const [year, setYear] = useState<number>(currentYear);
  const [listTab, setListTab] = useState<'USAGES' | 'GRANTS'>('USAGES');
  const [quickFilter, setQuickFilter] = useState<QuickFilterValue>('ALL');
  const [search, setSearch] = useState<string>('');

  const [balance, setBalance] = useState<UserLeaveBalanceDto | null>(null);
  const [usages, setUsages] = useState<LeaveUsageDto[]>([]);
  const [grantHistory, setGrantHistory] = useState<UserLeaveGrantHistoryDto | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const yearOptions: SelectDropdownOption<string>[] = useMemo(
    () =>
      [currentYear - 1, currentYear, currentYear + 1].map((y) => ({
        value: String(y),
        label: `${y}년`,
      })),
    [currentYear],
  );

  const loadData = useCallback(
    async (silent = false) => {
      if (!user?.id) return;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);
      try {
        const payType =
          quickFilter === 'PAID' || quickFilter === 'UNPAID' ? quickFilter : undefined;
        const deductPool =
          quickFilter === 'ANNUAL' || quickFilter === 'COMPENSATORY'
            ? quickFilter
            : undefined;
        const status =
          quickFilter === 'CONFIRMED' ||
          quickFilter === 'RESERVED' ||
          quickFilter === 'CANCELLED'
            ? quickFilter
            : undefined;

        const [bal, list, grants] = await Promise.all([
          leaveApi.getMyBalance(user.id, year),
          leaveApi.listMyUsages({
            year,
            payType,
            deductPool,
            status,
          }),
          leaveApi.getMyGrantHistory(user.id, year),
        ]);
        setBalance(bal);
        setUsages(list);
        setGrantHistory(grants);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : '연차 정보를 불러오지 못했습니다.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id, year, quickFilter],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredUsages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return usages;
    return usages.filter((u) => {
      const typeName = (u.leaveTypeName || u.leaveTypeId || '').toLowerCase();
      const reason = (u.reason || '').toLowerCase();
      return typeName.includes(q) || reason.includes(q);
    });
  }, [usages, search]);

  const grantItems: GrantListItem[] = useMemo(() => {
    if (!grantHistory) return [];
    const combined: GrantListItem[] = [
      ...grantHistory.annualGrantLogs.map((data) => ({
        kind: 'ANNUAL_LOG' as const,
        id: `log:${data.id}`,
        createdAt: data.createdAt,
        data,
      })),
      ...grantHistory.adjustments.map((data) => ({
        kind: 'ADJUSTMENT' as const,
        id: `adj:${data.id}`,
        createdAt: data.createdAt,
        data,
      })),
      ...grantHistory.compGrants.map((data) => ({
        kind: 'COMP_GRANT' as const,
        id: `comp:${data.id}`,
        createdAt: data.createdAt,
        data,
      })),
    ];
    combined.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const q = search.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter((item) => {
      if (item.kind === 'ANNUAL_LOG') {
        return (
          '연차 일괄생성 배치 월차'.includes(q) ||
          (item.data.actorName || '').toLowerCase().includes(q)
        );
      }
      if (item.kind === 'ADJUSTMENT') {
        return (
          '연차 조정'.includes(q) ||
          item.data.reason.toLowerCase().includes(q)
        );
      }
      return (
        '대체휴가 부여'.includes(q) ||
        item.data.reason.toLowerCase().includes(q)
      );
    });
  }, [grantHistory, search]);

  const selectedUsage = useMemo(() => {
    if (listTab !== 'USAGES') return null;
    return (
      filteredUsages.find((u) => `usage:${u.id}` === selectedKey) ||
      filteredUsages[0] ||
      null
    );
  }, [listTab, filteredUsages, selectedKey]);

  const selectedGrant = useMemo(() => {
    if (listTab !== 'GRANTS') return null;
    return (
      grantItems.find((g) => g.id === selectedKey) ||
      grantItems[0] ||
      null
    );
  }, [listTab, grantItems, selectedKey]);

  const dailyMins = balance?.dailyWorkMinutes || 480;

  const statRows = [
    {
      key: 'annual-rem',
      label: '연차 잔여',
      sub: balance
        ? `부여 ${formatDaysHours(balance.annual.grantedMinutes, dailyMins)}`
        : '',
      value: balance ? formatDaysHours(balance.annual.remainingMinutes, dailyMins) : '-',
      dot: 'bg-[#0071e3]',
      text: 'text-[#0071e3]',
    },
    {
      key: 'annual-used',
      label: '연차 사용',
      sub: balance
        ? `예약 ${formatDaysHours(balance.annual.reservedMinutes, dailyMins)}`
        : '',
      value: balance ? formatDaysHours(balance.annual.usedMinutes, dailyMins) : '-',
      dot: 'bg-slate-400',
      text: 'text-[#1d1d1f]',
    },
    {
      key: 'comp-rem',
      label: '대체 잔여',
      sub: balance
        ? `부여 ${formatDaysHours(balance.compensatory.grantedMinutes, dailyMins)}`
        : '',
      value: balance
        ? formatDaysHours(balance.compensatory.remainingMinutes, dailyMins)
        : '-',
      dot: 'bg-teal-600',
      text: 'text-teal-700',
    },
    {
      key: 'comp-used',
      label: '대체 사용',
      sub:
        balance && balance.compensatory.reservedMinutes > 0
          ? `예약 ${formatDaysHours(balance.compensatory.reservedMinutes, dailyMins)}`
          : '',
      value: balance
        ? formatDaysHours(balance.compensatory.usedMinutes, dailyMins)
        : '-',
      dot: 'bg-teal-400',
      text: 'text-[#1d1d1f]',
    },
    {
      key: 'paid-used',
      label: '유급',
      sub: '',
      value: balance ? formatDaysHours(balance.paidUsedMinutes, dailyMins) : '-',
      dot: 'bg-emerald-500',
      text: 'text-emerald-700',
    },
    {
      key: 'unpaid-used',
      label: '무급',
      sub: '',
      value: balance ? formatDaysHours(balance.unpaidUsedMinutes, dailyMins) : '-',
      dot: 'bg-amber-500',
      text: 'text-amber-700',
    },
  ];

  const activeCount =
    listTab === 'USAGES' ? filteredUsages.length : grantItems.length;

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 (kanban/page.tsx 동일 규격) */}
      <section
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] bg-white`}
      >
        {/* 상단 타이틀 & 액션 */}
        <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">
              연차 현황
            </h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              {balance?.userName ? `${balance.userName} · ` : ''}
              사용 {filteredUsages.length}건 · 부여·조정 {grantItems.length}건
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-24">
              <SelectDropdown
                size="sm"
                fullWidth
                options={yearOptions}
                value={String(year)}
                onChange={(v) => setYear(Number(v))}
              />
            </div>
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing || loading}
              title="새로고침"
              aria-label="새로고침"
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${
                  refreshing || loading ? 'animate-spin text-[#0071e3]' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {/* 통계 카드 (좌측 패널 1줄형 배치, 읽기 전용) */}
        <div className="grid grid-cols-1 gap-1.5 border-b border-black/[0.06] px-3 py-2.5">
          {statRows.map((row) => (
            <div
              key={row.key}
              className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.06] bg-[#f5f5f7]/60 px-3 py-2"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className={`h-2 w-2 shrink-0 rounded-full ${row.dot}`} />
                <span className="text-xs font-semibold text-[#1d1d1f] truncate">
                  {row.label}
                </span>
                {row.sub && (
                  <span className="text-[10px] text-[#86868b] truncate">
                    {row.sub}
                  </span>
                )}
              </span>
              <span className={`shrink-0 text-xs font-bold ${row.text}`}>
                {row.value}
              </span>
            </div>
          ))}
        </div>

        {/* 사용 이력 / 부여·조정 이력 탭 */}
        <div className="grid grid-cols-2 gap-1 border-b border-black/[0.06] px-3.5 py-2">
          <button
            type="button"
            onClick={() => {
              setListTab('USAGES');
              setSelectedKey(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              listTab === 'USAGES'
                ? 'bg-[#0071e3]/10 text-[#0071e3]'
                : 'text-[#6e6e73] hover:bg-black/[0.04]'
            }`}
          >
            사용 이력 ({filteredUsages.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setListTab('GRANTS');
              setSelectedKey(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-semibold transition ${
              listTab === 'GRANTS'
                ? 'bg-[#0071e3]/10 text-[#0071e3]'
                : 'text-[#6e6e73] hover:bg-black/[0.04]'
            }`}
          >
            부여·조정 이력 ({grantItems.length})
          </button>
        </div>

        {/* 검색 & 필터 바 */}
        <div className="flex items-center gap-2 border-b border-black/[0.06] px-3.5 py-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#86868b]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                listTab === 'USAGES'
                  ? '휴가 유형, 사유 검색...'
                  : '구분, 사유 검색...'
              }
              className="w-full rounded-lg border border-black/[0.08] bg-[#f5f5f7]/60 py-1.5 pl-8 pr-2.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none"
            />
          </div>
          {listTab === 'USAGES' && (
            <div className="shrink-0">
              <SelectDropdown
                size="sm"
                triggerIcon={<Filter className="h-3.5 w-3.5 text-[#86868b]" />}
                value={quickFilter}
                onChange={(v) => setQuickFilter(v as QuickFilterValue)}
                align="right"
                options={FILTER_OPTIONS}
              />
            </div>
          )}
        </div>

        {/* 스크롤 목록 */}
        <div className="flex-1 overflow-y-auto divide-y divide-black/[0.05]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#86868b]">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
              <span>불러오는 중...</span>
            </div>
          ) : errorMsg ? (
            <div className="m-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            </div>
          ) : listTab === 'USAGES' ? (
            filteredUsages.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-[#86868b]">
                표시할 휴가 사용 이력이 없습니다.
              </div>
            ) : (
              filteredUsages.map((u) => {
                const selected = selectedUsage?.id === u.id;
                const badge = STATUS_BADGE[u.status] || STATUS_BADGE.CONFIRMED;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setSelectedKey(`usage:${u.id}`);
                      setMobileDetailOpen(true);
                    }}
                    className={`w-full px-4 py-3 text-left transition ${
                      selected
                        ? 'bg-[#007aff]/[0.07]'
                        : 'bg-white hover:bg-black/[0.02]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[#1d1d1f]">
                        {u.leaveTypeName || u.leaveTypeId}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#6e6e73]">
                      <span className="font-mono">
                        {u.startDate} ~ {u.endDate}
                      </span>
                      <span className="font-semibold text-[#1d1d1f]">
                        {formatDaysHours(u.minutes, dailyMins)}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                      <span
                        className={`rounded px-1.5 py-0.5 font-medium ${
                          u.payType === 'PAID'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {u.payType === 'PAID' ? '유급' : '무급'}
                      </span>
                      <span className="rounded bg-black/[0.05] px-1.5 py-0.5 text-[#6e6e73]">
                        {u.deductPool === 'ANNUAL'
                          ? '연차'
                          : u.deductPool === 'COMPENSATORY'
                            ? '대체휴가'
                            : '미차감'}
                      </span>
                      {u.reason && (
                        <span className="truncate text-[#86868b]">{u.reason}</span>
                      )}
                    </div>
                  </button>
                );
              })
            )
          ) : grantItems.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              표시할 부여·조정 이력이 없습니다.
            </div>
          ) : (
            grantItems.map((item) => {
              const selected = selectedGrant?.id === item.id;
              const title =
                item.kind === 'ANNUAL_LOG'
                  ? item.data.source === 'BATCH_FISCAL'
                    ? '회계연도 배치 연차 부여'
                    : item.data.source === 'BATCH_MONTHLY'
                      ? '월차 자동발생'
                      : '연차 일괄 생성'
                  : item.kind === 'ADJUSTMENT'
                    ? '연차 수동·일괄 조정'
                    : '대체휴가 부여';
              const amountText =
                item.kind === 'ANNUAL_LOG'
                  ? `+${formatDaysHours(item.data.grantedMinutes, dailyMins)}`
                  : item.kind === 'ADJUSTMENT'
                    ? `${item.data.deltaMinutes >= 0 ? '+' : ''}${formatDaysHours(
                        item.data.deltaMinutes,
                        dailyMins,
                      )}`
                    : `+${formatDaysHours(item.data.grantedMinutes, dailyMins)}`;
              const amountCls =
                item.kind === 'ADJUSTMENT' && item.data.deltaMinutes < 0
                  ? 'text-rose-600'
                  : item.kind === 'COMP_GRANT'
                    ? 'text-teal-700'
                    : 'text-[#0071e3]';

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedKey(item.id);
                    setMobileDetailOpen(true);
                  }}
                  className={`w-full px-4 py-3 text-left transition ${
                    selected
                      ? 'bg-[#007aff]/[0.07]'
                      : 'bg-white hover:bg-black/[0.02]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[#1d1d1f]">
                      {title}
                    </span>
                    <span className={`shrink-0 text-xs font-bold ${amountCls}`}>
                      {amountText}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#6e6e73]">
                    <span className="truncate">
                      {item.kind === 'ANNUAL_LOG'
                        ? `${item.data.periodStart} ~ ${item.data.periodEnd}`
                        : item.data.reason}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#86868b]">
                      {formatTs(item.createdAt)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* 좌측 하단 상태 바 */}
        <div className="flex items-center justify-between border-t border-black/[0.06] px-3.5 py-2 text-[11px] text-[#86868b]">
          <span>
            {activeCount > 0 ? `1-${activeCount} / ${activeCount}건` : '0건'}
          </span>
          <span>{year}년도 기준</span>
        </div>
      </section>

      {/* 우측 상세 패널 (MyBookingDetailPane 규격: 상단 바 + 제목 + 2열 그룹핑 카드 + 사유/메모 + 변경 이력) */}
      <section
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 h-full flex-col overflow-hidden bg-white`}
      >
        {selectedUsage ? (
          <>
            {/* 상단 컨텍스트 헤더 바 */}
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] px-5">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] md:hidden"
                  aria-label="목록으로 돌아가기"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0071e3]" />
                <span className="truncate text-xs font-semibold text-[#1d1d1f]">
                  {selectedUsage.leaveTypeName || selectedUsage.leaveTypeId}
                </span>
                <span className="hidden sm:inline truncate text-[11px] text-[#86868b]">
                  · {selectedUsage.payType === 'PAID' ? '유급' : '무급'}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                    (STATUS_BADGE[selectedUsage.status] || STATUS_BADGE.CONFIRMED).cls
                  }`}
                >
                  {(STATUS_BADGE[selectedUsage.status] || STATUS_BADGE.CONFIRMED).label}
                </span>
              </div>
            </div>

            {/* 본문 + 이력 스크롤 영역 */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              <div className="border-b border-black/[0.07] pb-4">
                <h2 className="text-lg font-bold text-[#1d1d1f] leading-snug">
                  {selectedUsage.leaveTypeName || selectedUsage.leaveTypeId} (
                  {formatDaysHours(selectedUsage.minutes, dailyMins)})
                </h2>
              </div>

              {/* 2-Column 그룹핑 정보 카드 */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    휴가 · 기간 정보
                  </div>
                  <div className="divide-y divide-black/[0.05] text-xs">
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">사용 기간</span>
                      <span className="font-mono font-medium text-[#1d1d1f]">
                        {selectedUsage.startDate} ~ {selectedUsage.endDate}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">실차감 사용량</span>
                      <span className="font-semibold text-[#1d1d1f]">
                        {formatDaysHours(selectedUsage.minutes, dailyMins)} ({selectedUsage.minutes}분)
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">유급 / 차감풀</span>
                      <span className="font-medium text-[#1d1d1f]">
                        {selectedUsage.payType === 'PAID' ? '유급' : '무급'} ·{' '}
                        {selectedUsage.deductPool === 'ANNUAL'
                          ? '연차 차감'
                          : selectedUsage.deductPool === 'COMPENSATORY'
                            ? '대체휴가 차감'
                            : '미차감'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    등록 · 처리 정보
                  </div>
                  <div className="divide-y divide-black/[0.05] text-xs">
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">등록 출처</span>
                      <span className="font-medium text-[#1d1d1f]">
                        {selectedUsage.sourceType === 'APPROVAL'
                          ? '전자결재'
                          : selectedUsage.sourceType === 'EXTERNAL'
                            ? '외부연동'
                            : '관리자등록'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">처리 상태</span>
                      <span className="font-medium text-[#1d1d1f]">
                        {(STATUS_BADGE[selectedUsage.status] || STATUS_BADGE.CONFIRMED).label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">확정 일시</span>
                      <span className="font-mono text-[#1d1d1f]">
                        {formatTs(selectedUsage.confirmedAt)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 하단 전체 너비 사유·메모 카드 */}
              <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                  사유 · 메모
                </div>
                <div className="divide-y divide-black/[0.05] text-xs">
                  <div className="flex items-start justify-between gap-4 px-5 py-3">
                    <span className="shrink-0 text-[#86868b]">신청 사유</span>
                    <span className="text-right text-[#1d1d1f]">
                      {selectedUsage.reason || '등록된 사유가 없습니다.'}
                    </span>
                  </div>
                  {selectedUsage.cancelReason && (
                    <div className="flex items-start justify-between gap-4 px-5 py-3">
                      <span className="shrink-0 text-rose-700">취소 사유</span>
                      <span className="text-right text-rose-700">
                        {selectedUsage.cancelReason}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : selectedGrant ? (
          <>
            {/* 상단 컨텍스트 헤더 바 (부여·조정 이력) */}
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] px-5">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] md:hidden"
                  aria-label="목록으로 돌아가기"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0071e3]" />
                <span className="truncate text-xs font-semibold text-[#1d1d1f]">
                  {selectedGrant.kind === 'ANNUAL_LOG'
                    ? '연차 부여'
                    : selectedGrant.kind === 'ADJUSTMENT'
                      ? '연차 조정'
                      : '대체휴가 부여'}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              <div className="border-b border-black/[0.07] pb-4">
                <h2 className="text-lg font-bold text-[#1d1d1f] leading-snug">
                  {selectedGrant.kind === 'ANNUAL_LOG'
                    ? selectedGrant.data.source === 'BATCH_FISCAL'
                      ? '회계연도 배치 연차 부여'
                      : selectedGrant.data.source === 'BATCH_MONTHLY'
                        ? '1년 미만 월차 자동발생'
                        : '연차 일괄 생성'
                    : selectedGrant.kind === 'ADJUSTMENT'
                      ? '연차 수동·일괄 조정'
                      : '대체휴가(보상휴가) 부여'}
                </h2>
              </div>

              {/* 2-Column 그룹핑 정보 카드 */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    부여 · 기간 정보
                  </div>
                  <div className="divide-y divide-black/[0.05] text-xs">
                    {selectedGrant.kind === 'ANNUAL_LOG' ? (
                      <>
                        <div className="flex items-center justify-between px-5 py-3">
                          <span className="text-[#86868b]">적용 기간</span>
                          <span className="font-mono font-medium text-[#1d1d1f]">
                            {selectedGrant.data.periodStart} ~ {selectedGrant.data.periodEnd}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-5 py-3">
                          <span className="text-[#86868b]">총 부여량</span>
                          <span className="font-semibold text-[#0071e3]">
                            +{formatDaysHours(selectedGrant.data.grantedMinutes, dailyMins)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-5 py-3">
                          <span className="text-[#86868b]">세부 구성</span>
                          <span className="font-medium text-[#1d1d1f]">
                            기본 {formatDaysHours(selectedGrant.data.baseMinutes, dailyMins)} ·
                            월차 {formatDaysHours(selectedGrant.data.monthlyMinutes, dailyMins)} ·
                            이월 {formatDaysHours(selectedGrant.data.carryOverMinutes, dailyMins)}
                          </span>
                        </div>
                      </>
                    ) : selectedGrant.kind === 'ADJUSTMENT' ? (
                      <>
                        <div className="flex items-center justify-between px-5 py-3">
                          <span className="text-[#86868b]">적용 연도</span>
                          <span className="font-medium text-[#1d1d1f]">
                            {selectedGrant.data.leaveYear}년도
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-5 py-3">
                          <span className="text-[#86868b]">조정 시간</span>
                          <span
                            className={`font-semibold ${
                              selectedGrant.data.deltaMinutes >= 0
                                ? 'text-[#0071e3]'
                                : 'text-rose-600'
                            }`}
                          >
                            {selectedGrant.data.deltaMinutes >= 0 ? '+' : ''}
                            {formatDaysHours(selectedGrant.data.deltaMinutes, dailyMins)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between px-5 py-3">
                          <span className="text-[#86868b]">근무일</span>
                          <span className="font-mono font-medium text-[#1d1d1f]">
                            {selectedGrant.data.workDate}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-5 py-3">
                          <span className="text-[#86868b]">부여 / 잔여</span>
                          <span className="font-semibold text-teal-700">
                            +{formatDaysHours(selectedGrant.data.grantedMinutes, dailyMins)} (잔여{' '}
                            {formatDaysHours(selectedGrant.data.remainingMinutes, dailyMins)})
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                  <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                    처리 · 이력 정보
                  </div>
                  <div className="divide-y divide-black/[0.05] text-xs">
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">처리 구분</span>
                      <span className="font-medium text-[#1d1d1f]">
                        {selectedGrant.kind === 'ANNUAL_LOG'
                          ? selectedGrant.data.action === 'OVERWRITTEN'
                            ? '재계산(덮어쓰기)'
                            : selectedGrant.data.action === 'MONTHLY_ACCRUED'
                              ? '월차 자동발생'
                              : '신규 일괄생성'
                          : selectedGrant.kind === 'ADJUSTMENT'
                            ? '관리자 수동·일괄 조정'
                            : `${selectedGrant.data.multiplier}x 보상 부여`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">처리 일시</span>
                      <span className="font-mono text-[#1d1d1f]">
                        {formatTs(selectedGrant.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <span className="text-[#86868b]">
                        {selectedGrant.kind === 'COMP_GRANT' ? '만료일' : '처리자'}
                      </span>
                      <span className="font-medium text-[#1d1d1f]">
                        {selectedGrant.kind === 'ANNUAL_LOG'
                          ? selectedGrant.data.actorName || '시스템 배치'
                          : selectedGrant.kind === 'COMP_GRANT'
                            ? selectedGrant.data.expiresAt || '무기한'
                            : '관리자'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 하단 전체 너비 설명 카드 */}
              <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] overflow-hidden">
                <div className="px-5 py-2.5 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                  사유 · 설명
                </div>
                <div className="px-5 py-3 text-xs text-[#1d1d1f]">
                  {selectedGrant.kind === 'ANNUAL_LOG'
                    ? `${selectedGrant.data.leaveYear}년도 회계연도 기준 연차 자동 산정 결과가 반영되었습니다.`
                    : selectedGrant.data.reason}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <CheckSquare className="mb-3 h-9 w-9 stroke-1 text-black/20" />
            <p className="text-xs font-semibold text-[#6e6e73]">
              선택된 연차 이력이 없습니다
            </p>
            <p className="mt-1 text-[11px] text-[#86868b]">
              목록에서 이력을 선택하면 이곳에 상세 정보가 표시됩니다.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
