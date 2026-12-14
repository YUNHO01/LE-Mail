'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, Check, ChevronDown, ChevronRight, MapPin } from 'lucide-react';
import type { FacilityDto } from '@lemail/shared-types';

export interface FacilityTreeSelectProps {
  facilities: FacilityDto[];
  value: string;
  onChange: (facility: FacilityDto | null) => void;
  placeholder?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  openUpward: boolean;
}

export function FacilityTreeSelect({
  facilities,
  value,
  onChange,
  placeholder = '등록된 시설(회의실)에서 선택 (선택 사항)',
}: FacilityTreeSelectProps) {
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

  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; items: FacilityDto[] }>();
    for (const f of facilities) {
      if (f.status !== 'ACTIVE') continue;
      const gid = f.groupId || 'ungrouped';
      const gname = f.groupName || '기타 시설';
      if (!map.has(gid)) {
        map.set(gid, { id: gid, name: gname, items: [] });
      }
      map.get(gid)!.items.push(f);
    }
    return Array.from(map.values());
  }, [facilities]);

  const allGroupIds = useMemo(() => groups.map((g) => g.id), [groups]);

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
    const openUpward = spaceBelow < 260 && rect.top > spaceBelow;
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
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [isOpen, updatePosition]);

  const selectedFacility = facilities.find((f) => f.id === value);
  const allExpanded = allGroupIds.length > 0 && allGroupIds.every((id) => expandedIds.has(id));

  const toggleGroup = (gid: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(gid)) next.delete(gid);
      else next.add(gid);
      return next;
    });
  };

  return (
    <div className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`flex w-full h-[38px] items-center justify-between gap-2 rounded-xl border bg-white px-3 text-xs font-medium shadow-xs transition select-none ${
          isOpen
            ? 'border-[#0071e3] ring-2 ring-[#0071e3]/15 text-[#1d1d1f] cursor-pointer'
            : 'border-black/[0.12] text-[#1d1d1f] hover:border-black/[0.2] hover:bg-black/[0.02] cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Building2 className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
          <span className={`truncate ${selectedFacility ? 'text-[#1d1d1f]' : 'text-[#86868b]'}`}>
            {selectedFacility
              ? `${selectedFacility.groupName ? `${selectedFacility.groupName} · ` : ''}${selectedFacility.name}${selectedFacility.location ? ` (${selectedFacility.location})` : ''}`
              : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#86868b] shrink-0 transition-transform ${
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
            className="rounded-xl border border-black/[0.08] bg-white py-1.5 shadow-xl z-[9999]"
          >
            <div className="px-3 py-1 border-b border-black/[0.06] flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold text-[#86868b]">시설 선택</span>
              {allGroupIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedIds(allExpanded ? new Set() : new Set(allGroupIds))
                  }
                  className="text-[10px] font-medium text-[#0071e3] hover:underline"
                >
                  {allExpanded ? '모두 접기' : '모두 펼치기'}
                </button>
              )}
            </div>
            <div className="py-1 max-h-64 overflow-y-auto">
              {groups.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-[#86868b]">
                  선택 가능한 시설이 없습니다.
                </div>
              ) : (
                groups.map((g) => {
                  const isExpanded = expandedIds.has(g.id);
                  return (
                    <div key={g.id}>
                      <button
                        type="button"
                        onClick={() => toggleGroup(g.id)}
                        className="w-full px-2.5 py-1.5 text-left text-xs font-semibold text-[#1d1d1f] flex items-center gap-1.5 hover:bg-black/[0.03]"
                      >
                        <span className="w-4 h-4 flex items-center justify-center text-[#86868b]">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <Building2 className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{g.name}</span>
                        <span className="ml-auto text-[10px] font-normal text-[#86868b]">
                          {g.items.length}
                        </span>
                      </button>
                      {isExpanded &&
                        g.items.map((f) => {
                          const isSelected = f.id === value;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => {
                                onChange(f);
                                setIsOpen(false);
                              }}
                              style={{ paddingLeft: '30px' }}
                              className={`w-full pr-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 ${
                                isSelected
                                  ? 'bg-[#007aff]/10 text-[#0071e3] font-semibold'
                                  : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
                                <span className="truncate">
                                  {f.name}
                                  {f.location ? ` (${f.location})` : ''}
                                </span>
                              </span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#0071e3] shrink-0" />}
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
