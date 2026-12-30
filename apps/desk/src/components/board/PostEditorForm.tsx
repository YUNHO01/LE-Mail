'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Save,
  Send,
  Tag,
  X,
} from 'lucide-react';
import type {
  BoardAttachmentDto,
  BoardPostDetailDto,
  BoardWithMyPermissionDto,
} from '@lemail/shared-types';
import { BoardApiError, boardApi } from '../../lib/boardApi';
import { SelectDropdown } from '../common/SelectDropdown';
import { ToggleSwitch } from '../common/ToggleSwitch';
import { AttachmentUploader } from './AttachmentUploader';
import { BoardComposeAiBar } from './BoardComposeAiBar';

const QuillEditor = dynamic(
  () => import('../common/QuillEditor').then((m) => m.QuillEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[360px] items-center justify-center bg-slate-50/50 text-slate-400">
        <div className="flex items-center gap-2 text-xs font-medium">
          <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
          <span>편집기 로딩 중...</span>
        </div>
      </div>
    ),
  },
);

interface PostEditorFormProps {
  board: BoardWithMyPermissionDto;
  existingPost?: BoardPostDetailDto | null;
  /** 'modal'일 때 팝업 내부 레이아웃(고정 헤더/스크롤 본문/고정 푸터)으로 렌더링 */
  mode?: 'page' | 'modal';
  /** 전체 최신글 등에서 게시판 선택이 필요할 때 전달 */
  writableBoards?: BoardWithMyPermissionDto[];
  onBoardChange?: (boardId: string) => void;
  onCancel?: () => void;
  onSaved?: (savedPost: BoardPostDetailDto, asDraft: boolean) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('이미지 파일을 읽을 수 없습니다.'));
    reader.readAsDataURL(file);
  });
}

export const PostEditorForm: React.FC<PostEditorFormProps> = ({
  board,
  existingPost,
  mode = 'page',
  writableBoards,
  onBoardChange,
  onCancel,
  onSaved,
}) => {
  const router = useRouter();
  const isEdit = Boolean(existingPost);
  const isModal = mode === 'modal';
  const canManage = board.myPermission === 'manage';
  const canPinOrMustRead = canManage || board.boardType === 'notice';
  const canPin = board.allowPin && canPinOrMustRead;
  const canMustRead = canPinOrMustRead;

  const [title, setTitle] = useState(existingPost?.title || '');
  const [prefix, setPrefix] = useState(existingPost?.prefix || '');
  const [contentHtml, setContentHtml] = useState(existingPost?.contentHtml || '');
  const [isAnonymous, setIsAnonymous] = useState(existingPost?.isAnonymous || false);
  const [isPinned, setIsPinned] = useState(existingPost?.isPinned || false);
  const [isMustRead, setIsMustRead] = useState(existingPost?.isMustRead || false);
  const [attachments, setAttachments] = useState<BoardAttachmentDto[]>(
    existingPost?.attachments || [],
  );
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [showToolbar, setShowToolbar] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEdit) {
      if (prefix && !(board.prefixes || []).includes(prefix)) {
        setPrefix('');
      }
      if (!board.allowAnonymous && isAnonymous) {
        setIsAnonymous(false);
      }
      if (!canPin && isPinned) {
        setIsPinned(false);
      }
      if (!canMustRead && isMustRead) {
        setIsMustRead(false);
      }
    }
  }, [board, canMustRead, canPin, isAnonymous, isEdit, isMustRead, isPinned, prefix]);

  const handleUploadInlineImage = async (file: File): Promise<string> => {
    try {
      const contentBase64 = await fileToBase64(file);
      const uploaded = await boardApi.uploadAttachment(board.id, {
        postId: existingPost?.id || null,
        filename: file.name || 'inline-image.png',
        contentType: file.type || 'image/png',
        contentBase64,
        isInline: true,
      });
      setAttachments((prev) => [...prev, uploaded]);
      return boardApi.getAttachmentUrl(board.id, uploaded.id);
    } catch (err) {
      if (err instanceof BoardApiError && err.status === 403) {
        const msg =
          err.message ||
          '테넌트 스토리지 용량이 초과되어 이미지를 업로드할 수 없습니다. 관리자에게 문의해 주세요.';
        setError(msg);
      } else {
        setError(err instanceof Error ? err.message : '이미지 업로드에 실패했습니다.');
      }
      throw err;
    }
  };

  const handleSubmit = async (asDraft: boolean) => {
    if (!title.trim()) {
      setError('게시글 제목을 입력해 주세요.');
      return;
    }
    setError(null);
    if (asDraft) setSavingDraft(true);
    else setSubmitting(true);
    try {
      const attachmentIds = attachments.map((a) => a.id);
      let saved: BoardPostDetailDto;
      if (isEdit && existingPost) {
        saved = await boardApi.updatePost(board.id, existingPost.id, {
          title: title.trim(),
          contentHtml,
          prefix: prefix || null,
          isAnonymous: board.allowAnonymous ? isAnonymous : false,
          isPinned: canPin ? isPinned : undefined,
          isMustRead: canMustRead ? isMustRead : undefined,
          isDraft: asDraft,
          attachmentIds,
        });
      } else {
        saved = await boardApi.createPost(board.id, {
          title: title.trim(),
          contentHtml,
          prefix: prefix || null,
          isAnonymous: board.allowAnonymous ? isAnonymous : false,
          isPinned: canPin ? isPinned : false,
          isMustRead: canMustRead ? isMustRead : false,
          isDraft: asDraft,
          attachmentIds,
        });
      }
      window.dispatchEvent(new Event('board:refresh'));
      if (onSaved) {
        onSaved(saved, asDraft);
      } else {
        router.push(asDraft ? `/board/${board.id}` : `/board/${board.id}/${saved.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSubmitting(false);
      setSavingDraft(false);
    }
  };

  const handleCancel = () => {
    if (onCancel) {
      onCancel();
    } else {
      router.back();
    }
  };

  const busy = submitting || savingDraft;
  const showBoardSelector = !isEdit && writableBoards && writableBoards.length > 1 && onBoardChange;
  const hasPrefixes = Boolean(board.prefixes && board.prefixes.length > 0);
  const hasOptions = board.allowAnonymous || canPin || canMustRead;
  const submitLabel = isEdit && !existingPost?.isDraft ? '수정 완료' : '게시하기';
  const inlineInputClass =
    'w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition';

  /* ContactModal 스타일 통일 헤더 */
  const headerToolbar = (
    <div className="flex items-center justify-between border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7] shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        {!isModal && (
          <button
            type="button"
            onClick={handleCancel}
            disabled={busy}
            title="뒤로 가기"
            aria-label="뒤로 가기"
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3] shrink-0">
          <FileText className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-[#1d1d1f] truncate">
            {isEdit ? '게시글 수정' : '새 게시글 작성'}
          </h3>
          <p className="text-[11px] text-[#86868b] flex items-center gap-1.5 truncate">
            <span
              className="inline-block h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: board.color || '#0071e3' }}
            />
            <span className="font-medium text-[#6e6e73] truncate">{board.name}</span>
          </p>
        </div>
      </div>

      {isModal && (
        <button
          type="button"
          onClick={handleCancel}
          disabled={busy}
          title="창 닫기"
          aria-label="창 닫기"
          className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  const canvasBody = (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white p-6 space-y-5">
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-[#ff3b30]/20 bg-[#ff3b30]/10 p-3 text-xs font-medium text-[#ff3b30]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Card 1: 게시글 기본 정보 */}
      <div className="relative z-10 rounded-2xl bg-white border border-black/[0.08]">
        <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
          게시글 정보
        </div>
        <div className="divide-y divide-black/[0.05] text-[13px]">
          {/* 게시판 선택 (전체 최신글에서 글쓰기 시) */}
          {showBoardSelector && (
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-20 shrink-0">게시판</label>
              <div className="flex-1 min-w-0 sm:max-w-xs">
                <SelectDropdown
                  size="sm"
                  headerLabel="게시판 선택"
                  value={board.id}
                  onChange={(nextId) => onBoardChange(nextId)}
                  options={writableBoards.map((b) => ({
                    value: b.id,
                    label: b.name,
                    icon: (
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: b.color || '#0071e3' }}
                      />
                    ),
                  }))}
                  fullWidth
                />
              </div>
            </div>
          )}

          {/* 말머리 선택 */}
          {hasPrefixes && (
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-20 shrink-0">말머리</label>
              <div className="flex-1 min-w-0 sm:max-w-xs">
                <SelectDropdown
                  size="sm"
                  headerLabel="말머리 선택"
                  triggerIcon={<Tag className="h-3.5 w-3.5 text-[#86868b]" />}
                  value={prefix}
                  onChange={setPrefix}
                  options={[
                    { value: '', label: '말머리 없음' },
                    ...(board.prefixes || []).map((p) => ({ value: p, label: p })),
                  ]}
                  fullWidth
                />
              </div>
            </div>
          )}

          {/* 제목 */}
          <div className="px-4 py-2.5 flex items-center gap-3">
            <label className="text-[#86868b] text-xs w-20 shrink-0">
              제목 <span className="text-[#ff3b30]">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="게시글 제목을 입력하세요"
              maxLength={255}
              className={inlineInputClass}
            />
          </div>
        </div>
      </div>

      {/* Card 2: 게시 옵션 */}
      {hasOptions && (
        <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            게시 옵션
          </div>
          <div className="px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2.5">
            {board.allowAnonymous && (
              <ToggleSwitch
                checked={isAnonymous}
                onChange={setIsAnonymous}
                size="sm"
                color="primary"
                showStatusText={false}
                label="익명으로 작성"
              />
            )}
            {canPin && (
              <ToggleSwitch
                checked={isPinned}
                onChange={setIsPinned}
                size="sm"
                color="primary"
                showStatusText={false}
                label="상단 공지 고정"
              />
            )}
            {canMustRead && (
              <ToggleSwitch
                checked={isMustRead}
                onChange={setIsMustRead}
                size="sm"
                color="rose"
                showStatusText={false}
                label="필독 공지 (읽음 확인)"
              />
            )}
          </div>
        </div>
      )}

      {/* AI 작성 도우미 */}
      <BoardComposeAiBar
        boardName={board.name}
        subject={title}
        bodyHtml={contentHtml}
        onLoadingChange={setAiGenerating}
        onApply={(res) => {
          if (res.subject && !title.trim()) {
            setTitle(res.subject);
          }
          setContentHtml(res.bodyHtml);
        }}
      />

      {/* Card 3: 본문 */}
      <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden transition-all focus-within:border-[#0071e3] focus-within:ring-2 focus-within:ring-[#0071e3]/15">
        <div className="flex items-center justify-between px-4 py-2 bg-black/[0.02] border-b border-black/[0.06]">
          <span className="text-[11px] font-semibold text-[#6e6e73]">본문</span>
          <button
            type="button"
            onClick={() => setShowToolbar((prev) => !prev)}
            aria-expanded={showToolbar}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
          >
            <span>{showToolbar ? '서식 도구 접기' : '서식 도구 펼치기'}</span>
            {showToolbar ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
        <div className="relative flex flex-col">
          {aiGenerating && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-white/75 backdrop-blur-[2px]">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0071e3]/20 border-t-[#0071e3]" />
              <p className="text-xs font-semibold text-[#0071e3]">
                AI가 게시글 본문을 작성하고 있습니다...
              </p>
            </div>
          )}
          <QuillEditor
            value={contentHtml}
            onChange={(html) => setContentHtml(html)}
            onUploadImage={handleUploadInlineImage}
            showToolbar={showToolbar}
            minHeight={isModal ? '300px' : '420px'}
            placeholder="게시글 본문을 자유롭게 작성하세요... (이미지 붙여넣기/드래그 지원)"
          />
        </div>
      </div>

      {/* Card 4: 첨부파일 */}
      {board.allowAttachments && (
        <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
          <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
            첨부파일
          </div>
          <div className="p-3">
            <AttachmentUploader
              boardId={board.id}
              postId={existingPost?.id || null}
              maxAttachmentSizeMb={board.maxAttachmentSizeMb || 25}
              attachments={attachments}
              onAdded={(att) => setAttachments((prev) => [...prev, att])}
              onRemoved={(attId) =>
                setAttachments((prev) => prev.filter((a) => a.id !== attId))
              }
              onQuotaError={(msg) => setError(msg)}
            />
          </div>
        </div>
      )}
    </div>
  );

  /* ContactModal 스타일 하단 고정 푸터 */
  const footerBar = (
    <div className="flex items-center justify-end gap-2 px-6 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08] shrink-0">
      <button
        type="button"
        onClick={handleCancel}
        disabled={busy}
        className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
      >
        취소
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSubmit(true)}
        className="flex items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-3.5 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-50 transition"
      >
        {savingDraft ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Save className="h-3.5 w-3.5" />
        )}
        <span>임시저장</span>
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSubmit(false)}
        className="flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-50 transition"
      >
        {submitting ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Send className="h-3.5 w-3.5" />
        )}
        <span>{submitting ? '저장 중...' : submitLabel}</span>
      </button>
    </div>
  );

  if (isModal) {
    return (
      <div className="flex h-full flex-col overflow-hidden bg-white">
        {headerToolbar}
        {canvasBody}
        {footerBar}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-xs flex flex-col">
      {headerToolbar}
      {canvasBody}
      {footerBar}
    </div>
  );
};
