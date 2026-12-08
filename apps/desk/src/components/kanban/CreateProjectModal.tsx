'use client';

import React, { useEffect, useState } from 'react';
import { FolderKanban, X } from 'lucide-react';
import type { DeskProjectDto, DeskProjectVisibility } from '@lemail/shared-types';
import { deskApi } from '../../lib/deskApi';
import { SelectDropdown } from '../common/SelectDropdown';

interface CreateProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: DeskProjectDto) => void;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const [name, setName] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [visibility, setVisibility] = useState<DeskProjectVisibility>('private');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, creating, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      const created = await deskApi.createProject({
        name: name.trim(),
        projectKey: projectKey.trim() || undefined,
        visibility,
        notes: notes.trim() || undefined,
      });
      setName('');
      setProjectKey('');
      setVisibility('private');
      setNotes('');
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : '프로젝트 생성에 실패했습니다.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
      onClick={() => {
        if (!creating) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
              <FolderKanban className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-[#1d1d1f]">새 프로젝트 만들기</h2>
              <p className="text-[11px] text-[#86868b]">새로운 칸반 보드 프로젝트를 생성합니다.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="p-6 space-y-4">
            {error && (
              <div className="rounded-xl bg-[#ff3b30]/10 border border-[#ff3b30]/20 p-3 text-xs text-[#ff3b30]">
                {error}
              </div>
            )}

            {/* 기본 정보 카드 */}
            <div className="rounded-2xl bg-white border border-black/[0.08]">
              <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
                프로젝트 정보
              </div>
              <div className="divide-y divide-black/[0.05] text-[13px]">
                <div className="px-4 py-2.5 flex items-center gap-3">
                  <label className="text-[#86868b] text-xs w-20 shrink-0">
                    이름 <span className="text-[#ff3b30]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="예: 사내 포털 개편"
                    className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                  />
                </div>
                <div className="px-4 py-2.5 flex items-center gap-3">
                  <label className="text-[#86868b] text-xs w-20 shrink-0">프로젝트 키</label>
                  <input
                    type="text"
                    maxLength={5}
                    value={projectKey}
                    onChange={(e) => setProjectKey(e.target.value.toUpperCase())}
                    placeholder="예: WEB (미입력 시 자동 생성)"
                    className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 font-mono text-[13px] uppercase text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                  />
                </div>
                <div className="px-4 py-2.5 flex items-center gap-3">
                  <label className="text-[#86868b] text-xs w-20 shrink-0">공개 범위</label>
                  <div className="flex-1 min-w-0">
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
              </div>
            </div>

            {/* 설명 카드 */}
            <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                설명
              </div>
              <div className="p-3">
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="프로젝트 목표나 안내 사항을 입력하세요. (선택)"
                  className="w-full rounded-lg border border-black/[0.12] bg-white p-3 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none resize-none transition"
                />
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 px-6 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
            <button
              type="button"
              disabled={creating}
              onClick={onClose}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-60"
            >
              {creating ? '생성 중...' : '프로젝트 생성'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
