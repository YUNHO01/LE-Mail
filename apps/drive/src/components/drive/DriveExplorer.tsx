'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { DriveItem } from '@lemail/shared-types';
import { driveApi, type DriveBreadcrumb } from '../../lib/driveApi';
import {
  Folder,
  FileText,
  FileImage,
  FileVideo,
  FileAudio,
  FileCode,
  FileArchive,
  FolderPlus,
  Upload,
  LayoutGrid,
  List,
  ArrowUpDown,
  Star,
  MoreVertical,
  Download,
  Pencil,
  FolderInput,
  Copy,
  Share2,
  Trash2,
  RotateCcw,
  ChevronRight,
  Home,
  Check,
  RefreshCw,
} from 'lucide-react';

export interface DriveExplorerProps {
  onUploadFiles?: (files: FileList | File[], parentId: string | null, scope: 'MY' | 'TEAM') => void;
  onPreviewFile?: (item: DriveItem, allFiles: DriveItem[]) => void;
  onOpenShareModal?: (item: DriveItem) => void;
  refreshTrigger?: number;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ko-KR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function renderDriveItemIcon(item: DriveItem, sizeClass = 'h-5 w-5') {
  if (item.itemType === 'FOLDER') {
    return <Folder className={`${sizeClass} fill-[#0071e3]/15 text-[#0071e3]`} />;
  }
  const mime = (item.mimeType || '').toLowerCase();
  const name = item.name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/.test(name)) {
    return <FileImage className={`${sizeClass} text-pink-500`} />;
  }
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(name)) {
    return <FileVideo className={`${sizeClass} text-violet-500`} />;
  }
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/.test(name)) {
    return <FileAudio className={`${sizeClass} text-amber-500`} />;
  }
  if (/\.(zip|tar|gz|7z|rar)$/.test(name)) {
    return <FileArchive className={`${sizeClass} text-orange-500`} />;
  }
  if (/\.(ts|tsx|js|jsx|rs|py|json|md|html|css)$/.test(name)) {
    return <FileCode className={`${sizeClass} text-emerald-600`} />;
  }
  return <FileText className={`${sizeClass} text-slate-500`} />;
}

export const DriveExplorer: React.FC<DriveExplorerProps> = ({
  onUploadFiles,
  onPreviewFile,
  onOpenShareModal,
  refreshTrigger = 0,
}) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = (searchParams.get('view') || 'my') as
    | 'my'
    | 'team'
    | 'recent'
    | 'shared'
    | 'starred'
    | 'trash';
  const folderId = searchParams.get('folder') || null;
  const searchQuery = searchParams.get('q') || '';

  const scope: 'MY' | 'TEAM' = view === 'team' ? 'TEAM' : 'MY';

  const [items, setItems] = useState<DriveItem[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<DriveBreadcrumb[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'updatedAt'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Context menu
  const [menuState, setMenuState] = useState<{
    item: DriveItem;
    x: number;
    y: number;
  } | null>(null);

  // Modals
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<DriveItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [moveTarget, setMoveTarget] = useState<DriveItem | null>(null);
  const [moveFolders, setMoveFolders] = useState<DriveItem[]>([]);
  const [moveDestId, setMoveDestId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadItems = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      setSelectedIds([]);
      if (view === 'recent') {
        const res = await driveApi.listRecent();
        setItems(res);
        setBreadcrumbs([]);
      } else if (view === 'shared') {
        const res = await driveApi.listSharedWithMe();
        setItems(res);
        setBreadcrumbs([]);
      } else if (view === 'trash') {
        const res = await driveApi.listTrash();
        setItems(res);
        setBreadcrumbs([]);
      } else {
        const res = await driveApi.listItems({
          parentId: view === 'starred' || searchQuery ? null : folderId,
          scope,
          sortBy,
          sortDir,
          starredOnly: view === 'starred',
          q: searchQuery || undefined,
        });
        setItems(res.items);
        setBreadcrumbs(res.breadcrumbs);
      }
    } catch (err: any) {
      setError(err.message || '항목을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [view, folderId, searchQuery, scope, sortBy, sortDir]);

  useEffect(() => {
    loadItems();
  }, [loadItems, refreshTrigger]);

  useEffect(() => {
    const closeMenu = () => setMenuState(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  const navigateToFolder = (id: string | null) => {
    const base = view === 'team' ? 'team' : 'my';
    if (id) {
      router.push(`/?view=${base}&folder=${encodeURIComponent(id)}`);
    } else {
      router.push(`/?view=${base}`);
    }
  };

  const handleOpenItem = (item: DriveItem) => {
    if (item.itemType === 'FOLDER') {
      navigateToFolder(item.id);
    } else if (onPreviewFile) {
      const filesOnly = items.filter((i) => i.itemType === 'FILE');
      onPreviewFile(item, filesOnly);
    } else {
      window.open(`/api/drive/files/${item.id}/content`, '_blank', 'noopener,noreferrer');
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      await driveApi.createFolder(newFolderName.trim(), folderId, scope);
      setNewFolderOpen(false);
      setNewFolderName('');
      await loadItems();
    } catch (err: any) {
      alert(err.message || '폴더 생성 실패');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    try {
      await driveApi.renameItem(renameTarget.id, renameValue.trim());
      setRenameTarget(null);
      await loadItems();
    } catch (err: any) {
      alert(err.message || '이름 변경 실패');
    }
  };

  const openMoveModal = async (item: DriveItem) => {
    setMoveTarget(item);
    setMoveDestId(null);
    try {
      const res = await driveApi.listItems({ scope, itemType: 'FOLDER' });
      setMoveFolders(res.items.filter((f) => f.id !== item.id));
    } catch {
      setMoveFolders([]);
    }
  };

  const handleMoveSubmit = async () => {
    if (!moveTarget) return;
    try {
      await driveApi.moveItem(moveTarget.id, moveDestId);
      setMoveTarget(null);
      await loadItems();
    } catch (err: any) {
      alert(err.message || '이동 실패');
    }
  };

  const handleCopy = async (item: DriveItem) => {
    try {
      await driveApi.copyItem(item.id, item.parentId || null);
      window.dispatchEvent(new Event('drive:refresh-quota'));
      await loadItems();
    } catch (err: any) {
      alert(err.message || '복제 실패');
    }
  };

  const handleToggleStar = async (item: DriveItem) => {
    try {
      await driveApi.toggleStar(item.id);
      await loadItems();
    } catch (err: any) {
      alert(err.message || '즐겨찾기 변경 실패');
    }
  };

  const handleTrash = async (item: DriveItem) => {
    try {
      await driveApi.trashItem(item.id);
      await loadItems();
    } catch (err: any) {
      alert(err.message || '휴지통 이동 실패');
    }
  };

  const handleRestore = async (item: DriveItem) => {
    try {
      await driveApi.restoreItem(item.id);
      await loadItems();
    } catch (err: any) {
      alert(err.message || '복원 실패');
    }
  };

  const handlePermanentDelete = async (item: DriveItem) => {
    if (!confirm(`"${item.name}" 항목을 영구 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.`)) {
      return;
    }
    try {
      await driveApi.permanentDeleteItem(item.id);
      window.dispatchEvent(new Event('drive:refresh-quota'));
      await loadItems();
    } catch (err: any) {
      alert(err.message || '영구 삭제 실패');
    }
  };

  const handleEmptyTrash = async () => {
    if (!confirm('휴지통의 모든 항목을 영구 삭제하시겠습니까?')) return;
    try {
      await driveApi.emptyTrash();
      window.dispatchEvent(new Event('drive:refresh-quota'));
      await loadItems();
    } catch (err: any) {
      alert(err.message || '휴지통 비우기 실패');
    }
  };

  const handleBulkAction = async (action: 'trash' | 'restore' | 'delete') => {
    if (selectedIds.length === 0) return;
    if (action === 'delete' && !confirm(`선택한 ${selectedIds.length}개 항목을 영구 삭제하시겠습니까?`)) {
      return;
    }
    try {
      for (const id of selectedIds) {
        if (action === 'trash') await driveApi.trashItem(id);
        if (action === 'restore') await driveApi.restoreItem(id);
        if (action === 'delete') await driveApi.permanentDeleteItem(id);
      }
      if (action === 'delete') {
        window.dispatchEvent(new Event('drive:refresh-quota'));
      }
      await loadItems();
    } catch (err: any) {
      alert(err.message || '일괄 작업 중 오류가 발생했습니다.');
    }
  };

  const toggleSelect = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const viewTitleMap: Record<string, string> = {
    my: '내 드라이브',
    team: '팀 드라이브',
    recent: '최근 항목',
    shared: '공유된 항목',
    starred: '즐겨찾기',
    trash: '휴지통',
  };

  const canUploadHere = view === 'my' || view === 'team';

  return (
    <div
      className={`relative flex h-full flex-col ${isDragging ? 'bg-sky-50/60' : ''}`}
      onDragOver={(e) => {
        if (!canUploadHere) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        if (!canUploadHere) return;
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files?.length && onUploadFiles) {
          onUploadFiles(e.dataTransfer.files, folderId, scope);
        }
      }}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] px-6 py-3">
        <div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[#1d1d1f]">
          <button
            type="button"
            onClick={() => navigateToFolder(null)}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-black/[0.04]"
          >
            <Home className="h-4 w-4 text-[#0071e3]" />
            <span>{searchQuery ? `검색: "${searchQuery}"` : viewTitleMap[view]}</span>
          </button>
          {breadcrumbs.map((bc) => (
            <React.Fragment key={bc.id}>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#86868b]" />
              <button
                type="button"
                onClick={() => navigateToFolder(bc.id)}
                className="max-w-[160px] truncate rounded-lg px-2 py-1 hover:bg-black/[0.04]"
              >
                {bc.name}
              </button>
            </React.Fragment>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-xl border border-[#0071e3]/20 bg-[#0071e3]/10 px-3 py-1 text-xs font-medium text-[#0071e3]">
              <span>{selectedIds.length}개 선택</span>
              {view === 'trash' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleBulkAction('restore')}
                    className="rounded px-1.5 py-0.5 hover:bg-white/60"
                  >
                    복원
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkAction('delete')}
                    className="rounded px-1.5 py-0.5 text-rose-600 hover:bg-white/60"
                  >
                    영구 삭제
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleBulkAction('trash')}
                  className="rounded px-1.5 py-0.5 text-rose-600 hover:bg-white/60"
                >
                  휴지통
                </button>
              )}
            </div>
          )}

          {canUploadHere && (
            <>
              <button
                type="button"
                onClick={() => {
                  setNewFolderName('');
                  setNewFolderOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.03]"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>새 폴더</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>업로드</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length && onUploadFiles) {
                    onUploadFiles(e.target.files, folderId, scope);
                  }
                  e.target.value = '';
                }}
              />
            </>
          )}

          {view === 'trash' && items.length > 0 && (
            <button
              type="button"
              onClick={handleEmptyTrash}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>휴지통 비우기</span>
            </button>
          )}

          <div className="flex items-center gap-1 rounded-xl border border-black/[0.08] bg-[#f5f5f7] p-0.5 text-xs">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'name' | 'size' | 'updatedAt')}
              className="bg-transparent px-2 py-1 text-xs font-medium text-[#1d1d1f] outline-none"
            >
              <option value="name">이름순</option>
              <option value="size">크기순</option>
              <option value="updatedAt">수정일순</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              title="정렬 방향 전환"
              className="rounded-lg p-1 hover:bg-white"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-[#6e6e73]" />
            </button>
          </div>

          <div className="flex items-center rounded-xl border border-black/[0.08] bg-[#f5f5f7] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded-lg p-1.5 ${
                viewMode === 'grid' ? 'bg-white text-[#0071e3] shadow-xs' : 'text-[#6e6e73]'
              }`}
              title="격자 보기"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded-lg p-1.5 ${
                viewMode === 'list' ? 'bg-white text-[#0071e3] shadow-xs' : 'text-[#6e6e73]'
              }`}
              title="목록 보기"
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={loadItems}
            title="새로고침"
            className="rounded-xl border border-black/[0.08] bg-white p-1.5 text-[#6e6e73] hover:bg-black/[0.03]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#0071e3]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Explorer Area */}
      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0071e3] border-t-transparent" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-black/[0.1] bg-[#f5f5f7]/60 text-center">
            <Folder className="mb-3 h-10 w-10 text-[#86868b]/60" />
            <p className="text-sm font-medium text-[#1d1d1f]">항목이 없습니다</p>
            <p className="mt-1 text-xs text-[#86868b]">
              {canUploadHere
                ? '파일을 여기로 드래그하거나 상단 업로드 버튼을 눌러 시작하세요.'
                : '표시할 항목이 없습니다.'}
            </p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {items.map((item) => {
              const selected = selectedIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  onDoubleClick={() => handleOpenItem(item)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenuState({ item, x: e.clientX, y: e.clientY });
                  }}
                  className={`group relative flex cursor-pointer flex-col items-center rounded-2xl border p-4 text-center transition ${
                    selected
                      ? 'border-[#0071e3] bg-[#0071e3]/[0.06]'
                      : 'border-black/[0.06] bg-white hover:border-black/[0.14] hover:shadow-sm'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => toggleSelect(item.id, e)}
                    className={`absolute left-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full border transition ${
                      selected
                        ? 'border-[#0071e3] bg-[#0071e3] text-white'
                        : 'border-black/[0.15] bg-white/90 text-transparent opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Check className="h-3 w-3" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setMenuState({ item, x: rect.right, y: rect.bottom });
                    }}
                    className="absolute right-2 top-2 rounded-lg p-1 text-[#86868b] opacity-0 transition hover:bg-black/[0.06] group-hover:opacity-100"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>

                  <div className="my-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f5f5f7]">
                    {renderDriveItemIcon(item, 'h-8 w-8')}
                  </div>

                  <div className="flex w-full items-center justify-center gap-1">
                    {item.isStarred && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />}
                    <span className="truncate text-xs font-medium text-[#1d1d1f]" title={item.name}>
                      {item.name}
                    </span>
                  </div>
                  <span className="mt-1 text-[11px] text-[#86868b]">
                    {item.itemType === 'FOLDER' ? '폴더' : formatBytes(item.sizeBytes)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-black/[0.08] bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/[0.06] bg-[#f5f5f7]/70 text-xs font-semibold text-[#6e6e73]">
                <tr>
                  <th className="w-10 px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={items.length > 0 && selectedIds.length === items.length}
                      onChange={() =>
                        setSelectedIds(
                          selectedIds.length === items.length ? [] : items.map((i) => i.id),
                        )
                      }
                    />
                  </th>
                  <th className="px-4 py-2.5">이름</th>
                  <th className="px-4 py-2.5">크기</th>
                  <th className="px-4 py-2.5">수정일</th>
                  <th className="w-16 px-4 py-2.5 text-right">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05]">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    onDoubleClick={() => handleOpenItem(item)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenuState({ item, x: e.clientX, y: e.clientY });
                    }}
                    className="cursor-pointer hover:bg-[#f5f5f7]/60"
                  >
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(item.id)}
                        onChange={() => toggleSelect(item.id)}
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        {renderDriveItemIcon(item, 'h-4 w-4 shrink-0')}
                        <span className="font-medium text-[#1d1d1f]">{item.name}</span>
                        {item.isStarred && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#6e6e73]">
                      {item.itemType === 'FOLDER' ? '-' : formatBytes(item.sizeBytes)}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[#6e6e73]">
                      {formatDate(item.updatedAt)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setMenuState({ item, x: rect.right, y: rect.bottom });
                        }}
                        className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05]"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Context Menu */}
      {menuState && (
        <div
          style={{
            top: Math.min(menuState.y, typeof window !== 'undefined' ? window.innerHeight - 280 : menuState.y),
            left: Math.min(menuState.x, typeof window !== 'undefined' ? window.innerWidth - 200 : menuState.x),
          }}
          className="fixed z-50 w-48 rounded-2xl border border-black/[0.08] bg-white p-1.5 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          {view === 'trash' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  const it = menuState.item;
                  setMenuState(null);
                  handleRestore(it);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>복원</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const it = menuState.item;
                  setMenuState(null);
                  handlePermanentDelete(it);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>영구 삭제</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  const it = menuState.item;
                  setMenuState(null);
                  handleOpenItem(it);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
              >
                <Folder className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>{menuState.item.itemType === 'FOLDER' ? '열기' : '미리보기'}</span>
              </button>
              {menuState.item.itemType === 'FILE' && (
                <a
                  href={`/api/drive/files/${menuState.item.id}/download`}
                  onClick={() => setMenuState(null)}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
                >
                  <Download className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>다운로드</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  const it = menuState.item;
                  setMenuState(null);
                  setRenameTarget(it);
                  setRenameValue(it.name);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
              >
                <Pencil className="h-3.5 w-3.5 text-[#6e6e73]" />
                <span>이름 변경</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const it = menuState.item;
                  setMenuState(null);
                  openMoveModal(it);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
              >
                <FolderInput className="h-3.5 w-3.5 text-[#6e6e73]" />
                <span>이동</span>
              </button>
              {menuState.item.itemType === 'FILE' && (
                <button
                  type="button"
                  onClick={() => {
                    const it = menuState.item;
                    setMenuState(null);
                    handleCopy(it);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
                >
                  <Copy className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>복제</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const it = menuState.item;
                  setMenuState(null);
                  handleToggleStar(it);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
              >
                <Star className="h-3.5 w-3.5 text-amber-500" />
                <span>{menuState.item.isStarred ? '즐겨찾기 해제' : '즐겨찾기 추가'}</span>
              </button>
              {onOpenShareModal && (
                <button
                  type="button"
                  onClick={() => {
                    const it = menuState.item;
                    setMenuState(null);
                    onOpenShareModal(it);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>공유 설정</span>
                </button>
              )}
              <div className="my-1 border-t border-black/[0.06]" />
              <button
                type="button"
                onClick={() => {
                  const it = menuState.item;
                  setMenuState(null);
                  handleTrash(it);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>휴지통으로 이동</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* New Folder Modal */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <form
            onSubmit={handleCreateFolder}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 className="text-base font-semibold text-[#1d1d1f]">새 폴더 만들기</h2>
            <input
              autoFocus
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="폴더 이름"
              className="mt-4 w-full rounded-xl border border-black/[0.12] px-3 py-2 text-sm outline-none focus:border-[#0071e3]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="rounded-xl border border-black/[0.08] px-4 py-2 text-xs font-medium text-[#6e6e73]"
              >
                취소
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white"
              >
                생성
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <form
            onSubmit={handleRenameSubmit}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2 className="text-base font-semibold text-[#1d1d1f]">이름 변경</h2>
            <input
              autoFocus
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="mt-4 w-full rounded-xl border border-black/[0.12] px-3 py-2 text-sm outline-none focus:border-[#0071e3]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-xl border border-black/[0.08] px-4 py-2 text-xs font-medium text-[#6e6e73]"
              >
                취소
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white"
              >
                저장
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Modal */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-[#1d1d1f]">이동할 폴더 선택</h2>
            <p className="mt-1 text-xs text-[#6e6e73]">대상: {moveTarget.name}</p>
            <div className="mt-4 max-h-60 space-y-1 overflow-y-auto rounded-xl border border-black/[0.08] p-2">
              <button
                type="button"
                onClick={() => setMoveDestId(null)}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
                  moveDestId === null ? 'bg-[#0071e3]/12 text-[#0071e3]' : 'hover:bg-black/[0.04]'
                }`}
              >
                <Home className="h-3.5 w-3.5" />
                <span>루트 (최상위)</span>
              </button>
              {moveFolders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMoveDestId(f.id)}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
                    moveDestId === f.id ? 'bg-[#0071e3]/12 text-[#0071e3]' : 'hover:bg-black/[0.04]'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span className="truncate">{f.name}</span>
                </button>
              ))}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="rounded-xl border border-black/[0.08] px-4 py-2 text-xs font-medium text-[#6e6e73]"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleMoveSubmit}
                className="rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white"
              >
                여기로 이동
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
