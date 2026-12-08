'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Menu, LogOut, LogIn, Mail } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { deskApi } from '../../lib/deskApi';

interface DeskHeaderProps {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

const DEFAULT_WEB_MAIL_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:9000').replace(/\/$/, '');

export const DeskHeader: React.FC<DeskHeaderProps> = ({ sidebarOpen, setSidebarOpen }) => {
  const { user, isAuthenticated, logout } = useAuth();
  const [webmailUrl, setWebmailUrl] = useState<string>(DEFAULT_WEB_MAIL_URL);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setWebmailUrl(DEFAULT_WEB_MAIL_URL);
      return;
    }
    let cancelled = false;
    const syncWebmailUrl = () => {
      deskApi
        .getServiceLinks()
        .then((res) => {
          if (!cancelled && res) {
            setWebmailUrl(res.webmailUrl ? res.webmailUrl.replace(/\/$/, '') : DEFAULT_WEB_MAIL_URL);
          }
        })
        .catch(() => {
          // 설정 조회 실패 시 기본값 유지
        });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncWebmailUrl();
      }
    };

    syncWebmailUrl();
    window.addEventListener('focus', syncWebmailUrl);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', syncWebmailUrl);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isAuthenticated, user?.id]);

  return (
    <header className="sticky top-0 z-20 flex h-12 w-full shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7]/90 backdrop-blur-xl px-4 lg:hidden">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="rounded-lg p-1.5 text-[#1d1d1f] hover:bg-black/[0.05] lg:hidden"
          aria-label="사이드바 열기"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-sm font-semibold text-[#1d1d1f]">업무 데스크</span>
      </div>

      <div className="flex items-center gap-2">
        <a
          href={`${webmailUrl}/mail/inbox`}
          target="lemail_webmail"
          onClick={(e) => {
            e.preventDefault();
            const win = window.open(`${webmailUrl}/mail/inbox`, 'lemail_webmail');
            win?.focus();
          }}
          className="flex items-center gap-1 rounded-full border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f]"
        >
          <Mail className="h-3.5 w-3.5 text-[#0071e3]" />
          <span>웹메일</span>
        </a>

        {isAuthenticated && user ? (
          <button
            type="button"
            onClick={logout}
            title="로그아웃"
            aria-label="로그아웃"
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
          >
            <LogOut className="h-4 w-4" />
          </button>
        ) : (
          <Link
            href="/login"
            className="flex items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-1 text-xs font-semibold text-white"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>로그인</span>
          </Link>
        )}
      </div>
    </header>
  );
};
