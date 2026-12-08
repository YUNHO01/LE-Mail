'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { FolderKanban, Plus } from 'lucide-react';
import type { DeskProjectDto } from '@lemail/shared-types';
import { deskApi } from '../../../lib/deskApi';
import { VISIBILITY_LABELS } from '../../../lib/labels';
import { CreateProjectModal } from '../../../components/kanban/CreateProjectModal';

export default function KanbanProjectsPage() {
  const [projects, setProjects] = useState<DeskProjectDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const loadProjects = () => {
    setLoading(true);
    deskApi
      .listProjects()
      .then(setProjects)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProjects();
  }, []);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] px-5 bg-white">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[15px] font-semibold tracking-tight text-[#1d1d1f]">전체 프로젝트</h1>
          <span className="text-xs text-[#86868b] hidden sm:inline">
            개인·부서·전사 칸반 프로젝트
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] transition"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>새 프로젝트</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto bg-[#f5f5f7]/30 p-6">

      {loading ? (
        <div className="py-12 text-center text-xs text-[#86868b]">불러오는 중...</div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl border border-black/[0.08] bg-white p-10 text-center shadow-xs">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#86868b]">
            <FolderKanban className="h-6 w-6" />
          </div>
          <h2 className="text-sm font-semibold text-[#1d1d1f]">등록된 프로젝트가 없습니다</h2>
          <p className="mt-1 text-xs text-[#86868b]">
            상단의 &lsquo;새 프로젝트&rsquo; 버튼을 눌러 첫 칸반 보드를 만들어 보세요.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <Link
              key={p.id}
              href={`/kanban/projects/${p.projectKey}`}
              className="group rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs hover:border-[#0071e3]/40 hover:shadow-sm transition"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="rounded-md bg-[#0071e3]/10 px-2 py-0.5 font-mono text-xs font-bold text-[#0071e3]">
                  {p.projectKey}
                </span>
                <span className="rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-medium text-[#86868b]">
                  {VISIBILITY_LABELS[p.visibility]}
                </span>
              </div>
              <h2 className="text-sm font-bold text-[#1d1d1f] group-hover:text-[#0071e3] transition">
                {p.name}
              </h2>
              <p className="mt-1 line-clamp-2 text-xs text-[#86868b]">
                {p.notes || '설명이 없습니다.'}
              </p>
            </Link>
          ))}
        </div>
      )}
      </div>

      {/* 새 프로젝트 생성 모달 */}
      <CreateProjectModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => {
          setShowCreate(false);
          window.dispatchEvent(new Event('desk:refresh-projects'));
          loadProjects();
        }}
      />
    </div>
  );
}
