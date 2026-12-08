'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  FileEdit,
  Filter,
  Lock,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type {
  BoardPostDetailDto,
  BoardPostDto,
  BoardPostListResponse,
  BoardWithMyPermissionDto,
} from '@lemail/shared-types';
import { BoardApiError, boardApi } from '../../../lib/boardApi';
import { SelectDropdown } from '../../../components/common/SelectDropdown';
import { BoardPostDetailPane } from '../../../components/board/BoardPostDetailPane';
import { PostEditorModal } from '../../../components/board/PostEditorModal';

type BoardGroupKey = 'pinned' | 'posts' | 'drafts';

function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('ko-KR', {
    month: '2-digit',
    day: '2-digit',
  });
}

export default function BoardDetailListPage() {
  const params = useParams<{ boardId: string }>();
  const boardId = params?.boardId;

  const [board, setBoard] = useState<BoardWithMyPermissionDto | null>(null);
  const [postResp, setPostResp] = useState<BoardPostListResponse | null>(null);
  const [drafts, setDrafts] = useState<BoardPostDto[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [prefixFilter, setPrefixFilter] = useState<string>('all');
  const [collapsed, setCollapsed] = useState<Record<BoardGroupKey, boolean>>({
    pinned: false,
    posts: false,
    drafts: true,
  });

  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<BoardPostDetailDto | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBoardAndPosts = useCallback(
    async (isRefresh = false) => {
      if (!boardId) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setForbidden(false);
      setError(null);
      try {
        const [b, list] = await Promise.all([
          boardApi.getBoard(boardId),
          boardApi.listPosts(boardId, { page: 1, pageSize: 100 }),
        ]);
        setBoard(b);
        setPostResp(list);
        if (b.myPermission === 'write' || b.myPermission === 'manage') {
          boardApi.listDrafts(boardId).then(setDrafts).catch(() => {});
        } else {
          setDrafts([]);
        }
      } catch (err) {
        if (err instanceof BoardApiError && err.status === 403) {
          setForbidden(true);
        } else {
          setError(err instanceof Error ? err.message : '게시판을 불러오지 못했습니다.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [boardId],
  );

  useEffect(() => {
    setSelectedPostId(null);
    setMobileDetailOpen(false);
    void loadBoardAndPosts();
  }, [loadBoardAndPosts]);

  const canWrite = board?.myPermission === 'write' || board?.myPermission === 'manage';

  const filterPost = useCallback(
    (p: BoardPostDto) => {
      if (prefixFilter === 'mustRead' && !p.isMustRead) return false;
      if (prefixFilter === 'pinned' && !p.isPinned) return false;
      if (
        prefixFilter !== 'all' &&
        prefixFilter !== 'mustRead' &&
        prefixFilter !== 'pinned' &&
        p.prefix !== prefixFilter
      ) {
        return false;
      }
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        (p.prefix || '').toLowerCase().includes(q)
      );
    },
    [searchQuery, prefixFilter],
  );

  const groups: { key: BoardGroupKey; title: string; items: BoardPostDto[] }[] = useMemo(() => {
    const items = (postResp?.items || []).filter(filterPost);
    const pinned = items.filter((p) => p.isPinned);
    const normal = items.filter((p) => !p.isPinned);
    const res: { key: BoardGroupKey; title: string; items: BoardPostDto[] }[] = [
      { key: 'pinned', title: '상단 고정 공지', items: pinned },
      { key: 'posts', title: '게시글', items: normal },
    ];
    if (canWrite && drafts.length > 0) {
      res.push({ key: 'drafts', title: '내 임시저장', items: drafts });
    }
    return res;
  }, [postResp, drafts, canWrite, filterPost]);

  const visibleCount = useMemo(
    () =>
      groups
        .filter((g) => g.key !== 'drafts')
        .reduce((acc, g) => acc + g.items.length, 0),
    [groups],
  );

  if (forbidden) {
    return (
      <div className="flex h-full items-center justify-center bg-white p-6">
        <div className="max-w-md rounded-2xl border border-black/[0.08] bg-white p-10 text-center shadow-xs">
          <Lock className="mx-auto h-8 w-8 text-[#86868b]" />
          <h2 className="mt-3 text-base font-bold text-[#1d1d1f]">접근 권한이 없습니다</h2>
          <p className="mt-1 text-xs text-[#86868b]">
            이 게시판에 접근할 권한이 부여되지 않았습니다. 관리자에게 권한을 요청해 주세요.
          </p>
          <Link
            href="/board"
            className="mt-4 inline-flex rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4]"
          >
            전체 최신글로 돌아가기
          </Link>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center bg-white p-6">
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-xs text-rose-700">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 (내 업무 홈과 동일 규격) */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        {/* 상단 타이틀 & 액션 */}
        <div className="flex items-start justify-between px-4 pt-3.5 pb-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: board?.color || '#0071e3' }}
              />
              <h1 className="truncate text-lg font-bold text-[#1d1d1f] leading-tight">
                {board?.name || '게시판'}
              </h1>
            </div>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              전체 {visibleCount}건{drafts.length > 0 ? ` · 임시저장 ${drafts.length}건` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canWrite && board && (
              <button
                type="button"
                onClick={() => {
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
              onClick={() => void loadBoardAndPosts(true)}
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
              placeholder="제목, 작성자 검색..."
              className="w-full rounded-lg border border-black/[0.08] bg-[#f5f5f7]/60 py-1.5 pl-8 pr-2.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="shrink-0">
            <SelectDropdown
              size="sm"
              triggerIcon={<Filter className="h-3.5 w-3.5 text-[#86868b]" />}
              value={prefixFilter}
              onChange={setPrefixFilter}
              align="right"
              options={[
                { value: 'all', label: '전체' },
                { value: 'pinned', label: '공지' },
                { value: 'mustRead', label: '필독' },
                ...(board?.prefixes || []).map((p) => ({ value: p, label: p })),
              ]}
            />
          </div>
        </div>

        {/* 접이식 그룹 목록 */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#86868b]">불러오는 중...</div>
          ) : visibleCount === 0 && drafts.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              표시할 게시글이 없습니다.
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
                        const isDraft = group.key === 'drafts';
                        const isSelected = !isDraft && selectedPostId === p.id;
                        return (
                          <button
                            key={`${group.key}-${p.id}`}
                            type="button"
                            onClick={() => {
                              if (isDraft && boardId) {
                                boardApi
                                  .getPost(boardId, p.id)
                                  .then((detail) => {
                                    setEditingPost(detail);
                                    setEditorOpen(true);
                                  })
                                  .catch(() => {});
                              } else {
                                setSelectedPostId(p.id);
                                setMobileDetailOpen(true);
                              }
                            }}
                            className={`flex w-full flex-col gap-1.5 px-4 py-2.5 text-left transition ${
                              isSelected ? 'bg-[#007aff]/10' : 'hover:bg-[#f5f5f7]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[11px] font-semibold text-[#0071e3]">
                                {isDraft ? (
                                  <span className="inline-flex items-center gap-1 text-amber-700">
                                    <FileEdit className="h-3 w-3" />
                                    임시저장
                                  </span>
                                ) : (
                                  p.prefix || board?.name || '일반'
                                )}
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
                                {!isDraft && (
                                  <span className="inline-flex items-center gap-0.5">
                                    <Eye className="h-3 w-3" />
                                    {p.viewCount}
                                  </span>
                                )}
                                <span>{formatShortDate(p.publishedAt || p.updatedAt)}</span>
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
          <span>{visibleCount > 0 ? `1-${visibleCount} / ${visibleCount}건` : '0건'}</span>
          <span>{board?.myPermission === 'read' ? '읽기 전용' : '작성 가능'}</span>
        </div>
      </section>

      {/* 우측 인라인 상세 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <BoardPostDetailPane
          boardId={boardId || null}
          postId={selectedPostId}
          refreshKey={detailRefreshKey}
          onEditPost={(postDetail) => {
            setEditingPost(postDetail);
            setEditorOpen(true);
          }}
          onPostDeleted={() => {
            setSelectedPostId(null);
            void loadBoardAndPosts(true);
          }}
          onPostMutated={() => void loadBoardAndPosts(true)}
        />
      </section>

      {/* 모바일 상세 오버레이 */}
      {mobileDetailOpen && selectedPostId && boardId && (
        <div className="fixed inset-0 z-40 bg-white md:hidden">
          <BoardPostDetailPane
            boardId={boardId}
            postId={selectedPostId}
            refreshKey={detailRefreshKey}
            onEditPost={(postDetail) => {
              setEditingPost(postDetail);
              setEditorOpen(true);
            }}
            onCloseMobile={() => setMobileDetailOpen(false)}
            onPostDeleted={() => {
              setMobileDetailOpen(false);
              setSelectedPostId(null);
              void loadBoardAndPosts(true);
            }}
            onPostMutated={() => void loadBoardAndPosts(true)}
          />
        </div>
      )}

      {/* 게시글 작성/수정 팝업 */}
      <PostEditorModal
        open={editorOpen}
        board={board}
        existingPost={editingPost}
        onClose={() => {
          setEditorOpen(false);
          setEditingPost(null);
        }}
        onSaved={(saved, asDraft) => {
          setEditorOpen(false);
          setEditingPost(null);
          void loadBoardAndPosts(true);
          if (!asDraft) {
            setSelectedPostId(saved.id);
            setDetailRefreshKey((k) => k + 1);
          }
        }}
      />
    </div>
  );
}
