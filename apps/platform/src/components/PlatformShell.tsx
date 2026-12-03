'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  ChevronDown,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';

interface OperatorProfile {
  name?: string;
  email?: string;
}

const navItems = [
  { href: '/dashboard', label: '시스템 모니터링', icon: LayoutDashboard },
  { href: '/tenants', label: '테넌트 관리', icon: Building2 },
  { href: '/plans', label: '요금제 마스터', icon: CreditCard },
  { href: '/license', label: '라이선스 관리', icon: KeyRound },
  { href: '/settings', label: '시스템 설정', icon: Settings },
];

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profile, setProfile] = useState<OperatorProfile | null>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/profile')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setProfile(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  };

  const displayName = profile?.name?.trim() || '플랫폼 운영자';
  const initials = (profile?.name?.trim() || profile?.email?.trim() || 'PL')
    .slice(0, 2)
    .toUpperCase();

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#fbfbfd] border-r border-black/[0.08]">
      <div>
        {/* Brand Header (ConsoleSidebar와 동일 톤) */}
        <div className="flex h-12 items-center justify-between px-4 border-b border-black/[0.06]">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0071e3] text-white shadow-xs">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] font-bold tracking-tight text-[#1d1d1f]">
                  LEMail
                </span>
                <span className="rounded bg-[#0071e3]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#0071e3]">
                  Platform
                </span>
              </div>
              <div className="text-[10px] text-[#86868b]">SaaS 운영 콘솔</div>
            </div>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05] lg:hidden"
            aria-label="Close Sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="p-3 space-y-1">
          <div className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[#86868b]">
            Platform Menu
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || Boolean(pathname?.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                    : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#0071e3]' : 'text-[#6e6e73]'}`} />
                <span className="truncate flex-1">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-black/[0.06]">
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f] transition-colors"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>로그아웃</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden relative bg-[#f5f5f7] text-[#1d1d1f]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/30 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-50 w-[260px] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="relative flex flex-1 flex-col h-full overflow-hidden min-w-0">
        {/* Top Header (ConsoleHeader와 동일 톤) */}
        <header className="sticky top-0 z-20 flex h-12 w-full shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7]/90 backdrop-blur-xl px-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="rounded-lg p-1.5 text-[#1d1d1f] hover:bg-black/[0.05] lg:hidden"
              aria-label="Toggle Sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>

          <div className="relative flex items-center gap-2.5" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              className="flex items-center gap-2 rounded-xl p-1 pr-2 hover:bg-black/[0.04] transition-colors"
              aria-expanded={profileMenuOpen}
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0071e3] text-[11px] font-bold text-white uppercase shadow-xs">
                {initials}
              </div>
              <div className="hidden text-left lg:block leading-tight">
                <div className="text-xs font-semibold text-[#1d1d1f]">{displayName}</div>
                {profile?.email && (
                  <div className="text-[10px] text-[#86868b] max-w-[160px] truncate">
                    {profile.email}
                  </div>
                )}
              </div>
              <ChevronDown className="h-3.5 w-3.5 text-[#86868b] hidden lg:block" />
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-56 rounded-xl border border-black/[0.08] bg-white py-1.5 shadow-xl z-50">
                <div className="px-3.5 py-2 border-b border-black/[0.06]">
                  <div className="text-xs font-semibold text-[#1d1d1f] truncate">{displayName}</div>
                  {profile?.email && (
                    <div className="text-[11px] text-[#86868b] truncate">{profile.email}</div>
                  )}
                </div>
                <Link
                  href="/settings?tab=password"
                  onClick={() => setProfileMenuOpen(false)}
                  className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04]"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>관리자 암호 변경</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    handleLogout();
                  }}
                  className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50/70"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>로그아웃</span>
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 relative min-h-0 overflow-y-auto overflow-x-hidden">
          <div className="px-4 sm:px-6 lg:px-8 py-6 w-full">
            <div className="w-full space-y-6">{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
