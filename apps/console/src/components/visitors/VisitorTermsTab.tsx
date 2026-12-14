'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { CheckCircle2, CopyPlus, Eye, FileText, Plus } from 'lucide-react';
import { VisitorTermType, type VisitorTermDto } from '@lemail/shared-types';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import { adminVisitorsApi } from '@/lib/visitorApi';

const QuillEditor = dynamic(
  () => import('@/components/common/QuillEditor').then((m) => m.QuillEditor),
  {
    ssr: false,
    loading: () => (
      <div className="h-[240px] rounded-xl border border-black/[0.08] bg-slate-50 flex items-center justify-center text-xs text-slate-400">
        HTML 편집기 로딩 중...
      </div>
    ),
  },
);

interface VisitorTermsTabProps {
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
}

const TERM_TYPE_OPTIONS: SelectDropdownOption<VisitorTermType>[] = [
  { value: VisitorTermType.PRIVACY, label: '개인정보 수집·이용 동의서 (PRIVACY)' },
  { value: VisitorTermType.NDA, label: '비밀유지/보안서약서 (NDA)' },
];

export const VisitorTermsTab: React.FC<VisitorTermsTabProps> = ({ onBanner }) => {
  const [terms, setTerms] = useState<VisitorTermDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [previewTerm, setPreviewTerm] = useState<VisitorTermDto | null>(null);

  const [termType, setTermType] = useState<VisitorTermType>(VisitorTermType.PRIVACY);
  const [version, setVersion] = useState('1.0');
  const [title, setTitle] = useState('');
  const [contentHtml, setContentHtml] = useState('');
  const [isRequired, setIsRequired] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const openNewModal = () => {
    setTermType(VisitorTermType.PRIVACY);
    setVersion('1.0');
    setTitle('');
    setContentHtml('');
    setIsRequired(true);
    setIsActive(true);
    setModalOpen(true);
  };

  const openCopyVersionModal = (t: VisitorTermDto) => {
    setTermType(t.termType);
    const parts = t.version.split('.');
    const last = Number(parts[parts.length - 1]);
    const nextVersion =
      parts.length >= 2 && Number.isFinite(last)
        ? `${parts.slice(0, -1).join('.')}.${last + 1}`
        : `${t.version}-new`;
    setVersion(nextVersion);
    setTitle(t.title);
    setContentHtml(t.contentHtml);
    setIsRequired(t.isRequired);
    setIsActive(true);
    setModalOpen(true);
  };

  const loadTerms = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminVisitorsApi.listTerms();
      setTerms(list);
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '약관 목록 조회 실패' });
    } finally {
      setLoading(false);
    }
  }, [onBanner]);

  useEffect(() => {
    loadTerms();
  }, [loadTerms]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const plainText = contentHtml.replace(/<[^>]*>/g, '').trim();
    if (!version.trim() || !title.trim() || !plainText) {
      onBanner({ type: 'err', text: '버전, 제목, 본문을 모두 입력해 주세요.' });
      return;
    }
    setSaving(true);
    try {
      await adminVisitorsApi.createTerm({
        termType,
        version: version.trim(),
        title: title.trim(),
        contentHtml: contentHtml.trim(),
        isRequired,
        isActive,
      });
      setModalOpen(false);
      setTitle('');
      setContentHtml('');
      onBanner({ type: 'ok', text: '약관/서약서 새 버전이 등록되었습니다.' });
      await loadTerms();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '약관 등록 실패' });
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (term: VisitorTermDto) => {
    try {
      await adminVisitorsApi.activateTerm(term.id);
      onBanner({ type: 'ok', text: `'${term.title} (v${term.version})'이 활성화되었습니다.` });
      await loadTerms();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : '활성화 실패' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#0071e3]" />
            <span className="text-xs font-semibold text-slate-800">
              약관 및 보안서약서 버전 관리 ({terms.length})
            </span>
          </div>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] transition"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>새 버전 등록</span>
          </button>
        </div>

        <div className="flex-1 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                <th className="px-4 py-3 whitespace-nowrap">유형</th>
                <th className="px-4 py-3 whitespace-nowrap">버전</th>
                <th className="px-4 py-3 whitespace-nowrap">제목</th>
                <th className="px-4 py-3 whitespace-nowrap">필수 여부</th>
                <th className="px-4 py-3 whitespace-nowrap">상태</th>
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
              ) : terms.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    등록된 약관/보안서약서가 없습니다.
                  </td>
                </tr>
              ) : (
                terms.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/80 transition-colors duration-100">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                      {t.termType === VisitorTermType.PRIVACY ? '개인정보 동의서' : '보안서약서(NDA)'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      v{t.version}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800">{t.title}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          t.isRequired
                            ? 'border-sky-200 bg-sky-50 text-sky-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}
                      >
                        {t.isRequired ? '필수' : '선택'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {t.isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          활성
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          비활성
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewTerm(t)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0071e3] transition"
                          title="내용 미리보기"
                        >
                          <Eye className="h-3 w-3" />
                          <span>보기</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openCopyVersionModal(t)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0071e3] transition"
                          title="이 내용을 기반으로 새 버전 등록"
                        >
                          <CopyPlus className="h-3 w-3" />
                          <span>새 버전</span>
                        </button>
                        {!t.isActive && (
                          <button
                            type="button"
                            onClick={() => handleActivate(t)}
                            className="inline-flex items-center rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 transition"
                          >
                            활성화
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-auto shrink-0 px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between text-xs text-slate-500">
          <span>
            총 <span className="font-semibold text-slate-800">{terms.length}</span>건
          </span>
        </div>
      </div>

      <ConsoleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="약관 / 보안서약서 새 버전 등록"
        subtitle="방문객에게 사전 동의 및 서명을 받을 약관 또는 보안서약서 버전을 등록합니다."
        icon={<FileText className="h-4 w-4" />}
        maxWidthClass="max-w-2xl"
        closeDisabled={saving}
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
              form="term-form"
              disabled={saving}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-60"
            >
              {saving ? '등록 중...' : '등록'}
            </button>
          </>
        }
      >
        <form id="term-form" onSubmit={handleCreate} className="p-6 space-y-4">
          <div className="rounded-2xl bg-white border border-black/[0.08] divide-y divide-black/[0.05] text-[13px]">
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">유형</label>
              <div className="flex-1 min-w-0">
                <SelectDropdown
                  size="sm"
                  fullWidth
                  value={termType}
                  options={TERM_TYPE_OPTIONS}
                  onChange={(v) => setTermType(v as VisitorTermType)}
                />
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">
                버전 <span className="text-[#ff3b30]">*</span>
              </label>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="예: 1.0"
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>

            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">
                제목 <span className="text-[#ff3b30]">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 외부 방문객 개인정보 수집·이용 동의서"
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[#1d1d1f]">필수 동의</div>
                <div className="text-[11px] text-[#86868b]">
                  방문객 사전 등록 및 패스 발급 시 필수 동의로 표시합니다.
                </div>
              </div>
              <ToggleSwitch
                size="sm"
                checked={isRequired}
                onChange={setIsRequired}
                showStatusText={false}
              />
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[#1d1d1f]">즉시 활성화</div>
                <div className="text-[11px] text-[#86868b]">
                  등록과 동시에 동일 유형의 기존 버전을 비활성화하고 적용합니다.
                </div>
              </div>
              <ToggleSwitch
                size="sm"
                checked={isActive}
                onChange={setIsActive}
                showStatusText={false}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#1d1d1f]">
              내용 <span className="text-[#ff3b30]">*</span>
            </label>
            <div className="rounded-xl border border-black/[0.12] bg-white overflow-hidden">
              <QuillEditor
                value={contentHtml}
                onChange={setContentHtml}
                minHeight="240px"
                placeholder="방문객에게 표시할 약관 또는 보안서약서 본문을 작성하세요."
              />
            </div>
          </div>
        </form>
      </ConsoleModal>

      <ConsoleModal
        open={Boolean(previewTerm)}
        onClose={() => setPreviewTerm(null)}
        title={previewTerm ? `${previewTerm.title} (v${previewTerm.version})` : '약관 미리보기'}
        subtitle={
          previewTerm
            ? `${previewTerm.termType === VisitorTermType.PRIVACY ? '개인정보 동의서' : '보안서약서(NDA)'} · ${previewTerm.isRequired ? '필수' : '선택'} · ${previewTerm.isActive ? '활성' : '비활성'}`
            : ''
        }
        icon={<Eye className="h-4 w-4" />}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            {previewTerm && (
              <button
                type="button"
                onClick={() => {
                  const target = previewTerm;
                  setPreviewTerm(null);
                  openCopyVersionModal(target);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
              >
                <CopyPlus className="h-3.5 w-3.5" />
                <span>이 내용으로 새 버전 등록</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreviewTerm(null)}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] transition"
            >
              닫기
            </button>
          </>
        }
      >
        {previewTerm && (
          <div className="p-6">
            <div
              className="rounded-xl border border-slate-200 bg-white p-5 text-xs leading-relaxed text-slate-700 max-h-[55vh] overflow-y-auto [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
              dangerouslySetInnerHTML={{ __html: previewTerm.contentHtml }}
            />
          </div>
        )}
      </ConsoleModal>
    </div>
  );
};
