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
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-2 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${target.fileName} 미리보기`}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-[#007AFF]" />
            <span className="truncate text-xs sm:text-sm font-semibold text-slate-900">{target.fileName}</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setViewMode('rendered')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  viewMode === 'rendered'
                    ? 'bg-[#007AFF] text-white'
                    : 'text-slate-600'
                }`}
              >
                <Eye className="h-3 w-3" />
                <span>문서</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('raw')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  viewMode === 'raw'
                    ? 'bg-[#007AFF] text-white'
                    : 'text-slate-600'
                }`}
              >
                <Code2 className="h-3 w-3" />
                <span>원문</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!content}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 disabled:opacity-40"
              title="내용 복사"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <a
              href={target.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-[#007AFF]"
              title="다운로드"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/60"
              title="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-slate-500">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#007AFF]" />
              <span>문서를 불러오는 중입니다...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          ) : viewMode === 'raw' ? (
            <pre className="whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-800">
              {content}
            </pre>
          ) : (
            <div className="text-[14px] leading-relaxed text-slate-800">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  h1: ({ children }) => (
                    <h1 className="mb-3 mt-1 border-b border-slate-200 pb-2 text-lg font-bold text-slate-900">
                      {children}
                    </h1>
                  ),
                  h2: ({ children }) => (
                    <h2 className="mb-2.5 mt-5 border-b border-slate-100 pb-1 text-base font-bold text-slate-900">
                      {children}
                    </h2>
                  ),
                  h3: ({ children }) => (
                    <h3 className="mb-2 mt-3.5 text-sm font-semibold text-slate-900">{children}</h3>
                  ),
                  p: ({ children }) => <p className="mb-2.5 leading-relaxed">{children}</p>,
                  ul: ({ children }) => <ul className="mb-2.5 list-disc space-y-1 pl-5">{children}</ul>,
                  ol: ({ children }) => <ol className="mb-2.5 list-decimal space-y-1 pl-5">{children}</ol>,
                  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                  blockquote: ({ children }) => (
                    <blockquote className="my-2.5 rounded-xl border border-[#007AFF]/20 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                      {children}
                    </blockquote>
                  ),
                  hr: () => <hr className="my-4 border-slate-200" />,
                  a: ({ href, children }) => (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#007AFF] underline underline-offset-2"
                    >
                      {children}
                    </a>
                  ),
                  table: ({ children }) => (
                    <div className="my-3 overflow-x-auto rounded-xl border border-slate-200">
                      <table className="min-w-full border-collapse text-left text-xs">{children}</table>
                    </div>
                  ),
                  thead: ({ children }) => <thead className="bg-slate-50 font-semibold">{children}</thead>,
                  th: ({ children }) => (
                    <th className="border-b border-r border-slate-200 px-2.5 py-1.5 text-slate-900 last:border-r-0 whitespace-nowrap">
                      {children}
                    </th>
                  ),
                  td: ({ children }) => (
                    <td className="border-b border-r border-slate-100 px-2.5 py-1.5 align-top text-slate-800 last:border-r-0">
                      {children}
                    </td>
                  ),
                  pre: ({ children }) => (
                    <pre className="my-2.5 overflow-x-auto rounded-xl bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
                      {children}
                    </pre>
                  ),
                  code: ({ className, children }) => {
                    const isBlock = Boolean(className);
                    if (isBlock) {
                      return <code className={className}>{children}</code>;
                    }
                    return (
                      <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-rose-600">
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
