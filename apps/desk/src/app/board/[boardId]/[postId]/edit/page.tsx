'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { BoardPostDetailDto, BoardWithMyPermissionDto } from '@lemail/shared-types';
import { boardApi } from '../../../../../lib/boardApi';
import { PostEditorForm } from '../../../../../components/board/PostEditorForm';

export default function EditBoardPostPage() {
  const params = useParams<{ boardId: string; postId: string }>();
  const boardId = params?.boardId;
  const postId = params?.postId;

  const [board, setBoard] = useState<BoardWithMyPermissionDto | null>(null);
  const [post, setPost] = useState<BoardPostDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!boardId || !postId) return;
    setLoading(true);
    Promise.all([boardApi.getBoard(boardId), boardApi.getPost(boardId, postId)])
      .then(([b, p]) => {
        if (!p.isMine) {
          setError('이 게시글을 수정할 권한이 없습니다.');
        } else {
          setBoard(b);
          setPost(p);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : '게시글을 불러오지 못했습니다.');
      })
      .finally(() => setLoading(false));
  }, [boardId, postId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl py-16 text-center text-xs text-[#86868b]">
        게시글을 불러오는 중...
      </div>
    );
  }

  if (error || !board || !post) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-xs text-rose-700">
        <p>{error || '게시글을 찾을 수 없습니다.'}</p>
        <Link
          href={boardId ? `/board/${boardId}` : '/board'}
          className="mt-3 inline-block font-semibold text-[#0071e3] hover:underline"
        >
          목록으로 돌아가기
        </Link>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-white p-4 sm:p-6">
      <PostEditorForm board={board} existingPost={post} />
    </div>
  );
}
