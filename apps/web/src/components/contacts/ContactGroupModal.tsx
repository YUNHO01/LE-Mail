'use client';

import React, { useState } from 'react';
import { X, Tag, Plus, Trash2, Edit2, Check } from 'lucide-react';
import { contactsApi } from '@/lib/api';
import { ContactGroupDto } from '@lemail/shared-types';

interface ContactGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: ContactGroupDto[];
  onRefresh: () => void;
}

const PRESET_COLORS = [
  '#0284c7', // Sky
  '#10b981', // Emerald
  '#8b5cf6', // Violet
  '#f59e0b', // Amber
  '#ef4444', // Rose
  '#64748b', // Slate
];

export const ContactGroupModal: React.FC<ContactGroupModalProps> = ({
  isOpen,
  onClose,
  groups,
  onRefresh,
}) => {
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(PRESET_COLORS[0]);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;

    try {
      setLoading(true);
      setError(null);
      await contactsApi.createGroup({
        name: newGroupName.trim(),
        color: newGroupColor,
      });
      setNewGroupName('');
      onRefresh();
      window.dispatchEvent(new CustomEvent('contacts:refresh-groups'));
    } catch (err: any) {
      setError(err.message || '그룹 생성 실패');
    } finally {
      setLoading(false);
    }
  };

  const handleStartEdit = (g: ContactGroupDto) => {
    setEditingGroupId(g.id);
    setEditingGroupName(g.name);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editingGroupName.trim()) return;
    try {
      setLoading(true);
      await contactsApi.updateGroup(id, { name: editingGroupName.trim() });
      setEditingGroupId(null);
      onRefresh();
      window.dispatchEvent(new CustomEvent('contacts:refresh-groups'));
    } catch (err: any) {
      setError(err.message || '그룹 수정 실패');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteGroup = async (id: string, name: string) => {
    if (!confirm(`'${name}' 그룹을 삭제하시겠습니까?\n소속된 연락처는 미분류 상태로 유지됩니다.`)) {
      return;
    }
    try {
      setLoading(true);
      await contactsApi.deleteGroup(id);
      onRefresh();
      window.dispatchEvent(new CustomEvent('contacts:refresh-groups'));
    } catch (err: any) {
      setError(err.message || '그룹 삭제 실패');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4">
      <div className="relative flex w-full max-w-md max-h-[88vh] flex-col rounded-2xl bg-white shadow-2xl border border-black/[0.08] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
              <Tag className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold text-[#1d1d1f]">그룹 관리</h3>
              <p className="text-[11px] text-[#86868b]">연락처를 분류할 그룹을 추가하고 편집합니다.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="rounded-xl bg-[#ff3b30]/10 border border-[#ff3b30]/20 p-3 text-xs text-[#ff3b30]">
              {error}
            </div>
          )}

          {/* 새 그룹 생성 카드 */}
          <form onSubmit={handleCreateGroup} className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
              새 그룹 추가
            </div>
            <div className="p-3.5 space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="그룹명 입력"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  className="flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
                <button
                  type="submit"
                  disabled={!newGroupName.trim() || loading}
                  className="rounded-lg bg-[#0071e3] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition disabled:opacity-50 flex items-center gap-1 shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>추가</span>
                </button>
              </div>
              {/* 색상 선택 */}
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-[11px] text-[#86868b]">색상</span>
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewGroupColor(c)}
                    className={`w-4 h-4 rounded-full transition-transform ${
                      newGroupColor === c ? 'scale-125 ring-2 ring-[#0071e3]/50 ring-offset-1' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </form>

          {/* 그룹 목록 카드 */}
          <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
              등록된 그룹 목록 ({groups.length})
            </div>
            {groups.length === 0 ? (
              <div className="text-center py-6 text-xs text-[#86868b]">
                등록된 그룹이 없습니다.
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-black/[0.05]">
                {groups.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center justify-between px-4 py-2.5 hover:bg-black/[0.02] transition text-xs"
                  >
                    {editingGroupId === g.id ? (
                      <div className="flex items-center gap-2 flex-1 mr-2">
                        <input
                          type="text"
                          value={editingGroupName}
                          onChange={(e) => setEditingGroupName(e.target.value)}
                          className="flex-1 rounded-lg border border-[#0071e3] px-2.5 py-1 text-xs focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(g.id)}
                          className="p-1 rounded-lg text-[#34c759] hover:bg-[#34c759]/10"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingGroupId(null)}
                          className="p-1 rounded-lg text-[#86868b] hover:bg-black/[0.05]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 truncate">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: g.color || '#0071e3' }}
                          />
                          <span className="font-medium text-[#1d1d1f] truncate">{g.name}</span>
                          <span className="text-[11px] text-[#86868b] font-mono">
                            ({g.contactCount || 0}명)
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleStartEdit(g)}
                            className="p-1 text-[#86868b] hover:text-[#1d1d1f] rounded-lg hover:bg-black/[0.05] transition"
                            title="그룹명 수정"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGroup(g.id, g.name)}
                            className="p-1 text-[#86868b] hover:text-[#ff3b30] rounded-lg hover:bg-[#ff3b30]/10 transition"
                            title="그룹 삭제"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end px-6 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98]"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
