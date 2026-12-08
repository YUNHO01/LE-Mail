'use client';

import React, { useMemo, useState } from 'react';
import { CornerDownRight, MessageSquare, Pencil, Send, Trash2 } from 'lucide-react';
import type { BoardCommentDto } from '@lemail/shared-types';
import { boardApi } from '../../lib/boardApi';

interface PostCommentSectionProps {
  boardId: string;
  postId: string;
  comments: BoardCommentDto[];
  allowComments: boolean;
  allowAnonymous: boolean;
  canManage: boolean;
  onChanged: (next: BoardCommentDto[]) => void;
}

export const PostCommentSection: React.FC<PostCommentSectionProps> = ({
  boardId,
  postId,
  comments,
  allowComments,
  allowAnonymous,
  canManage,
  onChanged,
}) => {
  const [content, setContent] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState('');
  const [replyAnonymous, setReplyAnonymous] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const rootComments = useMemo(
    () => comments.filter((c) => !c.parentId),
    [comments],
  );
  const repliesByParent = useMemo(() => {
    const map = new Map<string, BoardCommentDto[]>();
    comments
      .filter((c) => c.parentId)
      .forEach((c) => {
        const list = map.get(c.parentId!) || [];
        list.push(c);
        map.set(c.parentId!, list);
      });
    return map;
  }, [comments]);

  const reload = async () => {
    const fresh = await boardApi.listComments(boardId, postId);
    onChanged(fresh);
  };

  const handleSubmitRoot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);
    try {
      await boardApi.createComment(boardId, postId, {
        content: content.trim(),
        isAnonymous: allowAnonymous ? isAnonymous : false,
      });
      setContent('');
      await reload();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (parentId: string) => {
    if (!replyContent.trim()) return;
    setSubmitting(true);
    try {
      await boardApi.createComment(boardId, postId, {
        content: replyContent.trim(),
        parentId,
        isAnonymous: allowAnonymous ? replyAnonymous : false,
      });
      setReplyToId(null);
      setReplyContent('');
      await reload();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (commentId: string) => {
    if (!editingText.trim()) return;
    setSubmitting(true);
    try {
      await boardApi.updateComment(boardId, commentId, editingText.trim());
      setEditingId(null);
      setEditingText('');
      await reload();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (!window.confirm('이 댓글을 삭제하시겠습니까?')) return;
    await boardApi.deleteComment(boardId, commentId);
    await reload();
  };

  const renderItem = (c: BoardCommentDto, isReply: boolean) => {
    const canModify = !c.isDeleted && c.isMine;
    const isEditing = editingId === c.id;
    return (
      <div
        key={c.id}
        className={`rounded-xl border border-black/[0.06] p-3 ${
          isReply ? 'ml-6 bg-[#f5f5f7]/70' : 'bg-white'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            {isReply && <CornerDownRight className="h-3.5 w-3.5 text-[#86868b]" />}
            <span className="font-semibold text-[#1d1d1f]">{c.authorName}</span>
            {c.authorDepartment && (
              <span className="text-[11px] text-[#86868b]">· {c.authorDepartment}</span>
            )}
            <span className="text-[10px] text-[#86868b]">
              {new Date(c.createdAt).toLocaleString('ko-KR')}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {!isReply && allowComments && !c.isDeleted && (
              <button
                type="button"
                onClick={() => {
                  setReplyToId(replyToId === c.id ? null : c.id);
                  setReplyContent('');
                }}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                답글
              </button>
            )}
            {canModify && !isEditing && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(c.id);
                    setEditingText(c.content);
                  }}
                  className="rounded p-1 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
                  title="수정"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(c.id)}
                  className="rounded p-1 text-[#86868b] hover:bg-rose-50 hover:text-rose-600"
                  title="삭제"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </>
            )}
          </div>
        </div>

        {isEditing ? (
          <div className="mt-2 space-y-2">
            <textarea
              value={editingText}
              onChange={(e) => setEditingText(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="rounded-lg border border-black/[0.1] px-2.5 py-1 text-[11px]"
              >
                취소
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveEdit(c.id)}
                className="rounded-lg bg-[#0071e3] px-2.5 py-1 text-[11px] font-semibold text-white"
              >
                저장
              </button>
            </div>
          </div>
        ) : (
          <p
            className={`mt-1.5 text-xs whitespace-pre-wrap ${
              c.isDeleted || c.isBlinded ? 'italic text-[#86868b]' : 'text-[#424245]'
            }`}
          >
            {c.content}
          </p>
        )}

        {!isReply && replyToId === c.id && (
          <div className="mt-3 space-y-2 border-t border-black/[0.06] pt-2.5">
            <textarea
              value={replyContent}
              onChange={(e) => setReplyContent(e.target.value)}
              rows={2}
              placeholder="답글을 입력하세요..."
              className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
            />
            <div className="flex items-center justify-between">
              {allowAnonymous ? (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#6e6e73]">
                  <input
                    type="checkbox"
                    checked={replyAnonymous}
                    onChange={(e) => setReplyAnonymous(e.target.checked)}
                  />
                  익명 답글
                </label>
              ) : (
                <span />
              )}
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setReplyToId(null)}
                  className="rounded-lg border border-black/[0.1] px-2.5 py-1 text-[11px]"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={submitting || !replyContent.trim()}
                  onClick={() => void handleSubmitReply(c.id)}
                  className="rounded-lg bg-[#0071e3] px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                >
                  답글 등록
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-black/[0.08] bg-white p-5 shadow-xs">
      <h3 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-[#1d1d1f]">
        <MessageSquare className="h-4 w-4 text-[#0071e3]" />
        <span>댓글 ({comments.filter((c) => !c.isDeleted).length})</span>
      </h3>

      {allowComments ? (
        <form onSubmit={handleSubmitRoot} className="mb-4 space-y-2">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={3}
            placeholder="댓글을 입력하세요..."
            className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
          />
          <div className="flex items-center justify-between">
            {allowAnonymous ? (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#6e6e73]">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                />
                익명으로 작성
              </label>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={submitting || !content.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#0071e3] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              댓글 등록
            </button>
          </div>
        </form>
      ) : (
        <p className="mb-4 text-xs text-[#86868b]">이 게시판은 댓글 작성이 비활성화되어 있습니다.</p>
      )}

      {rootComments.length === 0 ? (
        <p className="py-6 text-center text-xs text-[#86868b]">첫 댓글을 남겨 보세요.</p>
      ) : (
        <div className="space-y-2.5">
          {rootComments.map((root) => (
            <div key={root.id} className="space-y-2">
              {renderItem(root, false)}
              {(repliesByParent.get(root.id) || []).map((reply) => renderItem(reply, true))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
