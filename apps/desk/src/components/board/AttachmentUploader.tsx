'use client';

import React, { useRef, useState } from 'react';
import { AlertCircle, File, HardDrive, Loader2, Paperclip, X } from 'lucide-react';
import type { BoardAttachmentDto, DriveItem } from '@lemail/shared-types';
import { BoardApiError, boardApi } from '../../lib/boardApi';
import { DriveFilePickerModal } from '../common/DriveFilePickerModal';

interface AttachmentUploaderProps {
  boardId: string;
  postId?: string | null;
  maxAttachmentSizeMb?: number;
  attachments: BoardAttachmentDto[];
  onAdded: (att: BoardAttachmentDto) => void;
  onRemoved: (attId: string) => void;
  onQuotaError?: (message: string) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('파일을 읽을 수 없습니다.'));
    reader.readAsDataURL(file);
  });
}

function formatSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export const AttachmentUploader: React.FC<AttachmentUploaderProps> = ({
  boardId,
  postId,
  maxAttachmentSizeMb = 25,
  attachments,
  onAdded,
  onRemoved,
  onQuotaError,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleAttachments = attachments.filter((a) => !a.isInline);
  const isUploading = uploadingCount > 0;
  const totalBytes = visibleAttachments.reduce((acc, a) => acc + a.sizeBytes, 0);

  const uploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError(null);
    setUploadingCount((c) => c + files.length);

    for (const file of files) {
      if (file.size > maxAttachmentSizeMb * 1024 * 1024) {
        setError(
          `${file.name}: 파일 크기가 이 게시판의 최대 허용 용량(${maxAttachmentSizeMb} MB)을 초과했습니다.`,
        );
        setUploadingCount((c) => Math.max(0, c - 1));
        continue;
      }
      try {
        const contentBase64 = await fileToBase64(file);
        const uploaded = await boardApi.uploadAttachment(boardId, {
          postId: postId || null,
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          contentBase64,
          isInline: false,
        });
        onAdded(uploaded);
      } catch (err) {
        if (err instanceof BoardApiError && err.status === 403) {
          const msg =
            err.message ||
            '테넌트 스토리지 용량이 초과되어 파일을 업로드할 수 없습니다. 관리자에게 문의해 주세요.';
          setError(msg);
          onQuotaError?.(msg);
          break;
        }
        setError(err instanceof Error ? err.message : `${file.name} 업로드에 실패했습니다.`);
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }
  };

  const handleAttachFromDrive = async (items: DriveItem[]) => {
    if (items.length === 0) return;
    setError(null);
    const oversized = items.find((item) => item.sizeBytes > maxAttachmentSizeMb * 1024 * 1024);
    if (oversized) {
      throw new Error(
        `${oversized.name}: 파일 크기가 이 게시판의 최대 허용 용량(${maxAttachmentSizeMb} MB)을 초과했습니다.`,
      );
    }
    setUploadingCount((c) => c + items.length);
    try {
      const uploadedList = await boardApi.attachFromDrive(boardId, {
        driveItemIds: items.map((i) => i.id),
        postId: postId || null,
      });
      for (const att of uploadedList) {
        onAdded(att);
      }
    } catch (err) {
      if (err instanceof BoardApiError && err.status === 403) {
        const msg =
          err.message ||
          '테넌트 스토리지 용량이 초과되어 파일을 업로드할 수 없습니다. 관리자에게 문의해 주세요.';
        setError(msg);
        onQuotaError?.(msg);
      }
      throw err;
    } finally {
      setUploadingCount((c) => Math.max(0, c - items.length));
    }
  };

  const handleDelete = async (attId: string) => {
    await boardApi.deleteAttachment(boardId, attId);
    onRemoved(attId);
  };

  return (
    <div className="space-y-3">
      {/* Upload trigger button & Dropzone (웹메일 첨부 UI와 동일) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            void uploadFiles(e.dataTransfer.files);
          }
        }}
        className={`flex items-center justify-between rounded-xl border border-dashed px-4 py-3 transition-colors ${
          isDragging
            ? 'border-sky-500 bg-sky-50 text-sky-700'
            : 'border-slate-300 bg-slate-50/60 hover:bg-slate-50 text-slate-600'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 transition"
          >
            {isUploading ? (
              <Loader2 className="h-3.5 w-3.5 text-sky-600 animate-spin" />
            ) : (
              <Paperclip className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>{isUploading ? '파일 처리 중...' : '파일 첨부'}</span>
          </button>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => setDrivePickerOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 shadow-xs hover:bg-sky-100 disabled:opacity-50 transition"
          >
            <HardDrive className="h-3.5 w-3.5 text-sky-600" />
            <span>드라이브 파일 첨부</span>
          </button>
          <span className="text-xs text-slate-400 hidden sm:inline">
            {isUploading
              ? `첨부파일을 업로드하고 있습니다... (${uploadingCount}건 남음)`
              : `또는 여기에 파일을 끌어다 놓으세요 (파일당 최대 ${maxAttachmentSizeMb} MB)`}
          </span>
        </div>

        {visibleAttachments.length > 0 && (
          <div className="text-xs text-slate-500 font-medium">
            <span>{visibleAttachments.length}개 파일</span>
            <span className="ml-1 text-slate-400">({formatSize(totalBytes)})</span>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void uploadFiles(e.target.files);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }
          }}
          className="hidden"
        />
      </div>

      {error && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-rose-600 bg-rose-50 rounded-lg">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Attachment List (가로 칩 형태) */}
      {visibleAttachments.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {visibleAttachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1.5 pl-3 pr-2 shadow-xs text-xs text-slate-700 hover:border-slate-300 transition"
            >
              <File className="h-3.5 w-3.5 text-sky-600 shrink-0" />
              <span className="max-w-[180px] truncate font-medium" title={att.filename}>
                {att.filename}
              </span>
              <span className="text-slate-400 text-[11px]">({formatSize(att.sizeBytes)})</span>
              <button
                type="button"
                onClick={() => void handleDelete(att.id)}
                className="ml-1 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600 transition"
                title="첨부 취소"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <DriveFilePickerModal
        isOpen={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        onConfirm={handleAttachFromDrive}
        description={`선택한 드라이브 파일이 게시글 첨부파일로 복사되어 등록됩니다. (파일당 최대 ${maxAttachmentSizeMb} MB)`}
      />
    </div>
  );
};
