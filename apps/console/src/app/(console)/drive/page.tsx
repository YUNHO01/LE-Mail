'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { fetchApi } from '@/lib/api';
import { PageHeader, SearchInput, TableUtilityButtons } from '@/components/common';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import {
  HardDrive,
  RefreshCw,
  SlidersHorizontal,
  Users,
  FileText,
  Gauge,
} from 'lucide-react';

interface AdminDriveSummary {
  totalUsedBytes: number;
  totalFileCount: number;
  tenantStorageLimitBytes: number | null;
  tenantStorageUsedBytes: number;
  usageRatioPercent: number;
  usersWithCustomQuotaCount: number;
}

interface AdminDriveUser {
  id: string;
  email: string;
  name: string;
  departmentName?: string | null;
  driveUsedBytes: number;
  driveQuotaBytes: number | null;
  isActive: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export default function ConsoleDrivePage() {
  const [summary, setSummary] = useState<AdminDriveSummary | null>(null);
  const [users, setUsers] = useState<AdminDriveUser[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Quota modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [targetUser, setTargetUser] = useState<AdminDriveUser | null>(null);
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [quotaMode, setQuotaMode] = useState<'inherit' | 'custom'>('inherit');
  const [quotaGbInput, setQuotaGbInput] = useState('10');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [sumRes, usersRes] = await Promise.all([
        fetchApi<AdminDriveSummary>('/admin/drive/summary'),
        fetchApi<AdminDriveUser[]>(
          `/admin/drive/users${search ? `?search=${encodeURIComponent(search)}` : ''}`,
        ),
      ]);
      setSummary(sumRes);
      setUsers(Array.isArray(usersRes) ? usersRes : []);
      setSelectedIds([]);
    } catch (err: any) {
      alert(err.message || '드라이브 현황 조회 실패');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const allSelected = useMemo(
    () => users.length > 0 && users.every((u) => selectedIds.includes(u.id)),
    [users, selectedIds],
  );

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(users.map((u) => u.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const openSingleQuotaModal = (u: AdminDriveUser) => {
    setIsBulkMode(false);
    setTargetUser(u);
    if (u.driveQuotaBytes === null || u.driveQuotaBytes === undefined) {
      setQuotaMode('inherit');
      setQuotaGbInput('10');
    } else {
      setQuotaMode('custom');
      setQuotaGbInput(String(Math.max(1, Math.round((u.driveQuotaBytes / 1024 ** 3) * 10) / 10)));
    }
    setModalOpen(true);
  };

  const openBulkQuotaModal = () => {
    if (selectedIds.length === 0) return;
    setIsBulkMode(true);
    setTargetUser(null);
    setQuotaMode('inherit');
    setQuotaGbInput('10');
    setModalOpen(true);
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    let driveQuotaBytes: number | null = null;
    if (quotaMode === 'custom') {
      const gb = Number(quotaGbInput);
      if (!Number.isFinite(gb) || gb <= 0) {
        alert('올바른 용량(GB)을 입력해 주세요.');
        return;
      }
      driveQuotaBytes = Math.round(gb * 1024 ** 3);
    }

    try {
      setSaving(true);
      if (isBulkMode) {
        await fetchApi('/admin/drive/users/bulk-quota', {
          method: 'POST',
          body: JSON.stringify({
            userIds: selectedIds,
            driveQuotaBytes,
          }),
        });
      } else if (targetUser) {
        await fetchApi(`/admin/drive/users/${targetUser.id}/quota`, {
          method: 'PATCH',
          body: JSON.stringify({ driveQuotaBytes }),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || '용량 설정 저장 실패');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="드라이브 관리"
        subtitle="테넌트 드라이브 사용량 현황을 확인하고 사용자별 개별 저장 용량 상한을 지정합니다."
        action={
          <div className="flex items-center gap-2">
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={openBulkQuotaModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>선택 용량 일괄 지정 ({selectedIds.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>새로고침</span>
            </button>
          </div>
        }
      />

      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <HardDrive className="h-4 w-4 text-[#0071e3]" />
              <span>드라이브 총 사용량</span>
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900">
              {formatBytes(summary.totalUsedBytes)}
            </div>
            <div className="mt-1 text-xs text-slate-400">
              테넌트 한도: {summary.tenantStorageLimitBytes ? formatBytes(summary.tenantStorageLimitBytes) : '무제한'}
            </div>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <FileText className="h-4 w-4 text-emerald-600" />
              <span>저장된 파일 수</span>
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900">
              {summary.totalFileCount.toLocaleString()}건
            </div>
            <div className="mt-1 text-xs text-slate-400">휴지통 포함 논리 파일 수</div>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Gauge className="h-4 w-4 text-amber-600" />
              <span>테넌트 한도 대비 비중</span>
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900">
              {summary.usageRatioPercent}%
            </div>
            <div className="mt-1 text-xs text-slate-400">
              전체 테넌트 사용: {formatBytes(summary.tenantStorageUsedBytes)}
            </div>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-white p-4 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Users className="h-4 w-4 text-violet-600" />
              <span>개별 상한 지정 사용자</span>
            </div>
            <div className="mt-2 text-xl font-bold text-slate-900">
              {summary.usersWithCustomQuotaCount}명
            </div>
            <div className="mt-1 text-xs text-slate-400">미지정 시 테넌트 통합 한도 공유</div>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-black/[0.08] bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] px-4 py-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="이름 또는 이메일로 검색..."
          />
          <div className="text-xs text-slate-500">총 {users.length}명</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-black/[0.06] bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </th>
                <th className="px-4 py-3">사용자</th>
                <th className="px-4 py-3">부서</th>
                <th className="px-4 py-3">사용량</th>
                <th className="px-4 py-3">할당 상한</th>
                <th className="px-4 py-3 text-right">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                    불러오는 중...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                    표시할 사용자가 없습니다.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(u.id)}
                        onChange={() => toggleSelect(u.id)}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{u.name}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.departmentName || '-'}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {formatBytes(u.driveUsedBytes)}
                    </td>
                    <td className="px-4 py-3">
                      {u.driveQuotaBytes !== null ? (
                        <span className="inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700">
                          {formatBytes(u.driveQuotaBytes)}
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                          테넌트 한도 공유
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openSingleQuotaModal(u)}
                        className="rounded-lg border border-black/[0.08] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                      >
                        용량 지정
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConsoleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={isBulkMode ? `선택 사용자(${selectedIds.length}명) 용량 일괄 지정` : `${targetUser?.name} 드라이브 용량 지정`}
      >
        <form onSubmit={handleSaveQuota} className="space-y-4">
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="radio"
                name="quotaMode"
                checked={quotaMode === 'inherit'}
                onChange={() => setQuotaMode('inherit')}
              />
              <span>테넌트 통합 한도 공유 (개별 상한 해제)</span>
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="radio"
                name="quotaMode"
                checked={quotaMode === 'custom'}
                onChange={() => setQuotaMode('custom')}
              />
              <span>개별 용량 상한 지정 (GB)</span>
            </label>
          </div>

          {quotaMode === 'custom' && (
            <div>
              <label className="block text-xs font-semibold text-slate-600">최대 허용 용량 (GB)</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={quotaGbInput}
                onChange={(e) => setQuotaGbInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0071e3]"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
            >
              {saving ? '저장 중...' : '저장'}
            </button>
          </div>
        </form>
      </ConsoleModal>
    </div>
  );
}
