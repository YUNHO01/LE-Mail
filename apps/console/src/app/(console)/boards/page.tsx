'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Flag,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdminBoardDto,
  BoardPermissionDto,
  BoardReportDto,
  BoardType,
  CreateBoardDto,
  DepartmentDto,
} from '@lemail/shared-types';
import { adminBoardsApi, fetchApi, orgApi, type DepartmentTreeNodeDto } from '@/lib/api';
import { PageHeader } from '@/components/common/PageHeader';
import { SelectDropdown } from '@/components/common/SelectDropdown';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import { ColorPickerPopover } from '@/components/common/ColorPickerPopover';
import { BoardFormModal } from '@/components/boards/BoardFormModal';
import {
  BoardPermissionPanel,
  type SimpleUserItem,
} from '@/components/boards/BoardPermissionPanel';

const BOARD_TYPE_LABELS: Record<BoardType, string> = {
  notice: '공지',
  general: '일반',
  qna: 'Q&A',
  anonymous: '익명',
};

const COLOR_PRESETS = [
  '#0071e3',
  '#e11d48',
  '#10b981',
  '#8b5cf6',
  '#d97706',
  '#0ea5e9',
  '#64748b',
];

export default function ConsoleBoardsPage() {
  const [boards, setBoards] = useState<AdminBoardDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [departmentTree, setDepartmentTree] = useState<DepartmentTreeNodeDto[]>([]);
  const [users, setUsers] = useState<SimpleUserItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'settings' | 'permissions' | 'reports'>('settings');
  const [reports, setReports] = useState<BoardReportDto[]>([]);
  const [reportFilter, setReportFilter] = useState<string>('pending');
  const [showArchived, setShowArchived] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // 선택된 게시판 편집 폼 상태
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editType, setEditType] = useState<BoardType>('general');
  const [editColor, setEditColor] = useState('#0071e3');
  const [editPrefixes, setEditPrefixes] = useState<string[]>([]);
  const [prefixInput, setPrefixInput] = useState('');
  const [editAllowComments, setEditAllowComments] = useState(true);
  const [editAllowReactions, setEditAllowReactions] = useState(true);
  const [editAllowAttachments, setEditAllowAttachments] = useState(true);
  const [editMaxAttachmentSizeMb, setEditMaxAttachmentSizeMb] = useState(25);
  const [editAllowAnonymous, setEditAllowAnonymous] = useState(false);
  const [editRequireReadReceipt, setEditRequireReadReceipt] = useState(false);
  const [editAllowPin, setEditAllowPin] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [boardList, deptList, deptTreeList, userResp] = await Promise.all([
        adminBoardsApi.list(),
        orgApi.getDepartments().catch(() => [] as DepartmentDto[]),
        orgApi.getDepartmentTree().catch(() => [] as DepartmentTreeNodeDto[]),
        fetchApi<
          | {
              items?: Array<Record<string, unknown>>;
              data?: Array<Record<string, unknown>>;
              users?: Array<Record<string, unknown>>;
            }
          | Array<Record<string, unknown>>
        >('/users?limit=500').catch(() => []),
      ]);
      setBoards(boardList);
      setDepartments(deptList);
      setDepartmentTree(deptTreeList);

      const rawUsers = Array.isArray(userResp)
        ? userResp
        : Array.isArray(userResp.items)
          ? userResp.items
          : Array.isArray(userResp.data)
            ? userResp.data
            : Array.isArray(userResp.users)
              ? userResp.users
              : [];
      setUsers(
        rawUsers
          .filter((u) => typeof u.id === 'string' && typeof u.name === 'string')
          .map((u) => ({
            id: String(u.id),
            name: String(u.name),
            email: String(u.email || ''),
            departmentName:
              typeof u.departmentName === 'string'
                ? u.departmentName
                : (u.department as { name?: string } | undefined)?.name || null,
          })),
      );

      setSelectedId((prev) => {
        if (prev && boardList.some((b) => b.id === prev)) return prev;
        return boardList[0]?.id || null;
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '게시판 목록을 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const visibleBoards = useMemo(
    () => (showArchived ? boards : boards.filter((b) => !b.isArchived)),
    [boards, showArchived],
  );

  const selectedBoard = useMemo(
    () => boards.find((b) => b.id === selectedId) || null,
    [boards, selectedId],
  );

  useEffect(() => {
    if (!selectedBoard) return;
    setEditName(selectedBoard.name);
    setEditDescription(selectedBoard.description || '');
    setEditType(selectedBoard.boardType);
    setEditColor(selectedBoard.color || '#0071e3');
    setEditPrefixes(selectedBoard.prefixes || []);
    setPrefixInput('');
    setEditAllowComments(selectedBoard.allowComments);
    setEditAllowReactions(selectedBoard.allowReactions);
    setEditAllowAttachments(selectedBoard.allowAttachments);
    setEditMaxAttachmentSizeMb(selectedBoard.maxAttachmentSizeMb || 25);
    setEditAllowAnonymous(selectedBoard.allowAnonymous);
    setEditRequireReadReceipt(selectedBoard.requireReadReceipt);
    setEditAllowPin(selectedBoard.allowPin);
    setStatusMessage(null);
  }, [selectedBoard]);

  const loadReports = useCallback(async () => {
    if (!selectedBoard) return;
    const list = await adminBoardsApi
      .listReports({
        boardId: selectedBoard.id,
        status: reportFilter === 'all' ? undefined : reportFilter,
      })
      .catch(() => [] as BoardReportDto[]);
    setReports(list);
  }, [selectedBoard, reportFilter]);

  useEffect(() => {
    if (activeTab === 'reports') {
      void loadReports();
    }
  }, [activeTab, loadReports]);

  const handleResolveReport = async (
    reportId: string,
    action: 'blind' | 'restore' | 'dismiss',
  ) => {
    await adminBoardsApi.resolveReport(reportId, { action });
    await loadReports();
  };

  const handleCreate = async (dto: CreateBoardDto) => {
    const created = await adminBoardsApi.create(dto);
    setBoards((prev) => [...prev, created]);
    setSelectedId(created.id);
    setActiveTab('permissions');
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBoard) return;
    setSavingSettings(true);
    setStatusMessage(null);
    try {
      const updated = await adminBoardsApi.update(selectedBoard.id, {
        name: editName.trim(),
        description: editDescription.trim(),
        boardType: editType,
        color: editColor,
        prefixes: editPrefixes,
        allowComments: editAllowComments,
        allowReactions: editAllowReactions,
        allowAttachments: editAllowAttachments,
        maxAttachmentSizeMb: Math.max(1, Math.min(100, Number(editMaxAttachmentSizeMb) || 25)),
        allowAnonymous: editAllowAnonymous,
        requireReadReceipt: editRequireReadReceipt,
        allowPin: editAllowPin,
      });
      setBoards((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      setStatusMessage({ type: 'ok', text: '게시판 기본 설정이 저장되었습니다.' });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '설정 저장에 실패했습니다.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!selectedBoard) return;
    const updated = await adminBoardsApi.update(selectedBoard.id, {
      isArchived: !selectedBoard.isArchived,
    });
    setBoards((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  };

  const handleDelete = async () => {
    if (!selectedBoard) return;
    if (
      !window.confirm(
        `"${selectedBoard.name}" 게시판을 영구 삭제하시겠습니까?\n소속 게시글과 첨부파일이 모두 삭제됩니다.`,
      )
    ) {
      return;
    }
    await adminBoardsApi.delete(selectedBoard.id);
    setBoards((prev) => {
      const next = prev.filter((b) => b.id !== selectedBoard.id);
      setSelectedId(next[0]?.id || null);
      return next;
    });
  };

  const handleMoveOrder = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= visibleBoards.length) return;
    const reordered = [...visibleBoards];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const orderedIds = reordered.map((b) => b.id);
    await adminBoardsApi.reorder(orderedIds);
    await loadAll();
  };

  const handlePermissionsSaved = (updatedPermissions: BoardPermissionDto[]) => {
    if (!selectedBoard) return;
    setBoards((prev) =>
      prev.map((b) =>
        b.id === selectedBoard.id
          ? {
              ...b,
              permissions: updatedPermissions,
              permissionCount: updatedPermissions.length,
            }
          : b,
      ),
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="게시판 관리"
        icon={<ClipboardList className="h-6 w-6 text-[#0071e3]" />}
        subtitle="사내 게시판을 생성하고 전사·부서(하위 부서 포함)·개별 사용자 단위 접근 권한을 설정합니다."
        action={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0062c4]"
          >
            <Plus className="h-4 w-4" />
            새 게시판 생성
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-10 items-stretch">
        {/* 좌측 게시판 목록 (조직관리 DepartmentTreePanel과 동일한 30% + 2단 헤더 규격) */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[620px]">
          {/* 1단 헤더 (우측 카드 헤더와 동일한 h-12 규격) */}
          <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <ClipboardList className="h-4 w-4 text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900 truncate">게시판 목록</span>
              <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
                {visibleBoards.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              title="게시판 목록 새로고침"
              className="btn btn-sm btn-secondary p-1.5 text-slate-500 hover:text-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* 2단 필터 바 (우측 탭 바와 동일한 h-11 규격) */}
          <div className="h-11 px-3 border-b border-slate-100 bg-white flex items-center justify-end gap-2 text-[11px] shrink-0">
            <div className="flex items-center text-slate-600">
              <ToggleSwitch
                checked={showArchived}
                onChange={setShowArchived}
                label="보관 포함"
                showStatusText={false}
                size="sm"
                color="indigo"
              />
            </div>
          </div>

          {/* 목록 본문 */}
          <div className="flex-1 overflow-y-auto max-h-[580px]">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400">게시판 목록을 불러오는 중...</div>
            ) : visibleBoards.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <p>등록된 게시판이 없습니다.</p>
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="mt-2 text-xs font-semibold text-[#0071e3] hover:underline"
                >
                  + 첫 게시판 만들기
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {visibleBoards.map((board, idx) => {
                  const active = board.id === selectedId;
                  return (
                    <div
                      key={board.id}
                      onClick={() => setSelectedId(board.id)}
                      className={`group flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 transition ${
                        active
                          ? 'bg-sky-50/80 border-l-2 border-l-sky-600'
                          : 'hover:bg-slate-50 border-l-2 border-l-transparent'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: board.color || '#0071e3' }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`truncate text-xs ${
                                active ? 'font-bold text-slate-900' : 'font-medium text-slate-800'
                              }`}
                            >
                              {board.name}
                            </span>
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                              {BOARD_TYPE_LABELS[board.boardType]}
                            </span>
                            {board.isArchived && (
                              <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 border border-amber-200">
                                보관
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            게시글 {board.postCount} · 권한 {board.permissionCount}
                          </div>
                        </div>
                      </div>

                      <div
                        className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                          active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void handleMoveOrder(idx, -1)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none"
                          title="위로 이동"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === visibleBoards.length - 1}
                          onClick={() => void handleMoveOrder(idx, 1)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none"
                          title="아래로 이동"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 우측 상세 설정 / 권한 관리 (조직관리 우측 패널과 동일한 70% + 2단 헤더 규격) */}
        <div className="lg:col-span-7 min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[620px]">
          {!selectedBoard ? (
            <div className="flex flex-1 items-center justify-center p-10 text-xs text-slate-400">
              좌측에서 게시판을 선택하거나 새 게시판을 생성해 주세요.
            </div>
          ) : (
            <>
              {/* 1단 헤더 (h-12 규격) */}
              <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: selectedBoard.color || '#0071e3' }}
                  />
                  <span className="text-xs font-bold text-slate-900 truncate">{selectedBoard.name}</span>
                  <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                    {BOARD_TYPE_LABELS[selectedBoard.boardType]}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleArchive()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                  >
                    {selectedBoard.isArchived ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" />
                        보관 해제
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" />
                        보관
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    삭제
                  </button>
                </div>
              </div>

              {/* 2단 탭 바 (좌측 필터 바와 동일한 h-11 규격) */}
              <div className="h-11 px-4 border-b border-slate-100 bg-white flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    activeTab === 'settings'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  기본 설정
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('permissions')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    activeTab === 'permissions'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Shield className="h-3.5 w-3.5" />
                  접근 권한 ({selectedBoard.permissionCount})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('reports')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    activeTab === 'reports'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  신고·숨김 관리
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5">

              {activeTab === 'settings' && (
                <form onSubmit={handleSaveSettings} className="space-y-4">
                  {statusMessage && (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                        statusMessage.type === 'ok'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-rose-200 bg-rose-50 text-rose-700'
                      }`}
                    >
                      {statusMessage.text}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                        게시판 이름
                      </label>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        required
                        maxLength={100}
                        className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">유형</label>
                      <SelectDropdown
                        size="md"
                        fullWidth
                        value={editType}
                        onChange={(v) => setEditType(v as BoardType)}
                        options={[
                          { value: 'notice', label: '공지 게시판' },
                          { value: 'general', label: '일반/부서 게시판' },
                          { value: 'qna', label: 'Q&A 게시판' },
                          { value: 'anonymous', label: '익명 게시판' },
                        ]}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">설명</label>
                    <input
                      type="text"
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                      테마 색상
                    </label>
                    <div className="flex items-center gap-2.5">
                      <ColorPickerPopover value={editColor} onChange={setEditColor} />
                      <span className="font-mono text-xs text-[#6e6e73]">{editColor}</span>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                      말머리 태그
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={prefixInput}
                        onChange={(e) => setPrefixInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const t = prefixInput.trim();
                            if (t && !editPrefixes.includes(t)) {
                              setEditPrefixes((prev) => [...prev, t]);
                              setPrefixInput('');
                            }
                          }
                        }}
                        placeholder="말머리 입력 후 Enter"
                        className="flex-1 rounded-xl border border-black/[0.12] px-3 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const t = prefixInput.trim();
                          if (t && !editPrefixes.includes(t)) {
                            setEditPrefixes((prev) => [...prev, t]);
                            setPrefixInput('');
                          }
                        }}
                        className="rounded-xl border border-black/[0.12] px-3 py-1.5 text-xs font-medium hover:bg-black/[0.04]"
                      >
                        추가
                      </button>
                    </div>
                    {editPrefixes.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {editPrefixes.map((p) => (
                          <span
                            key={p}
                            className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[11px] font-medium"
                          >
                            {p}
                            <button
                              type="button"
                              onClick={() =>
                                setEditPrefixes((prev) => prev.filter((item) => item !== p))
                              }
                              className="text-[#86868b] hover:text-rose-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-3.5 sm:grid-cols-3">
                    <ToggleSwitch
                      size="sm"
                      checked={editAllowComments}
                      onChange={setEditAllowComments}
                      label="댓글 허용"
                      showStatusText={false}
                    />
                    <ToggleSwitch
                      size="sm"
                      checked={editAllowReactions}
                      onChange={setEditAllowReactions}
                      label="반응 허용"
                      showStatusText={false}
                    />
                    <ToggleSwitch
                      size="sm"
                      checked={editAllowAttachments}
                      onChange={setEditAllowAttachments}
                      label="첨부파일 허용"
                      showStatusText={false}
                    />
                    <ToggleSwitch
                      size="sm"
                      checked={editAllowAnonymous}
                      onChange={setEditAllowAnonymous}
                      label="익명 작성 허용"
                      showStatusText={false}
                    />
                    <ToggleSwitch
                      size="sm"
                      checked={editRequireReadReceipt}
                      onChange={setEditRequireReadReceipt}
                      label="필독 확인 지원"
                      showStatusText={false}
                    />
                    <ToggleSwitch
                      size="sm"
                      checked={editAllowPin}
                      onChange={setEditAllowPin}
                      label="상단 고정 허용"
                      showStatusText={false}
                    />
                  </div>

                  {editAllowAttachments && (
                    <div className="rounded-xl border border-black/[0.08] bg-white p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-[#1d1d1f]">
                          첨부파일 최대 허용 용량 (파일당)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={editMaxAttachmentSizeMb}
                            onChange={(e) =>
                              setEditMaxAttachmentSizeMb(
                                Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                              )
                            }
                            className="w-20 rounded-lg border border-black/[0.12] px-2.5 py-1 text-right text-xs font-semibold text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                          />
                          <span className="text-xs font-medium text-[#6e6e73]">MB</span>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {[5, 10, 25, 50, 100].map((mb) => (
                          <button
                            key={mb}
                            type="button"
                            onClick={() => setEditMaxAttachmentSizeMb(mb)}
                            className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${
                              editMaxAttachmentSizeMb === mb
                                ? 'border-[#0071e3] bg-[#007aff]/10 text-[#0071e3] font-semibold'
                                : 'border-black/[0.1] text-[#6e6e73] hover:bg-black/[0.03]'
                            }`}
                          >
                            {mb}MB
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingSettings ? '저장 중...' : '기본 설정 저장'}
                    </button>
                  </div>
                </form>
              )}

              {activeTab === 'permissions' && (
                <BoardPermissionPanel
                  boardId={selectedBoard.id}
                  initialPermissions={selectedBoard.permissions || []}
                  departments={departments}
                  departmentTree={departmentTree}
                  users={users}
                  loadingUsers={loading}
                  onSaved={handlePermissionsSaved}
                />
              )}

              {activeTab === 'reports' && (
                <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      신고 내역 ({reports.length})
                    </span>
                    <div className="w-36">
                      <SelectDropdown
                        size="sm"
                        fullWidth
                        align="right"
                        value={reportFilter}
                        onChange={setReportFilter}
                        options={[
                          { value: 'pending', label: '검토 대기' },
                          { value: 'blinded', label: '블라인드 처리됨' },
                          { value: 'restored', label: '복구됨' },
                          { value: 'dismissed', label: '기각됨' },
                          { value: 'all', label: '전체' },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="flex-1 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                          <th className="px-4 py-3 whitespace-nowrap">상태</th>
                          <th className="px-4 py-3 whitespace-nowrap">대상 게시글</th>
                          <th className="px-4 py-3 whitespace-nowrap">신고 사유</th>
                          <th className="px-4 py-3 whitespace-nowrap">신고자</th>
                          <th className="px-4 py-3 whitespace-nowrap">신고 일시</th>
                          <th className="px-4 py-3 text-right whitespace-nowrap">관리</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {reports.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-slate-400">
                              해당 상태의 신고 내역이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          reports.map((rep) => {
                            const statusBadge =
                              rep.status === 'pending'
                                ? { label: '검토 대기', cls: 'border-amber-200 bg-amber-50 text-amber-700' }
                                : rep.status === 'blinded'
                                  ? { label: '블라인드', cls: 'border-rose-200 bg-rose-50 text-rose-700' }
                                  : rep.status === 'restored'
                                    ? { label: '복구됨', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' }
                                    : { label: '기각됨', cls: 'border-slate-200 bg-slate-100 text-slate-600' };

                            return (
                              <tr key={rep.id} className="hover:bg-slate-50/80 transition-colors duration-100">
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadge.cls}`}
                                  >
                                    {statusBadge.label}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5">
                                  <div className="font-semibold text-slate-900">
                                    {rep.postTitle || rep.postId}
                                  </div>
                                  {rep.commentId && (
                                    <div className="text-[11px] text-slate-400">댓글 신고</div>
                                  )}
                                </td>
                                <td className="px-4 py-2.5">
                                  <div className="font-medium text-slate-800">{rep.reason}</div>
                                  {rep.detail && (
                                    <div className="text-[11px] text-slate-500">{rep.detail}</div>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                                  {rep.reporterName || rep.reporterId}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                                  {new Date(rep.createdAt).toLocaleString('ko-KR')}
                                </td>
                                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    {rep.status !== 'blinded' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleResolveReport(rep.id, 'blind')}
                                        className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 transition"
                                      >
                                        블라인드
                                      </button>
                                    )}
                                    {rep.status === 'blinded' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleResolveReport(rep.id, 'restore')}
                                        className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 transition"
                                      >
                                        숨김 해제
                                      </button>
                                    )}
                                    {rep.status === 'pending' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleResolveReport(rep.id, 'dismiss')}
                                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition"
                                      >
                                        기각
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-auto shrink-0 px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      총 <span className="font-semibold text-slate-800">{reports.length}</span>건
                    </span>
                  </div>
                </div>
              )}
              </div>
            </>
          )}
        </div>
      </div>

      <BoardFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSubmit={handleCreate}
      />
    </div>
  );
}
