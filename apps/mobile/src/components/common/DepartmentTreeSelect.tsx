'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  X,
} from 'lucide-react';
import { DepartmentTreeNodeDto } from '@/lib/api';

export interface DepartmentTreeSelectProps {
  tree: DepartmentTreeNodeDto[];
  value: string;
  onChange: (value: string) => void;
  hasUnassigned?: boolean;
  headerLabel?: string;
  placeholder?: string;
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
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
  fullWidth = true,
  disabled = false,
  className = '',
}: DepartmentTreeSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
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
    }
  }, [allIds]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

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

  const hasAnyExpandable = useMemo(
    () => tree.some((n) => n.children && n.children.length > 0),
    [tree],
  );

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
            style={{ paddingLeft: `${12 + level * 16}px` }}
            className={`w-full pr-4 py-2.5 text-left text-[13px] flex items-center justify-between gap-2 transition cursor-pointer ${
              isSelected
                ? 'bg-[#007AFF]/10 text-[#007AFF] font-semibold'
                : 'text-slate-800 active:bg-slate-100'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => toggleExpand(node.id, e)}
                  aria-label={isExpanded ? '하위 부서 접기' : '하위 부서 펼치기'}
                  className="p-1 -ml-1 rounded-md active:bg-slate-200 text-slate-500 shrink-0"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>
              ) : (
                <span className="w-5 inline-block shrink-0" />
              )}

              {node.isRoot ? (
                <Building2 className="h-4 w-4 shrink-0 text-amber-600" />
              ) : hasChildren && isExpanded ? (
                <FolderOpen
                  className={`h-4 w-4 shrink-0 ${
                    isSelected ? 'text-[#007AFF]' : 'text-sky-500'
                  }`}
                />
              ) : (
                <Folder
                  className={`h-4 w-4 shrink-0 ${
                    isSelected ? 'text-[#007AFF]' : 'text-slate-400'
                  }`}
                />
              )}

              <span className={`truncate ${node.isRoot ? 'font-semibold' : ''}`}>
                {displayName}
              </span>
            </span>

            {isSelected && <Check className="h-4 w-4 text-[#007AFF] shrink-0" />}
          </div>

          {hasChildren && isExpanded && renderNodes(node.children, level + 1)}
        </div>
      );
    });
  };

  return (
    <div className={`relative ${fullWidth ? 'w-full' : 'inline-block'} ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen(true)}
        className={`flex items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2 text-xs font-semibold transition select-none ${
          fullWidth ? 'w-full' : ''
        } ${
          disabled
            ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
            : isOpen
              ? 'border-[#007AFF] ring-2 ring-[#007AFF]/15 text-slate-900'
              : 'border-slate-200 text-slate-800 active:bg-slate-50'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Building2 className="h-3.5 w-3.5 text-[#007AFF] shrink-0" />
          <span className="truncate">{selectedLabel}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-slate-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/40 backdrop-blur-[1px]"
            onClick={() => setIsOpen(false)}
          >
            <div
              className="w-full max-w-lg rounded-t-2xl bg-white shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* 핸들 바 */}
              <div className="flex justify-center pt-2.5 pb-1">
                <div className="h-1 w-10 rounded-full bg-slate-200" />
              </div>

              {/* 헤더 */}
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100">
                <span className="text-sm font-bold text-slate-900">{headerLabel}</span>
                <div className="flex items-center gap-3">
                  {hasAnyExpandable && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds(allExpanded ? new Set() : new Set(allIds))
                      }
                      className="text-xs font-semibold text-[#007AFF]"
                    >
                      {allExpanded ? '모두 접기' : '모두 펼치기'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="rounded-full p-1 text-slate-400 active:bg-slate-100"
                    aria-label="닫기"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* 트리 목록 */}
              <div className="flex-1 overflow-y-auto py-1.5 pb-6 divide-y divide-slate-50">
                <button
                  type="button"
                  onClick={() => handleSelect('all')}
                  className={`w-full px-4 py-2.5 text-left text-[13px] flex items-center justify-between gap-2 transition ${
                    value === 'all'
                      ? 'bg-[#007AFF]/10 text-[#007AFF] font-semibold'
                      : 'text-slate-800 active:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Building2 className="h-4 w-4 text-[#007AFF] shrink-0" />
                    <span className="truncate">전체 부서</span>
                  </span>
                  {value === 'all' && <Check className="h-4 w-4 text-[#007AFF] shrink-0" />}
                </button>

                {tree.length > 0 && renderNodes(tree)}

                {hasUnassigned && (
                  <button
                    type="button"
                    onClick={() => handleSelect('unassigned')}
                    className={`w-full px-4 py-2.5 text-left text-[13px] flex items-center justify-between gap-2 transition ${
                      value === 'unassigned'
                        ? 'bg-[#007AFF]/10 text-[#007AFF] font-semibold'
                        : 'text-slate-800 active:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 pl-5">
                      <span className="truncate text-slate-600">소속 미지정</span>
                    </span>
                    {value === 'unassigned' && (
                      <Check className="h-4 w-4 text-[#007AFF] shrink-0" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
