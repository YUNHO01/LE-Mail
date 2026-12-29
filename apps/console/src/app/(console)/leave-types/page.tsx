'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  LeaveDeductPool,
  LeavePayType,
  LeaveTypeDto,
  LeaveUnitType,
} from '@lemail/shared-types';
import { adminLeaveApi } from '@/lib/api';
import {
  PageHeader,
  SearchInput,
  SelectDropdown,
  TableUtilityButtons,
  ToggleSwitch,
} from '@/components/common';
import { ConsoleModal } from '@/components/common/ConsoleModal';

const PAY_TYPE_BADGE: Record<LeavePayType, { label: string; cls: string }> = {
  PAID: { label: '유급', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  UNPAID: { label: '무급', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
};

const POOL_BADGE: Record<LeaveDeductPool, { label: string; cls: string }> = {
  ANNUAL: { label: '연차 차감', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  COMPENSATORY: { label: '대체휴가 차감', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
  NONE: { label: '미차감', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const UNIT_LABELS: Record<LeaveUnitType, string> = {
  FULL_DAY: '종일',
  HALF_DAY: '반차',
  HOURLY: '시간',
};

export default function AdminLeaveTypesPage() {
  const [items, setItems] = useState<LeaveTypeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [payFilter, setPayFilter] = useState<string>('');
  const [poolFilter, setPoolFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // 모달 상태
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LeaveTypeDto | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [payType, setPayType] = useState<LeavePayType>('PAID');
  const [deductPool, setDeductPool] = useState<LeaveDeductPool>('ANNUAL');
  const [unitType, setUnitType] = useState<LeaveUnitType>('FULL_DAY');
  const [defaultHours, setDefaultHours] = useState<number>(8);
  const [excludeHolidays, setExcludeHolidays] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [sortOrder, setSortOrder] = useState<number>(10);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminLeaveApi.listTypes();
      setItems(list);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '휴가 유형을 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (payFilter && item.payType !== payFilter) return false;
      if (poolFilter && item.deductPool !== poolFilter) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.code.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, payFilter, poolFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pagedItems = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    return filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  }, [filtered, page, totalPages]);

  const handleCopyTable = async () => {
    const header = '유형명\t코드\t유급/무급\t차감대상\t단위\t기본차감(분)\t공휴일제외\t활성';
    const rows = filtered.map((item) =>
      [
        item.name,
        item.code,
        PAY_TYPE_BADGE[item.payType]?.label || item.payType,
        POOL_BADGE[item.deductPool]?.label || item.deductPool,
        UNIT_LABELS[item.unitType] || item.unitType,
        item.defaultMinutes,
        item.excludeHolidays ? '제외' : '포함',
        item.isActive ? '활성' : '비활성',
      ].join('\t'),
    );
    try {
      await navigator.clipboard.writeText([header, ...rows].join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleExportCsv = () => {
    const header = '유형명,코드,유급/무급,차감대상,단위,기본차감(분),공휴일제외,활성';
    const escapeCsv = (val: string | number) => {
      const s = String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = filtered.map((item) =>
      [
        item.name,
        item.code,
        PAY_TYPE_BADGE[item.payType]?.label || item.payType,
        POOL_BADGE[item.deductPool]?.label || item.deductPool,
        UNIT_LABELS[item.unitType] || item.unitType,
        item.defaultMinutes,
        item.excludeHolidays ? '제외' : '포함',
        item.isActive ? '활성' : '비활성',
      ]
        .map(escapeCsv)
        .join(','),
    );
    const bom = '\uFEFF';
    const blob = new Blob([bom + [header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leave-types-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  const openCreateModal = () => {
    setEditing(null);
    setCode('');
    setName('');
    setPayType('PAID');
    setDeductPool('ANNUAL');
    setUnitType('FULL_DAY');
    setDefaultHours(8);
    setExcludeHolidays(true);
    setIsActive(true);
    setSortOrder((items.length + 1) * 10);
    setDescription('');
    setModalOpen(true);
  };

  const openEditModal = (item: LeaveTypeDto) => {
    setEditing(item);
    setCode(item.code);
    setName(item.name);
    setPayType(item.payType);
    setDeductPool(item.deductPool);
    setUnitType(item.unitType);
    setDefaultHours(Math.round((item.defaultMinutes / 60) * 100) / 100);
    setExcludeHolidays(item.excludeHolidays);
    setIsActive(item.isActive);
    setSortOrder(item.sortOrder);
    setDescription(item.description || '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const defaultMinutes = Math.round(Number(defaultHours) * 60);
    if (!Number.isFinite(defaultMinutes) || defaultMinutes < 0 || defaultMinutes > 1440) {
      setMessage({
        type: 'error',
        text: '기본 차감 시간은 0 ~ 24시간 사이여야 합니다.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (editing) {
        await adminLeaveApi.updateType(editing.id, {
          name: name.trim(),
          payType,
          deductPool,
          unitType,
          defaultMinutes,
          excludeHolidays,
          isActive,
          sortOrder: Number(sortOrder) || 0,
          description: description.trim() || null,
        });
        setMessage({ type: 'success', text: '휴가 유형이 수정되었습니다.' });
      } else {
        await adminLeaveApi.createType({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          payType,
          deductPool,
          unitType,
          defaultMinutes,
          excludeHolidays,
          isActive,
          sortOrder: Number(sortOrder) || 0,
          description: description.trim() || null,
        });
        setMessage({ type: 'success', text: '새 휴가 유형이 등록되었습니다.' });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '저장에 실패했습니다.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (item: LeaveTypeDto) => {
    try {
      await adminLeaveApi.updateType(item.id, { isActive: !item.isActive });
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '상태 변경 실패',
      });
    }
  };

  const handleDelete = async (item: LeaveTypeDto) => {
    if (item.isSystem) return;
    if (!confirm(`"${item.name}" 휴가 유형을 삭제하시겠습니까?`)) return;
    try {
      await adminLeaveApi.deleteType(item.id);
      setMessage({ type: 'success', text: '휴가 유형이 삭제되었습니다.' });
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '삭제에 실패했습니다.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="연차(휴가) 유형 관리"
        subtitle="휴가 유형별 유급/무급 구분 및 차감 대상(연차·대체휴가·미차감)을 관리합니다."
        action={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0077ed] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            휴가 유형 추가
          </button>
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

      {/* 단일 카드 컨테이너 (연차 관리 목록 UI 스타일) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col">
        {/* 1단 상단 툴바 */}
        <div className="h-12 px-4 border-b border-slate-200/80 flex items-center justify-between bg-white shrink-0 print:hidden">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">휴가 유형 목록</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
              {filtered.length}건
            </span>
          </div>

          <TableUtilityButtons
            onCopy={handleCopyTable}
            onExcel={handleExportCsv}
            onPrint={handlePrint}
            copied={copied}
            extraActions={
              <button
                type="button"
                onClick={loadData}
                title="새로고침"
                className="btn btn-sm btn-secondary p-1.5 text-slate-500 hover:text-slate-800"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            }
          />
        </div>

        {/* 2단 필터/검색 바 */}
        <div className="px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-white shrink-0 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-56">
              <SearchInput
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder="유형명 또는 코드 검색..."
              />
            </div>

            <div className="w-32">
              <SelectDropdown
                options={[
                  { value: '', label: '유급/무급 전체' },
                  { value: 'PAID', label: '유급 (PAID)' },
                  { value: 'UNPAID', label: '무급 (UNPAID)' },
                ]}
                value={payFilter}
                onChange={(v) => {
                  setPayFilter(v);
                  setPage(1);
                }}
                size="sm"
                fullWidth
              />
            </div>

            <div className="w-36">
              <SelectDropdown
                options={[
                  { value: '', label: '차감 대상 전체' },
                  { value: 'ANNUAL', label: '연차 차감' },
                  { value: 'COMPENSATORY', label: '대체휴가 차감' },
                  { value: 'NONE', label: '미차감' },
                ]}
                value={poolFilter}
                onChange={(v) => {
                  setPoolFilter(v);
                  setPage(1);
                }}
                size="sm"
                fullWidth
              />
            </div>
          </div>

          <span className="text-[11px] text-slate-400">
            활성 토글로 사용 여부를 즉시 전환할 수 있습니다.
          </span>
        </div>

        {/* 데이터 테이블 */}
        <div className="flex-1 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                <th className="px-4 py-3 whitespace-nowrap">유형명/코드</th>
                <th className="px-4 py-3 whitespace-nowrap">유급/무급</th>
                <th className="px-4 py-3 whitespace-nowrap">차감대상</th>
                <th className="px-4 py-3 whitespace-nowrap">단위/기본차감</th>
                <th className="px-4 py-3 whitespace-nowrap">공휴일제외</th>
                <th className="px-4 py-3 whitespace-nowrap">활성</th>
                <th className="px-4 py-3 text-right whitespace-nowrap print:hidden">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-400">
                    <div className="flex items-center justify-center gap-2">
                      <RefreshCw className="h-5 w-5 animate-spin text-sky-600" />
                      <span className="font-medium">휴가 유형을 불러오는 중...</span>
                    </div>
                  </td>
                </tr>
              ) : pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center">
                      <ClipboardList className="h-10 w-10 text-slate-300 mb-2 stroke-1" />
                      <p className="font-semibold text-slate-600 text-sm">
                        조건에 맞는 휴가 유형이 없습니다.
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        검색어 또는 필터 조건을 확인해 주세요.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedItems.map((item) => {
                  const payBadge = PAY_TYPE_BADGE[item.payType] || PAY_TYPE_BADGE.PAID;
                  const poolBadge = POOL_BADGE[item.deductPool] || POOL_BADGE.ANNUAL;
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors duration-100 hover:bg-slate-50/80 bg-white"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {item.name}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                            {item.code}
                          </span>
                          {item.isSystem && (
                            <span className="rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10px] font-medium text-[#0071e3]">
                              기본
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {item.description}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${payBadge.cls}`}
                        >
                          {payBadge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${poolBadge.cls}`}
                        >
                          {poolBadge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                        {UNIT_LABELS[item.unitType]} ·{' '}
                        {Math.round((item.defaultMinutes / 60) * 100) / 100}시간 (
                        {item.defaultMinutes}분)
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                        {item.excludeHolidays ? '제외' : '포함(역일)'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <ToggleSwitch
                          checked={item.isActive}
                          onChange={() => handleToggleActive(item)}
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap print:hidden">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            title="수정"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={item.isSystem}
                            onClick={() => handleDelete(item)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30"
                            title={
                              item.isSystem
                                ? '시스템 기본 유형은 삭제할 수 없습니다.'
                                : '삭제'
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

        {/* 하단 페이지네이션 바 (pageSize = 10) */}
        <div className="px-5 py-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white text-xs text-slate-500 print:hidden">
          <div>
            총 <span className="font-semibold text-slate-800">{filtered.length}</span>건 중{' '}
            <span className="font-semibold text-slate-800">
              {filtered.length === 0 ? 0 : (Math.min(page, totalPages) - 1) * pageSize + 1}
              ~
              {Math.min(Math.min(page, totalPages) * pageSize, filtered.length)}
            </span>
            건 표시
          </div>

          {filtered.length > 0 && (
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
                const isActive = p === Math.min(page, totalPages);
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

      {/* 등록/수정 모달 (부서 추가 모달 스타일) */}
      <ConsoleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        closeDisabled={submitting}
        maxWidthClass="max-w-lg"
        icon={<ClipboardList className="h-4 w-4" />}
        title={editing ? '휴가 유형 수정' : '새 휴가 유형 등록'}
        subtitle={
          editing
            ? '기존 휴가 유형의 유급/무급 및 차감 기준을 수정합니다.'
            : '연차·대체휴가·무급 등 새 휴가 유형을 등록합니다.'
        }
        footer={
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
            >
              취소
            </button>
            <button
              type="submit"
              form="console-leave-type-save-form"
              disabled={submitting}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-50"
            >
              {submitting ? '저장 중...' : '저장'}
            </button>
          </>
        }
      >
        <form
          id="console-leave-type-save-form"
          onSubmit={handleSubmit}
          className="p-6 space-y-4"
        >
          <div className="rounded-2xl bg-white border border-black/[0.08]">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
              휴가 유형 정보
            </div>
            <div className="divide-y divide-black/[0.05] text-[13px]">
              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  유형 코드 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editing)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="예: REFRESH_PAID"
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] font-mono text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none disabled:bg-[#f5f5f7] disabled:text-[#86868b] transition"
                />
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  유형명 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="예: 리프레시 휴가"
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <span className="text-[#86868b] text-xs w-24 shrink-0">
                  유급/무급 <span className="text-[#ff3b30]">*</span>
                </span>
                <div className="flex-1 min-w-0 grid grid-cols-2 gap-2">
                  {(['PAID', 'UNPAID'] as LeavePayType[]).map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => setPayType(pt)}
                      className={`h-8 rounded-lg border text-xs font-semibold transition-colors ${
                        payType === pt
                          ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
                          : 'border-black/[0.12] bg-white text-[#6e6e73] hover:bg-black/[0.02]'
                      }`}
                    >
                      {pt === 'PAID' ? '유급 (PAID)' : '무급 (UNPAID)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">
                  차감 대상 <span className="text-[#ff3b30]">*</span>
                </label>
                <div className="flex-1 min-w-0">
                  <SelectDropdown
                    options={[
                      { value: 'ANNUAL', label: '연차 차감' },
                      { value: 'COMPENSATORY', label: '대체휴가 차감' },
                      { value: 'NONE', label: '미차감' },
                    ]}
                    value={deductPool}
                    onChange={(val) => setDeductPool(val as LeaveDeductPool)}
                    size="sm"
                    fullWidth
                  />
                </div>
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">사용 단위</label>
                <div className="flex-1 min-w-0">
                  <SelectDropdown
                    options={[
                      { value: 'FULL_DAY', label: '종일' },
                      { value: 'HALF_DAY', label: '반차' },
                      { value: 'HOURLY', label: '시간' },
                    ]}
                    value={unitType}
                    onChange={(val) => setUnitType(val as LeaveUnitType)}
                    size="sm"
                    fullWidth
                  />
                </div>
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">기본 차감(h)</label>
                <input
                  type="number"
                  min={0}
                  max={24}
                  step={0.5}
                  value={defaultHours}
                  onChange={(e) => setDefaultHours(Number(e.target.value))}
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">정렬 순서</label>
                <input
                  type="number"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(Number(e.target.value))}
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>

              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">설명</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="휴가 유형 설명 (선택)"
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>

              <div className="px-4 py-3 flex items-center gap-3">
                <span className="text-[#86868b] text-xs w-24 shrink-0">공휴일 제외</span>
                <ToggleSwitch
                  checked={excludeHolidays}
                  onChange={setExcludeHolidays}
                  label="공휴일·주말 제외 (비활성 시 역일 기준)"
                  showStatusText={false}
                />
              </div>
            </div>
          </div>
        </form>
      </ConsoleModal>
    </div>
  );
}
