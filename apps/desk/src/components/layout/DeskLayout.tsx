'use client';

import React, { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { DeskSidebar } from './DeskSidebar';
import { DeskHeader } from './DeskHeader';
import { CommandPalette } from '../kanban/CommandPalette';
import { useAuth } from '../../contexts/AuthContext';

export const DeskLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  const isPublicVisitorRoute =
    pathname?.startsWith('/visitor/pass') || pathname?.startsWith('/visitor/walk-in');

  useEffect(() => {
    if (!isLoading && !isAuthenticated && pathname !== '/login' && !isPublicVisitorRoute) {
      router.replace('/login');
    }
  }, [isLoading, isAuthenticated, pathname, isPublicVisitorRoute, router]);

  if (pathname === '/login' || isPublicVisitorRoute) {
    return <>{children}</>;
  }

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#f5f5f7] text-sm text-[#86868b]">
        인증 정보를 확인하는 중입니다...
      </div>
    );
  }

  const isFullBleed =
    pathname?.startsWith('/kanban') ||
    pathname?.startsWith('/board') ||
    pathname?.startsWith('/booking') ||
    pathname?.startsWith('/visitor') ||
    pathname?.startsWith('/leave');

  return (
    <div className="flex h-screen overflow-hidden bg-[#f5f5f7] text-[#1d1d1f]">
      <CommandPalette />
      <DeskSidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />

      <div className="relative flex flex-1 flex-col h-full overflow-hidden min-w-0">
        <DeskHeader sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
        <main
          className={
            isFullBleed
              ? 'flex-1 relative min-h-0 overflow-hidden flex flex-col bg-white'
              : 'flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
};
