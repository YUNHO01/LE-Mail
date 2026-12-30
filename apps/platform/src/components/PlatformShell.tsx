'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Settings,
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
  { href: '/links', label: '링크 관리', icon: Link2 },
  { href: '/settings', label: '시스템 설정', icon: Settings },
];

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profile, setProfile] = useState<OperatorProfile | null>(null);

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
          <Link href="/dashboard" className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-blue-800 text-white shadow-xs">
              <svg viewBox="0 0 40 40" className="h-5 w-5" fill="none" aria-hidden="true">
                <path
                  d="M14.5 29H27.5C30.8 29 33.5 26.4 33.5 23.2C33.5 20.3 31.3 17.9 28.4 17.5C27.5 13.4 23.9 10.5 19.6 10.5C14.7 10.5 10.8 14.3 10.6 19.1C8.3 19.8 6.5 21.9 6.5 24.4C6.5 27 8.6 29 11.3 29H14.5Z"
                  fill="white"
                />
                <circle cx="16.5" cy="22" r="2" fill="#1D4ED8" />
                <circle cx="23.5" cy="22" r="2" fill="#1D4ED8" />
                <circle cx="20" cy="17" r="2" fill="#1D4ED8" />
                <path d="M16.5 22L20 17L23.5 22H16.5Z" stroke="#1D4ED8" strokeWidth="1.5" strokeLinejoin="round" />
                <circle cx="31.5" cy="11.5" r="4" fill="#60A5FA" />
              </svg>
            </div>
            <span
              className="text-[15px] font-semibold tracking-tight text-[#1d1d1f] truncate"
              title="LE Mail 플랫폼 콘솔"
            >
              LE Mail 플랫폼 콘솔
            </span>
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

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 p-1">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0071e3] text-[11px] font-bold text-white uppercase shadow-xs">
                {initials}
              </div>
              <div className="hidden text-left lg:block leading-tight">
                <div className="text-xs font-semibold text-[#1d1d1f]">{displayName}</div>
                {profile?.email && (
                  <div className="text-[11px] text-[#86868b] max-w-[160px] truncate">
                    {profile.email}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="로그아웃"
              aria-label="로그아웃"
              className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              <LogOut className="h-4 w-4" />
            </button>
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
