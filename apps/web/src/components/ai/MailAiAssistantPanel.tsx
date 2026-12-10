'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  FileText,
  Reply,
  Languages,
  UserPlus,
  CalendarPlus,
  Kanban,
  Image as ImageIcon,
  Loader2,
  CheckCircle2,
  Copy,
  RefreshCw,
  ChevronDown,
  Wand2,
  X,
} from 'lucide-react';
import { fetchApi, contactsApi } from '@/lib/api';
import { DatePicker } from '@/components/common/DatePicker';
import { useAiAssistant } from '@/hooks/useAiAssistant';
import {
  AiImageAnalysisResultDto,
  AiMailDraftResultDto,
  AiMailSummaryResultDto,
  AiParsedCalendarEventDto,
  AiParsedContactDto,
  AiParsedDeskTaskDto,
} from '@lemail/shared-types';

interface AttachmentItem {
  id: string;
  filename: string;
  contentType: string;
}

function formatDateTime24(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    const m = /^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/.exec(trimmed);
    return m ? `${m[1]} ${m[2]}` : trimmed;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toIsoDateTime(value: string): string {
  const trimmed = value.trim();
  const normalized = /^\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}$/.test(trimmed)
    ? trimmed.replace(' ', 'T')
    : trimmed;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? trimmed : d.toISOString();
}

const summaryClientCache = new Map<string, AiMailSummaryResultDto>();

interface MailAiAssistantPanelProps {
  mailId: string;
  subject: string;
  senderName?: string;
  senderEmail?: string;
  bodyHtml?: string;
  bodyText?: string;
  attachments?: AttachmentItem[];
  folderType?: string;
  onReplyWithDraft?: (draftBody: string) => void;
}

export const MailAiAssistantPanel: React.FC<MailAiAssistantPanelProps> = ({
  mailId,
  subject,
  senderName,
  senderEmail,
  bodyHtml,
  bodyText,
  attachments = [],
  folderType,
  onReplyWithDraft,
}) => {
  const { loaded, canUseAi, canAnalyzeImage, autoSummarizeOnRead } = useAiAssistant();
  const pathname = usePathname();
  const isInboxFolder = folderType
    ? folderType === 'INBOX'
    : pathname === '/mail/inbox' ||
      pathname?.startsWith('/mail/inbox/') ||
      (typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('folderType') === 'INBOX');
  const effectiveAutoSummarize = autoSummarizeOnRead && Boolean(isInboxFolder);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [autoSummarizing, setAutoSummarizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [summaryResult, setSummaryResult] = useState<AiMailSummaryResultDto | null>(null);
  const [draftResult, setDraftResult] = useState<AiMailDraftResultDto | null>(null);
  const [contactDraft, setContactDraft] = useState<AiParsedContactDto | null>(null);
  const [calendarDraft, setCalendarDraft] = useState<AiParsedCalendarEventDto | null>(null);
  const [deskTaskDraft, setDeskTaskDraft] = useState<AiParsedDeskTaskDto | null>(null);
  const [deskProjects, setDeskProjects] = useState<{ id: string; name: string; projectKey: string }[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedDeskAttachmentIds, setSelectedDeskAttachmentIds] = useState<string[]>([]);
  const [selectedDeskInlineKeys, setSelectedDeskInlineKeys] = useState<string[]>([]);
  const [imageResult, setImageResult] = useState<AiImageAnalysisResultDto | null>(null);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const lastAutoSummarizedMailIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isToolsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isToolsOpen]);

  const inlineBodyImages = useMemo(() => {
    const list: { key: string; label: string; fileName: string; dataUrl: string }[] = [];
    if (!bodyHtml) return list;
    const regex = /src=["'](data:image\/([^;"'\s]+);base64,[^"']+)["']/gi;
    let match: RegExpExecArray | null;
    let idx = 1;
    while ((match = regex.exec(bodyHtml)) !== null) {
      const sub = (match[2] || 'png').toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      list.push({
        key: `inline-${idx}`,
        label: `본문 인라인 이미지 #${idx}`,
        fileName: `mail-inline-${idx}.${sub}`,
        dataUrl: match[1],
      });
      idx++;
    }
    return list;
  }, [bodyHtml]);

  const imageCandidates = useMemo(() => {
    const list: { label: string; attachmentId?: string; dataUrl?: string }[] = [];
    for (const att of attachments) {
      if (att.contentType?.startsWith('image/')) {
        list.push({ label: att.filename || '첨부 이미지', attachmentId: att.id });
      }
    }
    for (const img of inlineBodyImages) {
      list.push({ label: img.label, dataUrl: img.dataUrl });
    }
    return list;
  }, [attachments, inlineBodyImages]);

  const resetResults = () => {
    setError(null);
    setStatusMsg(null);
    setSummaryResult(null);
    setDraftResult(null);
    setContactDraft(null);
    setCalendarDraft(null);
    setDeskTaskDraft(null);
    setImageResult(null);
  };

  useEffect(() => {
    setError(null);
    setStatusMsg(null);
    setDraftResult(null);
    setContactDraft(null);
    setCalendarDraft(null);
    setDeskTaskDraft(null);
    setImageResult(null);
    setAutoSummarizing(false);

    if (!mailId) {
      setSummaryResult(null);
      return;
    }

    const cached = summaryClientCache.get(mailId);
    if (cached) {
      setSummaryResult(cached);
      return;
    }

    setSummaryResult(null);

    if (!loaded || !canUseAi) return;

    let cancelled = false;

    const loadSummary = async () => {
      try {
        const cachedRes = await fetchApi<AiMailSummaryResultDto | null>(
          `/ai/mail/summarize/${encodeURIComponent(mailId)}`,
        );
        if (cancelled) return;
        if (cachedRes && cachedRes.summary) {
          summaryClientCache.set(mailId, cachedRes);
          setSummaryResult(cachedRes);
          return;
        }
      } catch {
        // 저장된 요약 조회 실패 시 무시하고 자동 요약 조건 확인
      }

      if (!effectiveAutoSummarize) return;
      if (!bodyHtml?.trim() && !bodyText?.trim()) return;
      if (lastAutoSummarizedMailIdRef.current === mailId) return;

      lastAutoSummarizedMailIdRef.current = mailId;
      setAutoSummarizing(true);
      try {
        const res = await fetchApi<AiMailSummaryResultDto>('/ai/mail/summarize', {
          method: 'POST',
          body: JSON.stringify({
            mailId,
            subject,
            sender: senderName ? `${senderName} <${senderEmail || ''}>` : senderEmail,
            bodyHtml,
            bodyText,
          }),
        });
        if (cancelled) return;
        summaryClientCache.set(mailId, res);
        setSummaryResult(res);
      } catch {
        // 자동 요약 실패 시 메일 읽기를 방해하지 않도록 조용히 무시
      } finally {
        if (!cancelled) {
          setAutoSummarizing(false);
        }
      }
    };

    void loadSummary();

    return () => {
      cancelled = true;
    };
  }, [mailId, loaded, canUseAi, effectiveAutoSummarize, subject, senderName, senderEmail, bodyHtml, bodyText]);

  if (!canUseAi) return null;

  const handleSummarize = async (forceRefresh = false) => {
    try {
      if (!forceRefresh && mailId && summaryClientCache.has(mailId)) {
        resetResults();
        setSummaryResult(summaryClientCache.get(mailId)!);
        return;
      }
      resetResults();
      setBusyAction('summarize');
      const res = await fetchApi<AiMailSummaryResultDto>('/ai/mail/summarize', {
        method: 'POST',
        body: JSON.stringify({
          mailId,
          forceRefresh,
          subject,
          sender: senderName ? `${senderName} <${senderEmail || ''}>` : senderEmail,
          bodyHtml,
          bodyText,
        }),
      });
      if (mailId) {
        summaryClientCache.set(mailId, res);
      }
      setSummaryResult(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDraft = async (mode: 'reply' | 'translate') => {
    try {
      resetResults();
      setBusyAction(mode);
      const res = await fetchApi<AiMailDraftResultDto>('/ai/mail/draft', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          subject,
          originalBody: bodyText || bodyHtml || '',
          targetLanguage: 'ko',
        }),
      });
      setDraftResult(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExtractContact = async (forceAi = false) => {
    if (!forceAi && summaryResult?.extractedContact) {
      setError(null);
      setStatusMsg(null);
      setDraftResult(null);
      setCalendarDraft(null);
      setDeskTaskDraft(null);
      setImageResult(null);
      setContactDraft(summaryResult.extractedContact);
      return;
    }
    try {
      resetResults();
      setBusyAction('contact');
      const res = await fetchApi<AiParsedContactDto>('/ai/contacts/parse', {
        method: 'POST',
        body: JSON.stringify({
          rawText: bodyText || bodyHtml || '',
          senderName,
          senderEmail,
        }),
      });
      setContactDraft(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveContact = async () => {
    if (!contactDraft) return;
    try {
      setBusyAction('save-contact');
      await contactsApi.createContact({
        name: contactDraft.name || senderName || contactDraft.email || '이름 없음',
        email: contactDraft.email || senderEmail || '',
        company: contactDraft.company || undefined,
        department: contactDraft.department || undefined,
        position: contactDraft.jobTitle || undefined,
        phone: contactDraft.mobile || contactDraft.phone || undefined,
        companyPhone: contactDraft.phone || undefined,
        address: contactDraft.address || undefined,
        websiteUrl: contactDraft.websiteUrl || undefined,
        memo: contactDraft.memo || undefined,
      });
      setStatusMsg('주소록에 연락처가 등록되었습니다.');
      setContactDraft(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExtractCalendar = async (forceAi = false) => {
    if (!forceAi && summaryResult?.extractedCalendar) {
      setError(null);
      setStatusMsg(null);
      setDraftResult(null);
      setContactDraft(null);
      setDeskTaskDraft(null);
      setImageResult(null);
      setCalendarDraft({
        ...summaryResult.extractedCalendar,
        startAt: formatDateTime24(summaryResult.extractedCalendar.startAt),
        endAt: formatDateTime24(summaryResult.extractedCalendar.endAt),
      });
      return;
    }
    try {
      resetResults();
      setBusyAction('calendar');
      const res = await fetchApi<AiParsedCalendarEventDto>('/ai/calendar/parse', {
        method: 'POST',
        body: JSON.stringify({
          rawText: `${subject}\n\n${bodyText || bodyHtml || ''}`,
          referenceDate: new Date().toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul',
        }),
      });
      setCalendarDraft({
        ...res,
        startAt: formatDateTime24(res.startAt),
        endAt: formatDateTime24(res.endAt),
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCalendar = async () => {
    if (!calendarDraft) return;
    try {
      setBusyAction('save-calendar');
      await fetchApi('/calendar/events', {
        method: 'POST',
        body: JSON.stringify({
          title: calendarDraft.title,
          description: calendarDraft.description || undefined,
          location: calendarDraft.location || undefined,
          startAt: toIsoDateTime(calendarDraft.startAt),
          endAt: toIsoDateTime(calendarDraft.endAt),
          isAllDay: Boolean(calendarDraft.isAllDay),
          sourceMailId: mailId,
        }),
      });
      setStatusMsg('일정이 캘린더에 등록되었습니다.');
      setCalendarDraft(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const loadDeskProjects = async () => {
    try {
      const projects = await fetchApi<{ id: string; name: string; projectKey: string }[]>('/desk/projects');
      const list = Array.isArray(projects) ? projects : [];
      setDeskProjects(list);
      if (list.length > 0 && !list.some((p) => p.id === selectedProjectId)) {
        setSelectedProjectId(list[0].id);
      }
      return list;
    } catch {
      return [];
    }
  };

  const resetDeskMediaSelection = () => {
    setSelectedDeskAttachmentIds(attachments.map((a) => a.id));
    setSelectedDeskInlineKeys(inlineBodyImages.map((img) => img.key));
  };

  const handleExtractDeskTask = async (forceAi = false) => {
    if (!forceAi && summaryResult?.extractedDeskTask) {
      setError(null);
      setStatusMsg(null);
      setDraftResult(null);
      setContactDraft(null);
      setCalendarDraft(null);
      setImageResult(null);
      setDeskTaskDraft(summaryResult.extractedDeskTask);
      resetDeskMediaSelection();
      await loadDeskProjects();
      return;
    }
    try {
      resetResults();
      setBusyAction('desk');
      const [res] = await Promise.all([
        fetchApi<AiParsedDeskTaskDto>('/ai/desk/parse', {
          method: 'POST',
          body: JSON.stringify({
            rawText: bodyText || bodyHtml || '',
            subject,
            senderName,
            senderEmail,
            referenceDate: new Date().toISOString(),
          }),
        }),
        loadDeskProjects(),
      ]);
      setDeskTaskDraft(res);
      resetDeskMediaSelection();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveDeskTask = async () => {
    if (!deskTaskDraft) return;
    if (!selectedProjectId) {
      setError('업무 데스크에 등록할 프로젝트를 선택해 주세요.');
      return;
    }
    if (!deskTaskDraft.title.trim()) {
      setError('할 일 제목을 입력해 주세요.');
      return;
    }
    try {
      setBusyAction('save-desk');
      const selectedInlines = inlineBodyImages.filter((img) =>
        selectedDeskInlineKeys.includes(img.key),
      );
      const created = await fetchApi<{ taskNumber?: number }>('/desk/tasks/from-mail', {
        method: 'POST',
        body: JSON.stringify({
          projectId: selectedProjectId,
          title: deskTaskDraft.title.trim(),
          notes: deskTaskDraft.notes || undefined,
          priority: deskTaskDraft.priority || 'medium',
          dueDate: deskTaskDraft.dueDate || undefined,
          sourceMailId: mailId,
          attachmentIds:
            selectedDeskAttachmentIds.length > 0 ? selectedDeskAttachmentIds : undefined,
          inlineImages:
            selectedInlines.length > 0
              ? selectedInlines.map((img) => ({
                  fileName: img.fileName,
                  dataUrl: img.dataUrl,
                }))
              : undefined,
        }),
      });
      const proj = deskProjects.find((p) => p.id === selectedProjectId);
      const mediaCount = selectedDeskAttachmentIds.length + selectedInlines.length;
      const mediaSuffix = mediaCount > 0 ? ` (첨부·이미지 ${mediaCount}건 포함)` : '';
      setStatusMsg(
        proj && created?.taskNumber
          ? `칸반(${proj.projectKey}-${created.taskNumber})에 할 일이 등록되었습니다.${mediaSuffix}`
          : `칸반에 할 일이 등록되었습니다.${mediaSuffix}`,
      );
      setDeskTaskDraft(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnalyzeImage = async () => {
    const target = imageCandidates[selectedImageIdx];
    if (!target) return;
    try {
      resetResults();
      setBusyAction('image');
      const res = await fetchApi<AiImageAnalysisResultDto>('/ai/mail/analyze-image', {
        method: 'POST',
        body: JSON.stringify({
          mailId,
          attachmentId: target.attachmentId,
          imageDataUrl: target.dataUrl,
          extractContact: true,
        }),
      });
      setImageResult(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyAction(null);
    }
  };

  const isBusy = busyAction !== null;

  return (
    <div className="rounded-xl bg-[#f5f5f7]/60 px-4 py-2 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={isBusy}
          onClick={() => handleSummarize(false)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-40 transition"
        >
          {busyAction === 'summarize' || autoSummarizing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
          ) : (
            <FileText className="h-3.5 w-3.5 text-[#0071e3]" />
          )}
          <span>{autoSummarizing ? '요약 생성 중...' : '메일 요약'}</span>
        </button>

        <div className="relative" ref={toolsMenuRef}>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setIsToolsOpen((prev) => !prev)}
            aria-expanded={isToolsOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-40 ${
              isToolsOpen
                ? 'border-[#0071e3] bg-white text-[#0071e3]'
                : 'border-black/[0.08] bg-white text-[#1d1d1f] hover:bg-black/[0.03]'
            }`}
          >
            {isBusy && busyAction !== 'summarize' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
            ) : (
              <Wand2 className="h-3.5 w-3.5 text-[#0071e3]" />
            )}
            <span>AI 도구</span>
            <ChevronDown
              className={`h-3 w-3 text-[#86868b] transition-transform duration-150 ${
                isToolsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isToolsOpen && (
            <div className="absolute right-0 top-full mt-1.5 min-w-[15.5rem] w-max rounded-xl border border-black/[0.08] bg-white py-1.5 shadow-xl z-40">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setIsToolsOpen(false);
                  handleDraft('reply');
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-[#1d1d1f] hover:bg-[#007aff]/10 hover:text-[#0071e3] flex items-center gap-2 whitespace-nowrap transition"
              >
                <Reply className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
                <span>답장 초안 작성</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setIsToolsOpen(false);
                  handleDraft('translate');
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-[#1d1d1f] hover:bg-[#007aff]/10 hover:text-[#0071e3] flex items-center gap-2 whitespace-nowrap transition"
              >
                <Languages className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
                <span>한국어 번역</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setIsToolsOpen(false);
                  handleExtractContact();
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-[#1d1d1f] hover:bg-[#007aff]/10 hover:text-[#0071e3] flex items-center justify-between gap-3 whitespace-nowrap transition"
              >
                <span className="flex items-center gap-2">
                  <UserPlus className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
                  <span>서명에서 연락처 추출</span>
                </span>
                {summaryResult?.extractedContact && (
                  <span className="shrink-0 whitespace-nowrap rounded bg-[#0071e3]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0071e3]">
                    요약됨
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setIsToolsOpen(false);
                  handleExtractCalendar();
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-[#1d1d1f] hover:bg-[#007aff]/10 hover:text-[#0071e3] flex items-center justify-between gap-3 whitespace-nowrap transition"
              >
                <span className="flex items-center gap-2">
                  <CalendarPlus className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
                  <span>본문에서 일정 추출</span>
                </span>
                {summaryResult?.extractedCalendar && (
                  <span className="shrink-0 whitespace-nowrap rounded bg-[#0071e3]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0071e3]">
                    요약됨
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setIsToolsOpen(false);
                  handleExtractDeskTask();
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-[#1d1d1f] hover:bg-[#007aff]/10 hover:text-[#0071e3] flex items-center justify-between gap-3 whitespace-nowrap transition"
              >
                <span className="flex items-center gap-2">
                  <Kanban className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
                  <span>본문에서 칸반 할 일 추출</span>
                </span>
                {summaryResult?.extractedDeskTask && (
                  <span className="shrink-0 whitespace-nowrap rounded bg-[#0071e3]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#0071e3]">
                    요약됨
                  </span>
                )}
              </button>

              {canAnalyzeImage && imageCandidates.length > 0 && (
                <div className="mt-1 pt-1 border-t border-black/[0.06] px-2 space-y-1">
                  {imageCandidates.length > 1 && (
                    <select
                      value={selectedImageIdx}
                      onChange={(e) => setSelectedImageIdx(Number(e.target.value))}
                      aria-label="해석할 이미지 선택"
                      className="w-full rounded-lg border border-black/[0.08] bg-[#f5f5f7] px-2 py-1 text-[11px] text-[#1d1d1f]"
                    >
                      {imageCandidates.map((img, i) => (
                        <option key={i} value={i}>
                          {img.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setIsToolsOpen(false);
                      handleAnalyzeImage();
                    }}
                    className="w-full px-1 py-1.5 text-left text-xs text-[#1d1d1f] hover:bg-[#007aff]/10 hover:text-[#0071e3] flex items-center gap-2 rounded-lg transition"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-[#0071e3]" />
                    <span>첨부 이미지 해석</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#ff3b30]/20 bg-[#ff3b30]/[0.06] px-3 py-2 text-xs text-[#d70015]">
          {error}
        </div>
      )}

      {statusMsg && (
        <div className="flex items-center gap-1.5 rounded-lg border border-[#34c759]/25 bg-[#34c759]/10 px-3 py-2 text-xs font-medium text-[#248a3d]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {statusMsg}
        </div>
      )}

      {autoSummarizing && !summaryResult && (
        <div className="flex items-center gap-2 rounded-xl border border-[#0071e3]/20 bg-[#0071e3]/[0.05] px-4 py-3 text-xs text-[#1d1d1f]/80">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3] shrink-0" />
          <span>AI가 메일 핵심 내용을 자동으로 요약하고 있습니다...</span>
        </div>
      )}

      {summaryResult && (
        <div className="relative rounded-xl border border-black/[0.08] bg-white p-4 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <p className="font-semibold text-[#1d1d1f]">
                {effectiveAutoSummarize ? 'AI 자동 요약' : '메일 요약'}
              </p>
              {summaryResult.cached && (
                <span className="rounded-md bg-[#f5f5f7] px-1.5 py-0.5 text-[10px] font-medium text-[#86868b]">
                  저장된 요약
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleSummarize(true)}
              title="최신 기준으로 다시 요약"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.08] disabled:opacity-40 transition"
            >
              <RefreshCw className={`h-3 w-3 ${busyAction === 'summarize' ? 'animate-spin' : ''}`} />
              다시 요약
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSummaryResult(null)}
            aria-label="요약 닫기"
            title="닫기"
            className="absolute right-3 top-3.5 text-[#86868b] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <p className="text-[#1d1d1f]/80 leading-relaxed whitespace-pre-wrap">{summaryResult.summary}</p>
          {summaryResult.actionItems.length > 0 && (
            <div>
              <p className="font-semibold text-[#0071e3] mb-1">할 일</p>
              <ul className="list-disc pl-4 space-y-0.5 text-[#6e6e73]">
                {summaryResult.actionItems.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {summaryResult.keyDates && summaryResult.keyDates.length > 0 && (
            <div>
              <p className="font-semibold text-[#0071e3] mb-1">주요 일정</p>
              <ul className="list-disc pl-4 space-y-0.5 text-[#6e6e73]">
                {summaryResult.keyDates.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>
          )}
          {(summaryResult.extractedContact ||
            summaryResult.extractedCalendar ||
            summaryResult.extractedDeskTask) && (
            <div className="pt-1.5 border-t border-black/[0.06] flex flex-wrap items-center gap-1.5">
              {summaryResult.extractedContact && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleExtractContact(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#0071e3]/25 bg-[#0071e3]/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.12] disabled:opacity-40 transition"
                >
                  <UserPlus className="h-3 w-3" />
                  서명 연락처 등록
                </button>
              )}
              {summaryResult.extractedCalendar && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleExtractCalendar(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#0071e3]/25 bg-[#0071e3]/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.12] disabled:opacity-40 transition"
                >
                  <CalendarPlus className="h-3 w-3" />
                  추출된 일정 등록
                </button>
              )}
              {summaryResult.extractedDeskTask && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleExtractDeskTask(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#0071e3]/25 bg-[#0071e3]/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/[0.12] disabled:opacity-40 transition"
                >
                  <Kanban className="h-3 w-3" />
                  추출된 칸반 할 일 등록
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {draftResult && (
        <div className="relative rounded-xl border border-black/[0.08] bg-white p-4 text-xs space-y-2">
          <button
            type="button"
            onClick={() => setDraftResult(null)}
            aria-label="AI 생성 결과 닫기"
            title="닫기"
            className="absolute right-3 top-3 text-[#86868b] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <p className="font-semibold text-[#1d1d1f]">AI 생성 결과</p>
          <pre className="whitespace-pre-wrap font-sans text-[#1d1d1f]/85 bg-[#f5f5f7] rounded-lg p-3 border border-black/[0.06]">
            {draftResult.body}
          </pre>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(draftResult.body);
                setStatusMsg('클립보드에 복사되었습니다.');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
            >
              <Copy className="h-3 w-3" />
              복사
            </button>
            {onReplyWithDraft && (
              <button
                type="button"
                onClick={() => onReplyWithDraft(draftResult.body)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0062c4]"
              >
                <Reply className="h-3 w-3" />
                답장 화면으로 이동
              </button>
            )}
          </div>
        </div>
      )}

      {contactDraft && (
        <div className="relative rounded-xl border border-black/[0.08] bg-white p-4 text-xs space-y-2.5">
          <button
            type="button"
            onClick={() => setContactDraft(null)}
            aria-label="연락처 추출 닫기"
            title="닫기"
            className="absolute right-3 top-3 text-[#86868b] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <p className="font-semibold text-[#1d1d1f]">추출된 연락처 확인</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <input
              value={contactDraft.name || ''}
              onChange={(e) => setContactDraft({ ...contactDraft, name: e.target.value })}
              placeholder="이름"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={contactDraft.email || ''}
              onChange={(e) => setContactDraft({ ...contactDraft, email: e.target.value })}
              placeholder="이메일"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={contactDraft.company || ''}
              onChange={(e) => setContactDraft({ ...contactDraft, company: e.target.value })}
              placeholder="회사"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={contactDraft.department || ''}
              onChange={(e) => setContactDraft({ ...contactDraft, department: e.target.value })}
              placeholder="부서"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={contactDraft.jobTitle || ''}
              onChange={(e) => setContactDraft({ ...contactDraft, jobTitle: e.target.value })}
              placeholder="직책"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={contactDraft.mobile || contactDraft.phone || ''}
              onChange={(e) => setContactDraft({ ...contactDraft, mobile: e.target.value })}
              placeholder="연락처"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleSaveContact}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              주소록에 저장
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleExtractContact(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
            >
              <RefreshCw className="h-3 w-3" />
              AI로 다시 추출
            </button>
          </div>
        </div>
      )}

      {calendarDraft && (
        <div className="relative rounded-xl border border-black/[0.08] bg-white p-4 text-xs space-y-2.5">
          <button
            type="button"
            onClick={() => setCalendarDraft(null)}
            aria-label="일정 추출 닫기"
            title="닫기"
            className="absolute right-3 top-3 text-[#86868b] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <p className="font-semibold text-[#1d1d1f]">추출된 일정 확인</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={calendarDraft.title}
              onChange={(e) => setCalendarDraft({ ...calendarDraft, title: e.target.value })}
              placeholder="일정 제목"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 sm:col-span-2 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={calendarDraft.startAt}
              onChange={(e) => setCalendarDraft({ ...calendarDraft, startAt: e.target.value })}
              placeholder="시작 일시"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={calendarDraft.endAt}
              onChange={(e) => setCalendarDraft({ ...calendarDraft, endAt: e.target.value })}
              placeholder="종료 일시"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
            />
            <input
              value={calendarDraft.location || ''}
              onChange={(e) => setCalendarDraft({ ...calendarDraft, location: e.target.value })}
              placeholder="장소"
              className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 sm:col-span-2 focus:border-[#0071e3] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleSaveCalendar}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4]"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              일정에 저장
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleExtractCalendar(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
            >
              <RefreshCw className="h-3 w-3" />
              AI로 다시 추출
            </button>
          </div>
        </div>
      )}

      {deskTaskDraft && (
        <div className="relative rounded-xl border border-black/[0.08] bg-white p-4 text-xs space-y-2.5">
          <button
            type="button"
            onClick={() => setDeskTaskDraft(null)}
            aria-label="칸반 할 일 추출 닫기"
            title="닫기"
            className="absolute right-3 top-3 text-[#86868b] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <p className="font-semibold text-[#1d1d1f]">칸반 할 일 등록</p>
          {deskProjects.length === 0 ? (
            <p className="text-[#86868b]">
              업무 데스크에 등록된 프로젝트가 없습니다. 먼저 업무 데스크에서 프로젝트를 생성해 주세요.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  aria-label="칸반 프로젝트 선택"
                  className="rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
                >
                  {deskProjects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      [{proj.projectKey}] {proj.name}
                    </option>
                  ))}
                </select>
                <select
                  value={deskTaskDraft.priority || 'medium'}
                  onChange={(e) =>
                    setDeskTaskDraft({
                      ...deskTaskDraft,
                      priority: e.target.value as AiParsedDeskTaskDto['priority'],
                    })
                  }
                  aria-label="우선순위 선택"
                  className="rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 focus:border-[#0071e3] focus:outline-none"
                >
                  <option value="none">우선순위: 없음</option>
                  <option value="low">우선순위: 낮음</option>
                  <option value="medium">우선순위: 보통</option>
                  <option value="high">우선순위: 높음</option>
                  <option value="urgent">우선순위: 긴급</option>
                </select>
                <DatePicker
                  value={deskTaskDraft.dueDate || ''}
                  onChange={(dateStr) =>
                    setDeskTaskDraft({ ...deskTaskDraft, dueDate: dateStr || null })
                  }
                  placeholder="마감일 선택"
                  size="sm"
                  allowClear
                />
                <input
                  value={deskTaskDraft.title}
                  onChange={(e) => setDeskTaskDraft({ ...deskTaskDraft, title: e.target.value })}
                  placeholder="할 일 제목"
                  className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 sm:col-span-3 focus:border-[#0071e3] focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={deskTaskDraft.notes || ''}
                  onChange={(e) => setDeskTaskDraft({ ...deskTaskDraft, notes: e.target.value })}
                  placeholder="세부 내용 (선택)"
                  className="rounded-lg border border-black/[0.08] px-2.5 py-1.5 sm:col-span-3 focus:border-[#0071e3] focus:outline-none resize-none"
                />
              </div>
              {(attachments.length > 0 || inlineBodyImages.length > 0) && (
                <div className="rounded-lg border border-black/[0.06] bg-[#f5f5f7]/60 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#6e6e73]">
                    <span>메일 첨부·본문 이미지 함께 등록</span>
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected =
                          selectedDeskAttachmentIds.length === attachments.length &&
                          selectedDeskInlineKeys.length === inlineBodyImages.length;
                        if (allSelected) {
                          setSelectedDeskAttachmentIds([]);
                          setSelectedDeskInlineKeys([]);
                        } else {
                          resetDeskMediaSelection();
                        }
                      }}
                      className="text-[#0071e3] hover:underline"
                    >
                      {selectedDeskAttachmentIds.length === attachments.length &&
                      selectedDeskInlineKeys.length === inlineBodyImages.length
                        ? '전체 해제'
                        : '전체 선택'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {attachments.map((att) => {
                      const checked = selectedDeskAttachmentIds.includes(att.id);
                      return (
                        <label
                          key={att.id}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
                            checked
                              ? 'border-[#0071e3]/40 bg-[#0071e3]/5 text-[#1d1d1f]'
                              : 'border-black/[0.08] bg-white text-[#86868b]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedDeskAttachmentIds((prev) =>
                                e.target.checked
                                  ? [...prev, att.id]
                                  : prev.filter((id) => id !== att.id),
                              );
                            }}
                            className="h-3 w-3 accent-[#0071e3]"
                          />
                          <span className="max-w-[180px] truncate">{att.filename}</span>
                        </label>
                      );
                    })}
                    {inlineBodyImages.map((img) => {
                      const checked = selectedDeskInlineKeys.includes(img.key);
                      return (
                        <label
                          key={img.key}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
                            checked
                              ? 'border-[#0071e3]/40 bg-[#0071e3]/5 text-[#1d1d1f]'
                              : 'border-black/[0.08] bg-white text-[#86868b]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedDeskInlineKeys((prev) =>
                                e.target.checked
                                  ? [...prev, img.key]
                                  : prev.filter((k) => k !== img.key),
                              );
                            }}
                            className="h-3 w-3 accent-[#0071e3]"
                          />
                          <span>{img.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleSaveDeskTask}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-40"
                >
                  <Kanban className="h-3.5 w-3.5" />
                  칸반에 할 일 등록
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleExtractDeskTask(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
                >
                  <RefreshCw className="h-3 w-3" />
                  AI로 다시 추출
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {imageResult && (
        <div className="relative rounded-xl border border-black/[0.08] bg-white p-4 text-xs space-y-2">
          <button
            type="button"
            onClick={() => setImageResult(null)}
            aria-label="이미지 해석 닫기"
            title="닫기"
            className="absolute right-3 top-3 text-[#86868b] hover:text-[#1d1d1f]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <p className="font-semibold text-[#1d1d1f]">이미지 AI 해석 결과</p>
          <p className="text-[#1d1d1f]/80 leading-relaxed whitespace-pre-wrap">
            {imageResult.description}
          </p>
          {imageResult.extractedText && (
            <div className="rounded-lg bg-[#f5f5f7] p-2.5 border border-black/[0.06] text-[#6e6e73] whitespace-pre-wrap">
              <span className="font-semibold text-[#1d1d1f]">추출된 텍스트: </span>
              {imageResult.extractedText}
            </div>
          )}
          {imageResult.detectedContact && (
            <button
              type="button"
              onClick={() => {
                setContactDraft(imageResult.detectedContact!);
                setImageResult(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              감지된 명함 연락처 → 주소록 추가
            </button>
          )}
        </div>
      )}
    </div>
  );
};
