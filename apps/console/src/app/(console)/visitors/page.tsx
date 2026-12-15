'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardList,
  ExternalLink,
  FileText,
  MapPin,
  RefreshCw,
  Save,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  VisitorApprovalPolicy,
  type VisitorPolicyDto,
  type VisitorSiteDto,
  type VisitorZoneDto,
} from '@lemail/shared-types';
import { PageHeader } from '@/components/common/PageHeader';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import { adminVisitorsApi } from '@/lib/visitorApi';
import { VisitorPolicyTab } from '@/components/visitors/VisitorPolicyTab';
import { VisitorTermsTab } from '@/components/visitors/VisitorTermsTab';
import { VisitorLedgerTab } from '@/components/visitors/VisitorLedgerTab';
import { VisitorBlacklistTab } from '@/components/visitors/VisitorBlacklistTab';
import { VisitorStaffRolesTab } from '@/components/visitors/VisitorStaffRolesTab';

type Selection =
  | { type: 'global' }
  | { type: 'site'; id: string }
  | { type: 'zone'; id: string }
  | null;

type DetailTab = 'settings' | 'ledger' | 'terms' | 'blacklist' | 'staffRoles';

const RETENTION_OPTIONS: SelectDropdownOption<string>[] = [
  { value: '90', label: '90일 (3개월)' },
  { value: '180', label: '180일 (6개월)' },
  { value: '365', label: '365일 (1년)' },
];

const POLICY_BADGE: Record<VisitorApprovalPolicy, { label: string; className: string }> = {
  AUTO: { label: '자동', className: 'bg-sky-50 text-sky-700 border border-sky-200' },
  SECURITY_ONLY: { label: '보안담당자', className: 'bg-rose-50 text-rose-700 border border-rose-200' },
  HOST_AND_SECURITY: { label: '보안담당자', className: 'bg-rose-50 text-rose-700 border border-rose-200' },
  HOST_ONLY: { label: '접견', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
};

export default function ConsoleVisitorsPage() {
  const [sites, setSites] = useState<VisitorSiteDto[]>([]);
  const [zones, setZones] = useState<VisitorZoneDto[]>([]);
  const [policies, setPolicies] = useState<VisitorPolicyDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [selection, setSelection] = useState<Selection>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('settings');
  const [collapsedSites, setCollapsedSites] = useState<Record<string, boolean>>({});
  const [includeInactive, setIncludeInactive] = useState(true);

  // Inline policy edit state for selected facility
  const [editApprovalPolicy, setEditApprovalPolicy] = useState<VisitorApprovalPolicy>(
    VisitorApprovalPolicy.AUTO,
  );
  const [editRequireDevice, setEditRequireDevice] = useState(false);
  const [editAllowVehicle, setEditAllowVehicle] = useState(true);
  const [editRetentionDays, setEditRetentionDays] = useState(180);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [s, z, p] = await Promise.all([
        adminVisitorsApi.listSites(),
        adminVisitorsApi.listZones(),
        adminVisitorsApi.listPolicies(),
      ]);
      setSites(s);
      setZones(z);
      setPolicies(p);
      setSelection((prev) => {
        if (prev) return prev;
        if (z[0]) return { type: 'zone', id: z[0].id };
        if (s[0]) return { type: 'site', id: s[0].id };
        return { type: 'global' };
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '방문관리 데이터를 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const visibleSites = useMemo(
    () => (includeInactive ? sites : sites.filter((s) => s.isActive)),
    [sites, includeInactive],
  );
  const visibleZones = useMemo(
    () => (includeInactive ? zones : zones.filter((z) => z.isActive)),
    [zones, includeInactive],
  );

  const selectedSite = useMemo(
    () => (selection?.type === 'site' ? sites.find((s) => s.id === selection.id) ?? null : null),
    [selection, sites],
  );
  const selectedZone = useMemo(
    () => (selection?.type === 'zone' ? zones.find((z) => z.id === selection.id) ?? null : null),
    [selection, zones],
  );

  useEffect(() => {
    if (selectedZone) {
      const pol =
        policies.find((p) => p.zoneId === selectedZone.id) ??
        policies.find((p) => !p.zoneId);
      const normalizedPolicy =
        pol?.approvalPolicy === VisitorApprovalPolicy.HOST_AND_SECURITY ||
        pol?.approvalPolicy === VisitorApprovalPolicy.SECURITY_ONLY
          ? VisitorApprovalPolicy.SECURITY_ONLY
          : VisitorApprovalPolicy.AUTO;
      setEditApprovalPolicy(normalizedPolicy);
      setEditRequireDevice(pol?.requireDeviceDeclaration ?? false);
      setEditAllowVehicle(pol?.allowVehicleRegistration ?? true);
      setEditRetentionDays(pol?.retentionDays ?? 180);
    }
  }, [selectedZone, policies]);

  const policyMap = useMemo(() => {
    const map = new Map<string, VisitorPolicyDto>();
    for (const p of policies) {
      if (p.zoneId) map.set(p.zoneId, p);
    }
    return map;
  }, [policies]);

  const allCollapsed =
    visibleSites.length > 0 && visibleSites.every((s) => collapsedSites[s.id]);

  const toggleCollapseAll = () => {
    const next: Record<string, boolean> = {};
    for (const s of visibleSites) next[s.id] = !allCollapsed;
    setCollapsedSites(next);
  };

  const handleSaveZonePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZone) return;
    setSaving(true);
    setBanner(null);
    try {
      await adminVisitorsApi.upsertPolicy({
        zoneId: selectedZone.id,
        visitPurposeType: 'DEFAULT',
        approvalPolicy: editApprovalPolicy,
        requireDeviceDeclaration: editRequireDevice,
        allowVehicleRegistration: editAllowVehicle,
        retentionDays: editRetentionDays,
        isActive: true,
      });
      setBanner({ type: 'ok', text: `'${selectedZone.name}' 방문 정책이 저장되었습니다.` });
      await loadData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : '저장 실패' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="방문관리"
        icon={<UserCheck className="h-6 w-6 text-[#0071e3]" />}
        subtitle="시설예약 관리에서 '방문관리 사용 여부'가 ON인 그룹·시설의 승인·파기 정책, 약관/NDA, 출입 대장 및 블랙리스트를 관리합니다."
        action={
          <div className="flex items-center gap-2">
            <Link
              href="/facilities"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#0071e3]" />
              시설예약 관리에서 그룹 설정
            </Link>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0062c4] transition"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              새로고침
            </button>
          </div>
        }
      />

      {/* 3:7 Master-Detail 분할 구조 (facilities/page.tsx 동일 규격) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-10 items-stretch">
        {/* 좌측 패널 (30%): 방문관리 활성 시설 그룹 & 시설 계층 목록 */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[640px]">
          <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="h-4 w-4 text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900 truncate">방문 그룹·시설 목록</span>
              <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
                {visibleZones.length}
              </span>
            </div>
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition"
              title="새로고침"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2 bg-white text-[11px]">
            <button
              type="button"
              onClick={toggleCollapseAll}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"
            >
              {allCollapsed ? (
                <ChevronsUpDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronsDownUp className="h-3.5 w-3.5" />
              )}
              <span>{allCollapsed ? '전체 펼치기' : '전체 접기'}</span>
            </button>
            <ToggleSwitch
              size="sm"
              checked={includeInactive}
              onChange={setIncludeInactive}
              label="비활성 포함"
              showStatusText={false}
            />
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            <div
              onClick={() => {
                setSelection({ type: 'global' });
                setDetailTab('settings');
              }}
              className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 transition ${
                selection?.type === 'global'
                  ? 'bg-[#0071e3]/10 text-[#0071e3]'
                  : 'hover:bg-slate-50 text-slate-800'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 text-[#0071e3] shrink-0" />
                <span className="truncate text-xs font-bold">전사 공통 방문 정책</span>
              </div>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 shrink-0">
                공통
              </span>
            </div>

            {visibleSites.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-slate-400 space-y-2">
                <p>방문관리가 활성화된 시설 그룹이 없습니다.</p>
                <p className="text-[11px]">
                  시설예약 관리에서 그룹의 &apos;방문관리 사용 여부&apos;를 ON으로 설정해 주세요.
                </p>
              </div>
            ) : (
              visibleSites.map((site) => {
                const siteZones = visibleZones.filter((z) => z.siteId === site.id);
                const collapsed = Boolean(collapsedSites[site.id]);
                const siteActive = selection?.type === 'site' && selection.id === site.id;

                return (
                  <div key={site.id}>
                    <div
                      onClick={() => {
                        setSelection({ type: 'site', id: site.id });
                        setDetailTab('settings');
                      }}
                      className={`group flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 transition ${
                        siteActive
                          ? 'bg-sky-50/80 border-l-2 border-l-sky-600'
                          : 'hover:bg-slate-50 border-l-2 border-l-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsedSites((prev) => ({
                              ...prev,
                              [site.id]: !prev[site.id],
                            }));
                          }}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70"
                        >
                          {collapsed ? (
                            <ChevronRight className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <Building2 className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
                        <span className="truncate text-xs font-bold text-slate-800">
                          {site.name}
                        </span>
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                          {siteZones.length}
                        </span>
                      </div>
                    </div>

                    {!collapsed &&
                      siteZones.map((zone) => {
                        const zoneActive = selection?.type === 'zone' && selection.id === zone.id;
                        const pol = policyMap.get(zone.id);
                        const polBadge =
                          POLICY_BADGE[pol?.approvalPolicy ?? VisitorApprovalPolicy.AUTO];
                        return (
                          <div
                            key={zone.id}
                            onClick={() => {
                              setSelection({ type: 'zone', id: zone.id });
                              setDetailTab('settings');
                            }}
                            className={`group flex cursor-pointer items-center justify-between gap-2 pl-7 pr-3 py-2 transition ${
                              zoneActive
                                ? 'bg-sky-50/80 border-l-2 border-l-sky-600'
                                : 'hover:bg-slate-50 border-l-2 border-l-transparent'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-slate-800">
                                {zone.name}
                              </div>
                              {zone.code && (
                                <div className="mt-0.5 truncate text-[10px] font-mono text-slate-400">
                                  {zone.code}
                                </div>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  zone.isActive
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-200 bg-slate-100 text-slate-600'
                                }`}
                              >
                                {zone.isActive ? '운영중' : '중지'}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${polBadge.className}`}
                              >
                                {polBadge.label}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 우측 패널 (70%): 선택 항목 상세 + 언더라인 탭 */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[640px]">
          <div className="h-12 px-5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {selectedZone ? (
                <>
                  <MapPin className="h-4 w-4 text-[#0071e3] shrink-0" />
                  <span className="text-sm font-bold text-slate-900 truncate">
                    {selectedZone.name}
                  </span>
                  {selectedZone.siteName && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                      {selectedZone.siteName}
                    </span>
                  )}
                  <span
                    className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                      selectedZone.isActive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-100 text-slate-600'
                    }`}
                  >
                    {selectedZone.isActive ? '운영중' : '비활성'}
                  </span>
                </>
              ) : selectedSite ? (
                <>
                  <Building2 className="h-4 w-4 text-[#0071e3] shrink-0" />
                  <span className="text-sm font-bold text-slate-900 truncate">
                    {selectedSite.name}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    시설 그룹
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4 text-[#0071e3] shrink-0" />
                  <span className="text-sm font-bold text-slate-900 truncate">
                    전사 공통 방문 정책
                  </span>
                </>
              )}
            </div>
          </div>

          {/* 언더라인 탭 (facilities/page.tsx 동일 스타일) */}
          <div className="flex items-center gap-6 border-b border-slate-200 px-5 bg-white shrink-0">
            {[
              { id: 'settings', label: '기본 · 정책 설정', icon: Settings2 },
              { id: 'ledger', label: '방문 출입 대장', icon: ClipboardList },
              { id: 'terms', label: '약관 · 보안서약서', icon: FileText },
              { id: 'blacklist', label: '방문 제한자', icon: ShieldAlert },
              { id: 'staffRoles', label: '담당자 권한', icon: UserCheck },
            ].map((t) => {
              const Icon = t.icon;
              const active = detailTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id as DetailTab)}
                  className={`inline-flex items-center gap-1.5 border-b-2 py-2.5 text-xs transition ${
                    active
                      ? 'border-[#0071e3] font-semibold text-[#0071e3]'
                      : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {banner && (
              <div
                className={`mb-4 flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-medium ${
                  banner.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                <span>{banner.text}</span>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="ml-2 text-current opacity-70 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {detailTab === 'settings' && selectedZone && (
              <form onSubmit={handleSaveZonePolicy} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div>
                    <div className="text-[11px] text-slate-500">시설명</div>
                    <div className="mt-0.5 text-xs font-semibold text-slate-900">
                      {selectedZone.name}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">소속 시설 그룹</div>
                    <div className="mt-0.5 text-xs font-semibold text-slate-900">
                      {selectedZone.siteName || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">시설 코드</div>
                    <div className="mt-0.5 font-mono text-xs text-slate-700">
                      {selectedZone.code || '-'}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                    방문 승인 방식
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: VisitorApprovalPolicy.SECURITY_ONLY, label: '보안담당자 승인' },
                      { value: VisitorApprovalPolicy.AUTO, label: '자동 승인' },
                    ].map((opt) => {
                      const active = editApprovalPolicy === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setEditApprovalPolicy(opt.value)}
                          className={`rounded-xl border py-2 text-xs font-semibold transition ${
                            active
                              ? 'border-[#0071e3] bg-[#0071e3]/[0.08] text-[#0071e3]'
                              : 'border-black/[0.12] bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-black/[0.06] bg-[#f5f5f7]/60 px-3.5 py-2.5 text-[11px] text-[#6e6e73]">
                  반입 물품 신고 필수, 차량 등록 허용, 개인정보 보관 기간은 좌측 상단{' '}
                  <button
                    type="button"
                    onClick={() => setSelection({ type: 'global' })}
                    className="font-semibold text-[#0071e3] hover:underline"
                  >
                    전사 공통 방문 정책
                  </button>
                  에서 관리됩니다.
                </div>

                {selectedZone.description && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">시설 안내: </span>
                    {selectedZone.description}
                  </div>
                )}

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? '저장 중...' : '설정 저장'}
                  </button>
                </div>
              </form>
            )}

            {detailTab === 'settings' && !selectedZone && !selectedSite && (
              <VisitorPolicyTab
                zones={zones}
                policies={policies}
                onSaved={loadData}
                onBanner={setBanner}
              />
            )}

            {detailTab === 'settings' && !selectedZone && selectedSite && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{selectedSite.name}</span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                        selectedSite.isActive
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {selectedSite.isActive ? '사용중' : '비활성'}
                    </span>
                  </div>
                  {selectedSite.description && (
                    <p className="text-xs text-slate-600">{selectedSite.description}</p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    그룹 및 소속 시설의 추가·수정·삭제는 시설예약 관리에서 수행할 수 있으며, 아래 소속 시설을 선택하여 방문 승인 및 보관·파기 정책을 설정할 수 있습니다.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#1d1d1f]">
                    소속 시설 ({zones.filter((z) => z.siteId === selectedSite.id).length})
                  </div>
                  {zones.filter((z) => z.siteId === selectedSite.id).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                      이 그룹에 등록된 시설이 없습니다.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {zones
                        .filter((z) => z.siteId === selectedSite.id)
                        .map((z) => {
                          const pol = policyMap.get(z.id);
                          const badge = pol ? POLICY_BADGE[pol.approvalPolicy] : null;
                          return (
                            <button
                              key={z.id}
                              type="button"
                              onClick={() => {
                                setSelection({ type: 'zone', id: z.id });
                                setDetailTab('settings');
                              }}
                              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-50 transition"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-800">{z.name}</div>
                                {z.code && (
                                  <div className="font-mono text-[10px] text-slate-400">{z.code}</div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {badge && (
                                  <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                                    {badge.label}
                                  </span>
                                )}
                                <span className="text-[11px] font-medium text-[#0071e3]">정책 설정 →</span>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'settings' && !selectedZone && !selectedSite && (
              <div className="py-16 text-center text-xs text-slate-400">
                좌측 목록에서 시설 그룹 또는 시설을 선택하세요.
              </div>
            )}

            {detailTab === 'ledger' && <VisitorLedgerTab sites={sites} onBanner={setBanner} />}
            {detailTab === 'terms' && <VisitorTermsTab onBanner={setBanner} />}
            {detailTab === 'blacklist' && <VisitorBlacklistTab onBanner={setBanner} />}
            {detailTab === 'staffRoles' && <VisitorStaffRolesTab sites={sites} onBanner={setBanner} />}
          </div>
        </div>
      </div>
    </div>
  );
}
