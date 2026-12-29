'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import {
  Plus,
  RotateCcw,
  Download,
  Search,
  Trash2,
  SlidersHorizontal,
  AlertTriangle,
  X,
  RefreshCw,
  Loader2,
  Archive,
  ArchiveRestore,
  Paperclip,
  Eye,
  FileText,
  FileImage,
  FileCode2,
} from 'lucide-react';
import type {
  DeskCycleDto,
  DeskLabelDto,
  DeskLaneDto,
  DeskModuleDto,
  DeskPinDto,
  DeskProjectAttachmentDto,
  DeskProjectDto,
  DeskProjectMemberDto,
  DeskProjectVisibility,
  DeskTaskDto,
  DeskTaskKindDto,
  DeskThemeMode,
} from '@lemail/shared-types';
import { deskApi } from '../../../../lib/deskApi';
import { useAuth } from '../../../../contexts/AuthContext';
import {
  KIND_BADGE_CLASSES,
  KIND_LABELS,
  PRIORITY_BADGE_CLASSES,
  PRIORITY_LABELS,
  STATUS_LABELS,
  getOverdueInfo,
} from '../../../../lib/labels';
import { TaskDetailDrawer } from '../../../../components/kanban/TaskDetailDrawer';
import { ProjectOverviewTab } from '../../../../components/kanban/ProjectOverviewTab';
import { SelectDropdown } from '../../../../components/common/SelectDropdown';
import { DatePicker } from '../../../../components/common/DatePicker';
import { ColorPickerPopover } from '../../../../components/common/ColorPickerPopover';
import {
  AttachmentPreviewModal,
  AttachmentPreviewPane,
  getAttachmentPreviewKind,
  type AttachmentPreviewTarget,
} from '../../../../components/common/AttachmentPreviewModal';

const TABS = [
  { id: 'board', label: '보드' },
  { id: 'list', label: '목록' },
  { id: 'overview', label: '개요' },
  { id: 'attachments', label: '첨부' },
  { id: 'archive', label: '보관함' },
  { id: 'settings', label: '설정' },
] as const;

export default function ProjectSpacePage() {
  const params = useParams<{ key: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user: currentUser } = useAuth();
  const keyOrId = params?.key || '';
  const initialTaskId = searchParams.get('taskId');

  const [project, setProject] = useState<DeskProjectDto | null>(null);
  const [lanes, setLanes] = useState<DeskLaneDto[]>([]);
  const [tasks, setTasks] = useState<DeskTaskDto[]>([]);
  const [modules, setModules] = useState<DeskModuleDto[]>([]);
  const [cycles, setCycles] = useState<DeskCycleDto[]>([]);
  const [labels, setLabels] = useState<DeskLabelDto[]>([]);
  const [kinds, setKinds] = useState<DeskTaskKindDto[]>([]);
  const [members, setMembers] = useState<DeskProjectMemberDto[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string; email: string }[]>([]);
  const [pins, setPins] = useState<DeskPinDto[]>([]);
  const [archivedTasks, setArchivedTasks] = useState<DeskTaskDto[]>([]);
  const [projectAttachments, setProjectAttachments] = useState<DeskProjectAttachmentDto[]>([]);
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [attachmentFilter, setAttachmentFilter] = useState<
    'all' | 'previewable' | 'image' | 'pdf' | 'markdown' | 'text' | 'other'
  >('all');
  const [selectedProjectAttachment, setSelectedProjectAttachment] =
    useState<DeskProjectAttachmentDto | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentPreviewTarget | null>(null);

  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]['id']>('board');
  const [selectedTask, setSelectedTask] = useState<DeskTaskDto | null>(null);
  const [selectedArchivedTask, setSelectedArchivedTask] = useState<DeskTaskDto | null>(null);
  const [addingLaneId, setAddingLaneId] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverLaneId, setDragOverLaneId] = useState<string | null>(null);
  const [isBoardScrolled, setIsBoardScrolled] = useState(false);
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const inlineDetailRef = useRef<HTMLDivElement>(null);
  const [detailWidth, setDetailWidth] = useState<number>(860);

  useEffect(() => {
    if (activeTab !== 'board' || !selectedTask?.id) return;
    const rafId = window.requestAnimationFrame(() => {
      const container = boardScrollRef.current;
      const detailEl = inlineDetailRef.current;
      if (!container || !detailEl) return;

      const containerRect = container.getBoundingClientRect();
      const detailRect = detailEl.getBoundingClientRect();
      if (detailRect.width === 0) return;

      const padding = 16;
      let nextLeft = container.scrollLeft;

      if (detailRect.right > containerRect.right - padding) {
        const overflowRight = detailRect.right - (containerRect.right - padding);
        const maxLeftShift = Math.max(0, detailRect.left - (containerRect.left + padding));
        nextLeft += Math.min(overflowRight, maxLeftShift);
      } else if (detailRect.left < containerRect.left + padding) {
        const overflowLeft = containerRect.left + padding - detailRect.left;
        nextLeft = Math.max(0, nextLeft - overflowLeft);
      }

      if (Math.abs(nextLeft - container.scrollLeft) > 1) {
        container.scrollTo({
          left: nextLeft,
          behavior: 'smooth',
        });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [selectedTask?.id, activeTab]);

  const handleStartResizeDetail = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = detailWidth;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(380, Math.min(860, startWidth + (ev.clientX - startX)));
      setDetailWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // 캘린더 스타일 헤더 검색 & 서브 필터
  const [searchQuery, setSearchQuery] = useState('');
  const [filterKind, setFilterKind] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [filterLabelId, setFilterLabelId] = useState('all');
  const [filterModuleId, setFilterModuleId] = useState('all');
  const [filterCycleId, setFilterCycleId] = useState('all');
  const [cardDensity, setCardDensity] = useState<'compact' | 'normal' | 'comfort'>('normal');
  const [showDisplayMenu, setShowDisplayMenu] = useState(false);
  const [showMeta, setShowMeta] = useState({ labels: true, module: true, assignee: true, due: true });

  // 레인 추가/수정
  const [addingNewLane, setAddingNewLane] = useState(false);
  const [newLaneName, setNewLaneName] = useState('');
  const [newLaneStatus, setNewLaneStatus] = useState('todo');

  // 모듈/사이클/라벨 생성
  const [newModName, setNewModName] = useState('');
  const [newCycleName, setNewCycleName] = useState('');
  const [newCycleStart, setNewCycleStart] = useState('');
  const [newCycleEnd, setNewCycleEnd] = useState('');
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#0071e3');
  const [newKindName, setNewKindName] = useState('');
  const [newKindColor, setNewKindColor] = useState('#0071e3');

  // 설정 탭 상태
  const [editName, setEditName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editVis, setEditVis] = useState<DeskProjectVisibility>('private');
  const [themeColors, setThemeColors] = useState<string[]>(['#8b5cf6', '#d946ef']);
  const [themeMode, setThemeMode] = useState<DeskThemeMode>('auto');
  const [themeIntensity, setThemeIntensity] = useState(50);
  const [themeGrain, setThemeGrain] = useState(0);
  const [inviteUserId, setInviteUserId] = useState('');
  const [inviteQuery, setInviteQuery] = useState('');
  const [inviteFocused, setInviteFocused] = useState(false);
  const [inviteSearching, setInviteSearching] = useState(false);
  const [inviteRemoteCandidates, setInviteRemoteCandidates] = useState<
    Array<{ id: string; name: string; email: string }>
  >([]);
  const [inviteRole, setInviteRole] = useState<'member' | 'viewer' | 'owner'>('member');
  const [showDeleteProjectModal, setShowDeleteProjectModal] = useState(false);
  const [deleteConfirmKey, setDeleteConfirmKey] = useState('');
  const [deletingProject, setDeletingProject] = useState(false);
  const [deleteProjectError, setDeleteProjectError] = useState('');
  const [togglingArchive, setTogglingArchive] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const q = inviteQuery.trim();
    if (!q || inviteUserId) {
      setInviteRemoteCandidates([]);
      setInviteSearching(false);
      return;
    }
    let cancelled = false;
    setInviteSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await deskApi.searchContacts(q);
        if (!cancelled) {
          setInviteRemoteCandidates(
            res
              .filter((c) => c.source === 'SYSTEM_USER')
              .map((c) => ({ id: c.id, name: c.name, email: c.email })),
          );
        }
      } catch {
        if (!cancelled) setInviteRemoteCandidates([]);
      } finally {
        if (!cancelled) setInviteSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inviteQuery, inviteUserId]);

  const loadSpace = useCallback(async (isRefresh = false) => {
    if (!keyOrId) return;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const proj = await deskApi.getProject(keyOrId);
      setProject(proj);
      setEditName(proj.name);
      setEditNotes(proj.notes || '');
      setEditVis(proj.visibility);
      if (proj.themeColors && proj.themeColors.length > 0) {
        setThemeColors(proj.themeColors);
      }
      setThemeMode(proj.themeMode || 'auto');
      setThemeIntensity(proj.themeIntensity ?? 50);
      setThemeGrain(proj.themeGrain ?? 0);

      const [laneList, taskList, modList, cycList, labList, kindList, memList, userList, pinList] =
        await Promise.all([
          deskApi.listLanes(proj.id),
          deskApi.listTasks(proj.id, false),
          deskApi.listModules(proj.id),
          deskApi.listCycles(proj.id),
          deskApi.listLabels(proj.id),
          deskApi.listKinds(proj.id),
          deskApi.listMembers(proj.id),
          deskApi.listUsers(),
          deskApi.listPins(),
        ]);
      setLanes(laneList);
      setTasks(taskList);
      setModules(modList);
      setCycles(cycList);
      setLabels(labList);
      setKinds(kindList);
      setMembers(memList);
      setUsers(userList);
      setPins(pinList);
      if (initialTaskId) {
        const found = taskList.find((t) => t.id === initialTaskId);
        if (found) setSelectedTask(found);
      } else {
        setSelectedTask((prev) => {
          if (!prev) return null;
          const found = taskList.find((t) => t.id === prev.id);
          if (!found || found.laneId !== prev.laneId) return null;
          return found;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '프로젝트를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [keyOrId, initialTaskId]);

  useEffect(() => {
    loadSpace();
  }, [loadSpace]);

  useEffect(() => {
    const es = new EventSource('/api/desk/events', { withCredentials: true });
    es.addEventListener('desk_update', () => {
      loadSpace(true);
    });
    return () => es.close();
  }, [loadSpace]);

  useEffect(() => {
    if (activeTab === 'archive' && project) {
      deskApi
        .listTasks(project.id, true)
        .then((list) => {
          setArchivedTasks(list);
          setSelectedArchivedTask((prev) =>
            prev ? list.find((t) => t.id === prev.id) || null : null,
          );
        })
        .catch(() => {});
    }
  }, [activeTab, project]);

  const loadProjectAttachments = useCallback(() => {
    if (!project) return;
    setLoadingAttachments(true);
    deskApi
      .listProjectAttachments(project.id, false)
      .then((list) => {
        setProjectAttachments(list);
        setSelectedProjectAttachment((prev) =>
          prev ? list.find((a) => a.id === prev.id) || list[0] || null : list[0] || null,
        );
      })
      .catch(() => setProjectAttachments([]))
      .finally(() => setLoadingAttachments(false));
  }, [project]);

  useEffect(() => {
    if (activeTab === 'attachments' && project) {
      loadProjectAttachments();
    }
  }, [activeTab, project, loadProjectAttachments]);

  const isArchived = Boolean(project?.archived);
  const canWrite = !isArchived && (project?.myRole === 'owner' || project?.myRole === 'member');
  const isOwner = !isArchived && project?.myRole === 'owner';
  const canManageArchive = project?.myRole === 'owner';
  const isOriginalOwner = Boolean(project && currentUser && project.ownerId === currentUser.id);

  const handleToggleProjectArchived = async (nextArchived: boolean) => {
    if (!project || !canManageArchive) return;
    setTogglingArchive(true);
    try {
      const updated = await deskApi.updateProject(project.id, { archived: nextArchived });
      setProject((prev) =>
        prev ? { ...updated, isFavorite: prev.isFavorite, isHidden: prev.isHidden } : updated,
      );
      window.dispatchEvent(new Event('desk:refresh-projects'));
    } catch {
      // ignore
    } finally {
      setTogglingArchive(false);
    }
  };
  const assignableUserIds = project
    ? Array.from(
        new Set([
          project.ownerId,
          ...members
            .filter((m) => m.role === 'owner' || m.role === 'member')
            .map((m) => m.userId),
        ]),
      )
    : [];

  const handleQuickCreate = async (laneId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !newTaskTitle.trim()) return;
    const created = await deskApi.createTask(project.id, {
      title: newTaskTitle.trim(),
      laneId,
    });
    setTasks((prev) => [created, ...prev]);
    setNewTaskTitle('');
    setAddingLaneId(null);
  };

  const handleDropOnLane = async (targetLaneId: string) => {
    setDragOverLaneId(null);
    if (!draggedTaskId || !canWrite) return;
    const targetTask = tasks.find((t) => t.id === draggedTaskId);
    setDraggedTaskId(null);
    if (!targetTask || targetTask.laneId === targetLaneId) return;

    const targetLane = lanes.find((l) => l.id === targetLaneId);
    if (!targetLane) return;

    if (selectedTask?.id === targetTask.id) {
      setSelectedTask(null);
    }

    setTasks((prev) =>
      prev.map((t) =>
        t.id === targetTask.id
          ? { ...t, laneId: targetLaneId, status: targetLane.status }
          : t,
      ),
    );
    try {
      const updated = await deskApi.updateTask(targetTask.id, { laneId: targetLaneId });
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch {
      loadSpace();
    }
  };

  const handleTogglePin = async (task: DeskTaskDto) => {
    const existing = pins.find((p) => p.kind === 'task' && p.itemId === task.id);
    if (existing) {
      await deskApi.deletePin(existing.id);
      const nextPins = pins.filter((p) => p.id !== existing.id);
      setPins(nextPins);
      window.dispatchEvent(new CustomEvent<DeskPinDto[]>('desk:refresh-pins', { detail: nextPins }));
    } else {
      const created = await deskApi.createPin({
        projectId: task.projectId,
        kind: 'task',
        itemId: task.id,
      });
      const nextPins = [...pins, created];
      setPins(nextPins);
      window.dispatchEvent(new CustomEvent<DeskPinDto[]>('desk:refresh-pins', { detail: nextPins }));
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-xs text-[#86868b]">프로젝트를 불러오는 중...</div>;
  }

  if (error || !project) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-black/[0.08] bg-white p-8 text-center text-xs text-red-600">
        {error || '프로젝트를 찾을 수 없습니다.'}
      </div>
    );
  }

  const filteredTasks = tasks.filter((t) => {
    if (filterKind !== 'all' && t.kind !== filterKind) return false;
    if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
    if (filterLabelId !== 'all' && !t.labelIds.includes(filterLabelId)) return false;
    if (filterModuleId !== 'all' && t.moduleId !== filterModuleId) return false;
    if (filterCycleId !== 'all' && t.cycleId !== filterCycleId) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      `${project.projectKey}-${t.taskNumber}`.toLowerCase().includes(q)
    );
  });

  const filteredArchivedTasks = archivedTasks.filter((t) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      `${project.projectKey}-${t.taskNumber}`.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white">
      {/* 웹메일 캘린더 스타일 상단 헤더 바 (사이드바 h-12와 1px 오차 없이 정렬) */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-black/[0.08] bg-white px-5">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight text-[#1d1d1f] truncate">
            {project.name}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative hidden sm:block">
            <Search className="h-3.5 w-3.5 text-[#86868b] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeTab === 'attachments' ? '첨부파일, 업무 검색...' : '업무 검색...'}
              className="w-40 sm:w-48 rounded-lg border border-black/[0.12] bg-white pl-8 pr-3 py-1.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
            />
          </div>

          {/* 캘린더 스타일 세그먼트 탭 */}
          <div className="inline-flex rounded-lg bg-black/[0.05] p-0.5">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                  activeTab === tab.id
                    ? 'bg-white text-[#1d1d1f] shadow-xs font-semibold'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-black/[0.08] hidden sm:block mx-0.5" />

          <button
            type="button"
            onClick={async () => {
              const json = await deskApi.exportProject(project.id);
              const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${project.projectKey}-export.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
            title="JSON 내보내기"
          >
            <Download className="h-4 w-4" />
          </button>

          {canWrite && activeTab === 'board' && (
            <button
              type="button"
              onClick={() => setAddingNewLane(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>새 레인</span>
            </button>
          )}

          {canWrite && lanes.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('board');
                setAddingLaneId(lanes[0].id);
                setNewTaskTitle('');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.05] transition-colors"
            >
              <Plus className="h-3.5 w-3.5 text-[#0071e3]" />
              <span>새 업무</span>
            </button>
          )}
        </div>
      </div>

      {/* 보관된 프로젝트 읽기 전용 안내 배너 */}
      {isArchived && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900 shrink-0">
          <div className="flex items-center gap-2">
            <Archive className="h-4 w-4 text-amber-700 shrink-0" />
            <span className="font-medium">
              종료(보관)된 프로젝트입니다. 내용을 열람할 수 있지만 수정할 수 없습니다.
            </span>
          </div>
          {canManageArchive && (
            <button
              type="button"
              disabled={togglingArchive}
              onClick={() => handleToggleProjectArchived(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0062c4] transition disabled:opacity-50"
            >
              <ArchiveRestore className="h-3.5 w-3.5" />
              <span>{togglingArchive ? '복원 중...' : '보관 해제(복원)'}</span>
            </button>
          )}
        </div>
      )}

      {/* 캘린더 스타일 서브 필터 & 표시 옵션 바 */}
      {(activeTab === 'board' || activeTab === 'list') && (
        <div className="relative flex flex-wrap items-center justify-between gap-2 bg-[#f5f5f7]/60 border-b border-black/[0.08] px-5 py-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-semibold text-[#6e6e73] mr-1">필터</span>

            <SelectDropdown
              size="sm"
              value={filterKind}
              onChange={setFilterKind}
              options={[
                { value: 'all', label: '유형: 전체' },
                ...(kinds.length > 0
                  ? kinds.map((k) => ({
                      value: k.code,
                      label: k.name,
                      icon: (
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: k.color }}
                        />
                      ),
                    }))
                  : [
                      { value: 'task', label: '업무' },
                      { value: 'bug', label: '버그' },
                      { value: 'feature', label: '기능' },
                      { value: 'improvement', label: '개선' },
                    ]),
              ]}
            />

            <SelectDropdown
              size="sm"
              value={filterPriority}
              onChange={setFilterPriority}
              options={[
                { value: 'all', label: '우선순위: 전체' },
                { value: 'urgent', label: '긴급' },
                { value: 'high', label: '높음' },
                { value: 'medium', label: '보통' },
                { value: 'low', label: '낮음' },
              ]}
            />

            {labels.length > 0 && (
              <SelectDropdown
                size="sm"
                value={filterLabelId}
                onChange={setFilterLabelId}
                options={[
                  { value: 'all', label: '라벨: 전체' },
                  ...labels.map((l) => ({ value: l.id, label: l.name })),
                ]}
              />
            )}

            {modules.length > 0 && (
              <SelectDropdown
                size="sm"
                value={filterModuleId}
                onChange={setFilterModuleId}
                options={[
                  { value: 'all', label: '모듈: 전체' },
                  ...modules.map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
            )}

            {cycles.length > 0 && (
              <SelectDropdown
                size="sm"
                value={filterCycleId}
                onChange={setFilterCycleId}
                options={[
                  { value: 'all', label: '사이클: 전체' },
                  ...cycles.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                loadSpace(true);
                window.dispatchEvent(new Event('desk:refresh-projects'));
              }}
              disabled={refreshing}
              title="새로고침"
              aria-label="새로고침"
              className="inline-flex items-center justify-center rounded-md border border-black/[0.08] bg-white p-1.5 text-[#6e6e73] hover:bg-black/[0.03] hover:text-[#1d1d1f] disabled:opacity-50 transition"
            >
              <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowDisplayMenu((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-md border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
              >
                <SlidersHorizontal className="h-3 w-3 text-[#6e6e73]" />
                <span>표시 옵션</span>
              </button>

              {showDisplayMenu && (
                <div className="absolute right-0 top-8 z-30 w-52 rounded-xl border border-black/[0.1] bg-white p-3 shadow-lg space-y-2.5 text-xs">
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-[#86868b]">카드 밀도</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['compact', 'normal', 'comfort'] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setCardDensity(d)}
                          className={`rounded py-1 text-[11px] font-medium ${
                            cardDensity === d
                              ? 'bg-[#0071e3] text-white'
                              : 'bg-[#f5f5f7] text-[#424245]'
                          }`}
                        >
                          {d === 'compact' ? '좁게' : d === 'normal' ? '보통' : '넓게'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-black/[0.06] pt-2 space-y-1">
                    <div className="text-[11px] font-semibold text-[#86868b]">카드 표시 항목</div>
                    {(
                      [
                        ['labels', '라벨'],
                        ['module', '모듈'],
                        ['assignee', '담당자'],
                        ['due', '마감일'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="flex items-center gap-2 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showMeta[k]}
                          onChange={() =>
                            setShowMeta((prev) => ({ ...prev, [k]: !prev[k] }))
                          }
                        />
                        <span>{lbl}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 보드 뷰 */}
      {activeTab === 'board' && (
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div
            ref={boardScrollRef}
            onScroll={(e) => {
              const scrolled = e.currentTarget.scrollTop > 40;
              if (scrolled !== isBoardScrolled) {
                setIsBoardScrolled(scrolled);
              }
            }}
            className="flex-1 overflow-auto bg-[#f5f5f7]/40 p-4"
          >
            <div className="flex gap-4 min-h-full items-stretch">
              {(() => {
                const draggedTask = draggedTaskId
                  ? tasks.find((t) => t.id === draggedTaskId) ?? null
                  : null;
                const isDragActive = Boolean(draggedTask && canWrite);

                return lanes.map((lane) => {
                  const laneTasks = filteredTasks.filter((t) => t.laneId === lane.id);
                  const showInlineDetailHere =
                    selectedTask && selectedTask.laneId === lane.id;
                  const isOtherLaneTarget = Boolean(
                    isDragActive && draggedTask && draggedTask.laneId !== lane.id,
                  );
                  const isDragOverThisLane = isDragActive && dragOverLaneId === lane.id;
                  const showVirtualLaneDrop = isOtherLaneTarget && isBoardScrolled;
                  return (
                  <React.Fragment key={lane.id}>
                  <div
                    onDragOver={(e) => {
                      if (!isDragActive) return;
                      e.preventDefault();
                      if (e.dataTransfer) {
                        e.dataTransfer.dropEffect = 'move';
                      }
                      if (dragOverLaneId !== lane.id) {
                        setDragOverLaneId(lane.id);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverLaneId((prev) => (prev === lane.id ? null : prev));
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropOnLane(lane.id);
                    }}
                    className="relative flex w-72 shrink-0 flex-col self-stretch"
                  >
                    <div
                      className={`flex flex-col rounded-xl border p-3 shadow-xs min-h-[360px] transition-colors ${
                        isDragOverThisLane && isOtherLaneTarget
                          ? 'border-[#0071e3] bg-[#0071e3]/[0.04] ring-2 ring-[#0071e3]/20'
                          : 'border-black/[0.08] bg-white/95'
                      }`}
                    >
                    <div className="mb-3 flex h-6 items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#1d1d1f]">{lane.name}</span>
                        <span className="rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-medium text-[#86868b]">
                          {laneTasks.length}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => {
                              setAddingLaneId(lane.id);
                              setNewTaskTitle('');
                            }}
                            className="rounded-md p-1 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
                            title="업무 추가"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canWrite && laneTasks.length === 0 && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deskApi.deleteLane(lane.id);
                              setLanes((prev) => prev.filter((l) => l.id !== lane.id));
                            }}
                            className="rounded-md p-1 text-[#86868b] hover:text-red-600"
                            title="빈 레인 삭제"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {addingLaneId === lane.id && (
                      <form
                        onSubmit={(e) => handleQuickCreate(lane.id, e)}
                        className="mb-2.5 rounded-2xl bg-white border border-black/[0.08] shadow-sm overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                          새 업무 추가
                        </div>
                        <div className="p-2.5">
                          <input
                            type="text"
                            autoFocus
                            value={newTaskTitle}
                            onChange={(e) => setNewTaskTitle(e.target.value)}
                            placeholder="업무 제목 입력 후 Enter..."
                            className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-1.5 px-3 py-2 bg-[#f5f5f7]/70 border-t border-black/[0.06]">
                          <button
                            type="button"
                            onClick={() => setAddingLaneId(null)}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                          >
                            취소
                          </button>
                          <button
                            type="submit"
                            className="rounded-lg bg-[#0071e3] px-3 py-1 text-[11px] font-medium text-white shadow-xs hover:bg-[#0077ed] active:scale-[0.98] transition"
                          >
                            등록
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="flex-1 space-y-2">
                      {laneTasks.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-black/[0.08] p-4 text-center text-xs text-[#86868b]">
                          업무 카드가 없습니다
                        </div>
                      ) : (
                        laneTasks.map((t) => {
                          const taskLabels = labels.filter((l) => t.labelIds.includes(l.id));
                          const taskMod = modules.find((m) => m.id === t.moduleId);
                          const taskAssignees = users.filter((u) => t.assigneeIds.includes(u.id));
                          const kindObj = kinds.find((k) => k.code === t.kind);
                          const kindColor = kindObj?.color || '#64748b';
                          const kindName = kindObj?.name || KIND_LABELS[t.kind] || t.kind;
                          const padCls =
                            cardDensity === 'compact'
                              ? 'p-2'
                              : cardDensity === 'comfort'
                              ? 'p-4'
                              : 'p-3';

                          return (
                            <div
                              key={t.id}
                              draggable={canWrite}
                              onDragStart={(e) => {
                                if (!canWrite) return;
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', t.id);
                                setDraggedTaskId(t.id);
                              }}
                              onDragEnd={() => {
                                setDraggedTaskId(null);
                                setDragOverLaneId(null);
                              }}
                              onClick={() => setSelectedTask(t)}
                              className={`cursor-pointer rounded-xl border transition ${padCls} ${
                                selectedTask?.id === t.id
                                  ? 'border-[#0071e3] bg-[#007aff]/5'
                                  : 'border-black/[0.08] bg-white hover:border-[#0071e3]/40 shadow-2xs'
                              }`}
                            >
                              <div className="mb-1.5 flex items-center justify-between gap-1.5">
                                <span className="font-mono text-[11px] font-semibold text-[#0071e3]">
                                  {project.projectKey}-{t.taskNumber}
                                </span>
                                <div className="flex items-center gap-1">
                                  <span
                                    className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[10px] font-bold"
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

                              <div className="text-xs font-semibold text-[#1d1d1f] leading-snug">
                                {t.title}
                              </div>

                              {showMeta.labels && taskLabels.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1">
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

                              {((showMeta.module && Boolean(taskMod)) ||
                                (showMeta.due && Boolean(t.dueDate)) ||
                                (showMeta.assignee && taskAssignees.length > 0) ||
                                Boolean(t.attachmentCount && t.attachmentCount > 0)) && (
                                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-[#86868b]">
                                    <div className="flex items-center gap-1.5 truncate">
                                      {showMeta.module && taskMod && (
                                        <span className="rounded bg-black/[0.05] px-1.5 py-0.5 font-medium text-[#424245]">
                                          {taskMod.name}
                                        </span>
                                      )}
                                      {showMeta.due &&
                                        t.dueDate &&
                                        (() => {
                                          const { isOverdue, daysLate } = getOverdueInfo(
                                            t.dueDate,
                                            t.status,
                                          );
                                          return isOverdue ? (
                                            <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                                              마감: {t.dueDate} · D+{daysLate}
                                            </span>
                                          ) : (
                                            <span>마감: {t.dueDate}</span>
                                          );
                                        })()}
                                      {Boolean(t.attachmentCount && t.attachmentCount > 0) && (
                                        <span
                                          title={`첨부파일 ${t.attachmentCount}개`}
                                          className="inline-flex items-center gap-0.5 rounded bg-black/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-[#6e6e73]"
                                        >
                                          <Paperclip className="h-2.5 w-2.5" />
                                          {t.attachmentCount}
                                        </span>
                                      )}
                                    </div>
                                    {showMeta.assignee && taskAssignees.length > 0 && (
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
                            </div>
                          );
                        })
                      )}
                    </div>
                    </div>

                    {showVirtualLaneDrop && (
                      <div className="sticky bottom-4 z-20 mt-auto pt-3">
                        <div
                          className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-3 py-5 text-center backdrop-blur-md transition-all ${
                            isDragOverThisLane
                              ? 'border-[#0071e3] bg-[#0071e3]/15 text-[#0071e3] shadow-lg scale-[1.02]'
                              : 'border-[#0071e3]/35 bg-white/90 text-[#1d1d1f] shadow-md'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold">{lane.name}</span>
                            <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[#6e6e73]">
                              {laneTasks.length}
                            </span>
                          </div>
                          <span
                            className={`text-[11px] font-medium ${
                              isDragOverThisLane ? 'text-[#0071e3]' : 'text-[#86868b]'
                            }`}
                          >
                            {isDragOverThisLane ? '놓아서 이 레인으로 이동' : '여기로 드롭하여 이동'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  {showInlineDetailHere && selectedTask && (
                    <div
                      ref={inlineDetailRef}
                      style={{ width: `${detailWidth}px` }}
                      className="sticky top-0 mt-[49px] hidden lg:flex min-w-[380px] shrink-0 rounded-xl border border-[#0071e3]/25 bg-white shadow-md overflow-hidden self-stretch max-h-[calc(100vh-189px)]"
                    >
                      <div className="flex-1 min-w-0 h-full">
                        <TaskDetailDrawer
                          mode="inline"
                          task={selectedTask}
                          projectKey={project.projectKey}
                          lanes={lanes}
                          modules={modules}
                          cycles={cycles}
                          labels={labels}
                          kinds={kinds}
                          users={users}
                          assignableUserIds={assignableUserIds}
                          isPinned={pins.some(
                            (p) => p.kind === 'task' && p.itemId === selectedTask.id,
                          )}
                          onTogglePin={handleTogglePin}
                          canWrite={canWrite}
                          onClose={() => setSelectedTask(null)}
                          onUpdated={(updated) => {
                            setTasks((prev) =>
                              prev.map((t) => (t.id === updated.id ? updated : t)),
                            );
                            if (updated.laneId !== selectedTask.laneId) {
                              setSelectedTask(null);
                            } else {
                              setSelectedTask(updated);
                            }
                          }}
                          onArchived={(taskId) => {
                            setTasks((prev) => prev.filter((t) => t.id !== taskId));
                            setSelectedTask(null);
                          }}
                        />
                      </div>
                      <div
                        onPointerDown={handleStartResizeDetail}
                        title="드래그하여 상세 패널 넓이 조절"
                        className="absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize hover:bg-[#0071e3]/40 active:bg-[#0071e3] transition-colors"
                      />
                    </div>
                  )}
                  </React.Fragment>
                  );
                });
              })()}

              {/* 새 레인 추가 카드 */}
              {canWrite && addingNewLane && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newLaneName.trim()) return;
                    const created = await deskApi.createLane(project.id, {
                      name: newLaneName.trim(),
                      status: newLaneStatus,
                    });
                    setLanes((prev) => [...prev, created]);
                    setNewLaneName('');
                    setAddingNewLane(false);
                  }}
                  className="w-72 shrink-0 rounded-xl border border-[#0071e3] bg-white p-3.5 shadow-xs space-y-2"
                >
                  <input
                    type="text"
                    autoFocus
                    value={newLaneName}
                    onChange={(e) => setNewLaneName(e.target.value)}
                    placeholder="새 레인 이름..."
                    className="w-full rounded-lg border border-black/[0.1] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                  />
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={newLaneStatus}
                    onChange={setNewLaneStatus}
                    options={[
                      { value: 'backlog', label: '백로그' },
                      { value: 'todo', label: '할 일' },
                      { value: 'doing', label: '진행 중' },
                      { value: 'done', label: '완료' },
                    ]}
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAddingNewLane(false)}
                      className="rounded px-2.5 py-1 text-xs text-[#86868b]"
                    >
                      취소
                    </button>
                    <button
                      type="submit"
                      className="rounded bg-[#0071e3] px-3 py-1 text-xs font-semibold text-white"
                    >
                      레인 추가
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 목록 뷰 (웹메일 받은편지함 스타일 2단 분할) */}
      {activeTab === 'list' && (
        <div className="flex flex-1 min-h-0 overflow-hidden bg-white">
          <div className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08]">
            <div className="flex-1 overflow-y-auto divide-y divide-black/[0.05]">
              {filteredTasks.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#86868b]">표시할 업무가 없습니다.</div>
              ) : (
                filteredTasks.map((t) => {
                  const kindObj = kinds.find((k) => k.code === t.kind);
                  const kindColor = kindObj?.color || '#64748b';
                  const kindName = kindObj?.name || KIND_LABELS[t.kind] || t.kind;
                  const taskLabels = labels.filter((l) => t.labelIds.includes(l.id));
                  const taskMod = modules.find((m) => m.id === t.moduleId);
                  const taskAssignees = users.filter((u) => t.assigneeIds.includes(u.id));

                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTask(t)}
                      className={`flex w-full flex-col gap-1.5 px-4 py-2.5 text-left transition ${
                        selectedTask?.id === t.id ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-[#0071e3]">
                            {project.projectKey}-{t.taskNumber}
                          </span>
                          <span className="text-[10px] text-[#86868b]">
                            · {STATUS_LABELS[t.status]}
                          </span>
                        </div>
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

                      {(taskMod || t.dueDate || taskAssignees.length > 0 || Boolean(t.attachmentCount && t.attachmentCount > 0)) && (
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
                            {Boolean(t.attachmentCount && t.attachmentCount > 0) && (
                              <span
                                title={`첨부파일 ${t.attachmentCount}개`}
                                className="inline-flex items-center gap-0.5 rounded bg-black/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-[#6e6e73]"
                              >
                                <Paperclip className="h-2.5 w-2.5" />
                                {t.attachmentCount}
                              </span>
                            )}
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
                })
              )}
            </div>

            <div className="flex h-8 shrink-0 items-center border-t border-black/[0.08] px-3.5 text-[11px] text-[#86868b]">
              {filteredTasks.length > 0 ? `1-${filteredTasks.length} / ${filteredTasks.length}건` : '0건'}
            </div>
          </div>

          <div className="hidden md:flex flex-1 min-w-0 h-full">
            <TaskDetailDrawer
              mode="inline"
              task={selectedTask}
              projectKey={project.projectKey}
              lanes={lanes}
              modules={modules}
              cycles={cycles}
              labels={labels}
              kinds={kinds}
              users={users}
              assignableUserIds={assignableUserIds}
              isPinned={
                selectedTask
                  ? pins.some((p) => p.kind === 'task' && p.itemId === selectedTask.id)
                  : false
              }
              onTogglePin={handleTogglePin}
              canWrite={canWrite}
              onClose={() => setSelectedTask(null)}
              onUpdated={(updated) => {
                setSelectedTask(updated);
                setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
              }}
              onArchived={(taskId) => {
                setTasks((prev) => prev.filter((t) => t.id !== taskId));
                setSelectedTask(null);
              }}
            />
          </div>
        </div>
      )}

      {/* 보관함 뷰 (목록 탭과 동일한 2단 분할 · 읽기 전용 상세 보기 + 복원) */}
      {activeTab === 'archive' && (
        <div className="flex flex-1 min-h-0 overflow-hidden bg-white">
          <div className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08]">
            <div className="flex-1 overflow-y-auto divide-y divide-black/[0.05]">
              {filteredArchivedTasks.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#86868b]">
                  {archivedTasks.length === 0
                    ? '보관된 업무가 없습니다.'
                    : '검색 결과가 없습니다.'}
                </div>
              ) : (
                filteredArchivedTasks.map((t) => {
                  const kindObj = kinds.find((k) => k.code === t.kind);
                  const kindColor = kindObj?.color || '#64748b';
                  const kindName = kindObj?.name || KIND_LABELS[t.kind] || t.kind;
                  const isSelected = selectedArchivedTask?.id === t.id;

                  return (
                    <div
                      key={t.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedArchivedTask(t)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedArchivedTask(t);
                        }
                      }}
                      className={`flex w-full cursor-pointer flex-col gap-1.5 px-4 py-2.5 text-left transition ${
                        isSelected ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#86868b]">
                          {project.projectKey}-{t.taskNumber}
                        </span>
                        <div className="flex items-center gap-1">
                          <span
                            className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] font-bold"
                            style={{ color: kindColor }}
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

                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#86868b]">
                        <span className="truncate">
                          {t.archivedAt
                            ? `보관: ${new Date(t.archivedAt).toLocaleDateString('ko-KR')}`
                            : '보관됨'}
                        </span>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await deskApi.restoreTask(t.id);
                              setArchivedTasks((prev) => prev.filter((x) => x.id !== t.id));
                              setSelectedArchivedTask((prev) => (prev?.id === t.id ? null : prev));
                              loadSpace();
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-black/[0.1] bg-white px-2 py-0.5 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>복원</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex h-8 shrink-0 items-center border-t border-black/[0.08] px-3.5 text-[11px] text-[#86868b]">
              {filteredArchivedTasks.length > 0
                ? `1-${filteredArchivedTasks.length} / ${filteredArchivedTasks.length}건`
                : '0건'}
            </div>
          </div>

          <div className="hidden md:flex flex-1 min-w-0 h-full">
            <TaskDetailDrawer
              mode="inline"
              task={selectedArchivedTask}
              projectKey={project.projectKey}
              lanes={lanes}
              modules={modules}
              cycles={cycles}
              labels={labels}
              kinds={kinds}
              users={users}
              canWrite={canWrite}
              onClose={() => setSelectedArchivedTask(null)}
              onUpdated={() => {}}
              onArchived={(taskId) => {
                setArchivedTasks((prev) => prev.filter((x) => x.id !== taskId));
                setSelectedArchivedTask(null);
                loadSpace();
              }}
            />
          </div>
        </div>
      )}

      {/* 첨부파일 뷰 (목록·보관함 탭과 동일한 2단 분할 · 좌측 목록 + 우측 인라인 뷰어) */}
      {activeTab === 'attachments' && (() => {
        const q = searchQuery.trim().toLowerCase();
        const filteredAttachments = projectAttachments.filter((att) => {
          const kind = getAttachmentPreviewKind(att.fileName, att.contentType);
          if (attachmentFilter === 'previewable' && !kind) return false;
          if (attachmentFilter === 'other' && kind !== null) return false;
          if (
            attachmentFilter !== 'all' &&
            attachmentFilter !== 'previewable' &&
            attachmentFilter !== 'other' &&
            kind !== attachmentFilter
          ) {
            return false;
          }
          if (!q) return true;
          const taskKey = `${project.projectKey}-${att.taskNumber}`.toLowerCase();
          return (
            att.fileName.toLowerCase().includes(q) ||
            att.taskTitle.toLowerCase().includes(q) ||
            taskKey.includes(q) ||
            (att.uploadedByName || '').toLowerCase().includes(q)
          );
        });

        const formatBytes = (bytes: number) => {
          if (bytes < 1024) return `${bytes} B`;
          if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
          return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
        };

        const activeAtt =
          selectedProjectAttachment &&
          filteredAttachments.some((a) => a.id === selectedProjectAttachment.id)
            ? selectedProjectAttachment
            : filteredAttachments[0] || null;

        const activeTargetTask = activeAtt ? tasks.find((t) => t.id === activeAtt.taskId) : null;

        return (
          <div className="flex flex-1 min-h-0 overflow-hidden bg-white">
            {/* 좌측 패널: 유형 필터 + 첨부파일 목록 */}
            <div className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08]">
              <div className="flex flex-wrap items-center gap-1 border-b border-black/[0.06] bg-[#f9fafb]/80 px-3 py-2.5">
                {(
                  [
                    { id: 'all', label: '전체' },
                    { id: 'previewable', label: '뷰어 지원' },
                    { id: 'image', label: '이미지' },
                    { id: 'pdf', label: 'PDF' },
                    { id: 'markdown', label: 'MD' },
                    { id: 'text', label: '텍스트' },
                    { id: 'other', label: '기타' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAttachmentFilter(opt.id)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                      attachmentFilter === opt.id
                        ? 'bg-[#0071e3] text-white'
                        : 'bg-black/[0.04] text-[#6e6e73] hover:bg-black/[0.08] hover:text-[#1d1d1f]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-black/[0.05]">
                {loadingAttachments ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#86868b]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
                    불러오는 중...
                  </div>
                ) : filteredAttachments.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#86868b]">
                    {projectAttachments.length === 0
                      ? '등록된 첨부파일이 없습니다.'
                      : '선택한 유형의 첨부파일이 없습니다.'}
                  </div>
                ) : (
                  filteredAttachments.map((att) => {
                    const kind = getAttachmentPreviewKind(att.fileName, att.contentType);
                    const isSelected = activeAtt?.id === att.id;
                    const IconComp =
                      kind === 'image'
                        ? FileImage
                        : kind === 'text'
                          ? FileCode2
                          : kind === 'pdf' || kind === 'markdown'
                            ? FileText
                            : Paperclip;

                    return (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => {
                          setSelectedProjectAttachment(att);
                          if (typeof window !== 'undefined' && window.innerWidth < 768 && kind) {
                            setPreviewAttachment({
                              fileName: att.fileName,
                              contentType: att.contentType,
                              url: `/api/desk/attachments/${att.id}/download`,
                            });
                          }
                        }}
                        className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition ${
                          isSelected ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                        }`}
                      >
                        <div
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            kind
                              ? 'bg-[#0071e3]/10 text-[#0071e3]'
                              : 'bg-black/[0.05] text-[#6e6e73]'
                          }`}
                        >
                          <IconComp className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-semibold text-[#1d1d1f]">
                              {att.fileName}
                            </span>
                            {kind && (
                              <span className="shrink-0 rounded bg-[#0071e3]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#0071e3]">
                                {kind === 'markdown'
                                  ? 'MD'
                                  : kind === 'image'
                                    ? '이미지'
                                    : kind === 'pdf'
                                      ? 'PDF'
                                      : '텍스트'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 truncate text-[11px] text-[#6e6e73]">
                            <span className="font-mono font-semibold text-[#0071e3] shrink-0">
                              {project.projectKey}-{att.taskNumber}
                            </span>
                            <span className="truncate">{att.taskTitle}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-[#86868b]">
                            <span>{formatBytes(att.fileSize)}</span>
                            {att.uploadedByName && (
                              <>
                                <span>·</span>
                                <span className="truncate">{att.uploadedByName}</span>
                              </>
                            )}
                            <span>·</span>
                            <span>{new Date(att.createdAt).toLocaleDateString('ko-KR')}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* 우측 상세 패널: 인라인 첨부파일 뷰어 */}
            <div className="hidden md:flex flex-1 min-w-0 flex-col overflow-hidden bg-white">
              {activeAtt ? (
                <AttachmentPreviewPane
                  target={{
                    fileName: activeAtt.fileName,
                    contentType: activeAtt.contentType,
                    url: `/api/desk/attachments/${activeAtt.id}/download`,
                  }}
                  subtitle={
                    <span className="flex items-center gap-1.5">
                      <span>{formatBytes(activeAtt.fileSize)}</span>
                      <span>·</span>
                      <span className="font-mono text-[#0071e3]">
                        {project.projectKey}-{activeAtt.taskNumber}
                      </span>
                      <span className="truncate max-w-[260px]">{activeAtt.taskTitle}</span>
                    </span>
                  }
                  extraHeaderActions={
                    activeTargetTask ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTask(activeTargetTask);
                          setActiveTab('list');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] transition-colors hover:bg-black/[0.03]"
                      >
                        업무 보기
                      </button>
                    ) : null
                  }
                  className="h-full w-full"
                />
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-[#86868b]">
                  좌측 목록에서 첨부파일을 선택하세요.
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 기타 탭 (개요/설정) */}
      {activeTab !== 'board' &&
        activeTab !== 'list' &&
        activeTab !== 'archive' &&
        activeTab !== 'attachments' && (
        <div className="flex-1 overflow-y-auto bg-[#f5f5f7]/30 p-6 space-y-4">
          {activeTab === 'overview' && (
            <ProjectOverviewTab
              project={project}
              tasks={tasks}
              lanes={lanes}
              members={members}
              users={users}
              modules={modules}
              cycles={cycles}
              onSelectTask={(task) => setSelectedTask(task)}
            />
          )}

          {activeTab === 'settings' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-start">
              {/* 좌측 컬럼: 프로젝트 설정, 멤버 및 권한, 업무 유형, 모듈, 라벨 */}
              <div className="space-y-5">
              {/* 프로젝트 정보 */}
              <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
                <h2 className="text-sm font-bold text-[#1d1d1f]">프로젝트 설정</h2>
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-semibold text-[#86868b]">프로젝트 키</label>
                    <input
                      type="text"
                      readOnly
                      disabled
                      value={project.projectKey}
                      className="w-full rounded-lg border border-black/[0.08] bg-[#f5f5f7] px-3 py-2 font-mono font-semibold text-[#1d1d1f]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[#86868b]">프로젝트 이름</label>
                    <input
                      type="text"
                      disabled={!isOwner}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded-lg border border-black/[0.1] px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[#86868b]">공개 범위</label>
                    <SelectDropdown
                      size="sm"
                      fullWidth
                      disabled={!isOwner}
                      value={editVis}
                      onChange={(v) => setEditVis(v as DeskProjectVisibility)}
                      options={[
                        { value: 'private', label: '개인 비공개' },
                        { value: 'department', label: '부서 공유' },
                        { value: 'tenant', label: '전사 공개' },
                      ]}
                    />
                  </div>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={async () => {
                        const updated = await deskApi.updateProject(project.id, {
                          name: editName,
                          notes: editNotes,
                          visibility: editVis,
                        });
                        setProject(updated);
                        alert('저장되었습니다.');
                      }}
                      className="rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white"
                    >
                      설정 저장
                    </button>
                  )}
                </div>
              </div>

              {canManageArchive && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-5 shadow-xs">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-amber-800">
                        {isArchived ? (
                          <ArchiveRestore className="h-4 w-4 shrink-0" />
                        ) : (
                          <Archive className="h-4 w-4 shrink-0" />
                        )}
                        <span>{isArchived ? '프로젝트 보관 해제(복원)' : '프로젝트 보관(종료)'}</span>
                      </div>
                      <p className="text-xs text-[#6e6e73]">
                        {isArchived
                          ? '보관된 프로젝트를 복원하면 사이드바 내 프로젝트에 다시 노출되고 편집할 수 있습니다.'
                          : '종료된 프로젝트를 보관하면 사이드바 내 프로젝트 및 내 업무 홈에서 제외되며, 전체 프로젝트의 보관됨 탭에서 읽기 전용으로 열람할 수 있습니다.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={togglingArchive}
                      onClick={() => handleToggleProjectArchived(!isArchived)}
                      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                        isArchived
                          ? 'bg-[#0071e3] text-white hover:bg-[#0062c4]'
                          : 'border border-amber-300 bg-white text-amber-800 hover:bg-amber-600 hover:text-white'
                      }`}
                    >
                      {isArchived ? (
                        <>
                          <ArchiveRestore className="h-3.5 w-3.5" />
                          <span>{togglingArchive ? '복원 중...' : '프로젝트 복원'}</span>
                        </>
                      ) : (
                        <>
                          <Archive className="h-3.5 w-3.5" />
                          <span>{togglingArchive ? '보관 중...' : '프로젝트 보관'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {isOriginalOwner && (
                <div className="rounded-xl border border-red-200 bg-red-50/40 p-5 shadow-xs">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-red-700">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>위험 구역 · 프로젝트 삭제</span>
                      </div>
                      <p className="text-xs text-[#6e6e73]">
                        프로젝트를 영구 삭제하면 포함된 모든 업무(보관함 포함), 댓글, 첨부파일, 레인·라벨·모듈·사이클 설정이 함께 삭제되며 복구할 수 없습니다. (원 소유자 전용)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteConfirmKey('');
                        setDeleteProjectError('');
                        setShowDeleteProjectModal(true);
                      }}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-600 hover:text-white transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>프로젝트 삭제</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 업무 유형 관리 */}
              <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
                <div>
                  <h2 className="text-sm font-bold text-[#1d1d1f]">업무 유형 관리</h2>
                  <p className="mt-0.5 text-[11px] text-[#86868b]">
                    프로젝트에서 사용할 업무 유형을 추가·수정·삭제할 수 있습니다. (커스텀 유형 삭제 시 해당 업무는 기본 &lsquo;업무&rsquo; 유형으로 변경됩니다.)
                  </p>
                </div>

                {isOwner && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newKindName.trim()) return;
                      const created = await deskApi.createKind(project.id, {
                        name: newKindName.trim(),
                        color: newKindColor,
                      });
                      setKinds((prev) => [...prev, created]);
                      setNewKindName('');
                    }}
                    className="flex flex-wrap items-center gap-2 text-xs"
                  >
                    <ColorPickerPopover
                      value={newKindColor}
                      onChange={setNewKindColor}
                    />
                    <input
                      type="text"
                      value={newKindName}
                      onChange={(e) => setNewKindName(e.target.value)}
                      placeholder="새 업무 유형 이름 (예: 디자인, QA, 긴급대응)"
                      className="flex-1 min-w-[200px] rounded-lg border border-black/[0.1] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0071e3] px-3.5 py-2 font-semibold text-white hover:bg-[#0062c4]"
                    >
                      유형 추가
                    </button>
                  </form>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {kinds.map((k) => (
                    <div
                      key={k.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-black/[0.08] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {isOwner ? (
                          <ColorPickerPopover
                            value={k.color}
                            onChange={async (nextColor) => {
                              const updated = await deskApi.updateKind(k.id, { color: nextColor });
                              setKinds((prev) =>
                                prev.map((x) => (x.id === updated.id ? updated : x)),
                              );
                            }}
                          />
                        ) : (
                          <span
                            className="h-3 w-3 rounded-full shrink-0"
                            style={{ backgroundColor: k.color }}
                          />
                        )}
                        {isOwner ? (
                          <input
                            type="text"
                            defaultValue={k.name}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            onBlur={async (e) => {
                              const nextName = e.target.value.trim();
                              if (nextName && nextName !== k.name) {
                                const updated = await deskApi.updateKind(k.id, { name: nextName });
                                setKinds((prev) =>
                                  prev.map((x) => (x.id === updated.id ? updated : x)),
                                );
                              }
                            }}
                            className="w-full bg-transparent font-semibold text-[#1d1d1f] focus:bg-[#f5f5f7] focus:outline-none rounded px-1.5 py-1"
                          />
                        ) : (
                          <span className="font-semibold text-[#1d1d1f] truncate">{k.name}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {k.isDefault ? (
                          <span className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[10px] font-medium text-[#86868b]">
                            기본
                          </span>
                        ) : (
                          isOwner && (
                            <button
                              type="button"
                              onClick={async () => {
                                await deskApi.deleteKind(k.id);
                                setKinds((prev) => prev.filter((x) => x.id !== k.id));
                                loadSpace();
                              }}
                              className="rounded p-1 text-[#86868b] hover:text-red-600"
                              title="유형 삭제"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 모듈(에픽) 관리 */}
              <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
                <h2 className="text-sm font-bold text-[#1d1d1f]">모듈(에픽) 관리</h2>
                {canWrite && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newModName.trim()) return;
                      const created = await deskApi.createModule(project.id, {
                        name: newModName.trim(),
                      });
                      setModules((prev) => [...prev, created]);
                      setNewModName('');
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={newModName}
                      onChange={(e) => setNewModName(e.target.value)}
                      placeholder="새 모듈(에픽) 이름 입력..."
                      className="flex-1 rounded-lg border border-black/[0.1] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      모듈 추가
                    </button>
                  </form>
                )}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {modules.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-lg border border-black/[0.08] p-3"
                    >
                      <div className="text-xs font-bold text-[#1d1d1f]">{m.name}</div>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deskApi.deleteModule(m.id);
                            setModules((prev) => prev.filter((x) => x.id !== m.id));
                          }}
                          className="rounded p-1 text-[#86868b] hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* 라벨 관리 */}
              <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
                <h2 className="text-sm font-bold text-[#1d1d1f]">라벨 관리</h2>
                {canWrite && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newLabelName.trim()) return;
                      const created = await deskApi.createLabel(project.id, {
                        name: newLabelName.trim(),
                        color: newLabelColor,
                      });
                      setLabels((prev) => [...prev, created]);
                      setNewLabelName('');
                    }}
                    className="flex gap-2 items-center"
                  >
                    <ColorPickerPopover
                      value={newLabelColor}
                      onChange={setNewLabelColor}
                    />
                    <input
                      type="text"
                      value={newLabelName}
                      onChange={(e) => setNewLabelName(e.target.value)}
                      placeholder="새 라벨 이름 (예: 긴급, 프론트엔드)"
                      className="flex-1 rounded-lg border border-black/[0.1] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      라벨 추가
                    </button>
                  </form>
                )}
                <div className="flex flex-wrap gap-2">
                  {labels.map((l) => (
                    <span
                      key={l.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-[#f5f5f7] px-3 py-1 text-xs font-medium text-[#1d1d1f]"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: l.color }}
                      />
                      {l.name}
                      {canWrite && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deskApi.deleteLabel(l.id);
                            setLabels((prev) => prev.filter((x) => x.id !== l.id));
                          }}
                          className="ml-1 text-[#86868b] hover:text-red-600"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              </div>

              {/* 우측 컬럼: 멤버 및 권한 관리 + 사이클(스프린트) 관리 */}
              <div className="space-y-5">
                <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
                  <h2 className="text-sm font-bold text-[#1d1d1f]">멤버 및 권한 관리</h2>
                  {isOwner && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!inviteUserId) return;
                        await deskApi.upsertMember(project.id, {
                          userId: inviteUserId,
                          role: inviteRole,
                        });
                        const list = await deskApi.listMembers(project.id);
                        setMembers(list);
                        setInviteUserId('');
                        setInviteQuery('');
                      }}
                      className="flex gap-2 text-xs"
                    >
                      <div className="relative flex-1">
                        <input
                          type="text"
                          value={inviteQuery}
                          onFocus={() => setInviteFocused(true)}
                          onBlur={() => setTimeout(() => setInviteFocused(false), 150)}
                          onChange={(e) => {
                            setInviteQuery(e.target.value);
                            setInviteUserId('');
                            setInviteFocused(true);
                          }}
                          placeholder="이름 또는 이메일 검색 후 선택"
                          className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 pr-8 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/15"
                        />
                        {inviteSearching && (
                          <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0071e3]" />
                        )}
                        {inviteFocused &&
                          inviteQuery.trim().length > 0 &&
                          !inviteUserId &&
                          (() => {
                            const q = inviteQuery.trim().toLowerCase();
                            const memberIds = new Set(members.map((m) => m.userId));
                            const merged = new Map<string, { id: string; name: string; email: string }>();
                            for (const u of [...inviteRemoteCandidates, ...users]) {
                              if (merged.has(u.id)) continue;
                              if (memberIds.has(u.id)) continue;
                              if (
                                !u.name.toLowerCase().includes(q) &&
                                !u.email.toLowerCase().includes(q)
                              ) {
                                continue;
                              }
                              merged.set(u.id, { id: u.id, name: u.name, email: u.email });
                            }
                            const candidates = Array.from(merged.values()).slice(0, 8);
                            if (inviteSearching && candidates.length === 0) {
                              return (
                                <div className="absolute left-0 right-0 top-full z-30 mt-1 flex items-center justify-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-xs text-[#86868b] shadow-lg">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
                                  <span>임직원 조회 중...</span>
                                </div>
                              );
                            }
                            if (candidates.length === 0) {
                              return (
                                <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-xs text-[#86868b] shadow-lg">
                                  일치하는 임직원이 없습니다.
                                </div>
                              );
                            }
                            return (
                              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-black/[0.1] bg-white p-1 shadow-lg">
                                {inviteSearching && (
                                  <div className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] text-[#86868b]">
                                    <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                                    <span>임직원 조회 중...</span>
                                  </div>
                                )}
                                {candidates.map((u) => (
                                  <button
                                    key={u.id}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setInviteUserId(u.id);
                                      setInviteQuery(`${u.name} (${u.email})`);
                                      setInviteFocused(false);
                                    }}
                                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[#f5f5f7] transition"
                                  >
                                    <span className="font-semibold text-[#1d1d1f]">{u.name}</span>
                                    <span className="text-[11px] text-[#86868b]">{u.email}</span>
                                  </button>
                                ))}
                              </div>
                            );
                          })()}
                      </div>
                      <SelectDropdown
                        size="sm"
                        value={inviteRole}
                        onChange={(v) => setInviteRole(v as 'owner' | 'member' | 'viewer')}
                        options={[
                          { value: 'member', label: '멤버' },
                          { value: 'viewer', label: '뷰어' },
                          { value: 'owner', label: '소유자' },
                        ]}
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-[#0071e3] px-3 py-2 font-semibold text-white"
                      >
                        추가
                      </button>
                    </form>
                  )}

                  <div className="space-y-2">
                    {members.map((m) => {
                      const isOriginalOwner = m.userId === project.ownerId;
                      const isSelf = m.userId === currentUser?.id;
                      const canManageMember = isOwner && !isOriginalOwner && !isSelf;
                      return (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-black/[0.06] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[#1d1d1f]">
                              {m.userName || m.userId}
                            </span>
                            {isOriginalOwner && (
                              <span className="ml-1.5 rounded bg-[#0071e3]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0071e3]">
                                원 소유자
                              </span>
                            )}
                            <span className="ml-2 text-[#86868b]">{m.userEmail}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {canManageMember ? (
                              <>
                                <SelectDropdown
                                  size="sm"
                                  value={m.role}
                                  onChange={async (nextRole) => {
                                    if (nextRole === m.role) return;
                                    try {
                                      await deskApi.upsertMember(project.id, {
                                        userId: m.userId,
                                        role: nextRole as 'owner' | 'member' | 'viewer',
                                      });
                                      const list = await deskApi.listMembers(project.id);
                                      setMembers(list);
                                    } catch (err) {
                                      alert(
                                        err instanceof Error
                                          ? err.message
                                          : '권한 변경에 실패했습니다.',
                                      );
                                    }
                                  }}
                                  options={[
                                    { value: 'member', label: '멤버' },
                                    { value: 'viewer', label: '뷰어' },
                                    { value: 'owner', label: '소유자' },
                                  ]}
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (
                                      !confirm(
                                        `${m.userName || m.userEmail || '해당 사용자'}님을 프로젝트 멤버에서 제거하시겠습니까?\n이 프로젝트 업무의 담당자 배정도 함께 해제됩니다.`,
                                      )
                                    ) {
                                      return;
                                    }
                                    try {
                                      await deskApi.deleteMember(project.id, m.userId);
                                      const [list, taskList] = await Promise.all([
                                        deskApi.listMembers(project.id),
                                        deskApi.listTasks(project.id, false),
                                      ]);
                                      setMembers(list);
                                      setTasks(taskList);
                                      setSelectedTask((prev) =>
                                        prev ? taskList.find((t) => t.id === prev.id) || null : null,
                                      );
                                    } catch (err) {
                                      alert(
                                        err instanceof Error
                                          ? err.message
                                          : '멤버 제거에 실패했습니다.',
                                      );
                                    }
                                  }}
                                  title="멤버 제거"
                                  aria-label="멤버 제거"
                                  className="rounded-lg p-1.5 text-[#86868b] hover:bg-red-50 hover:text-red-600 transition"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : (
                              <span className="rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-medium text-[#424245]">
                                {m.role === 'owner'
                                  ? '소유자'
                                  : m.role === 'member'
                                    ? '멤버'
                                    : '뷰어'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 사이클(스프린트) 관리 */}
                <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
                  <h2 className="text-sm font-bold text-[#1d1d1f]">사이클(스프린트) 관리</h2>
                {canWrite && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newCycleName.trim() || !newCycleStart || !newCycleEnd) return;
                      const created = await deskApi.createCycle(project.id, {
                        name: newCycleName.trim(),
                        startDate: newCycleStart,
                        endDate: newCycleEnd,
                      });
                      setCycles((prev) => [created, ...prev]);
                      setNewCycleName('');
                    }}
                    className="flex flex-wrap gap-2"
                  >
                    <input
                      type="text"
                      value={newCycleName}
                      onChange={(e) => setNewCycleName(e.target.value)}
                      placeholder="사이클명 (예: 2026-12 1주차)"
                      className="flex-1 min-w-[180px] rounded-lg border border-black/[0.1] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                    <div className="w-36">
                      <DatePicker
                        size="sm"
                        value={newCycleStart}
                        placeholder="시작일"
                        onChange={setNewCycleStart}
                      />
                    </div>
                    <div className="w-36">
                      <DatePicker
                        size="sm"
                        value={newCycleEnd}
                        placeholder="종료일"
                        onChange={setNewCycleEnd}
                      />
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      사이클 추가
                    </button>
                  </form>
                )}
                <div className="space-y-2">
                  {cycles.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-lg border border-black/[0.08] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#1d1d1f]">{c.name}</span>
                        <span className="ml-3 text-[#86868b]">
                          {c.startDate} ~ {c.endDate}
                        </span>
                      </div>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deskApi.deleteCycle(c.id);
                            setCycles((prev) => prev.filter((x) => x.id !== c.id));
                          }}
                          className="rounded p-1 text-[#86868b] hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 모바일/태블릿 및 개요 탭용 오버레이 드로어 */}
      {(activeTab === 'board' || activeTab === 'list' || activeTab === 'overview') && selectedTask && (
        <div
          className={
            activeTab === 'overview'
              ? ''
              : activeTab === 'board'
                ? 'lg:hidden'
                : 'md:hidden'
          }
        >
          <TaskDetailDrawer
            mode="drawer"
            task={selectedTask}
            projectKey={project.projectKey}
            lanes={lanes}
            modules={modules}
            cycles={cycles}
            labels={labels}
            kinds={kinds}
            users={users}
            assignableUserIds={assignableUserIds}
            isPinned={pins.some((p) => p.kind === 'task' && p.itemId === selectedTask.id)}
            onTogglePin={handleTogglePin}
            canWrite={canWrite}
            onClose={() => setSelectedTask(null)}
            onUpdated={(updated) => {
              setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
              if (activeTab === 'board' && updated.laneId !== selectedTask.laneId) {
                setSelectedTask(null);
              } else {
                setSelectedTask(updated);
              }
            }}
            onArchived={(taskId) => {
              setTasks((prev) => prev.filter((t) => t.id !== taskId));
              setSelectedTask(null);
            }}
          />
        </div>
      )}

      {activeTab === 'archive' && selectedArchivedTask && (
        <div className="md:hidden">
          <TaskDetailDrawer
            mode="drawer"
            task={selectedArchivedTask}
            projectKey={project.projectKey}
            lanes={lanes}
            modules={modules}
            cycles={cycles}
            labels={labels}
            kinds={kinds}
            users={users}
            canWrite={canWrite}
            onClose={() => setSelectedArchivedTask(null)}
            onUpdated={() => {}}
            onArchived={(taskId) => {
              setArchivedTasks((prev) => prev.filter((x) => x.id !== taskId));
              setSelectedArchivedTask(null);
              loadSpace();
            }}
          />
        </div>
      )}
      {showDeleteProjectModal && isOriginalOwner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs px-4"
          onClick={() => {
            if (!deletingProject) setShowDeleteProjectModal(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-600">
                <AlertTriangle className="h-4 w-4" />
                <h2 className="text-base font-bold">프로젝트 영구 삭제</h2>
              </div>
              <button
                type="button"
                disabled={deletingProject}
                onClick={() => setShowDeleteProjectModal(false)}
                className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-[#424245]">
              <p>
                <span className="font-bold text-[#1d1d1f]">{project.name}</span>{' '}
                <span className="rounded bg-[#f5f5f7] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#1d1d1f]">
                  {project.projectKey}
                </span>{' '}
                프로젝트를 영구 삭제합니다.
              </p>
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[11px] text-red-700 leading-relaxed">
                현재 활성 업무 <strong>{tasks.length}건</strong>을 포함해 보관함 업무, 댓글, 첨부파일,
                변경 이력이 모두 삭제되며 되돌릴 수 없습니다.
              </div>

              {deleteProjectError && (
                <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                  {deleteProjectError}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-[#1d1d1f]">
                  삭제를 확인하려면 프로젝트 키{' '}
                  <span className="font-mono text-red-600">{project.projectKey}</span>를 입력하세요
                </label>
                <input
                  type="text"
                  value={deleteConfirmKey}
                  onChange={(e) => setDeleteConfirmKey(e.target.value)}
                  placeholder={project.projectKey}
                  disabled={deletingProject}
                  className="w-full rounded-lg border border-black/[0.15] px-3 py-2 font-mono text-xs uppercase focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingProject}
                onClick={() => setShowDeleteProjectModal(false)}
                className="rounded-lg border border-black/[0.1] px-3.5 py-2 text-xs font-medium text-[#424245] hover:bg-black/[0.04] disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={
                  deletingProject ||
                  deleteConfirmKey.trim().toUpperCase() !== project.projectKey.toUpperCase()
                }
                onClick={async () => {
                  setDeleteProjectError('');
                  setDeletingProject(true);
                  try {
                    await deskApi.deleteProject(project.id);
                    setShowDeleteProjectModal(false);
                    window.dispatchEvent(new Event('desk:refresh-projects'));
                    router.replace('/kanban');
                  } catch (err) {
                    setDeleteProjectError(
                      err instanceof Error ? err.message : '프로젝트 삭제에 실패했습니다.',
                    );
                  } finally {
                    setDeletingProject(false);
                  }
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-40 transition"
              >
                {deletingProject ? '삭제 중...' : '영구 삭제'}
              </button>
            </div>
          </div>
        </div>
      )}

      <AttachmentPreviewModal
        target={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
