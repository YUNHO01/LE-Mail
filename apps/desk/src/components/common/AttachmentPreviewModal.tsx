'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileImage,
  FileText,
  Loader2,
  Paperclip,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export type AttachmentPreviewKind = 'markdown' | 'image' | 'pdf' | 'text';

export interface AttachmentPreviewTarget {
  fileName: string;
  contentType?: string | null;
  url: string;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif']);
const TEXT_CODE_EXTS = new Set([
  'txt',
  'log',
  'json',
  'jsonl',
  'csv',
  'tsv',
  'yml',
  'yaml',
  'xml',
  'sql',
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'rs',
  'py',
  'go',
  'java',
  'kt',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'css',
  'scss',
  'html',
  'htm',
  'ini',
  'conf',
  'toml',
  'env',
  'gitignore',
  'dockerfile',
]);

function getExt(fileName?: string | null): string {
  const name = (fileName || '').trim().toLowerCase();
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1) : '';
}

export function getAttachmentPreviewKind(
  fileName?: string | null,
  contentType?: string | null,
): AttachmentPreviewKind | null {
  const name = (fileName || '').trim().toLowerCase();
  const mime = (contentType || '').trim().toLowerCase();
  const ext = getExt(name);

  if (ext === 'md' || ext === 'markdown' || mime.includes('text/markdown')) {
    return 'markdown';
  }
  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/x-yaml' ||
    TEXT_CODE_EXTS.has(ext)
  ) {
    return 'text';
  }
  return null;
}

export function isPreviewableAttachment(
  fileName?: string | null,
  contentType?: string | null,
): boolean {
  return getAttachmentPreviewKind(fileName, contentType) !== null;
}

interface AttachmentPreviewPaneProps {
  target: AttachmentPreviewTarget;
  onClose?: () => void;
  subtitle?: React.ReactNode;
  extraHeaderActions?: React.ReactNode;
  className?: string;
}

export function AttachmentPreviewPane({
  target,
  onClose,
  subtitle,
  extraHeaderActions,
  className = '',
}: AttachmentPreviewPaneProps) {
  const [textContent, setTextContent] = useState<string>('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mdMode, setMdMode] = useState<'rendered' | 'raw'>('rendered');
  const [zoom, setZoom] = useState<number>(100);
  const [copied, setCopied] = useState(false);

  const kind = getAttachmentPreviewKind(target.fileName, target.contentType);

  useEffect(() => {
    if (!kind) {
      setLoading(false);
      setError(null);
      setTextContent('');
      setBlobUrl(null);
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;

    setLoading(true);
    setError(null);
    setTextContent('');
    setBlobUrl(null);
    setMdMode('rendered');
    setZoom(100);
    setCopied(false);

    const headers: Record<string, string> = {};
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('lemail_token');
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }

    fetch(target.url, {
      credentials: 'include',
      cache: 'no-store',
      headers,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`파일을 불러올 수 없습니다 (HTTP ${res.status})`);
        }
        if (kind === 'markdown' || kind === 'text') {
          const raw = await res.text();
          if (cancelled) return;
          if (kind === 'text' && getExt(target.fileName) === 'json') {
            try {
              setTextContent(JSON.stringify(JSON.parse(raw), null, 2));
            } catch {
              setTextContent(raw);
            }
          } else {
            setTextContent(raw);
          }
        } else {
          const buf = await res.arrayBuffer();
          if (cancelled) return;
          const mime =
            kind === 'pdf'
              ? 'application/pdf'
              : target.contentType || res.headers.get('content-type') || 'application/octet-stream';
          const blob = new Blob([buf], { type: mime });
          createdUrl = URL.createObjectURL(blob);
          setBlobUrl(createdUrl);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '파일을 불러오지 못했습니다.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [target.url, target.fileName, target.contentType, kind]);

  const handleCopy = async () => {
    if (!textContent) return;
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const HeaderIcon =
    kind === 'image'
      ? FileImage
      : kind === 'text'
        ? FileCode2
        : kind === 'pdf' || kind === 'markdown'
          ? FileText
          : Paperclip;

  return (
    <div className={`flex flex-col overflow-hidden bg-white ${className}`}>
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-black/[0.07] bg-[#f9fafb] px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              kind ? 'bg-[#0071e3]/10 text-[#0071e3]' : 'bg-black/[0.06] text-[#6e6e73]'
            }`}
          >
            <HeaderIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-[#1d1d1f]">{target.fileName}</div>
            <div className="text-[11px] text-[#86868b]">
              {subtitle ??
                (kind === 'markdown'
                  ? 'Markdown 문서 미리보기'
                  : kind === 'image'
                    ? '이미지 미리보기'
                    : kind === 'pdf'
                      ? 'PDF 문서 뷰어'
                      : kind === 'text'
                        ? '텍스트 · 코드 · 로그 미리보기'
                        : '미리보기 미지원 형식 (다운로드 전용)')}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {extraHeaderActions}

          {kind === 'markdown' && (
            <div className="mr-1 inline-flex rounded-lg border border-black/[0.08] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setMdMode('rendered')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  mdMode === 'rendered'
                    ? 'bg-[#0071e3] text-white'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                미리보기
              </button>
              <button
                type="button"
                onClick={() => setMdMode('raw')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  mdMode === 'raw'
                    ? 'bg-[#0071e3] text-white'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                원본
              </button>
            </div>
          )}

          {kind === 'image' && (
            <div className="mr-1 inline-flex items-center gap-0.5 rounded-lg border border-black/[0.08] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(25, z - 25))}
                className="rounded-md p-1.5 text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
                title="축소"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center text-[11px] font-medium text-[#1d1d1f]">
                {zoom}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(300, z + 25))}
                className="rounded-md p-1.5 text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
                title="확대"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(100)}
                className="rounded-md p-1.5 text-[#6e6e73] hover:bg-black/[0.04] hover:text-[#1d1d1f]"
                title="원래 크기"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {(kind === 'markdown' || kind === 'text') && (
            <button
              type="button"
              onClick={handleCopy}
              disabled={!textContent}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] transition-colors hover:bg-black/[0.03] disabled:opacity-40"
              title="내용 복사"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  복사됨
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#6e6e73]" />
                  복사
                </>
              )}
            </button>
          )}

          <a
            href={target.url}
            download={target.fileName}
            className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] transition-colors hover:bg-black/[0.03]"
            title="다운로드"
          >
            <Download className="h-3.5 w-3.5 text-[#6e6e73]" />
            다운로드
          </a>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#86868b] transition-colors hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              title="닫기"
              aria-label="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-auto bg-white">
        {!kind ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black/[0.05] text-[#6e6e73]">
              <Paperclip className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#1d1d1f]">
                브라우저 미리보기를 지원하지 않는 파일 형식입니다
              </p>
              <p className="text-xs text-[#86868b]">
                Markdown, 이미지, PDF, 텍스트·코드·JSON·로그 외의 파일은 다운로드하여 열람하세요.
              </p>
            </div>
            <a
              href={target.url}
              download={target.fileName}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] transition"
            >
              <Download className="h-3.5 w-3.5" />
              파일 다운로드
            </a>
          </div>
        ) : loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[#86868b]">
            <Loader2 className="h-6 w-6 animate-spin text-[#0071e3]" />
            <span>파일을 불러오는 중...</span>
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-sm font-medium text-red-600">{error}</p>
            <a
              href={target.url}
              download={target.fileName}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4]"
            >
              <Download className="h-3.5 w-3.5" />
              다운로드로 열기
            </a>
          </div>
        ) : kind === 'markdown' ? (
          mdMode === 'raw' ? (
            <pre className="whitespace-pre-wrap break-words bg-[#f9fafb] p-6 font-mono text-[13px] leading-relaxed text-[#1d1d1f]">
              {textContent || '(빈 파일)'}
            </pre>
          ) : (
            <div className="markdown-preview px-8 py-6 text-[14px] leading-relaxed text-[#1d1d1f]">
              {textContent.trim() ? (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{textContent}</ReactMarkdown>
              ) : (
                <p className="text-sm text-[#86868b]">(내용이 없는 Markdown 파일입니다.)</p>
              )}
            </div>
          )
        ) : kind === 'text' ? (
          <pre className="min-h-full whitespace-pre-wrap break-words bg-[#f9fafb] p-6 font-mono text-[13px] leading-relaxed text-[#1d1d1f]">
            {textContent || '(빈 파일)'}
          </pre>
        ) : kind === 'image' && blobUrl ? (
          <div className="flex min-h-full items-center justify-center bg-[#f5f5f7] p-6">
            <img
              src={blobUrl}
              alt={target.fileName}
              style={{ width: `${zoom}%`, maxWidth: zoom === 100 ? '100%' : 'none' }}
              className="rounded-lg border border-black/[0.08] bg-white object-contain shadow-sm"
            />
          </div>
        ) : kind === 'pdf' && blobUrl ? (
          <div className="h-full w-full bg-[#f5f5f7] p-3">
            <iframe
              src={blobUrl}
              title={target.fileName}
              className="h-full w-full rounded-lg border border-black/[0.08] bg-white"
            />
          </div>
        ) : null}
      </div>

      <style jsx global>{`
        .markdown-preview h1 {
          font-size: 1.5rem;
          font-weight: 700;
          margin: 1.25rem 0 0.75rem;
          padding-bottom: 0.35rem;
          border-bottom: 1px solid rgba(0, 0, 0, 0.08);
        }
        .markdown-preview h1:first-child {
          margin-top: 0;
        }
        .markdown-preview h2 {
          font-size: 1.25rem;
          font-weight: 700;
          margin: 1.25rem 0 0.6rem;
          padding-bottom: 0.25rem;
          border-bottom: 1px solid rgba(0, 0, 0, 0.06);
        }
        .markdown-preview h3 {
          font-size: 1.05rem;
          font-weight: 600;
          margin: 1rem 0 0.45rem;
        }
        .markdown-preview p {
          margin: 0.55rem 0;
        }
        .markdown-preview ul {
          list-style-type: disc;
          padding-left: 1.5rem;
          margin: 0.55rem 0;
        }
        .markdown-preview ol {
          list-style-type: decimal;
          padding-left: 1.5rem;
          margin: 0.55rem 0;
        }
        .markdown-preview li {
          margin: 0.25rem 0;
        }
        .markdown-preview blockquote {
          border: 1px solid rgba(0, 113, 227, 0.2);
          background: #f5f7fa;
          padding: 0.55rem 0.9rem;
          margin: 0.75rem 0;
          color: #424245;
          border-radius: 0.5rem;
        }
        .markdown-preview code {
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 0.85em;
          background: rgba(0, 0, 0, 0.05);
          padding: 0.15rem 0.35rem;
          border-radius: 0.25rem;
        }
        .markdown-preview pre {
          background: #1e293b;
          color: #f8fafc;
          padding: 0.85rem 1rem;
          border-radius: 0.5rem;
          overflow-x: auto;
          margin: 0.75rem 0;
        }
        .markdown-preview pre code {
          background: transparent;
          padding: 0;
          color: inherit;
          font-size: 0.82rem;
        }
        .markdown-preview table {
          width: 100%;
          border-collapse: collapse;
          margin: 0.85rem 0;
          font-size: 0.88rem;
        }
        .markdown-preview th,
        .markdown-preview td {
          border: 1px solid rgba(0, 0, 0, 0.1);
          padding: 0.45rem 0.7rem;
          text-align: left;
        }
        .markdown-preview th {
          background: #f5f5f7;
          font-weight: 600;
        }
        .markdown-preview a {
          color: #0071e3;
          text-decoration: underline;
        }
        .markdown-preview hr {
          border: none;
          border-top: 1px solid rgba(0, 0, 0, 0.08);
          margin: 1.1rem 0;
        }
      `}</style>
    </div>
  );
}

interface AttachmentPreviewModalProps {
  target: AttachmentPreviewTarget | null;
  onClose: () => void;
}

export function AttachmentPreviewModal({ target, onClose }: AttachmentPreviewModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target || !mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${target.fileName} 미리보기`}
    >
      <div
        className="h-[88vh] w-full max-w-5xl"
        onClick={(e) => e.stopPropagation()}
      >
        <AttachmentPreviewPane
          target={target}
          onClose={onClose}
          className="h-full w-full rounded-2xl border border-black/[0.08] shadow-2xl"
        />
      </div>
    </div>,
    document.body,
  );
}
