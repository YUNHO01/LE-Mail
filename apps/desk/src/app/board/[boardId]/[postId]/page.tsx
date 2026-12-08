'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { BoardPostDetailPane } from '../../../../components/board/BoardPostDetailPane';

export default function BoardPostDetailPage() {
  const params = useParams<{ boardId: string; postId: string }>();
  const router = useRouter();
  const boardId = params?.boardId || null;
  const postId = params?.postId || null;

  return (
    <div className="h-full w-full overflow-hidden bg-white">
      <BoardPostDetailPane
        boardId={boardId}
        postId={postId}
        standalone
        onPostDeleted={() => {
          router.push(boardId ? `/board/${boardId}` : '/board');
        }}
      />
    </div>
  );
}
