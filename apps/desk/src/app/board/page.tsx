'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  Filter,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type {
  BoardFeedResponse,
  BoardPostDetailDto,
  BoardPostDto,
  BoardWithMyPermissionDto,
} from '@lemail/shared-types';
import { boardApi } from '../../lib/boardApi';
import { SelectDropdown } from '../../components/common/SelectDropdown';
import { BoardPostDetailPane } from '../../components/board/BoardPostDetailPane';
import { PostEditorModal } from '../../components/board/PostEditorModal';

type FeedGroupKey = 'mustRead' | 'recent' | 'bookmarks';

function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('ko-KR', {
    month: '2-digit',
    day: '2-digit',
  });
}

export default function BoardHomePage() {
  const [boards, setBoards] = useState<BoardWithMyPermissionDto[]>([]);
  const [feed, setFeed] = useState<BoardFeedResponse | null>(null);
  const [bookmarks, setBookmarks] = useState<BoardPostDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<string>('all');
  const [collapsed, setCollapsed] = useState<Record<FeedGroupKey, boolean>>({
    mustRead: false,
    recent: false,
    bookmarks: false,
  });

  const [selected, setSelected] = useState<{ boardId: string; postId: string } | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorBoardId, setEditorBoardId] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<BoardPostDetailDto | null>(null);

  const writableBoards = useMemo(
    () => boards.filter((b) => b.myPermission === 'write' || b.myPermission === 'manage'),
    [boards],
  );
  const activeEditorBoard = useMemo(
    () =>
      boards.find((b) => b.id === editorBoardId) ||
      writableBoards[0] ||
      null,
    [boards, editorBoardId, writableBoards],
  );

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [boardList, feedResp, bookmarkList] = await Promise.all([
        boardApi.listBoards(),
        boardApi.getFeed({ page: 1, pageSize: 50 }),
        boardApi.listBookmarks().catch(() => [] as BoardPostDto[]),
      ]);
      setBoards(boardList);
      setFeed(feedResp);
      setBookmarks(bookmarkList);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filterPost = useCallback(
    (p: BoardPostDto) => {
      if (filterMode === 'mustRead' && !p.isMustRead) return false;
      if (filterMode === 'bookmarks' && !p.isBookmarkedByMe) return false;
      if (filterMode.startsWith('board:') && p.boardId !== filterMode.slice('board:'.length)) {
        return false;
      }
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        (p.boardName || '').toLowerCase().includes(q) ||
        (p.prefix || '').toLowerCase().includes(q)
      );
    },
    [searchQuery, filterMode],
  );

  const groups: { key: FeedGroupKey; title: string; items: BoardPostDto[] }[] = useMemo(() => {
    if (filterMode === 'bookmarks') {
      return [
        { key: 'bookmarks', title: '북마크', items: bookmarks.filter(filterPost) },
      ];
    }
    const seen = new Set<string>();
    const dedupe = (list: BoardPostDto[]) =>
      list.filter(filterPost).filter((p) => {
        if (seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
      });

    return [
      { key: 'mustRead', title: '미확인 필독 공지', items: dedupe(feed?.mustReadUnread || []) },
      { key: 'recent', title: '전체 최신글', items: dedupe(feed?.recentPosts || []) },
    ];
  }, [feed, bookmarks, filterMode, filterPost]);

  const totalCount = useMemo(
    () => groups.reduce((acc, g) => acc + g.items.length, 0),
    [groups],
  );
  const unreadMustReadCount = feed?.mustReadUnread.length ?? 0;

  const handleSelectPost = (post: BoardPostDto) => {
    setSelected({ boardId: post.boardId, postId: post.id });
    setMobileDetailOpen(true);
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 (내 업무 홈과 동일 규격) */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        {/* 상단 타이틀 & 액션 */}
        <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">전체 최신글</h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              전체 {totalCount}건 · 미확인 필독 {unreadMustReadCount}건
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {writableBoards.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const preferredId = filterMode.startsWith('board:')
                    ? filterMode.slice('board:'.length)
                    : null;
                  const preferredBoard = preferredId
                    ? writableBoards.find((b) => b.id === preferredId)
                    : null;
                  setEditorBoardId(preferredBoard?.id || writableBoards[0].id);
                  setEditingPost(null);
                  setEditorOpen(true);
                }}
                title="새 게시글 작성"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.05] transition"
              >
                <Plus className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>글쓰기</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              title="새로고침"
              aria-label="새로고침"
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-[#0071e3]' : ''}`} />
            </button>
          </div>
        </div>

        {/* 검색 & 필터 바 */}
        <div className="flex items-center gap-2 border-b border-black/[0.06] px-3.5 pb-3">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#86868b]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="제목, 작성자, 게시판 검색..."
              className="w-full rounded-lg border border-black/[0.08] bg-[#f5f5f7]/60 py-1.5 pl-8 pr-2.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="shrink-0">
            <SelectDropdown
              size="sm"
              triggerIcon={<Filter className="h-3.5 w-3.5 text-[#86868b]" />}
              value={filterMode}
              onChange={setFilterMode}
              align="right"
              options={[
                { value: 'all', label: '전체' },
                { value: 'mustRead', label: '필독 공지' },
                { value: 'bookmarks', label: '북마크' },
                ...boards.map((b) => ({ value: `board:${b.id}`, label: b.name })),
              ]}
            />
          </div>
        </div>

        {/* 접이식 그룹 목록 */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#86868b]">불러오는 중...</div>
          ) : totalCount === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              {boards.length === 0
                ? '접근 가능한 게시판이 없습니다.'
                : '표시할 게시글이 없습니다.'}
            </div>
          ) : (
            groups.map((group) => {
              if (group.items.length === 0) return null;
              const isCollapsed = collapsed[group.key];
              return (
                <div key={group.key} className="border-b border-black/[0.05]">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                    }
                    className="flex w-full items-center justify-between bg-[#f5f5f7]/40 px-3.5 py-1.5 text-[11px] font-semibold text-[#6e6e73] hover:bg-[#f5f5f7]/80 transition"
                  >
                    <span>
                      {group.title}{' '}
                      <span className="ml-1 text-[#86868b]">{group.items.length}</span>
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        isCollapsed ? '-rotate-90' : 'rotate-0'
                      }`}
                    />
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-black/[0.05]">
                      {group.items.map((p) => {
                        const isSelected = selected?.postId === p.id;
                        return (
                          <button
                            key={`${group.key}-${p.id}`}
                            type="button"
                            onClick={() => handleSelectPost(p)}
                            className={`flex w-full flex-col gap-1.5 px-4 py-2.5 text-left transition ${
                              isSelected ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[11px] font-semibold text-[#0071e3]">
                                {p.boardName || '게시판'}
                                {p.prefix ? ` · ${p.prefix}` : ''}
                              </span>
                              <div className="flex shrink-0 items-center gap-1">
                                {p.isPinned && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-[#0071e3]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#0071e3]">
                                    <Pin className="h-2.5 w-2.5" />
                                    공지
                                  </span>
                                )}
                                {p.isMustRead && (
                                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                    필독
                                  </span>
                                )}
                                {p.isMustRead && p.isAcknowledgedByMe && (
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                )}
                              </div>
                            </div>

                            <div
                              className={`truncate text-xs ${
                                p.isBlinded
                                  ? 'italic text-[#86868b]'
                                  : p.isReadByMe
                                    ? 'font-medium text-[#6e6e73]'
                                    : 'font-semibold text-[#1d1d1f]'
                              }`}
                            >
                              {p.title}
                            </div>

                            <div className="flex items-center justify-between gap-2 text-[10px] text-[#86868b]">
                              <span className="truncate">{p.authorName}</span>
                              <div className="flex shrink-0 items-center gap-2">
                                {Boolean(p.attachmentCount && p.attachmentCount > 0) && (
                                  <Paperclip className="h-3 w-3" />
                                )}
                                {p.commentCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5 font-semibold text-[#0071e3]">
                                    <MessageSquare className="h-3 w-3" />
                                    {p.commentCount}
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-0.5">
                                  <Eye className="h-3 w-3" />
                                  {p.viewCount}
                                </span>
                                <span>{formatShortDate(p.publishedAt || p.createdAt)}</span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* 하단 건수 바 */}
        <div className="flex h-8 shrink-0 items-center justify-between border-t border-black/[0.08] px-3.5 text-[11px] text-[#86868b]">
          <span>{totalCount > 0 ? `1-${totalCount} / ${totalCount}건` : '0건'}</span>
          <span>게시판 {boards.length}개</span>
        </div>
      </section>

      {/* 우측 인라인 상세 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <BoardPostDetailPane
          boardId={selected?.boardId || null}
          postId={selected?.postId || null}
          refreshKey={detailRefreshKey}
          onEditPost={(postDetail, postBoard) => {
            setEditorBoardId(postBoard.id);
            setEditingPost(postDetail);
            setEditorOpen(true);
          }}
          onPostDeleted={() => {
            setSelected(null);
            void loadData(true);
          }}
          onPostMutated={() => void loadData(true)}
        />
      </section>

      {/* 모바일 상세 오버레이 */}
      {mobileDetailOpen && selected && (
        <div className="fixed inset-0 z-40 bg-white md:hidden">
          <BoardPostDetailPane
            boardId={selected.boardId}
            postId={selected.postId}
            refreshKey={detailRefreshKey}
            onEditPost={(postDetail, postBoard) => {
              setEditorBoardId(postBoard.id);
              setEditingPost(postDetail);
              setEditorOpen(true);
            }}
            onCloseMobile={() => setMobileDetailOpen(false)}
            onPostDeleted={() => {
              setMobileDetailOpen(false);
              setSelected(null);
              void loadData(true);
            }}
            onPostMutated={() => void loadData(true)}
          />
        </div>
      )}

      {/* 게시글 작성/수정 팝업 */}
      <PostEditorModal
        open={editorOpen}
        board={activeEditorBoard}
        existingPost={editingPost}
        writableBoards={writableBoards}
        onBoardChange={(nextBoardId) => setEditorBoardId(nextBoardId)}
        onClose={() => {
          setEditorOpen(false);
          setEditingPost(null);
        }}
        onSaved={(saved, asDraft) => {
          setEditorOpen(false);
          setEditingPost(null);
          void loadData(true);
          if (!asDraft) {
            setSelected({ boardId: saved.boardId, postId: saved.id });
            setDetailRefreshKey((k) => k + 1);
          }
        }}
      />
    </div>
  );
}
