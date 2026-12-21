'use client';

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { DriveItem, DriveShare, DrivePublicLink, DepartmentDto } from '@lemail/shared-types';
import { driveApi } from '../../lib/driveApi';
import {
  X,
  Users,
  Link2,
  Copy,
  Check,
  Trash2,
  Lock,
  Plus,
  Share2,
  User,
  Building2,
  Eye,
  Pencil,
  ShieldCheck,
  Search,
} from 'lucide-react';
import { SelectDropdown } from '../common/SelectDropdown';
import { DatePicker } from '../common/DatePicker';
import { ToggleSwitch } from '../common/ToggleSwitch';

interface ShareCandidate {
  type: 'USER' | 'DEPARTMENT';
  id: string;
  label: string;
  subLabel?: string;
  searchText: string;
}

interface ShareSettingsModalProps {
  item: DriveItem | null;
  onClose: () => void;
}

export const ShareSettingsModal: React.FC<ShareSettingsModalProps> = ({ item, onClose }) => {
  const [tab, setTab] = useState<'internal' | 'public'>('internal');
  const [shares, setShares] = useState<DriveShare[]>([]);
  const [links, setLinks] = useState<DrivePublicLink[]>([]);
  const [loading, setLoading] = useState(false);

  // Directory candidates for autocomplete
  const [users, setUsers] = useState<
    { id: string; name: string; email: string; company?: string | null; department?: string | null }[]
  >([]);
  const [departments, setDepartments] = useState<DepartmentDto[]>([]);

  // Internal share form
  const [targetQuery, setTargetQuery] = useState('');
  const [selectedTarget, setSelectedTarget] = useState<ShareCandidate | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [permission, setPermission] = useState<'VIEW' | 'EDIT' | 'MANAGE'>('VIEW');
  const autocompleteRef = useRef<HTMLDivElement>(null);
  const dropdownMenuRef = useRef<HTMLDivElement>(null);
  const [dropdownCoords, setDropdownCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  // Public link form
  const [linkPassword, setLinkPassword] = useState('');
  const [linkExpiresAt, setLinkExpiresAt] = useState('');
  const [linkMaxDownloads, setLinkMaxDownloads] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!item) return;
    try {
      setLoading(true);
      const [s, l, uList, dList] = await Promise.all([
        driveApi.listShares(item.id),
        driveApi.listPublicLinks(item.id),
        driveApi.listUsers().catch(() => []),
        driveApi.listDepartments().catch(() => []),
      ]);
      setShares(s);
      setLinks(l);
      setUsers(uList);
      setDepartments(dList);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [item]);

  useEffect(() => {
    setTargetQuery('');
    setSelectedTarget(null);
    setDropdownOpen(false);
    loadData();
  }, [loadData]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        autocompleteRef.current &&
        !autocompleteRef.current.contains(target) &&
        (!dropdownMenuRef.current || !dropdownMenuRef.current.contains(target))
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const updateDropdownCoords = useCallback(() => {
    if (!autocompleteRef.current) return;
    const rect = autocompleteRef.current.getBoundingClientRect();
    setDropdownCoords({
      top: rect.bottom + 4,
      left: rect.left,
      width: rect.width,
    });
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    updateDropdownCoords();
    const onScrollOrResize = (e: Event) => {
      if (dropdownMenuRef.current && dropdownMenuRef.current.contains(e.target as Node)) {
        return;
      }
      updateDropdownCoords();
    };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [dropdownOpen, updateDropdownCoords]);

  const candidates = useMemo<ShareCandidate[]>(() => {
    const deptById = new Map(departments.map((d) => [d.id, d]));
    const getParentNames = (dept: DepartmentDto): string => {
      const names: string[] = [];
      let curParentId = dept.parentId;
      const visited = new Set<string>([dept.id]);
      while (curParentId && !visited.has(curParentId)) {
        visited.add(curParentId);
        const parent = deptById.get(curParentId);
        if (!parent) break;
        names.unshift(parent.name);
        curParentId = parent.parentId;
      }
      return names.join(' > ');
    };

    const userItems: ShareCandidate[] = users.map((u) => ({
      type: 'USER',
      id: u.id,
      label: u.name,
      subLabel: [u.department, u.email].filter(Boolean).join(' · '),
      searchText: `${u.name} ${u.email} ${u.department || ''}`.toLowerCase(),
    }));
    const deptItems: ShareCandidate[] = departments.map((d) => {
      const parentPath = getParentNames(d);
      return {
        type: 'DEPARTMENT',
        id: d.id,
        label: d.name,
        subLabel: parentPath || undefined,
        searchText: `${d.name} ${parentPath}`.toLowerCase(),
      };
    });
    return [...userItems, ...deptItems];
  }, [users, departments]);

  const filteredCandidates = useMemo(() => {
    const q = targetQuery.trim().toLowerCase();
    if (!q) return [];
    return candidates.filter((c) => c.searchText.includes(q)).slice(0, 12);
  }, [candidates, targetQuery]);

  const resolveShareDisplay = useCallback(
    (s: DriveShare) => {
      if (s.targetType === 'USER') {
        const u = users.find((x) => x.id === s.targetId);
        if (u) return `${u.name}${u.department ? ` (${u.department})` : ''}`;
      } else {
        const d = departments.find((x) => x.id === s.targetId);
        if (d) return d.name;
      }
      return s.targetId;
    },
    [users, departments],
  );

  if (!item) return null;

  const handleSelectCandidate = (candidate: ShareCandidate) => {
    setSelectedTarget(candidate);
    setTargetQuery(candidate.label);
    setDropdownOpen(false);
  };

  const handleAddShare = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = selectedTarget;
    if (!target) {
      alert('자동완성 목록에서 사용자 또는 부서를 선택해 주세요.');
      return;
    }
    try {
      await driveApi.upsertShare(item.id, {
        targetType: target.type,
        targetId: target.id,
        permission,
      });
      setTargetQuery('');
      setSelectedTarget(null);
      setDropdownOpen(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || '공유 추가 실패');
    }
  };

  const handleDeleteShare = async (shareId: string) => {
    try {
      await driveApi.deleteShare(item.id, shareId);
      await loadData();
    } catch (err: any) {
      alert(err.message || '공유 해제 실패');
    }
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await driveApi.createPublicLink(item.id, {
        password: linkPassword.trim() || undefined,
        expiresAt: linkExpiresAt ? new Date(`${linkExpiresAt}T23:59:59`).toISOString() : undefined,
        maxDownloads: linkMaxDownloads ? Number(linkMaxDownloads) : undefined,
        allowDownload,
      });
      setLinkPassword('');
      setLinkExpiresAt('');
      setLinkMaxDownloads('');
      await loadData();
    } catch (err: any) {
      alert(err.message || '공개 링크 생성 실패');
    }
  };

  const handleDeleteLink = async (linkId: string) => {
    try {
      await driveApi.deletePublicLink(item.id, linkId);
      await loadData();
    } catch (err: any) {
      alert(err.message || '공개 링크 삭제 실패');
    }
  };

  const handleCopyLink = async (link: DrivePublicLink) => {
    const url = `${window.location.origin}/s/${link.token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Desk-style Header */}
        <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-6 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0071e3]/10 text-[#0071e3]">
              <Share2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#1d1d1f]">공유 설정</h2>
              <p className="truncate text-xs text-[#6e6e73]">{item.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f]"
            title="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-black/[0.08] bg-[#f5f5f7]/40 px-6">
          <button
            type="button"
            onClick={() => setTab('internal')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
              tab === 'internal'
                ? 'border-[#0071e3] text-[#0071e3]'
                : 'border-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>조직 내 공유</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('public')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
              tab === 'public'
                ? 'border-[#0071e3] text-[#0071e3]'
                : 'border-transparent text-[#6e6e73] hover:text-[#1d1d1f]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>외부 공개 링크</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-[#f5f5f7]/40 p-6">
          {tab === 'internal' ? (
            <div className="space-y-4">
              <form
                onSubmit={handleAddShare}
                className="overflow-hidden rounded-xl border border-black/[0.08] bg-white"
              >
                <div className="border-b border-black/[0.06] bg-[#f5f5f7]/60 px-4 py-2.5 text-xs font-semibold text-[#6e6e73]">
                  공유 대상 추가
                </div>
                <div className="divide-y divide-black/[0.06]">
                  <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                    <span className="w-24 shrink-0 text-xs font-medium text-[#6e6e73]">대상</span>
                    <div ref={autocompleteRef} className="relative flex-1">
                      <div className="relative flex items-center">
                        <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#86868b]" />
                        <input
                          type="text"
                          value={targetQuery}
                          onFocus={() => {
                            if (targetQuery.trim().length > 0 && !selectedTarget) {
                              setDropdownOpen(true);
                            }
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTargetQuery(val);
                            setSelectedTarget(null);
                            setHighlightIndex(0);
                            setDropdownOpen(val.trim().length > 0);
                          }}
                          onKeyDown={(e) => {
                            if (
                              !dropdownOpen &&
                              targetQuery.trim().length > 0 &&
                              (e.key === 'ArrowDown' || e.key === 'ArrowUp')
                            ) {
                              setDropdownOpen(true);
                              return;
                            }
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setHighlightIndex((i) =>
                                filteredCandidates.length > 0 ? (i + 1) % filteredCandidates.length : 0,
                              );
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setHighlightIndex((i) =>
                                filteredCandidates.length > 0
                                  ? (i - 1 + filteredCandidates.length) % filteredCandidates.length
                                  : 0,
                              );
                            } else if (e.key === 'Enter' && dropdownOpen && filteredCandidates[highlightIndex]) {
                              e.preventDefault();
                              handleSelectCandidate(filteredCandidates[highlightIndex]);
                            } else if (e.key === 'Escape') {
                              setDropdownOpen(false);
                            }
                          }}
                          placeholder="사용자명 또는 부서명을 검색하세요"
                          className="h-8 w-full rounded-lg border border-black/[0.1] bg-white pl-8 pr-8 text-xs text-[#1d1d1f] outline-none transition focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15"
                        />
                        {targetQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setTargetQuery('');
                              setSelectedTarget(null);
                              setDropdownOpen(false);
                            }}
                            className="absolute right-2 rounded p-0.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
                            title="지우기"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {selectedTarget && (
                        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-[#0071e3]/10 px-2 py-0.5 text-[11px] font-medium text-[#0071e3]">
                          {selectedTarget.type === 'USER' ? (
                            <User className="h-3 w-3" />
                          ) : (
                            <Building2 className="h-3 w-3" />
                          )}
                          <span>
                            {selectedTarget.type === 'USER' ? '사용자' : '부서'}: {selectedTarget.label}
                          </span>
                          {selectedTarget.subLabel && (
                            <span className="text-[#0071e3]/75">({selectedTarget.subLabel})</span>
                          )}
                        </div>
                      )}

                      {dropdownOpen &&
                        targetQuery.trim().length > 0 &&
                        dropdownCoords &&
                        typeof document !== 'undefined' &&
                        createPortal(
                          <div
                            ref={dropdownMenuRef}
                            style={{
                              position: 'fixed',
                              top: dropdownCoords.top,
                              left: dropdownCoords.left,
                              width: dropdownCoords.width,
                            }}
                            className="z-[9999] max-h-56 overflow-y-auto rounded-xl border border-black/[0.08] bg-white py-1 shadow-xl"
                          >
                            {filteredCandidates.length === 0 ? (
                              <div className="px-3 py-2.5 text-center text-xs text-[#86868b]">
                                검색 결과가 없습니다.
                              </div>
                            ) : (
                              filteredCandidates.map((c, idx) => (
                                <button
                                  key={`${c.type}-${c.id}`}
                                  type="button"
                                  onMouseEnter={() => setHighlightIndex(idx)}
                                  onClick={() => handleSelectCandidate(c)}
                                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                                    idx === highlightIndex ? 'bg-[#0071e3]/10' : 'hover:bg-black/[0.03]'
                                  }`}
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    {c.type === 'USER' ? (
                                      <User className="h-3.5 w-3.5 shrink-0 text-[#0071e3]" />
                                    ) : (
                                      <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                    )}
                                    <div className="min-w-0">
                                      <div className="truncate font-medium text-[#1d1d1f]">{c.label}</div>
                                      {c.subLabel && (
                                        <div className="truncate text-[11px] text-[#86868b]">{c.subLabel}</div>
                                      )}
                                    </div>
                                  </div>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      c.type === 'USER'
                                        ? 'bg-sky-50 text-[#0071e3]'
                                        : 'bg-emerald-50 text-emerald-700'
                                    }`}
                                  >
                                    {c.type === 'USER' ? '사용자' : '부서'}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>,
                          document.body,
                        )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                      <span className="w-24 shrink-0 text-xs font-medium text-[#6e6e73]">권한</span>
                      <SelectDropdown<'VIEW' | 'EDIT' | 'MANAGE'>
                        value={permission}
                        onChange={setPermission}
                        options={[
                          {
                            value: 'VIEW',
                            label: '읽기 전용 (VIEW)',
                            icon: <Eye className="h-3.5 w-3.5 text-slate-500" />,
                          },
                          {
                            value: 'EDIT',
                            label: '편집 가능 (EDIT)',
                            icon: <Pencil className="h-3.5 w-3.5 text-[#0071e3]" />,
                          },
                          {
                            value: 'MANAGE',
                            label: '관리 권한 (MANAGE)',
                            icon: <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />,
                          },
                        ]}
                        className="sm:w-48"
                        fullWidth
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>공유 추가</span>
                    </button>
                  </div>
                </div>
              </form>

              <div className="overflow-hidden rounded-xl border border-black/[0.08] bg-white">
                <div className="border-b border-black/[0.06] bg-[#f5f5f7]/60 px-4 py-2.5 text-xs font-semibold text-[#6e6e73]">
                  현재 공유 대상 ({shares.length})
                </div>
                <div className="p-4">
                  {loading ? (
                    <p className="text-xs text-[#86868b]">불러오는 중...</p>
                  ) : shares.length === 0 ? (
                    <p className="text-xs text-[#86868b]">공유된 사용자 또는 부서가 없습니다.</p>
                  ) : (
                    <div className="space-y-2">
                      {shares.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between rounded-xl border border-black/[0.08] px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-[#1d1d1f]">
                              {s.targetType === 'DEPARTMENT' ? '[부서] ' : '[사용자] '}
                              {resolveShareDisplay(s)}
                            </span>
                            <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-[#0071e3]">
                              {s.permission}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteShare(s.id)}
                            className="rounded-lg p-1 text-rose-600 transition hover:bg-rose-50"
                            title="공유 해제"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateLink}
                className="overflow-hidden rounded-xl border border-black/[0.08] bg-white"
              >
                <div className="border-b border-black/[0.06] bg-[#f5f5f7]/60 px-4 py-2.5 text-xs font-semibold text-[#6e6e73]">
                  외부 공개 링크 생성
                </div>
                <div className="divide-y divide-black/[0.06]">
                  <div className="grid grid-cols-1 gap-3 px-4 py-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#6e6e73]">
                        비밀번호 (선택)
                      </label>
                      <input
                        type="password"
                        value={linkPassword}
                        onChange={(e) => setLinkPassword(e.target.value)}
                        placeholder="미입력 시 비밀번호 없음"
                        className="h-8 w-full rounded-lg border border-black/[0.1] bg-white px-3 text-xs text-[#1d1d1f] outline-none transition focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#6e6e73]">
                        만료일 (선택)
                      </label>
                      <DatePicker
                        value={linkExpiresAt}
                        onChange={setLinkExpiresAt}
                        placeholder="만료일 선택 (YYYY-MM-DD)"
                        size="sm"
                        allowClear
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-4">
                      <ToggleSwitch
                        checked={allowDownload}
                        onChange={setAllowDownload}
                        label="다운로드 허용"
                        showStatusText={false}
                        size="sm"
                      />
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-[#6e6e73]">최대 횟수</span>
                        <input
                          type="number"
                          min="1"
                          value={linkMaxDownloads}
                          onChange={(e) => setLinkMaxDownloads(e.target.value)}
                          placeholder="무제한"
                          className="h-8 w-24 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs text-[#1d1d1f] outline-none transition focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>링크 생성</span>
                    </button>
                  </div>
                </div>
              </form>

              <div className="overflow-hidden rounded-xl border border-black/[0.08] bg-white">
                <div className="border-b border-black/[0.06] bg-[#f5f5f7]/60 px-4 py-2.5 text-xs font-semibold text-[#6e6e73]">
                  생성된 공개 링크 ({links.length})
                </div>
                <div className="p-4">
                  {links.length === 0 ? (
                    <p className="text-xs text-[#86868b]">생성된 외부 공개 링크가 없습니다.</p>
                  ) : (
                    <div className="space-y-2">
                      {links.map((l) => (
                        <div
                          key={l.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.08] px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 truncate font-mono text-[11px] text-[#1d1d1f]">
                              {l.hasPassword && <Lock className="h-3 w-3 shrink-0 text-amber-600" />}
                              <span className="truncate">/s/{l.token}</span>
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#86868b]">
                              다운로드 {l.downloadCount}
                              {l.maxDownloads ? `/${l.maxDownloads}` : ''}회
                              {l.expiresAt ? ` · 만료 ${new Date(l.expiresAt).toLocaleDateString('ko-KR')}` : ''}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopyLink(l)}
                              className="rounded-lg border border-black/[0.08] px-2 py-1 text-[11px] font-medium transition hover:bg-black/[0.04]"
                            >
                              {copiedId === l.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteLink(l.id)}
                              className="rounded-lg p-1 text-rose-600 transition hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
