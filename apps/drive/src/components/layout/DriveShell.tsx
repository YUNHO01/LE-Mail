'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { DriveSidebar } from './DriveSidebar';
import { DriveHeader } from './DriveHeader';

const STANDALONE_PREFIXES = ['/login', '/offline', '/s/'];

export const DriveShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const isStandalone = STANDALONE_PREFIXES.some((p) => pathname.startsWith(p));

  useEffect(() => {
    if (!isStandalone && !isLoading && !isAuthenticated) {
      router.replace('/login');
    }
  }, [isStandalone, isLoading, isAuthenticated, router]);

  if (isStandalone) {
    return <>{children}</>;
  }

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f7]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0071e3] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-white text-[#1d1d1f]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <Suspense fallback={<div className="w-60 shrink-0 bg-[#f5f5f7]" />}>
        <DriveSidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Suspense fallback={<div className="h-12 shrink-0 border-b border-black/[0.08]" />}>
          <DriveHeader sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
        </Suspense>
        <main className="min-h-0 flex-1 overflow-y-auto bg-white">{children}</main>
      </div>
    </div>
  );
};
