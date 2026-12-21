'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  FolderOpen,
  Folder,
  FolderPlus,
  Clock,
  Users,
  Star,
  Trash2,
  RefreshCw,
  LogOut,
  Mail,
  Kanban,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { driveApi } from '../../lib/driveApi';
import type { DriveItem, UserDriveQuotaSummary } from '@lemail/shared-types';

const DEFAULT_WEBMAIL_URL = (process.env.NEXT_PUBLIC_WEBMAIL_URL || 'http://localhost:9000').replace(/\/$/, '');
const DEFAULT_DESK_URL = (process.env.NEXT_PUBLIC_DESK_URL || 'http://localhost:9500').replace(/\/$/, '');

interface DriveSidebarProps {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export const DriveSidebar: React.FC<DriveSidebarProps> = ({
  sidebarOpen,
  setSidebarOpen,
}) => {
  const { user, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentView = searchParams.get('view') || 'my';
  const currentFolderId = searchParams.get('folder') || null;

  const [quota, setQuota] = useState<UserDriveQuotaSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [webmailUrl, setWebmailUrl] = useState<string>(DEFAULT_WEBMAIL_URL);
  const [deskUrl, setDeskUrl] = useState<string>(DEFAULT_DESK_URL);

  useEffect(() => {
    if (!user?.id) {
      setWebmailUrl(DEFAULT_WEBMAIL_URL);
      setDeskUrl(DEFAULT_DESK_URL);
      return;
    }
    let cancelled = false;
    const syncServiceLinks = () => {
      driveApi
        .getServiceLinks()
        .then((res) => {
          if (!cancelled && res) {
            setWebmailUrl(res.webmailUrl ? res.webmailUrl.replace(/\/$/, '') : DEFAULT_WEBMAIL_URL);
            setDeskUrl(res.deskUrl ? res.deskUrl.replace(/\/$/, '') : DEFAULT_DESK_URL);
          }
        })
        .catch(() => {
          // 설정 조회 실패 시 기본값 유지
        });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncServiceLinks();
      }
    };

    syncServiceLinks();
    window.addEventListener('focus', syncServiceLinks);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', syncServiceLinks);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user?.id]);

  // Create folder modal state from sidebar tree
  const [mounted, setMounted] = useState(false);
  const [createTarget, setCreateTarget] = useState<{
    parentId: string | null;
    parentName: string;
  } | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Folder tree state for MY & TEAM drives
  const [foldersByParent, setFoldersByParent] = useState<Record<string, DriveItem[]>>({});
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({
    'root:MY': true,
  });
  const [loadingKeys, setLoadingKeys] = useState<Record<string, boolean>>({});
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  const handleDropMove = async (e: React.DragEvent, targetParentId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(null);
    const raw = e.dataTransfer.getData('application/x-lemail-drive-items');
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as { ids?: string[] };
      const ids = Array.isArray(parsed.ids) ? parsed.ids : [];
      if (ids.length === 0) return;

      const validIds = ids.filter((id) => id !== targetParentId);
      if (validIds.length === 0) return;

      for (const id of validIds) {
        await driveApi.moveItem(id, targetParentId);
      }
      window.dispatchEvent(new Event('drive:refresh-tree'));
      window.dispatchEvent(new Event('drive:refresh-items'));
    } catch (err: any) {
      alert(err?.message || '이동 실패');
    }
  };

  const loadFolderChildren = useCallback(async (parentId: string | null) => {
    const cacheKey = parentId ?? 'root';
    setLoadingKeys((prev) => ({ ...prev, [cacheKey]: true }));
    try {
      const res = await driveApi.listItems({
        parentId,
        scope: 'MY',
        itemType: 'FOLDER',
        sortBy: 'name',
        sortDir: 'asc',
      });
      setFoldersByParent((prev) => ({ ...prev, [cacheKey]: res.items }));
    } catch {
      // ignore
    } finally {
      setLoadingKeys((prev) => ({ ...prev, [cacheKey]: false }));
    }
  }, []);

  useEffect(() => {
    loadFolderChildren(null);
  }, [loadFolderChildren]);

  useEffect(() => {
    if (currentView === 'my') {
      setExpandedKeys((prev) => (prev['root:MY'] ? prev : { ...prev, 'root:MY': true }));
    }
  }, [currentView]);

  useEffect(() => {
    const handleRefreshTree = () => {
      loadFolderChildren(null);
      Object.entries(expandedKeys).forEach(([key, isOpen]) => {
        if (!isOpen) return;
        if (key.startsWith('folder:')) {
          loadFolderChildren(key.slice('folder:'.length));
        }
      });
    };
    window.addEventListener('drive:refresh-tree', handleRefreshTree);
    return () => window.removeEventListener('drive:refresh-tree', handleRefreshTree);
  }, [expandedKeys, loadFolderChildren]);

  const toggleRootExpand = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const key = 'root:MY';
    const nextOpen = !expandedKeys[key];
    setExpandedKeys((prev) => ({ ...prev, [key]: nextOpen }));
    if (nextOpen && !foldersByParent['root']) {
      loadFolderChildren(null);
    }
  };

  const toggleFolderExpand = (folderId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const key = `folder:${folderId}`;
    const nextOpen = !expandedKeys[key];
    setExpandedKeys((prev) => ({ ...prev, [key]: nextOpen }));
    if (nextOpen && !foldersByParent[folderId]) {
      loadFolderChildren(folderId);
    }
  };

  const openCreateModal = (
    parentId: string | null,
    parentName: string,
    e: React.MouseEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setNewFolderName('');
    setCreateTarget({ parentId, parentName });
  };

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTarget || !newFolderName.trim()) return;
    try {
      setCreatingFolder(true);
      await driveApi.createFolder(newFolderName.trim(), createTarget.parentId, 'MY');
      const parentId = createTarget.parentId;
      setCreateTarget(null);
      setNewFolderName('');
      if (parentId) {
        setExpandedKeys((prev) => ({ ...prev, 'root:MY': true, [`folder:${parentId}`]: true }));
        await loadFolderChildren(parentId);
      } else {
        setExpandedKeys((prev) => ({ ...prev, 'root:MY': true }));
        await loadFolderChildren(null);
      }
      window.dispatchEvent(new Event('drive:refresh-items'));
    } catch (err: any) {
      alert(err?.message || '폴더 생성 실패');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleDeleteFolder = async (folder: DriveItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(`"${folder.name}" 폴더를 휴지통으로 이동하시겠습니까?`)) return;
    try {
      await driveApi.trashItem(folder.id);
      await loadFolderChildren(folder.parentId || null);
      window.dispatchEvent(new Event('drive:refresh-items'));
      if (currentView === 'my' && currentFolderId === folder.id) {
        if (folder.parentId) {
          router.push(`/?view=my&folder=${encodeURIComponent(folder.parentId)}`);
        } else {
          router.push('/?view=my');
        }
      }
    } catch (err: any) {
      alert(err?.message || '폴더 삭제 실패');
    }
  };

  const renderFolderTree = (parentId: string | null, depth: number) => {
    const cacheKey = parentId ?? 'root';
    const folders = foldersByParent[cacheKey];
    const isLoading = loadingKeys[cacheKey];

    if (isLoading && !folders) {
      return (
        <div
          style={{ paddingLeft: `${18 + depth * 14}px` }}
          className="flex items-center gap-1.5 py-1 text-[11px] text-[#86868b]"
        >
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>불러오는 중...</span>
        </div>
      );
    }

    if (!folders || folders.length === 0) return null;

    return (
      <div className="space-y-0.5">
        {folders.map((folder) => {
          const expandKey = `folder:${folder.id}`;
          const isExpanded = Boolean(expandedKeys[expandKey]);
          const childFolders = foldersByParent[folder.id];
          const isChildLoading = Boolean(loadingKeys[folder.id]);
          const hasNoChildren = childFolders !== undefined && childFolders.length === 0;
          const isActive = currentView === 'my' && currentFolderId === folder.id;

          return (
            <div key={folder.id}>
              <div
                style={{ paddingLeft: `${10 + depth * 14}px` }}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes('application/x-lemail-drive-items')) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverKey(expandKey);
                }}
                onDragLeave={() => {
                  setDragOverKey((prev) => (prev === expandKey ? null : prev));
                }}
                onDrop={(e) => handleDropMove(e, folder.id)}
                className={`group flex min-h-[28px] items-center justify-between gap-1 rounded-lg py-1 pr-1.5 text-[12.5px] font-medium transition-colors ${
                  dragOverKey === expandKey
                    ? 'bg-[#0071e3]/15 text-[#0071e3] ring-2 ring-[#0071e3]'
                    : isActive
                      ? 'bg-[#007aff]/12 font-semibold text-[#0071e3]'
                      : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => toggleFolderExpand(folder.id, e)}
                    disabled={hasNoChildren}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[#86868b] transition hover:bg-black/[0.06] ${
                      hasNoChildren ? 'invisible' : ''
                    }`}
                    aria-label={isExpanded ? '하위 폴더 접기' : '하위 폴더 펼치기'}
                  >
                    {isChildLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : isExpanded ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                  </button>
                  <Link
                    href={`/?view=my&folder=${encodeURIComponent(folder.id)}`}
                    onClick={() => setSidebarOpen(false)}
                    className="flex min-w-0 flex-1 items-center gap-1.5"
                  >
                    {isActive || isExpanded ? (
                      <FolderOpen
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? 'text-[#0071e3]' : 'text-[#6e6e73]'
                        }`}
                      />
                    ) : (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-[#6e6e73]" />
                    )}
                    <span className="truncate">{folder.name}</span>
                  </Link>
                </div>

                <div className="hidden h-4 shrink-0 items-center gap-0.5 group-hover:flex">
                  <button
                    type="button"
                    title="하위 폴더 추가"
                    onClick={(e) => openCreateModal(folder.id, folder.name, e)}
                    className="rounded p-0.5 text-[#86868b] transition hover:bg-black/[0.06] hover:text-[#1d1d1f]"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="폴더 삭제"
                    onClick={(e) => handleDeleteFolder(folder, e)}
                    className="rounded p-0.5 text-[#86868b] transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
              {isExpanded && renderFolderTree(folder.id, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  const loadQuota = useCallback(async () => {
    try {
      setRefreshing(true);
      const q = await driveApi.getQuota();
      setQuota(q);
    } catch {
      // ignore
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadQuota();
    const handler = () => loadQuota();
    window.addEventListener('drive:refresh-quota', handler);
    return () => window.removeEventListener('drive:refresh-quota', handler);
  }, [loadQuota]);

  const navItems = [
    { id: 'my', label: '내 드라이브', href: '/?view=my', icon: FolderOpen },
    { id: 'recent', label: '최근 항목', href: '/?view=recent', icon: Clock },
    { id: 'shared', label: '공유된 항목', href: '/?view=shared', icon: Users },
    { id: 'starred', label: '중요문서 항목', href: '/?view=starred', icon: Star },
    { id: 'trash', label: '휴지통', href: '/?view=trash', icon: Trash2 },
  ];

  const effectiveLimit = quota?.driveQuotaBytes ?? quota?.tenantStorageLimitBytes ?? null;
  const effectiveUsed = quota?.driveQuotaBytes !== null && quota?.driveQuotaBytes !== undefined
    ? quota.driveUsedBytes
    : quota?.tenantStorageUsedBytes ?? quota?.driveUsedBytes ?? 0;
  const pct = effectiveLimit && effectiveLimit > 0
    ? Math.min(100, Math.round((effectiveUsed / effectiveLimit) * 100))
    : 0;

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-black/[0.08] bg-[#f5f5f7] text-[#1d1d1f] transition-transform duration-300 lg:static lg:translate-x-0 ${
        sidebarOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      {/* Brand Header (48px, matching UserSidebar) */}
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-black/[0.08] px-4">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#0a84ff] to-[#005bb5] text-white shadow-xs">
          <svg viewBox="0 0 40 40" className="h-5 w-5" fill="none" aria-hidden="true">
            <path
              d="M12.5 29.5h15.6c3.3 0 5.9-2.5 5.9-5.7 0-2.9-2.1-5.2-4.9-5.6-.7-4.3-4.4-7.5-8.9-7.5-4.1 0-7.6 2.7-8.6 6.5-2.6.5-4.6 2.8-4.6 5.6 0 3.7 2.5 6.7 5.5 6.7Z"
              fill="white"
            />
            <rect x="13" y="21.2" width="14" height="2.4" rx="1.2" fill="#0071E3" />
            <rect x="15.5" y="25" width="9" height="2.1" rx="1.05" fill="#38BDF8" />
          </svg>
        </div>
        <span className="truncate text-[15px] font-semibold tracking-tight text-[#1d1d1f]">
          LE Mail 드라이브
        </span>
      </div>

      {/* Navigation */}
      <div className="flex min-h-0 flex-1 flex-col justify-between px-3 py-3">
        <nav className="space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isTreeRoot = item.id === 'my';
            const rootExpandKey = 'root:MY';
            const isRootExpanded = Boolean(expandedKeys[rootExpandKey]);
            const active = isTreeRoot
              ? currentView === 'my' && !currentFolderId
              : currentView === item.id;

            return (
              <div key={item.id}>
                <div
                  onDragOver={(e) => {
                    if (!isTreeRoot || !e.dataTransfer.types.includes('application/x-lemail-drive-items')) {
                      return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    setDragOverKey(rootExpandKey);
                  }}
                  onDragLeave={() => {
                    if (isTreeRoot) {
                      setDragOverKey((prev) => (prev === rootExpandKey ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    if (isTreeRoot) handleDropMove(e, null);
                  }}
                  className={`flex items-center gap-1 rounded-xl px-2 py-2 text-[13px] font-medium transition-colors ${
                    isTreeRoot && dragOverKey === rootExpandKey
                      ? 'bg-[#0071e3]/15 text-[#0071e3] ring-2 ring-[#0071e3]'
                      : active
                        ? 'bg-[#007aff]/12 font-semibold text-[#0071e3]'
                        : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                  }`}
                >
                  {isTreeRoot ? (
                    <button
                      type="button"
                      onClick={toggleRootExpand}
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[#86868b] transition hover:bg-black/[0.06]"
                      aria-label={isRootExpanded ? '폴더 트리 접기' : '폴더 트리 펼치기'}
                    >
                      {isRootExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : (
                    <span className="w-1 shrink-0" />
                  )}
                  <Link
                    href={item.href}
                    onClick={() => {
                      setSidebarOpen(false);
                      if (isTreeRoot) {
                        setExpandedKeys((prev) => ({ ...prev, [rootExpandKey]: true }));
                        if (!foldersByParent['root']) {
                          loadFolderChildren(null);
                        }
                      }
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5"
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? 'text-[#0071e3]' : 'text-[#6e6e73]'}`}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                  {isTreeRoot && (
                    <button
                      type="button"
                      title="새 폴더 만들기"
                      onClick={(e) => openCreateModal(null, '내 드라이브', e)}
                      className="shrink-0 rounded p-1 text-[#86868b] transition hover:bg-black/[0.06] hover:text-[#0071e3]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {isTreeRoot && isRootExpanded && renderFolderTree(null, 1)}
              </div>
            );
          })}
        </nav>

        <div className="space-y-2 pt-2">
          {/* Storage Gauge */}
          <div className="rounded-xl border border-black/[0.06] bg-white/80 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#6e6e73]">
              <span>저장 용량</span>
              <button
                type="button"
                onClick={loadQuota}
                disabled={refreshing}
                title="용량 새로고침"
                className="rounded p-0.5 hover:bg-black/[0.05] hover:text-[#0071e3]"
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin text-[#0071e3]' : ''}`} />
              </button>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.08]">
              <div
                className={`h-full rounded-full transition-all ${
                  pct >= 90 ? 'bg-rose-500' : 'bg-[#0071e3]'
                }`}
                style={{ width: `${effectiveLimit ? pct : 12}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#86868b]">
              <span>{formatBytes(quota?.driveUsedBytes ?? 0)} 사용</span>
              <span>{effectiveLimit ? formatBytes(effectiveLimit) : '무제한'}</span>
            </div>
          </div>

          {/* App Switcher Links */}
          <div className="space-y-0.5 border-t border-black/[0.06] pt-2">
            <a
              href={webmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.04]"
            >
              <span className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>웹메일로 이동</span>
              </span>
              <ExternalLink className="h-3 w-3 text-[#86868b]" />
            </a>
            <a
              href={`${deskUrl}/kanban`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.04]"
            >
              <span className="flex items-center gap-2">
                <Kanban className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>데스크로 이동</span>
              </span>
              <ExternalLink className="h-3 w-3 text-[#86868b]" />
            </a>
          </div>

          {/* Account Footer */}
          {user && (
            <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] px-1 pt-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0071e3] text-[11px] font-bold uppercase text-white shadow-xs">
                  {user.name ? user.name.slice(0, 2) : 'US'}
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-xs font-semibold text-[#1d1d1f]">{user.name}</div>
                  <div className="truncate text-[11px] text-[#86868b]">{user.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="로그아웃"
                className="shrink-0 rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Create Folder Modal */}
      {mounted &&
        createTarget &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
            onClick={() => setCreateTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-white border border-black/[0.08] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="flex items-center justify-between border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3] shrink-0">
                    <FolderPlus className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[14px] font-semibold text-[#1d1d1f] truncate">새 폴더 만들기</h2>
                    <p className="text-[11px] text-[#86868b] truncate">
                      위치: <span className="text-[#0071e3] font-medium">{createTarget.parentName}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateTarget(null)}
                  className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreateFolderSubmit}>
                <div className="p-5">
                  <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
                    <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                      폴더 정보
                    </div>
                    <div className="px-4 py-2.5 flex items-center gap-3">
                      <label className="text-[#86868b] text-xs w-16 shrink-0">이름</label>
                      <input
                        autoFocus
                        type="text"
                        required
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder="폴더 이름을 입력하세요"
                        className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 px-5 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
                  <button
                    type="button"
                    onClick={() => setCreateTarget(null)}
                    className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={creatingFolder || !newFolderName.trim()}
                    className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-50 transition"
                  >
                    {creatingFolder ? '생성 중...' : '만들기'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </aside>
  );
};
