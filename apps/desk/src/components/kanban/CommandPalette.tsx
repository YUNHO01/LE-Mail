'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, FolderKanban, CheckSquare, X, Loader2 } from 'lucide-react';
import type { DeskProjectDto, DeskTaskDto } from '@lemail/shared-types';
import { deskApi } from '../../lib/deskApi';

export const CommandPalette: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [projects, setProjects] = useState<DeskProjectDto[]>([]);
  const [tasks, setTasks] = useState<DeskTaskDto[]>([]);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) {
      setLoading(false);
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      setProjects([]);
      setTasks([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await deskApi.search(trimmed);
        if (!cancelled) {
          setProjects(res.projects);
          setTasks(res.tasks);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 backdrop-blur-xs pt-20 px-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-black/[0.1] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-black/[0.08] px-4 py-3">
          <Search className="h-4 w-4 text-[#86868b]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="프로젝트, 업무 번호(예: WEB-12), 제목 검색..."
            className="flex-1 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-md p-1 text-[#86868b] hover:bg-black/[0.05]"
            aria-label="검색 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {loading && (
            <div className="flex items-center justify-center gap-1.5 py-6 text-xs text-[#86868b]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
              <span>검색 중...</span>
            </div>
          )}

          {!loading && !query.trim() && (
            <div className="py-6 text-center text-xs text-[#86868b]">
              검색어를 입력하면 프로젝트와 업무를 빠르게 찾을 수 있습니다. (단축키: Ctrl/Cmd + K)
            </div>
          )}

          {!loading && query.trim() && projects.length === 0 && tasks.length === 0 && (
            <div className="py-6 text-center text-xs text-[#86868b]">
              일치하는 검색 결과가 없습니다.
            </div>
          )}

          {projects.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-[#86868b]">
                프로젝트
              </div>
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    router.push(`/kanban/projects/${p.projectKey}`);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#f5f5f7] transition"
                >
                  <FolderKanban className="h-4 w-4 text-[#0071e3]" />
                  <span className="font-semibold text-[#0071e3]">{p.projectKey}</span>
                  <span className="font-medium text-[#1d1d1f]">{p.name}</span>
                </button>
              ))}
            </div>
          )}

          {tasks.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-semibold text-[#86868b]">
                업무
              </div>
              {tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (t.projectKey) {
                      router.push(`/kanban/projects/${t.projectKey}?taskId=${t.id}`);
                    }
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#f5f5f7] transition"
                >
                  <CheckSquare className="h-4 w-4 text-[#86868b]" />
                  <span className="font-mono text-[11px] font-semibold text-[#0071e3]">
                    {t.projectKey}-{t.taskNumber}
                  </span>
                  <span className="truncate font-medium text-[#1d1d1f]">{t.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
