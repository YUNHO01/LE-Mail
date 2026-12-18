'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  FolderOpen,
  Clock,
  Users,
  Star,
  Trash2,
  Building2,
  RefreshCw,
  LogOut,
  Mail,
  Kanban,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { driveApi } from '../../lib/driveApi';
import type { UserDriveQuotaSummary } from '@lemail/shared-types';

const WEBMAIL_URL = (process.env.NEXT_PUBLIC_WEBMAIL_URL || 'http://localhost:9000').replace(/\/$/, '');
const DESK_URL = (process.env.NEXT_PUBLIC_DESK_URL || 'http://localhost:9500').replace(/\/$/, '');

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
  const searchParams = useSearchParams();
  const currentView = searchParams.get('view') || 'my';

  const [quota, setQuota] = useState<UserDriveQuotaSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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
    { id: 'team', label: '팀 드라이브', href: '/?view=team', icon: Building2 },
    { id: 'recent', label: '최근 항목', href: '/?view=recent', icon: Clock },
    { id: 'shared', label: '공유된 항목', href: '/?view=shared', icon: Users },
    { id: 'starred', label: '즐겨찾기', href: '/?view=starred', icon: Star },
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
            const active = currentView === item.id;
            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#007aff]/12 font-semibold text-[#0071e3]'
                    : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#0071e3]' : 'text-[#6e6e73]'}`} />
                <span className="truncate">{item.label}</span>
              </Link>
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
              href={WEBMAIL_URL}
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
              href={`${DESK_URL}/kanban`}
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
    </aside>
  );
};
