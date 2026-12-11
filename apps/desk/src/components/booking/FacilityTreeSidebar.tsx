'use client';

import React, { useMemo, useState } from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Clock,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { FacilityDto, FacilityGroupDto } from '@lemail/shared-types';
import {
  DEFAULT_GROUP_COLOR,
  hexToRgba,
  isLightHexColor,
  normalizeHexColor,
} from '../../lib/color';
import { ToggleSwitch } from '../common/ToggleSwitch';

export interface FacilityTreeSidebarProps {
  groups: FacilityGroupDto[];
  facilities: FacilityDto[];
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string | null) => void;
  selectedFacility: FacilityDto | null;
  onSelectFacility: (facility: FacilityDto | null) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onlyAvailable: boolean;
  onOnlyAvailableChange: (val: boolean) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onClickNewBooking?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const FacilityTreeSidebar: React.FC<FacilityTreeSidebarProps> = ({
  groups,
  facilities,
  selectedGroupId,
  onSelectGroup,
  selectedFacility,
  onSelectFacility,
  searchQuery,
  onSearchChange,
  onlyAvailable,
  onOnlyAvailableChange,
  onRefresh,
  refreshing = false,
  onClickNewBooking,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const filteredFacilities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return facilities.filter((f) => {
      if (onlyAvailable && f.status !== 'ACTIVE') return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.location ?? '').toLowerCase().includes(q) ||
        (f.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [facilities, onlyAvailable, searchQuery]);

  const facilitiesByGroup = useMemo(() => {
    const map = new Map<string, FacilityDto[]>();
    const ungrouped: FacilityDto[] = [];
    for (const f of filteredFacilities) {
      if (f.groupId) {
        const list = map.get(f.groupId) ?? [];
        list.push(f);
        map.set(f.groupId, list);
      } else {
        ungrouped.push(f);
      }
    }
    return { map, ungrouped };
  }, [filteredFacilities]);

  const toggleExpand = (groupId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !(prev[groupId] ?? true),
    }));
  };

  const groupColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.id, normalizeHexColor(g.color));
    }
    return map;
  }, [groups]);

  const selectedFacilityColor = selectedFacility?.groupId
    ? (groupColorMap.get(selectedFacility.groupId) ?? DEFAULT_GROUP_COLOR)
    : DEFAULT_GROUP_COLOR;

  const isGroupExpanded = (groupId: string) => {
    if (searchQuery.trim()) return true;
    return expandedGroups[groupId] ?? true;
  };

  const renderFacilityItem = (facility: FacilityDto, groupColor: string) => {
    const isFacSelected = selectedFacility?.id === facility.id;
    const isMaintenance = facility.status === 'MAINTENANCE';
    const isLightBg = isFacSelected && isLightHexColor(groupColor);

    return (
      <button
        key={facility.id}
        type="button"
        onClick={() => {
          onSelectFacility(facility);
          onCloseMobile?.();
        }}
        style={
          isFacSelected
            ? {
                backgroundColor: groupColor,
                color: isLightBg ? '#1d1d1f' : '#ffffff',
              }
            : undefined
        }
        className={`flex w-full items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left text-[11px] transition ${
          isFacSelected
            ? 'font-semibold shadow-xs'
            : isMaintenance
              ? 'text-[#86868b] hover:bg-black/[0.04]'
              : 'text-[#424245] hover:bg-black/[0.04] hover:text-[#1d1d1f]'
        }`}
      >
        <span className="truncate">{facility.name}</span>
        {isMaintenance && (
          <span
            className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold ${
              isFacSelected
                ? isLightBg
                  ? 'border border-black/15 bg-black/10 text-[#1d1d1f]'
                  : 'border border-white/20 bg-white/20 text-white'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            점검중
          </span>
        )}
      </button>
    );
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-white">
      {/* Mobile Drawer Close Bar */}
      {onCloseMobile && (
        <div className="flex items-center justify-between border-b border-black/[0.08] bg-white px-4 py-2.5 lg:hidden">
          <span className="text-xs font-bold text-[#1d1d1f]">시설 그룹 및 필터</span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
            aria-label="필터 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 상단 타이틀 & 액션 (업무 보드/게시판 좌측 패널 규격) */}
      <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
        <div>
          <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">시설현황</h1>
          <p className="mt-0.5 text-[11px] text-[#86868b]">
            전체 {facilities.length}개 시설 · {groups.length}개 그룹
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onClickNewBooking && (
            <button
              type="button"
              onClick={() => {
                onClickNewBooking();
                onCloseMobile?.();
              }}
              title="새 시설 예약 신청"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.05] transition"
            >
              <Plus className="h-3.5 w-3.5 text-[#0071e3]" />
              <span>예약 신청</span>
            </button>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              title="새로고침"
              className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-40 transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="space-y-2.5 border-b border-black/[0.08] px-4 pb-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="시설명, 위치 검색..."
            className="h-8 w-full rounded-lg border border-black/[0.1] bg-[#f5f5f7]/60 pl-8 pr-7 text-xs text-[#1d1d1f] placeholder-[#86868b] transition focus:border-[#0071e3] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071e3]/15"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              aria-label="검색어 지우기"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between rounded-lg bg-[#f5f5f7]/70 px-2.5 py-1.5 border border-black/[0.06]">
          <span className="text-[11px] font-medium text-[#424245]">예약 가능 시설만 보기</span>
          <ToggleSwitch
            checked={onlyAvailable}
            onChange={onOnlyAvailableChange}
            size="sm"
            color="primary"
            showStatusText={false}
          />
        </div>
      </div>

      {/* Group & Facility Tree */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {/* All Facilities */}
        <button
          type="button"
          onClick={() => {
            onSelectGroup(null);
            onSelectFacility(null);
          }}
          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
            selectedGroupId === null && !selectedFacility
              ? 'bg-[#007aff]/12 font-semibold text-[#0071e3]'
              : 'font-medium text-[#1d1d1f] hover:bg-black/[0.04]'
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">전체 시설</span>
          </span>
          <span
            className={`ml-2 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
              selectedGroupId === null && !selectedFacility
                ? 'bg-[#0071e3]/15 text-[#0071e3]'
                : 'bg-black/[0.06] text-[#6e6e73]'
            }`}
          >
            {filteredFacilities.length}
          </span>
        </button>

        {/* Groups */}
        {groups.map((group) => {
          const groupFacilities = facilitiesByGroup.map.get(group.id) ?? [];
          const expanded = isGroupExpanded(group.id);
          const isGroupSelected = selectedGroupId === group.id;
          const groupColor = normalizeHexColor(group.color);
          const isLightGroup = isLightHexColor(groupColor);

          return (
            <div key={group.id} className="space-y-0.5">
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  onSelectGroup(group.id);
                  onSelectFacility(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectGroup(group.id);
                    onSelectFacility(null);
                  }
                }}
                style={
                  isGroupSelected
                    ? {
                        backgroundColor: hexToRgba(groupColor, 0.14),
                        color: isLightGroup ? '#1d1d1f' : groupColor,
                        boxShadow: `inset 3px 0 0 ${groupColor}`,
                      }
                    : undefined
                }
                className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                  isGroupSelected
                    ? 'font-semibold'
                    : 'font-medium text-[#1d1d1f] hover:bg-black/[0.04]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => toggleExpand(group.id, e)}
                    className="rounded p-0.5 text-[#86868b] hover:bg-black/[0.06] hover:text-[#1d1d1f]"
                    aria-label={expanded ? '그룹 접기' : '그룹 펼치기'}
                  >
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: groupColor }}
                  />
                  <span className="truncate">{group.name}</span>
                </span>
                <span
                  style={
                    isGroupSelected
                      ? {
                          backgroundColor: hexToRgba(groupColor, 0.18),
                          color: isLightGroup ? '#1d1d1f' : groupColor,
                        }
                      : undefined
                  }
                  className={`ml-2 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    isGroupSelected ? '' : 'bg-black/[0.06] text-[#6e6e73]'
                  }`}
                >
                  {groupFacilities.length}
                </span>
              </div>

              {expanded && groupFacilities.length > 0 && (
                <div className="ml-4 space-y-0.5 border-l border-black/[0.08] pl-2">
                  {groupFacilities.map((facility) =>
                    renderFacilityItem(facility, groupColor),
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Ungrouped Facilities */}
        {facilitiesByGroup.ungrouped.length > 0 && (
          <div className="pt-1 space-y-0.5">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#86868b]">
              미분류 ({facilitiesByGroup.ungrouped.length})
            </div>
            <div className="space-y-0.5 pl-2">
              {facilitiesByGroup.ungrouped.map((facility) =>
                renderFacilityItem(facility, DEFAULT_GROUP_COLOR),
              )}
            </div>
          </div>
        )}

        {filteredFacilities.length === 0 && (
          <div className="px-3 py-8 text-center text-xs text-[#86868b]">
            조건에 맞는 시설이 없습니다.
          </div>
        )}
      </div>

      {/* Selected Facility Summary Card */}
      {selectedFacility && (
        <div className="border-t border-black/[0.08] bg-white p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Building2
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: selectedFacilityColor }}
                />
                <span className="truncate text-xs font-bold text-[#1d1d1f]">
                  {selectedFacility.name}
                </span>
              </div>
              {selectedFacility.groupName && (
                <p className="mt-0.5 truncate text-[10px] text-[#86868b]">
                  {selectedFacility.groupName}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectFacility(null)}
              className="rounded p-0.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              aria-label="선택 해제"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2 flex flex-wrap gap-1">
            {selectedFacility.status === 'MAINTENANCE' ? (
              <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 border border-amber-200">
                점검중
              </span>
            ) : (
              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                운영중
              </span>
            )}
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold border ${
                selectedFacility.approvalPolicy === 'INSTANT'
                  ? 'bg-sky-50 text-sky-700 border-sky-200'
                  : 'bg-indigo-50 text-indigo-700 border-indigo-200'
              }`}
            >
              {selectedFacility.approvalPolicy === 'INSTANT' ? '즉시 확정' : '승인 필요'}
            </span>
          </div>

          <div className="mt-2.5 space-y-1 text-[11px] text-[#6e6e73]">
            {selectedFacility.location && (
              <div className="flex items-center gap-1.5 truncate">
                <MapPin className="h-3 w-3 shrink-0 text-[#86868b]" />
                <span className="truncate">{selectedFacility.location}</span>
              </div>
            )}
            {selectedFacility.capacity !== null && (
              <div className="flex items-center gap-1.5">
                <Users className="h-3 w-3 shrink-0 text-[#86868b]" />
                <span>최대 {selectedFacility.capacity}명</span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <Clock className="h-3 w-3 shrink-0 text-[#86868b]" />
              <span>
                {selectedFacility.operatingStartTime && selectedFacility.operatingEndTime
                  ? `${selectedFacility.operatingStartTime} ~ ${selectedFacility.operatingEndTime}`
                  : '24시간 운영'}
              </span>
            </div>
          </div>

          {selectedFacility.amenities && selectedFacility.amenities.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {selectedFacility.amenities.slice(0, 4).map((item) => (
                <span
                  key={item}
                  className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[10px] font-medium text-[#424245]"
                >
                  {item}
                </span>
              ))}
              {selectedFacility.amenities.length > 4 && (
                <span className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[10px] font-medium text-[#86868b]">
                  +{selectedFacility.amenities.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] h-full overflow-hidden bg-white">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/25 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 flex h-full w-[340px] max-w-[85vw] flex-col bg-white shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}
    </>
  );
};
