'use client';

import React, { useState } from 'react';
import { X, Plus, ClipboardList } from 'lucide-react';
import type {
  BoardPermissionRuleInput,
  BoardType,
  CreateBoardDto,
} from '@lemail/shared-types';
import { ToggleSwitch } from '../common/ToggleSwitch';
import { ColorPickerPopover } from '../common/ColorPickerPopover';
import { SelectDropdown } from '../common/SelectDropdown';
import { ConsoleModal } from '../common/ConsoleModal';

interface BoardFormModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (dto: CreateBoardDto) => Promise<void>;
}

const BOARD_TYPE_OPTIONS: { value: BoardType; label: string; desc: string }[] = [
  { value: 'notice', label: '공지 게시판', desc: '전사/부서 공식 공지 및 필독 안내' },
  { value: 'general', label: '일반/부서 게시판', desc: '업무 공유, 자료실, 사내 자유 소통' },
  { value: 'qna', label: 'Q&A 게시판', desc: '사내 문의 및 질의응답' },
  { value: 'anonymous', label: '익명 게시판', desc: '작성자 익명 마스킹 지원 소통' },
];

const COLOR_PRESETS = [
  '#0071e3',
  '#e11d48',
  '#10b981',
  '#8b5cf6',
  '#d97706',
  '#0ea5e9',
  '#64748b',
];

export const BoardFormModal: React.FC<BoardFormModalProps> = ({
  open,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [boardType, setBoardType] = useState<BoardType>('general');
  const [color, setColor] = useState('#0071e3');
  const [prefixInput, setPrefixInput] = useState('');
  const [prefixes, setPrefixes] = useState<string[]>([]);
  const [allowComments, setAllowComments] = useState(true);
  const [allowReactions, setAllowReactions] = useState(true);
  const [allowAttachments, setAllowAttachments] = useState(true);
  const [maxAttachmentSizeMb, setMaxAttachmentSizeMb] = useState(25);
  const [allowAnonymous, setAllowAnonymous] = useState(false);
  const [requireReadReceipt, setRequireReadReceipt] = useState(false);
  const [allowPin, setAllowPin] = useState(false);
  const [defaultTenantPerm, setDefaultTenantPerm] = useState<'none' | 'read' | 'write'>('read');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleTypeChange = (nextType: BoardType) => {
    setBoardType(nextType);
    if (nextType === 'anonymous') {
      setAllowAnonymous(true);
    }
    if (nextType === 'notice') {
      setRequireReadReceipt(true);
      setAllowPin(true);
      setDefaultTenantPerm('read');
    }
  };

  const addPrefix = () => {
    const t = prefixInput.trim();
    if (!t || prefixes.includes(t)) return;
    setPrefixes((prev) => [...prev, t]);
    setPrefixInput('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('게시판 이름을 입력해 주세요.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const permissions: BoardPermissionRuleInput[] =
        defaultTenantPerm === 'none'
          ? []
          : [
              {
                subjectType: 'tenant',
                subjectId: null,
                includeSubDepartments: false,
                permissionLevel: defaultTenantPerm,
              },
            ];

      await onSubmit({
        name: name.trim(),
        description: description.trim() || undefined,
        boardType,
        color,
        prefixes,
        allowComments,
        allowReactions,
        allowAttachments,
        maxAttachmentSizeMb: Math.max(1, Math.min(100, Number(maxAttachmentSizeMb) || 25)),
        allowAnonymous,
        requireReadReceipt,
        allowPin,
        permissions,
      });

      setName('');
      setDescription('');
      setBoardType('general');
      setColor('#0071e3');
      setPrefixes([]);
      setPrefixInput('');
      setAllowComments(true);
      setAllowReactions(true);
      setAllowAttachments(true);
      setMaxAttachmentSizeMb(25);
      setAllowAnonymous(false);
      setRequireReadReceipt(false);
      setAllowPin(false);
      setDefaultTenantPerm('read');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '게시판 생성에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ConsoleModal
      open={open}
      onClose={onClose}
      closeDisabled={submitting}
      maxWidthClass="max-w-2xl"
      icon={<ClipboardList className="h-4 w-4" />}
      title="새 게시판 생성"
      subtitle="게시판의 기본 정보, 유형, 초기 권한 및 허용 기능을 설정합니다."
      footer={
        <>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
          >
            취소
          </button>
          <button
            type="submit"
            form="console-board-create-form"
            disabled={submitting}
            className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-60"
          >
            {submitting ? '생성 중...' : '게시판 생성'}
          </button>
        </>
      }
    >
      <form id="console-board-create-form" onSubmit={handleSubmit} className="p-6 space-y-4">
        {error && (
          <div className="rounded-xl border border-[#ff3b30]/20 bg-[#ff3b30]/10 p-3 text-xs text-[#ff3b30]">
            {error}
          </div>
        )}

        {/* Card 1: 기본 정보 */}
        <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            기본 정보
          </div>
          <div className="divide-y divide-black/[0.05] text-[13px]">
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">
                게시판 이름 <span className="text-[#ff3b30]">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 전사 공지사항, 개발본부 게시판"
                maxLength={100}
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">설명</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="게시판 용도 및 이용 안내를 입력하세요."
                className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
            </div>
          </div>
        </div>

        {/* Card 2: 유형 및 권한 */}
        <div className="rounded-2xl bg-white border border-black/[0.08]">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
            게시판 유형 및 권한
          </div>
          <div className="divide-y divide-black/[0.05]">
            <div className="p-3.5 grid grid-cols-2 gap-2">
              {BOARD_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleTypeChange(opt.value)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    boardType === opt.value
                      ? 'border-[#0071e3] bg-[#007aff]/[0.06]'
                      : 'border-black/[0.08] hover:bg-black/[0.02]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#1d1d1f]">{opt.label}</div>
                  <div className="mt-0.5 text-[11px] text-[#86868b]">{opt.desc}</div>
                </button>
              ))}
            </div>
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">테마 색상</label>
              <div className="flex items-center gap-2.5">
                <ColorPickerPopover value={color} onChange={setColor} />
                <span className="font-mono text-xs text-[#6e6e73]">{color}</span>
              </div>
            </div>
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">초기 기본 권한</label>
              <div className="flex-1 min-w-0">
                <SelectDropdown
                  size="sm"
                  fullWidth
                  value={defaultTenantPerm}
                  onChange={(v) => setDefaultTenantPerm(v as 'none' | 'read' | 'write')}
                  options={[
                    { value: 'read', label: '전사 읽기 허용' },
                    { value: 'write', label: '전사 읽기/쓰기 허용' },
                    { value: 'none', label: '별도 부서·사용자 지정' },
                  ]}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: 말머리 */}
        <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            말머리 (선택)
          </div>
          <div className="p-3.5">
            <div className="flex gap-2">
              <input
                type="text"
                value={prefixInput}
                onChange={(e) => setPrefixInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addPrefix();
                  }
                }}
                placeholder="말머리 입력 후 Enter (예: 인사, IT)"
                className="flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
              />
              <button
                type="button"
                onClick={addPrefix}
                className="inline-flex items-center gap-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.04] transition"
              >
                <Plus className="h-3.5 w-3.5" />
                추가
              </button>
            </div>
            {prefixes.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {prefixes.map((p) => (
                  <span
                    key={p}
                    className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-[#1d1d1f]"
                  >
                    {p}
                    <button
                      type="button"
                      onClick={() => setPrefixes((prev) => prev.filter((x) => x !== p))}
                      className="text-[#86868b] hover:text-[#ff3b30]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Card 4: 기능 및 첨부파일 */}
        <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            기능 및 첨부파일 설정
          </div>
          <div className="divide-y divide-black/[0.05]">
            <div className="grid grid-cols-2 gap-3 p-3.5">
              <ToggleSwitch
                size="sm"
                checked={allowComments}
                onChange={setAllowComments}
                label="댓글 허용"
                showStatusText={false}
              />
              <ToggleSwitch
                size="sm"
                checked={allowReactions}
                onChange={setAllowReactions}
                label="반응(좋아요) 허용"
                showStatusText={false}
              />
              <ToggleSwitch
                size="sm"
                checked={allowAttachments}
                onChange={setAllowAttachments}
                label="첨부파일 허용"
                showStatusText={false}
              />
              <ToggleSwitch
                size="sm"
                checked={allowAnonymous}
                onChange={setAllowAnonymous}
                label="익명 작성 허용"
                showStatusText={false}
              />
              <ToggleSwitch
                size="sm"
                checked={requireReadReceipt}
                onChange={setRequireReadReceipt}
                label="필독 확인 지원"
                showStatusText={false}
              />
              <ToggleSwitch
                size="sm"
                checked={allowPin}
                onChange={setAllowPin}
                label="상단 고정 허용"
                showStatusText={false}
              />
            </div>

            {allowAttachments && (
              <div className="p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#6e6e73]">
                    첨부파일 최대 허용 용량 (파일당)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={maxAttachmentSizeMb}
                      onChange={(e) =>
                        setMaxAttachmentSizeMb(
                          Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                        )
                      }
                      className="w-20 rounded-lg border border-black/[0.12] px-2.5 py-1 text-right text-xs font-semibold text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                    />
                    <span className="text-xs font-medium text-[#6e6e73]">MB</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[5, 10, 25, 50, 100].map((mb) => (
                    <button
                      key={mb}
                      type="button"
                      onClick={() => setMaxAttachmentSizeMb(mb)}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${
                        maxAttachmentSizeMb === mb
                          ? 'border-[#0071e3] bg-[#007aff]/10 text-[#0071e3] font-semibold'
                          : 'border-black/[0.1] text-[#6e6e73] hover:bg-black/[0.03]'
                      }`}
                    >
                      {mb}MB
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </form>
    </ConsoleModal>
  );
};
