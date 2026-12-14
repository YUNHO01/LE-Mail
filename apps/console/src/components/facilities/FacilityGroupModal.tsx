'use client';

import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Building2,
  Car,
  Coffee,
  FolderKanban,
  Monitor,
  Package,
  Presentation,
  Wrench,
} from 'lucide-react';
import type {
  CreateFacilityGroupRequest,
  FacilityGroupDto,
  UpdateFacilityGroupRequest,
} from '@lemail/shared-types';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { ColorPickerPopover } from '@/components/common/ColorPickerPopover';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';

export const FACILITY_GROUP_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Building2,
  Presentation,
  Car,
  Monitor,
  Briefcase,
  Coffee,
  Wrench,
  Package,
  FolderKanban,
};

export const FACILITY_GROUP_ICON_OPTIONS: SelectDropdownOption[] = [
  { value: 'Building2', label: '건물 / 회의실', icon: <Building2 className="h-3.5 w-3.5" /> },
  { value: 'Presentation', label: '세미나 / 강당', icon: <Presentation className="h-3.5 w-3.5" /> },
  { value: 'Car', label: '공용 차량', icon: <Car className="h-3.5 w-3.5" /> },
  { value: 'Monitor', label: 'IT / 영상 장비', icon: <Monitor className="h-3.5 w-3.5" /> },
  { value: 'Briefcase', label: '업무 공간', icon: <Briefcase className="h-3.5 w-3.5" /> },
  { value: 'Coffee', label: '라운지 / 휴게', icon: <Coffee className="h-3.5 w-3.5" /> },
  { value: 'Wrench', label: '공구 / 특수 장비', icon: <Wrench className="h-3.5 w-3.5" /> },
  { value: 'Package', label: '기타 자원', icon: <Package className="h-3.5 w-3.5" /> },
];

export function renderFacilityGroupIcon(iconName?: string | null, className = 'h-4 w-4') {
  const IconComp = (iconName && FACILITY_GROUP_ICON_MAP[iconName]) || Building2;
  return <IconComp className={className} />;
}

interface FacilityGroupModalProps {
  open: boolean;
  group?: FacilityGroupDto | null;
  onClose: () => void;
  onSubmit: (dto: CreateFacilityGroupRequest | UpdateFacilityGroupRequest) => Promise<void>;
}

export const FacilityGroupModal: React.FC<FacilityGroupModalProps> = ({
  open,
  group,
  onClose,
  onSubmit,
}) => {
  const isEdit = Boolean(group);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('Building2');
  const [color, setColor] = useState('#0071e3');
  const [isActive, setIsActive] = useState(true);
  const [allowVisitorManagement, setAllowVisitorManagement] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (group) {
      setName(group.name);
      setDescription(group.description || '');
      setIcon(group.icon || 'Building2');
      setColor(group.color || '#0071e3');
      setIsActive(group.isActive);
      setAllowVisitorManagement(Boolean(group.allowVisitorManagement));
    } else {
      setName('');
      setDescription('');
      setIcon('Building2');
      setColor('#0071e3');
      setIsActive(true);
      setAllowVisitorManagement(false);
    }
    setError(null);
  }, [open, group]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('그룹 이름을 입력해 주세요.');
      return;
    }
    if (trimmedName.length > 100) {
      setError('그룹 이름은 100자 이하로 입력해 주세요.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        name: trimmedName,
        description: description.trim() || null,
        icon,
        color,
        isActive,
        allowVisitorManagement,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEdit
            ? '시설 그룹 수정에 실패했습니다.'
            : '시설 그룹 등록에 실패했습니다.',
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
      maxWidthClass="max-w-lg"
      icon={renderFacilityGroupIcon(icon, 'h-4 w-4')}
      title={isEdit ? '시설 그룹 수정' : '새 시설 그룹 등록'}
      subtitle="회의실, 공용차량, 장비 등 시설을 분류하는 그룹을 관리합니다."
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
            form="console-facility-group-form"
            disabled={submitting}
            className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-60"
          >
            {submitting ? '저장 중...' : isEdit ? '그룹 저장' : '그룹 등록'}
          </button>
        </>
      }
    >
      <form id="console-facility-group-form" onSubmit={handleSubmit} className="p-6 space-y-4">
        {error && (
          <div className="rounded-xl border border-[#ff3b30]/20 bg-[#ff3b30]/10 p-3 text-xs text-[#ff3b30]">
            {error}
          </div>
        )}

        <div className="rounded-2xl bg-white border border-black/[0.08] divide-y divide-black/[0.05] text-[13px]">
          <div className="px-4 py-2.5 flex items-center gap-3">
            <label className="text-[#86868b] text-xs w-24 shrink-0">
              그룹명 <span className="text-[#ff3b30]">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 본사 회의실, 공용 차량, 촬영 장비"
              maxLength={100}
              className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
            />
          </div>

          <div className="px-4 py-2.5 flex items-center gap-3">
            <label className="text-[#86868b] text-xs w-24 shrink-0">설명</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="그룹 용도나 위치 안내를 입력하세요."
              maxLength={255}
              className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
            />
          </div>

          <div className="px-4 py-2.5 flex items-center gap-3">
            <label className="text-[#86868b] text-xs w-24 shrink-0">아이콘</label>
            <div className="flex-1 min-w-0">
              <SelectDropdown
                size="sm"
                fullWidth
                value={icon}
                onChange={setIcon}
                options={FACILITY_GROUP_ICON_OPTIONS}
                headerLabel="그룹 아이콘 선택"
              />
            </div>
          </div>

          <div className="px-4 py-2.5 flex items-center gap-3">
            <label className="text-[#86868b] text-xs w-24 shrink-0">테마 색상</label>
            <div className="flex items-center gap-2.5">
              <ColorPickerPopover value={color} onChange={setColor} disabled={submitting} />
              <span className="font-mono text-xs text-[#6e6e73]">{color}</span>
            </div>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#1d1d1f]">활성 상태</div>
              <div className="text-[11px] text-[#86868b]">
                비활성 그룹은 사용자 예약 화면 필터에서 숨겨집니다.
              </div>
            </div>
            <ToggleSwitch
              checked={isActive}
              onChange={setIsActive}
              size="sm"
              color="sky"
              showStatusText={false}
              disabled={submitting}
            />
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#1d1d1f]">방문관리 사용 여부</div>
              <div className="text-[11px] text-[#86868b]">
                ON으로 설정하면 방문관리 서비스에서 이 그룹과 소속 시설을 방문 장소로 사용합니다.
              </div>
            </div>
            <ToggleSwitch
              checked={allowVisitorManagement}
              onChange={setAllowVisitorManagement}
              size="sm"
              color="indigo"
              showStatusText={false}
              disabled={submitting}
            />
          </div>
        </div>
      </form>
    </ConsoleModal>
  );
};
