'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, CheckCircle2, Image as ImageIcon, Plus, ShieldCheck, X } from 'lucide-react';
import {
  FacilityApprovalPolicy,
  FacilityStatus,
  type CreateFacilityRequest,
  type DepartmentDto,
  type FacilityDetailDto,
  type FacilityGroupDto,
  type FacilityManagerInput,
  type UpdateFacilityRequest,
} from '@lemail/shared-types';
import type { DepartmentTreeNodeDto } from '@/lib/api';
import { adminFacilitiesApi } from '@/lib/facilityApi';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import {
  FacilityManagerPicker,
  type FacilityUserItem,
  type SelectedFacilityManager,
} from './FacilityManagerPicker';

interface FacilityFormModalProps {
  open: boolean;
  facility?: FacilityDetailDto | null;
  groups: FacilityGroupDto[];
  departments: DepartmentDto[];
  departmentTree: DepartmentTreeNodeDto[];
  users: FacilityUserItem[];
  defaultGroupId?: string;
  onClose: () => void;
  onSaved: (saved: FacilityDetailDto, isNew: boolean) => void;
}

const STATUS_OPTIONS: SelectDropdownOption<FacilityStatus>[] = [
  { value: FacilityStatus.ACTIVE, label: '운영중 (ACTIVE)' },
  { value: FacilityStatus.MAINTENANCE, label: '점검중 (MAINTENANCE)' },
  { value: FacilityStatus.INACTIVE, label: '비활성 (INACTIVE)' },
];

const TIME_OPTIONS: SelectDropdownOption<string>[] = (() => {
  const opts: SelectDropdownOption<string>[] = [{ value: '', label: '미설정 (24시간)' }];
  for (let h = 0; h < 24; h++) {
    for (const m of [0, 30]) {
      const hh = String(h).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const val = `${hh}:${mm}`;
      opts.push({ value: val, label: val });
    }
  }
  return opts;
})();

export const FacilityFormModal: React.FC<FacilityFormModalProps> = ({
  open,
  facility,
  groups,
  departments,
  departmentTree,
  users,
  defaultGroupId = '',
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(facility);
  const managerSectionRef = useRef<HTMLDivElement | null>(null);

  const [groupId, setGroupId] = useState<string>('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [status, setStatus] = useState<FacilityStatus>(FacilityStatus.ACTIVE);
  const [amenityInput, setAmenityInput] = useState('');
  const [amenities, setAmenities] = useState<string[]>([]);
  const [imageUrl, setImageUrl] = useState('');
  const [imageBroken, setImageBroken] = useState(false);
  const [description, setDescription] = useState('');

  const [approvalPolicy, setApprovalPolicy] = useState<FacilityApprovalPolicy>(
    FacilityApprovalPolicy.INSTANT,
  );
  const [operatingStartTime, setOperatingStartTime] = useState('');
  const [operatingEndTime, setOperatingEndTime] = useState('');
  const [maxAdvanceDays, setMaxAdvanceDays] = useState('30');
  const [maxDurationMinutes, setMaxDurationMinutes] = useState('240');
  const [allowRecurring, setAllowRecurring] = useState(true);

  const [managers, setManagers] = useState<SelectedFacilityManager[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [managerError, setManagerError] = useState<string | null>(null);

  const groupOptions = useMemo<SelectDropdownOption<string>[]>(
    () => [
      { value: '', label: '미분류 (그룹 없음)' },
      ...groups.map((g) => ({
        value: g.id,
        label: g.isActive ? g.name : `${g.name} (비활성)`,
      })),
    ],
    [groups],
  );

  useEffect(() => {
    if (!open) return;
    if (facility) {
      setGroupId(facility.groupId || '');
      setName(facility.name);
      setCode(facility.code || '');
      setLocation(facility.location || '');
      setCapacity(facility.capacity !== null && facility.capacity !== undefined ? String(facility.capacity) : '');
      setStatus(facility.status);
      setAmenities(facility.amenities || []);
      setAmenityInput('');
      setImageUrl(facility.imageUrl || '');
      setImageBroken(false);
      setDescription(facility.description || '');
      setApprovalPolicy(facility.approvalPolicy);
      setOperatingStartTime(facility.operatingStartTime || '');
      setOperatingEndTime(facility.operatingEndTime || '');
      setMaxAdvanceDays(String(facility.maxAdvanceDays ?? 30));
      setMaxDurationMinutes(String(facility.maxDurationMinutes ?? 240));
      setAllowRecurring(facility.allowRecurring);
      setManagers(
        (facility.managers || []).map((m) => ({
          userId: m.userId,
          userName: m.userName,
          userEmail: m.userEmail,
          departmentName: m.departmentName ?? null,
          receiveNotifications: m.receiveNotifications,
        })),
      );
    } else {
      setGroupId(defaultGroupId || '');
      setName('');
      setCode('');
      setLocation('');
      setCapacity('');
      setStatus(FacilityStatus.ACTIVE);
      setAmenities([]);
      setAmenityInput('');
      setImageUrl('');
      setImageBroken(false);
      setDescription('');
      setApprovalPolicy(FacilityApprovalPolicy.INSTANT);
      setOperatingStartTime('09:00');
      setOperatingEndTime('18:00');
      setMaxAdvanceDays('30');
      setMaxDurationMinutes('240');
      setAllowRecurring(true);
      setManagers([]);
    }
    setError(null);
    setManagerError(null);
  }, [open, facility, defaultGroupId]);

  if (!open) return null;

  const handleAddAmenity = () => {
    const trimmed = amenityInput.trim();
    if (!trimmed) return;
    if (!amenities.includes(trimmed)) {
      setAmenities((prev) => [...prev, trimmed]);
    }
    setAmenityInput('');
  };

  const handleRemoveAmenity = (item: string) => {
    setAmenities((prev) => prev.filter((a) => a !== item));
  };

  const handleManagersChange = (next: SelectedFacilityManager[]) => {
    setManagers(next);
    if (next.length > 0) {
      setManagerError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setManagerError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('시설명을 입력해 주세요.');
      return;
    }

    if ((operatingStartTime && !operatingEndTime) || (!operatingStartTime && operatingEndTime)) {
      setError('운영 시작 시간과 종료 시간을 모두 선택하거나 모두 비워 주세요.');
      return;
    }

    if (operatingStartTime && operatingEndTime && operatingStartTime >= operatingEndTime) {
      setError('운영 종료 시간은 시작 시간보다 늦어야 합니다.');
      return;
    }

    const parsedCapacity = capacity.trim() ? Number(capacity) : null;
    if (parsedCapacity !== null && (!Number.isInteger(parsedCapacity) || parsedCapacity < 1)) {
      setError('수용 인원은 1 이상의 정수로 입력해 주세요.');
      return;
    }

    const parsedAdvanceDays = Number(maxAdvanceDays);
    if (Number.isNaN(parsedAdvanceDays) || parsedAdvanceDays < 0) {
      setError('최대 예약 가능 일수는 0 이상의 숫자로 입력해 주세요.');
      return;
    }

    const parsedMaxDuration = Number(maxDurationMinutes);
    if (Number.isNaN(parsedMaxDuration) || parsedMaxDuration < 0) {
      setError('1회 최대 예약 시간(분)은 0 이상의 숫자로 입력해 주세요.');
      return;
    }

    if (approvalPolicy === FacilityApprovalPolicy.APPROVAL && managers.length === 0) {
      const msg =
        '승인 필요(APPROVAL) 정책을 선택한 경우 담당자를 1명 이상 지정해야 저장할 수 있습니다.';
      setManagerError(msg);
      setError(msg);
      managerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const managerInputs: FacilityManagerInput[] = managers.map((m) => ({
      userId: m.userId,
      receiveNotifications: m.receiveNotifications,
    }));

    setSubmitting(true);
    try {
      if (isEdit && facility) {
        const updatePayload: UpdateFacilityRequest = {
          groupId: groupId || null,
          name: trimmedName,
          code: code.trim() || null,
          location: location.trim() || null,
          capacity: parsedCapacity,
          description: description.trim() || null,
          amenities,
          imageUrl: imageUrl.trim() || null,
          status,
          approvalPolicy,
          maxAdvanceDays: parsedAdvanceDays,
          maxDurationMinutes: parsedMaxDuration,
          allowRecurring,
          operatingStartTime: operatingStartTime || null,
          operatingEndTime: operatingEndTime || null,
        };

        let updatedDetail: FacilityDetailDto;
        if (approvalPolicy === FacilityApprovalPolicy.APPROVAL) {
          await adminFacilitiesApi.setManagers(facility.id, { managers: managerInputs });
          updatedDetail = await adminFacilitiesApi.update(facility.id, updatePayload);
        } else {
          updatedDetail = await adminFacilitiesApi.update(facility.id, updatePayload);
          const updatedManagers = await adminFacilitiesApi.setManagers(facility.id, {
            managers: managerInputs,
          });
          updatedDetail = { ...updatedDetail, managers: updatedManagers };
        }
        onSaved(updatedDetail, false);
      } else {
        const createPayload: CreateFacilityRequest = {
          groupId: groupId || null,
          name: trimmedName,
          code: code.trim() || null,
          location: location.trim() || null,
          capacity: parsedCapacity,
          description: description.trim() || null,
          amenities,
          imageUrl: imageUrl.trim() || null,
          status,
          approvalPolicy,
          maxAdvanceDays: parsedAdvanceDays,
          maxDurationMinutes: parsedMaxDuration,
          allowRecurring,
          operatingStartTime: operatingStartTime || null,
          operatingEndTime: operatingEndTime || null,
          managers: managerInputs,
        };
        const created = await adminFacilitiesApi.create(createPayload);
        onSaved(created, true);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEdit
            ? '시설 정보 저장에 실패했습니다.'
            : '시설 등록에 실패했습니다.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ConsoleModal
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      maxWidthClass="max-w-2xl"
      icon={<Building2 className="h-4 w-4" />}
      title={isEdit ? '시설 정보 및 정책 수정' : '새 시설 등록'}
      subtitle="시설 기본 정보, 예약·승인 정책 및 담당자를 설정합니다."
      footer={
        <>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
          >
            취소
          </button>
          <button
            type="submit"
            form="console-facility-form"
            disabled={submitting}
            className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-60"
          >
            {submitting ? '저장 중...' : isEdit ? '변경사항 저장' : '시설 등록'}
          </button>
        </>
      }
    >
      <form id="console-facility-form" onSubmit={handleSubmit} className="p-6 space-y-5">
        {error && (
          <div className="rounded-xl border border-[#ff3b30]/20 bg-[#ff3b30]/10 p-3 text-xs font-medium text-[#ff3b30]">
            {error}
          </div>
        )}

        {/* 섹션 1: 기본 정보 */}
        <section className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            1. 기본 정보
          </div>
          <div className="divide-y divide-black/[0.05] text-[13px]">
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">소속 그룹</label>
              <div className="flex-1 min-w-0">
                <SelectDropdown
                  size="sm"
                  fullWidth
                  value={groupId}
                  onChange={setGroupId}
                  options={groupOptions}
                  headerLabel="소속 시설 그룹"
                />
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">
                시설명 <span className="text-[#ff3b30]">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 대회의실 A, 쏘렌토 공용차량 1호"
                maxLength={100}
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>

            <div className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">시설 코드</label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="예: CONF-3A"
                  maxLength={50}
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] font-mono text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-20 shrink-0">수용 인원</label>
                <div className="flex items-center gap-1.5 flex-1">
                  <input
                    type="number"
                    min={1}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    placeholder="예: 12"
                    className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                  />
                  <span className="text-xs text-[#86868b] shrink-0">명</span>
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">위치</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="예: 본사 3층 동관"
                  maxLength={120}
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-20 shrink-0">운영상태</label>
                <div className="flex-1 min-w-0">
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={status}
                    onChange={(v) => setStatus(v as FacilityStatus)}
                    options={STATUS_OPTIONS}
                    headerLabel="시설 운영 상태"
                  />
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-start gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0 pt-1.5">보유 장비/태그</label>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={amenityInput}
                    onChange={(e) => setAmenityInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAmenity();
                      }
                    }}
                    placeholder="예: 프로젝터, 화상회의, 화이트보드 (Enter 추가)"
                    className="flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={handleAddAmenity}
                    className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-black/[0.03] px-2.5 py-1.5 text-xs font-medium text-[#424245] hover:bg-black/[0.06] transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    추가
                  </button>
                </div>
                {amenities.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {amenities.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-medium text-[#424245]"
                      >
                        {item}
                        <button
                          type="button"
                          onClick={() => handleRemoveAmenity(item)}
                          className="text-[#86868b] hover:text-rose-600"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-start gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0 pt-1.5">이미지 URL</label>
              <div className="flex-1 min-w-0 space-y-2">
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => {
                    setImageUrl(e.target.value);
                    setImageBroken(false);
                  }}
                  placeholder="https://... (선택 사항)"
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
                {imageUrl.trim() && (
                  <div className="flex items-center gap-3 rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-2">
                    {!imageBroken ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imageUrl.trim()}
                        alt="시설 미리보기"
                        onError={() => setImageBroken(true)}
                        className="h-14 w-20 rounded-lg object-cover border border-black/[0.08] bg-white shrink-0"
                      />
                    ) : (
                      <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded-lg border border-black/[0.08] bg-white text-[#86868b]">
                        <ImageIcon className="h-5 w-5" />
                      </div>
                    )}
                    <div className="text-[11px] text-[#6e6e73]">
                      {imageBroken
                        ? '이미지를 불러올 수 없습니다. URL을 확인해 주세요.'
                        : '시설 카드 및 상세 화면에 표시될 이미지 미리보기입니다.'}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-start gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0 pt-1.5">스펙 / 안내사항</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="시설 상세 스펙, 이용 수칙 및 주의사항을 입력하세요."
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition resize-none"
              />
            </div>
          </div>
        </section>

        {/* 섹션 2: 예약 및 승인 정책 */}
        <section className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            2. 예약 및 승인 정책
          </div>
          <div className="divide-y divide-black/[0.05] text-[13px]">
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setApprovalPolicy(FacilityApprovalPolicy.INSTANT);
                  setManagerError(null);
                }}
                className={`rounded-xl border p-3 text-left transition ${
                  approvalPolicy === FacilityApprovalPolicy.INSTANT
                    ? 'border-[#0071e3] bg-[#007aff]/[0.06]'
                    : 'border-black/[0.08] hover:bg-black/[0.02]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f]">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 ${
                      approvalPolicy === FacilityApprovalPolicy.INSTANT
                        ? 'text-[#0071e3]'
                        : 'text-[#86868b]'
                    }`}
                  />
                  즉시 확정 (INSTANT)
                </div>
                <div className="mt-1 text-[11px] text-[#6e6e73] leading-relaxed">
                  시간 충돌이 없으면 신청 즉시 예약이 확정됩니다.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setApprovalPolicy(FacilityApprovalPolicy.APPROVAL)}
                className={`rounded-xl border p-3 text-left transition ${
                  approvalPolicy === FacilityApprovalPolicy.APPROVAL
                    ? 'border-[#0071e3] bg-[#007aff]/[0.06]'
                    : 'border-black/[0.08] hover:bg-black/[0.02]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f]">
                  <ShieldCheck
                    className={`h-3.5 w-3.5 ${
                      approvalPolicy === FacilityApprovalPolicy.APPROVAL
                        ? 'text-[#0071e3]'
                        : 'text-[#86868b]'
                    }`}
                  />
                  담당자 승인 필요 (APPROVAL)
                </div>
                <div className="mt-1 text-[11px] text-[#6e6e73] leading-relaxed">
                  승인 대기 상태가 되며, 지정 담당자(1명 이상 필수) 또는 관리자 승인이 필요합니다.
                </div>
              </button>
            </div>

            <div className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">운영 시작</label>
                <div className="flex-1 min-w-0">
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={operatingStartTime}
                    onChange={setOperatingStartTime}
                    options={TIME_OPTIONS}
                    headerLabel="운영 시작 시간"
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-20 shrink-0">운영 종료</label>
                <div className="flex-1 min-w-0">
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={operatingEndTime}
                    onChange={setOperatingEndTime}
                    options={TIME_OPTIONS}
                    headerLabel="운영 종료 시간"
                  />
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">최대 예약 기간</label>
                <div className="flex items-center gap-1.5 flex-1">
                  <input
                    type="number"
                    min={0}
                    value={maxAdvanceDays}
                    onChange={(e) => setMaxAdvanceDays(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                  />
                  <span className="text-xs text-[#86868b] shrink-0">일 전까지</span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-24 shrink-0">1회 최대 시간</label>
                <div className="flex items-center gap-1.5 flex-1">
                  <input
                    type="number"
                    min={0}
                    step={30}
                    value={maxDurationMinutes}
                    onChange={(e) => setMaxDurationMinutes(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                  />
                  <span className="text-xs text-[#86868b] shrink-0">분 (0=무제한)</span>
                </div>
              </div>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[#1d1d1f]">반복 예약 허용</div>
                <div className="text-[11px] text-[#86868b]">
                  정기 회의 등 매주 반복 예약 신청을 허용합니다. (예약 단위는 30분/60분 기준)
                </div>
              </div>
              <ToggleSwitch
                checked={allowRecurring}
                onChange={setAllowRecurring}
                size="sm"
                color="sky"
                showStatusText={false}
              />
            </div>
          </div>
        </section>

        {/* 섹션 3: 시설 담당자 지정 */}
        <section className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#6e6e73]">
              3. 시설 담당자 지정{' '}
              {approvalPolicy === FacilityApprovalPolicy.APPROVAL && (
                <span className="text-amber-600">(승인 정책 필수)</span>
              )}
            </span>
          </div>
          <div className="p-4">
            <FacilityManagerPicker
              departments={departments}
              departmentTree={departmentTree}
              users={users}
              value={managers}
              onChange={handleManagersChange}
              approvalPolicy={approvalPolicy}
              error={managerError}
              containerRef={managerSectionRef}
            />
          </div>
        </section>
      </form>
    </ConsoleModal>
  );
};
