'use client';

import React, { useEffect, useState } from 'react';
import type { DriveItem } from '@lemail/shared-types';
import {
  X,
  Download,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCw,
  FileText,
} from 'lucide-react';

interface FilePreviewModalProps {
  item: DriveItem | null;
  files: DriveItem[];
  onSelect: (item: DriveItem) => void;
  onClose: () => void;
}

function getPreviewKind(item: DriveItem): 'image' | 'pdf' | 'video' | 'audio' | 'text' | 'other' {
  const mime = (item.mimeType || '').toLowerCase();
  const name = item.name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/.test(name)) return 'image';
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(name)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/.test(name)) return 'audio';
  if (
    mime.startsWith('text/') ||
    /\.(txt|md|json|ts|tsx|js|jsx|rs|py|css|html|csv|log|yaml|yml)$/.test(name)
  ) {
    return 'text';
  }
  return 'other';
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  item,
  files,
  onSelect,
  onClose,
}) => {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [textContent, setTextContent] = useState<string | null>(null);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setTextContent(null);
    if (!item) return;

    if (getPreviewKind(item) === 'text') {
      const token = typeof window !== 'undefined' ? localStorage.getItem('lemail_token') : null;
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      fetch(`/api/drive/files/${item.id}/content`, { credentials: 'include', headers })
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error('미리보기 로드 실패'))))
        .then(setTextContent)
        .catch(() => setTextContent('텍스트 파일을 불러올 수 없습니다.'));
    }
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;

  const kind = getPreviewKind(item);
  const currentIndex = files.findIndex((f) => f.id === item.id);
  const prevItem = currentIndex > 0 ? files[currentIndex - 1] : null;
  const nextItem =
    currentIndex >= 0 && currentIndex < files.length - 1 ? files[currentIndex + 1] : null;
  const contentUrl = `/api/drive/files/${item.id}/content`;
  const downloadUrl = `/api/drive/files/${item.id}/download`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/85 text-white backdrop-blur-md">
      {/* Top Bar */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">{item.name}</h2>
        </div>

        <div className="flex items-center gap-2">
          {kind === 'image' && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))}
                className="rounded-lg p-2 hover:bg-white/10"
                title="축소"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                className="rounded-lg p-2 hover:bg-white/10"
                title="확대"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="rounded-lg p-2 hover:bg-white/10"
                title="90도 회전"
              >
                <RotateCw className="h-4 w-4" />
              </button>
            </>
          )}
          <a
            href={downloadUrl}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>다운로드</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 hover:bg-white/10"
            title="닫기 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-6">
        {prevItem && (
          <button
            type="button"
            onClick={() => onSelect(prevItem)}
            className="absolute left-4 z-10 rounded-full bg-white/10 p-2.5 text-white backdrop-blur hover:bg-white/20"
            title="이전 파일"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {kind === 'image' && (
          <img
            src={contentUrl}
            alt={item.name}
            style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
            className="max-h-full max-w-full rounded-lg object-contain transition-transform duration-150"
          />
        )}

        {kind === 'pdf' && (
          <iframe
            src={contentUrl}
            title={item.name}
            className="h-full w-full max-w-5xl rounded-xl bg-white"
          />
        )}

        {kind === 'video' && (
          <video
            src={contentUrl}
            controls
            autoPlay={false}
            className="max-h-full max-w-full rounded-xl bg-black"
          />
        )}

        {kind === 'audio' && (
          <div className="w-full max-w-md rounded-2xl bg-white/10 p-8 text-center backdrop-blur">
            <p className="mb-4 truncate text-sm font-medium">{item.name}</p>
            <audio src={contentUrl} controls className="w-full" />
          </div>
        )}

        {kind === 'text' && (
          <pre className="h-full w-full max-w-4xl overflow-auto rounded-xl bg-slate-900 p-6 font-mono text-xs leading-relaxed text-slate-100">
            {textContent ?? '불러오는 중...'}
          </pre>
        )}

        {kind === 'other' && (
          <div className="rounded-2xl bg-white/10 p-8 text-center backdrop-blur">
            <FileText className="mx-auto mb-3 h-12 w-12 text-white/70" />
            <p className="text-sm font-semibold">{item.name}</p>
            <p className="mt-1 text-xs text-white/60">
              이 파일 형식은 인라인 미리보기를 지원하지 않습니다.
            </p>
            <a
              href={downloadUrl}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>파일 다운로드</span>
            </a>
          </div>
        )}

        {nextItem && (
          <button
            type="button"
            onClick={() => onSelect(nextItem)}
            className="absolute right-4 z-10 rounded-full bg-white/10 p-2.5 text-white backdrop-blur hover:bg-white/20"
            title="다음 파일"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
};
