'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search,
  RefreshCw,
  ChevronDown,
  Plus,
  Filter,
  X,
} from 'lucide-react';
import type {
  DeskCycleDto,
  DeskHomeResponse,
  DeskLabelDto,
  DeskLaneDto,
  DeskModuleDto,
  DeskProjectDto,
  DeskProjectMemberDto,
  DeskProjectVisibility,
  DeskTaskDto,
  DeskTaskKindDto,
} from '@lemail/shared-types';
import { deskApi } from '../../lib/deskApi';
import {
  KIND_LABELS,
  PRIORITY_BADGE_CLASSES,
  PRIORITY_LABELS,
  getOverdueInfo,
} from '../../lib/labels';
import { TaskDetailDrawer } from '../../components/kanban/TaskDetailDrawer';
import { SelectDropdown } from '../../components/common/SelectDropdown';

type GroupKey = 'overdue' | 'dueThisWeek' | 'myAssigned' | 'inProgress';

export default function KanbanHomePage() {
  const router = useRouter();
  const [data, setData] = useState<DeskHomeResponse | null>(null);
  const [kindsByProject, setKindsByProject] = useState<Record<string, DeskTaskKindDto[]>>({});
  const [labelsByProject, setLabelsByProject] = useState<Record<string, DeskLabelDto[]>>({});
  const [modulesByProject, setModulesByProject] = useState<Record<string, DeskModuleDto[]>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [collapsed, setCollapsed] = useState<Record<GroupKey, boolean>>({
    overdue: false,
    dueThisWeek: false,
    myAssigned: false,
    inProgress: false,
  });

  const [selectedTask, setSelectedTask] = useState<DeskTaskDto | null>(null);
  const [selectedProject, setSelectedProject] = useState<DeskProjectDto | null>(null);
  const [selectedMembers, setSelectedMembers] = useState<DeskProjectMemberDto[]>([]);
  const [selectedLanes, setSelectedLanes] = useState<DeskLaneDto[]>([]);
  const [selectedModules, setSelectedModules] = useState<DeskModuleDto[]>([]);
  const [selectedCycles, setSelectedCycles] = useState<DeskCycleDto[]>([]);
  const [selectedLabels, setSelectedLabels] = useState<DeskLabelDto[]>([]);
  const [selectedKinds, setSelectedKinds] = useState<DeskTaskKindDto[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string; email: string }[]>([]);

  const [showCreateProject, setShowCreateProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjKey, setNewProjKey] = useState('');
  const [newProjVis, setNewProjVis] = useState<DeskProjectVisibility>('private');
  const [newProjNotes, setNewProjNotes] = useState('');
  const [projError, setProjError] = useState('');
  const [creatingProj, setCreatingProj] = useState(false);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setProjError('');
    setCreatingProj(true);
    try {
      const created = await deskApi.createProject({
        name: newProjName.trim(),
        projectKey: newProjKey.trim() || undefined,
        visibility: newProjVis,
        notes: newProjNotes.trim() || undefined,
      });
      setShowCreateProject(false);
      setNewProjName('');
      setNewProjKey('');
      setNewProjNotes('');
      window.dispatchEvent(new Event('desk:refresh-projects'));
      router.push(`/kanban/projects/${created.projectKey}`);
    } catch (err) {
      setProjError(err instanceof Error ? err.message : '프로젝트 생성에 실패했습니다.');
    } finally {
      setCreatingProj(false);
    }
  };

  const loadHome = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [res, userList] = await Promise.all([deskApi.getHome(), deskApi.listUsers()]);
      setData(res);
      setUsers(userList);

      const allTasks = [
        ...res.overdue,
        ...res.dueThisWeek,
        ...res.myAssigned,
        ...res.inProgress,
      ];
      const uniqueProjectIds = Array.from(new Set(allTasks.map((t) => t.projectId)));
      const metaEntries = await Promise.all(
        uniqueProjectIds.map(async (pid) => {
          const [ks, ls, ms] = await Promise.all([
            deskApi.listKinds(pid).catch(() => [] as DeskTaskKindDto[]),
            deskApi.listLabels(pid).catch(() => [] as DeskLabelDto[]),
            deskApi.listModules(pid).catch(() => [] as DeskModuleDto[]),
          ]);
          return [pid, ks, ls, ms] as const;
        }),
      );
      const kMap: Record<string, DeskTaskKindDto[]> = {};
      const lMap: Record<string, DeskLabelDto[]> = {};
      const mMap: Record<string, DeskModuleDto[]> = {};
      for (const [pid, ks, ls, ms] of metaEntries) {
        kMap[pid] = [...ks];
        lMap[pid] = [...ls];
        mMap[pid] = [...ms];
      }
      setKindsByProject(kMap);
      setLabelsByProject(lMap);
      setModulesByProject(mMap);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadHome();
  }, [loadHome]);

  const handleSelectTask = async (task: DeskTaskDto) => {
    setSelectedTask(task);
    if (selectedProject?.id !== task.projectId) {
      setSelectedProject(null);
      setSelectedMembers([]);
    }
    setSelectedKinds(kindsByProject[task.projectId] || []);
    try {
      const [proj, mems, lanes, mods, cycs, labs, ks] = await Promise.all([
        deskApi.getProject(task.projectId),
        deskApi.listMembers(task.projectId),
        deskApi.listLanes(task.projectId),
        deskApi.listModules(task.projectId),
        deskApi.listCycles(task.projectId),
        deskApi.listLabels(task.projectId),
        deskApi.listKinds(task.projectId),
      ]);
      setSelectedProject(proj);
      setSelectedMembers(mems);
      setSelectedLanes(lanes);
      setSelectedModules(mods);
      setSelectedCycles(cycs);
      setSelectedLabels(labs);
      setSelectedKinds(ks);
    } catch {
      setSelectedProject(null);
      setSelectedMembers([]);
      setSelectedLanes([]);
    }
  };

  const filterTask = useCallback(
    (t: DeskTaskDto) => {
      if (priorityFilter === 'high' && t.priority !== 'high' && t.priority !== 'urgent') {
        return false;
      }
      if (priorityFilter !== 'all' && priorityFilter !== 'high' && t.priority !== priorityFilter) {
        return false;
      }
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      const keyStr = `${t.projectKey || ''}-${t.taskNumber}`.toLowerCase();
      return t.title.toLowerCase().includes(q) || keyStr.includes(q);
    },
    [searchQuery, priorityFilter],
  );

  // 그룹 간 중복 제거: 지연된 업무 -> 이번 주 마감 -> 내 담당 업무 -> 진행 중
  const groups: { key: GroupKey; title: string; items: DeskTaskDto[] }[] = useMemo(() => {
    const seen = new Set<string>();
    const dedupe = (list: DeskTaskDto[]) =>
      list.filter(filterTask).filter((t) => {
        if (seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      });

    return [
      { key: 'overdue', title: '지연된 업무', items: dedupe(data?.overdue || []) },
      { key: 'dueThisWeek', title: '이번 주 마감', items: dedupe(data?.dueThisWeek || []) },
      { key: 'myAssigned', title: '내 담당 업무', items: dedupe(data?.myAssigned || []) },
      { key: 'inProgress', title: '진행 중', items: dedupe(data?.inProgress || []) },
    ];
  }, [data, filterTask]);

  const totalCount = useMemo(
    () => groups.reduce((acc, g) => acc + g.items.length, 0),
    [groups],
  );
  const overdueCount = data?.overdue.length ?? 0;

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 (웹메일 받은편지함과 동일 규격) */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        {/* 상단 타이틀 & 액션 */}
        <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">내 업무 홈</h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              전체 {totalCount}건 · 지연 {overdueCount}건
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setProjError('');
                setShowCreateProject(true);
              }}
              title="새 프로젝트 만들기"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.05] transition"
            >
              <Plus className="h-3.5 w-3.5 text-[#0071e3]" />
              <span>프로젝트</span>
            </button>
            <button
              type="button"
              onClick={() => loadHome(true)}
              disabled={refreshing}
              title="새로고침"
              aria-label="새로고침"
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-[#0071e3]' : ''}`} />
            </button>
          </div>
        </div>

        {/* 검색 & 필터 바 */}
        <div className="flex items-center gap-2 border-b border-black/[0.06] px-3.5 pb-3">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#86868b]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="업무 번호, 제목 검색..."
              className="w-full rounded-lg border border-black/[0.08] bg-[#f5f5f7]/60 py-1.5 pl-8 pr-2.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="shrink-0">
            <SelectDropdown
              size="sm"
              triggerIcon={<Filter className="h-3.5 w-3.5 text-[#86868b]" />}
              value={priorityFilter}
              onChange={setPriorityFilter}
              align="right"
              options={[
                { value: 'all', label: '전체' },
                { value: 'high', label: '긴급·높음' },
                { value: 'urgent', label: '긴급' },
                { value: 'medium', label: '보통' },
                { value: 'low', label: '낮음' },
              ]}
            />
          </div>
        </div>

        {/* 접이식 그룹 목록 */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#86868b]">불러오는 중...</div>
          ) : totalCount === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              표시할 업무가 없습니다.
            </div>
          ) : (
            groups.map((group) => {
              if (group.items.length === 0) return null;
              const isCollapsed = collapsed[group.key];
              return (
                <div key={group.key} className="border-b border-black/[0.05]">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                    }
                    className="flex w-full items-center justify-between bg-[#f5f5f7]/40 px-3.5 py-1.5 text-[11px] font-semibold text-[#6e6e73] hover:bg-[#f5f5f7]/80 transition"
                  >
                    <span>
                      {group.title} <span className="ml-1 text-[#86868b]">{group.items.length}</span>
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        isCollapsed ? '-rotate-90' : 'rotate-0'
                      }`}
                    />
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-black/[0.05]">
                      {group.items.map((t) => {
                        const isSelected = selectedTask?.id === t.id;
                        const projKinds = kindsByProject[t.projectId] || [];
                        const kindObj = projKinds.find((k) => k.code === t.kind);
                        const kindColor = kindObj?.color || '#64748b';
                        const kindName = kindObj?.name || KIND_LABELS[t.kind] || t.kind;
                        const taskLabels = (labelsByProject[t.projectId] || []).filter((l) =>
                          t.labelIds.includes(l.id),
                        );
                        const taskMod = (modulesByProject[t.projectId] || []).find(
                          (m) => m.id === t.moduleId,
                        );
                        const taskAssignees = users.filter((u) => t.assigneeIds.includes(u.id));

                        return (
                          <button
                            key={`${group.key}-${t.id}`}
                            type="button"
                            onClick={() => handleSelectTask(t)}
                            className={`flex w-full flex-col gap-1.5 px-4 py-2.5 text-left transition ${
                              isSelected ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold text-[#0071e3]">
                                {t.projectKey}-{t.taskNumber}
                              </span>
                              <div className="flex items-center gap-1">
                                <span
                                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] font-bold"
                                  style={{
                                    color: kindColor,
                                  }}
                                >
                                  <span
                                    className="h-1.5 w-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: kindColor }}
                                  />
                                  {kindName}
                                </span>
                                {t.priority !== 'none' && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${PRIORITY_BADGE_CLASSES[t.priority]}`}
                                  >
                                    {PRIORITY_LABELS[t.priority]}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="truncate text-xs font-semibold text-[#1d1d1f]">
                              {t.title}
                            </div>

                            {taskLabels.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {taskLabels.map((l) => (
                                  <span
                                    key={l.id}
                                    className="inline-flex items-center gap-1 rounded-full bg-white border border-black/[0.08] px-1.5 py-0.5 text-[10px] text-[#424245]"
                                  >
                                    <span
                                      className="h-1.5 w-1.5 rounded-full"
                                      style={{ backgroundColor: l.color }}
                                    />
                                    {l.name}
                                  </span>
                                ))}
                              </div>
                            )}

                            {(taskMod || t.dueDate || taskAssignees.length > 0) && (
                              <div className="flex items-center justify-between gap-2 text-[10px] text-[#86868b]">
                                <div className="flex items-center gap-1.5 truncate">
                                  {taskMod && (
                                    <span className="rounded bg-black/[0.05] px-1.5 py-0.5 font-medium text-[#424245]">
                                      {taskMod.name}
                                    </span>
                                  )}
                                  {t.dueDate &&
                                    (() => {
                                      const { isOverdue, daysLate } = getOverdueInfo(
                                        t.dueDate,
                                        t.status,
                                      );
                                      return isOverdue ? (
                                        <span className="inline-flex items-center rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                                          마감: {t.dueDate} · D+{daysLate}
                                        </span>
                                      ) : (
                                        <span>마감: {t.dueDate}</span>
                                      );
                                    })()}
                                </div>
                                {taskAssignees.length > 0 && (
                                  <div className="flex -space-x-1 shrink-0">
                                    {taskAssignees.slice(0, 3).map((u) => (
                                      <span
                                        key={u.id}
                                        title={u.name}
                                        className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0071e3] text-[9px] font-bold text-white ring-1 ring-white"
                                      >
                                        {u.name.slice(0, 1)}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* 하단 건수 바 */}
        <div className="flex h-8 shrink-0 items-center justify-between border-t border-black/[0.08] px-3.5 text-[11px] text-[#86868b]">
          <span>{totalCount > 0 ? `1-${totalCount} / ${totalCount}건` : '0건'}</span>
          <span>Ctrl/Cmd + K 검색</span>
        </div>
      </section>

      {/* 우측 인라인 상세 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <TaskDetailDrawer
          mode="inline"
          task={selectedTask}
          projectKey={selectedTask?.projectKey || ''}
          lanes={selectedLanes}
          modules={selectedModules}
          cycles={selectedCycles}
          labels={selectedLabels}
          kinds={selectedKinds}
          users={users}
          assignableUserIds={
            selectedProject
              ? Array.from(
                  new Set([
                    selectedProject.ownerId,
                    ...selectedMembers
                      .filter((m) => m.role === 'owner' || m.role === 'member')
                      .map((m) => m.userId),
                  ]),
                )
              : []
          }
          canWrite={selectedProject?.myRole === 'owner' || selectedProject?.myRole === 'member'}
          onClose={() => setSelectedTask(null)}
          onUpdated={(updated) => {
            setSelectedTask(updated);
            loadHome(true);
          }}
          onArchived={() => {
            setSelectedTask(null);
            loadHome(true);
          }}
        />
      </section>

      {/* 모바일 오버레이 드로어 */}
      {selectedTask && (
        <div className="md:hidden">
          <TaskDetailDrawer
            mode="drawer"
            task={selectedTask}
            projectKey={selectedTask.projectKey || ''}
            lanes={selectedLanes}
            modules={selectedModules}
            cycles={selectedCycles}
            labels={selectedLabels}
            kinds={selectedKinds}
            users={users}
            assignableUserIds={
              selectedProject
                ? Array.from(
                    new Set([
                      selectedProject.ownerId,
                      ...selectedMembers
                        .filter((m) => m.role === 'owner' || m.role === 'member')
                        .map((m) => m.userId),
                    ]),
                  )
                : []
            }
            canWrite={selectedProject?.myRole === 'owner' || selectedProject?.myRole === 'member'}
            onClose={() => setSelectedTask(null)}
            onUpdated={(updated) => {
              setSelectedTask(updated);
              loadHome(true);
            }}
            onArchived={() => {
              setSelectedTask(null);
              loadHome(true);
            }}
          />
        </div>
      )}

      {/* 새 프로젝트 생성 팝업 */}
      {showCreateProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-xs px-4"
          onClick={() => setShowCreateProject(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#1d1d1f]">새 프로젝트 만들기</h2>
              <button
                type="button"
                onClick={() => setShowCreateProject(false)}
                className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {projError && (
              <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                {projError}
              </div>
            )}

            <form onSubmit={handleCreateProject} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">
                  프로젝트 이름
                </label>
                <input
                  type="text"
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="예: 사내 포털 개편"
                  className="w-full rounded-lg border border-black/[0.12] px-3 py-2 text-sm focus:border-[#0071e3] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">
                    프로젝트 키 (선택)
                  </label>
                  <input
                    type="text"
                    maxLength={5}
                    value={newProjKey}
                    onChange={(e) => setNewProjKey(e.target.value.toUpperCase())}
                    placeholder="예: WEB"
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-2 font-mono text-sm uppercase focus:border-[#0071e3] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">
                    공개 범위
                  </label>
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={newProjVis}
                    onChange={(v) => setNewProjVis(v as DeskProjectVisibility)}
                    options={[
                      { value: 'private', label: '개인 비공개' },
                      { value: 'department', label: '부서 공유' },
                      { value: 'tenant', label: '전사 공개' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">
                  설명 (선택)
                </label>
                <textarea
                  rows={3}
                  value={newProjNotes}
                  onChange={(e) => setNewProjNotes(e.target.value)}
                  placeholder="프로젝트 목표나 안내 사항을 입력하세요."
                  className="w-full rounded-lg border border-black/[0.12] p-2.5 text-xs focus:border-[#0071e3] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateProject(false)}
                  className="rounded-lg border border-black/[0.1] px-3.5 py-2 text-xs font-medium text-[#424245] hover:bg-black/[0.04]"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={creatingProj}
                  className="rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                >
                  {creatingProj ? '생성 중...' : '프로젝트 생성'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
