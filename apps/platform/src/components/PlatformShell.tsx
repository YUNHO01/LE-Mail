'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';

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

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  };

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

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 p-1">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0071e3] text-[11px] font-bold text-white uppercase shadow-xs">
                PL
              </div>
              <div className="hidden text-left lg:block leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#1d1d1f]">플랫폼 운영자</span>
                </div>
              </div>
            </div>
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
