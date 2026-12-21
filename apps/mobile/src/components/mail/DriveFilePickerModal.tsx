'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Folder,
  FileText,
  Search,
  HardDrive,
  Share2,
  Clock,
  ChevronRight,
  Check,
  Loader2,
  Lock,
  AlertCircle,
  Home,
} from 'lucide-react';
import type { DriveItem, DriveLinkAttachmentItem } from '@lemail/shared-types';
import { fetchApi } from '@/lib/api';

type DriveTab = 'MY' | 'SHARED' | 'RECENT';

interface DriveBreadcrumb {
  id: string;
  name: string;
}

interface DriveListResponse {
  items: DriveItem[];
  breadcrumbs: DriveBreadcrumb[];
}

interface DriveFilePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingItemIds?: string[];
  onConfirm: (items: DriveLinkAttachmentItem[]) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export const DriveFilePickerModal: React.FC<DriveFilePickerModalProps> = ({
  isOpen,
  onClose,
  existingItemIds = [],
  onConfirm,
}) => {
  const [activeTab, setActiveTab] = useState<DriveTab>('MY');
  const [parentId, setParentId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<DriveBreadcrumb[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<DriveItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedMap, setSelectedMap] = useState<Record<string, DriveItem>>({});
  const [expiresInDays, setExpiresInDays] = useState<7 | 30 | null>(7);
  const [maxDownloadsInput, setMaxDownloadsInput] = useState('10');
  const [password, setPassword] = useState('');

  const loadItems = useCallback(async () => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    try {
      const q = searchQuery.trim();
      if (activeTab === 'MY') {
        const qs = new URLSearchParams();
        qs.set('scope', 'MY');
        if (parentId && !q) qs.set('parentId', parentId);
        if (q) qs.set('q', q);
        const res = await fetchApi<DriveListResponse>(`/drive/items?${qs.toString()}`);
        setItems(res.items || []);
        setBreadcrumbs(res.breadcrumbs || []);
      } else if (activeTab === 'SHARED') {
        const res = await fetchApi<DriveItem[]>('/drive/shared-with-me');
        const filtered = q
          ? res.filter((item) => item.name.toLowerCase().includes(q.toLowerCase()))
          : res;
        setItems(filtered);
        setBreadcrumbs([]);
      } else {
        const res = await fetchApi<DriveItem[]>('/drive/items/recent');
        const filtered = q
          ? res.filter((item) => item.name.toLowerCase().includes(q.toLowerCase()))
          : res;
        setItems(filtered);
        setBreadcrumbs([]);
      }
    } catch (err: any) {
      setError(err.message || '드라이브 항목을 불러오지 못했습니다.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [isOpen, activeTab, parentId, searchQuery]);

  useEffect(() => {
    if (isOpen) {
      loadItems();
    }
  }, [isOpen, loadItems]);

  useEffect(() => {
    if (!isOpen) {
      setSelectedMap({});
      setSearchQuery('');
      setParentId(null);
      setBreadcrumbs([]);
      setExpiresInDays(7);
      setMaxDownloadsInput('10');
      setPassword('');
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTabChange = (tab: DriveTab) => {
    setActiveTab(tab);
    setParentId(null);
    setBreadcrumbs([]);
  };

  const toggleSelectFile = (item: DriveItem) => {
    if (item.itemType === 'FOLDER') {
      setParentId(item.id);
      return;
    }
    if (existingItemIds.includes(item.id)) return;
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else {
        next[item.id] = item;
      }
      return next;
    });
  };

  const selectedItems = Object.values(selectedMap);
  const totalSelectedBytes = selectedItems.reduce((acc, item) => acc + (item.sizeBytes || 0), 0);

  const handleConfirm = () => {
    if (selectedItems.length === 0) return;
    const parsedMaxDownloads = maxDownloadsInput.trim()
      ? parseInt(maxDownloadsInput.trim(), 10)
      : null;
    if (
      parsedMaxDownloads !== null &&
      (Number.isNaN(parsedMaxDownloads) || parsedMaxDownloads <= 0)
    ) {
      setError('최대 다운로드 횟수는 1 이상의 숫자여야 합니다.');
      return;
    }

    const trimmedPassword = password.trim();
    const result: DriveLinkAttachmentItem[] = selectedItems.map((item) => ({
      itemId: item.id,
      name: item.name,
      sizeBytes: item.sizeBytes,
      mimeType: item.mimeType,
      expiresInDays,
      maxDownloads: parsedMaxDownloads,
      password: trimmedPassword || undefined,
    }));
    onConfirm(result);
    onClose();
  };

  const tabs: { id: DriveTab; label: string; icon: React.ReactNode }[] = [
    { id: 'MY', label: '내 드라이브', icon: <HardDrive className="h-3.5 w-3.5" /> },
    { id: 'SHARED', label: '공유됨', icon: <Share2 className="h-3.5 w-3.5" /> },
    { id: 'RECENT', label: '최근', icon: <Clock className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4">
      <div className="flex h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:h-auto sm:max-h-[88vh] sm:max-w-lg sm:rounded-2xl">
        {/* Bottom-sheet grabber on mobile */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#007AFF]/10 text-[#007AFF]">
              <HardDrive className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">드라이브 파일 첨부</h2>
              <p className="text-[11px] text-slate-500">선택한 파일의 다운로드 링크를 삽입합니다</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 active:bg-slate-100"
            aria-label="닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-slate-100 bg-slate-50/70 px-3 py-2">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabChange(tab.id)}
                className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  active
                    ? 'bg-[#007AFF] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="border-b border-slate-100 px-4 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="파일명 검색..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-[#007AFF] focus:bg-white"
            />
          </div>
        </div>

        {/* Breadcrumbs */}
        {activeTab === 'MY' && !searchQuery.trim() && (
          <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => setParentId(null)}
              className="flex shrink-0 items-center gap-1 rounded px-1.5 py-1 active:bg-slate-100"
            >
              <Home className="h-3.5 w-3.5" />
              <span>내 드라이브</span>
            </button>
            {breadcrumbs.map((bc) => (
              <React.Fragment key={bc.id}>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <button
                  type="button"
                  onClick={() => setParentId(bc.id)}
                  className="max-w-[120px] shrink-0 truncate rounded px-1.5 py-1 active:bg-slate-100"
                >
                  {bc.name}
                </button>
              </React.Fragment>
            ))}
          </div>
        )}

        {/* File List */}
        <div className="flex-1 overflow-y-auto px-3 py-2">
          {error && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#007AFF]" />
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center text-xs text-slate-400">
              <Folder className="mb-2 h-8 w-8 text-slate-300" />
              <span>표시할 파일이나 폴더가 없습니다.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100">
              {items.map((item) => {
                const isFolder = item.itemType === 'FOLDER';
                const isAlreadyAdded = existingItemIds.includes(item.id);
                const isSelected = Boolean(selectedMap[item.id]);

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isAlreadyAdded}
                    onClick={() => toggleSelectFile(item)}
                    className={`flex w-full items-center justify-between px-3 py-3 text-left transition ${
                      isAlreadyAdded
                        ? 'cursor-not-allowed bg-slate-50 opacity-50'
                        : isSelected
                          ? 'bg-[#007AFF]/[0.06]'
                          : 'active:bg-slate-50'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {!isFolder ? (
                        <div
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            isSelected || isAlreadyAdded
                              ? 'border-[#007AFF] bg-[#007AFF] text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {(isSelected || isAlreadyAdded) && <Check className="h-3.5 w-3.5" />}
                        </div>
                      ) : (
                        <div className="w-5 shrink-0" />
                      )}

                      {isFolder ? (
                        <Folder className="h-5 w-5 shrink-0 text-amber-500" />
                      ) : (
                        <FileText className="h-5 w-5 shrink-0 text-[#007AFF]" />
                      )}

                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-slate-900">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {isAlreadyAdded
                            ? '이미 첨부됨'
                            : isFolder
                              ? '폴더 열기'
                              : formatBytes(item.sizeBytes)}
                        </div>
                      </div>
                    </div>

                    {isFolder && <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Link Options */}
        <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">
              링크 만료 기간
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: '7일', value: 7 as const },
                { label: '30일', value: 30 as const },
                { label: '무제한', value: null },
              ].map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => setExpiresInDays(opt.value)}
                  className={`rounded-xl border py-2 text-xs font-medium transition ${
                    expiresInDays === opt.value
                      ? 'border-[#007AFF] bg-[#007AFF]/10 text-[#007AFF]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                최대 다운로드 횟수
              </label>
              <input
                type="number"
                min={1}
                value={maxDownloadsInput}
                onChange={(e) => setMaxDownloadsInput(e.target.value)}
                placeholder="제한 없음"
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-[#007AFF]"
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-600">
                <Lock className="h-3 w-3" />
                <span>비밀번호 (선택)</span>
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="미입력 시 없음"
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-[#007AFF]"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-white px-4 py-3 pb-safe">
          <div className="text-xs text-slate-500">
            {selectedItems.length > 0 ? (
              <span>
                <strong className="text-slate-900">{selectedItems.length}개</strong> (
                {formatBytes(totalSelectedBytes)})
              </span>
            ) : (
              <span>파일 선택</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-600 active:bg-slate-100"
            >
              취소
            </button>
            <button
              type="button"
              disabled={selectedItems.length === 0}
              onClick={handleConfirm}
              className="rounded-xl bg-[#007AFF] px-4 py-2.5 text-xs font-semibold text-white shadow-xs active:bg-[#0062c4] disabled:opacity-40"
            >
              첨부 ({selectedItems.length}개)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
