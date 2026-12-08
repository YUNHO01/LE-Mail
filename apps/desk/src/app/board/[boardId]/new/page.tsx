'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { BoardWithMyPermissionDto } from '@lemail/shared-types';
import { boardApi } from '../../../../lib/boardApi';
import { PostEditorForm } from '../../../../components/board/PostEditorForm';

export default function NewBoardPostPage() {
  const params = useParams<{ boardId: string }>();
  const boardId = params?.boardId;

  const [board, setBoard] = useState<BoardWithMyPermissionDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!boardId) return;
    setLoading(true);
    boardApi
      .getBoard(boardId)
      .then((b) => {
        if (b.myPermission !== 'write' && b.myPermission !== 'manage') {
          setError('이 게시판에 글을 작성할 권한이 없습니다.');
        } else {
          setBoard(b);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : '게시판을 불러오지 못했습니다.');
      })
      .finally(() => setLoading(false));
  }, [boardId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl py-16 text-center text-xs text-[#86868b]">
        불러오는 중...
      </div>
    );
  }

  if (error || !board) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-xs text-rose-700">
        <p>{error || '접근할 수 없습니다.'}</p>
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
      <PostEditorForm board={board} />
    </div>
  );
}
