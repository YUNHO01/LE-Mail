'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import { SelectDropdown, SelectDropdownOption } from '@/components/SelectDropdown';
import { Modal } from '@/components/Modal';
import { AlertCircle, Building2, CheckCircle2, Info, Pencil } from 'lucide-react';

interface PlanItem {
  id: string;
  code: string;
  name: string;
  maxUsers: number | null;
  storageLimitTotalBytes: number | null;
  storageLimitPerUserBytes: number | null;
  mcpMonthlyLimit: number;
  isPublic: boolean;
}

type StorageMode = 'TOTAL' | 'PER_USER' | 'UNLIMITED';

const STORAGE_MODE_OPTIONS: SelectDropdownOption<StorageMode>[] = [
  { value: 'TOTAL', label: '총 용량 기준 (GB)' },
  { value: 'PER_USER', label: '1인당 용량 기준 (GB)' },
  { value: 'UNLIMITED', label: '협의 (제한 없음)' },
];

const PUBLIC_OPTIONS: SelectDropdownOption<'true' | 'false'>[] = [
  { value: 'true', label: '공개' },
  { value: 'false', label: '비공개' },
];

const GB_BYTES = 1024 ** 3;

export default function PlatformPlansPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tenantStatsByPlan, setTenantStatsByPlan] = useState<
    Record<string, { count: number; seats: number }>
  >({});
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    unlimitedUsers: false,
    maxUsers: '10',
    storageMode: 'TOTAL' as StorageMode,
    storageGb: '30',
    mcpMonthlyLimit: '1000',
    isPublic: 'true' as 'true' | 'false',
  });

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const [planRes, tenantRes] = await Promise.all([
        fetch('/api/platform/plans'),
        fetch('/api/platform/tenants'),
      ]);
      if (
        planRes.status === 401 ||
        planRes.status === 403 ||
        tenantRes.status === 401 ||
        tenantRes.status === 403
      ) {
        router.push('/login');
        return;
      }
      const json = await planRes.json().catch(() => null);
      if (Array.isArray(json)) setPlans(json);

      if (tenantRes.ok) {
        const tJson = await tenantRes.json().catch(() => null);
        const map: Record<string, { count: number; seats: number }> = {};
        if (Array.isArray(tJson?.items)) {
          for (const t of tJson.items) {
            const code = t.planCode || 'FREE';
            if (!map[code]) map[code] = { count: 0, seats: 0 };
            map[code].count += 1;
            map[code].seats += Number(t.seatCount) || 0;
          }
        }
        setTenantStatsByPlan(map);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const openEditModal = (p: PlanItem) => {
    setErrorMsg('');
    setEditingPlan(p);
    let storageMode: StorageMode = 'UNLIMITED';
    let storageGb = 30;
    if (p.storageLimitTotalBytes && p.storageLimitTotalBytes > 0) {
      storageMode = 'TOTAL';
      storageGb = Math.max(1, Math.round(p.storageLimitTotalBytes / GB_BYTES));
    } else if (p.storageLimitPerUserBytes && p.storageLimitPerUserBytes > 0) {
      storageMode = 'PER_USER';
      storageGb = Math.max(1, Math.round(p.storageLimitPerUserBytes / GB_BYTES));
    }

    setForm({
      name: p.name,
      unlimitedUsers: !p.maxUsers || p.maxUsers <= 0,
      maxUsers: String(p.maxUsers && p.maxUsers > 0 ? p.maxUsers : 100),
      storageMode,
      storageGb: String(storageGb),
      mcpMonthlyLimit: String(p.mcpMonthlyLimit ?? 0),
      isPublic: p.isPublic ? 'true' : 'false',
    });
  };

  const editingPlanUsageCount = useMemo(
    () => (editingPlan ? tenantStatsByPlan[editingPlan.code]?.count ?? 0 : 0),
    [editingPlan, tenantStatsByPlan],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan || saving) return;
    setErrorMsg('');

    const maxUsersNum = Number(form.maxUsers);
    const storageGbNum = Number(form.storageGb);
    const mcpLimitNum = Number(form.mcpMonthlyLimit);

    if (!form.name.trim()) {
      setErrorMsg('요금제 이름을 입력해 주세요.');
      return;
    }
    if (!form.unlimitedUsers && (!Number.isFinite(maxUsersNum) || maxUsersNum < 1)) {
      setErrorMsg('최대 사용자 수는 1명 이상이어야 합니다.');
      return;
    }
    if (
      form.storageMode !== 'UNLIMITED' &&
      (!Number.isFinite(storageGbNum) || storageGbNum < 1)
    ) {
      setErrorMsg('용량은 1GB 이상이어야 합니다.');
      return;
    }
    if (!Number.isFinite(mcpLimitNum) || mcpLimitNum < 0) {
      setErrorMsg('MCP 월간 한도는 0 이상이어야 합니다.');
      return;
    }

    setSaving(true);
    try {
      const storageBytes = Math.round(storageGbNum) * GB_BYTES;
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        unlimitedUsers: form.unlimitedUsers,
        maxUsers: form.unlimitedUsers ? null : Math.round(maxUsersNum),
        storageMode: form.storageMode,
        storageLimitTotalBytes: form.storageMode === 'TOTAL' ? storageBytes : null,
        storageLimitPerUserBytes: form.storageMode === 'PER_USER' ? storageBytes : null,
        mcpMonthlyLimit: Math.max(0, Math.round(mcpLimitNum)),
        isPublic: form.isPublic === 'true',
      };

      const res = await fetch(`/api/platform/plans/${editingPlan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.message || '요금제 수정에 실패했습니다.');
        return;
      }
      const savedName = form.name.trim();
      setEditingPlan(null);
      setNotice(`'${savedName}' 요금제 설정을 저장했습니다.`);
      await loadPlans();
    } catch {
      setErrorMsg('네트워크 연결 오류가 발생했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <PlatformShell>
      <div className="space-y-6">
        <div className="pb-2 border-b border-black/[0.06]">
          <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">요금제 마스터</h1>
          <p className="text-sm text-[#86868b] mt-1">
            시스템 기본 마스터 요금제별 정원, 스토리지 용량 및 MCP 월간 한도를 확인하고 수정합니다.
          </p>
        </div>

        {notice && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-[11px] opacity-70 hover:opacity-100"
            >
              닫기
            </button>
          </div>
        )}

        {loading && plans.length === 0 ? (
          <div className="rounded-xl border border-black/[0.08] bg-white p-10 text-center text-xs text-[#86868b]">
            요금제 정보를 불러오는 중...
          </div>
        ) : plans.length === 0 ? (
          <div className="rounded-xl border border-black/[0.08] bg-white p-10 text-center text-xs text-[#86868b]">
            등록된 요금제가 없습니다.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {plans.map((p) => {
              const stats = tenantStatsByPlan[p.code] || { count: 0, seats: 0 };
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-sm flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="rounded-md bg-[#0071e3]/10 px-2 py-0.5 text-[11px] font-bold text-[#0071e3]">
                        {p.code}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          p.isPublic
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                            : 'bg-slate-100 text-[#86868b]'
                        }`}
                      >
                        {p.isPublic ? '공개' : '비공개'}
                      </span>
                    </div>
                    <div className="text-lg font-bold text-[#1d1d1f]">{p.name}</div>
                    <div className="text-sm text-[#6e6e73] space-y-1.5 pt-3 border-t border-black/[0.06]">
                      <div className="flex justify-between">
                        <span>최대 사용자</span>
                        <span className="font-medium text-[#1d1d1f]">
                          {p.maxUsers ? `${p.maxUsers}명` : '무제한'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>용량</span>
                        <span className="font-medium text-[#1d1d1f]">
                          {p.storageLimitTotalBytes
                            ? `총 ${Math.round(p.storageLimitTotalBytes / GB_BYTES)}GB`
                            : p.storageLimitPerUserBytes
                              ? `1인당 ${Math.round(p.storageLimitPerUserBytes / GB_BYTES)}GB`
                              : '협의'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>MCP 한도</span>
                        <span className="font-medium text-[#1d1d1f]">
                          월 {p.mcpMonthlyLimit.toLocaleString()}건
                        </span>
                      </div>
                      <div className="flex justify-between items-center pt-1.5 border-t border-black/[0.04] text-xs">
                        <span className="inline-flex items-center gap-1 text-[#86868b]">
                          <Building2 className="h-3.5 w-3.5" />
                          <span>사용 중 테넌트</span>
                        </span>
                        <span className="font-semibold text-[#0071e3]">
                          {stats.count}개 ({stats.seats}석)
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openEditModal(p)}
                    className="btn-sm btn-secondary w-full gap-1.5"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>수정</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 요금제 수정 팝업 모달 */}
      <Modal
        open={Boolean(editingPlan)}
        onClose={() => setEditingPlan(null)}
        title="요금제 수정"
        subtitle={
          editingPlan ? (
            <>
              코드: <code>{editingPlan.code}</code>
            </>
          ) : undefined
        }
        closeDisabled={saving}
      >
        {editingPlan && (
          <form onSubmit={handleSave} className="p-6 space-y-4">
            {editingPlanUsageCount > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
                <Info className="h-4 w-4 shrink-0 mt-0.5 text-[#0071e3]" />
                <span>
                  현재 <strong>{editingPlanUsageCount}개</strong> 테넌트가 이 요금제를 사용 중입니다.
                  변경한 한도는 기존 테넌트에도 즉시 적용됩니다.
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label className="block text-xs font-semibold text-[#1d1d1f]">요금제명</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="form-input w-full"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">최대 사용자 수</label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#6e6e73] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.unlimitedUsers}
                      onChange={(e) => setForm({ ...form, unlimitedUsers: e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#0071e3]"
                    />
                    <span>무제한</span>
                  </label>
                </div>
                <input
                  type="number"
                  min={1}
                  disabled={form.unlimitedUsers}
                  value={form.unlimitedUsers ? '' : form.maxUsers}
                  placeholder={form.unlimitedUsers ? '무제한' : '예: 100'}
                  onChange={(e) => setForm({ ...form, maxUsers: e.target.value })}
                  className="form-input w-full disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1d1d1f]">스토리지 기준</label>
                <SelectDropdown
                  options={STORAGE_MODE_OPTIONS}
                  value={form.storageMode}
                  onChange={(val) => setForm({ ...form, storageMode: val })}
                  size="md"
                  fullWidth
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1d1d1f]">용량 (GB)</label>
                <input
                  type="number"
                  min={1}
                  disabled={form.storageMode === 'UNLIMITED'}
                  value={form.storageMode === 'UNLIMITED' ? '' : form.storageGb}
                  placeholder={form.storageMode === 'UNLIMITED' ? '협의' : '예: 30'}
                  onChange={(e) => setForm({ ...form, storageGb: e.target.value })}
                  className="form-input w-full disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1d1d1f]">MCP 월간 한도 (건)</label>
                <input
                  type="number"
                  min={0}
                  value={form.mcpMonthlyLimit}
                  onChange={(e) => setForm({ ...form, mcpMonthlyLimit: e.target.value })}
                  className="form-input w-full"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1d1d1f]">공개 여부</label>
                <SelectDropdown
                  options={PUBLIC_OPTIONS}
                  value={form.isPublic}
                  onChange={(val) => setForm({ ...form, isPublic: val })}
                  size="md"
                  fullWidth
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-black/[0.06]">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditingPlan(null)}
                className="btn btn-secondary"
              >
                취소
              </button>
              <button type="submit" disabled={saving} className="btn btn-primary px-5">
                {saving ? '저장 중...' : '저장'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </PlatformShell>
  );
}
