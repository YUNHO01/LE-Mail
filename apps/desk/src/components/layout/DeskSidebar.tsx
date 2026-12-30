'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Kanban,
  Home,
  ClipboardList,
  CalendarCheck2,
  CalendarDays,
  CheckSquare,
  Clock,
  UserCheck,
  Mail,
  ChevronDown,
  LogOut,
  X,
  Pin,
  ExternalLink,
  Star,
  FolderKanban,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import type {
  BoardWithMyPermissionDto,
  DeskPinDto,
  DeskProjectDto,
} from '@lemail/shared-types';
import { useAuth } from '../../contexts/AuthContext';
import { deskApi } from '../../lib/deskApi';
import { boardApi } from '../../lib/boardApi';
import { facilityApi } from '../../lib/facilityApi';
import { visitorApi } from '../../lib/visitorApi';

interface DeskSidebarProps {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

const DEFAULT_WEB_MAIL_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:9000').replace(/\/$/, '');
const DEFAULT_DRIVE_URL = (process.env.NEXT_PUBLIC_DRIVE_URL || 'http://localhost:9600').replace(/\/$/, '');

export const DeskSidebar: React.FC<DeskSidebarProps> = ({
  sidebarOpen,
  setSidebarOpen,
}) => {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();

  const isKanban = pathname?.startsWith('/kanban');
  const isBoard = pathname?.startsWith('/board');
  const isBooking = pathname?.startsWith('/booking');
  const isVisitor = pathname?.startsWith('/visitor');
  const isLeave = pathname?.startsWith('/leave');

  const [kanbanExpanded, setKanbanExpanded] = useState<boolean>(
    !isBoard && !isBooking && !isVisitor && !isLeave,
  );
  const [boardExpanded, setBoardExpanded] = useState<boolean>(Boolean(isBoard));
  const [bookingExpanded, setBookingExpanded] = useState<boolean>(Boolean(isBooking));
  const [visitorExpanded, setVisitorExpanded] = useState<boolean>(Boolean(isVisitor));
  const [projects, setProjects] = useState<DeskProjectDto[]>([]);
  const [reloadingProjects, setReloadingProjects] = useState<boolean>(false);
  const [pins, setPins] = useState<DeskPinDto[]>([]);
  const [boards, setBoards] = useState<BoardWithMyPermissionDto[]>([]);
  const [isFacilityManager, setIsFacilityManager] = useState<boolean>(false);
  const [pendingApprovalCount, setPendingApprovalCount] = useState<number>(0);
  const [isVisitorReceptionist, setIsVisitorReceptionist] = useState<boolean>(false);
  const [visitorPendingCount, setVisitorPendingCount] = useState<number>(0);
  const [webmailUrl, setWebmailUrl] = useState<string>(DEFAULT_WEB_MAIL_URL);
  const [driveUrl, setDriveUrl] = useState<string>(DEFAULT_DRIVE_URL);

  useEffect(() => {
    if (!user?.id) {
      setWebmailUrl(DEFAULT_WEB_MAIL_URL);
      setDriveUrl(DEFAULT_DRIVE_URL);
      return;
    }
    let cancelled = false;
    const syncServiceLinks = () => {
      deskApi
        .getServiceLinks()
        .then((res) => {
          if (!cancelled && res) {
            setWebmailUrl(res.webmailUrl ? res.webmailUrl.replace(/\/$/, '') : DEFAULT_WEB_MAIL_URL);
            setDriveUrl(res.driveUrl ? res.driveUrl.replace(/\/$/, '') : DEFAULT_DRIVE_URL);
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

  const handleReloadProjects = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (reloadingProjects) return;
    setReloadingProjects(true);
    try {
      const latest = await deskApi.listProjects();
      setProjects(latest);
    } catch {
      // 조회 실패 시 기존 목록 유지
    } finally {
      setReloadingProjects(false);
    }
  };

  useEffect(() => {
    if (!user?.id) {
      setProjects([]);
      setPins([]);
      setBoards([]);
      setIsFacilityManager(false);
      setPendingApprovalCount(0);
      return;
    }
    const load = () => {
      deskApi.listProjects().then(setProjects).catch(() => {});
      deskApi.listPins().then(setPins).catch(() => {});
    };
    const loadBoards = () => {
      boardApi.listBoards().then(setBoards).catch(() => {});
    };
    const loadBookingMeta = async () => {
      try {
        const manageable = await facilityApi.listFacilities({ onlyManageable: true });
        const hasManageable = manageable.length >= 1;
        setIsFacilityManager(hasManageable);
        if (hasManageable) {
          const pendingRes = await facilityApi.listPendingApprovals({ page: 1, pageSize: 1 });
          setPendingApprovalCount(pendingRes.total ?? 0);
        } else {
          setPendingApprovalCount(0);
        }
      } catch {
        // 시설 메타데이터 조회 실패 시 무시
      }
    };
    const loadVisitorMeta = async () => {
      try {
        const meta = await visitorApi.getMeta();
        setIsVisitorReceptionist(meta.isReceptionist);
        setVisitorPendingCount(meta.pendingApprovalCount ?? 0);
      } catch {
        // 방문관리 메타데이터 조회 실패 시 무시
      }
    };
    const handleRefreshPins = (event: Event) => {
      const customEvent = event as CustomEvent<DeskPinDto[] | undefined>;
      if (Array.isArray(customEvent.detail)) {
        setPins(customEvent.detail);
      } else {
        deskApi.listPins().then(setPins).catch(() => {});
      }
    };
    load();
    loadBoards();
    void loadBookingMeta();
    void loadVisitorMeta();
    window.addEventListener('desk:refresh-projects', load);
    window.addEventListener('desk:refresh-pins', handleRefreshPins);
    window.addEventListener('board:refresh', loadBoards);
    window.addEventListener('facility:refresh', loadBookingMeta);
    window.addEventListener('visitor:refresh', loadVisitorMeta);
    return () => {
      window.removeEventListener('desk:refresh-projects', load);
      window.removeEventListener('desk:refresh-pins', handleRefreshPins);
      window.removeEventListener('board:refresh', loadBoards);
      window.removeEventListener('facility:refresh', loadBookingMeta);
      window.removeEventListener('visitor:refresh', loadVisitorMeta);
    };
  }, [pathname, user?.id]);

  useEffect(() => {
    if (isBoard) {
      setBoardExpanded(true);
      setKanbanExpanded(false);
      setBookingExpanded(false);
      setVisitorExpanded(false);
    } else if (isBooking) {
      setBookingExpanded(true);
      setKanbanExpanded(false);
      setBoardExpanded(false);
      setVisitorExpanded(false);
    } else if (isVisitor) {
      setVisitorExpanded(true);
      setKanbanExpanded(false);
      setBoardExpanded(false);
      setBookingExpanded(false);
    } else if (isLeave) {
      setKanbanExpanded(false);
      setBoardExpanded(false);
      setBookingExpanded(false);
      setVisitorExpanded(false);
    } else if (isKanban) {
      setKanbanExpanded(true);
      setBoardExpanded(false);
      setBookingExpanded(false);
      setVisitorExpanded(false);
    }
  }, [isKanban, isBoard, isBooking, isVisitor, isLeave]);

  const navigate = (href: string) => {
    setSidebarOpen(false);
    router.push(href);
  };

  return (
    <>
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/25 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-30 w-60 flex flex-col bg-[#f5f5f7] text-[#1d1d1f] border-r border-black/[0.08] transition-all duration-300 ease-in-out lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header (apps/web UserSidebar와 동일 규격: h-12, 28px 그라데이션 아이콘, 배지) */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] px-4">
          <Link href="/kanban" className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#0a84ff] to-[#005bb5] text-white shadow-xs">
              <svg viewBox="0 0 40 40" className="h-5 w-5" fill="none" aria-hidden="true">
                <rect x="8" y="10" width="6.5" height="20" rx="2.2" fill="white" />
                <rect x="16.75" y="10" width="6.5" height="13" rx="2.2" fill="white" />
                <rect x="25.5" y="10" width="6.5" height="16.5" rx="2.2" fill="white" />
                <circle cx="32.5" cy="10.5" r="4" fill="#818CF8" />
              </svg>
            </div>
            <span
              className="text-[15px] font-semibold tracking-tight text-[#1d1d1f] truncate"
              title="LE Mail 업무 데스크"
            >
              LE Mail 업무 데스크
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05] lg:hidden"
            aria-label="사이드바 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col flex-1 min-h-0 px-3 py-3">
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3.5 pr-0.5">
            {/* 1. 업무 보드 (칸반) 그룹 */}
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  const next = !kanbanExpanded;
                  setKanbanExpanded(next);
                  if (next) navigate('/kanban');
                }}
                className="flex items-center justify-between w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold tracking-wide text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.04] transition group"
              >
                <div className="flex items-center gap-2">
                  <Kanban className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>업무 보드</span>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#86868b] group-hover:text-[#1d1d1f] transition-transform duration-200 ${
                    kanbanExpanded ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </button>

              {kanbanExpanded && (
                <div className="space-y-0.5 pl-1 pt-0.5 text-xs">
                  <Link
                    href="/kanban"
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                      pathname === '/kanban'
                        ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                        : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                    }`}
                  >
                    <Home
                      className={`h-3.5 w-3.5 ${
                        pathname === '/kanban' ? 'text-[#0071e3]' : 'text-[#6e6e73]'
                      }`}
                    />
                    <span>내 업무 홈</span>
                  </Link>

                  {pins.length > 0 && (
                    <div className="pt-1.5">
                      <div className="px-3 py-1 text-[10px] font-semibold text-[#86868b]">
                        고정 항목
                      </div>
                      {pins.slice(0, 5).map((pin) => {
                        const proj = projects.find((p) => p.id === pin.projectId);
                        if (!proj) return null;
                        return (
                          <Link
                            key={pin.id}
                            href={`/kanban/projects/${proj.projectKey}?taskId=${pin.itemId}`}
                            onClick={() => setSidebarOpen(false)}
                            className="flex items-center gap-2 px-3 py-1 rounded-lg text-[11px] text-[#424245] hover:bg-black/[0.04]"
                          >
                            <Pin className="h-3 w-3 text-[#0071e3] shrink-0" />
                            <span className="truncate">{proj.projectKey} 고정 업무</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}

                  {(() => {
                    const visibleProjects = projects
                      .filter((p) => !p.archived && !p.isHidden)
                      .sort((a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite)))
                      .slice(0, 8);

                    return (
                      <div className="pt-1.5">
                        <div className="flex items-center justify-between px-3 py-1">
                          <span className="text-[10px] font-semibold text-[#86868b]">
                            내 프로젝트
                          </span>
                          <button
                            type="button"
                            onClick={handleReloadProjects}
                            disabled={reloadingProjects}
                            aria-label="내 프로젝트 목록 새로고침"
                            title="내 프로젝트 목록 새로고침"
                            className="p-0.5 rounded text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.06] disabled:opacity-50 transition"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${reloadingProjects ? 'animate-spin text-[#0071e3]' : ''}`}
                            />
                          </button>
                        </div>
                        {visibleProjects.map((p) => {
                          const active = pathname === `/kanban/projects/${p.projectKey}`;
                          return (
                            <Link
                              key={p.id}
                              href={`/kanban/projects/${p.projectKey}`}
                              onClick={() => setSidebarOpen(false)}
                              className={`flex items-center justify-between px-3 py-1 rounded-lg text-[11px] transition ${
                                active
                                  ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                                  : 'text-[#424245] hover:bg-black/[0.04]'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                {p.isFavorite && (
                                  <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                                )}
                                <span className="truncate">{p.name}</span>
                              </span>
                              <span className="font-mono text-[10px] text-[#86868b] ml-1 shrink-0">
                                {p.projectKey}
                              </span>
                            </Link>
                          );
                        })}
                        <Link
                          href="/kanban/projects"
                          onClick={() => setSidebarOpen(false)}
                          className={`mt-1 flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] font-medium transition ${
                            pathname === '/kanban/projects'
                              ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                              : 'text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-black/[0.04]'
                          }`}
                        >
                          <FolderKanban
                            className={`h-3.5 w-3.5 shrink-0 ${
                              pathname === '/kanban/projects' ? 'text-[#0071e3]' : 'text-[#86868b]'
                            }`}
                          />
                          <span>전체 프로젝트 보기</span>
                        </Link>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* 2. 게시판 그룹 */}
            <div className="space-y-1 pt-2 border-t border-black/[0.06]">
              <button
                type="button"
                onClick={() => {
                  const next = !boardExpanded;
                  setBoardExpanded(next);
                  if (next) navigate('/board');
                }}
                className="flex items-center justify-between w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold tracking-wide text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.04] transition group"
              >
                <div className="flex items-center gap-2">
                  <ClipboardList className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>게시판</span>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#86868b] group-hover:text-[#1d1d1f] transition-transform duration-200 ${
                    boardExpanded ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </button>

              {boardExpanded && (
                <div className="space-y-0.5 pl-1 pt-0.5 text-xs">
                  <Link
                    href="/board"
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                      pathname === '/board'
                        ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                        : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                    }`}
                  >
                    <ClipboardList
                      className={`h-3.5 w-3.5 ${
                        pathname === '/board' ? 'text-[#0071e3]' : 'text-[#6e6e73]'
                      }`}
                    />
                    <span>전체 최신글</span>
                  </Link>

                  {boards.length === 0 ? (
                    <div className="px-3 py-1.5 text-[11px] text-[#86868b]">
                      접근 가능한 게시판 없음
                    </div>
                  ) : (
                    <div className="mt-1 space-y-0.5">
                      {boards.map((b) => {
                        const active = pathname?.startsWith(`/board/${b.id}`);
                        return (
                          <Link
                            key={b.id}
                            href={`/board/${b.id}`}
                            onClick={() => setSidebarOpen(false)}
                            className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-[11px] transition ${
                              active
                                ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                                : 'text-[#424245] hover:bg-black/[0.04]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: b.color || '#0071e3' }}
                              />
                              <span className="truncate">{b.name}</span>
                            </div>
                            {Boolean(b.unreadMustReadCount && b.unreadMustReadCount > 0) && (
                              <span className="shrink-0 rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                {b.unreadMustReadCount}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. 시설예약 그룹 */}
            <div className="space-y-1 pt-2 border-t border-black/[0.06]">
              <button
                type="button"
                onClick={() => {
                  const next = !bookingExpanded;
                  setBookingExpanded(next);
                  if (next) navigate('/booking');
                }}
                className="flex items-center justify-between w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold tracking-wide text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.04] transition group"
              >
                <div className="flex items-center gap-2">
                  <CalendarCheck2 className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>시설예약</span>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#86868b] group-hover:text-[#1d1d1f] transition-transform duration-200 ${
                    bookingExpanded ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </button>

              {bookingExpanded && (
                <div className="space-y-0.5 pl-1 pt-0.5 text-xs">
                  <Link
                    href="/booking"
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                      pathname === '/booking'
                        ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                        : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                    }`}
                  >
                    <CalendarCheck2
                      className={`h-3.5 w-3.5 ${
                        pathname === '/booking' ? 'text-[#0071e3]' : 'text-[#6e6e73]'
                      }`}
                    />
                    <span>시설현황</span>
                  </Link>

                  <Link
                    href="/booking/my"
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                      pathname?.startsWith('/booking/my')
                        ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                        : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                    }`}
                  >
                    <Clock
                      className={`h-3.5 w-3.5 ${
                        pathname?.startsWith('/booking/my') ? 'text-[#0071e3]' : 'text-[#6e6e73]'
                      }`}
                    />
                    <span>내 예약</span>
                  </Link>

                  {isFacilityManager && (
                    <Link
                      href="/booking/approvals"
                      onClick={() => setSidebarOpen(false)}
                      className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                        pathname?.startsWith('/booking/approvals')
                          ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                          : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <CheckSquare
                          className={`h-3.5 w-3.5 shrink-0 ${
                            pathname?.startsWith('/booking/approvals')
                              ? 'text-[#0071e3]'
                              : 'text-[#6e6e73]'
                          }`}
                        />
                        <span className="truncate">승인 대기 목록</span>
                      </span>
                      {pendingApprovalCount > 0 && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          {pendingApprovalCount}
                        </span>
                      )}
                    </Link>
                  )}
                </div>
              )}
            </div>

            {/* 4. 방문관리 그룹 */}
            <div className="space-y-1 pt-2 border-t border-black/[0.06]">
              <button
                type="button"
                onClick={() => {
                  const next = !visitorExpanded;
                  setVisitorExpanded(next);
                  if (next) navigate('/visitor');
                }}
                className="flex items-center justify-between w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold tracking-wide text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.04] transition group"
              >
                <div className="flex items-center gap-2">
                  <UserCheck className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>방문관리</span>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#86868b] group-hover:text-[#1d1d1f] transition-transform duration-200 ${
                    visitorExpanded ? 'rotate-0' : '-rotate-90'
                  }`}
                />
              </button>

              {visitorExpanded && (
                <div className="space-y-0.5 pl-1 pt-0.5 text-xs">
                  <Link
                    href="/visitor"
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                      pathname === '/visitor'
                        ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                        : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                    }`}
                  >
                    <UserCheck
                      className={`h-3.5 w-3.5 ${
                        pathname === '/visitor' ? 'text-[#0071e3]' : 'text-[#6e6e73]'
                      }`}
                    />
                    <span>방문 일정</span>
                  </Link>

                  <Link
                    href="/visitor/approvals"
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                      pathname?.startsWith('/visitor/approvals')
                        ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                        : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <CheckSquare
                        className={`h-3.5 w-3.5 shrink-0 ${
                          pathname?.startsWith('/visitor/approvals')
                            ? 'text-[#0071e3]'
                            : 'text-[#6e6e73]'
                        }`}
                      />
                      <span className="truncate">승인 대기 목록</span>
                    </span>
                    {visitorPendingCount > 0 && (
                      <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        {visitorPendingCount}
                      </span>
                    )}
                  </Link>

                  {isVisitorReceptionist && (
                    <Link
                      href="/visitor/reception"
                      onClick={() => setSidebarOpen(false)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium transition ${
                        pathname?.startsWith('/visitor/reception')
                          ? 'bg-[#007aff]/12 text-[#0071e3] font-semibold'
                          : 'text-[#1d1d1f] hover:bg-black/[0.04]'
                      }`}
                    >
                      <ClipboardList
                        className={`h-3.5 w-3.5 ${
                          pathname?.startsWith('/visitor/reception')
                            ? 'text-[#0071e3]'
                            : 'text-[#6e6e73]'
                        }`}
                      />
                      <span>안내데스크</span>
                    </Link>
                  )}
                </div>
              )}
            </div>

            {/* 5. 연차 현황 (하위 메뉴 없는 단일 메뉴, 상위 그룹 메뉴와 동일 규격) */}
            <div className="pt-2 border-t border-black/[0.06]">
              <Link
                href="/leave"
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center justify-between w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold tracking-wide transition ${
                  isLeave
                    ? 'bg-[#007aff]/12 text-[#0071e3]'
                    : 'text-[#86868b] hover:text-[#1d1d1f] hover:bg-black/[0.04]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>연차 현황</span>
                </div>
              </Link>
            </div>
          </div>

          {/* 하단 웹메일 이동 (설치된 웹메일 PWA가 있으면 링크 캡처로 실행, 없으면 새 탭) */}
          <div className="pt-2 border-t border-black/[0.06] space-y-0.5">
            <a
              href={`${webmailUrl}/mail/inbox`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between px-3 py-1.5 rounded-lg text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04] transition"
            >
              <span className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>웹메일로 이동</span>
              </span>
              <ExternalLink className="h-3 w-3 text-[#86868b]" />
            </a>
            <a
              href={driveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between px-3 py-1.5 rounded-lg text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04] transition"
            >
              <span className="flex items-center gap-2">
                <HardDrive className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>드라이브로 이동</span>
              </span>
              <ExternalLink className="h-3 w-3 text-[#86868b]" />
            </a>
          </div>

          {/* Desktop Account Footer (apps/web UserSidebar와 동일 스타일) */}
          {user && (
            <div className="hidden lg:flex shrink-0 items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-black/[0.06] px-1">
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0071e3] text-[11px] font-bold text-white uppercase shadow-xs">
                  {user.name ? user.name.slice(0, 2) : 'US'}
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="text-xs font-semibold text-[#1d1d1f] truncate">{user.name}</div>
                  <div className="text-[11px] text-[#86868b] truncate">{user.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="로그아웃"
                aria-label="로그아웃"
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
