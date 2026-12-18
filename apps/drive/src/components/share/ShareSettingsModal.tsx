'use client';

import React, { useEffect, useState, useCallback } from 'react';
import type { DriveItem, DriveShare, DrivePublicLink } from '@lemail/shared-types';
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
} from 'lucide-react';

interface ShareSettingsModalProps {
  item: DriveItem | null;
  onClose: () => void;
}

export const ShareSettingsModal: React.FC<ShareSettingsModalProps> = ({ item, onClose }) => {
  const [tab, setTab] = useState<'internal' | 'public'>('internal');
  const [shares, setShares] = useState<DriveShare[]>([]);
  const [links, setLinks] = useState<DrivePublicLink[]>([]);
  const [loading, setLoading] = useState(false);

  // Internal share form
  const [targetType, setTargetType] = useState<'USER' | 'DEPARTMENT'>('USER');
  const [targetId, setTargetId] = useState('');
  const [permission, setPermission] = useState<'VIEW' | 'EDIT' | 'MANAGE'>('VIEW');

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
      const [s, l] = await Promise.all([
        driveApi.listShares(item.id),
        driveApi.listPublicLinks(item.id),
      ]);
      setShares(s);
      setLinks(l);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [item]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!item) return null;

  const handleAddShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId.trim()) return;
    try {
      await driveApi.upsertShare(item.id, {
        targetType,
        targetId: targetId.trim(),
        permission,
      });
      setTargetId('');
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
        expiresAt: linkExpiresAt ? new Date(linkExpiresAt).toISOString() : undefined,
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-black/[0.08] px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-[#1d1d1f]">
              공유 설정 · {item.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-black/[0.08] px-6">
          <button
            type="button"
            onClick={() => setTab('internal')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
              tab === 'internal'
                ? 'border-[#0071e3] text-[#0071e3]'
                : 'border-transparent text-[#6e6e73]'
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
                : 'border-transparent text-[#6e6e73]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>외부 공개 링크</span>
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-6">
          {tab === 'internal' ? (
            <div className="space-y-5">
              <form onSubmit={handleAddShare} className="space-y-3 rounded-xl bg-[#f5f5f7] p-4">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    value={targetType}
                    onChange={(e) => setTargetType(e.target.value as 'USER' | 'DEPARTMENT')}
                    className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                  >
                    <option value="USER">사용자 ID</option>
                    <option value="DEPARTMENT">부서 ID</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    placeholder="대상 UUID 입력"
                    className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none sm:col-span-2"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={permission}
                    onChange={(e) => setPermission(e.target.value as 'VIEW' | 'EDIT' | 'MANAGE')}
                    className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs outline-none"
                  >
                    <option value="VIEW">읽기 전용 (VIEW)</option>
                    <option value="EDIT">편집 가능 (EDIT)</option>
                    <option value="MANAGE">관리 권한 (MANAGE)</option>
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0062c4]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>공유 추가</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#6e6e73]">
                  현재 공유 대상 ({shares.length})
                </h3>
                {loading ? (
                  <p className="text-xs text-[#86868b]">불러오는 중...</p>
                ) : shares.length === 0 ? (
                  <p className="text-xs text-[#86868b]">공유된 사용자 또는 부서가 없습니다.</p>
                ) : (
                  shares.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded-xl border border-black/[0.08] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#1d1d1f]">
                          {s.targetType === 'DEPARTMENT' ? '[부서] ' : '[사용자] '}
                          {s.targetId}
                        </span>
                        <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-[#0071e3]">
                          {s.permission}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteShare(s.id)}
                        className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                        title="공유 해제"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <form onSubmit={handleCreateLink} className="space-y-3 rounded-xl bg-[#f5f5f7] p-4">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-[#6e6e73]">
                      비밀번호 (선택)
                    </label>
                    <input
                      type="password"
                      value={linkPassword}
                      onChange={(e) => setLinkPassword(e.target.value)}
                      placeholder="미입력 시 비밀번호 없음"
                      className="mt-1 w-full rounded-xl border border-black/[0.1] bg-white px-3 py-1.5 text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#6e6e73]">
                      만료 일시 (선택)
                    </label>
                    <input
                      type="datetime-local"
                      value={linkExpiresAt}
                      onChange={(e) => setLinkExpiresAt(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-black/[0.1] bg-white px-3 py-1.5 text-xs outline-none"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-[#1d1d1f]">
                      <input
                        type="checkbox"
                        checked={allowDownload}
                        onChange={(e) => setAllowDownload(e.target.checked)}
                      />
                      <span>다운로드 허용</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={linkMaxDownloads}
                      onChange={(e) => setLinkMaxDownloads(e.target.value)}
                      placeholder="최대 횟수"
                      className="w-24 rounded-xl border border-black/[0.1] bg-white px-2.5 py-1 text-xs outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0062c4]"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>링크 생성</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#6e6e73]">
                  생성된 공개 링크 ({links.length})
                </h3>
                {links.length === 0 ? (
                  <p className="text-xs text-[#86868b]">생성된 외부 공개 링크가 없습니다.</p>
                ) : (
                  links.map((l) => (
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
                          className="rounded-lg border border-black/[0.08] px-2 py-1 text-[11px] font-medium hover:bg-black/[0.04]"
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
                          className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
