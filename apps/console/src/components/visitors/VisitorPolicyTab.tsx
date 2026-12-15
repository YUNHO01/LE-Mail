'use client';

import React, { useEffect, useState } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import {
  VisitorApprovalPolicy,
  type VisitorPolicyDto,
  type VisitorZoneDto,
} from '@lemail/shared-types';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import { adminVisitorsApi } from '@/lib/visitorApi';

interface VisitorPolicyTabProps {
  zones: VisitorZoneDto[];
  policies: VisitorPolicyDto[];
  onSaved: () => void;
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
}

const APPROVAL_OPTIONS: SelectDropdownOption<VisitorApprovalPolicy>[] = [
  { value: VisitorApprovalPolicy.AUTO, label: '사전 초청 시 자동 승인 (AUTO)' },
  { value: VisitorApprovalPolicy.SECURITY_ONLY, label: '보안담당자 승인 (SECURITY_ONLY)' },
];

const RETENTION_OPTIONS: SelectDropdownOption<string>[] = [
  { value: '90', label: '90일 (3개월)' },
  { value: '180', label: '180일 (6개월)' },
  { value: '365', label: '365일 (1년)' },
];

export const VisitorPolicyTab: React.FC<VisitorPolicyTabProps> = ({
  zones,
  policies,
  onSaved,
  onBanner,
}) => {
  const [selectedZoneId, setSelectedZoneId] = useState<string>('');
  const [approvalPolicy, setApprovalPolicy] = useState<VisitorApprovalPolicy>(
    VisitorApprovalPolicy.AUTO,
  );
  const [requireDevice, setRequireDevice] = useState(false);
  const [allowVehicle, setAllowVehicle] = useState(true);
  const [retentionDays, setRetentionDays] = useState(180);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [savingApproval, setSavingApproval] = useState(false);

  const globalPolicy = policies.find((p) => !p.zoneId);

  useEffect(() => {
    if (globalPolicy) {
      setRequireDevice(globalPolicy.requireDeviceDeclaration);
      setAllowVehicle(globalPolicy.allowVehicleRegistration);
      setRetentionDays(globalPolicy.retentionDays);
    } else {
      setRequireDevice(false);
      setAllowVehicle(true);
      setRetentionDays(180);
    }
  }, [globalPolicy]);

  useEffect(() => {
    const target = policies.find((p) =>
      selectedZoneId ? p.zoneId === selectedZoneId : !p.zoneId,
    );
    if (target) {
      const normalizedPolicy =
        target.approvalPolicy === VisitorApprovalPolicy.HOST_AND_SECURITY ||
        target.approvalPolicy === VisitorApprovalPolicy.SECURITY_ONLY
          ? VisitorApprovalPolicy.SECURITY_ONLY
          : VisitorApprovalPolicy.AUTO;
      setApprovalPolicy(normalizedPolicy);
    } else {
      setApprovalPolicy(VisitorApprovalPolicy.AUTO);
    }
  }, [selectedZoneId, policies]);

  const zoneOptions: SelectDropdownOption<string>[] = [
    { value: '', label: '전사 기본 승인 정책 (모든 구역 기본값)' },
    ...zones.map((z) => ({
      value: z.id,
      label: `${z.siteName ? `${z.siteName} / ` : ''}${z.name}`,
    })),
  ];

  const handleSaveGlobal = async () => {
    setSavingGlobal(true);
    onBanner(null);
    try {
      const globalApproval =
        globalPolicy?.approvalPolicy === VisitorApprovalPolicy.HOST_AND_SECURITY ||
        globalPolicy?.approvalPolicy === VisitorApprovalPolicy.SECURITY_ONLY
          ? VisitorApprovalPolicy.SECURITY_ONLY
          : VisitorApprovalPolicy.AUTO;
      await adminVisitorsApi.upsertPolicy({
        zoneId: null,
        visitPurposeType: 'DEFAULT',
        approvalPolicy: globalApproval,
        requireDeviceDeclaration: requireDevice,
        allowVehicleRegistration: allowVehicle,
        retentionDays,
        isActive: true,
      });
      onBanner({ type: 'ok', text: '전사 공통 방문 정책이 저장되었습니다.' });
      onSaved();
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '공통 정책 저장에 실패했습니다.',
      });
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleSaveApproval = async () => {
    setSavingApproval(true);
    onBanner(null);
    try {
      await adminVisitorsApi.upsertPolicy({
        zoneId: selectedZoneId || null,
        visitPurposeType: 'DEFAULT',
        approvalPolicy,
        requireDeviceDeclaration: requireDevice,
        allowVehicleRegistration: allowVehicle,
        retentionDays,
        isActive: true,
      });
      onBanner({ type: 'ok', text: '승인 정책이 저장되었습니다.' });
      onSaved();
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '승인 정책 저장에 실패했습니다.',
      });
    } finally {
      setSavingApproval(false);
    }
  };

  const getPolicyLabel = (p: VisitorApprovalPolicy) => {
    if (p === VisitorApprovalPolicy.SECURITY_ONLY || p === VisitorApprovalPolicy.HOST_AND_SECURITY) {
      return '보안담당자 승인';
    }
    if (p === VisitorApprovalPolicy.HOST_ONLY) {
      return '접견인 승인(구)';
    }
    return '자동 승인';
  };

  return (
    <div className="space-y-6">
      {/* 1. 전사 공통 방문 정책 */}
      <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-black/[0.06] pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#0071e3]" />
            <div>
              <h2 className="text-sm font-semibold text-[#1d1d1f]">전사 공통 방문 정책</h2>
              <p className="text-[11px] text-[#86868b]">
                모든 방문 시설 및 등록·사전등록 화면에 공통으로 적용되는 설정입니다.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1">
              개인정보 보관 및 자동 파기 기간
            </label>
            <SelectDropdown
              value={String(retentionDays)}
              options={RETENTION_OPTIONS}
              onChange={(v) => setRetentionDays(Number(v))}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-black/[0.06] bg-[#f5f5f7]/60 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-semibold text-[#1d1d1f]">반입 물품 신고 필수</div>
              <div className="text-[11px] text-[#86868b]">노트북·저장매체 등 신고 강제</div>
            </div>
            <ToggleSwitch checked={requireDevice} onChange={setRequireDevice} showStatusText={false} />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-black/[0.06] bg-[#f5f5f7]/60 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-semibold text-[#1d1d1f]">차량 등록 허용</div>
              <div className="text-[11px] text-[#86868b]">방문객 차량번호 입력 허용</div>
            </div>
            <ToggleSwitch checked={allowVehicle} onChange={setAllowVehicle} showStatusText={false} />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={handleSaveGlobal}
            disabled={savingGlobal}
            className="btn btn-primary gap-1.5"
          >
            <Save className="h-4 w-4" />
            <span>{savingGlobal ? '저장 중...' : '공통 정책 저장'}</span>
          </button>
        </div>
      </div>

      {/* 2. 구역별 승인 정책 */}
      <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-5">
        <div className="flex items-center gap-2 border-b border-black/[0.06] pb-3">
          <ShieldCheck className="h-4 w-4 text-[#0071e3]" />
          <h2 className="text-sm font-semibold text-[#1d1d1f]">구역별 방문 승인 정책</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">적용 대상 구역</label>
            <SelectDropdown value={selectedZoneId} options={zoneOptions} onChange={setSelectedZoneId} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">승인 프로세스</label>
            <SelectDropdown
              value={approvalPolicy}
              options={APPROVAL_OPTIONS}
              onChange={(v) => setApprovalPolicy(v as VisitorApprovalPolicy)}
            />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={handleSaveApproval}
            disabled={savingApproval}
            className="btn btn-primary gap-1.5"
          >
            <Save className="h-4 w-4" />
            <span>{savingApproval ? '저장 중...' : '승인 정책 저장'}</span>
          </button>
        </div>
      </div>

      {/* 3. 등록된 구역별 승인 정책 현황 */}
      <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs">
        <h3 className="text-xs font-semibold text-[#86868b] mb-3">등록된 승인 정책 현황</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-black/[0.06] text-[#86868b]">
              <tr>
                <th className="py-2 pr-3 font-medium">대상 구역</th>
                <th className="py-2 font-medium">승인 프로세스</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {policies.length === 0 ? (
                <tr>
                  <td colSpan={2} className="py-6 text-center text-[#86868b]">
                    등록된 정책이 없습니다. 상단에서 정책을 저장해 주세요.
                  </td>
                </tr>
              ) : (
                policies.map((p) => (
                  <tr key={p.id} className="hover:bg-[#f5f5f7]/50">
                    <td className="py-2.5 pr-3 font-medium text-[#1d1d1f]">
                      {p.zoneName || '전사 기본 정책'}
                    </td>
                    <td className="py-2.5">{getPolicyLabel(p.approvalPolicy)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
