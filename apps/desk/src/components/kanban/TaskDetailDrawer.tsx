'use client';

import React, { useEffect, useState, useRef } from 'react';
import dynamic from 'next/dynamic';
import {
  X,
  Archive,
  RotateCcw,
  MessageSquare,
  History,
  FileText,
  Send,
  Check,
  CheckSquare,
  Pin,
  Paperclip,
  Download,
  Trash2,
  Mail,
  Pencil,
  Eye,
  ChevronDown,
  ChevronUp,
  Loader2,
  HardDrive,
} from 'lucide-react';
import type {
  DeskCycleDto,
  DeskLabelDto,
  DeskLaneDto,
  DeskModuleDto,
  DeskPriority,
  DeskTaskAttachmentDto,
  DeskTaskChangeDto,
  DeskTaskCommentDto,
  DeskTaskDto,
  DriveItem,
  DeskTaskKind,
  DeskTaskKindDto,
  DeskTaskRelationsSummaryDto,
} from '@lemail/shared-types';
import { deskApi } from '../../lib/deskApi';
import {
  AttachmentPreviewModal,
  isPreviewableAttachment,
  type AttachmentPreviewTarget,
} from '../common/AttachmentPreviewModal';
import { DriveFilePickerModal } from '../common/DriveFilePickerModal';
import { useAuth } from '../../contexts/AuthContext';
import { KIND_LABELS, PRIORITY_LABELS } from '../../lib/labels';
import { SelectDropdown } from '../common/SelectDropdown';
import { DatePicker } from '../common/DatePicker';

const WEB_MAIL_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:9000').replace(/\/$/, '');
const SECTION_PREF_STATUS_KEY = 'lemail_desk_detail_status_expanded';
const SECTION_PREF_SCHEDULE_KEY = 'lemail_desk_detail_schedule_expanded';

function extractInlineAttachmentIds(html: string): Set<string> {
  const ids = new Set<string>();
  const regex = /\/api\/desk\/attachments\/([a-zA-Z0-9-]+)\/download/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    ids.add(match[1]);
  }
  return ids;
}

const QuillEditor = dynamic(
  () => import('../common/QuillEditor').then((m) => m.QuillEditor),
  {
    ssr: false,
    loading: () => (
      <div className="h-[600px] rounded-xl border border-black/[0.1] bg-[#f5f5f7]/50 flex items-center justify-center text-xs text-[#86868b]">
        에디터를 불러오는 중...
      </div>
    ),
  },
);

interface TaskDetailDrawerProps {
  task: DeskTaskDto | null;
  projectKey: string;
  lanes: DeskLaneDto[];
  modules?: DeskModuleDto[];
  cycles?: DeskCycleDto[];
  labels?: DeskLabelDto[];
  kinds?: DeskTaskKindDto[];
  users?: { id: string; name: string; email: string }[];
  assignableUserIds?: string[];
  isPinned?: boolean;
  onTogglePin?: (task: DeskTaskDto) => void;
  canWrite: boolean;
  mode?: 'drawer' | 'inline';
  onClose: () => void;
  onUpdated: (updated: DeskTaskDto) => void;
  onArchived: (taskId: string) => void;
  onDeleted?: (taskId: string) => void;
}

export const TaskDetailDrawer: React.FC<TaskDetailDrawerProps> = ({
  task,
  projectKey,
  lanes,
  modules = [],
  cycles = [],
  labels = [],
  kinds = [],
  users = [],
  assignableUserIds,
  isPinned = false,
  onTogglePin,
  canWrite,
  mode = 'drawer',
  onClose,
  onUpdated,
  onArchived,
  onDeleted,
}) => {
  const { user } = useAuth();
  const [tab, setTab] = useState<'details' | 'comments' | 'history'>('details');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [comments, setComments] = useState<DeskTaskCommentDto[]>([]);
  const [history, setHistory] = useState<DeskTaskChangeDto[]>([]);
  const [attachments, setAttachments] = useState<DeskTaskAttachmentDto[]>([]);
  const [commentText, setCommentText] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [savingComment, setSavingComment] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [dragOverFile, setDragOverFile] = useState(false);
  const [editorHeight, setEditorHeight] = useState<number>(600);
  const [toolbarExpanded, setToolbarExpanded] = useState(false);
  const [statusGroupExpanded, setStatusGroupExpanded] = useState(false);
  const [scheduleGroupExpanded, setScheduleGroupExpanded] = useState(false);
  const [assigneeQuery, setAssigneeQuery] = useState('');
  const [assigneeFocused, setAssigneeFocused] = useState(false);
  const [assigneeSearching, setAssigneeSearching] = useState(false);
  const [assigneeRemoteCandidates, setAssigneeRemoteCandidates] = useState<
    Array<{ id: string; name: string; email: string }>
  >([]);
  const [attPreview, setAttPreview] = useState<AttachmentPreviewTarget | null>(null);
  const [relations, setRelations] = useState<DeskTaskRelationsSummaryDto | null>(null);
  const [relationTargetId, setRelationTargetId] = useState('');
  const [relationQuery, setRelationQuery] = useState('');
  const [relationFocused, setRelationFocused] = useState(false);
  const [relationSearching, setRelationSearching] = useState(false);
  const [relationCandidates, setRelationCandidates] = useState<
    Array<{
      id: string;
      projectKey?: string | null;
      taskNumber: number;
      title: string;
      status: string;
    }>
  >([]);
  const [addingRelation, setAddingRelation] = useState(false);
  const [relationType, setRelationType] = useState<'blocks' | 'relates_to'>('blocks');
  const [relationError, setRelationError] = useState<string | null>(null);
  const [deletingTask, setDeletingTask] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const knownInlineIdsRef = useRef<Set<string>>(new Set());
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(mode === 'inline' ? 700 : 480);

  useEffect(() => {
    try {
      const savedStatus = window.localStorage.getItem(SECTION_PREF_STATUS_KEY);
      if (savedStatus === '1') setStatusGroupExpanded(true);
      else if (savedStatus === '0') setStatusGroupExpanded(false);
      const savedSchedule = window.localStorage.getItem(SECTION_PREF_SCHEDULE_KEY);
      if (savedSchedule === '1') setScheduleGroupExpanded(true);
      else if (savedSchedule === '0') setScheduleGroupExpanded(false);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    setContainerWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [task?.id, mode]);

  const isNarrowPanel = containerWidth < 560;
  const isTwoCol = containerWidth >= 680;
  const fieldLabelClass = isNarrowPanel ? 'sr-only' : 'text-[#86868b] text-xs w-20 shrink-0';
  const fieldLabelTopClass = isNarrowPanel ? 'sr-only' : 'text-[#86868b] text-xs w-20 shrink-0 pt-1.5';
  const fieldLabelTagClass = isNarrowPanel ? 'sr-only' : 'text-[#86868b] text-xs w-20 shrink-0 pt-1';

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setNotes(task.notes || '');
    knownInlineIdsRef.current = extractInlineAttachmentIds(task.notes || '');
    setDueDate(task.dueDate || '');
    setAssigneeQuery('');
    setAssigneeFocused(false);
    setAssigneeSearching(false);
    setAssigneeRemoteCandidates([]);
    setTab('details');
    deskApi.listComments(task.id).then(setComments).catch(() => {});
    deskApi.listHistory(task.id).then(setHistory).catch(() => {});
    deskApi.listAttachments(task.id).then(setAttachments).catch(() => {});
    deskApi.listRelations(task.id).then(setRelations).catch(() => setRelations(null));
    setRelationTargetId('');
    setRelationQuery('');
    setRelationFocused(false);
    setRelationSearching(false);
    setRelationCandidates([]);
    setRelationError(null);
  }, [task?.id]);

  useEffect(() => {
    if (!task?.projectId) return;
    const q = relationQuery.trim();
    if (!q || relationTargetId) {
      setRelationCandidates([]);
      setRelationSearching(false);
      return;
    }
    let cancelled = false;
    setRelationSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await deskApi.listTasksPaged(task.projectId, {
          query: q,
          compact: true,
          limit: 15,
          archived: false,
        });
        if (!cancelled) {
          setRelationCandidates(res.items || []);
        }
      } catch {
        if (!cancelled) setRelationCandidates([]);
      } finally {
        if (!cancelled) setRelationSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [relationQuery, relationTargetId, task?.projectId]);

  useEffect(() => {
    const q = assigneeQuery.trim();
    if (!q) {
      setAssigneeRemoteCandidates([]);
      setAssigneeSearching(false);
      return;
    }
    let cancelled = false;
    setAssigneeSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await deskApi.searchContacts(q);
        if (!cancelled) {
          setAssigneeRemoteCandidates(
            res
              .filter((c) => c.source === 'SYSTEM_USER')
              .map((c) => ({ id: c.id, name: c.name, email: c.email })),
          );
        }
      } catch {
        if (!cancelled) setAssigneeRemoteCandidates([]);
      } finally {
        if (!cancelled) setAssigneeSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [assigneeQuery, task?.id]);

  if (!task) {
    if (mode === 'inline') {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-white px-6 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#86868b]">
            <CheckSquare className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-[#1d1d1f]">선택된 업무가 없습니다</p>
          <p className="mt-1 text-xs text-[#86868b]">
            목록에서 업무를 선택하면 이곳에 상세 정보가 표시됩니다.
          </p>
        </div>
      );
    }
    return null;
  }

  const isArchived = Boolean(task.archivedAt);
  const canEdit = canWrite && !isArchived;

  const nowDate = new Date();
  const todayYmd = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(nowDate.getDate()).padStart(2, '0')}`;
  const isOverdue = Boolean(dueDate && task.status !== 'done' && dueDate < todayYmd);
  const currentLaneName = lanes.find((l) => l.id === task.laneId)?.name || '-';
  const currentKindObj = kinds.find((k) => k.code === task.kind);
  const currentKindLabel =
    currentKindObj?.name || KIND_LABELS[task.kind as DeskTaskKind] || task.kind;
  const currentModuleName = task.moduleId
    ? modules.find((m) => m.id === task.moduleId)?.name
    : undefined;
  const currentPriorityLabel = PRIORITY_LABELS[task.priority] || task.priority;
  const currentCycleName = task.cycleId
    ? cycles.find((c) => c.id === task.cycleId)?.name
    : undefined;
  const statusSummaryTitle = [currentLaneName, currentKindLabel, currentModuleName]
    .filter(Boolean)
    .join(' · ');
  const scheduleSummaryTitle = [
    currentPriorityLabel,
    dueDate ? (isOverdue ? `${dueDate} (지연)` : dueDate) : undefined,
    currentCycleName,
  ]
    .filter(Boolean)
    .join(' · ');

  const toggleStatusGroup = () => {
    setStatusGroupExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SECTION_PREF_STATUS_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleScheduleGroup = () => {
    setScheduleGroupExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SECTION_PREF_SCHEDULE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handlePatch = async (patch: Parameters<typeof deskApi.updateTask>[1]) => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const updated = await deskApi.updateTask(task.id, patch);
      onUpdated(updated);
      deskApi.listHistory(task.id).then(setHistory).catch(() => {});
    } catch (err) {
      alert(err instanceof Error ? err.message : '변경 사항을 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLabel = (labelId: string) => {
    if (!canEdit) return;
    const exists = task.labelIds.includes(labelId);
    const next = exists
      ? task.labelIds.filter((id) => id !== labelId)
      : [...task.labelIds, labelId];
    handlePatch({ labelIds: next });
  };

  const handleToggleAssignee = (userId: string) => {
    if (!canEdit) return;
    const exists = task.assigneeIds.includes(userId);
    const next = exists
      ? task.assigneeIds.filter((id) => id !== userId)
      : [...task.assigneeIds, userId];
    handlePatch({ assigneeIds: next });
  };

  const uploadSingleFile = async (file: File) => {
    if (!canEdit || !task) return;
    if (file.size > 25 * 1024 * 1024) {
      alert('파일 크기는 최대 25 MB까지 첨부할 수 있습니다.');
      return;
    }
    setUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        try {
          const uploaded = await deskApi.uploadAttachment(task.id, {
            fileName: file.name,
            contentType: file.type || 'application/octet-stream',
            contentBase64: base64,
          });
          setAttachments((prev) => {
            const next = [uploaded, ...prev];
            onUpdated({ ...task, attachmentCount: next.length });
            return next;
          });
        } finally {
          setUploading(false);
        }
      };
      reader.readAsDataURL(file);
    } catch {
      setUploading(false);
    }
  };

  const handleAttachFromDrive = async (items: DriveItem[]) => {
    if (!task || items.length === 0) return;
    setUploading(true);
    try {
      const uploadedList = await deskApi.attachFromDrive(
        task.id,
        items.map((i) => i.id),
      );
      setAttachments((prev) => {
        const next = [...uploadedList, ...prev];
        onUpdated({ ...task, attachmentCount: next.length });
        return next;
      });
    } finally {
      setUploading(false);
    }
  };

  const handleInlineImageUpload = async (file: File): Promise<string> => {
    if (!task) throw new Error('업무가 선택되지 않았습니다.');
    if (file.size > 25 * 1024 * 1024) {
      alert('이미지 크기는 최대 25 MB까지 첨부할 수 있습니다.');
      throw new Error('File too large');
    }
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        resolve(result.includes(',') ? result.split(',')[1] : result);
      };
      reader.onerror = () => reject(new Error('파일 읽기 실패'));
      reader.readAsDataURL(file);
    });
    const uploaded = await deskApi.uploadAttachment(task.id, {
      fileName: file.name || `inline-${Date.now()}.png`,
      contentType: file.type || 'image/png',
      contentBase64: base64,
    });
    knownInlineIdsRef.current.add(uploaded.id);
    setAttachments((prev) => {
      const next = [uploaded, ...prev];
      onUpdated({ ...task, attachmentCount: next.length });
      return next;
    });
    return `/api/desk/attachments/${uploaded.id}/download`;
  };

  const syncRemovedInlineImages = async (nextHtml: string) => {
    const nextIds = extractInlineAttachmentIds(nextHtml);
    const removedIds: string[] = [];
    knownInlineIdsRef.current.forEach((id) => {
      if (!nextIds.has(id)) {
        removedIds.push(id);
      }
    });
    knownInlineIdsRef.current = nextIds;
    if (removedIds.length > 0) {
      await Promise.all(
        removedIds.map((id) => deskApi.deleteAttachment(id).catch(() => {})),
      );
      setAttachments((prev) => prev.filter((a) => !removedIds.includes(a.id)));
    }
  };

  const handleStartResizeEditor = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = editorHeight;
    const onMove = (ev: PointerEvent) => {
      setEditorHeight(Math.max(140, Math.min(720, startH + (ev.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await uploadSingleFile(file);
    e.target.value = '';
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isArchived) return;
    const text = commentText.trim();
    if (!text) return;
    const created = await deskApi.createComment(task.id, text);
    setComments((prev) => [...prev, created]);
    setCommentText('');
    setEditingCommentId(null);
    setEditingCommentText('');
  };

  const handleUpdateComment = async (commentId: string) => {
    if (!task) return;
    const text = editingCommentText.trim();
    if (!text) return;
    setSavingComment(true);
    try {
      const updated = await deskApi.updateComment(task.id, commentId, text);
      setComments((prev) => prev.map((c) => (c.id === commentId ? updated : c)));
      setEditingCommentId(null);
      setEditingCommentText('');
    } finally {
      setSavingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!task) return;
    if (!window.confirm('이 댓글을 삭제하시겠습니까?')) return;
    await deskApi.deleteComment(task.id, commentId);
    setComments((prev) => prev.filter((c) => c.id !== commentId));
    if (editingCommentId === commentId) {
      setEditingCommentId(null);
      setEditingCommentText('');
    }
  };

  const handleArchiveToggle = async () => {
    if (!canWrite) return;
    if (task.archivedAt) {
      await deskApi.restoreTask(task.id);
    } else {
      await deskApi.archiveTask(task.id);
    }
    onArchived(task.id);
    onClose();
  };

  const handleDeleteTask = async () => {
    if (!task || !canWrite || !task.archivedAt || deletingTask) return;
    if (!window.confirm('이 보관된 업무를 영구 삭제하시겠습니까? 삭제 후 복구할 수 없습니다.')) return;
    setDeletingTask(true);
    try {
      await deskApi.deleteTask(task.id);
      (onDeleted ?? onArchived)(task.id);
      onClose();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '업무 삭제에 실패했습니다.');
    } finally {
      setDeletingTask(false);
    }
  };

  const currentKind = kinds.find((k) => k.code === task.kind);
  const currentKindColor = currentKind?.color || '#64748b';
  const currentKindName = currentKind?.name || KIND_LABELS[task.kind] || task.kind;

  const contentPanel = (
    <div
      ref={containerRef}
      className={
        mode === 'inline'
          ? 'flex h-full w-full flex-col bg-white'
          : 'flex h-full w-full max-w-lg flex-col border-l border-black/[0.08] bg-white shadow-2xl'
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* 헤더 (사이드바 h-12와 1px 오차 없이 정렬) */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-[#0071e3]/10 px-2 py-0.5 font-mono text-xs font-bold text-[#0071e3]">
            {projectKey}-{task.taskNumber}
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold"
            style={{
              color: currentKindColor,
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full shrink-0"
              style={{ backgroundColor: currentKindColor }}
            />
            {currentKindName}
          </span>
          {saving && <span className="text-[11px] text-[#86868b]">저장 중...</span>}
        </div>
        <div className="flex items-center gap-1.5">
          {task.sourceMailId && (
            <button
              type="button"
              onClick={() => {
                const url = `${WEB_MAIL_URL}/mail/${encodeURIComponent(task.sourceMailId!)}?popup=1`;
                const width = 980;
                const height = 760;
                const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
                const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
                const popup = window.open(
                  url,
                  `lemail_mail_${task.sourceMailId}`,
                  `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
                );
                if (popup) {
                  popup.focus();
                } else {
                  window.open(url, '_blank', 'noopener,noreferrer');
                }
              }}
              title="원본 메일 새창으로 보기"
              aria-label="원본 메일 새창으로 보기"
              className="rounded-lg p-1.5 text-[#424245] hover:bg-black/[0.05] hover:text-[#0071e3] transition"
            >
              <Mail className="h-3.5 w-3.5" />
            </button>
          )}
          {onTogglePin && !isArchived && (
            <button
              type="button"
              onClick={() => onTogglePin(task)}
              title={isPinned ? '고정 해제' : '사이드바에 고정'}
              className={`rounded-lg p-1.5 text-xs font-medium transition ${
                isPinned
                  ? 'bg-[#0071e3]/10 text-[#0071e3]'
                  : 'text-[#424245] hover:bg-black/[0.05]'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}
          {canWrite && isArchived && (
            <button
              type="button"
              onClick={handleDeleteTask}
              disabled={deletingTask}
              title="보관된 업무 영구 삭제"
              className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-100 disabled:opacity-50 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{deletingTask ? '삭제 중' : '삭제'}</span>
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              onClick={handleArchiveToggle}
              title={task.archivedAt ? '보관함에서 복원' : '보관함으로 이동'}
              className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                isArchived
                  ? 'border border-[#0071e3]/30 bg-[#0071e3]/10 text-[#0071e3] hover:bg-[#0071e3]/15'
                  : 'text-[#424245] hover:bg-black/[0.05]'
              }`}
            >
              {task.archivedAt ? (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>복원</span>
                </>
              ) : (
                <>
                  <Archive className="h-3.5 w-3.5" />
                  <span>보관</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05]"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 보관 상태 안내 배너 */}
      {isArchived && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-200/80 bg-amber-50/80 px-5 py-2 text-[11px] text-amber-800">
          <div className="flex items-center gap-1.5 min-w-0">
            <Archive className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span className="font-semibold shrink-0">보관됨 (읽기 전용)</span>
            {task.archivedAt && (
              <span className="truncate text-amber-700/90">
                · {new Date(task.archivedAt).toLocaleString('ko-KR')}
              </span>
            )}
          </div>
          {canWrite && (
            <span className="shrink-0 text-[10px] text-amber-700">
              수정하려면 복원하세요
            </span>
          )}
        </div>
      )}

      {/* 탭 */}
      <div className="flex border-b border-black/[0.08] px-5">
        <button
          type="button"
          onClick={() => setTab('details')}
          className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
            tab === 'details'
              ? 'border-[#0071e3] text-[#0071e3]'
              : 'border-transparent text-[#86868b] hover:text-[#1d1d1f]'
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          <span>상세 정보</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('comments')}
          className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
            tab === 'comments'
              ? 'border-[#0071e3] text-[#0071e3]'
              : 'border-transparent text-[#86868b] hover:text-[#1d1d1f]'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>댓글 ({comments.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
            tab === 'history'
              ? 'border-[#0071e3] text-[#0071e3]'
              : 'border-transparent text-[#86868b] hover:text-[#1d1d1f]'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          <span>변경 이력 ({history.length})</span>
        </button>
      </div>

      {/* 본문 */}
      <div className="flex-1 overflow-y-auto p-5">
        {tab === 'details' && (
          <div className="space-y-4">
            {/* Card 1: 기본 정보 */}
            <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                기본 정보
              </div>
              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className={fieldLabelClass}>제목</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={title}
                  placeholder="업무 제목을 입력하세요"
                  title="제목"
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => {
                    if (title.trim() && title.trim() !== task.title) {
                      handlePatch({ title: title.trim() });
                    }
                  }}
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] font-medium text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none disabled:bg-[#f5f5f7] transition"
                />
              </div>
            </div>

            {/* Card 2: 상태 및 분류 (패널 너비 기준 1열/2열 자동 전환) */}
            <div className={isTwoCol ? 'grid grid-cols-2 items-start gap-4' : 'space-y-4'}>
              {/* Group A: 상태(레인), 유형, 모듈(에픽) */}
              <div className="rounded-2xl bg-white border border-black/[0.08]">
                <button
                  type="button"
                  onClick={toggleStatusGroup}
                  aria-expanded={statusGroupExpanded}
                  className={`w-full px-4 py-2.5 bg-black/[0.02] hover:bg-black/[0.04] transition-colors flex items-center justify-between gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/30 ${
                    statusGroupExpanded
                      ? 'border-b border-black/[0.06] rounded-t-2xl'
                      : 'rounded-2xl'
                  }`}
                >
                  <span className="text-[11px] font-semibold text-[#6e6e73] shrink-0">
                    상태 및 분류
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    {!statusGroupExpanded && (
                      <span
                        title={statusSummaryTitle}
                        className="inline-flex items-center gap-1.5 min-w-0 overflow-hidden text-[11px] text-[#424245]"
                      >
                        <span className="truncate font-medium">{currentLaneName}</span>
                        <span className="text-black/[0.2] shrink-0">·</span>
                        <span className="inline-flex items-center gap-1 min-w-0 shrink-0">
                          {currentKindObj?.color && (
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: currentKindObj.color }}
                            />
                          )}
                          <span className="truncate max-w-[84px]">{currentKindLabel}</span>
                        </span>
                        {currentModuleName && (
                          <>
                            <span className="text-black/[0.2] shrink-0">·</span>
                            <span className="truncate max-w-[100px] text-[#6e6e73]">
                              {currentModuleName}
                            </span>
                          </>
                        )}
                      </span>
                    )}
                    {statusGroupExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
                    )}
                  </span>
                </button>
                {statusGroupExpanded && (
                  <div className="divide-y divide-black/[0.05] text-[13px]">
                    <div className="px-4 py-2.5 flex items-center gap-3" title="상태(레인)">
                      <label className={fieldLabelClass}>상태(레인)</label>
                      <div className="flex-1 min-w-0">
                        <SelectDropdown
                          size="sm"
                          fullWidth
                          disabled={!canEdit}
                          value={task.laneId}
                          onChange={(v) => handlePatch({ laneId: v })}
                          options={lanes.map((l) => ({ value: l.id, label: l.name }))}
                        />
                      </div>
                    </div>

                    <div className="px-4 py-2.5 flex items-center gap-3" title="유형">
                      <label className={fieldLabelClass}>유형</label>
                      <div className="flex-1 min-w-0">
                        <SelectDropdown
                          size="sm"
                          fullWidth
                          disabled={!canEdit}
                          value={task.kind}
                          onChange={(v) => handlePatch({ kind: v })}
                          options={
                            kinds.length > 0
                              ? kinds.map((k) => ({
                                  value: k.code,
                                  label: k.name,
                                  icon: (
                                    <span
                                      className="h-2.5 w-2.5 rounded-full shrink-0"
                                      style={{ backgroundColor: k.color }}
                                    />
                                  ),
                                }))
                              : (Object.keys(KIND_LABELS) as DeskTaskKind[]).map((k) => ({
                                  value: k,
                                  label: KIND_LABELS[k] || k,
                                }))
                          }
                        />
                      </div>
                    </div>

                    {modules.length > 0 && (
                      <div className="px-4 py-2.5 flex items-center gap-3" title="모듈(에픽)">
                        <label className={fieldLabelClass}>모듈(에픽)</label>
                        <div className="flex-1 min-w-0">
                          <SelectDropdown
                            size="sm"
                            fullWidth
                            disabled={!canEdit}
                            value={task.moduleId || ''}
                            onChange={(v) =>
                              v ? handlePatch({ moduleId: v }) : handlePatch({ clearModuleId: true })
                            }
                            options={[
                              { value: '', label: isNarrowPanel ? '모듈: 지정 안 함' : '지정 안 함' },
                              ...modules.map((m) => ({ value: m.id, label: m.name })),
                            ]}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Group B: 우선순위, 마감일, 사이클 */}
              <div className="rounded-2xl bg-white border border-black/[0.08]">
                <button
                  type="button"
                  onClick={toggleScheduleGroup}
                  aria-expanded={scheduleGroupExpanded}
                  className={`w-full px-4 py-2.5 bg-black/[0.02] hover:bg-black/[0.04] transition-colors flex items-center justify-between gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/30 ${
                    scheduleGroupExpanded
                      ? 'border-b border-black/[0.06] rounded-t-2xl'
                      : 'rounded-2xl'
                  }`}
                >
                  <span className="text-[11px] font-semibold text-[#6e6e73] shrink-0">
                    일정 및 우선순위
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    {!scheduleGroupExpanded && (
                      <span
                        title={scheduleSummaryTitle}
                        className="inline-flex items-center gap-1.5 min-w-0 overflow-hidden text-[11px] text-[#424245]"
                      >
                        <span className="truncate font-medium shrink-0">{currentPriorityLabel}</span>
                        {dueDate && (
                          <>
                            <span className="text-black/[0.2] shrink-0">·</span>
                            <span
                              className={`truncate shrink-0 ${
                                isOverdue ? 'font-semibold text-amber-600' : 'text-[#424245]'
                              }`}
                            >
                              {dueDate}
                              {isOverdue ? ' (지연)' : ''}
                            </span>
                          </>
                        )}
                        {currentCycleName && (
                          <>
                            <span className="text-black/[0.2] shrink-0">·</span>
                            <span className="truncate max-w-[110px] text-[#6e6e73]">
                              {currentCycleName}
                            </span>
                          </>
                        )}
                      </span>
                    )}
                    {scheduleGroupExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#86868b] shrink-0" />
                    )}
                  </span>
                </button>
                {scheduleGroupExpanded && (
                  <div className="divide-y divide-black/[0.05] text-[13px]">
                    <div className="px-4 py-2.5 flex items-center gap-3" title="우선순위">
                      <label className={fieldLabelClass}>우선순위</label>
                      <div className="flex-1 min-w-0">
                        <SelectDropdown
                          size="sm"
                          fullWidth
                          disabled={!canEdit}
                          value={task.priority}
                          onChange={(v) => handlePatch({ priority: v })}
                          options={(Object.keys(PRIORITY_LABELS) as DeskPriority[]).map((p) => ({
                            value: p,
                            label: PRIORITY_LABELS[p],
                          }))}
                        />
                      </div>
                    </div>

                    <div className="px-4 py-2.5 flex items-start gap-3" title="마감일">
                      <label className={fieldLabelTopClass}>마감일</label>
                      <div className="flex-1 min-w-0">
                        <DatePicker
                          size="sm"
                          disabled={!canEdit}
                          allowClear
                          value={dueDate}
                          placeholder="마감일 선택"
                          onChange={(val) => {
                            setDueDate(val);
                            if (val) {
                              handlePatch({ dueDate: val });
                            } else {
                              handlePatch({ clearDueDate: true });
                            }
                          }}
                        />
                        {isOverdue && (
                          <p className="mt-1 text-[11px] font-medium text-amber-600">
                            과거 날짜가 선택되어 지연된 업무로 표시됩니다.
                          </p>
                        )}
                      </div>
                    </div>

                    {cycles.length > 0 && (
                      <div className="px-4 py-2.5 flex items-center gap-3" title="사이클">
                        <label className={fieldLabelClass}>사이클</label>
                        <div className="flex-1 min-w-0">
                          <SelectDropdown
                            size="sm"
                            fullWidth
                            disabled={!canEdit}
                            value={task.cycleId || ''}
                            onChange={(v) =>
                              v ? handlePatch({ cycleId: v }) : handlePatch({ clearCycleId: true })
                            }
                            options={[
                              { value: '', label: isNarrowPanel ? '사이클: 지정 안 함' : '지정 안 함' },
                              ...cycles.map((c) => ({ value: c.id, label: c.name })),
                            ]}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Card 3: 라벨 및 담당자 */}
            {(labels.length > 0 || users.length > 0) && (
              <div className="relative z-10 rounded-2xl bg-white border border-black/[0.08]">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#6e6e73]">라벨 및 담당자</span>
                  {task.labelIds.length > 0 && (
                    <span className="text-[10px] font-medium text-[#0071e3]">
                      라벨 {task.labelIds.length}개 선택됨
                    </span>
                  )}
                </div>
                <div className="divide-y divide-black/[0.05]">
                  {labels.length > 0 && (
                    <div className="px-4 py-3 flex items-start gap-3">
                      <label className={fieldLabelTagClass}>라벨</label>
                      <div className="flex flex-wrap gap-1.5 flex-1 min-w-0">
                        {labels.map((l) => {
                          const active = task.labelIds.includes(l.id);
                          const labelColor = l.color || '#0071e3';
                          return (
                            <button
                              key={l.id}
                              type="button"
                              disabled={!canEdit}
                              aria-pressed={active}
                              onClick={() => handleToggleLabel(l.id)}
                              style={
                                active
                                  ? {
                                      borderColor: labelColor,
                                      backgroundColor: `color-mix(in srgb, ${labelColor} 14%, white)`,
                                    }
                                  : undefined
                              }
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition disabled:cursor-default ${
                                active
                                  ? 'font-semibold text-[#1d1d1f] shadow-xs'
                                  : 'border-dashed border-black/[0.18] bg-white font-normal text-[#86868b] enabled:hover:border-black/[0.32] enabled:hover:bg-[#f5f5f7]/70 enabled:hover:text-[#424245]'
                              }`}
                            >
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full transition-opacity ${
                                  active ? 'opacity-100' : 'opacity-40'
                                }`}
                                style={{ backgroundColor: labelColor }}
                              />
                              <span>{l.name}</span>
                              {active && (
                                <Check
                                  className="h-3 w-3 shrink-0"
                                  style={{ color: labelColor }}
                                  strokeWidth={2.5}
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#86868b] text-xs font-medium">선행/후행 관계</span>
                      {relations?.hasOpenBlockers && (
                        <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 border border-rose-200">
                          미완료 블로커 {relations.openBlockerCount}건
                        </span>
                      )}
                    </div>
                    {relations && (relations.blockedBy.length > 0 || relations.blocking.length > 0 || relations.relatesTo.length > 0) ? (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {relations.blockedBy.map((rel) => {
                          const keyStr = rel.relatedProjectKey
                            ? `${rel.relatedProjectKey}-${rel.relatedTaskNumber}`
                            : `#${rel.relatedTaskNumber}`;
                          const statusSuffix = rel.relatedArchived
                            ? ' (보관)'
                            : rel.relatedStatus === 'done'
                              ? ' (완료)'
                              : '';
                          const isInactive = rel.relatedArchived || rel.relatedStatus === 'done';
                          return (
                            <span
                              key={rel.id}
                              title={`[선행(차단됨)] ${keyStr} ${rel.relatedTitle}${statusSuffix}`}
                              className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 transition ${
                                isInactive
                                  ? 'border-rose-200/60 bg-rose-50/30 text-rose-500'
                                  : 'border-rose-200 bg-rose-50/70 text-rose-700'
                              }`}
                            >
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  isInactive ? 'bg-rose-300' : 'bg-rose-500'
                                }`}
                              />
                              <span className="font-semibold shrink-0">선행</span>
                              <span className="text-rose-300 shrink-0">·</span>
                              <span className="font-mono font-medium shrink-0">{keyStr}</span>
                              {statusSuffix && (
                                <span className="text-[10px] opacity-80 shrink-0">
                                  {statusSuffix.trim()}
                                </span>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  aria-label={`선행 관계 ${keyStr} 삭제`}
                                  onClick={async () => {
                                    await deskApi.removeRelation(task.id, rel.id).catch(() => {});
                                    deskApi.listRelations(task.id).then(setRelations).catch(() => {});
                                  }}
                                  className="rounded-full p-0.5 text-rose-500/70 hover:bg-rose-200/60 hover:text-rose-700 shrink-0 transition"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                        {relations.blocking.map((rel) => {
                          const keyStr = rel.relatedProjectKey
                            ? `${rel.relatedProjectKey}-${rel.relatedTaskNumber}`
                            : `#${rel.relatedTaskNumber}`;
                          const statusSuffix = rel.relatedArchived
                            ? ' (보관)'
                            : rel.relatedStatus === 'done'
                              ? ' (완료)'
                              : '';
                          const isInactive = rel.relatedArchived || rel.relatedStatus === 'done';
                          return (
                            <span
                              key={rel.id}
                              title={`[후행(차단함)] ${keyStr} ${rel.relatedTitle}${statusSuffix}`}
                              className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 transition ${
                                isInactive
                                  ? 'border-amber-200/60 bg-amber-50/30 text-amber-600'
                                  : 'border-amber-200 bg-amber-50/70 text-amber-800'
                              }`}
                            >
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  isInactive ? 'bg-amber-300' : 'bg-amber-500'
                                }`}
                              />
                              <span className="font-semibold shrink-0">후행</span>
                              <span className="text-amber-300 shrink-0">·</span>
                              <span className="font-mono font-medium shrink-0">{keyStr}</span>
                              {statusSuffix && (
                                <span className="text-[10px] opacity-80 shrink-0">
                                  {statusSuffix.trim()}
                                </span>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  aria-label={`후행 관계 ${keyStr} 삭제`}
                                  onClick={async () => {
                                    await deskApi.removeRelation(task.id, rel.id).catch(() => {});
                                    deskApi.listRelations(task.id).then(setRelations).catch(() => {});
                                  }}
                                  className="rounded-full p-0.5 text-amber-600/70 hover:bg-amber-200/60 hover:text-amber-800 shrink-0 transition"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                        {relations.relatesTo.map((rel) => {
                          const keyStr = rel.relatedProjectKey
                            ? `${rel.relatedProjectKey}-${rel.relatedTaskNumber}`
                            : `#${rel.relatedTaskNumber}`;
                          const statusSuffix = rel.relatedArchived
                            ? ' (보관)'
                            : rel.relatedStatus === 'done'
                              ? ' (완료)'
                              : '';
                          const isInactive = rel.relatedArchived || rel.relatedStatus === 'done';
                          return (
                            <span
                              key={rel.id}
                              title={`[연관] ${keyStr} ${rel.relatedTitle}${statusSuffix}`}
                              className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 transition ${
                                isInactive
                                  ? 'border-black/[0.08] bg-[#f5f5f7]/50 text-[#86868b]'
                                  : 'border-black/[0.12] bg-[#f5f5f7] text-[#424245]'
                              }`}
                            >
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  isInactive ? 'bg-[#c7c7cc]' : 'bg-[#86868b]'
                                }`}
                              />
                              <span className="font-semibold shrink-0">연관</span>
                              <span className="text-black/[0.2] shrink-0">·</span>
                              <span className="font-mono font-medium shrink-0">{keyStr}</span>
                              {statusSuffix && (
                                <span className="text-[10px] opacity-80 shrink-0">
                                  {statusSuffix.trim()}
                                </span>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  aria-label={`연관 관계 ${keyStr} 삭제`}
                                  onClick={async () => {
                                    await deskApi.removeRelation(task.id, rel.id).catch(() => {});
                                    deskApi.listRelations(task.id).then(setRelations).catch(() => {});
                                  }}
                                  className="rounded-full p-0.5 text-[#86868b] hover:bg-black/[0.08] hover:text-rose-600 shrink-0 transition"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#86868b]">연결된 선행/후행 업무가 없습니다.</p>
                    )}
                    {canEdit && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <SelectDropdown<'blocks' | 'relates_to'>
                          size="sm"
                          value={relationType}
                          onChange={(v) => setRelationType(v)}
                          menuWidthClass="min-w-[165px]"
                          options={[
                            { value: 'blocks', label: '차단함 (후행 차단)' },
                            { value: 'relates_to', label: '연관됨' },
                          ]}
                        />
                        <div className="relative flex-1 min-w-0">
                          <input
                            type="text"
                            value={relationQuery}
                            onFocus={() => setRelationFocused(true)}
                            onBlur={() => setTimeout(() => setRelationFocused(false), 150)}
                            onChange={(e) => {
                              setRelationQuery(e.target.value);
                              setRelationTargetId('');
                              setRelationFocused(true);
                              setRelationError(null);
                            }}
                            placeholder="업무 키(DBRD-1) 또는 제목 검색"
                            className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 pr-7 text-[11px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20 transition"
                          />
                          {relationSearching && (
                            <Loader2 className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0071e3]" />
                          )}
                          {relationFocused &&
                            relationQuery.trim().length > 0 &&
                            !relationTargetId &&
                            (() => {
                              const linkedIds = new Set<string>([
                                task.id,
                                ...(relations?.blocking.map((r) => r.relatedTaskId) ?? []),
                                ...(relations?.blockedBy.map((r) => r.relatedTaskId) ?? []),
                                ...(relations?.relatesTo.map((r) => r.relatedTaskId) ?? []),
                              ]);
                              const filtered = relationCandidates
                                .filter((c) => !linkedIds.has(c.id))
                                .slice(0, 8);
                              if (relationSearching && filtered.length === 0) {
                                return (
                                  <div className="absolute left-0 right-0 top-full z-30 mt-1 flex items-center justify-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-xs text-[#86868b] shadow-lg">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
                                    <span>업무 검색 중...</span>
                                  </div>
                                );
                              }
                              if (filtered.length === 0) {
                                return (
                                  <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-xs text-[#86868b] shadow-lg">
                                    일치하는 업무가 없습니다.
                                  </div>
                                );
                              }
                              return (
                                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-black/[0.1] bg-white p-1 shadow-lg">
                                  {relationSearching && (
                                    <div className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] text-[#86868b]">
                                      <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                                      <span>업무 검색 중...</span>
                                    </div>
                                  )}
                                  {filtered.map((c) => {
                                    const keyStr = c.projectKey
                                      ? `${c.projectKey}-${c.taskNumber}`
                                      : `#${c.taskNumber}`;
                                    return (
                                      <button
                                        key={c.id}
                                        type="button"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          setRelationTargetId(c.id);
                                          setRelationQuery(`${keyStr} ${c.title}`);
                                          setRelationFocused(false);
                                          setRelationError(null);
                                        }}
                                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] hover:bg-[#0071e3]/10 transition"
                                      >
                                        <span className="font-mono font-semibold text-[#0071e3] shrink-0">
                                          {keyStr}
                                        </span>
                                        <span className="truncate text-[#1d1d1f]">{c.title}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                        </div>
                        <button
                          type="button"
                          disabled={addingRelation || !relationTargetId.trim()}
                          onClick={async () => {
                            if (!relationTargetId.trim() || addingRelation) return;
                            setRelationError(null);
                            setAddingRelation(true);
                            try {
                              await deskApi.addRelation(task.id, {
                                targetTaskId: relationTargetId.trim(),
                                relationType,
                              });
                              setRelationTargetId('');
                              setRelationQuery('');
                              const updated = await deskApi.listRelations(task.id);
                              setRelations(updated);
                            } catch (err) {
                              setRelationError(err instanceof Error ? err.message : '관계 등록에 실패했습니다.');
                            } finally {
                              setAddingRelation(false);
                            }
                          }}
                          className="rounded-lg bg-[#0071e3] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#0077ed] disabled:opacity-50 shrink-0"
                        >
                          {addingRelation ? '추가 중' : '추가'}
                        </button>
                      </div>
                    )}
                    {relationError && <p className="text-[11px] text-rose-600">{relationError}</p>}
                  </div>

                  {users.length > 0 && (
                    <div className="px-4 py-3 flex items-start gap-3">
                      <label className={fieldLabelTopClass}>담당자</label>
                      <div className="flex-1 min-w-0">
                        {canEdit && (
                          <div className="relative">
                            <input
                              type="text"
                              value={assigneeQuery}
                              onFocus={() => setAssigneeFocused(true)}
                              onBlur={() => setTimeout(() => setAssigneeFocused(false), 150)}
                              onChange={(e) => {
                                setAssigneeQuery(e.target.value);
                                setAssigneeFocused(true);
                              }}
                              placeholder={
                                assignableUserIds
                                  ? '프로젝트 멤버 이름 또는 이메일 검색 후 선택'
                                  : '이름 또는 이메일 검색 후 선택'
                              }
                              className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 pr-8 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20 transition"
                            />
                            {assigneeSearching && (
                              <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0071e3]" />
                            )}

                            {assigneeFocused &&
                              assigneeQuery.trim().length > 0 &&
                              (() => {
                                const q = assigneeQuery.trim().toLowerCase();
                                const allowedSet = assignableUserIds ? new Set(assignableUserIds) : null;
                                const merged = new Map<string, { id: string; name: string; email: string }>();
                                for (const u of [...assigneeRemoteCandidates, ...users]) {
                                  if (merged.has(u.id)) continue;
                                  if (allowedSet && !allowedSet.has(u.id)) continue;
                                  if (task.assigneeIds.includes(u.id)) continue;
                                  if (
                                    !u.name.toLowerCase().includes(q) &&
                                    !u.email.toLowerCase().includes(q)
                                  ) {
                                    continue;
                                  }
                                  merged.set(u.id, { id: u.id, name: u.name, email: u.email });
                                }
                                const candidates = Array.from(merged.values()).slice(0, 8);
                                if (assigneeSearching && candidates.length === 0) {
                                  return (
                                    <div className="absolute left-0 right-0 top-full z-30 mt-1 flex items-center justify-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-xs text-[#86868b] shadow-lg">
                                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
                                      <span>담당자 조회 중...</span>
                                    </div>
                                  );
                                }
                                if (candidates.length === 0) {
                                  return (
                                    <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-xl border border-black/[0.1] bg-white px-3 py-2.5 text-xs text-[#86868b] shadow-lg">
                                      {assignableUserIds
                                        ? '일치하는 프로젝트 멤버가 없습니다.'
                                        : '일치하는 임직원이 없습니다.'}
                                    </div>
                                  );
                                }
                                return (
                                  <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-xl border border-black/[0.1] bg-white p-1 shadow-lg">
                                    {assigneeSearching && (
                                      <div className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] text-[#86868b]">
                                        <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                                        <span>담당자 조회 중...</span>
                                      </div>
                                    )}
                                    {candidates.map((u) => (
                                      <button
                                        key={u.id}
                                        type="button"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          handleToggleAssignee(u.id);
                                          setAssigneeQuery('');
                                          setAssigneeFocused(false);
                                        }}
                                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[#f5f5f7] transition"
                                      >
                                        <span className="font-semibold text-[#1d1d1f]">{u.name}</span>
                                        <span className="text-[11px] text-[#86868b]">{u.email}</span>
                                      </button>
                                    ))}
                                  </div>
                                );
                              })()}
                          </div>
                        )}

                        {task.assigneeIds.length > 0 && (
                          <div className={`${canEdit ? 'mt-2' : ''} flex flex-wrap gap-1.5`}>
                            {task.assigneeIds.map((uid) => {
                              const u = users.find((x) => x.id === uid);
                              if (!u) return null;
                              return (
                                <span
                                  key={u.id}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-[#0071e3]/20 bg-[#0071e3]/10 px-2.5 py-1 text-xs font-medium text-[#0071e3]"
                                >
                                  <span>
                                    {u.name} ({u.email})
                                  </span>
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleAssignee(u.id)}
                                      className="rounded-full p-0.5 hover:bg-[#0071e3]/15"
                                      aria-label={`${u.name} 제거`}
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Card 4: 업무 내용 */}
            <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#6e6e73]">내용</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setToolbarExpanded((prev) => !prev)}
                    aria-expanded={toolbarExpanded}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
                  >
                    <span>{toolbarExpanded ? '서식 도구 접기' : '서식 도구'}</span>
                    {toolbarExpanded ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>
              <div className="overflow-hidden bg-white">
                <QuillEditor
                  key={task.id}
                  value={notes}
                  readOnly={!canEdit}
                  showToolbar={canEdit && toolbarExpanded}
                  minHeight="140px"
                  height={`${editorHeight}px`}
                  placeholder="업무 상세 내용을 입력하세요... (이미지 붙여넣기/드래그 지원)"
                  onChange={(html) => {
                    setNotes(html);
                    if (canEdit) {
                      void syncRemovedInlineImages(html);
                    }
                  }}
                  onBlur={(html) => {
                    if (canEdit) {
                      void syncRemovedInlineImages(html);
                      if (html !== (task.notes || '')) {
                        void handlePatch({ notes: html });
                      }
                    }
                  }}
                  onUploadImage={handleInlineImageUpload}
                />
                <div
                  onPointerDown={handleStartResizeEditor}
                  title="드래그하여 에디터 높이 조절"
                  className="flex h-3 w-full cursor-ns-resize items-center justify-center border-t border-black/[0.06] bg-[#f5f5f7]/60 hover:bg-[#0071e3]/10 transition-colors"
                >
                  <span className="h-0.5 w-8 rounded-full bg-black/[0.2]" />
                </div>
              </div>
            </div>

            {/* Card 5: 첨부파일 */}
            <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                첨부파일 ({attachments.length})
              </div>
              <div className="p-3">
              {canEdit && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverFile(true);
                    }}
                    onDragLeave={() => setDragOverFile(false)}
                    onDrop={async (e) => {
                      e.preventDefault();
                      setDragOverFile(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) await uploadSingleFile(file);
                    }}
                    className={`flex flex-wrap items-center gap-3 rounded-xl border border-dashed px-4 py-3 transition ${
                      dragOverFile
                        ? 'border-[#0071e3] bg-[#0071e3]/5'
                        : 'border-black/[0.15] bg-[#f5f5f7]/40'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs font-semibold text-[#1d1d1f] shadow-2xs hover:bg-[#f5f5f7] disabled:opacity-50 transition"
                    >
                      <Paperclip className="h-3.5 w-3.5 text-[#6e6e73]" />
                      <span>{uploading ? '업로드 중...' : '파일 첨부'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => setDrivePickerOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 shadow-2xs hover:bg-sky-100 disabled:opacity-50 transition"
                    >
                      <HardDrive className="h-3.5 w-3.5 text-sky-600" />
                      <span>드라이브 파일 첨부</span>
                    </button>
                    <span className="text-xs text-[#86868b]">
                      또는 여기에 파일을 끌어다 놓으세요 (최대 25 MB)
                    </span>
                  </div>
                </>
              )}
              {attachments.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {attachments.map((att) => {
                    const canPreview = isPreviewableAttachment(att.fileName, att.contentType);
                    const downloadUrl = `/api/desk/attachments/${att.id}/download`;
                    return (
                      <div
                        key={att.id}
                        className="flex items-center justify-between rounded-lg border border-black/[0.08] bg-[#f5f5f7]/50 px-3 py-2 text-xs"
                      >
                        {canPreview ? (
                          <button
                            type="button"
                            onClick={() =>
                              setAttPreview({
                                fileName: att.fileName,
                                contentType: att.contentType,
                                url: downloadUrl,
                              })
                            }
                            className="truncate text-left font-medium text-[#0071e3] hover:underline"
                            title="파일 미리보기"
                          >
                            {att.fileName}
                          </button>
                        ) : (
                          <span className="truncate font-medium text-[#1d1d1f]">{att.fileName}</span>
                        )}
                        <div className="flex items-center gap-1 shrink-0 ml-2">
                          {canPreview && (
                            <button
                              type="button"
                              onClick={() =>
                                setAttPreview({
                                  fileName: att.fileName,
                                  contentType: att.contentType,
                                  url: downloadUrl,
                                })
                              }
                              className="rounded p-1 text-[#0071e3] hover:bg-black/[0.05]"
                              title="파일 미리보기"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <a
                            href={downloadUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded p-1 text-[#0071e3] hover:bg-black/[0.05]"
                            title="다운로드"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deskApi.deleteAttachment(att.id);
                              setAttachments((prev) => {
                                const next = prev.filter((a) => a.id !== att.id);
                                onUpdated({ ...task, attachmentCount: next.length });
                                return next;
                              });
                              knownInlineIdsRef.current.delete(att.id);
                              if (notes.includes(`/api/desk/attachments/${att.id}/download`)) {
                                const cleaned = notes.replace(
                                  new RegExp(
                                    `<img[^>]*src=["'][^"']*\\/api\\/desk\\/attachments\\/${att.id}\\/download["'][^>]*>`,
                                    'gi',
                                  ),
                                  '',
                                );
                                setNotes(cleaned);
                                await handlePatch({ notes: cleaned });
                              }
                            }}
                            className="rounded p-1 text-[#86868b] hover:text-red-600"
                            title="삭제"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
            </div>
          </div>
        )}

        {tab === 'comments' && (
          <div className="space-y-4">
            {!isArchived && (
              <form onSubmit={handleAddComment} className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="댓글을 입력하세요..."
                  className="flex-1 rounded-lg border border-black/[0.1] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0062c4]"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>등록</span>
                </button>
              </form>
            )}

            <div className="space-y-2.5">
              {comments.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#86868b]">등록된 댓글이 없습니다.</p>
              ) : (
                comments.map((c) => {
                  const canManageComment =
                    !isArchived &&
                    Boolean(
                      user &&
                        (user.id === c.userId ||
                          user.role === 'SYSTEM_ADMIN' ||
                          user.role === 'TENANT_ADMIN' ||
                          user.role === 'PLATFORM_ADMIN'),
                    );
                  const isEditing = editingCommentId === c.id;
                  const isEdited =
                    Boolean(c.updatedAt) &&
                    Math.abs(new Date(c.updatedAt).getTime() - new Date(c.createdAt).getTime()) > 1000;

                  return (
                    <div key={c.id} className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-3">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#1d1d1f]">
                          {c.userName || '사용자'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] text-[#86868b]">
                            {new Date(c.createdAt).toLocaleString('ko-KR')}
                            {isEdited ? ' (수정됨)' : ''}
                          </span>
                          {canManageComment && !isEditing && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCommentId(c.id);
                                  setEditingCommentText(c.content);
                                }}
                                title="댓글 수정"
                                className="rounded p-1 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteComment(c.id)}
                                title="댓글 삭제"
                                className="rounded p-1 text-[#86868b] hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {isEditing ? (
                        <div className="mt-2 space-y-2">
                          <textarea
                            value={editingCommentText}
                            onChange={(e) => setEditingCommentText(e.target.value)}
                            rows={5}
                            className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-2 text-xs text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCommentId(null);
                                setEditingCommentText('');
                              }}
                              className="rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#424245] hover:bg-black/[0.03]"
                            >
                              취소
                            </button>
                            <button
                              type="button"
                              disabled={savingComment || !editingCommentText.trim()}
                              onClick={() => void handleUpdateComment(c.id)}
                              className="rounded-lg bg-[#0071e3] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                            >
                              {savingComment ? '저장 중...' : '저장'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[#424245] whitespace-pre-wrap">{c.content}</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-2.5">
            {history.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#86868b]">변경 이력이 없습니다.</p>
            ) : (
              history.map((h) => (
                <div key={h.id} className="rounded-lg border border-black/[0.06] p-2.5 text-xs">
                  <div className="flex items-center justify-between text-[11px] text-[#86868b]">
                    <span className="font-semibold text-[#1d1d1f]">
                      {h.actorUserName || '사용자'} · {h.field}
                    </span>
                    <span>{new Date(h.createdAt).toLocaleString('ko-KR')}</span>
                  </div>
                  <div className="mt-1 text-[#424245]">
                    {h.oldValue ? (
                      <>
                        <span className="line-through text-[#86868b]">{h.oldValue}</span>
                        <span className="mx-1.5">→</span>
                        <span className="font-medium text-[#1d1d1f]">{h.newValue}</span>
                      </>
                    ) : (
                      <span className="font-medium text-[#1d1d1f]">{h.newValue}</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {mode === 'inline' ? (
        contentPanel
      ) : (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/20 backdrop-blur-xs" onClick={onClose}>
          {contentPanel}
        </div>
      )}
      <AttachmentPreviewModal target={attPreview} onClose={() => setAttPreview(null)} />
      <DriveFilePickerModal
        isOpen={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        onConfirm={handleAttachFromDrive}
        description="선택한 드라이브 파일이 업무 첨부파일로 복사되어 등록됩니다. (파일당 최대 25 MB)"
      />
    </>
  );
};
