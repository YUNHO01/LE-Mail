'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Code2, Copy, Download, Eye, FileText, Loader2, X } from 'lucide-react';

export interface MarkdownPreviewTarget {
  fileName: string;
  url: string;
}

export function isMarkdownAttachment(fileName?: string | null, contentType?: string | null): boolean {
  const name = (fileName || '').trim().toLowerCase();
  const mime = (contentType || '').trim().toLowerCase();
  return name.endsWith('.md') || name.endsWith('.markdown') || mime.includes('text/markdown');
}

interface MarkdownPreviewModalProps {
  target: MarkdownPreviewTarget | null;
  onClose: () => void;
}

export function MarkdownPreviewModal({ target, onClose }: MarkdownPreviewModalProps) {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [copied, setCopied] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setContent('');
    setViewMode('rendered');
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
          throw new Error(`파일을 불러오지 못했습니다 (${res.status})`);
        }
        return res.text();
      })
      .then((text) => {
        if (!cancelled) {
          setContent(text);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '파일을 불러오지 못했습니다.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target || !mounted) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-3 sm:p-6 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${target.fileName} 미리보기`}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-black/[0.1] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] bg-[#f5f5f7]/80 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-[#0071e3]" />
            <span className="truncate text-sm font-semibold text-[#1d1d1f]">{target.fileName}</span>
            <span className="shrink-0 rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0071e3]">
              Markdown
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-black/[0.1] bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('rendered')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === 'rendered'
                    ? 'bg-[#0071e3] text-white'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>문서</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('raw')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === 'raw'
                    ? 'bg-[#0071e3] text-white'
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>원문</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!content}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04] disabled:opacity-40 transition"
              title="내용 복사"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copied ? '복사됨' : '복사'}</span>
            </button>
            <a
              href={target.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0071e3] hover:bg-[#0071e3]/5 transition"
              title="다운로드"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">다운로드</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.06] hover:text-[#1d1d1f] transition"
              title="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-xs text-[#6e6e73]">
              <Loader2 className="mb-2 h-6 w-6 animate-spin text-[#0071e3]" />
              <span>문서를 불러오는 중입니다...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          ) : viewMode === 'raw' ? (
            <pre className="whitespace-pre-wrap break-words rounded-xl border border-black/[0.08] bg-[#f5f5f7] p-4 font-mono text-xs leading-relaxed text-[#1d1d1f]">
              {content}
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
                    <th className="border-b border-r border-black/[0.08] px-3 py-2 text-[#1d1d1f] last:border-r-0 whitespace-nowrap">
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
                {content}
              </ReactMarkdown>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
