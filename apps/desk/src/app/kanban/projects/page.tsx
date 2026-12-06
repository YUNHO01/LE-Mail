'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { FolderKanban, Plus, X } from 'lucide-react';
import type { DeskProjectDto, DeskProjectVisibility } from '@lemail/shared-types';
import { deskApi } from '../../../lib/deskApi';
import { VISIBILITY_LABELS } from '../../../lib/labels';
import { SelectDropdown } from '../../../components/common/SelectDropdown';

export default function KanbanProjectsPage() {
  const [projects, setProjects] = useState<DeskProjectDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [visibility, setVisibility] = useState<DeskProjectVisibility>('private');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      await deskApi.createProject({
        name: name.trim(),
        projectKey: projectKey.trim() || undefined,
        visibility,
        notes: notes.trim() || undefined,
      });
      setShowCreate(false);
      setName('');
      setProjectKey('');
      setNotes('');
      loadProjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : '프로젝트 생성에 실패했습니다.');
    } finally {
      setCreating(false);
    }
  };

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
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-xs px-4"
          onClick={() => setShowCreate(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#1d1d1f]">새 프로젝트 만들기</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                {error}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">프로젝트 이름</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="예: 사내 포털 개편"
                  className="w-full rounded-lg border border-black/[0.12] px-3 py-2 text-sm focus:border-[#0071e3] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">
                    프로젝트 키 (선택)
                  </label>
                  <input
                    type="text"
                    maxLength={5}
                    value={projectKey}
                    onChange={(e) => setProjectKey(e.target.value.toUpperCase())}
                    placeholder="예: WEB"
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-2 font-mono text-sm uppercase focus:border-[#0071e3] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">공개 범위</label>
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={visibility}
                    onChange={(v) => setVisibility(v as DeskProjectVisibility)}
                    options={[
                      { value: 'private', label: '개인 비공개' },
                      { value: 'department', label: '부서 공유' },
                      { value: 'tenant', label: '전사 공개' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">설명 (선택)</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="프로젝트 목표나 안내 사항을 입력하세요."
                  className="w-full rounded-lg border border-black/[0.12] p-2.5 text-xs focus:border-[#0071e3] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-black/[0.1] px-3.5 py-2 text-xs font-medium text-[#424245] hover:bg-black/[0.04]"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                >
                  {creating ? '생성 중...' : '프로젝트 생성'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
