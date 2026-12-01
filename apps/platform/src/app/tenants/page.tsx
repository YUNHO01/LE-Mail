'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import { SelectDropdown, SelectDropdownOption } from '@/components/SelectDropdown';
import type { SystemLicenseInfo } from '@lemail/shared-types';
import {
  AlertCircle,
  Building2,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

interface TenantItem {
  id: string;
  slug: string;
  name: string;
  status: string;
  deploymentMode: string;
  planCode: string;
  planName: string;
  seatCount: number;
  activeUsers: number;
  storageUsedBytes: number;
  mcpCallCount: number;
  createdAt: string;
}

interface PlanItem {
  id: string;
  code: string;
  name: string;
}

const DEFAULT_PLAN_OPTIONS: SelectDropdownOption[] = [
  { value: 'FREE', label: 'FREE' },
  { value: 'STANDARD_30G', label: '30GB 요금제' },
  { value: 'ENTERPRISE_1T', label: '1TB 요금제' },
  { value: 'PARTNER', label: '파트너 요금제' },
];

const STATUS_OPTIONS: SelectDropdownOption[] = [
  { value: 'ACTIVE', label: '활성 (ACTIVE)' },
  { value: 'SUSPENDED', label: '정지 (SUSPENDED)' },
  { value: 'PENDING', label: '대기 (PENDING)' },
];

export default function PlatformTenantsPage() {
  const router = useRouter();
  const [items, setItems] = useState<TenantItem[]>([]);
  const [totalTenants, setTotalTenants] = useState(0);
  const [totalAllocatedSeats, setTotalAllocatedSeats] = useState(0);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [licenseInfo, setLicenseInfo] = useState<SystemLicenseInfo | null>(null);

  // 생성 모달 상태
  const [showCreate, setShowCreate] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createForm, setCreateForm] = useState({
    slug: '',
    name: '',
    adminEmail: '',
    adminPassword: '',
    planCode: 'FREE',
    seatCount: 10,
  });
  const [createError, setCreateError] = useState('');

  // 수정 모달 상태
  const [editingTenant, setEditingTenant] = useState<TenantItem | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    status: 'ACTIVE',
    planCode: 'FREE',
    seatCount: 10,
    adminPassword: '',
  });
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editError, setEditError] = useState('');

  const loadTenants = useCallback(async () => {
    const res = await fetch('/api/platform/tenants');
    if (res.status === 401 || res.status === 403) {
      router.push('/login');
      return;
    }
    const json = await res.json().catch(() => null);
    if (json?.items) {
      setItems(json.items);
      setTotalTenants(json.total ?? json.items.length);
      const fallbackSum = (json.items as TenantItem[]).reduce(
        (acc, t) => acc + (t.seatCount || 0),
        0,
      );
      setTotalAllocatedSeats(json.totalAllocatedSeats ?? fallbackSum);
    }
  }, [router]);

  const loadLicenseAndPlans = useCallback(async () => {
    const [licRes, planRes] = await Promise.all([
      fetch('/api/platform/license/status'),
      fetch('/api/platform/plans'),
    ]);
    if (licRes.status === 401 || licRes.status === 403) {
      router.push('/login');
      return;
    }
    if (licRes.ok) {
      setLicenseInfo(await licRes.json().catch(() => null));
    }
    if (planRes.ok) {
      const pJson = await planRes.json().catch(() => null);
      if (Array.isArray(pJson)) setPlans(pJson);
    }
  }, [router]);

  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  useEffect(() => {
    loadLicenseAndPlans();
  }, [loadLicenseAndPlans]);

  const planOptions: SelectDropdownOption[] = useMemo(() => {
    if (plans.length > 0) {
      return plans.map((p) => ({
        value: p.code,
        label: `${p.name} (${p.code})`,
      }));
    }
    return DEFAULT_PLAN_OPTIONS;
  }, [plans]);

  const openCreateModal = () => {
    setCreateError('');
    setCreateForm({
      slug: '',
      name: '',
      adminEmail: '',
      adminPassword: '',
      planCode: planOptions[0]?.value || 'FREE',
      seatCount: 10,
    });
    setShowCreate(true);
  };

  const openEditModal = (t: TenantItem) => {
    setEditError('');
    setShowEditPassword(false);
    setEditingTenant(t);
    setEditForm({
      name: t.name,
      status: t.status,
      planCode: t.planCode || 'FREE',
      seatCount: t.seatCount ?? 10,
      adminPassword: '',
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createSubmitting) return;
    setCreateError('');

    const requestedSeats = Number(createForm.seatCount) || 0;
    if (requestedSeats < 1) {
      setCreateError('할당 사용자 수는 최소 1명 이상이어야 합니다.');
      return;
    }
    if (maxUsers > 0 && requestedSeats > remainingUsers) {
      setCreateError(
        `라이선스 정원(${maxUsers}명)을 초과하여 할당할 수 없습니다. 현재 할당 가능한 잔여 사용자 수는 ${remainingUsers}명입니다.`,
      );
      return;
    }

    setCreateSubmitting(true);
    try {
      const res = await fetch('/api/platform/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...createForm,
          seatCount: Number(createForm.seatCount) || 10,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(json?.message || '테넌트 생성에 실패했습니다.');
        return;
      }
      setShowCreate(false);
      await Promise.all([loadTenants(), loadLicenseAndPlans()]);
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant || editSubmitting) return;
    setEditError('');

    const trimmedPw = editForm.adminPassword.trim();
    if (trimmedPw.length > 0 && trimmedPw.length < 6) {
      setEditError('관리자 비밀번호는 최소 6자 이상이어야 합니다.');
      return;
    }

    const requestedSeats = Number(editForm.seatCount) || 0;
    if (requestedSeats < 1) {
      setEditError('할당 사용자 수는 최소 1명 이상이어야 합니다.');
      return;
    }
    const maxAssignableForEdit =
      maxUsers > 0
        ? Math.max(0, maxUsers - (totalAllocatedSeats - (editingTenant.seatCount ?? 0)))
        : undefined;
    if (maxAssignableForEdit !== undefined && requestedSeats > maxAssignableForEdit) {
      setEditError(
        `라이선스 정원(${maxUsers}명)을 초과하여 할당할 수 없습니다. 이 테넌트에 할당 가능한 최대 사용자 수는 ${maxAssignableForEdit}명입니다.`,
      );
      return;
    }

    setEditSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        name: editForm.name,
        status: editForm.status,
        planCode: editForm.planCode,
        seatCount: Number(editForm.seatCount) || 10,
      };
      if (trimmedPw.length > 0) {
        payload.adminPassword = trimmedPw;
      }

      const res = await fetch(`/api/platform/tenants/${editingTenant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError(json?.message || '테넌트 정보 수정에 실패했습니다.');
        return;
      }
      setEditingTenant(null);
      await Promise.all([loadTenants(), loadLicenseAndPlans()]);
    } finally {
      setEditSubmitting(false);
    }
  };

  const toggleStatus = async (t: TenantItem) => {
    const nextStatus = t.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await fetch(`/api/platform/tenants/${t.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    loadTenants();
  };

  const maxUsers = licenseInfo?.maxUsers ?? 0;
  const currentUsers = licenseInfo?.currentUsers ?? 0;
  const remainingUsers = maxUsers > 0 ? Math.max(0, maxUsers - totalAllocatedSeats) : 0;
  const usagePercent =
    maxUsers > 0 ? Math.min(100, Math.round((totalAllocatedSeats / maxUsers) * 100)) : 0;
  const editMaxAssignable =
    editingTenant && maxUsers > 0
      ? Math.max(0, maxUsers - (totalAllocatedSeats - (editingTenant.seatCount ?? 0)))
      : undefined;

  return (
    <PlatformShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-black/[0.06]">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">테넌트 관리</h1>
            <p className="text-sm text-[#86868b] mt-1">
              전체 가입 조직(자회사 포함) 조회, 신규 생성, 정보 수정 및 전체 라이선스 사용 가능 정원을 관리합니다.
            </p>
          </div>
          <button onClick={openCreateModal} className="btn btn-primary gap-1.5 self-start sm:self-auto">
            <Plus className="h-4 w-4" />
            <span>테넌트 생성</span>
          </button>
        </div>

        {/* 전체 라이선스 사용 가능 카운트 요약 */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-[#86868b]">전체 테넌트 수</div>
              <div className="mt-1 text-xl font-bold text-[#1d1d1f]">{totalTenants}개</div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-[#0071e3]">
              <Building2 className="h-5 w-5" />
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-medium text-[#86868b]">전체 할당 사용자 / 라이선스 정원</div>
              <Users className="h-4 w-4 text-[#0071e3]" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-[#0071e3]">{totalAllocatedSeats}</span>
              <span className="text-xs text-[#6e6e73]">/ {maxUsers > 0 ? `${maxUsers}명` : '-'}</span>
              <span className="text-[11px] text-[#86868b] ml-auto">
                (실제 활성: {currentUsers}명)
              </span>
            </div>
            {maxUsers > 0 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${
                    usagePercent >= 95
                      ? 'bg-rose-500'
                      : usagePercent >= 80
                        ? 'bg-amber-500'
                        : 'bg-[#0071e3]'
                  }`}
                  style={{ width: `${usagePercent}%` }}
                />
              </div>
            )}
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-[#86868b]">전체 사용 가능 잔여 수</div>
              <div
                className={`mt-1 text-xl font-bold ${
                  !licenseInfo?.isValid || remainingUsers === 0 ? 'text-rose-600' : 'text-emerald-600'
                }`}
              >
                {licenseInfo ? `${remainingUsers}명` : '-'}
              </div>
            </div>
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                !licenseInfo?.isValid || remainingUsers === 0
                  ? 'bg-rose-50 text-rose-600'
                  : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              <UserCheck className="h-5 w-5" />
            </div>
          </div>
        </div>

        {licenseInfo && !licenseInfo.isValid && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{licenseInfo.message}</span>
          </div>
        )}

        {/* 테넌트 목록 테이블 */}
        <div className="overflow-hidden rounded-xl border border-black/[0.08] bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/80 text-xs font-semibold uppercase text-[#86868b] border-b border-black/[0.06]">
              <tr>
                <th className="px-4 py-3">조직명 (slug)</th>
                <th className="px-4 py-3">플랜</th>
                <th className="px-4 py-3">활성 사용자 / 할당 사용자 수</th>
                <th className="px-4 py-3">MCP 호출</th>
                <th className="px-4 py-3">상태</th>
                <th className="px-4 py-3 text-right">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {items.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-4 py-3 font-medium text-[#1d1d1f]">
                    {t.name} <span className="text-xs text-[#86868b]">({t.slug})</span>
                  </td>
                  <td className="px-4 py-3 text-[#1d1d1f]">{t.planName}</td>
                  <td className="px-4 py-3 text-[#1d1d1f]">
                    {t.activeUsers} / {t.seatCount}명
                  </td>
                  <td className="px-4 py-3 text-[#1d1d1f]">{t.mcpCallCount.toLocaleString()}건</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        t.status === 'ACTIVE'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                          : 'bg-amber-50 text-amber-700 border border-amber-200/60'
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(t)}
                        className="btn-sm btn-secondary gap-1"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>수정</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(t)}
                        className="btn-sm btn-secondary"
                      >
                        {t.status === 'ACTIVE' ? '정지' : '활성화'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-[#86868b]">
                    등록된 테넌트가 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 신규 테넌트 생성 팝업 모달 */}
      {showCreate && (
        <div
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-black/[0.06]">
              <div>
                <h2 className="text-base font-bold text-[#1d1d1f]">신규 테넌트 생성</h2>
                <p className="text-xs text-[#86868b] mt-0.5">
                  현재 전체 사용 가능 잔여 정원: {remainingUsers}명 (기본 관리자 1명 생성 포함)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-4">
              {createError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">테넌트 식별자 (slug)</label>
                  <input
                    required
                    placeholder="예: acme"
                    value={createForm.slug}
                    onChange={(e) => setCreateForm({ ...createForm, slug: e.target.value })}
                    className="form-input w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">조직명</label>
                  <input
                    required
                    placeholder="예: (주)에이씨엠이"
                    value={createForm.name}
                    onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                    className="form-input w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">관리자 이메일</label>
                  <input
                    required
                    type="email"
                    placeholder="admin@acme.com"
                    value={createForm.adminEmail}
                    onChange={(e) => setCreateForm({ ...createForm, adminEmail: e.target.value })}
                    className="form-input w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">초기 비밀번호 (6자+)</label>
                  <input
                    required
                    type="password"
                    placeholder="초기 비밀번호"
                    value={createForm.adminPassword}
                    onChange={(e) => setCreateForm({ ...createForm, adminPassword: e.target.value })}
                    className="form-input w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">요금제</label>
                  <SelectDropdown
                    options={planOptions}
                    value={createForm.planCode}
                    onChange={(val) => setCreateForm({ ...createForm, planCode: val })}
                    size="md"
                    fullWidth
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">할당 사용자 수</label>
                  <input
                    type="number"
                    min={1}
                    max={maxUsers > 0 ? Math.max(1, remainingUsers) : undefined}
                    value={createForm.seatCount}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, seatCount: Number(e.target.value) || 1 })
                    }
                    className="form-input w-full"
                  />
                  {maxUsers > 0 && (
                    <p className="text-[11px] text-[#86868b]">
                      할당 가능 잔여: <span className="font-semibold text-[#1d1d1f]">{remainingUsers}명</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  disabled={createSubmitting}
                  onClick={() => setShowCreate(false)}
                  className="btn btn-secondary"
                >
                  취소
                </button>
                <button type="submit" disabled={createSubmitting} className="btn btn-primary px-5">
                  {createSubmitting ? '생성 중...' : '생성'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 테넌트 정보 수정 팝업 모달 */}
      {editingTenant && (
        <div
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-black/[0.06]">
              <div>
                <h2 className="text-base font-bold text-[#1d1d1f]">테넌트 정보 수정</h2>
                <p className="text-xs text-[#86868b] mt-0.5">
                  식별자: <code>{editingTenant.slug}</code> · 현재 활성 사용자: {editingTenant.activeUsers}명
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleUpdate} className="p-6 space-y-4">
              {editError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">조직명</label>
                  <input
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="form-input w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">요금제</label>
                  <SelectDropdown
                    options={planOptions}
                    value={editForm.planCode}
                    onChange={(val) => setEditForm({ ...editForm, planCode: val })}
                    size="md"
                    fullWidth
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">할당 사용자 수</label>
                  <input
                    type="number"
                    min={1}
                    max={editMaxAssignable}
                    value={editForm.seatCount}
                    onChange={(e) =>
                      setEditForm({ ...editForm, seatCount: Number(e.target.value) || 1 })
                    }
                    className="form-input w-full"
                  />
                  {editMaxAssignable !== undefined && (
                    <p className="text-[11px] text-[#86868b]">
                      할당 가능 최대: <span className="font-semibold text-[#1d1d1f]">{editMaxAssignable}명</span>
                    </p>
                  )}
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">상태</label>
                  <SelectDropdown
                    options={STATUS_OPTIONS}
                    value={editForm.status}
                    onChange={(val) => setEditForm({ ...editForm, status: val })}
                    size="md"
                    fullWidth
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">
                    관리자 비밀번호 재설정 <span className="font-normal text-[#86868b]">(선택)</span>
                  </label>
                  <div className="relative flex items-center gap-1.5">
                    <input
                      type={showEditPassword ? 'text' : 'password'}
                      value={editForm.adminPassword}
                      onChange={(e) => setEditForm({ ...editForm, adminPassword: e.target.value })}
                      placeholder="변경할 경우에만 입력 (6자 이상)"
                      autoComplete="new-password"
                      className="form-input w-full"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword((v) => !v)}
                      className="btn-sm btn-secondary shrink-0"
                      title={showEditPassword ? '숨기기' : '표시'}
                    >
                      {showEditPassword ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  disabled={editSubmitting}
                  onClick={() => setEditingTenant(null)}
                  className="btn btn-secondary"
                >
                  취소
                </button>
                <button type="submit" disabled={editSubmitting} className="btn btn-primary px-5">
                  {editSubmitting ? '저장 중...' : '저장'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </PlatformShell>
  );
}
