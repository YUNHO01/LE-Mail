'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  MapPin,
} from 'lucide-react';
import type { VisitorSiteDto, VisitorZoneDto } from '@lemail/shared-types';

export interface VisitorFacilityTreeSelectProps {
  sites: VisitorSiteDto[];
  zones: VisitorZoneDto[];
  value: string;
  onChange: (zoneId: string, siteId: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  headerLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  disabled?: boolean;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  openUpward: boolean;
}

export function VisitorFacilityTreeSelect({
  sites,
  zones,
  value,
  onChange,
  allowEmpty = false,
  emptyLabel = '선택 안함',
  headerLabel = '방문 시설 선택',
  placeholder = '방문 시설을 선택하세요',
  size = 'md',
  fullWidth = true,
  disabled = false,
}: VisitorFacilityTreeSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const groupsWithZones = useMemo(
    () =>
      sites
        .map((site) => ({
          site,
          facilities: zones.filter((z) => z.siteId === site.id),
        }))
        .filter((g) => g.facilities.length > 0),
    [sites, zones],
  );

  const allGroupIds = useMemo(
    () => groupsWithZones.map((g) => g.site.id),
    [groupsWithZones],
  );

  useEffect(() => {
    if (allGroupIds.length === 0) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      setExpandedIds(new Set(allGroupIds));
    }
  }, [allGroupIds]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 280 && rect.top > spaceBelow;
    setCoords({
      top: openUpward ? rect.top - 4 : rect.bottom + 4,
      left: rect.left,
      minWidth: rect.width,
      openUpward,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const onResizeOrScroll = () => updatePosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, updatePosition]);

  const selectedZone = zones.find((z) => z.id === value);
  const allExpanded = allGroupIds.length > 0 && allGroupIds.every((id) => expandedIds.has(id));

  const toggleGroup = (siteId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(siteId)) {
        next.delete(siteId);
      } else {
        next.add(siteId);
      }
      return next;
    });
  };

  const sizeClasses =
    size === 'md'
      ? 'h-[38px] px-3 text-xs rounded-xl'
      : 'h-8 px-3 text-xs rounded-lg';

  return (
    <div className={`relative ${fullWidth ? 'w-full' : 'inline-block'}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        className={`flex items-center justify-between gap-2 border bg-white font-medium shadow-xs transition select-none ${
          fullWidth ? 'w-full' : ''
        } ${sizeClasses} ${
          disabled
            ? 'border-black/[0.08] bg-[#f5f5f7] text-[#86868b] cursor-not-allowed opacity-75'
            : isOpen
              ? 'border-[#0071e3] ring-2 ring-[#0071e3]/15 text-[#1d1d1f] cursor-pointer'
              : 'border-black/[0.12] text-[#1d1d1f] hover:border-black/[0.2] hover:bg-black/[0.02] cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Building2 className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
          <span className={`truncate ${selectedZone || (allowEmpty && !value) ? 'text-[#1d1d1f]' : 'text-[#86868b]'}`}>
            {selectedZone
              ? `${selectedZone.siteName ? `${selectedZone.siteName} · ` : ''}${selectedZone.name}`
              : allowEmpty && !value
                ? emptyLabel
                : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#86868b] shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        mounted &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              minWidth: coords.minWidth,
              transform: coords.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="rounded-xl border border-black/[0.08] bg-white py-1.5 shadow-xl z-[9999] animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="px-3 py-1 border-b border-black/[0.06] flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold text-[#86868b] uppercase tracking-wider">
                {headerLabel}
              </span>
              {allGroupIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedIds(allExpanded ? new Set() : new Set(allGroupIds))
                  }
                  className="text-[10px] font-medium text-[#0071e3] hover:underline shrink-0"
                >
                  {allExpanded ? '모두 접기' : '모두 펼치기'}
                </button>
              )}
            </div>

            <div className="py-1 max-h-72 overflow-y-auto">
              {allowEmpty && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('', '');
                    setIsOpen(false);
                  }}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer border-b border-black/[0.05] mb-1 ${
                    !value
                      ? 'bg-[#007aff]/10 text-[#0071e3] font-semibold'
                      : 'text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]'
                  }`}
                >
                  <span>{emptyLabel}</span>
                  {!value && <Check className="w-3.5 h-3.5 text-[#0071e3] shrink-0" />}
                </button>
              )}
              {groupsWithZones.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-[#86868b]">
                  방문관리가 활성화된 시설이 없습니다.
                </div>
              ) : (
                groupsWithZones.map(({ site, facilities }) => {
                  const isExpanded = expandedIds.has(site.id);
                  return (
                    <div key={site.id}>
                      {/* 그룹 헤더: 선택 불가, 클릭 시 펼침/접기 */}
                      <button
                        type="button"
                        onClick={() => toggleGroup(site.id)}
                        className="w-full px-2.5 py-1.5 text-left text-xs font-semibold text-[#1d1d1f] flex items-center gap-1.5 hover:bg-black/[0.03] transition cursor-pointer"
                      >
                        <span className="w-4 h-4 flex items-center justify-center text-[#86868b] shrink-0">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <Building2 className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{site.name}</span>
                        <span className="ml-auto text-[10px] font-normal text-[#86868b]">
                          {facilities.length}
                        </span>
                      </button>

                      {/* 하위 시설 목록 (선택 가능) */}
                      {isExpanded &&
                        facilities.map((zone) => {
                          const isSelected = value === zone.id;
                          return (
                            <button
                              key={zone.id}
                              type="button"
                              onClick={() => {
                                onChange(zone.id, zone.siteId);
                                setIsOpen(false);
                              }}
                              style={{ paddingLeft: '30px' }}
                              className={`w-full pr-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                                isSelected
                                  ? 'bg-[#007aff]/10 text-[#0071e3] font-semibold'
                                  : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <MapPin
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isSelected ? 'text-[#0071e3]' : 'text-[#86868b]'
                                  }`}
                                />
                                <span className="truncate">{zone.name}</span>
                              </span>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-[#0071e3] shrink-0" />
                              )}
                            </button>
                          );
                        })}
                    </div>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
