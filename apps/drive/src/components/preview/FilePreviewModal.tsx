'use client';

import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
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
  Eye,
  Code2,
  Copy,
  Check,
  Braces,
} from 'lucide-react';

interface FilePreviewModalProps {
  item: DriveItem | null;
  files: DriveItem[];
  onSelect: (item: DriveItem) => void;
  onClose: () => void;
}

function getPreviewKind(
  item: DriveItem,
): 'image' | 'pdf' | 'video' | 'audio' | 'markdown' | 'json' | 'text' | 'other' {
  const mime = (item.mimeType || '').toLowerCase();
  const name = item.name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/.test(name)) return 'image';
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(name)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/.test(name)) return 'audio';
  if (mime.includes('text/markdown') || /\.(md|markdown)$/.test(name)) return 'markdown';
  if (mime === 'application/json' || mime.endsWith('+json') || /\.json$/.test(name)) return 'json';
  if (
    mime.startsWith('text/') ||
    /\.(txt|ts|tsx|js|jsx|rs|py|css|html|csv|log|yaml|yml)$/.test(name)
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
  const [mdViewMode, setMdViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [jsonFormatted, setJsonFormatted] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setTextContent(null);
    setMdViewMode('rendered');
    setJsonFormatted(false);
    setCopied(false);
    if (!item) return;

    const previewKind = getPreviewKind(item);
    if (previewKind === 'text' || previewKind === 'markdown' || previewKind === 'json') {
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

  let formattedJsonText: string | null = textContent;
  let jsonParseError = false;
  if (kind === 'json' && textContent !== null && jsonFormatted) {
    try {
      formattedJsonText = JSON.stringify(JSON.parse(textContent), null, 2);
    } catch {
      jsonParseError = true;
      formattedJsonText = textContent;
    }
  }

  const handleCopyText = async (value: string | null) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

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
          {kind === 'markdown' && (
            <>
              <div className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMdViewMode('rendered')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                    mdViewMode === 'rendered'
                      ? 'bg-[#0071e3] text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>문서</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMdViewMode('raw')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                    mdViewMode === 'raw'
                      ? 'bg-[#0071e3] text-white'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>원문</span>
                </button>
              </div>
              <button
                type="button"
                disabled={!textContent}
                onClick={() => handleCopyText(textContent)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/20 disabled:opacity-40"
                title="내용 복사"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{copied ? '복사됨' : '복사'}</span>
              </button>
            </>
          )}
          {kind === 'json' && (
            <>
              <button
                type="button"
                disabled={!textContent}
                onClick={() => setJsonFormatted((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                  jsonFormatted
                    ? 'border-[#0071e3] bg-[#0071e3] text-white'
                    : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
                }`}
                title="JSON 포맷팅 전환"
              >
                <Braces className="h-3.5 w-3.5" />
                <span>{jsonFormatted ? '원문' : '포맷팅'}</span>
              </button>
              <button
                type="button"
                disabled={!formattedJsonText}
                onClick={() => handleCopyText(formattedJsonText)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/20 disabled:opacity-40"
                title="내용 복사"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{copied ? '복사됨' : '복사'}</span>
              </button>
            </>
          )}
          {kind === 'text' && (
            <button
              type="button"
              disabled={!textContent}
              onClick={() => handleCopyText(textContent)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/20 disabled:opacity-40"
              title="내용 복사"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copied ? '복사됨' : '복사'}</span>
            </button>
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

        {kind === 'markdown' && (
          <div className="h-full w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-6 text-[#1d1d1f] shadow-xl sm:p-8">
            {textContent === null ? (
              <div className="flex h-full items-center justify-center text-xs text-[#6e6e73]">
                문서를 불러오는 중입니다...
              </div>
            ) : mdViewMode === 'raw' ? (
              <pre className="whitespace-pre-wrap break-words rounded-xl border border-black/[0.08] bg-[#f5f5f7] p-4 font-mono text-xs leading-relaxed text-[#1d1d1f]">
                {textContent}
              </pre>
            ) : (
              <div className="text-[14px] leading-relaxed text-[#1d1d1f]">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    h1: ({ children }) => (
                      <h1 className="mb-4 mt-2 border-b border-black/[0.08] pb-2 text-xl font-bold text-[#1d1d1f]">
                        {children}
                      </h1>
                    ),
                    h2: ({ children }) => (
                      <h2 className="mb-3 mt-6 border-b border-black/[0.06] pb-1.5 text-lg font-bold text-[#1d1d1f]">
                        {children}
                      </h2>
                    ),
                    h3: ({ children }) => (
                      <h3 className="mb-2 mt-4 text-base font-semibold text-[#1d1d1f]">{children}</h3>
                    ),
                    h4: ({ children }) => (
                      <h4 className="mb-1.5 mt-3 text-sm font-semibold text-[#1d1d1f]">{children}</h4>
                    ),
                    p: ({ children }) => <p className="mb-3 leading-relaxed">{children}</p>,
                    ul: ({ children }) => <ul className="mb-3 list-disc space-y-1 pl-5">{children}</ul>,
                    ol: ({ children }) => <ol className="mb-3 list-decimal space-y-1 pl-5">{children}</ol>,
                    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                    blockquote: ({ children }) => (
                      <blockquote className="my-3 rounded-xl border border-[#0071e3]/20 bg-[#f5f5f7]/70 px-4 py-2.5 text-sm text-[#424245]">
                        {children}
                      </blockquote>
                    ),
                    hr: () => <hr className="my-5 border-black/[0.08]" />,
                    a: ({ href, children }) => (
                      <a
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#0071e3] underline underline-offset-2 hover:text-[#005bb5]"
                      >
                        {children}
                      </a>
                    ),
                    table: ({ children }) => (
                      <div className="my-4 overflow-x-auto rounded-xl border border-black/[0.1]">
                        <table className="min-w-full border-collapse text-left text-xs">{children}</table>
                      </div>
                    ),
                    thead: ({ children }) => <thead className="bg-[#f5f5f7] font-semibold">{children}</thead>,
                    th: ({ children }) => (
                      <th className="whitespace-nowrap border-b border-r border-black/[0.08] px-3 py-2 text-[#1d1d1f] last:border-r-0">
                        {children}
                      </th>
                    ),
                    td: ({ children }) => (
                      <td className="border-b border-r border-black/[0.06] px-3 py-2 align-top text-[#1d1d1f] last:border-r-0">
                        {children}
                      </td>
                    ),
                    pre: ({ children }) => (
                      <pre className="my-3 overflow-x-auto rounded-xl border border-black/[0.08] bg-[#1d1d1f] p-3.5 font-mono text-xs leading-relaxed text-[#f5f5f7]">
                        {children}
                      </pre>
                    ),
                    code: ({ className, children }) => {
                      const isBlock = Boolean(className);
                      if (isBlock) {
                        return <code className={className}>{children}</code>;
                      }
                      return (
                        <code className="rounded bg-black/[0.06] px-1.5 py-0.5 font-mono text-[12px] text-[#c7254e]">
                          {children}
                        </code>
                      );
                    },
                  }}
                >
                  {textContent}
                </ReactMarkdown>
              </div>
            )}
          </div>
        )}

        {kind === 'json' && (
          <div className="flex h-full w-full max-w-4xl flex-col gap-2">
            {jsonParseError && (
              <div className="rounded-xl border border-amber-400/30 bg-amber-500/15 px-4 py-2 text-xs text-amber-200">
                유효한 JSON 형식이 아니어서 포맷팅할 수 없습니다. 원문을 표시합니다.
              </div>
            )}
            <pre className="min-h-0 flex-1 overflow-auto rounded-xl bg-slate-900 p-6 font-mono text-xs leading-relaxed text-slate-100">
              {formattedJsonText ?? '불러오는 중...'}
            </pre>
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
