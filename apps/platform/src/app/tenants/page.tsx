'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import { SelectDropdown, SelectDropdownOption } from '@/components/SelectDropdown';
import { Modal } from '@/components/Modal';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import type { SystemLicenseInfo } from '@lemail/shared-types';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  UserCheck,
  Users,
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
  mailUsedBytes: number;
  nonMailUsedBytes: number;
  mailboxQuotaTotalMb: number;
  effectiveAllocatedBytes: number;
  remainingStorageBytes: number | null;
  isOverAllocated: boolean;
  storageLimitBytes: number | null;
  storageOverrideMode: 'INHERIT' | 'TOTAL' | 'PER_USER' | 'UNLIMITED';
  storageOverrideBytes: number | null;
  sortOrder: number;
  sharedOrgCount: number;
  mcpCallCount: number;
  createdAt: string;
}

interface OrgSharingTargetItem {
  tenantId: string;
  slug: string;
  name: string;
  status: string;
  sortOrder: number;
  enabled: boolean;
}

type StorageOverrideMode = 'INHERIT' | 'TOTAL' | 'PER_USER' | 'UNLIMITED';

const STORAGE_OVERRIDE_OPTIONS: SelectDropdownOption<StorageOverrideMode>[] = [
  { value: 'INHERIT', label: '요금제 기본값 사용' },
  { value: 'TOTAL', label: '총 용량 직접 지정 (GB)' },
  { value: 'PER_USER', label: '1인당 용량 직접 지정 (GB)' },
  { value: 'UNLIMITED', label: '무제한' },
];

const GB_BYTES = 1024 ** 3;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const gb = bytes / GB_BYTES;
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 1 : 2)} GB`;
  const mb = bytes / (1024 ** 2);
  return `${mb.toFixed(1)} MB`;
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
  const [loading, setLoading] = useState(true);
  const [reordering, setReordering] = useState(false);

  // 조직공유 팝업 상태
  const [orgSharingTenant, setOrgSharingTenant] = useState<TenantItem | null>(null);
  const [orgSharingTargets, setOrgSharingTargets] = useState<OrgSharingTargetItem[]>([]);
  const [orgSharingLoading, setOrgSharingLoading] = useState(false);
  const [orgSharingSaving, setOrgSharingSaving] = useState(false);
  const [orgSharingError, setOrgSharingError] = useState('');
  const [totalTenants, setTotalTenants] = useState(0);
  const [totalAllocatedSeats, setTotalAllocatedSeats] = useState(0);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [licenseInfo, setLicenseInfo] = useState<SystemLicenseInfo | null>(null);

  // 검색/필터 & 페이지 알림
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [planFilter, setPlanFilter] = useState('ALL');
  const [pageNotice, setPageNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 상태 변경 확인 모달
  const [statusTarget, setStatusTarget] = useState<TenantItem | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  // 생성 모달 상태
  const [showCreate, setShowCreate] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createForm, setCreateForm] = useState({
    slug: '',
    name: '',
    adminEmail: '',
    adminPassword: '',
    planCode: 'FREE',
    seatCount: '10',
    storageOverrideMode: 'INHERIT' as StorageOverrideMode,
    storageGb: '50',
  });
  const [createError, setCreateError] = useState('');

  // 수정 모달 상태
  const [editingTenant, setEditingTenant] = useState<TenantItem | null>(null);
  const [editTab, setEditTab] = useState<'general' | 'operations'>('general');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    status: 'ACTIVE',
    planCode: 'FREE',
    seatCount: '10',
    adminPassword: '',
    storageOverrideMode: 'INHERIT' as StorageOverrideMode,
    storageGb: '50',
  });
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editError, setEditError] = useState('');
  const [reconciling, setReconciling] = useState(false);
  const [reconcileNotice, setReconcileNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [bulkQuotaMb, setBulkQuotaMb] = useState<string>('512');
  const [bulkQuotaSaving, setBulkQuotaSaving] = useState(false);

  const loadTenants = useCallback(async (): Promise<TenantItem[] | null> => {
    try {
      const res = await fetch('/api/platform/tenants');
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return null;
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
        return json.items as TenantItem[];
      }
      return null;
    } finally {
      setLoading(false);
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
      seatCount: '10',
      storageOverrideMode: 'INHERIT',
      storageGb: '50',
    });
    setShowCreate(true);
  };

  const openOrgSharingModal = async (t: TenantItem) => {
    setOrgSharingTenant(t);
    setOrgSharingTargets([]);
    setOrgSharingError('');
    setOrgSharingLoading(true);
    try {
      const res = await fetch(`/api/platform/tenants/${t.id}/org-sharing`);
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setOrgSharingError(json?.message || '조직공유 설정을 불러오지 못했습니다.');
        return;
      }
      setOrgSharingTargets(Array.isArray(json) ? json : []);
    } finally {
      setOrgSharingLoading(false);
    }
  };

  const handleToggleOrgSharingTarget = (targetTenantId: string) => {
    setOrgSharingTargets((prev) =>
      prev.map((item) =>
        item.tenantId === targetTenantId ? { ...item, enabled: !item.enabled } : item,
      ),
    );
  };

  const handleSaveOrgSharing = async () => {
    if (!orgSharingTenant || orgSharingSaving) return;
    setOrgSharingSaving(true);
    setOrgSharingError('');
    try {
      const targetTenantIds = orgSharingTargets
        .filter((item) => item.enabled)
        .map((item) => item.tenantId);
      const res = await fetch(`/api/platform/tenants/${orgSharingTenant.id}/org-sharing`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetTenantIds }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setOrgSharingError(json?.message || '조직공유 설정 저장에 실패했습니다.');
        return;
      }
      const savedName = orgSharingTenant.name;
      setOrgSharingTenant(null);
      setPageNotice({
        type: 'success',
        text: `'${savedName}' 테넌트의 조직공유 설정(${targetTenantIds.length}개 대상)을 저장했습니다.`,
      });
      await loadTenants();
    } finally {
      setOrgSharingSaving(false);
    }
  };

  const handleMoveTenant = async (index: number, direction: -1 | 1) => {
    if (reordering) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= items.length) return;
    const prevItems = items;
    const nextItems = [...items];
    const [moved] = nextItems.splice(index, 1);
    nextItems.splice(targetIdx, 0, moved);
    setItems(nextItems.map((item, idx) => ({ ...item, sortOrder: idx })));
    setReordering(true);
    try {
      const res = await fetch('/api/platform/tenants/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantIds: nextItems.map((item) => item.id) }),
      });
      if (!res.ok) {
        setItems(prevItems);
        setPageNotice({ type: 'error', text: '테넌트 순서 저장에 실패했습니다.' });
        return;
      }
      setPageNotice({ type: 'success', text: '테넌트 표시 순서를 저장했습니다.' });
    } catch {
      setItems(prevItems);
      setPageNotice({ type: 'error', text: '테넌트 순서 저장 중 오류가 발생했습니다.' });
    } finally {
      setReordering(false);
    }
  };

  const openEditModal = (t: TenantItem) => {
    setEditError('');
    setReconcileNotice(null);
    setShowEditPassword(false);
    setEditTab('general');
    setEditingTenant(t);
    const avgMb =
      t.activeUsers > 0 && t.mailboxQuotaTotalMb > 0
        ? Math.max(1, Math.round(t.mailboxQuotaTotalMb / t.activeUsers))
        : 512;
    setBulkQuotaMb(String(avgMb));
    const mode = (t.storageOverrideMode || 'INHERIT') as StorageOverrideMode;
    const gb =
      t.storageOverrideBytes && t.storageOverrideBytes > 0
        ? Math.max(1, Math.round(t.storageOverrideBytes / GB_BYTES))
        : 50;
    setEditForm({
      name: t.name,
      status: t.status,
      planCode: t.planCode || 'FREE',
      seatCount: String(t.seatCount ?? 10),
      adminPassword: '',
      storageOverrideMode: mode,
      storageGb: String(gb),
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createSubmitting) return;
    setCreateError('');

    const trimmedSlug = createForm.slug.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(trimmedSlug)) {
      setCreateError('테넌트 식별자(slug)는 영문 소문자, 숫자, 하이픈(-)만 사용할 수 있습니다.');
      return;
    }

    const requestedSeats = Number(createForm.seatCount);
    if (!Number.isFinite(requestedSeats) || requestedSeats < 1) {
      setCreateError('할당 사용자 수는 최소 1명 이상이어야 합니다.');
      return;
    }
    if (maxUsers > 0 && requestedSeats > remainingUsers) {
      setCreateError(
        `라이선스 정원(${maxUsers}명)을 초과하여 할당할 수 없습니다. 현재 할당 가능한 잔여 사용자 수는 ${remainingUsers}명입니다.`,
      );
      return;
    }

    const storageGbNum = Number(createForm.storageGb);
    if (
      (createForm.storageOverrideMode === 'TOTAL' ||
        createForm.storageOverrideMode === 'PER_USER') &&
      (!Number.isFinite(storageGbNum) || storageGbNum < 1)
    ) {
      setCreateError('용량(GB)은 최소 1GB 이상이어야 합니다.');
      return;
    }

    setCreateSubmitting(true);
    try {
      const storageOverrideBytes =
        createForm.storageOverrideMode === 'TOTAL' || createForm.storageOverrideMode === 'PER_USER'
          ? Math.max(1, Math.round(storageGbNum)) * GB_BYTES
          : null;
      const res = await fetch('/api/platform/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: trimmedSlug,
          name: createForm.name.trim(),
          adminEmail: createForm.adminEmail.trim(),
          adminPassword: createForm.adminPassword,
          planCode: createForm.planCode,
          seatCount: Math.round(requestedSeats),
          storageOverrideMode: createForm.storageOverrideMode,
          storageOverrideBytes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(json?.message || '테넌트 생성에 실패했습니다.');
        return;
      }
      setShowCreate(false);
      setPageNotice({ type: 'success', text: `테넌트 '${createForm.name.trim()}'을(를) 생성했습니다.` });
      await Promise.all([loadTenants(), loadLicenseAndPlans()]);
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleReconcileStorage = async () => {
    if (!editingTenant || reconciling) return;
    setReconcileNotice(null);
    setReconciling(true);
    try {
      const res = await fetch(`/api/platform/tenants/${editingTenant.id}/storage/reconcile`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReconcileNotice({
          type: 'error',
          text: json?.message || '용량 재산정에 실패했습니다.',
        });
        return;
      }
      setReconcileNotice({
        type: 'success',
        text: `용량 재산정 완료 (메일 ${json.mailFileCount ?? 0}건, 총 ${formatBytes(json.totalUsedBytes ?? 0)})`,
      });
      const refreshed = await loadTenants();
      const updated = refreshed?.find((item) => item.id === editingTenant.id);
      if (updated) setEditingTenant(updated);
    } catch {
      setReconcileNotice({ type: 'error', text: '네트워크 연결 오류가 발생했습니다.' });
    } finally {
      setReconciling(false);
    }
  };

  const handleBulkMailboxQuota = async () => {
    if (!editingTenant || bulkQuotaSaving) return;
    setReconcileNotice(null);
    const quotaMbNum = Number(bulkQuotaMb);
    if (!Number.isFinite(quotaMbNum) || quotaMbNum < 1) {
      setReconcileNotice({ type: 'error', text: '메일함 용량은 최소 1 MB 이상이어야 합니다.' });
      return;
    }
    setBulkQuotaSaving(true);
    try {
      const res = await fetch(`/api/platform/tenants/${editingTenant.id}/mailbox-quota`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mailboxQuotaMb: Math.round(quotaMbNum) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReconcileNotice({
          type: 'error',
          text: json?.message || '메일함 용량 일괄 변경에 실패했습니다.',
        });
        return;
      }
      setReconcileNotice({
        type: 'success',
        text: `활성 사용자 ${json.updatedCount ?? 0}명의 메일함 용량을 ${Math.round(quotaMbNum)} MB로 일괄 변경했습니다.`,
      });
      const refreshed = await loadTenants();
      const updated = refreshed?.find((item) => item.id === editingTenant.id);
      if (updated) setEditingTenant(updated);
    } catch {
      setReconcileNotice({ type: 'error', text: '네트워크 연결 오류가 발생했습니다.' });
    } finally {
      setBulkQuotaSaving(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant || editSubmitting) return;
    setEditError('');

    const trimmedPw = editForm.adminPassword.trim();
    if (trimmedPw.length > 0 && trimmedPw.length < 6) {
      setEditError('관리자 비밀번호는 최소 6자 이상이어야 합니다.');
      setEditTab('operations');
      return;
    }

    const requestedSeats = Number(editForm.seatCount);
    if (!Number.isFinite(requestedSeats) || requestedSeats < 1) {
      setEditError('할당 사용자 수는 최소 1명 이상이어야 합니다.');
      setEditTab('general');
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
      setEditTab('general');
      return;
    }

    const storageGbNum = Number(editForm.storageGb);
    if (
      (editForm.storageOverrideMode === 'TOTAL' ||
        editForm.storageOverrideMode === 'PER_USER') &&
      (!Number.isFinite(storageGbNum) || storageGbNum < 1)
    ) {
      setEditError('용량(GB)은 최소 1GB 이상이어야 합니다.');
      setEditTab('general');
      return;
    }

    setEditSubmitting(true);
    try {
      const storageOverrideBytes =
        editForm.storageOverrideMode === 'TOTAL' || editForm.storageOverrideMode === 'PER_USER'
          ? Math.max(1, Math.round(storageGbNum)) * GB_BYTES
          : null;
      const payload: Record<string, unknown> = {
        name: editForm.name.trim(),
        status: editForm.status,
        planCode: editForm.planCode,
        seatCount: Math.round(requestedSeats),
        storageOverrideMode: editForm.storageOverrideMode,
        storageOverrideBytes,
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
      const updatedName = editForm.name.trim();
      setEditingTenant(null);
      setPageNotice({ type: 'success', text: `테넌트 '${updatedName}' 정보를 수정했습니다.` });
      await Promise.all([loadTenants(), loadLicenseAndPlans()]);
    } finally {
      setEditSubmitting(false);
    }
  };

  const confirmToggleStatus = async () => {
    if (!statusTarget || statusSubmitting) return;
    const nextStatus = statusTarget.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setStatusSubmitting(true);
    setPageNotice(null);
    try {
      const res = await fetch(`/api/platform/tenants/${statusTarget.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPageNotice({
          type: 'error',
          text: json?.message || '테넌트 상태 변경에 실패했습니다.',
        });
        return;
      }
      setPageNotice({
        type: 'success',
        text: `'${statusTarget.name}' 상태를 ${nextStatus === 'ACTIVE' ? '활성(ACTIVE)' : '정지(SUSPENDED)'}(으)로 변경했습니다.`,
      });
      setStatusTarget(null);
      await loadTenants();
    } catch {
      setPageNotice({ type: 'error', text: '네트워크 연결 오류가 발생했습니다.' });
    } finally {
      setStatusSubmitting(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (planFilter !== 'ALL' && t.planCode !== planFilter) return false;
      if (q) {
        const matchName = t.name.toLowerCase().includes(q);
        const matchSlug = t.slug.toLowerCase().includes(q);
        if (!matchName && !matchSlug) return false;
      }
      return true;
    });
  }, [items, searchQuery, statusFilter, planFilter]);

  const statusFilterOptions: SelectDropdownOption[] = useMemo(
    () => [
      { value: 'ALL', label: '전체 상태' },
      ...STATUS_OPTIONS,
    ],
    [],
  );

  const planFilterOptions: SelectDropdownOption[] = useMemo(
    () => [
      { value: 'ALL', label: '전체 요금제' },
      ...planOptions,
    ],
    [planOptions],
  );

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

        {pageNotice && (
          <div
            className={`flex items-center justify-between gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
              pageNotice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {pageNotice.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              )}
              <span>{pageNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setPageNotice(null)}
              className="text-[11px] opacity-70 hover:opacity-100"
            >
              닫기
            </button>
          </div>
        )}

        {/* 검색 및 필터 */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868b]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="조직명 또는 식별자(slug) 검색..."
              className="form-input w-full pl-9"
            />
          </div>
          <div className="flex items-center gap-2">
            <SelectDropdown
              options={statusFilterOptions}
              value={statusFilter}
              onChange={setStatusFilter}
              size="md"
              className="min-w-[140px]"
            />
            <SelectDropdown
              options={planFilterOptions}
              value={planFilter}
              onChange={setPlanFilter}
              size="md"
              className="min-w-[160px]"
            />
            {(searchQuery || statusFilter !== 'ALL' || planFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('ALL');
                  setPlanFilter('ALL');
                }}
                className="btn btn-secondary text-xs shrink-0"
              >
                초기화
              </button>
            )}
          </div>
        </div>

        {/* 테넌트 목록 테이블 */}
        <div className="overflow-hidden rounded-xl border border-black/[0.08] bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-slate-50/80 text-xs font-semibold uppercase text-[#86868b] border-b border-black/[0.06]">
                <tr>
                  <th className="px-3 py-3 w-20 text-center">순서</th>
                  <th className="px-4 py-3">조직명 (slug)</th>
                  <th className="px-4 py-3">플랜</th>
                  <th className="px-4 py-3">활성 / 할당 사용자</th>
                  <th className="px-4 py-3">사용 용량</th>
                  <th className="px-4 py-3">메일함 용량</th>
                  <th className="px-4 py-3">할당 용량</th>
                  <th className="px-4 py-3">남은 용량</th>
                  <th className="px-4 py-3">MCP 호출</th>
                  <th className="px-4 py-3">조직정보 공유</th>
                  <th className="px-4 py-3">상태</th>
                  <th className="px-4 py-3 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05]">
                {loading && items.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-10 text-center text-xs text-[#86868b]">
                      테넌트 목록을 불러오는 중...
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((t, idx) => {
                    const isFiltered = Boolean(
                      searchQuery || statusFilter !== 'ALL' || planFilter !== 'ALL',
                    );
                    return (
                    <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-3 py-3 text-center">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={isFiltered || reordering || idx === 0}
                            onClick={() => handleMoveTenant(idx, -1)}
                            title={isFiltered ? '검색/필터 해제 후 순서를 변경할 수 있습니다' : '위로 이동'}
                            className="rounded p-1 text-[#6e6e73] hover:bg-slate-100 hover:text-[#1d1d1f] disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isFiltered || reordering || idx === filteredItems.length - 1}
                            onClick={() => handleMoveTenant(idx, 1)}
                            title={isFiltered ? '검색/필터 해제 후 순서를 변경할 수 있습니다' : '아래로 이동'}
                            className="rounded p-1 text-[#6e6e73] hover:bg-slate-100 hover:text-[#1d1d1f] disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1d1d1f]">
                        {t.name} <span className="text-xs text-[#86868b]">({t.slug})</span>
                      </td>
                      <td className="px-4 py-3 text-[#1d1d1f]">{t.planName}</td>
                      <td className="px-4 py-3 text-[#1d1d1f]">
                        {t.activeUsers} / {t.seatCount}명
                      </td>
                      <td className="px-4 py-3 text-[#1d1d1f]">
                        <div>{formatBytes(t.storageUsedBytes)}</div>
                        {t.mailUsedBytes > 0 && (
                          <div className="text-[11px] text-[#86868b]">
                            메일 {formatBytes(t.mailUsedBytes)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#1d1d1f]">
                        {(() => {
                          const mailboxBytes = (t.mailboxQuotaTotalMb || 0) * 1024 * 1024;
                          const overLimit = Boolean(
                            t.storageLimitBytes && mailboxBytes > t.storageLimitBytes,
                          );
                          return (
                            <span className={overLimit ? 'text-amber-600 font-medium' : ''}>
                              {formatBytes(mailboxBytes)}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 text-[#1d1d1f]">
                        {t.storageLimitBytes ? formatBytes(t.storageLimitBytes) : '무제한'}
                      </td>
                      <td className="px-4 py-3 text-[#1d1d1f]">
                        {t.storageLimitBytes === null ? (
                          '무제한'
                        ) : (
                          <span
                            className={
                              t.isOverAllocated || (t.remainingStorageBytes ?? 0) === 0
                                ? 'text-rose-600 font-medium'
                                : 'text-emerald-600 font-medium'
                            }
                          >
                            {formatBytes(t.remainingStorageBytes ?? 0)}
                            {t.isOverAllocated ? ' (초과 배정)' : ''}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#1d1d1f]">{t.mcpCallCount.toLocaleString()}건</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openOrgSharingModal(t)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition ${
                            (t.sharedOrgCount ?? 0) > 0
                              ? 'bg-sky-50 text-sky-700 border-sky-200/70 hover:bg-sky-100'
                              : 'bg-slate-100 text-slate-600 border-slate-200/70 hover:bg-slate-200/70'
                          }`}
                        >
                          <Share2 className="h-3 w-3" />
                          <span>
                            {(t.sharedOrgCount ?? 0) > 0
                              ? `${t.sharedOrgCount}개 공유`
                              : '공유 설정'}
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            t.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                              : t.status === 'SUSPENDED'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200/60'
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
                            onClick={() => setStatusTarget(t)}
                            className={`btn-sm ${
                              t.status === 'ACTIVE'
                                ? 'btn-secondary text-rose-600 hover:text-rose-700'
                                : 'btn-secondary text-emerald-700 hover:text-emerald-800'
                            }`}
                          >
                            {t.status === 'ACTIVE' ? '정지' : '활성화'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
                {!loading && filteredItems.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-xs text-[#86868b]">
                      {items.length === 0
                        ? '등록된 테넌트가 없습니다.'
                        : '검색 조건에 맞는 테넌트가 없습니다.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 신규 테넌트 생성 팝업 모달 */}
      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="신규 테넌트 생성"
        subtitle={`현재 전체 사용 가능 잔여 정원: ${remainingUsers}명 (기본 관리자 1명 생성 포함)`}
        closeDisabled={createSubmitting}
      >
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
                placeholder="예: acme (영문 소문자·숫자·하이픈)"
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
                onChange={(e) => setCreateForm({ ...createForm, seatCount: e.target.value })}
                className="form-input w-full"
              />
              {maxUsers > 0 && (
                <p className="text-[11px] text-[#86868b]">
                  할당 가능 잔여: <span className="font-semibold text-[#1d1d1f]">{remainingUsers}명</span>
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#1d1d1f]">스토리지 기준</label>
              <SelectDropdown
                options={STORAGE_OVERRIDE_OPTIONS}
                value={createForm.storageOverrideMode}
                onChange={(val) => setCreateForm({ ...createForm, storageOverrideMode: val })}
                size="md"
                fullWidth
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#1d1d1f]">용량 (GB)</label>
              <input
                type="number"
                min={1}
                disabled={
                  createForm.storageOverrideMode !== 'TOTAL' &&
                  createForm.storageOverrideMode !== 'PER_USER'
                }
                value={
                  createForm.storageOverrideMode === 'TOTAL' ||
                  createForm.storageOverrideMode === 'PER_USER'
                    ? createForm.storageGb
                    : ''
                }
                placeholder={
                  createForm.storageOverrideMode === 'UNLIMITED' ? '무제한' : '요금제 기준'
                }
                onChange={(e) => setCreateForm({ ...createForm, storageGb: e.target.value })}
                className="form-input w-full disabled:bg-slate-100 disabled:text-slate-400"
              />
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
      </Modal>

      {/* 테넌트 정보 수정 팝업 모달 */}
      <Modal
        open={Boolean(editingTenant)}
        onClose={() => setEditingTenant(null)}
        title="테넌트 정보 수정"
        subtitle={
          editingTenant ? (
            <>
              식별자: <code>{editingTenant.slug}</code> · 현재 활성 사용자: {editingTenant.activeUsers}명
            </>
          ) : undefined
        }
        closeDisabled={editSubmitting || reconciling || bulkQuotaSaving}
      >
        {editingTenant && (
          <form onSubmit={handleUpdate} className="p-6 space-y-4">
            <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setEditTab('general')}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  editTab === 'general'
                    ? 'bg-white text-[#1d1d1f] shadow-xs'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                기본 · 용량 설정
              </button>
              <button
                type="button"
                onClick={() => setEditTab('operations')}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  editTab === 'operations'
                    ? 'bg-white text-[#1d1d1f] shadow-xs'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                운영 도구 · 보안
              </button>
            </div>

            {editError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            {editTab === 'general' ? (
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
                    onChange={(e) => setEditForm({ ...editForm, seatCount: e.target.value })}
                    className="form-input w-full"
                  />
                  {editMaxAssignable !== undefined && (
                    <p className="text-[11px] text-[#86868b]">
                      할당 가능 최대: <span className="font-semibold text-[#1d1d1f]">{editMaxAssignable}명</span>
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">스토리지 기준</label>
                  <SelectDropdown
                    options={STORAGE_OVERRIDE_OPTIONS}
                    value={editForm.storageOverrideMode}
                    onChange={(val) => setEditForm({ ...editForm, storageOverrideMode: val })}
                    size="md"
                    fullWidth
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">용량 (GB)</label>
                  <input
                    type="number"
                    min={1}
                    disabled={
                      editForm.storageOverrideMode !== 'TOTAL' &&
                      editForm.storageOverrideMode !== 'PER_USER'
                    }
                    value={
                      editForm.storageOverrideMode === 'TOTAL' ||
                      editForm.storageOverrideMode === 'PER_USER'
                        ? editForm.storageGb
                        : ''
                    }
                    placeholder={
                      editForm.storageOverrideMode === 'UNLIMITED' ? '무제한' : '요금제 기준'
                    }
                    onChange={(e) => setEditForm({ ...editForm, storageGb: e.target.value })}
                    className="form-input w-full disabled:bg-slate-100 disabled:text-slate-400"
                  />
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
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">
                    관리자 비밀번호 재설정 <span className="font-normal text-[#86868b]">(저장 시 반영)</span>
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

                <div className="space-y-2 rounded-xl border border-black/[0.06] bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-[#1d1d1f]">
                      전체 사용자 메일함 용량 일괄 변경 (MB)
                    </label>
                    {editingTenant.storageLimitBytes && editingTenant.activeUsers > 0 && (
                      <span className="text-[11px] text-[#0071e3] font-medium">
                        1인당 최대{' '}
                        {Math.max(
                          0,
                          Math.floor(
                            (editingTenant.storageLimitBytes - (editingTenant.nonMailUsedBytes || 0)) /
                              editingTenant.activeUsers /
                              (1024 * 1024),
                          ),
                        )}{' '}
                        MB 배정 가능
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      value={bulkQuotaMb}
                      onChange={(e) => setBulkQuotaMb(e.target.value)}
                      className="form-input w-full"
                    />
                    <button
                      type="button"
                      disabled={bulkQuotaSaving || editSubmitting}
                      onClick={handleBulkMailboxQuota}
                      className="btn btn-secondary shrink-0 text-xs"
                    >
                      {bulkQuotaSaving ? '적용 중...' : '일괄 적용'}
                    </button>
                  </div>
                  <p className="text-[11px] text-[#86868b]">
                    활성 사용자 {editingTenant.activeUsers}명에게 동일 메일함 용량을 즉시 적용합니다.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-black/[0.06] bg-slate-50/70 p-3.5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-[#1d1d1f]">실제 스토리지 사용량 재산정</div>
                    <p className="text-[11px] text-[#86868b]">
                      현재 사용량: {formatBytes(editingTenant.storageUsedBytes)} (1일 1회 실행 가능)
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={reconciling || editSubmitting}
                    onClick={handleReconcileStorage}
                    className="btn btn-secondary text-xs shrink-0"
                  >
                    {reconciling ? '재산정 중...' : '용량 재산정'}
                  </button>
                </div>

                {reconcileNotice && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      reconcileNotice.type === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                    }`}
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{reconcileNotice.text}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-black/[0.06]">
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
        )}
      </Modal>

      {/* 조직공유 설정 팝업 모달 */}
      <Modal
        open={Boolean(orgSharingTenant)}
        onClose={() => setOrgSharingTenant(null)}
        title="조직도 공유 설정"
        subtitle={
          orgSharingTenant ? (
            <>
              <strong>{orgSharingTenant.name}</strong> ({orgSharingTenant.slug})의 조직도를 아래
              선택된 테넌트에 공유합니다. (단방향 공유)
            </>
          ) : undefined
        }
        closeDisabled={orgSharingSaving}
      >
        {orgSharingTenant && (
          <div className="p-6 space-y-4">
            {orgSharingError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{orgSharingError}</span>
              </div>
            )}

            {orgSharingLoading ? (
              <div className="py-8 text-center text-xs text-[#86868b]">
                테넌트 목록을 불러오는 중...
              </div>
            ) : orgSharingTargets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-black/10 bg-slate-50/70 py-8 text-center text-xs text-[#86868b]">
                공유할 수 있는 다른 활성(ACTIVE) 테넌트가 없습니다.
              </div>
            ) : (
              <div className="max-h-[360px] overflow-y-auto divide-y divide-black/[0.06] rounded-xl border border-black/[0.08]">
                {orgSharingTargets.map((target) => (
                  <div
                    key={target.tenantId}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#1d1d1f] truncate">
                        {target.name}
                      </div>
                      <div className="text-xs text-[#86868b]">{target.slug}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={target.enabled}
                      onClick={() => handleToggleOrgSharingTarget(target.tenantId)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                        target.enabled ? 'bg-[#0071e3]' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition-transform ${
                          target.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-black/[0.06]">
              <span className="text-xs text-[#86868b]">
                ON 상태인 테넌트의 조직도/자동완성에{' '}
                <strong className="text-[#1d1d1f]">{orgSharingTenant.name}</strong> 조직이
                표시됩니다.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={orgSharingSaving}
                  onClick={() => setOrgSharingTenant(null)}
                  className="btn btn-secondary"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={orgSharingLoading || orgSharingSaving}
                  onClick={handleSaveOrgSharing}
                  className="btn btn-primary px-5"
                >
                  {orgSharingSaving ? '저장 중...' : '저장'}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* 테넌트 상태 변경 확인 모달 */}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={confirmToggleStatus}
        loading={statusSubmitting}
        variant={statusTarget?.status === 'ACTIVE' ? 'danger' : 'default'}
        title={statusTarget?.status === 'ACTIVE' ? '테넌트 정지 확인' : '테넌트 활성화 확인'}
        confirmLabel={statusTarget?.status === 'ACTIVE' ? '정지' : '활성화'}
        description={
          statusTarget ? (
            statusTarget.status === 'ACTIVE' ? (
              <>
                <strong>{statusTarget.name}</strong> ({statusTarget.slug}) 테넌트를 정지하면 소속{' '}
                <strong>{statusTarget.activeUsers}명</strong>의 사용자 로그인 및 메일 서비스 접근이
                차단됩니다. 계속하시겠습니까?
              </>
            ) : (
              <>
                <strong>{statusTarget.name}</strong> ({statusTarget.slug}) 테넌트를 활성(ACTIVE)
                상태로 전환하시겠습니까?
              </>
            )
          ) : null
        }
      />
    </PlatformShell>
  );
}
