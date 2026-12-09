'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fetchApi, calendarApi, contactsApi } from '@/lib/api';
import { openComposeWindow } from '@/lib/composeWindow';
import { fetchMailFoldersCached } from '@/lib/mail-folders-cache';
import { SandboxedMailBody } from '@/components/mail/SandboxedMailBody';
import {
  MailMessageDto,
  MailFolderDto,
  FolderType,
  CalendarDto,
  CreateCalendarEventDto,
  UpdateCalendarEventDto,
  ContactEmailStatusDto,
  ContactGroupDto,
} from '@lemail/shared-types';
import { EventModal } from '@/components/calendar/EventModal';
import { ContactModal } from '@/components/contacts/ContactModal';
import { MailAiAssistantPanel } from '@/components/ai/MailAiAssistantPanel';
import { ToastBanner, useToast, formatFileSize } from '@/components/common/ToastBanner';
import {
  MarkdownPreviewModal,
  isMarkdownAttachment,
  type MarkdownPreviewTarget,
} from '@/components/common/MarkdownPreviewModal';
import {
  ArrowLeft,
  Download,
  Eye,
  Paperclip,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  FileText,
  Clock,
  Reply,
  ReplyAll,
  Forward,
  Mail as MailIcon,
  MailCheck,
  Star,
  CalendarPlus,
  Kanban,
  ExternalLink,
  Lock,
  UserPlus,
  FolderInput,
  Folder,
  Inbox,
  Send,
  FileEdit,
  ChevronDown,
} from 'lucide-react';

export interface MailReadingPaneProps {
  mailId: string | null;
  folderId?: string;
  standalone?: boolean;
  onRefreshList?: () => void;
  onDeleted?: (deletedId: string) => void;
  onMoved?: (movedId: string, targetFolderId: string) => void;
  onReadChanged?: (mailId: string, isRead: boolean) => void;
  onStarChanged?: (mailId: string, isStarred: boolean) => void;
}

export const MailReadingPane: React.FC<MailReadingPaneProps> = ({
  mailId,
  folderId,
  standalone = false,
  onRefreshList,
  onDeleted,
  onMoved,
  onReadChanged,
  onStarChanged,
}) => {
  const router = useRouter();
  const { toast, showToast } = useToast();
  const [mail, setMail] = useState<MailMessageDto | null>(null);
  const [folders, setFolders] = useState<MailFolderDto[]>([]);
  const [spamFolderId, setSpamFolderId] = useState<string | null>(null);
  const [isMoveOpen, setIsMoveOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const moveMenuRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [calendars, setCalendars] = useState<CalendarDto[]>([]);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);

  const [emailStatuses, setEmailStatuses] = useState<Record<string, ContactEmailStatusDto>>({});
  const [contactGroups, setContactGroups] = useState<ContactGroupDto[]>([]);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactInitialValues, setContactInitialValues] = useState<{
    name?: string;
    email?: string;
  } | null>(null);
  const [mdPreview, setMdPreview] = useState<MarkdownPreviewTarget | null>(null);

  const extractEmail = (raw?: string | null): string => {
    if (!raw) return '';
    const match = raw.match(/<([^>]+)>/);
    return (match ? match[1] : raw).trim().toLowerCase();
  };

  const canAddExternalContact = (raw?: string | null): boolean => {
    const email = extractEmail(raw);
    if (!email || !email.includes('@')) return false;
    const status = emailStatuses[email];
    return Boolean(status && !status.inContacts && !status.isCompanyUser && !status.isSelf);
  };

  const handleOpenAddContact = async (name?: string | null, rawEmail?: string | null) => {
    const email = extractEmail(rawEmail);
    if (!email) return;
    const cleanedName = (name || '').replace(/["'<>]/g, '').trim();
    const fallbackName = cleanedName && cleanedName.toLowerCase() !== email ? cleanedName : email.split('@')[0];
    setContactInitialValues({ name: fallbackName, email });
    try {
      if (contactGroups.length === 0) {
        const groups = await contactsApi.getGroups().catch(() => [] as ContactGroupDto[]);
        setContactGroups(groups || []);
      }
    } finally {
      setContactModalOpen(true);
    }
  };

  const handleContactSaved = () => {
    const savedEmail = extractEmail(contactInitialValues?.email);
    if (savedEmail) {
      setEmailStatuses((prev) => ({
        ...prev,
        [savedEmail]: {
          email: savedEmail,
          inContacts: true,
          isCompanyUser: prev[savedEmail]?.isCompanyUser ?? false,
          isSelf: prev[savedEmail]?.isSelf ?? false,
          contactId: prev[savedEmail]?.contactId ?? null,
        },
      }));
    }
    setContactModalOpen(false);
  };

  const handleOpenCreateCalendarEvent = async () => {
    try {
      if (calendars.length === 0) {
        const cals = await calendarApi.getCalendars();
        setCalendars(cals || []);
      }
      setCalendarModalOpen(true);
    } catch (err: any) {
      showToast(err?.message || '캘린더 목록을 불러오지 못했습니다.', 'error');
    }
  };

  const handleSaveCalendarEvent = async (
    payload: CreateCalendarEventDto | UpdateCalendarEventDto,
  ) => {
    await calendarApi.createEvent(payload as CreateCalendarEventDto);
    showToast('캘린더에 일정이 등록되었습니다.');
  };

  const handleCreateDeskTask = async () => {
    if (!mail) return;
    try {
      const projects = await fetchApi<any[]>('/desk/projects');
      if (!projects || projects.length === 0) {
        showToast('업무 데스크에 먼저 프로젝트를 생성해 주세요.', 'error');
        return;
      }
      const target = projects[0];
      const created = await fetchApi<any>('/desk/tasks/from-mail', {
        method: 'POST',
        body: JSON.stringify({
          projectId: target.id,
          title: mail.subject || '(제목 없음)',
          notes: `발신자: ${mail.sender}`,
          sourceMailId: mail.id,
        }),
      });
      showToast(
        `업무 데스크(${target.projectKey}-${created.taskNumber})에 등록되었습니다.`,
      );
    } catch (err: any) {
      showToast(err?.message || '업무 등록에 실패했습니다.', 'error');
    }
  };

  useEffect(() => {
    if (!mailId) {
      setMail(null);
      return;
    }

    let cancelled = false;
    const loadMail = async () => {
      try {
        setLoading(true);
        const detailUrl = folderId
          ? `/mails/${mailId}?folderId=${encodeURIComponent(folderId)}`
          : `/mails/${mailId}`;
        const data = await fetchApi<MailMessageDto>(detailUrl);
        if (cancelled) return;
        setMail(data);

        const candidateEmails = Array.from(
          new Set(
            [
              extractEmail(data.sender),
              ...(data.recipients || []).map((r) => extractEmail(r.address)),
            ].filter((e) => e && e.includes('@')),
          ),
        );
        if (candidateEmails.length > 0) {
          contactsApi
            .checkEmails(candidateEmails)
            .then((res) => {
              if (!cancelled && res?.statuses) {
                setEmailStatuses(res.statuses);
              }
            })
            .catch(() => {
              if (!cancelled) setEmailStatuses({});
            });
        } else {
          setEmailStatuses({});
        }

        const loadedFolders = await fetchMailFoldersCached();
        if (cancelled) return;
        setFolders(loadedFolders || []);
        const spam = (loadedFolders || []).find((f) => f.type === FolderType.SPAM);
        if (spam) {
          setSpamFolderId(spam.id);
        }

        window.dispatchEvent(new CustomEvent('mail:refresh-folders'));
      } catch (err: any) {
        if (!cancelled) {
          if (standalone) {
            showToast(err.message || '메일을 불러올 수 없습니다.', 'error');
            router.push('/mail/inbox');
          } else {
            console.error('메일 상세 조회 오류:', err);
          }
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    setIsMoveOpen(false);
    loadMail();
    return () => {
      cancelled = true;
    };
  }, [mailId, folderId, standalone, router]);

  useEffect(() => {
    const handleRefreshFolders = async () => {
      try {
        const latest = await fetchMailFoldersCached();
        setFolders(latest || []);
        const spam = (latest || []).find((f) => f.type === FolderType.SPAM);
        if (spam) {
          setSpamFolderId(spam.id);
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener('mail:refresh-folders', handleRefreshFolders);
    return () => {
      window.removeEventListener('mail:refresh-folders', handleRefreshFolders);
    };
  }, []);

  useEffect(() => {
    if (!isMoveOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (moveMenuRef.current && !moveMenuRef.current.contains(e.target as Node)) {
        setIsMoveOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoveOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMoveOpen]);

  const flattenedFolders = useMemo(() => {
    const list: Array<MailFolderDto & { depth: number }> = [];
    const walk = (nodes: MailFolderDto[], depth = 0) => {
      for (const node of nodes) {
        list.push({ ...node, depth });
        if (node.children && node.children.length > 0) {
          walk(node.children, depth + 1);
        }
      }
    };
    walk(folders);
    return list;
  }, [folders]);

  const getFolderIcon = (folderType: FolderType) => {
    switch (folderType) {
      case FolderType.INBOX:
        return <Inbox className="h-3.5 w-3.5 text-sky-600 shrink-0" />;
      case FolderType.SENT:
        return <Send className="h-3.5 w-3.5 text-sky-600 shrink-0" />;
      case FolderType.DRAFTS:
        return <FileEdit className="h-3.5 w-3.5 text-amber-600 shrink-0" />;
      case FolderType.SPAM:
        return <ShieldAlert className="h-3.5 w-3.5 text-rose-500 shrink-0" />;
      case FolderType.TRASH:
        return <Trash2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
      case FolderType.CUSTOM:
      default:
        return <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" />;
    }
  };

  const handleMove = async (targetFolder: MailFolderDto) => {
    if (!mail || moving || mail.folderId === targetFolder.id) return;
    setIsMoveOpen(false);
    setMoving(true);
    try {
      const sourceFolderId = folderId || mail.folderId;
      await fetchApi(`/mails/${mail.id}/move`, {
        method: 'PATCH',
        body: JSON.stringify({
          targetFolderId: targetFolder.id,
          ...(sourceFolderId ? { folderId: sourceFolderId } : {}),
        }),
      });
      window.dispatchEvent(new CustomEvent('mail:refresh-folders'));
      if (standalone) {
        setMail((prev) => (prev ? { ...prev, folderId: targetFolder.id } : prev));
        showToast(`[${targetFolder.name}] 편지함으로 이동했습니다.`);
      } else {
        onMoved?.(mail.id, targetFolder.id);
        onRefreshList?.();
        showToast(`[${targetFolder.name}] 편지함으로 이동했습니다.`);
      }
    } catch (err: any) {
      showToast(err.message || '편지함 이동 실패', 'error');
    } finally {
      setMoving(false);
    }
  };

  const handleToggleRead = async () => {
    if (!mail) return;
    const nextRead = !mail.isRead;
    try {
      await fetchApi(`/mails/${mail.id}/read`, {
        method: 'PATCH',
        body: JSON.stringify({ isRead: nextRead }),
      });
      setMail({ ...mail, isRead: nextRead });
      onReadChanged?.(mail.id, nextRead);
      window.dispatchEvent(new CustomEvent('mail:refresh-folders'));
    } catch (err: any) {
      showToast(err.message || '읽음 상태 변경 실패', 'error');
    }
  };

  const handleToggleStar = async () => {
    if (!mail) return;
    const nextStarred = !mail.isStarred;
    try {
      await fetchApi(`/mails/${mail.id}/star`, {
        method: 'PATCH',
        body: JSON.stringify({ isStarred: nextStarred }),
      });
      setMail({ ...mail, isStarred: nextStarred });
      onStarChanged?.(mail.id, nextStarred);
    } catch (err: any) {
      showToast(err.message || '중요 표시 변경 실패', 'error');
    }
  };

  const handleReportSpam = async () => {
    if (!mail) return;
    if (
      !confirm(
        '이 메일을 스팸으로 신고하시겠습니까?\n발신자가 차단 목록에 등록되며 메일이 스팸메일함으로 이동합니다.',
      )
    )
      return;
    try {
      const res = await fetchApi<{ success: boolean; message: string }>(
        `/mails/${mail.id}/report-spam`,
        { method: 'POST' },
      );
      showToast(res.message || '스팸 신고 처리되었습니다.');
      window.dispatchEvent(new CustomEvent('mail:refresh-folders'));
      if (standalone) {
        router.push('/mail/inbox');
      } else {
        onDeleted?.(mail.id);
        onRefreshList?.();
      }
    } catch (err: any) {
      showToast(err.message || '스팸 신고 실패', 'error');
    }
  };

  const handleUnreportSpam = async () => {
    if (!mail) return;
    if (
      !confirm(
        '이 메일을 스팸 해제하고 받은편지함으로 복원하시겠습니까?\n발신자가 수신 허용 목록에 등록됩니다.',
      )
    )
      return;
    try {
      const res = await fetchApi<{ success: boolean; message: string }>(
        `/mails/${mail.id}/unreport-spam`,
        { method: 'POST' },
      );
      showToast(res.message || '받은편지함으로 복원되었습니다.');
      window.dispatchEvent(new CustomEvent('mail:refresh-folders'));
      if (standalone) {
        router.push('/mail/inbox');
      } else {
        onDeleted?.(mail.id);
        onRefreshList?.();
      }
    } catch (err: any) {
      showToast(err.message || '스팸 해제 실패', 'error');
    }
  };

  const handleDelete = async () => {
    if (!mail) return;
    if (!confirm('이 메일을 정말 삭제하시겠습니까?')) return;
    try {
      const targetFolderId = folderId || mail.folderId;
      const deleteUrl = targetFolderId
        ? `/mails/${mail.id}?folderId=${encodeURIComponent(targetFolderId)}`
        : `/mails/${mail.id}`;
      await fetchApi(deleteUrl, { method: 'DELETE' });
      window.dispatchEvent(new CustomEvent('mail:refresh-folders'));
      if (standalone) {
        router.push('/mail/inbox');
      } else {
        onDeleted?.(mail.id);
        onRefreshList?.();
      }
    } catch (err: any) {
      showToast(err.message || '삭제 실패', 'error');
    }
  };

  if (!mailId) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-white text-[#86868b] p-8 select-none">
        <div className="w-16 h-16 rounded-2xl bg-[#f5f5f7] flex items-center justify-center mb-3">
          <MailIcon className="h-8 w-8 text-[#c7c7cc] stroke-[1.5]" />
        </div>
        <p className="text-[14px] font-medium text-[#6e6e73]">선택된 메일이 없습니다</p>
        <p className="text-[12px] text-[#86868b] mt-1">목록에서 메일을 선택하면 이곳에 본문이 표시됩니다.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-white text-[#86868b] p-8">
        <div className="w-6 h-6 rounded-full border-2 border-[#0071e3]/20 border-t-[#0071e3] animate-spin mb-3" />
        <p className="text-xs font-medium">메일을 불러오는 중...</p>
      </div>
    );
  }

  if (!mail) return null;

  const senderDisplayName = mail.senderName?.trim() || '';
  const senderInitialSource = senderDisplayName || mail.sender;
  const senderInitial = senderInitialSource
    ? senderInitialSource.replace(/["'<]/g, '').trim().slice(0, 1).toUpperCase()
    : 'M';

  const isPopup =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('popup') === '1' ||
      window.name.startsWith('lemail_mail_'));

  return (
    <div className={`flex-1 flex flex-col min-h-0 bg-white ${standalone && !isPopup ? 'm-3 sm:m-5 rounded-2xl border border-black/[0.08] overflow-hidden shadow-xs' : ''}`}>
      {/* iCloud Style Sticky Action Toolbar */}
      <div className="relative z-20 h-12 shrink-0 px-6 sm:px-8 border-b border-black/[0.06] flex items-center justify-between gap-2 bg-white/95 backdrop-blur-md">
        <div className="flex items-center gap-1 flex-wrap">
          {standalone && !isPopup && (
            <>
              <button
                onClick={() => router.push('/mail/inbox')}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.05] transition"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>목록</span>
              </button>
              <div className="h-4 w-px bg-black/[0.08] mx-1" />
            </>
          )}

          <button
            onClick={(e) => {
              if (e.shiftKey) {
                openComposeWindow({ mode: 'reply', replyId: mail.id });
              } else {
                router.push(`/mail/compose?mode=reply&replyId=${mail.id}`);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.05] transition"
            title="답장 (Shift+클릭 시 새창)"
          >
            <Reply className="h-3.5 w-3.5 text-[#0071e3]" />
            <span>답장</span>
          </button>

          <button
            onClick={(e) => {
              if (e.shiftKey) {
                openComposeWindow({ mode: 'replyAll', replyId: mail.id });
              } else {
                router.push(`/mail/compose?mode=replyAll&replyId=${mail.id}`);
              }
            }}
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            title="전체 답장 (Shift+클릭 시 새창)"
            aria-label="전체 답장"
          >
            <ReplyAll className="h-4 w-4" />
          </button>

          <button
            onClick={(e) => {
              if (e.shiftKey) {
                openComposeWindow({ mode: 'forward', replyId: mail.id });
              } else {
                router.push(`/mail/compose?mode=forward&replyId=${mail.id}`);
              }
            }}
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            title="전달 (Shift+클릭 시 새창)"
            aria-label="전달"
          >
            <Forward className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => openComposeWindow({ mode: 'reply', replyId: mail.id })}
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#0071e3] transition"
            title="새창으로 답장"
            aria-label="새창으로 답장"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>

          <div className="h-4 w-px bg-black/[0.08] mx-1" />

          <button
            onClick={handleToggleRead}
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#0071e3] transition"
            title={mail.isRead ? '안읽음으로 표시' : '읽음으로 표시'}
            aria-label={mail.isRead ? '안읽음으로 표시' : '읽음으로 표시'}
          >
            {mail.isRead ? <MailIcon className="h-4 w-4" /> : <MailCheck className="h-4 w-4 text-[#0071e3]" />}
          </button>

          {/* 편지함 이동 드롭다운 */}
          <div className="relative" ref={moveMenuRef}>
            <button
              type="button"
              disabled={moving}
              onClick={() => setIsMoveOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                isMoveOpen
                  ? 'bg-black/[0.06] text-[#0071e3]'
                  : 'text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]'
              } disabled:opacity-50`}
              title="편지함 이동"
              aria-label="편지함 이동"
              aria-expanded={isMoveOpen}
            >
              <FolderInput className="h-3.5 w-3.5" />
              <span>이동</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            {isMoveOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-56 rounded-xl border border-black/[0.08] bg-white py-1.5 shadow-xl z-50">
                <div className="px-3 py-1 border-b border-black/[0.06] text-[11px] font-semibold text-[#86868b]">
                  이동할 편지함 선택
                </div>
                <div className="max-h-64 overflow-y-auto py-1">
                  {flattenedFolders.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-[#86868b]">
                      편지함 목록을 불러오는 중...
                    </div>
                  ) : (
                    flattenedFolders.map((f) => {
                      const isCurrent = f.id === mail.folderId;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          disabled={isCurrent || moving}
                          onClick={() => handleMove(f)}
                          style={{ paddingLeft: `${f.depth * 14 + 12}px` }}
                          className={`w-full pr-3 py-1.5 text-left text-xs flex items-center justify-between transition ${
                            isCurrent
                              ? 'text-[#86868b] cursor-not-allowed'
                              : 'text-[#1d1d1f] hover:bg-[#007aff]/10 hover:text-[#0071e3]'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            {getFolderIcon(f.type)}
                            <span className="truncate">{f.name}</span>
                          </span>
                          {isCurrent && <span className="text-[10px] text-[#86868b] shrink-0 ml-1">(현재)</span>}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {spamFolderId && mail.folderId === spamFolderId ? (
            <button
              onClick={handleUnreportSpam}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#248a3d] bg-[#34c759]/10 hover:bg-[#34c759]/20 transition"
              title="받은편지함으로 복원 및 발신자 수신 허용"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">스팸 해제</span>
            </button>
          ) : (
            <button
              onClick={handleReportSpam}
              className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-[#ff9500]/10 hover:text-[#ff9500] transition"
              title="스팸 신고"
              aria-label="스팸 신고"
            >
              <ShieldAlert className="h-4 w-4" />
            </button>
          )}

          <button
            onClick={handleDelete}
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-[#ff3b30]/10 hover:text-[#ff3b30] transition"
            title="삭제"
            aria-label="삭제"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={handleOpenCreateCalendarEvent}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            title="캘린더 일정 등록"
            aria-label="캘린더 일정 등록"
          >
            <CalendarPlus className="h-3.5 w-3.5 text-[#0071e3]" />
            <span className="hidden md:inline">일정 등록</span>
          </button>

          <button
            onClick={handleCreateDeskTask}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            title="업무 데스크에 칸반 업무 등록"
            aria-label="업무 데스크에 칸반 업무 등록"
          >
            <Kanban className="h-3.5 w-3.5 text-[#0071e3]" />
            <span className="hidden md:inline">업무 등록</span>
          </button>

          <a
            href={`/api/mails/${mail.id}/raw`}
            target="_blank"
            rel="noreferrer"
            className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            title="원본 EML 다운로드"
            aria-label="원본 EML 다운로드"
          >
            <Download className="h-4 w-4" />
          </a>

          {!standalone && (
            <button
              onClick={() => router.push(`/mail/${mail.id}`)}
              className="p-1.5 rounded-lg text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
              title="전체 화면으로 보기"
              aria-label="전체 화면으로 보기"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Reading Content (Header + AI Assistant + Attachments + Mail Body) */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Mail Header (Subject + Sender/Recipients Metadata) */}
        <div className="border-b border-black/[0.06] bg-white px-6 sm:px-8 pt-5 pb-4">
        <div className="max-w-4xl">
          {/* Subject & Badges */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <button
                type="button"
                onClick={handleToggleStar}
                title={mail.isStarred ? '중요 메일 해제' : '중요 메일 표시'}
                aria-label={mail.isStarred ? '중요 메일 해제' : '중요 메일 표시'}
                className="mt-0.5 p-1 rounded-lg hover:bg-[#ff9500]/10 transition shrink-0"
              >
                <Star
                  className={`h-4.5 w-4.5 ${
                    mail.isStarred
                      ? 'fill-[#ff9500] text-[#ff9500]'
                      : 'text-[#d2d2d7] hover:text-[#ff9500]'
                  }`}
                />
              </button>
              <h1
                data-testid="mail-viewer-subject"
                className="text-[20px] font-semibold tracking-tight text-[#1d1d1f] leading-snug break-words"
              >
                {mail.subject || '(제목 없음)'}
              </h1>
            </div>
            {mail.isSecure && (
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#34c759]/12 text-[#248a3d] text-[11px] font-medium">
                <Lock className="h-3 w-3" />
                보안메일
              </span>
            )}
          </div>

          {/* Sender Metadata */}
          <div className="mt-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-full text-white font-semibold text-sm flex items-center justify-center shrink-0 shadow-xs ${
                  [
                    'bg-[#0071e3]',
                    'bg-emerald-600',
                    'bg-violet-600',
                    'bg-amber-600',
                    'bg-rose-600',
                    'bg-cyan-600',
                  ][
                    Math.abs(
                      (mail.sender || '')
                        .split('')
                        .reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 0),
                    ) % 6
                  ]
                }`}
              >
                {senderInitial}
              </div>
              <div className="text-[13px] min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#1d1d1f]">
                  <span className="truncate">
                    {senderDisplayName && !mail.sender.includes(senderDisplayName) ? (
                      <>
                        <span>{senderDisplayName}</span>{' '}
                        <span className="font-normal text-[#6e6e73]">&lt;{mail.sender}&gt;</span>
                      </>
                    ) : (
                      mail.sender
                    )}
                  </span>
                  {canAddExternalContact(mail.sender) && (
                    <button
                      type="button"
                      onClick={() => handleOpenAddContact(senderDisplayName, mail.sender)}
                      title="주소록에 추가"
                      className="inline-flex items-center gap-1 rounded-md border border-[#0071e3]/25 bg-[#0071e3]/8 px-2 py-0.5 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/15 transition shrink-0"
                    >
                      <UserPlus className="h-3 w-3" />
                      <span>주소록 추가</span>
                    </button>
                  )}
                </div>
                <div className="text-[12px] text-[#6e6e73] mt-0.5 break-all flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span>받는사람:</span>
                  {mail.recipients && mail.recipients.length > 0 ? (
                    mail.recipients.map((r, idx) => {
                      const label =
                        r.name && !r.address.includes(r.name)
                          ? `${r.name} <${r.address}>`
                          : r.address;
                      const addable = canAddExternalContact(r.address);
                      return (
                        <span key={r.id || `${r.address}-${idx}`} className="inline-flex items-center gap-1">
                          <span>
                            {label}
                            {idx < mail.recipients!.length - 1 ? ',' : ''}
                          </span>
                          {addable && (
                            <button
                              type="button"
                              onClick={() => handleOpenAddContact(r.name, r.address)}
                              title={`${r.address} 주소록에 추가`}
                              aria-label={`${r.address} 주소록에 추가`}
                              className="inline-flex items-center justify-center rounded p-0.5 text-[#0071e3] hover:bg-[#0071e3]/10 transition"
                            >
                              <UserPlus className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      );
                    })
                  ) : (
                    <span>지정되지 않음</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[12px] text-[#86868b] tabular-nums shrink-0">
              <Clock className="h-3.5 w-3.5" />
              <span>{new Date(mail.createdAt).toLocaleString('ko-KR')}</span>
            </div>
          </div>
        </div>
      </div>

        {/* Body Area (AI Assistant + Attachments + Mail Body) */}
        <div className="px-6 sm:px-8 py-5">
        <div className="max-w-4xl">
          {/* AI Assistant Panel */}
          <div className="rounded-xl border border-black/[0.06] empty:hidden">
            <MailAiAssistantPanel
              mailId={mail.id}
              subject={mail.subject || ''}
              senderEmail={mail.sender}
              bodyHtml={mail.body?.html || undefined}
              bodyText={mail.body?.text || undefined}
              attachments={mail.attachments as any}
              folderType={mail.folderType || flattenedFolders.find((f) => f.id === mail.folderId)?.type}
              onReplyWithDraft={(draftBody) => {
                if (typeof window !== 'undefined') {
                  sessionStorage.setItem('ai_reply_draft', draftBody);
                }
                router.push(`/mail/compose?mode=reply&replyId=${mail.id}`);
              }}
            />
          </div>

          {/* Attachments */}
          {mail.attachments && mail.attachments.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {mail.attachments.map((att) => {
                const isMd = isMarkdownAttachment(att.filename, att.contentType);
                const downloadUrl = `/api/mails/${mail.id}/attachments/${att.id}`;
                return isMd ? (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#f5f5f7] border border-black/[0.06] px-3 py-1.5 text-xs font-medium text-[#1d1d1f]"
                  >
                    <button
                      type="button"
                      onClick={() => setMdPreview({ fileName: att.filename, url: downloadUrl })}
                      className="inline-flex items-center gap-1.5 text-[#0071e3] hover:underline"
                      title="문서 미리보기"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>{att.filename}</span>
                    </button>
                    <span className="text-[11px] text-[#86868b]">({formatFileSize(att.sizeBytes)})</span>
                    <button
                      type="button"
                      onClick={() => setMdPreview({ fileName: att.filename, url: downloadUrl })}
                      className="rounded p-0.5 text-[#0071e3] hover:bg-black/[0.06]"
                      title="문서 미리보기"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={downloadUrl}
                      className="rounded p-0.5 text-[#86868b] hover:bg-black/[0.06] hover:text-[#1d1d1f]"
                      title="다운로드"
                    >
                      <Download className="h-3 w-3" />
                    </a>
                  </div>
                ) : (
                  <a
                    key={att.id}
                    href={downloadUrl}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#f5f5f7] hover:bg-black/[0.06] border border-black/[0.06] px-3 py-1.5 text-xs font-medium text-[#1d1d1f] transition"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#0071e3]" />
                    <span>{att.filename}</span>
                    <span className="text-[11px] text-[#86868b]">({formatFileSize(att.sizeBytes)})</span>
                    <Download className="h-3 w-3 text-[#86868b]" />
                  </a>
                );
              })}
            </div>
          )}

          {/* Body */}
          <div data-testid="mail-viewer-body" className="mt-6">
            {mail.body?.html ? (
              <SandboxedMailBody html={mail.body.html} />
            ) : mail.body?.text ? (
              <pre className="whitespace-pre-wrap font-sans text-[14px] leading-relaxed text-[#1d1d1f]">
                {mail.body.text}
              </pre>
            ) : (
              <p className="text-sm italic text-[#86868b]">본문 내용이 없습니다.</p>
            )}
          </div>
        </div>
        </div>
      </div>

      <ToastBanner toast={toast} />

      <EventModal
        isOpen={calendarModalOpen}
        onClose={() => setCalendarModalOpen(false)}
        calendars={calendars}
        initialDraft={{
          title: mail.subject || '(제목 없음)',
          description: `보낸사람: ${mail.sender}\n수신일시: ${new Date(mail.createdAt).toLocaleString('ko-KR')}\n\n${mail.body?.text || ''}`.slice(0, 2000),
          sourceMailId: mail.id,
          attendees: mail.sender?.includes('@')
            ? [{ email: mail.sender.replace(/.*<([^>]+)>.*/, '$1').trim() }]
            : [],
        }}
        onSave={handleSaveCalendarEvent}
      />

      <ContactModal
        isOpen={contactModalOpen}
        onClose={() => setContactModalOpen(false)}
        initialValues={contactInitialValues}
        groups={contactGroups}
        onSaved={handleContactSaved}
      />

      <MarkdownPreviewModal target={mdPreview} onClose={() => setMdPreview(null)} />
    </div>
  );
};
