'use client';

import React, { useMemo, useState } from 'react';
import { Sparkles, Wand2, Languages, Loader2 } from 'lucide-react';
import { boardApi } from '../../lib/boardApi';
import { useAiAssistant } from '../../hooks/useAiAssistant';
import {
  extractImageBlocksHtml,
  htmlToPlainText,
  plainTextToParagraphHtml,
} from '../../lib/boardAi';

interface BoardComposeAiBarProps {
  boardName?: string;
  subject: string;
  bodyHtml: string;
  onApply: (result: { subject?: string; bodyHtml: string }) => void;
  onLoadingChange?: (loading: boolean) => void;
}

export const BoardComposeAiBar: React.FC<BoardComposeAiBarProps> = ({
  boardName,
  subject,
  bodyHtml,
  onApply,
  onLoadingChange,
}) => {
  const { canUseAi } = useAiAssistant();
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editableText = useMemo(() => htmlToPlainText(bodyHtml), [bodyHtml]);
  const preservedImagesHtml = useMemo(() => extractImageBlocksHtml(bodyHtml), [bodyHtml]);

  if (!canUseAi) return null;

  const runDraft = async (
    mode: 'compose' | 'polish' | 'translate',
    targetLanguage = 'ko',
  ) => {
    try {
      setLoading(true);
      onLoadingChange?.(true);
      setError(null);

      const res = await boardApi.draftPostAi({
        mode,
        prompt: prompt.trim() || undefined,
        subject,
        originalBody: editableText || undefined,
        targetLanguage,
        boardName,
      });

      const draftHtml = plainTextToParagraphHtml(res.body);
      onApply({
        subject: res.subject || undefined,
        bodyHtml: `${draftHtml}${preservedImagesHtml}`,
      });
      if (mode === 'compose') setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 초안 생성에 실패했습니다.');
    } finally {
      setLoading(false);
      onLoadingChange?.(false);
    }
  };

  return (
    <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/80 px-3 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f] shrink-0">
          <Sparkles className="h-3.5 w-3.5 text-[#0071e3]" />
          AI 작성 도우미
        </span>
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && prompt.trim() && !loading) {
              e.preventDefault();
              void runDraft('compose');
            }
          }}
          placeholder="예: 사내 워크숍 일정 안내 및 참가 신청 공지 작성"
          className="flex-1 min-w-[200px] rounded-lg border border-black/[0.08] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none transition"
        />
        <button
          type="button"
          disabled={loading || !prompt.trim()}
          onClick={() => void runDraft('compose')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-40 transition"
        >
          {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
          초안 생성
        </button>
        <button
          type="button"
          disabled={loading || !editableText}
          onClick={() => void runDraft('polish')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-40 transition"
        >
          <Wand2 className="h-3 w-3 text-[#0071e3]" />
          문체 다듬기
        </button>
        <button
          type="button"
          disabled={loading || !editableText}
          onClick={() => void runDraft('translate', 'en')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-40 transition"
        >
          <Languages className="h-3 w-3 text-[#0071e3]" />
          영문 번역
        </button>
      </div>
      {error && <p className="text-xs text-[#ff3b30]">{error}</p>}
    </div>
  );
};
