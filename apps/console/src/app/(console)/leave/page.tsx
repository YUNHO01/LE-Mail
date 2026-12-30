'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  BatchLeaveAdjustMode,
  BatchLeaveAdjustResultDto,
  CompWorkType,
  DepartmentDto,
  LeaveTypeDto,
  LeaveUsageDto,
  LeaveUsagePreviewResponseDto,
  UserLeaveBalanceDto,
  UserLeaveGrantHistoryDto,
} from '@lemail/shared-types';
import {
  adminLeaveApi,
  orgApi,
  type AnnualGrantPreviewItemDto,
} from '@/lib/api';
import {
  DatePicker,
  PageHeader,
  SearchInput,
  SelectDropdown,
  TableUtilityButtons,
  ToggleSwitch,
} from '@/components/common';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { DepartmentTreePanel } from '@/components/org/DepartmentTreePanel';

function formatDaysHours(minutes: number, dailyMinutes: number) {
  const d = dailyMinutes > 0 ? dailyMinutes : 480;
  const days = Math.round((minutes / d) * 100) / 100;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${days}일 (${hours}h)`;
}

export default function AdminLeavePage() {
  const currentYear = new Date().getFullYear();
  const pageSize = 10;
  const [year, setYear] = useState<number>(currentYear);
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null);
  const [selectedDeptName, setSelectedDeptName] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalBalances, setTotalBalances] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [copied, setCopied] = useState(false);

  const [balances, setBalances] = useState<UserLeaveBalanceDto[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // 사용자별 사용 내역 팝업 상태
  const [detailUser, setDetailUser] = useState<UserLeaveBalanceDto | null>(null);
  const [detailYear, setDetailYear] = useState<number>(currentYear);
  const [detailTab, setDetailTab] = useState<'USAGES' | 'GRANTS'>('USAGES');
  const [detailPayFilter, setDetailPayFilter] = useState('');
  const [detailPoolFilter, setDetailPoolFilter] = useState('');
  const [detailStatusFilter, setDetailStatusFilter] = useState('');
  const [detailUsages, setDetailUsages] = useState<LeaveUsageDto[]>([]);
  const [detailGrantHistory, setDetailGrantHistory] =
    useState<UserLeaveGrantHistoryDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // 모달 1: 연차 일괄 생성
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkPreview, setBulkPreview] = useState<AnnualGrantPreviewItemDto[]>([]);
  const [bulkOverwrite, setBulkOverwrite] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);

  // 모달 2: 사용자별 연차·대체휴가 통합 조정
  const [adjModalOpen, setAdjModalOpen] = useState(false);
  const [adjUser, setAdjUser] = useState<UserLeaveBalanceDto | null>(null);
  const [adjTab, setAdjTab] = useState<'ANNUAL' | 'COMP'>('ANNUAL');
  const [adjSign, setAdjSign] = useState<'ADD' | 'SUB'>('ADD');
  const [adjHours, setAdjHours] = useState<number>(8);
  const [adjReason, setAdjReason] = useState('');
  const [compWorkType, setCompWorkType] = useState<CompWorkType>('OVERTIME');
  const [compWorkDate, setCompWorkDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [compWorkedHours, setCompWorkedHours] = useState<number>(4);
  const [compMultiplier, setCompMultiplier] = useState<number>(1.5);
  const [compGrantedHours, setCompGrantedHours] = useState<number>(6);
  const [compExpiresAt, setCompExpiresAt] = useState('');
  const [compNoExpiry, setCompNoExpiry] = useState(false);
  const [compReason, setCompReason] = useState('');

  // 모달 3: 일괄 조정 (연차·대체휴가 부여/사용)
  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchTargetScope, setBatchTargetScope] = useState<'DEPT' | 'USERS'>('DEPT');
  const [batchDeptId, setBatchDeptId] = useState<string>('');
  const [selectedBatchUsers, setSelectedBatchUsers] = useState<
    Array<{ userId: string; userName: string; departmentName?: string | null }>
  >([]);
  const [batchUserSearch, setBatchUserSearch] = useState('');
  const [batchSearchResults, setBatchSearchResults] = useState<UserLeaveBalanceDto[]>([]);
  const [batchSearching, setBatchSearching] = useState(false);
  const [batchMode, setBatchMode] = useState<BatchLeaveAdjustMode>('ANNUAL_ADJUST');
  const [batchSign, setBatchSign] = useState<'ADD' | 'SUB'>('ADD');
  const [batchHours, setBatchHours] = useState<number>(8);
  const [batchWorkType, setBatchWorkType] = useState<CompWorkType>('OVERTIME');
  const [batchWorkDate, setBatchWorkDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [batchWorkedHours, setBatchWorkedHours] = useState<number>(4);
  const [batchMultiplier, setBatchMultiplier] = useState<number>(1.5);
  const [batchGrantedHours, setBatchGrantedHours] = useState<number>(6);
  const [batchExpiresAt, setBatchExpiresAt] = useState('');
  const [batchNoExpiry, setBatchNoExpiry] = useState(false);
  const [batchLeaveTypeId, setBatchLeaveTypeId] = useState('');
  const [batchStartDate, setBatchStartDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [batchEndDate, setBatchEndDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [batchReason, setBatchReason] = useState('');
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchResult, setBatchResult] = useState<BatchLeaveAdjustResultDto | null>(null);

  // 모달 4: 관리자 사용 등록
  const [usageModalOpen, setUsageModalOpen] = useState(false);
  const [usageUserId, setUsageUserId] = useState('');
  const [usageTypeId, setUsageTypeId] = useState('');
  const [usageStartDate, setUsageStartDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [usageEndDate, setUsageEndDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [usageReason, setUsageReason] = useState('');
  const [usagePreview, setUsagePreview] = useState<LeaveUsagePreviewResponseDto | null>(
    null,
  );

  // 모달 5: 사용 취소
  const [cancelTarget, setCancelTarget] = useState<LeaveUsageDto | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const loadMasterData = useCallback(async () => {
    try {
      const [types, depts] = await Promise.all([
        adminLeaveApi.listTypes({ activeOnly: true }),
        orgApi.getDepartments(),
      ]);
      setLeaveTypes(types);
      setDepartments(depts);
      if (types.length > 0) {
        setUsageTypeId((prev) => prev || types[0].id);
      }
    } catch {
      // 개별 액션 에러 처리
    }
  }, []);

  const loadBalances = useCallback(async () => {
    setLoading(true);
    try {
      const isUnassigned = selectedDeptId === 'unassigned';
      const deptFilter =
        selectedDeptId && !isUnassigned ? selectedDeptId : undefined;
      const res = await adminLeaveApi.listBalances({
        year,
        departmentId: deptFilter,
        unassigned: isUnassigned,
        search: search.trim() || undefined,
        page,
        limit: pageSize,
      });
      setBalances(res.items);
      setTotalBalances(res.total);
      setTotalPages(Math.max(1, res.totalPages));
      if (res.items.length > 0) {
        const firstUserId = res.items[0].userId;
        setUsageUserId((prev) => prev || firstUserId);
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '연차 현황 조회 실패',
      });
    } finally {
      setLoading(false);
    }
  }, [year, selectedDeptId, search, page, pageSize]);

  const loadUserUsages = useCallback(async () => {
    if (!detailUser) return;
    setDetailLoading(true);
    try {
      const [list, grantHist] = await Promise.all([
        adminLeaveApi.listUsages({
          year: detailYear,
          userId: detailUser.userId,
          payType: detailPayFilter || undefined,
          deductPool: detailPoolFilter || undefined,
          status: detailStatusFilter || undefined,
        }),
        adminLeaveApi.getUserGrantHistory(detailUser.userId, detailYear),
      ]);
      setDetailUsages(list);
      setDetailGrantHistory(grantHist);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '이력 조회 실패',
      });
    } finally {
      setDetailLoading(false);
    }
  }, [detailUser, detailYear, detailPayFilter, detailPoolFilter, detailStatusFilter]);

  useEffect(() => {
    loadMasterData();
  }, [loadMasterData]);

  useEffect(() => {
    loadBalances();
  }, [loadBalances]);

  useEffect(() => {
    if (detailUser) {
      loadUserUsages();
    }
  }, [detailUser, loadUserUsages]);

  // 사용 등록 모달 열려 있을 때 실시간 preview
  useEffect(() => {
    if (!usageModalOpen || !usageUserId || !usageTypeId || !usageStartDate || !usageEndDate) {
      return;
    }
    let cancelled = false;
    adminLeaveApi
      .previewUsage({
        userId: usageUserId,
        leaveTypeId: usageTypeId,
        startDate: usageStartDate,
        endDate: usageEndDate,
      })
      .then((res) => {
        if (!cancelled) setUsagePreview(res);
      })
      .catch(() => {
        if (!cancelled) setUsagePreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [usageModalOpen, usageUserId, usageTypeId, usageStartDate, usageEndDate]);

  const handleExportCsv = async () => {
    try {
      const isUnassigned = selectedDeptId === 'unassigned';
      const deptFilter =
        selectedDeptId && !isUnassigned ? selectedDeptId : undefined;
      const blob = await adminLeaveApi.exportBalancesCsv({
        year,
        departmentId: deptFilter,
        unassigned: isUnassigned,
        search: search.trim() || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `leave-balances-${year}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'CSV 내보내기 실패',
      });
    }
  };

  const handleCopyTable = async () => {
    try {
      const text = [
        '이름\t부서\t입사일\t연차잔여\t대체휴가잔여\t유급사용\t무급사용',
        ...balances.map(
          (b) =>
            `${b.userName}\t${b.departmentName || '미배정'}\t${b.hireDate || '-'}\t${formatDaysHours(b.annual.remainingMinutes, b.dailyWorkMinutes)}\t${formatDaysHours(b.compensatory.remainingMinutes, b.dailyWorkMinutes)}\t${formatDaysHours(b.paidUsedMinutes, b.dailyWorkMinutes)}\t${formatDaysHours(b.unpaidUsedMinutes, b.dailyWorkMinutes)}`,
        ),
      ].join('\n');
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setMessage({ type: 'error', text: '클립보드 복사에 실패했습니다.' });
    }
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') window.print();
  };

  const openBulkModal = async () => {
    setBulkModalOpen(true);
    setBulkLoading(true);
    try {
      const preview = await adminLeaveApi.previewAnnualGrants({ leaveYear: year });
      setBulkPreview(preview);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '미리보기 실패',
      });
    } finally {
      setBulkLoading(false);
    }
  };

  const handleGenerateBulk = async () => {
    setBulkLoading(true);
    try {
      const res = await adminLeaveApi.generateAnnualGrants({
        leaveYear: year,
        overwrite: bulkOverwrite,
      });
      setBulkModalOpen(false);
      setMessage({
        type: 'success',
        text: `${res.leaveYear}년도 연차 일괄 생성 완료 (${res.processedCount}명 처리)`,
      });
      await loadBalances();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '일괄 생성 실패',
      });
    } finally {
      setBulkLoading(false);
    }
  };

  const handleCreateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjUser) return;
    const mins = Math.round(Number(adjHours) * 60);
    if (!mins) return;
    try {
      await adminLeaveApi.createAdjustment({
        userId: adjUser.userId,
        leaveYear: year,
        deltaMinutes: adjSign === 'ADD' ? mins : -mins,
        reason: adjReason.trim(),
      });
      setAdjModalOpen(false);
      setAdjReason('');
      setMessage({ type: 'success', text: '연차 수동 조정이 반영되었습니다.' });
      await loadBalances();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '조정 실패',
      });
    }
  };

  const handleCreateCompGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjUser) return;
    try {
      await adminLeaveApi.createCompGrant({
        userId: adjUser.userId,
        workType: compWorkType,
        workDate: compWorkDate,
        workedMinutes: Math.round(Number(compWorkedHours) * 60),
        multiplier: Number(compMultiplier),
        grantedMinutes: Math.round(Number(compGrantedHours) * 60),
        expiresAt: compNoExpiry ? null : compExpiresAt.trim() || null,
        noExpiry: compNoExpiry,
        reason: compReason.trim(),
      });
      setAdjModalOpen(false);
      setCompReason('');
      setMessage({ type: 'success', text: '대체휴가(보상휴가)가 부여되었습니다.' });
      await loadBalances();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '대체휴가 부여 실패',
      });
    }
  };

  const openBatchModal = () => {
    setBatchResult(null);
    setBatchReason('');
    setBatchUserSearch('');
    setBatchSearchResults([]);
    setBatchDeptId(
      selectedDeptId && selectedDeptId !== 'unassigned' ? selectedDeptId : '',
    );
    setBatchModalOpen(true);
  };

  useEffect(() => {
    if (!batchModalOpen || batchTargetScope !== 'USERS') return;
    const q = batchUserSearch.trim();
    if (!q) {
      setBatchSearchResults([]);
      setBatchSearching(false);
      return;
    }
    let cancelled = false;
    setBatchSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await adminLeaveApi.listBalances({
          year,
          search: q,
          page: 1,
          limit: 20,
        });
        if (!cancelled) {
          setBatchSearchResults(res.items);
        }
      } catch {
        if (!cancelled) {
          setBatchSearchResults([]);
        }
      } finally {
        if (!cancelled) {
          setBatchSearching(false);
        }
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [batchModalOpen, batchTargetScope, batchUserSearch, year]);

  const handleBatchAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setBatchLoading(true);
    setBatchResult(null);
    try {
      const targetUserIds =
        batchTargetScope === 'USERS'
          ? selectedBatchUsers.map((u) => u.userId)
          : undefined;
      if (batchTargetScope === 'USERS' && (!targetUserIds || targetUserIds.length === 0)) {
        setMessage({ type: 'error', text: '일괄 조정할 직원을 1명 이상 선택해 주세요.' });
        setBatchLoading(false);
        return;
      }

      const annualMins = Math.round(Number(batchHours) * 60);
      const res = await adminLeaveApi.batchAdjust({
        mode: batchMode,
        userIds: targetUserIds,
        departmentId: batchTargetScope === 'DEPT' ? batchDeptId || null : null,
        leaveYear: year,
        deltaMinutes:
          batchMode === 'ANNUAL_ADJUST'
            ? batchSign === 'ADD'
              ? annualMins
              : -annualMins
            : undefined,
        workType: batchMode === 'COMP_GRANT' ? batchWorkType : undefined,
        workDate: batchMode === 'COMP_GRANT' ? batchWorkDate : undefined,
        workedMinutes:
          batchMode === 'COMP_GRANT'
            ? Math.round(Number(batchWorkedHours) * 60)
            : undefined,
        multiplier: batchMode === 'COMP_GRANT' ? Number(batchMultiplier) : undefined,
        grantedMinutes:
          batchMode === 'COMP_GRANT'
            ? Math.round(Number(batchGrantedHours) * 60)
            : undefined,
        expiresAt:
          batchMode === 'COMP_GRANT'
            ? batchNoExpiry
              ? null
              : batchExpiresAt.trim() || null
            : undefined,
        noExpiry: batchMode === 'COMP_GRANT' ? batchNoExpiry : undefined,
        leaveTypeId:
          batchMode === 'ANNUAL_USE' || batchMode === 'COMP_USE'
            ? batchLeaveTypeId
            : undefined,
        startDate:
          batchMode === 'ANNUAL_USE' || batchMode === 'COMP_USE'
            ? batchStartDate
            : undefined,
        endDate:
          batchMode === 'ANNUAL_USE' || batchMode === 'COMP_USE'
            ? batchEndDate
            : undefined,
        reason: batchReason.trim() || undefined,
      });
      setBatchResult(res);
      setMessage({
        type: res.skippedCount > 0 && res.succeededCount === 0 ? 'error' : 'success',
        text: `일괄 조정 완료: 대상 ${res.totalTargets}명 중 ${res.succeededCount}명 반영${
          res.skippedCount > 0 ? `, ${res.skippedCount}명 건너뜀` : ''
        }`,
      });
      await loadBalances();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '일괄 조정 실패',
      });
    } finally {
      setBatchLoading(false);
    }
  };

  const handleCreateUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminLeaveApi.createUsage({
        userId: usageUserId,
        leaveTypeId: usageTypeId,
        startDate: usageStartDate,
        endDate: usageEndDate,
        status: 'CONFIRMED',
        sourceType: 'ADMIN_MANUAL',
        reason: usageReason.trim() || undefined,
      });
      setUsageModalOpen(false);
      setUsageReason('');
      setMessage({ type: 'success', text: '휴가 사용 내역이 등록되었습니다.' });
      await loadBalances();
      if (detailUser) await loadUserUsages();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '휴가 등록 실패',
      });
    }
  };

  const handleCancelUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    try {
      await adminLeaveApi.cancelUsage(cancelTarget.id, cancelReason.trim() || undefined);
      setCancelTarget(null);
      setCancelReason('');
      setMessage({ type: 'success', text: '휴가 사용이 취소되고 잔여 일수가 원복되었습니다.' });
      await loadBalances();
      if (detailUser) await loadUserUsages();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '취소 실패',
      });
    }
  };

  const yearOptions = [currentYear - 1, currentYear, currentYear + 1].map((y) => ({
    value: String(y),
    label: `${y}년`,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="연차 관리"
        subtitle="임직원 연차·대체휴가(보상휴가) 현황을 조회하고 일괄 생성·조정·사용 내역을 관리합니다."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openBulkModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3.5 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#0071e3]" />
              연차 일괄 생성
            </button>
            <button
              type="button"
              onClick={openBatchModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0077ed]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              일괄 조정
            </button>
          </div>
        }
      />

      {message && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-medium ${
            message.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {message.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* 3:7 부서 트리 + 우측 현황 목록 카드 (users/page.tsx 스타일) */}
      <div className="grid grid-cols-1 lg:grid-cols-10 gap-5 items-stretch">
        <div className="lg:col-span-3 print:hidden">
          <DepartmentTreePanel
            selectedDeptId={selectedDeptId}
            onSelectDept={(deptId, deptName) => {
              setSelectedDeptId(deptId);
              setSelectedDeptName(deptName || '');
              setPage(1);
            }}
            onMessage={setMessage}
          />
        </div>

        <div className="lg:col-span-7 min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden transition printable-area flex flex-col min-h-[620px]">
          {/* 1단 카드 헤더 (h-12 규격) */}
          <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0 print:hidden">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="h-4 w-4 text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900">임직원 연차·대체휴가 현황</span>
              <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
                {totalBalances}
              </span>
              {selectedDeptId && (
                <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 border border-sky-200 truncate">
                  <span className="truncate">{selectedDeptName || '선택 부서'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDeptId(null);
                      setSelectedDeptName('');
                      setPage(1);
                    }}
                    className="text-sky-500 hover:text-sky-800"
                    title="부서 필터 해제"
                  >
                    ✕
                  </button>
                </span>
              )}
            </div>

            <TableUtilityButtons
              onCopy={handleCopyTable}
              onExcel={handleExportCsv}
              onPrint={handlePrint}
              copied={copied}
              extraActions={
                <button
                  type="button"
                  onClick={loadBalances}
                  title="새로고침"
                  className="btn btn-sm btn-secondary p-1.5 text-slate-500 hover:text-slate-800"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              }
            />
          </div>

          {/* 2단 필터/검색 바 (h-11 규격) */}
          <div className="h-11 px-4 border-b border-slate-100 flex items-center justify-between gap-2 bg-white shrink-0 print:hidden">
            <div className="flex items-center gap-2">
              <SelectDropdown
                options={yearOptions}
                value={String(year)}
                onChange={(val) => {
                  setYear(Number(val));
                  setPage(1);
                }}
                headerLabel="대상 연도"
                size="sm"
                menuWidthClass="w-28"
              />

              <div className="w-56">
                <SearchInput
                  value={search}
                  onChange={(val) => {
                    setSearch(val);
                    setPage(1);
                  }}
                  placeholder="이름 또는 이메일 검색..."
                  size="sm"
                />
              </div>
            </div>
            <span className="text-[11px] text-slate-400 hidden sm:inline">
              직원을 클릭하면 휴가 사용 내역을 확인할 수 있습니다.
            </span>
          </div>

          {/* 데이터 테이블 */}
          <div className="flex-1 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                  <th className="px-4 py-3 whitespace-nowrap">이름/부서</th>
                  <th className="px-4 py-3 whitespace-nowrap">입사일</th>
                  <th className="px-4 py-3 whitespace-nowrap">연차부여</th>
                  <th className="px-4 py-3 whitespace-nowrap">연차사용</th>
                  <th className="px-4 py-3 whitespace-nowrap">연차잔여</th>
                  <th className="px-4 py-3 whitespace-nowrap">대체부여</th>
                  <th className="px-4 py-3 whitespace-nowrap">대체사용</th>
                  <th className="px-4 py-3 whitespace-nowrap">대체잔여</th>
                  <th className="px-4 py-3 whitespace-nowrap">유급</th>
                  <th className="px-4 py-3 whitespace-nowrap">무급</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap print:hidden">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {loading ? (
                  <tr>
                    <td colSpan={11} className="py-16 text-center text-slate-400">
                      <div className="flex items-center justify-center gap-2">
                        <RefreshCw className="h-5 w-5 animate-spin text-sky-600" />
                        <span className="font-medium">연차 현황을 불러오는 중...</span>
                      </div>
                    </td>
                  </tr>
                ) : balances.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-16 text-center text-slate-400">
                      <div className="flex flex-col items-center justify-center">
                        <Users className="h-10 w-10 text-slate-300 mb-2 stroke-1" />
                        <p className="font-semibold text-slate-600 text-sm">
                          조회된 직원이 없습니다.
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          부서 또는 검색 조건을 확인해 주세요.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  balances.map((b) => (
                    <tr
                      key={b.userId}
                      onClick={() => {
                        setDetailYear(year);
                        setDetailTab('USAGES');
                        setDetailPayFilter('');
                        setDetailPoolFilter('');
                        setDetailStatusFilter('');
                        setDetailUser(b);
                      }}
                      className="transition-colors duration-100 hover:bg-slate-50/80 bg-white cursor-pointer"
                      title="클릭하여 휴가 사용 및 부여 이력 조회"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-700 ring-1 ring-slate-200">
                            {b.userName ? (
                              b.userName.slice(0, 1).toUpperCase()
                            ) : (
                              <User className="h-3.5 w-3.5" />
                            )}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900">{b.userName}</div>
                            <div className="text-[11px] text-slate-500">
                              {b.departmentName || '미배정'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-500">
                        {b.hireDate || '미등록'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                        {formatDaysHours(b.annual.grantedMinutes, b.dailyWorkMinutes)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                        <div>{formatDaysHours(b.annual.usedMinutes, b.dailyWorkMinutes)}</div>
                        {b.annual.reservedMinutes > 0 && (
                          <div className="text-[11px] text-sky-600">
                            예약 {formatDaysHours(b.annual.reservedMinutes, b.dailyWorkMinutes)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-semibold text-[#0071e3]">
                        {formatDaysHours(b.annual.remainingMinutes, b.dailyWorkMinutes)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                        {formatDaysHours(b.compensatory.grantedMinutes, b.dailyWorkMinutes)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                        {formatDaysHours(b.compensatory.usedMinutes, b.dailyWorkMinutes)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-semibold text-violet-700">
                          {formatDaysHours(
                            b.compensatory.remainingMinutes,
                            b.dailyWorkMinutes,
                          )}
                        </div>
                        {b.compensatory.expiringSoonMinutes > 0 && (
                          <div className="text-[11px] text-amber-600">
                            30일 내 만료{' '}
                            {formatDaysHours(
                              b.compensatory.expiringSoonMinutes,
                              b.dailyWorkMinutes,
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-emerald-700 font-medium">
                        {formatDaysHours(b.paidUsedMinutes, b.dailyWorkMinutes)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-amber-700 font-medium">
                        {formatDaysHours(b.unpaidUsedMinutes, b.dailyWorkMinutes)}
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap print:hidden"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setAdjUser(b);
                            setAdjTab('ANNUAL');
                            setAdjModalOpen(true);
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          조정
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* 하단 페이징 및 카운트 바 (users/page.tsx 동일 규격, pageSize=10) */}
          <div className="mt-auto shrink-0 px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-500 print:hidden">
            <div>
              총 <span className="font-semibold text-slate-800">{totalBalances}</span>명 중{' '}
              <span className="font-semibold text-slate-800">
                {totalBalances === 0 ? 0 : (page - 1) * pageSize + 1} -{' '}
                {Math.min(page * pageSize, totalBalances)}
              </span>
              명 표시
            </div>

            {balances.length > 0 && (
              <div className="flex items-center gap-1 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition"
                  title="이전 페이지"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>

                {Array.from({ length: totalPages }).map((_, i) => {
                  const p = i + 1;
                  const isActive = p === page;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPage(p)}
                      className={`h-7 w-7 rounded-lg text-xs font-semibold transition ${
                        isActive
                          ? 'bg-sky-600 text-white shadow-sm'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition"
                  title="다음 페이지"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 사용자별 휴가 사용 내역 팝업 (ConsoleModal) */}
      <ConsoleModal
        open={Boolean(detailUser)}
        onClose={() => setDetailUser(null)}
        maxWidthClass="max-w-3xl"
        icon={<CalendarDays className="h-4 w-4" />}
        title={`${detailUser?.userName || ''}님의 휴가 사용 내역`}
        subtitle={`${detailUser?.departmentName || '미배정'} · 입사일 ${detailUser?.hireDate || '미등록'} · ${detailYear}년`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDetailUser(null)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              닫기
            </button>
            <button
              type="button"
              onClick={() => {
                if (detailUser) {
                  setUsageUserId(detailUser.userId);
                  setUsageModalOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" />이 직원 휴가 등록
            </button>
          </>
        }
      >
        {detailUser && (
          <div className="p-6 space-y-4">
            {/* 상단 요약 카드 */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-white border border-black/[0.08] px-3.5 py-2.5">
                <div className="text-[11px] text-[#6e6e73]">연차 잔여</div>
                <div className="mt-0.5 text-sm font-bold text-[#0071e3]">
                  {formatDaysHours(detailUser.annual.remainingMinutes, detailUser.dailyWorkMinutes)}
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-black/[0.08] px-3.5 py-2.5">
                <div className="text-[11px] text-[#6e6e73]">대체휴가 잔여</div>
                <div className="mt-0.5 text-sm font-bold text-violet-700">
                  {formatDaysHours(
                    detailUser.compensatory.remainingMinutes,
                    detailUser.dailyWorkMinutes,
                  )}
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-black/[0.08] px-3.5 py-2.5">
                <div className="text-[11px] text-[#6e6e73]">유급 사용</div>
                <div className="mt-0.5 text-sm font-bold text-emerald-700">
                  {formatDaysHours(detailUser.paidUsedMinutes, detailUser.dailyWorkMinutes)}
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-black/[0.08] px-3.5 py-2.5">
                <div className="text-[11px] text-[#6e6e73]">무급 사용</div>
                <div className="mt-0.5 text-sm font-bold text-amber-700">
                  {formatDaysHours(detailUser.unpaidUsedMinutes, detailUser.dailyWorkMinutes)}
                </div>
              </div>
            </div>

            {/* 필터 및 사용/부여 이력 테이블 카드 */}
            <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg bg-black/[0.05] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setDetailTab('USAGES')}
                    className={`rounded-md px-3 py-1 font-semibold transition ${
                      detailTab === 'USAGES'
                        ? 'bg-white text-[#0071e3] shadow-xs'
                        : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                  >
                    사용 내역 ({detailUsages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('GRANTS')}
                    className={`rounded-md px-3 py-1 font-semibold transition ${
                      detailTab === 'GRANTS'
                        ? 'bg-white text-[#0071e3] shadow-xs'
                        : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                  >
                    부여·조정 이력 (
                    {(detailGrantHistory?.annualGrantLogs.length || 0) +
                      (detailGrantHistory?.adjustments.length || 0) +
                      (detailGrantHistory?.compGrants.length || 0)}
                    )
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <SelectDropdown
                    options={yearOptions}
                    value={String(detailYear)}
                    onChange={(val) => setDetailYear(Number(val))}
                    size="sm"
                    menuWidthClass="w-28"
                  />
                  {detailTab === 'USAGES' && (
                    <>
                      <SelectDropdown
                        options={[
                          { value: '', label: '유급/무급 전체' },
                          { value: 'PAID', label: '유급' },
                          { value: 'UNPAID', label: '무급' },
                        ]}
                        value={detailPayFilter}
                        onChange={setDetailPayFilter}
                        size="sm"
                        menuWidthClass="w-32"
                      />
                      <SelectDropdown
                        options={[
                          { value: '', label: '차감풀 전체' },
                          { value: 'ANNUAL', label: '연차' },
                          { value: 'COMPENSATORY', label: '대체휴가' },
                          { value: 'NONE', label: '미차감' },
                        ]}
                        value={detailPoolFilter}
                        onChange={setDetailPoolFilter}
                        size="sm"
                        menuWidthClass="w-32"
                      />
                      <SelectDropdown
                        options={[
                          { value: '', label: '상태 전체' },
                          { value: 'CONFIRMED', label: '확정' },
                          { value: 'RESERVED', label: '예약' },
                          { value: 'CANCELLED', label: '취소됨' },
                        ]}
                        value={detailStatusFilter}
                        onChange={setDetailStatusFilter}
                        size="sm"
                        menuWidthClass="w-28"
                      />
                    </>
                  )}
                </div>
              </div>

              {detailTab === 'USAGES' ? (
                <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-black/[0.06] bg-black/[0.015] text-[11px] font-semibold text-[#6e6e73]">
                    <tr>
                      <th className="px-4 py-2.5">휴가 유형</th>
                      <th className="px-4 py-2.5">기간</th>
                      <th className="px-4 py-2.5">사용량</th>
                      <th className="px-4 py-2.5">출처</th>
                      <th className="px-4 py-2.5">상태</th>
                      <th className="px-4 py-2.5 text-right">관리</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.05]">
                    {detailLoading ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-[#6e6e73]">
                          사용 내역을 불러오는 중입니다...
                        </td>
                      </tr>
                    ) : detailUsages.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-[#6e6e73]">
                          조회된 휴가 사용 내역이 없습니다.
                        </td>
                      </tr>
                    ) : (
                      detailUsages.map((u) => (
                        <tr key={u.id} className="hover:bg-black/[0.015]">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-[#1d1d1f]">
                              {u.leaveTypeName || u.leaveTypeId}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1 text-[10px]">
                              <span
                                className={`rounded px-1.5 py-0.5 ${
                                  u.payType === 'PAID'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {u.payType === 'PAID' ? '유급' : '무급'}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                                {u.deductPool === 'ANNUAL'
                                  ? '연차'
                                  : u.deductPool === 'COMPENSATORY'
                                    ? '대체휴가'
                                    : '미차감'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-[#1d1d1f]">
                            {u.startDate} ~ {u.endDate}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-[#1d1d1f]">
                            {formatDaysHours(u.minutes, detailUser.dailyWorkMinutes)}
                          </td>
                          <td className="px-4 py-2.5 text-[11px] text-[#6e6e73]">
                            {u.sourceType === 'APPROVAL'
                              ? '전자결재'
                              : u.sourceType === 'EXTERNAL'
                                ? '외부연동'
                                : '관리자등록'}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                u.status === 'CONFIRMED'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : u.status === 'RESERVED'
                                    ? 'bg-sky-50 text-sky-700'
                                    : 'bg-slate-100 text-slate-500 line-through'
                              }`}
                            >
                              {u.status === 'CONFIRMED'
                                ? '확정'
                                : u.status === 'RESERVED'
                                  ? '예약'
                                  : '취소됨'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {u.status !== 'CANCELLED' && (
                              <button
                                type="button"
                                onClick={() => setCancelTarget(u)}
                                className="rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
                              >
                                취소(원복)
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-black/[0.06] text-xs">
                  {detailLoading ? (
                    <div className="px-4 py-10 text-center text-[#6e6e73]">
                      부여·조정 이력을 불러오는 중입니다...
                    </div>
                  ) : !detailGrantHistory ||
                    (detailGrantHistory.annualGrantLogs.length === 0 &&
                      detailGrantHistory.adjustments.length === 0 &&
                      detailGrantHistory.compGrants.length === 0) ? (
                    <div className="px-4 py-10 text-center text-[#6e6e73]">
                      {detailYear}년도에 기록된 부여·조정 이력이 없습니다.
                    </div>
                  ) : (
                    <>
                      {detailGrantHistory.annualGrantLogs.map((log) => (
                        <div
                          key={log.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-black/[0.015]"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                                {log.source === 'BATCH_FISCAL'
                                  ? '회계연도 배치'
                                  : log.source === 'BATCH_MONTHLY'
                                    ? '월차 자동발생'
                                    : '연차 일괄생성'}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                {log.action === 'OVERWRITTEN'
                                  ? '재계산(덮어쓰기)'
                                  : log.action === 'MONTHLY_ACCRUED'
                                    ? '월차 추가'
                                    : '신규 생성'}
                              </span>
                              <span className="font-mono text-[11px] text-[#6e6e73]">
                                {log.periodStart} ~ {log.periodEnd}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#6e6e73]">
                              기본 {formatDaysHours(log.baseMinutes, detailUser.dailyWorkMinutes)} ·
                              월차 {formatDaysHours(log.monthlyMinutes, detailUser.dailyWorkMinutes)} ·
                              이월 {formatDaysHours(log.carryOverMinutes, detailUser.dailyWorkMinutes)}
                              {log.actorName ? ` · 처리자: ${log.actorName}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-semibold text-[#0071e3]">
                              +{formatDaysHours(log.grantedMinutes, detailUser.dailyWorkMinutes)}
                            </div>
                            <div className="font-mono text-[10px] text-[#86868b]">
                              {log.createdAt.slice(0, 16).replace('T', ' ')}
                            </div>
                          </div>
                        </div>
                      ))}

                      {detailGrantHistory.adjustments.map((adj) => (
                        <div
                          key={adj.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-black/[0.015]"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                연차 조정
                              </span>
                              <span className="font-medium text-[#1d1d1f]">{adj.reason}</span>
                            </div>
                            <div className="font-mono text-[10px] text-[#86868b]">
                              {adj.leaveYear}년도
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`font-semibold ${
                                adj.deltaMinutes >= 0 ? 'text-sky-700' : 'text-rose-600'
                              }`}
                            >
                              {adj.deltaMinutes >= 0 ? '+' : ''}
                              {formatDaysHours(adj.deltaMinutes, detailUser.dailyWorkMinutes)}
                            </div>
                            <div className="font-mono text-[10px] text-[#86868b]">
                              {adj.createdAt.slice(0, 16).replace('T', ' ')}
                            </div>
                          </div>
                        </div>
                      ))}

                      {detailGrantHistory.compGrants.map((cg) => (
                        <div
                          key={cg.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-black/[0.015]"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                                대체휴가 부여
                              </span>
                              <span className="font-medium text-[#1d1d1f]">{cg.reason}</span>
                            </div>
                            <div className="text-[11px] text-[#6e6e73]">
                              근무일 {cg.workDate} · 잔여{' '}
                              {formatDaysHours(cg.remainingMinutes, detailUser.dailyWorkMinutes)}
                              {cg.expiresAt ? ` · 만료 ${cg.expiresAt}` : ' · 무기한'}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-semibold text-violet-700">
                              +{formatDaysHours(cg.grantedMinutes, detailUser.dailyWorkMinutes)}
                            </div>
                            <div className="font-mono text-[10px] text-[#86868b]">
                              {cg.createdAt.slice(0, 16).replace('T', ' ')}
                            </div>
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </ConsoleModal>

      {/* 모달 1: 연차 일괄 생성 (부서 추가 모달 스타일) */}
      <ConsoleModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        closeDisabled={bulkLoading}
        maxWidthClass="max-w-3xl"
        icon={<Sparkles className="h-4 w-4" />}
        title={`${year}년도 연차 일괄 생성`}
        subtitle="입사일 및 회계연도 기산일 기준으로 임직원 연차를 자동 산정하여 일괄 부여합니다."
        footer={
          <>
            <button
              type="button"
              disabled={bulkLoading}
              onClick={() => setBulkModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
            >
              취소
            </button>
            <button
              type="button"
              disabled={bulkLoading}
              onClick={handleGenerateBulk}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-50"
            >
              {bulkLoading ? '생성 중...' : '일괄 생성 실행'}
            </button>
          </>
        }
      >
        <div className="p-6 space-y-4">
          <div className="rounded-2xl bg-white border border-black/[0.08]">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
              생성 옵션
            </div>
            <div className="px-4 py-3 flex items-center gap-3">
              <span className="text-[#86868b] text-xs w-24 shrink-0">덮어쓰기</span>
              <ToggleSwitch
                checked={bulkOverwrite}
                onChange={setBulkOverwrite}
                label="이미 부여된 직원도 자동 산정 값으로 재계산하여 덮어쓰기"
                showStatusText={false}
              />
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
              산정 미리보기 ({bulkPreview.length}명)
            </div>
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-black/[0.06] bg-black/[0.015] text-[11px] text-[#6e6e73]">
                  <tr>
                    <th className="px-4 py-2">직원</th>
                    <th className="px-4 py-2">입사일</th>
                    <th className="px-4 py-2">기본/가산</th>
                    <th className="px-4 py-2">월차</th>
                    <th className="px-4 py-2">합계</th>
                    <th className="px-4 py-2">상태</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05]">
                  {bulkLoading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[#6e6e73]">
                        산정 중...
                      </td>
                    </tr>
                  ) : (
                    bulkPreview.map((p) => (
                      <tr key={p.userId}>
                        <td className="px-4 py-2 font-medium text-[#1d1d1f]">{p.userName}</td>
                        <td className="px-4 py-2 text-[#6e6e73]">{p.hireDate || '미등록'}</td>
                        <td className="px-4 py-2">{Math.round((p.baseMinutes / 480) * 10) / 10}일</td>
                        <td className="px-4 py-2">{Math.round((p.monthlyMinutes / 480) * 10) / 10}일</td>
                        <td className="px-4 py-2 font-semibold text-[#0071e3]">
                          {Math.round((p.totalMinutes / 480) * 10) / 10}일
                        </td>
                        <td className="px-4 py-2 text-[#6e6e73]">
                          {p.alreadyExists ? '기존 부여됨' : '신규 대상'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </ConsoleModal>

      {/* 모달 2: 사용자별 연차·대체휴가 통합 조정 */}
      <ConsoleModal
        open={adjModalOpen}
        onClose={() => setAdjModalOpen(false)}
        maxWidthClass="max-w-lg"
        icon={
          adjTab === 'ANNUAL' ? (
            <SlidersHorizontal className="h-4 w-4" />
          ) : (
            <Clock className="h-4 w-4" />
          )
        }
        title="연차·대체휴가 조정"
        subtitle={`${adjUser?.userName || ''} (${adjUser?.departmentName || '미배정'}) · ${year}년도`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setAdjModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              취소
            </button>
            <button
              type="submit"
              form={
                adjTab === 'ANNUAL'
                  ? 'console-leave-adj-form'
                  : 'console-leave-comp-form'
              }
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98]"
            >
              {adjTab === 'ANNUAL' ? '연차 조정 반영' : '대체휴가 부여'}
            </button>
          </>
        }
      >
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/[0.04] p-1">
            <button
              type="button"
              onClick={() => setAdjTab('ANNUAL')}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                adjTab === 'ANNUAL'
                  ? 'bg-white text-[#0071e3] shadow-xs'
                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              연차 조정
            </button>
            <button
              type="button"
              onClick={() => setAdjTab('COMP')}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                adjTab === 'COMP'
                  ? 'bg-white text-violet-700 shadow-xs'
                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              대체휴가 부여
            </button>
          </div>

          {adjTab === 'ANNUAL' ? (
            <form
              id="console-leave-adj-form"
              onSubmit={handleCreateAdjustment}
              className="space-y-4"
            >
              <div className="rounded-2xl bg-white border border-black/[0.08]">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
                  연차 조정 정보
                </div>
                <div className="divide-y divide-black/[0.05] text-[13px]">
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">
                      조정 구분 <span className="text-[#ff3b30]">*</span>
                    </span>
                    <div className="flex-1 min-w-0 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setAdjSign('ADD')}
                        className={`h-8 rounded-lg border text-xs font-semibold transition-colors ${
                          adjSign === 'ADD'
                            ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
                            : 'border-black/[0.12] bg-white text-[#6e6e73]'
                        }`}
                      >
                        가산 (+)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjSign('SUB')}
                        className={`h-8 rounded-lg border text-xs font-semibold transition-colors ${
                          adjSign === 'SUB'
                            ? 'border-rose-500 bg-rose-50 text-rose-600'
                            : 'border-black/[0.12] bg-white text-[#6e6e73]'
                        }`}
                      >
                        차감 (-)
                      </button>
                    </div>
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      조정 시간(h) <span className="text-[#ff3b30]">*</span>
                    </label>
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        required
                        value={adjHours}
                        onChange={(e) => setAdjHours(Number(e.target.value))}
                        className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                      />
                      <span className="text-xs text-[#6e6e73] shrink-0">
                        ({Math.round((adjHours / 8) * 100) / 100}일)
                      </span>
                    </div>
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      조정 사유 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                      placeholder="예: 포상 휴가 부여"
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                    />
                  </div>
                </div>
              </div>
            </form>
          ) : (
            <form
              id="console-leave-comp-form"
              onSubmit={handleCreateCompGrant}
              className="space-y-4"
            >
              <div className="rounded-2xl bg-white border border-black/[0.08]">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
                  근무 및 보상 정보
                </div>
                <div className="divide-y divide-black/[0.05] text-[13px]">
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">근무 유형</label>
                    <div className="flex-1 min-w-0">
                      <SelectDropdown
                        options={[
                          { value: 'OVERTIME', label: '연장근무' },
                          { value: 'HOLIDAY_WORK', label: '휴일근무' },
                          { value: 'NIGHT_WORK', label: '야간근무' },
                          { value: 'OTHER', label: '기타' },
                        ]}
                        value={compWorkType}
                        onChange={(v) => setCompWorkType(v as CompWorkType)}
                        size="sm"
                        fullWidth
                      />
                    </div>
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      근무일 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <div className="flex-1 min-w-0">
                      <DatePicker
                        value={compWorkDate}
                        onChange={setCompWorkDate}
                        size="sm"
                      />
                    </div>
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">근무 시간(h)</label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={compWorkedHours}
                      onChange={(e) => {
                        const wh = Number(e.target.value);
                        setCompWorkedHours(wh);
                        setCompGrantedHours(Math.round(wh * compMultiplier * 100) / 100);
                      }}
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                    />
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">가산율</label>
                    <div className="flex-1 min-w-0">
                      <SelectDropdown
                        options={[
                          { value: '1', label: '1.0x' },
                          { value: '1.5', label: '1.5x (기본)' },
                          { value: '2', label: '2.0x' },
                        ]}
                        value={String(compMultiplier)}
                        onChange={(v) => {
                          const mult = Number(v);
                          setCompMultiplier(mult);
                          setCompGrantedHours(Math.round(compWorkedHours * mult * 100) / 100);
                        }}
                        size="sm"
                        fullWidth
                      />
                    </div>
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      부여 보상(h) <span className="text-[#ff3b30]">*</span>
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={compGrantedHours}
                      onChange={(e) => setCompGrantedHours(Number(e.target.value))}
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] font-semibold text-violet-700 focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                    />
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">만료일</label>
                    <div className="flex-1 min-w-0 flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <DatePicker
                          value={compExpiresAt}
                          onChange={setCompExpiresAt}
                          disabled={compNoExpiry}
                          placeholder="미지정 시 정책 기본값"
                          size="sm"
                          allowClear
                        />
                      </div>
                      <ToggleSwitch
                        checked={compNoExpiry}
                        onChange={setCompNoExpiry}
                        label="무기한"
                        showStatusText={false}
                      />
                    </div>
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      부여 사유 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={compReason}
                      onChange={(e) => setCompReason(e.target.value)}
                      placeholder="예: 주말 서버 점검 대응"
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                    />
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>
      </ConsoleModal>

      {/* 모달 3: 연차·대체휴가 일괄 조정 */}
      <ConsoleModal
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        maxWidthClass="max-w-xl"
        icon={<SlidersHorizontal className="h-4 w-4" />}
        title="연차·대체휴가 일괄 조정"
        subtitle={`${year}년도 기준으로 여러 직원의 연차 또는 대체휴가 부여·사용을 일괄 처리합니다.`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setBatchModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              닫기
            </button>
            <button
              type="submit"
              form="console-leave-batch-form"
              disabled={batchLoading}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-50"
            >
              {batchLoading ? '처리 중...' : '일괄 반영'}
            </button>
          </>
        }
      >
        <form
          id="console-leave-batch-form"
          onSubmit={handleBatchAdjust}
          className="p-6 space-y-4"
        >
          {/* 처리 구분 4가지 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl bg-black/[0.04] p-1">
            {(
              [
                { value: 'ANNUAL_ADJUST', label: '연차 부여' },
                { value: 'ANNUAL_USE', label: '연차 사용' },
                { value: 'COMP_GRANT', label: '대체 부여' },
                { value: 'COMP_USE', label: '대체 사용' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setBatchMode(opt.value);
                  setBatchResult(null);
                  if (opt.value === 'ANNUAL_USE') {
                    const first = leaveTypes.find((t) => t.deductPool === 'ANNUAL');
                    if (first) setBatchLeaveTypeId(first.id);
                  } else if (opt.value === 'COMP_USE') {
                    const first = leaveTypes.find((t) => t.deductPool === 'COMPENSATORY');
                    if (first) setBatchLeaveTypeId(first.id);
                  }
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  batchMode === opt.value
                    ? 'bg-white text-[#0071e3] shadow-xs'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* 대상 선택 */}
          <div className="rounded-2xl bg-white border border-black/[0.08]">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6e6e73]">대상 직원</span>
              <div className="inline-flex rounded-lg bg-black/[0.05] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setBatchTargetScope('DEPT')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    batchTargetScope === 'DEPT'
                      ? 'bg-white text-[#1d1d1f] shadow-xs'
                      : 'text-[#6e6e73]'
                  }`}
                >
                  부서/전체
                </button>
                <button
                  type="button"
                  onClick={() => setBatchTargetScope('USERS')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    batchTargetScope === 'USERS'
                      ? 'bg-white text-[#1d1d1f] shadow-xs'
                      : 'text-[#6e6e73]'
                  }`}
                >
                  직원 선택 ({selectedBatchUsers.length})
                </button>
              </div>
            </div>

            <div className="p-4">
              {batchTargetScope === 'DEPT' ? (
                <SelectDropdown
                  options={[
                    { value: '', label: '전체 재직자' },
                    ...departments.map((d) => ({ value: d.id, label: d.name })),
                  ]}
                  value={batchDeptId}
                  onChange={setBatchDeptId}
                  size="sm"
                  fullWidth
                />
              ) : (
                <div className="space-y-2.5">
                  <SearchInput
                    value={batchUserSearch}
                    onChange={setBatchUserSearch}
                    placeholder="직원 이름 또는 이메일을 입력하여 검색..."
                  />

                  {batchUserSearch.trim() !== '' && (
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                      {batchSearching ? (
                        <div className="px-3 py-3 text-center text-xs text-slate-400">
                          검색 중...
                        </div>
                      ) : batchSearchResults.length === 0 ? (
                        <div className="px-3 py-3 text-center text-xs text-slate-400">
                          일치하는 직원이 없습니다.
                        </div>
                      ) : (
                        batchSearchResults.map((b) => {
                          const isSelected = selectedBatchUsers.some(
                            (u) => u.userId === b.userId,
                          );
                          return (
                            <button
                              key={b.userId}
                              type="button"
                              onClick={() => {
                                setSelectedBatchUsers((prev) =>
                                  isSelected
                                    ? prev.filter((u) => u.userId !== b.userId)
                                    : [
                                        ...prev,
                                        {
                                          userId: b.userId,
                                          userName: b.userName,
                                          departmentName: b.departmentName,
                                        },
                                      ],
                                );
                              }}
                              className="w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50 transition"
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  className={`inline-flex h-4 w-4 items-center justify-center rounded border text-[10px] ${
                                    isSelected
                                      ? 'border-[#0071e3] bg-[#0071e3] text-white'
                                      : 'border-slate-300 bg-white text-transparent'
                                  }`}
                                >
                                  ✓
                                </span>
                                <span className="font-medium text-slate-800">{b.userName}</span>
                                <span className="text-[11px] text-slate-400">
                                  {b.departmentName || '미배정'}
                                </span>
                              </span>
                              <span className="text-[11px] text-slate-500">
                                연차 {formatDaysHours(b.annual.remainingMinutes, b.dailyWorkMinutes)} ·
                                대체 {formatDaysHours(b.compensatory.remainingMinutes, b.dailyWorkMinutes)}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}

                  {selectedBatchUsers.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {selectedBatchUsers.map((u) => (
                        <span
                          key={u.userId}
                          className="inline-flex items-center gap-1 rounded-full border border-[#0071e3]/20 bg-[#0071e3]/5 px-2.5 py-1 text-[11px] font-medium text-[#0071e3]"
                        >
                          {u.userName}
                          <span className="text-[10px] text-slate-500">
                            ({u.departmentName || '미배정'})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedBatchUsers((prev) =>
                                prev.filter((item) => item.userId !== u.userId),
                              )
                            }
                            className="ml-0.5 rounded-full hover:bg-[#0071e3]/15 px-1 text-[#0071e3]"
                            aria-label={`${u.userName} 제거`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    !batchUserSearch.trim() && (
                      <p className="text-[11px] text-slate-400">
                        이름 또는 이메일을 입력하면 자동완성으로 직원을 검색해 추가할 수 있습니다.
                      </p>
                    )
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 모드별 입력 폼 */}
          <div className="rounded-2xl bg-white border border-black/[0.08]">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
              조정 상세
            </div>
            <div className="divide-y divide-black/[0.05] text-[13px]">
              {batchMode === 'ANNUAL_ADJUST' && (
                <>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">조정 구분</span>
                    <div className="flex-1 min-w-0 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setBatchSign('ADD')}
                        className={`h-8 rounded-lg border text-xs font-semibold ${
                          batchSign === 'ADD'
                            ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
                            : 'border-black/[0.12] bg-white text-[#6e6e73]'
                        }`}
                      >
                        부여/가산 (+)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBatchSign('SUB')}
                        className={`h-8 rounded-lg border text-xs font-semibold ${
                          batchSign === 'SUB'
                            ? 'border-rose-500 bg-rose-50 text-rose-600'
                            : 'border-black/[0.12] bg-white text-[#6e6e73]'
                        }`}
                      >
                        차감 (-)
                      </button>
                    </div>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      조정 시간(h) <span className="text-[#ff3b30]">*</span>
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      required
                      value={batchHours}
                      onChange={(e) => setBatchHours(Number(e.target.value))}
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                    />
                  </div>
                </>
              )}

              {batchMode === 'COMP_GRANT' && (
                <>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">근무 유형</label>
                    <div className="flex-1 min-w-0">
                      <SelectDropdown
                        options={[
                          { value: 'OVERTIME', label: '연장근무' },
                          { value: 'HOLIDAY_WORK', label: '휴일근무' },
                          { value: 'NIGHT_WORK', label: '야간근무' },
                          { value: 'OTHER', label: '기타' },
                        ]}
                        value={batchWorkType}
                        onChange={(v) => setBatchWorkType(v as CompWorkType)}
                        size="sm"
                        fullWidth
                      />
                    </div>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      근무일 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <div className="flex-1 min-w-0">
                      <DatePicker
                        value={batchWorkDate}
                        onChange={setBatchWorkDate}
                        size="sm"
                      />
                    </div>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">근무/보상(h)</label>
                    <div className="flex-1 min-w-0 grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={batchWorkedHours}
                        onChange={(e) => {
                          const wh = Number(e.target.value);
                          setBatchWorkedHours(wh);
                          setBatchGrantedHours(Math.round(wh * batchMultiplier * 100) / 100);
                        }}
                        className="rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs"
                        title="근무 시간(h)"
                      />
                      <SelectDropdown
                        options={[
                          { value: '1', label: '1.0x' },
                          { value: '1.5', label: '1.5x' },
                          { value: '2', label: '2.0x' },
                        ]}
                        value={String(batchMultiplier)}
                        onChange={(v) => {
                          const mult = Number(v);
                          setBatchMultiplier(mult);
                          setBatchGrantedHours(Math.round(batchWorkedHours * mult * 100) / 100);
                        }}
                        size="sm"
                        fullWidth
                      />
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={batchGrantedHours}
                        onChange={(e) => setBatchGrantedHours(Number(e.target.value))}
                        className="rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs font-semibold text-violet-700"
                        title="보상 시간(h)"
                      />
                    </div>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">만료일</label>
                    <div className="flex-1 min-w-0 flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <DatePicker
                          value={batchExpiresAt}
                          onChange={setBatchExpiresAt}
                          disabled={batchNoExpiry}
                          placeholder="미지정 시 정책 기본값"
                          size="sm"
                          allowClear
                        />
                      </div>
                      <ToggleSwitch
                        checked={batchNoExpiry}
                        onChange={setBatchNoExpiry}
                        label="무기한"
                        showStatusText={false}
                      />
                    </div>
                  </div>
                </>
              )}

              {(batchMode === 'ANNUAL_USE' || batchMode === 'COMP_USE') && (
                <>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      휴가 유형 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <div className="flex-1 min-w-0">
                      <SelectDropdown
                        options={leaveTypes
                          .filter((lt) =>
                            batchMode === 'ANNUAL_USE'
                              ? lt.deductPool === 'ANNUAL'
                              : lt.deductPool === 'COMPENSATORY',
                          )
                          .map((lt) => ({
                            value: lt.id,
                            label: `${lt.name} (${lt.payType === 'PAID' ? '유급' : '무급'})`,
                          }))}
                        value={batchLeaveTypeId}
                        onChange={setBatchLeaveTypeId}
                        size="sm"
                        fullWidth
                      />
                    </div>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-24 shrink-0">
                      사용 기간 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <div className="flex-1 min-w-0 grid grid-cols-2 gap-2">
                      <DatePicker
                        value={batchStartDate}
                        onChange={setBatchStartDate}
                        size="sm"
                      />
                      <DatePicker
                        value={batchEndDate}
                        onChange={setBatchEndDate}
                        size="sm"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  사유{' '}
                  {(batchMode === 'ANNUAL_ADJUST' || batchMode === 'COMP_GRANT') && (
                    <span className="text-[#ff3b30]">*</span>
                  )}
                </label>
                <input
                  type="text"
                  required={batchMode === 'ANNUAL_ADJUST' || batchMode === 'COMP_GRANT'}
                  value={batchReason}
                  onChange={(e) => setBatchReason(e.target.value)}
                  placeholder="일괄 조정 사유 입력"
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {batchResult && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-slate-800">
                처리 결과: 전체 {batchResult.totalTargets}명 · 성공 {batchResult.succeededCount}명 ·
                건너뜀 {batchResult.skippedCount}명
              </div>
              {batchResult.errors.length > 0 && (
                <ul className="max-h-24 overflow-y-auto space-y-0.5 text-[11px] text-rose-600">
                  {batchResult.errors.map((err) => (
                    <li key={err.userId}>
                      • {err.userName}: {err.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>
      </ConsoleModal>

      {/* 모달 4: 관리자 휴가 사용 등록 (부서 추가 모달 스타일) */}
      <ConsoleModal
        open={usageModalOpen}
        onClose={() => setUsageModalOpen(false)}
        maxWidthClass="max-w-lg"
        icon={<CalendarPlus className="h-4 w-4" />}
        title="휴가 사용 등록"
        subtitle="관리자가 직원의 연차·대체휴가·기타 휴가 사용 내역을 직접 등록합니다."
        footer={
          <>
            <button
              type="button"
              onClick={() => setUsageModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              취소
            </button>
            <button
              type="submit"
              form="console-leave-usage-form"
              disabled={
                Boolean(usagePreview?.hasOverlap) ||
                usagePreview?.sufficientBalance === false ||
                usagePreview?.calculatedMinutes === 0
              }
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-40"
            >
              등록
            </button>
          </>
        }
      >
        <form
          id="console-leave-usage-form"
          onSubmit={handleCreateUsage}
          className="p-6 space-y-4"
        >
          <div className="rounded-2xl bg-white border border-black/[0.08]">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
              휴가 사용 정보
            </div>
            <div className="divide-y divide-black/[0.05] text-[13px]">
              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  대상 직원 <span className="text-[#ff3b30]">*</span>
                </label>
                <div className="flex-1 min-w-0">
                  <SelectDropdown
                    options={balances.map((b) => ({
                      value: b.userId,
                      label: `${b.userName} (연차 ${formatDaysHours(b.annual.remainingMinutes, b.dailyWorkMinutes)} / 대체 ${formatDaysHours(b.compensatory.remainingMinutes, b.dailyWorkMinutes)})`,
                    }))}
                    value={usageUserId}
                    onChange={setUsageUserId}
                    size="sm"
                    fullWidth
                  />
                </div>
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  휴가 유형 <span className="text-[#ff3b30]">*</span>
                </label>
                <div className="flex-1 min-w-0">
                  <SelectDropdown
                    options={leaveTypes.map((lt) => ({
                      value: lt.id,
                      label: `${lt.name} (${lt.payType === 'PAID' ? '유급' : '무급'} · ${lt.deductPool === 'ANNUAL' ? '연차' : lt.deductPool === 'COMPENSATORY' ? '대체휴가' : '미차감'})`,
                    }))}
                    value={usageTypeId}
                    onChange={setUsageTypeId}
                    size="sm"
                    fullWidth
                  />
                </div>
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  시작일 <span className="text-[#ff3b30]">*</span>
                </label>
                <div className="flex-1 min-w-0">
                  <DatePicker value={usageStartDate} onChange={setUsageStartDate} size="sm" />
                </div>
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  종료일 <span className="text-[#ff3b30]">*</span>
                </label>
                <div className="flex-1 min-w-0">
                  <DatePicker value={usageEndDate} onChange={setUsageEndDate} size="sm" />
                </div>
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">사유</label>
                <input
                  type="text"
                  value={usageReason}
                  onChange={(e) => setUsageReason(e.target.value)}
                  placeholder="예: 개인 사유 (선택)"
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>
            </div>
          </div>

          {usagePreview && (
            <div
              className={`rounded-2xl border px-4 py-3 text-xs ${
                usagePreview.hasOverlap || !usagePreview.sufficientBalance
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-sky-200 bg-sky-50 text-sky-900'
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <span>실차감 예정: {formatDaysHours(usagePreview.calculatedMinutes, 480)}</span>
                <span>근무일수: {usagePreview.workDaysCount}일</span>
              </div>
              {usagePreview.excludedHolidayDates.length > 0 && (
                <p className="mt-1 text-[11px]">
                  제외된 공휴일: {usagePreview.excludedHolidayDates.join(', ')}
                </p>
              )}
              {usagePreview.hasOverlap && (
                <p className="mt-1 text-[11px] font-semibold">
                  경고: 선택한 기간에 이미 등록된 휴가와 겹칩니다.
                </p>
              )}
              {!usagePreview.sufficientBalance && (
                <p className="mt-1 text-[11px] font-semibold">
                  경고: 잔여 일수가 부족합니다. (부족: {usagePreview.shortfallMinutes}분)
                </p>
              )}
            </div>
          )}
        </form>
      </ConsoleModal>

      {/* 모달 5: 사용 취소 (부서 추가 모달 스타일) */}
      <ConsoleModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        maxWidthClass="max-w-lg"
        icon={<XCircle className="h-4 w-4 text-rose-600" />}
        iconBgClassName="bg-rose-50 text-rose-600"
        title="휴가 사용 취소 및 원복"
        subtitle="등록된 휴가 내역을 취소하고 차감된 연차 또는 대체휴가 일수를 원복합니다."
        footer={
          <>
            <button
              type="button"
              onClick={() => setCancelTarget(null)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              닫기
            </button>
            <button
              type="submit"
              form="console-leave-cancel-form"
              className="rounded-lg bg-rose-600 px-5 py-2 text-xs font-medium text-white hover:bg-rose-700 shadow-xs transition active:scale-[0.98]"
            >
              취소 및 원복
            </button>
          </>
        }
      >
        <form
          id="console-leave-cancel-form"
          onSubmit={handleCancelUsage}
          className="p-6 space-y-4"
        >
          <div className="rounded-2xl bg-white border border-black/[0.08]">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
              취소 대상 내역
            </div>
            <div className="divide-y divide-black/[0.05] text-[13px]">
              <div className="px-4 py-2.5 flex items-center gap-3">
                <span className="text-[#86868b] text-xs w-24 shrink-0">대상자</span>
                <span className="font-medium text-[#1d1d1f]">{cancelTarget?.userName}</span>
              </div>
              <div className="px-4 py-2.5 flex items-center gap-3">
                <span className="text-[#86868b] text-xs w-24 shrink-0">휴가/기간</span>
                <span className="text-[#1d1d1f]">
                  {cancelTarget?.leaveTypeName} ({cancelTarget?.startDate} ~{' '}
                  {cancelTarget?.endDate})
                </span>
              </div>
              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">취소 사유</label>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="취소 사유 (선택)"
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>
            </div>
          </div>
        </form>
      </ConsoleModal>
    </div>
  );
}
