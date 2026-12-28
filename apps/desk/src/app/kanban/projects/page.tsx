'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ArchiveRestore,
  Eye,
  EyeOff,
  FolderKanban,
  Plus,
  Search,
  Star,
  Upload,
  X,
} from 'lucide-react';
import type { DeskProjectDto } from '@lemail/shared-types';
import { deskApi } from '../../../lib/deskApi';
import { VISIBILITY_LABELS } from '../../../lib/labels';
import { stripHtmlTags } from '../../../lib/text';
import { DatePicker } from '../../../components/common/DatePicker';
import { CreateProjectModal } from '../../../components/kanban/CreateProjectModal';

type ProjectFilterTab = 'active' | 'hidden' | 'archived';

function getLocalYearMonth(iso: string): { year: string; yearMonth: string } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const year = String(d.getFullYear());
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return { year, yearMonth: `${year}-${month}` };
}

export default function KanbanProjectsPage() {
  const router = useRouter();
  const importInputRef = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<DeskProjectDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [activeTab, setActiveTab] = useState<ProjectFilterTab>('active');
  const [dateFilter, setDateFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);

  const loadProjects = () => {
    setLoading(true);
    deskApi
      .listProjects()
      .then(setProjects)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const dateFilteredProjects = useMemo(() => {
    const df = dateFilter.trim();
    if (!df) return projects;
    return projects.filter((p) => {
      const ym = getLocalYearMonth(p.createdAt);
      if (!ym) return false;
      if (/^\d{4}$/.test(df)) return ym.year === df;
      if (/^\d{4}-\d{2}$/.test(df)) return ym.yearMonth === df;
      return true;
    });
  }, [projects, dateFilter]);

  const counts = useMemo(() => {
    let active = 0;
    let hidden = 0;
    let archived = 0;
    for (const p of dateFilteredProjects) {
      if (p.archived) archived += 1;
      else if (p.isHidden) hidden += 1;
      else active += 1;
    }
    return { active, hidden, archived };
  }, [dateFilteredProjects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateFilteredProjects
      .filter((p) => {
        if (activeTab === 'archived') return p.archived;
        if (activeTab === 'hidden') return !p.archived && Boolean(p.isHidden);
        return !p.archived && !p.isHidden;
      })
      .filter((p) => {
        if (!q) return true;
        const plainNotes = stripHtmlTags(p.notes || '').toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.projectKey.toLowerCase().includes(q) ||
          plainNotes.includes(q)
        );
      });
  }, [dateFilteredProjects, activeTab, searchQuery]);

  const handleTogglePreference = async (
    project: DeskProjectDto,
    patch: { isFavorite?: boolean; isHidden?: boolean },
  ) => {
    setBusyProjectId(project.id);
    try {
      const updated = await deskApi.updateProjectPreference(project.id, patch);
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      window.dispatchEvent(new Event('desk:refresh-projects'));
    } catch {
      // ignore
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleToggleArchived = async (project: DeskProjectDto, nextArchived: boolean) => {
    setBusyProjectId(project.id);
    try {
      const updated = await deskApi.updateProject(project.id, { archived: nextArchived });
      setProjects((prev) =>
        prev.map((p) =>
          p.id === updated.id
            ? { ...updated, isFavorite: p.isFavorite, isHidden: p.isHidden }
            : p,
        ),
      );
      window.dispatchEvent(new Event('desk:refresh-projects'));
    } catch {
      // ignore
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = await deskApi.importProject(parsed);
      window.dispatchEvent(new Event('desk:refresh-projects'));
      router.push(`/kanban/projects/${imported.projectKey}`);
    } catch {
      alert('유효한 OpenBoard JSON 파일이 아닙니다.');
    } finally {
      e.target.value = '';
    }
  };

  const tabs: Array<{ id: ProjectFilterTab; label: string; count: number }> = [
    { id: 'active', label: '진행 중', count: counts.active },
    { id: 'hidden', label: '숨김', count: counts.hidden },
    { id: 'archived', label: '보관됨', count: counts.archived },
  ];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] px-5 bg-white">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[15px] font-semibold tracking-tight text-[#1d1d1f]">전체 프로젝트</h1>
          <span className="text-xs text-[#86868b] hidden sm:inline">
            개인·부서·전사 칸반 프로젝트
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleImportJson}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
            title="JSON 가져오기"
          >
            <Upload className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.05] transition-colors"
          >
            <Plus className="h-3.5 w-3.5 text-[#0071e3]" />
            <span>새 프로젝트</span>
          </button>
        </div>
      </div>

      {/* 기간(연/월) & 상태 필터 탭 & 실시간 검색 바 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] bg-[#f5f5f7]/60 px-5 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-40">
            <DatePicker
              value={dateFilter}
              onChange={setDateFilter}
              viewMode="month"
              allowSelectYear
              allowClear
              size="xs"
              placeholder="전체 기간 (연/월)"
              inputClassName="border-black/[0.12] bg-white text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:ring-[#0071e3]/20"
            />
          </div>
          <div className="inline-flex rounded-lg bg-black/[0.05] p-0.5">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-all ${
                  activeTab === tab.id
                    ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                    activeTab === tab.id
                      ? 'bg-[#0071e3]/12 text-[#0071e3]'
                      : 'bg-black/[0.06] text-[#86868b]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-3.5 w-3.5 text-[#86868b] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="프로젝트명, 키, 설명 검색..."
            className="w-full rounded-lg border border-black/[0.12] bg-white pl-8 pr-7 py-1.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#86868b] hover:text-[#1d1d1f]"
              aria-label="검색어 지우기"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-[#f5f5f7]/30 p-6">
        {loading ? (
          <div className="py-12 text-center text-xs text-[#86868b]">불러오는 중...</div>
        ) : filteredProjects.length === 0 ? (
          <div className="rounded-xl border border-black/[0.08] bg-white p-10 text-center shadow-xs">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#86868b]">
              <FolderKanban className="h-6 w-6" />
            </div>
            <h2 className="text-sm font-semibold text-[#1d1d1f]">
              {searchQuery || dateFilter
                ? '검색·기간 조건에 맞는 프로젝트가 없습니다'
                : activeTab === 'hidden'
                  ? '사이드바에서 숨긴 프로젝트가 없습니다'
                  : activeTab === 'archived'
                    ? '보관된 프로젝트가 없습니다'
                    : '진행 중인 프로젝트가 없습니다'}
            </h2>
            <p className="mt-1 text-xs text-[#86868b]">
              {searchQuery || dateFilter
                ? '다른 검색어, 기간 또는 상태 탭을 선택해 보세요.'
                : activeTab === 'active'
                  ? '상단의 ‘새 프로젝트’ 버튼을 눌러 첫 칸반 보드를 만들어 보세요.'
                  : '해당 상태의 프로젝트가 생기면 이곳에서 확인하고 관리할 수 있습니다.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProjects.map((p) => {
              const isBusy = busyProjectId === p.id;
              const isOwner = p.myRole === 'owner';
              const plainNotes = stripHtmlTags(p.notes || '');

              return (
                <div
                  key={p.id}
                  className="group flex flex-col justify-between rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs hover:border-[#0071e3]/40 hover:shadow-sm transition"
                >
                  <Link href={`/kanban/projects/${p.projectKey}`} className="block flex-1">
                    <div className="flex items-center justify-between mb-2 gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-[#0071e3]/10 px-2 py-0.5 font-mono text-xs font-bold text-[#0071e3]">
                          {p.projectKey}
                        </span>
                        {p.archived && (
                          <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            보관됨
                          </span>
                        )}
                      </div>
                      <span className="rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-medium text-[#86868b]">
                        {VISIBILITY_LABELS[p.visibility]}
                      </span>
                    </div>
                    <h2 className="text-sm font-bold text-[#1d1d1f] group-hover:text-[#0071e3] transition line-clamp-1">
                      {p.name}
                    </h2>
                    <p className="mt-1 line-clamp-2 text-xs text-[#86868b] min-h-[32px]">
                      {plainNotes || '설명이 없습니다.'}
                    </p>
                    {typeof p.totalTasks === 'number' && (
                      <div className="mt-3 pt-2.5 border-t border-black/[0.05] space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-[#6e6e73]">전체 진행률</span>
                          {p.totalTasks > 0 ? (
                            <span className="font-semibold text-[#0071e3] tabular-nums">
                              {p.progressPct ?? 0}%{' '}
                              <span className="font-normal text-[#86868b]">
                                ({p.doneTasks ?? 0}/{p.totalTasks})
                              </span>
                            </span>
                          ) : (
                            <span className="text-[#86868b]">등록된 업무 없음</span>
                          )}
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#f5f5f7]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              (p.progressPct ?? 0) === 100 && p.totalTasks > 0
                                ? 'bg-emerald-500'
                                : 'bg-[#0071e3]'
                            }`}
                            style={{ width: `${p.totalTasks > 0 ? (p.progressPct ?? 0) : 0}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </Link>

                  <div className="mt-4 pt-3 border-t border-black/[0.06] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {!p.archived && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleTogglePreference(p, { isFavorite: !p.isFavorite })
                            }
                            title={p.isFavorite ? '즐겨찾기 해제' : '사이드바 즐겨찾기'}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                              p.isFavorite
                                ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                                : 'text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]'
                            }`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${
                                p.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                              }`}
                            />
                            <span>{p.isFavorite ? '즐겨찾기' : '즐겨찾기'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleTogglePreference(p, { isHidden: !p.isHidden })}
                            title={
                              p.isHidden ? '내 프로젝트에 다시 표시' : '내 프로젝트에서 숨김'
                            }
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                              p.isHidden
                                ? 'bg-[#0071e3]/10 text-[#0071e3] hover:bg-[#0071e3]/15'
                                : 'text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]'
                            }`}
                          >
                            {p.isHidden ? (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                <span>다시 표시</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3.5 w-3.5" />
                                <span>숨김</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>

                    {isOwner && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleArchived(p, !p.archived)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                          p.archived
                            ? 'bg-[#0071e3] text-white hover:bg-[#0062c4]'
                            : 'text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]'
                        }`}
                      >
                        {p.archived ? (
                          <>
                            <ArchiveRestore className="h-3.5 w-3.5" />
                            <span>복원</span>
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            <span>보관</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 새 프로젝트 생성 모달 */}
      <CreateProjectModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => {
          setShowCreate(false);
          window.dispatchEvent(new Event('desk:refresh-projects'));
          loadProjects();
        }}
      />
    </div>
  );
}
