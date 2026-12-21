'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { DriveItem } from '@lemail/shared-types';
import { driveApi, type DriveBreadcrumb } from '../../lib/driveApi';
import {
  Folder,
  File,
  FileText,
  FileSpreadsheet,
  Presentation,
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
  FolderOpen,
  Clock,
  Users,
  Check,
  RefreshCw,
  Search,
  Menu,
  X,
} from 'lucide-react';

export interface DriveExplorerProps {
  onUploadFiles?: (files: FileList | File[], parentId: string | null, scope: 'MY') => void;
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

function splitFileName(name: string, isFolder: boolean): { base: string; ext: string } {
  if (isFolder) return { base: name, ext: '' };
  const lastDot = name.lastIndexOf('.');
  if (lastDot <= 0 || lastDot >= name.length - 1) return { base: name, ext: '' };
  const ext = name.slice(lastDot);
  if (ext.length > 12) return { base: name, ext: '' };
  return { base: name.slice(0, lastDot), ext };
}

interface DriveItemVisual {
  bgClass: string;
  badgeText?: string;
  badgeClass?: string;
  renderIcon: (sizeClass: string) => React.ReactNode;
}

function getDriveItemVisual(item: DriveItem): DriveItemVisual {
  if (item.itemType === 'FOLDER') {
    return {
      bgClass: 'bg-[#0071e3]/10',
      renderIcon: (sizeClass) => (
        <Folder className={`${sizeClass} fill-[#0071e3]/15 text-[#0071e3]`} />
      ),
    };
  }

  const mime = (item.mimeType || '').toLowerCase();
  const name = item.name.toLowerCase();
  const { ext } = splitFileName(item.name, false);
  const rawExt = ext ? ext.slice(1).toUpperCase().slice(0, 5) : undefined;

  if (mime === 'application/pdf' || /\.pdf$/.test(name)) {
    return {
      bgClass: 'bg-rose-50',
      badgeText: 'PDF',
      badgeClass: 'bg-rose-600 text-white',
      renderIcon: (sizeClass) => <FileText className={`${sizeClass} text-rose-600`} />,
    };
  }
  if (
    mime.includes('wordprocessingml') ||
    mime === 'application/msword' ||
    /\.(docx?|odt|rtf)$/.test(name)
  ) {
    return {
      bgClass: 'bg-blue-50',
      badgeText: rawExt || 'DOC',
      badgeClass: 'bg-blue-600 text-white',
      renderIcon: (sizeClass) => <FileText className={`${sizeClass} text-blue-600`} />,
    };
  }
  if (
    mime.includes('spreadsheetml') ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'text/csv' ||
    /\.(xlsx?|csv|ods)$/.test(name)
  ) {
    return {
      bgClass: 'bg-emerald-50',
      badgeText: rawExt || 'XLS',
      badgeClass: 'bg-emerald-600 text-white',
      renderIcon: (sizeClass) => <FileSpreadsheet className={`${sizeClass} text-emerald-600`} />,
    };
  }
  if (
    mime.includes('presentationml') ||
    mime === 'application/vnd.ms-powerpoint' ||
    /\.(pptx?|odp|key)$/.test(name)
  ) {
    return {
      bgClass: 'bg-orange-50',
      badgeText: rawExt || 'PPT',
      badgeClass: 'bg-orange-600 text-white',
      renderIcon: (sizeClass) => <Presentation className={`${sizeClass} text-orange-600`} />,
    };
  }
  if (/\.(hwpx?)$/.test(name)) {
    return {
      bgClass: 'bg-sky-50',
      badgeText: rawExt || 'HWP',
      badgeClass: 'bg-sky-600 text-white',
      renderIcon: (sizeClass) => <FileText className={`${sizeClass} text-sky-600`} />,
    };
  }
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/.test(name)) {
    return {
      bgClass: 'bg-pink-50',
      badgeText: rawExt,
      badgeClass: 'bg-pink-500 text-white',
      renderIcon: (sizeClass) => <FileImage className={`${sizeClass} text-pink-500`} />,
    };
  }
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi)$/.test(name)) {
    return {
      bgClass: 'bg-violet-50',
      badgeText: rawExt,
      badgeClass: 'bg-violet-500 text-white',
      renderIcon: (sizeClass) => <FileVideo className={`${sizeClass} text-violet-500`} />,
    };
  }
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(name)) {
    return {
      bgClass: 'bg-amber-50',
      badgeText: rawExt,
      badgeClass: 'bg-amber-500 text-white',
      renderIcon: (sizeClass) => <FileAudio className={`${sizeClass} text-amber-500`} />,
    };
  }
  if (/\.(zip|tar|gz|7z|rar)$/.test(name)) {
    return {
      bgClass: 'bg-orange-50',
      badgeText: rawExt,
      badgeClass: 'bg-orange-500 text-white',
      renderIcon: (sizeClass) => <FileArchive className={`${sizeClass} text-orange-500`} />,
    };
  }
  if (/\.(ts|tsx|js|jsx|rs|py|json|md|html|css|yml|yaml|xml|sql)$/.test(name)) {
    return {
      bgClass: 'bg-teal-50',
      badgeText: rawExt,
      badgeClass: 'bg-teal-600 text-white',
      renderIcon: (sizeClass) => <FileCode className={`${sizeClass} text-teal-600`} />,
    };
  }
  if (mime.startsWith('text/') || /\.(txt|log)$/.test(name)) {
    return {
      bgClass: 'bg-slate-100',
      badgeText: rawExt || 'TXT',
      badgeClass: 'bg-slate-600 text-white',
      renderIcon: (sizeClass) => <FileText className={`${sizeClass} text-slate-600`} />,
    };
  }
  return {
    bgClass: 'bg-[#f5f5f7]',
    badgeText: rawExt,
    badgeClass: 'bg-slate-500 text-white',
    renderIcon: (sizeClass) => <File className={`${sizeClass} text-slate-500`} />,
  };
}

export function renderDriveItemIcon(item: DriveItem, sizeClass = 'h-5 w-5') {
  return getDriveItemVisual(item).renderIcon(sizeClass);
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
    | 'recent'
    | 'shared'
    | 'starred'
    | 'trash';
  const folderId = searchParams.get('folder') || null;
  const searchQuery = searchParams.get('q') || '';

  const scope = 'MY' as const;

  const [items, setItems] = useState<DriveItem[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<DriveBreadcrumb[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'updatedAt'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [queryInput, setQueryInput] = useState(searchQuery);

  useEffect(() => {
    setQueryInput(searchQuery);
  }, [searchQuery]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = queryInput.trim();
    if (trimmed) {
      router.push(`/?view=my&q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push('/?view=my');
    }
  };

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
    const onRefreshItems = () => {
      loadItems();
    };
    window.addEventListener('drive:refresh-items', onRefreshItems);
    return () => window.removeEventListener('drive:refresh-items', onRefreshItems);
  }, [loadItems]);

  useEffect(() => {
    const closeMenu = () => setMenuState(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  const navigateToFolder = (id: string | null) => {
    if (id) {
      router.push(`/?view=my&folder=${encodeURIComponent(id)}`);
    } else {
      router.push('/?view=my');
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
      window.dispatchEvent(new Event('drive:refresh-tree'));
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
      window.dispatchEvent(new Event('drive:refresh-tree'));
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
      window.dispatchEvent(new Event('drive:refresh-tree'));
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
      alert(err.message || '중요문서 항목 변경 실패');
    }
  };

  const handleTrash = async (item: DriveItem) => {
    try {
      await driveApi.trashItem(item.id);
      window.dispatchEvent(new Event('drive:refresh-tree'));
      await loadItems();
    } catch (err: any) {
      alert(err.message || '휴지통 이동 실패');
    }
  };

  const handleRestore = async (item: DriveItem) => {
    try {
      await driveApi.restoreItem(item.id);
      window.dispatchEvent(new Event('drive:refresh-tree'));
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
    recent: '최근 항목',
    shared: '공유된 항목',
    starred: '중요문서 항목',
    trash: '휴지통',
  };

  const viewIconMap: Record<string, React.ComponentType<{ className?: string }>> = {
    my: FolderOpen,
    recent: Clock,
    shared: Users,
    starred: Star,
    trash: Trash2,
  };
  const HeaderViewIcon = searchQuery ? Search : viewIconMap[view] || FolderOpen;

  const canUploadHere = view === 'my';

  return (
    <div
      className={`relative flex h-full flex-col ${isDragging ? 'bg-sky-50/60' : ''}`}
      onDragOver={(e) => {
        if (!canUploadHere || !e.dataTransfer.types.includes('Files')) return;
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
      <div className="sticky top-0 z-20 flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] bg-white/80 px-4 py-1.5 backdrop-blur-xl lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:px-6">
        <div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[#1d1d1f]">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('drive:toggle-sidebar'))}
            className="rounded-lg p-1.5 text-[#1d1d1f] hover:bg-black/[0.05] lg:hidden"
            aria-label="사이드바 열기"
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => navigateToFolder(null)}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-black/[0.04]"
          >
            <HeaderViewIcon className="h-4 w-4 shrink-0 text-[#0071e3]" />
            <span className="truncate">{searchQuery ? `검색: "${searchQuery}"` : viewTitleMap[view]}</span>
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

        <form onSubmit={handleSearch} className="relative order-3 w-full md:order-2 md:w-64 lg:order-none lg:w-72 xl:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
          <input
            type="search"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="파일 및 폴더 검색..."
            className="w-full rounded-xl border border-black/[0.08] bg-[#f5f5f7] py-1.5 pl-8 pr-3 text-xs text-[#1d1d1f] outline-none transition focus:border-[#0071e3] focus:bg-white focus:ring-2 focus:ring-[#0071e3]/15"
          />
        </form>

        <div className="order-2 flex flex-wrap items-center justify-end gap-1 lg:order-none">
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[#0071e3]">
              <span>{selectedIds.length}개 선택</span>
              {view === 'trash' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleBulkAction('restore')}
                    className="rounded px-1.5 py-0.5 hover:bg-black/[0.05]"
                  >
                    복원
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkAction('delete')}
                    className="rounded px-1.5 py-0.5 text-rose-600 hover:bg-black/[0.05]"
                  >
                    영구 삭제
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleBulkAction('trash')}
                  className="rounded px-1.5 py-0.5 text-rose-600 hover:bg-black/[0.05]"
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
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.05]"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>새 폴더</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#0071e3] transition hover:bg-black/[0.05]"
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
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50/70"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>휴지통 비우기</span>
            </button>
          )}

          <div className="flex items-center gap-0.5 text-xs">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'name' | 'size' | 'updatedAt')}
              className="cursor-pointer rounded-lg bg-transparent px-2 py-1.5 text-xs font-medium text-[#1d1d1f] outline-none transition hover:bg-black/[0.05]"
            >
              <option value="name">이름순</option>
              <option value="size">크기순</option>
              <option value="updatedAt">수정일순</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              title="정렬 방향 전환"
              className="rounded-lg p-1.5 text-[#6e6e73] transition hover:bg-black/[0.05]"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded-lg p-1.5 transition hover:bg-black/[0.05] ${
                viewMode === 'grid' ? 'text-[#0071e3]' : 'text-[#6e6e73]'
              }`}
              title="격자 보기"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded-lg p-1.5 transition hover:bg-black/[0.05] ${
                viewMode === 'list' ? 'text-[#0071e3]' : 'text-[#6e6e73]'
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
            className="rounded-lg p-1.5 text-[#6e6e73] transition hover:bg-black/[0.05]"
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
              const visual = getDriveItemVisual(item);
              const { base, ext } = splitFileName(item.name, item.itemType === 'FOLDER');
              return (
                <div
                  key={item.id}
                  draggable={view !== 'trash' && view !== 'shared'}
                  onDragStart={(e) => {
                    if (view === 'trash' || view === 'shared') return;
                    const dragIds = selectedIds.includes(item.id) ? selectedIds : [item.id];
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData(
                      'application/x-lemail-drive-items',
                      JSON.stringify({ ids: dragIds, scope }),
                    );
                    e.dataTransfer.setData('text/plain', item.name);
                  }}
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

                  <div
                    className={`relative my-3 flex h-14 w-14 items-center justify-center rounded-2xl ${visual.bgClass}`}
                  >
                    {visual.renderIcon('h-8 w-8')}
                    {visual.badgeText && (
                      <span
                        className={`absolute -bottom-1 -right-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold leading-none tracking-tight shadow-xs ${visual.badgeClass}`}
                      >
                        {visual.badgeText}
                      </span>
                    )}
                  </div>

                  <div
                    className="flex w-full min-w-0 items-center justify-center gap-1"
                    title={item.name}
                  >
                    {item.isStarred && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />}
                    <span className="flex max-w-full min-w-0 items-center text-xs font-medium text-[#1d1d1f]">
                      <span className="truncate">{base}</span>
                      {ext && <span className="shrink-0">{ext}</span>}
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
                    draggable={view !== 'trash' && view !== 'shared'}
                    onDragStart={(e) => {
                      if (view === 'trash' || view === 'shared') return;
                      const dragIds = selectedIds.includes(item.id) ? selectedIds : [item.id];
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData(
                        'application/x-lemail-drive-items',
                        JSON.stringify({ ids: dragIds, scope }),
                      );
                      e.dataTransfer.setData('text/plain', item.name);
                    }}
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
                <span>{menuState.item.isStarred ? '중요문서 항목 해제' : '중요문서 항목 추가'}</span>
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => setNewFolderOpen(false)}
        >
          <form
            onSubmit={handleCreateFolder}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0071e3]/10 text-[#0071e3]">
                  <FolderPlus className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#1d1d1f]">새 폴더 만들기</h2>
                  <p className="text-[11px] text-[#6e6e73]">현재 위치에 새로운 폴더를 생성합니다.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">
              <label className="mb-1.5 block text-xs font-medium text-[#6e6e73]">폴더 이름</label>
              <input
                autoFocus
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="폴더 이름을 입력하세요"
                className="h-9 w-full rounded-lg border border-black/[0.1] bg-white px-3 text-sm text-[#1d1d1f] outline-none transition focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-black/[0.06] bg-[#f5f5f7]/50 px-5 py-3">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] transition hover:bg-black/[0.05]"
              >
                취소
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
              >
                생성
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => setRenameTarget(null)}
        >
          <form
            onSubmit={handleRenameSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0071e3]/10 text-[#0071e3]">
                  <Pencil className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#1d1d1f]">이름 변경</h2>
                  <p className="truncate text-[11px] text-[#6e6e73]">{renameTarget.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">
              <label className="mb-1.5 block text-xs font-medium text-[#6e6e73]">새 이름</label>
              <input
                autoFocus
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="h-9 w-full rounded-lg border border-black/[0.1] bg-white px-3 text-sm text-[#1d1d1f] outline-none transition focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-black/[0.06] bg-[#f5f5f7]/50 px-5 py-3">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] transition hover:bg-black/[0.05]"
              >
                취소
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
              >
                저장
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Modal */}
      {moveTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => setMoveTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0071e3]/10 text-[#0071e3]">
                  <FolderInput className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#1d1d1f]">이동할 폴더 선택</h2>
                  <p className="truncate text-[11px] text-[#6e6e73]">대상: {moveTarget.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">
              <div className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-black/[0.08] bg-[#f5f5f7]/40 p-2">
                <button
                  type="button"
                  onClick={() => setMoveDestId(null)}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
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
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      moveDestId === f.id ? 'bg-[#0071e3]/12 text-[#0071e3]' : 'hover:bg-black/[0.04]'
                    }`}
                  >
                    <Folder className="h-3.5 w-3.5 text-[#0071e3]" />
                    <span className="truncate">{f.name}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-black/[0.06] bg-[#f5f5f7]/50 px-5 py-3">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] transition hover:bg-black/[0.05]"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleMoveSubmit}
                className="rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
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
