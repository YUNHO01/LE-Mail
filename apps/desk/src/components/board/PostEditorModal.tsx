'use client';

import React, { useEffect } from 'react';
import type { BoardPostDetailDto, BoardWithMyPermissionDto } from '@lemail/shared-types';
import { PostEditorForm } from './PostEditorForm';

interface PostEditorModalProps {
  open: boolean;
  board: BoardWithMyPermissionDto | null;
  existingPost?: BoardPostDetailDto | null;
  writableBoards?: BoardWithMyPermissionDto[];
  onBoardChange?: (boardId: string) => void;
  onClose: () => void;
  onSaved: (savedPost: BoardPostDetailDto, asDraft: boolean) => void;
}

export const PostEditorModal: React.FC<PostEditorModalProps> = ({
  open,
  board,
  existingPost,
  writableBoards,
  onBoardChange,
  onClose,
  onSaved,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || !board) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-5xl h-[88vh] max-h-[900px] overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl">
        <PostEditorForm
          key={existingPost?.id || 'new'}
          board={board}
          existingPost={existingPost}
          mode="modal"
          writableBoards={writableBoards}
          onBoardChange={onBoardChange}
          onCancel={onClose}
          onSaved={onSaved}
        />
      </div>
    </div>
  );
};
