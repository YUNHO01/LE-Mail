'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
} from 'lucide-react';
import { DepartmentTreeNodeDto } from '@/lib/api';

export interface DepartmentTreeSelectProps {
  tree: DepartmentTreeNodeDto[];
  value: string;
  onChange: (value: string) => void;
  hasUnassigned?: boolean;
  headerLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  disabled?: boolean;
  align?: 'left' | 'right';
  menuWidthClass?: string;
  className?: string;
  title?: string;
}

interface MenuCoords {
  top: number;
  left?: number;
  right?: number;
  minWidth: number;
  openUpward: boolean;
}

function collectAllNodeIds(nodes: DepartmentTreeNodeDto[]): string[] {
  const ids: string[] = [];
  const walk = (list: DepartmentTreeNodeDto[]) => {
    for (const node of list) {
      ids.push(node.id);
      if (node.children?.length) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

export function DepartmentTreeSelect({
  tree,
  value,
  onChange,
  hasUnassigned = false,
  headerLabel = '부서 필터',
  placeholder = '부서 선택',
  size = 'sm',
  fullWidth = false,
  disabled = false,
  align = 'left',
  menuWidthClass,
  className = '',
  title,
}: DepartmentTreeSelectProps) {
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

  const allIds = useMemo(() => collectAllNodeIds(tree), [tree]);

  // 기본 펼침: 전체 펼침
  useEffect(() => {
    if (allIds.length === 0) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      setExpandedIds(new Set(allIds));
    } else {
      setExpandedIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set(prev);
        for (const id of allIds) {
          if (!next.has(id)) {
            // 새로 추가된 노드가 있어도 기존 상태 유지
          }
        }
        return next;
      });
    }
  }, [allIds]);

  const multiTenantTree = useMemo(
    () => new Set(tree.map((d) => d.tenantId).filter(Boolean)).size > 1,
    [tree],
  );

  const selectedLabel = useMemo(() => {
    if (value === 'all') return '전체 부서';
    if (value === 'unassigned') return '소속 미지정';

    const findLabel = (nodes: DepartmentTreeNodeDto[], depth = 0): string | null => {
      for (const node of nodes) {
        if (node.id === value) {
          return depth === 0 && multiTenantTree && node.tenantName
            ? `[${node.tenantName}] ${node.name}`
            : node.name;
        }
        if (node.children?.length) {
          const found = findLabel(node.children, depth + 1);
          if (found) return found;
        }
      }
      return null;
    };

    return findLabel(tree) || placeholder;
  }, [value, tree, multiTenantTree, placeholder]);

  const updateCoords = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedMenuHeight = 320;
    const openUpward = spaceBelow < estimatedMenuHeight && rect.top > spaceBelow;

    setCoords({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left: align === 'left' ? rect.left : undefined,
      right: align === 'right' ? window.innerWidth - rect.right : undefined,
      minWidth: Math.max(rect.width, 240),
      openUpward,
    });
  }, [align]);

  useEffect(() => {
    if (!isOpen) return;
    updateCoords();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handleScrollOrResize = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      updateCoords();
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, updateCoords]);

  const toggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setIsOpen(false);
  };

  const hasAnyExpandable = useMemo(() => {
    const check = (nodes: DepartmentTreeNodeDto[]): boolean =>
      nodes.some((n) => (n.children && n.children.length > 0) || false);
    return check(tree);
  }, [tree]);

  const allExpanded = allIds.length > 0 && expandedIds.size >= allIds.length;

  const renderNodes = (nodes: DepartmentTreeNodeDto[], level = 0): React.ReactNode => {
    return nodes.map((node) => {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const isExpanded = expandedIds.has(node.id);
      const isSelected = value === node.id;
      const displayName =
        level === 0 && multiTenantTree && node.tenantName
          ? `[${node.tenantName}] ${node.name}`
          : node.name;

      return (
        <div key={node.id}>
          <div
            role="button"
            tabIndex={0}
            onClick={() => handleSelect(node.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleSelect(node.id);
              }
            }}
            style={{ paddingLeft: `${10 + level * 14}px` }}
            className={`w-full pr-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
              isSelected
                ? 'bg-[#007aff]/10 text-[#0071e3] font-semibold'
                : 'text-[#1d1d1f] hover:bg-black/[0.04]'
            }`}
          >
            <span className="flex items-center gap-1 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => toggleExpand(node.id, e)}
                  aria-label={isExpanded ? '하위 부서 접기' : '하위 부서 펼치기'}
                  className="p-0.5 rounded hover:bg-black/[0.08] text-[#6e6e73] shrink-0"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-[18px] inline-block shrink-0" />
              )}

              {node.isRoot ? (
                <Building2 className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              ) : hasChildren && isExpanded ? (
                <FolderOpen
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isSelected ? 'text-[#0071e3]' : 'text-sky-500/80'
                  }`}
                />
              ) : (
                <Folder
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isSelected ? 'text-[#0071e3]' : 'text-slate-400'
                  }`}
                />
              )}

              <span className={`truncate ml-0.5 ${node.isRoot ? 'font-semibold' : ''}`} title={displayName}>
                {displayName}
              </span>
            </span>

            {isSelected && <Check className="w-3.5 h-3.5 text-[#0071e3] shrink-0" />}
          </div>

          {hasChildren && isExpanded && renderNodes(node.children, level + 1)}
        </div>
      );
    });
  };

  const sizeClasses =
    size === 'md'
      ? 'h-[38px] px-3 text-sm rounded-lg'
      : 'h-8 px-3 text-xs rounded-lg';

  return (
    <div className={`relative ${fullWidth ? 'w-full' : 'inline-block'} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        title={title}
        className={`flex items-center justify-between gap-2 border bg-white font-medium shadow-xs transition select-none ${
          fullWidth ? 'w-full' : ''
        } ${sizeClasses} ${
          disabled
            ? 'border-black/[0.08] bg-[#f5f5f7] text-[#86868b] cursor-not-allowed opacity-75'
            : isOpen
              ? 'border-[#0071e3] ring-2 ring-[#0071e3]/15 text-[#1d1d1f] cursor-pointer'
              : 'border-black/[0.1] text-[#1d1d1f] hover:border-black/[0.18] hover:bg-black/[0.02] cursor-pointer'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="flex items-center justify-center w-3.5 h-3.5 shrink-0">
            <Building2 className="h-3.5 w-3.5 text-sky-600" />
          </span>
          <span
            className={`truncate ${
              size === 'sm' ? 'font-semibold text-[#1d1d1f]' : 'text-[#1d1d1f]'
            }`}
          >
            {selectedLabel}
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
              right: coords.right,
              minWidth: coords.minWidth,
              transform: coords.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className={`rounded-xl border border-black/[0.08] bg-white py-1.5 shadow-xl z-[9999] animate-in fade-in zoom-in-95 duration-100 ${
              menuWidthClass || ''
            }`}
          >
            <div className="px-3 py-1 border-b border-black/[0.06] flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold text-[#86868b] uppercase tracking-wider">
                {headerLabel}
              </span>
              {hasAnyExpandable && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedIds(allExpanded ? new Set() : new Set(allIds))
                  }
                  className="text-[10px] font-medium text-[#0071e3] hover:underline shrink-0"
                >
                  {allExpanded ? '모두 접기' : '모두 펼치기'}
                </button>
              )}
            </div>

            <div className="py-1 max-h-72 overflow-y-auto">
              {/* 전체 부서 */}
              <button
                type="button"
                onClick={() => handleSelect('all')}
                className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                  value === 'all'
                    ? 'bg-[#007aff]/10 text-[#0071e3] font-semibold'
                    : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Building2 className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                  <span className="truncate">전체 부서</span>
                </span>
                {value === 'all' && <Check className="w-3.5 h-3.5 text-[#0071e3] shrink-0" />}
              </button>

              {/* 조직도 트리 */}
              {tree.length > 0 && renderNodes(tree)}

              {/* 소속 미지정 */}
              {hasUnassigned && (
                <button
                  type="button"
                  onClick={() => handleSelect('unassigned')}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                    value === 'unassigned'
                      ? 'bg-[#007aff]/10 text-[#0071e3] font-semibold'
                      : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0 pl-[18px]">
                    <span className="truncate text-[#6e6e73]">소속 미지정</span>
                  </span>
                  {value === 'unassigned' && (
                    <Check className="w-3.5 h-3.5 text-[#0071e3] shrink-0" />
                  )}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
