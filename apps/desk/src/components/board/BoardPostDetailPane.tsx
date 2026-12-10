'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  Eye,
  Flag,
  Heart,
  Paperclip,
  Pencil,
  Pin,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  BoardCommentDto,
  BoardPostDetailDto,
  BoardReadStatusResponse,
  BoardWithMyPermissionDto,
} from '@lemail/shared-types';
import { boardApi } from '../../lib/boardApi';
import { SelectDropdown } from '../common/SelectDropdown';
import {
  MarkdownPreviewModal,
  isMarkdownAttachment,
  type MarkdownPreviewTarget,
} from '../common/MarkdownPreviewModal';
import { PostCommentSection } from './PostCommentSection';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface BoardPostDetailPaneProps {
  boardId: string | null;
  postId: string | null;
  refreshKey?: number;
  onEditPost?: (post: BoardPostDetailDto, board: BoardWithMyPermissionDto) => void;
  onPostDeleted?: (postId: string) => void;
  onPostMutated?: () => void;
  onCloseMobile?: () => void;
  standalone?: boolean;
}

export const BoardPostDetailPane: React.FC<BoardPostDetailPaneProps> = ({
  boardId,
  postId,
  refreshKey = 0,
  onEditPost,
  onPostDeleted,
  onPostMutated,
  onCloseMobile,
  standalone = false,
}) => {
  const [board, setBoard] = useState<BoardWithMyPermissionDto | null>(null);
  const [post, setPost] = useState<BoardPostDetailDto | null>(null);
  const [comments, setComments] = useState<BoardCommentDto[]>([]);
  const [readStatus, setReadStatus] = useState<BoardReadStatusResponse | null>(null);
  const [readsModalOpen, setReadsModalOpen] = useState(false);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('부적절한 게시물 / 욕설·비방');
  const [reportDetail, setReportDetail] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [acknowledging, setAcknowledging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mdPreview, setMdPreview] = useState<MarkdownPreviewTarget | null>(null);

  const loadDetail = useCallback(async () => {
    if (!boardId || !postId) {
      setBoard(null);
      setPost(null);
      setComments([]);
      return;
    }
    setLoading(true);
    setError(null);
    setReportFeedback(null);
    try {
      const [b, detail, commentList] = await Promise.all([
        boardApi.getBoard(boardId),
        boardApi.getPost(boardId, postId),
        boardApi.listComments(boardId, postId),
      ]);
      setBoard(b);
      setPost(detail);
      setComments(commentList);
    } catch (err) {
      setError(err instanceof Error ? err.message : '게시글을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [boardId, postId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, refreshKey]);

  if (!boardId || !postId) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center text-[#86868b]">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#86868b]">
          <ClipboardList className="h-6 w-6" />
        </div>
        <p className="mt-3 text-xs font-medium text-[#424245]">게시글을 선택해 주세요</p>
        <p className="mt-1 text-[11px] text-[#86868b]">
          좌측 목록에서 게시글을 클릭하면 상세 내용과 댓글을 바로 확인할 수 있습니다.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[#86868b]">
        게시글을 불러오는 중...
      </div>
    );
  }

  if (error || !post || !board) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {error || '게시글을 찾을 수 없습니다.'}
        </div>
      </div>
    );
  }

  const canManage = board.myPermission === 'manage';
  const canEdit = post.isMine;
  const canDelete = post.isMine || canManage;
  const nonInlineAttachments = post.attachments.filter((a) => !a.isInline);
  const likeReaction = post.reactions.find((r) => r.emoji === 'like');

  const handleToggleLike = async () => {
    const reactions = await boardApi.toggleReaction(board.id, post.id, 'like');
    setPost((prev) =>
      prev
        ? {
            ...prev,
            reactions,
            reactionCount: reactions.reduce((sum, r) => sum + r.count, 0),
          }
        : prev,
    );
  };

  const handleToggleBookmark = async () => {
    const res = await boardApi.toggleBookmark(board.id, post.id);
    setPost((prev) => (prev ? { ...prev, isBookmarkedByMe: res.bookmarked } : prev));
    onPostMutated?.();
  };

  const handleAcknowledge = async () => {
    if (acknowledging) return;
    setAcknowledging(true);
    try {
      await boardApi.acknowledgePost(board.id, post.id);
      setPost((prev) => (prev ? { ...prev, isAcknowledgedByMe: true } : prev));
      window.dispatchEvent(new Event('board:refresh'));
      onPostMutated?.();
    } finally {
      setAcknowledging(false);
    }
  };

  const handleOpenReads = async () => {
    const res = await boardApi.getPostReads(board.id, post.id);
    setReadStatus(res);
    setReadsModalOpen(true);
  };

  const handleTogglePin = async () => {
    const res = await boardApi.togglePin(board.id, post.id);
    setPost((prev) => (prev ? { ...prev, isPinned: res.isPinned } : prev));
    onPostMutated?.();
  };

  const handleDelete = async () => {
    if (!window.confirm('이 게시글을 삭제하시겠습니까?')) return;
    await boardApi.deletePost(board.id, post.id);
    window.dispatchEvent(new Event('board:refresh'));
    onPostDeleted?.(post.id);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setReportSubmitting(true);
    setReportFeedback(null);
    try {
      await boardApi.reportPost(board.id, post.id, {
        reason: reportReason,
        detail: reportDetail.trim() || undefined,
      });
      setReportModalOpen(false);
      setReportDetail('');
      setReportFeedback('신고가 접수되었습니다. 관리자가 검토 후 조치합니다.');
    } catch (err) {
      setReportFeedback(err instanceof Error ? err.message : '신고 접수에 실패했습니다.');
    } finally {
      setReportSubmitting(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* 상단 툴바 (TaskDetailDrawer 헤더 규격과 통일) */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] px-5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: board.color || '#0071e3' }}
          />
          <Link
            href={`/board/${board.id}`}
            className="truncate text-xs font-semibold text-[#1d1d1f] hover:text-[#0071e3]"
          >
            {board.name}
          </Link>
          {post.prefix && (
            <span className="shrink-0 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-semibold text-[#424245]">
              {post.prefix}
            </span>
          )}
          {post.isPinned && (
            <span className="shrink-0 rounded bg-[#0071e3]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#0071e3]">
              공지
            </span>
          )}
          {post.isMustRead && (
            <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
              필독
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canManage && board.allowPin && (
            <button
              type="button"
              onClick={() => void handleTogglePin()}
              title={post.isPinned ? '공지 고정 해제' : '상단 공지 고정'}
              className={`rounded-lg p-1.5 transition ${
                post.isPinned
                  ? 'bg-[#007aff]/12 text-[#0071e3]'
                  : 'text-[#6e6e73] hover:bg-black/[0.05]'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}
          {canEdit &&
            (onEditPost ? (
              <button
                type="button"
                onClick={() => onEditPost(post, board)}
                title="수정"
                className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            ) : (
              <Link
                href={`/board/${board.id}/${post.id}/edit`}
                title="수정"
                className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </Link>
            ))}
          {canDelete && (
            <button
              type="button"
              onClick={() => void handleDelete()}
              title="삭제"
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-rose-50 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          {!standalone && (
            <Link
              href={`/board/${board.id}/${post.id}`}
              title="전체 화면으로 보기"
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] md:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* 본문 + 댓글 스크롤 영역 */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        {/* 제목 & 메타 */}
        <div className="border-b border-black/[0.07] pb-4">
          <h2 className="text-lg font-bold text-[#1d1d1f] leading-snug">{post.title}</h2>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#86868b]">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[#1d1d1f]">{post.authorName}</span>
              {post.authorDepartment && <span>· {post.authorDepartment}</span>}
              <span>· {new Date(post.publishedAt || post.createdAt).toLocaleString('ko-KR')}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <Eye className="h-3.5 w-3.5" />
                조회 {post.viewCount}
              </span>
              {(post.isMine || canManage) && (
                <button
                  type="button"
                  onClick={() => void handleOpenReads()}
                  className="inline-flex items-center gap-1 font-medium text-[#0071e3] hover:underline"
                >
                  <Users className="h-3.5 w-3.5" />
                  열람 현황
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 필독 공지 확인 바 */}
        {post.isMustRead && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 transition-colors ${
              post.isAcknowledgedByMe
                ? 'border-black/[0.07] bg-[#f5f5f7]/60'
                : 'border-[#0071e3]/20 bg-[#0071e3]/[0.04]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {post.isAcknowledgedByMe ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-[#0071e3]" />
              )}
              <span
                className={`text-xs font-medium ${
                  post.isAcknowledgedByMe ? 'text-[#6e6e73]' : 'text-[#1d1d1f]'
                }`}
              >
                {post.isAcknowledgedByMe
                  ? '필독 공지 확인을 완료했습니다.'
                  : '필독 공지입니다. 내용을 확인하신 후 확인 버튼을 눌러 주세요.'}
              </span>
            </div>
            {post.isAcknowledgedByMe ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1 text-xs font-medium text-[#424245]">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                필독 확인 완료
              </span>
            ) : (
              <button
                type="button"
                disabled={acknowledging}
                onClick={() => void handleAcknowledge()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0077ed] disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {acknowledging ? '처리 중...' : '필독 내용 확인 완료'}
              </button>
            )}
          </div>
        )}

        {/* HTML 본문 */}
        <div
          className="prose prose-sm max-w-none text-[13px] leading-relaxed text-[#1d1d1f]"
          dangerouslySetInnerHTML={{ __html: post.contentHtml }}
        />

        {/* 첨부파일 */}
        {nonInlineAttachments.length > 0 && (
          <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f]">
              <Paperclip className="h-3.5 w-3.5 text-[#0071e3]" />
              <span>첨부파일 ({nonInlineAttachments.length})</span>
            </div>
            <div className="space-y-1.5">
              {nonInlineAttachments.map((att) => {
                const isMd = isMarkdownAttachment(att.filename, att.contentType);
                const downloadUrl = boardApi.getAttachmentUrl(board.id, att.id);
                return (
                  <div
                    key={att.id}
                    className="flex items-center justify-between rounded-lg border border-black/[0.06] bg-white px-3 py-2 text-xs transition hover:border-[#0071e3]/40"
                  >
                    {isMd ? (
                      <button
                        type="button"
                        onClick={() => setMdPreview({ fileName: att.filename, url: downloadUrl })}
                        className="truncate text-left font-medium text-[#0071e3] hover:underline"
                        title="문서 미리보기"
                      >
                        {att.filename}
                      </button>
                    ) : (
                      <span className="truncate font-medium text-[#1d1d1f]">{att.filename}</span>
                    )}
                    <span className="inline-flex shrink-0 items-center gap-2 text-[11px] text-[#6e6e73] ml-2">
                      <span>{formatBytes(att.sizeBytes)}</span>
                      {isMd && (
                        <button
                          type="button"
                          onClick={() => setMdPreview({ fileName: att.filename, url: downloadUrl })}
                          className="rounded p-0.5 text-[#0071e3] hover:bg-black/[0.05]"
                          title="문서 미리보기"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <a
                        href={downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded p-0.5 text-[#0071e3] hover:bg-black/[0.05]"
                        title="다운로드"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 반응 / 북마크 / 신고 */}
        <div className="flex items-center justify-between border-y border-black/[0.07] py-3">
          <div className="flex items-center gap-2">
            {board.allowReactions && (
              <button
                type="button"
                onClick={() => void handleToggleLike()}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  likeReaction?.reactedByMe
                    ? 'border-rose-300 bg-rose-50 text-rose-600'
                    : 'border-black/[0.1] bg-white text-[#424245] hover:bg-black/[0.03]'
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${likeReaction?.reactedByMe ? 'fill-rose-500' : ''}`}
                />
                <span>좋아요 {likeReaction?.count ?? 0}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setReportFeedback(null);
                setReportModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-xs font-medium text-[#6e6e73] hover:bg-rose-50 hover:text-rose-600"
            >
              <Flag className="h-3.5 w-3.5" />
              신고
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleBookmark()}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              post.isBookmarkedByMe
                ? 'border-[#0071e3] bg-[#007aff]/10 text-[#0071e3]'
                : 'border-black/[0.1] bg-white text-[#424245] hover:bg-black/[0.03]'
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${post.isBookmarkedByMe ? 'fill-[#0071e3]' : ''}`}
            />
            <span>{post.isBookmarkedByMe ? '북마크됨' : '북마크'}</span>
          </button>
        </div>

        {reportFeedback && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800">
            {reportFeedback}
          </div>
        )}

        {/* 댓글 */}
        <PostCommentSection
          boardId={board.id}
          postId={post.id}
          comments={comments}
          allowComments={board.allowComments}
          allowAnonymous={board.allowAnonymous}
          canManage={canManage}
          onChanged={(next) => {
            setComments(next);
            onPostMutated?.();
          }}
        />
      </div>

      {/* 신고 모달 */}
      {reportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-[2px]"
          onClick={() => setReportModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#ff3b30]/12 text-[#ff3b30]">
                  <Flag className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-[14px] font-semibold text-[#1d1d1f]">게시글 신고</h3>
                  <p className="text-[11px] text-[#86868b]">부적절한 게시물을 관리자에게 신고합니다.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReport}>
              <div className="p-5 space-y-4">
                <div className="rounded-2xl bg-white border border-black/[0.08]">
                  <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
                    신고 정보
                  </div>
                  <div className="divide-y divide-black/[0.05] text-[13px]">
                    <div className="px-4 py-2.5 flex items-center gap-3">
                      <label className="text-[#86868b] text-xs w-16 shrink-0">사유</label>
                      <div className="flex-1 min-w-0">
                        <SelectDropdown
                          size="sm"
                          fullWidth
                          value={reportReason}
                          onChange={setReportReason}
                          options={[
                            { value: '부적절한 게시물 / 욕설·비방', label: '부적절한 게시물 / 욕설·비방' },
                            { value: '사내 보안·기밀 정보 유출', label: '사내 보안·기밀 정보 유출' },
                            { value: '스팸·광고성 게시물', label: '스팸·광고성 게시물' },
                            { value: '기타 규정 위반', label: '기타 규정 위반' },
                          ]}
                        />
                      </div>
                    </div>
                    <div className="p-3.5">
                      <label className="mb-1.5 block text-[11px] font-semibold text-[#6e6e73]">
                        상세 내용 (선택)
                      </label>
                      <textarea
                        value={reportDetail}
                        onChange={(e) => setReportDetail(e.target.value)}
                        rows={3}
                        placeholder="관리자가 검토할 수 있도록 구체적인 사유를 입력해 주세요."
                        className="w-full rounded-lg border border-black/[0.12] bg-white p-2.5 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none resize-none transition"
                      />
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 px-5 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
                <button
                  type="button"
                  onClick={() => setReportModalOpen(false)}
                  className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={reportSubmitting}
                  className="rounded-lg bg-[#ff3b30] px-4 py-2 text-xs font-medium text-white hover:bg-[#e0352b] shadow-xs transition active:scale-[0.98] disabled:opacity-50"
                >
                  {reportSubmitting ? '접수 중...' : '신고 접수'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 열람·필독 확인자 모달 */}
      {readsModalOpen && readStatus && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-black/[0.08] px-4 py-3">
              <h3 className="text-sm font-bold text-[#1d1d1f]">
                열람 현황 (열람 {readStatus.totalReadCount} · 필독 확인 {readStatus.acknowledgedCount})
              </h3>
              <button
                type="button"
                onClick={() => setReadsModalOpen(false)}
                className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 divide-y divide-black/[0.06] overflow-y-auto px-4 py-2">
              {readStatus.readers.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#86868b]">열람 기록이 없습니다.</p>
              ) : (
                readStatus.readers.map((r) => (
                  <div key={r.userId} className="flex items-center justify-between py-2 text-xs">
                    <div>
                      <span className="font-semibold text-[#1d1d1f]">{r.userName}</span>
                      {r.departmentName && (
                        <span className="ml-1 text-[11px] text-[#86868b]">
                          ({r.departmentName})
                        </span>
                      )}
                    </div>
                    <div className="text-right text-[11px] text-[#86868b]">
                      <div>열람: {new Date(r.readAt).toLocaleString('ko-KR')}</div>
                      {r.acknowledgedAt && (
                        <div className="font-semibold text-emerald-600">
                          확인: {new Date(r.acknowledgedAt).toLocaleString('ko-KR')}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      <MarkdownPreviewModal target={mdPreview} onClose={() => setMdPreview(null)} />
    </div>
  );
};
