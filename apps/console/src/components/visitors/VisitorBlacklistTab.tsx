'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, ShieldAlert, Trash2 } from 'lucide-react';
import type { VisitorBlacklistDto } from '@lemail/shared-types';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import { adminVisitorsApi } from '@/lib/visitorApi';

interface VisitorBlacklistTabProps {
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
}

export const VisitorBlacklistTab: React.FC<VisitorBlacklistTabProps> = ({ onBanner }) => {
  const [items, setItems] = useState<VisitorBlacklistDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [visitorName, setVisitorName] = useState('');
  const [visitorEmail, setVisitorEmail] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminVisitorsApi.listBlacklist();
      setItems(list);
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '블랙리스트 조회 실패' });
    } finally {
      setLoading(false);
    }
  }, [onBanner]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visitorName.trim() || !reason.trim()) {
      onBanner({ type: 'err', text: '방문자 이름과 제한 사유를 입력해 주세요.' });
      return;
    }
    setSaving(true);
    try {
      await adminVisitorsApi.createBlacklist({
        visitorName: visitorName.trim(),
        visitorEmail: visitorEmail.trim() || null,
        visitorPhone: visitorPhone.trim() || null,
        reason: reason.trim(),
      });
      setModalOpen(false);
      setVisitorName('');
      setVisitorEmail('');
      setVisitorPhone('');
      setReason('');
      onBanner({ type: 'ok', text: '방문 제한자(블랙리스트)가 등록되었습니다.' });
      await loadList();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '등록 실패' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: VisitorBlacklistDto, next: boolean) => {
    try {
      await adminVisitorsApi.toggleBlacklist(item.id, next);
      await loadList();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '상태 변경 실패' });
    }
  };

  const handleDelete = async (item: VisitorBlacklistDto) => {
    if (!confirm(`'${item.visitorName}' 항목을 삭제하시겠습니까?`)) return;
    try {
      await adminVisitorsApi.deleteBlacklist(item.id);
      await loadList();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '삭제 실패' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            <span className="text-xs font-semibold text-slate-800">
              방문 제한자 (블랙리스트) 관리 ({items.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>제한자 등록</span>
          </button>
        </div>

        <div className="flex-1 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                <th className="px-4 py-3 whitespace-nowrap">이름</th>
                <th className="px-4 py-3 whitespace-nowrap">이메일</th>
                <th className="px-4 py-3 whitespace-nowrap">연락처</th>
                <th className="px-4 py-3 whitespace-nowrap">제한 사유</th>
                <th className="px-4 py-3 whitespace-nowrap">활성</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    불러오는 중...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    등록된 방문 제한자가 없습니다.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors duration-100">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {item.visitorName}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                      {item.visitorEmail || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                      {item.visitorPhone || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{item.reason}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <ToggleSwitch
                        size="sm"
                        checked={item.isActive}
                        onChange={(next) => handleToggle(item, next)}
                        showStatusText={false}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 transition"
                        title="삭제"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-auto shrink-0 px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between text-xs text-slate-500">
          <span>
            총 <span className="font-semibold text-slate-800">{items.length}</span>명
          </span>
        </div>
      </div>

      <ConsoleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="방문 제한자 등록"
        subtitle="출입 제한 대상자(블랙리스트)의 인적 사항 및 제한 사유를 등록합니다."
        icon={<ShieldAlert className="h-4 w-4" />}
        iconBgClassName="bg-rose-100 text-rose-600"
        maxWidthClass="max-w-lg"
        closeDisabled={saving}
        closeOnBackdrop={false}
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saving}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
            >
              취소
            </button>
            <button
              type="submit"
              form="blacklist-form"
              disabled={saving}
              className="rounded-lg bg-rose-600 px-5 py-2 text-xs font-medium text-white hover:bg-rose-700 shadow-xs transition active:scale-[0.98] disabled:opacity-60"
            >
              {saving ? '등록 중...' : '등록'}
            </button>
          </>
        }
      >
        <form id="blacklist-form" onSubmit={handleCreate} className="p-6 space-y-4">
          <div className="rounded-2xl bg-white border border-black/[0.08] divide-y divide-black/[0.05] text-[13px]">
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-20 shrink-0">
                이름 <span className="text-[#ff3b30]">*</span>
              </label>
              <input
                type="text"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="제한 대상자 성명"
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>

            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-20 shrink-0">이메일</label>
              <input
                type="email"
                value={visitorEmail}
                onChange={(e) => setVisitorEmail(e.target.value)}
                placeholder="example@company.com (선택)"
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>

            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-20 shrink-0">연락처</label>
              <input
                type="text"
                value={visitorPhone}
                onChange={(e) => setVisitorPhone(e.target.value)}
                placeholder="010-1234-5678 (선택)"
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#1d1d1f]">
              제한 사유 <span className="text-[#ff3b30]">*</span>
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="방문 제한 등록 사유를 입력하세요."
              className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none resize-none transition"
            />
          </div>
        </form>
      </ConsoleModal>
    </div>
  );
};
