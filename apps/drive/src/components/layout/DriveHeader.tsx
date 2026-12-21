'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Menu, Search, LayoutGrid, Mail, Kanban, HardDrive, LogOut } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { driveApi } from '../../lib/driveApi';

const DEFAULT_WEBMAIL_URL = (process.env.NEXT_PUBLIC_WEBMAIL_URL || 'http://localhost:9000').replace(/\/$/, '');
const DEFAULT_DESK_URL = (process.env.NEXT_PUBLIC_DESK_URL || 'http://localhost:9500').replace(/\/$/, '');

interface DriveHeaderProps {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

export const DriveHeader: React.FC<DriveHeaderProps> = ({ sidebarOpen, setSidebarOpen }) => {
  const { user, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [switcherOpen, setSwitcherOpen] = useState(false);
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

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const view = searchParams.get('view') || 'my';
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/?view=${view === 'team' ? 'team' : 'my'}&q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push(`/?view=${view === 'team' ? 'team' : 'my'}`);
    }
  };

  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-black/[0.08] bg-white/80 px-4 backdrop-blur-xl">
      <div className="flex flex-1 items-center gap-3">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="rounded-lg p-1.5 text-[#1d1d1f] hover:bg-black/[0.05] lg:hidden"
          aria-label="Toggle Sidebar"
        >
          <Menu className="h-5 w-5" />
        </button>

        <form onSubmit={handleSearch} className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="파일 및 폴더 검색..."
            className="w-full rounded-xl border border-black/[0.08] bg-[#f5f5f7] py-1.5 pl-8 pr-3 text-xs text-[#1d1d1f] outline-none transition focus:border-[#0071e3] focus:bg-white focus:ring-2 focus:ring-[#0071e3]/15"
          />
        </form>
      </div>

      <div className="relative flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSwitcherOpen((v) => !v)}
          className="flex items-center gap-1.5 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.03]"
          title="앱 스위처"
        >
          <LayoutGrid className="h-3.5 w-3.5 text-[#0071e3]" />
          <span className="hidden sm:inline">앱 전환</span>
        </button>

        {switcherOpen && (
          <div
            onMouseLeave={() => setSwitcherOpen(false)}
            className="absolute right-0 top-10 z-40 w-52 rounded-2xl border border-black/[0.08] bg-white p-2 shadow-xl"
          >
            <a
              href={webmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
            >
              <Mail className="h-4 w-4 text-[#0071e3]" />
              <span>LE Mail 웹메일</span>
            </a>
            <a
              href={`${deskUrl}/kanban`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
            >
              <Kanban className="h-4 w-4 text-[#0071e3]" />
              <span>업무 데스크</span>
            </a>
            <div className="flex items-center gap-2.5 rounded-xl bg-[#0071e3]/10 px-3 py-2 text-xs font-semibold text-[#0071e3]">
              <HardDrive className="h-4 w-4" />
              <span>LE Mail 드라이브 (현재)</span>
            </div>
          </div>
        )}

        {user && (
          <button
            type="button"
            onClick={logout}
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] lg:hidden"
            title="로그아웃"
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </header>
  );
};
