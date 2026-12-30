'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigation } from '@/contexts/NavigationContext';
import { fetchApi } from '@/lib/api';
import {
    openComposeWindow,
    broadcastComposeEvent,
    saveComposeHandoff,
    consumeComposeHandoff,
} from '@/lib/composeWindow';
import { ensureMailTableBorders } from '@/lib/sanitize';
import {
    RecipientInput,
    extractPureEmail,
    RecipientFieldType,
    RECIPIENT_DRAG_MIME,
    RecipientDragPayload,
} from '@/components/mail/RecipientInput';
import {
    ComposeAddressBookPanel,
    RecipientEntry,
    RecipientTarget,
} from '@/components/mail/ComposeAddressBookPanel';
import { AttachmentUploader, LocalAttachment } from '@/components/mail/AttachmentUploader';
import { DriveFilePickerModal } from '@/components/mail/DriveFilePickerModal';
import {
    createDrivePublicLinksForAttachments,
    buildDriveLinksHtmlCard,
    buildDriveLinksTextCard,
} from '@/lib/driveLinkAttachment';
import { MailEditor } from '@/components/mail/MailEditor';
import { MailComposeAiBar } from '@/components/ai/MailComposeAiBar';
import { ToggleSwitch } from '@/components/common';
import { MailMessageDto, DriveLinkAttachmentItem } from '@lemail/shared-types';
import {
    Send,
    Save,
    ArrowLeft,
    X,
    ChevronDown,
    ChevronUp,
    AlertCircle,
    CheckCircle2,
    Loader2,
    Mail as MailIcon,
    LogIn,
    Lock,
    ShieldCheck,
    Eye,
    EyeOff,
    KeyRound,
    Star,
    Upload,
    BookUser,
    ExternalLink,
} from 'lucide-react';

function ComposeMailContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { user, isAuthenticated, isLoading: authLoading, refreshStorageUsage } = useAuth();
    const { startNavigation, registerUnsavedGuard } = useNavigation();

    const [hasUserEdited, setHasUserEdited] = useState(false);
    const bodyUserInteractedRef = useRef(false);

    const [to, setTo] = useState<string[]>([]);
    const [cc, setCc] = useState<string[]>([]);
    const [bcc, setBcc] = useState<string[]>([]);
    const [showCc, setShowCc] = useState(false);
    const [showBcc, setShowBcc] = useState(false);
    const [subject, setSubject] = useState('');
    const [bodyHtml, setBodyHtml] = useState('');
    const [bodyText, setBodyText] = useState('');
    const [signatureHtml, setSignatureHtml] = useState<string | null>(null);
    const [aiGenerating, setAiGenerating] = useState(false);
    const [toolbarCollapsed, setToolbarCollapsed] = useState(true);

    const rawMode = searchParams.get('mode');
    const isPopupMode =
        searchParams.get('popup') === '1' ||
        (typeof window !== 'undefined' && window.name.startsWith('lemail_compose_'));
    const [popupCloseBlocked, setPopupCloseBlocked] = useState(false);
    const composeMode: 'new' | 'reply' | 'replyAll' | 'forward' | 'draft' =
        rawMode === 'reply' || rawMode === 'replyAll' || rawMode === 'forward'
            ? rawMode
            : searchParams.get('draftId')
              ? 'draft'
              : 'new';
    const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
    const [driveAttachments, setDriveAttachments] = useState<DriveLinkAttachmentItem[]>([]);
    const [drivePickerOpen, setDrivePickerOpen] = useState(false);
    const [draftId, setDraftId] = useState<string | null>(null);

    const formatFileSize = (bytes: number): string => {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
    };

    const totalAttachmentBytes = attachments.reduce((acc, a) => acc + a.sizeBytes, 0);
    const quotaMb = user?.mailboxQuotaMb ?? 512;
    const quotaBytes = Math.max(0, quotaMb) * 1024 * 1024;
    const usedBytes = user?.usedBytes ?? (user?.usedMb ?? 0) * 1024 * 1024;
    const remainingBytes = Math.max(0, quotaBytes - usedBytes);
    const estimatedBodyBytes = new Blob([subject, bodyHtml, bodyText]).size;
    const estimatedMailBytes = totalAttachmentBytes + estimatedBodyBytes;
    const isQuotaExhausted = Boolean(user) && (quotaMb <= 0 || usedBytes >= quotaBytes);
    const isQuotaInsufficient = Boolean(user) && !isQuotaExhausted && estimatedMailBytes > remainingBytes;
    const isSendBlockedByQuota = isQuotaExhausted || isQuotaInsufficient;
    const quotaBlockMessage = isQuotaExhausted
        ? '사서함 용량이 없어 메일을 발송할 수 없습니다. 불필요한 메일을 삭제하거나 관리자에게 용량 증설을 요청해 주세요.'
        : isQuotaInsufficient
            ? `사서함 잔여 용량(${formatFileSize(remainingBytes)})이 부족하여 현재 메일(${formatFileSize(estimatedMailBytes)})을 발송할 수 없습니다.`
            : null;

    // 보안 메일(비밀번호 설정) 및 중요 메일 상태
    const [isImportant, setIsImportant] = useState(false);
    const [isSecure, setIsSecure] = useState(false);
    const [securityPassword, setSecurityPassword] = useState('');
    const [securityPasswordConfirm, setSecurityPasswordConfirm] = useState('');
    const [showPassword, setShowPassword] = useState(false);

    // 우측 주소록 레이어 상태
    const [desktopAddressBookOpen, setDesktopAddressBookOpen] = useState(true);
    const [mobileAddressBookOpen, setMobileAddressBookOpen] = useState(false);

    const formatRecipientEntry = useCallback((entry: RecipientEntry): string => {
        const cleanEmail = entry.email.trim();
        const cleanName = entry.name?.trim();
        return cleanName ? `${cleanName} <${cleanEmail}>` : cleanEmail;
    }, []);

    const getRecipientSetter = useCallback((target: RecipientTarget) => {
        if (target === 'to') return setTo;
        if (target === 'cc') return setCc;
        return setBcc;
    }, []);

    const recipientsRef = useRef({ to, cc, bcc });
    recipientsRef.current = { to, cc, bcc };

    const toggleRecipientFromBook = useCallback((target: RecipientTarget, entry: RecipientEntry) => {
        const pureTarget = entry.email.trim().toLowerCase();
        if (!pureTarget) return;

        const setter = getRecipientSetter(target);
        let added = false;

        setter((prev) => {
            const exists = prev.some((item) => extractPureEmail(item).toLowerCase() === pureTarget);
            if (exists) {
                return prev.filter((item) => extractPureEmail(item).toLowerCase() !== pureTarget);
            }
            added = true;
            return [...prev, formatRecipientEntry(entry)];
        });

        if (added) {
            if (target === 'cc') setShowCc(true);
            if (target === 'bcc') setShowBcc(true);
        }
    }, [formatRecipientEntry, getRecipientSetter]);

    const addRecipientsBulkFromBook = useCallback((target: RecipientTarget, entries: RecipientEntry[]) => {
        if (entries.length === 0) return;

        const setter = getRecipientSetter(target);
        setter((prev) => {
            const existingSet = new Set(prev.map((item) => extractPureEmail(item).toLowerCase()));
            const additions: string[] = [];

            for (const entry of entries) {
                const pure = entry.email.trim().toLowerCase();
                if (pure && !existingSet.has(pure)) {
                    existingSet.add(pure);
                    additions.push(formatRecipientEntry(entry));
                }
            }

            return additions.length > 0 ? [...prev, ...additions] : prev;
        });

        if (target === 'cc') setShowCc(true);
        if (target === 'bcc') setShowBcc(true);
    }, [formatRecipientEntry, getRecipientSetter]);

    const moveRecipient = useCallback((
        sourceField: RecipientFieldType,
        sourceIndex: number,
        targetField: RecipientFieldType,
        targetIndex?: number,
    ) => {
        const { to: curTo, cc: curCc, bcc: curBcc } = recipientsRef.current;
        const getList = (field: RecipientFieldType) =>
            field === 'to' ? curTo : field === 'cc' ? curCc : curBcc;

        const sourceList = [...getList(sourceField)];
        if (sourceIndex < 0 || sourceIndex >= sourceList.length) return;
        const [movedItem] = sourceList.splice(sourceIndex, 1);
        if (!movedItem) return;

        if (sourceField === targetField) {
            const insertAt =
                targetIndex !== undefined
                    ? targetIndex > sourceIndex
                        ? targetIndex - 1
                        : targetIndex
                    : sourceList.length;
            sourceList.splice(insertAt, 0, movedItem);
            getRecipientSetter(sourceField)(sourceList);
            return;
        }

        const targetList = [...getList(targetField)];
        const movedPure = extractPureEmail(movedItem).toLowerCase();
        const alreadyExists = targetList.some(
            (item) => extractPureEmail(item).toLowerCase() === movedPure,
        );

        getRecipientSetter(sourceField)(sourceList);
        if (!alreadyExists) {
            const insertAt = targetIndex !== undefined ? targetIndex : targetList.length;
            targetList.splice(insertAt, 0, movedItem);
            getRecipientSetter(targetField)(targetList);
        }

        if (targetField === 'cc') setShowCc(true);
        if (targetField === 'bcc') setShowBcc(true);
    }, [getRecipientSetter]);

    const handleToChange = useCallback((next: string[]) => {
        setTo(next);
        setHasUserEdited(true);
    }, []);

    const handleCcChange = useCallback((next: string[]) => {
        setCc(next);
        setHasUserEdited(true);
    }, []);

    const handleBccChange = useCallback((next: string[]) => {
        setBcc(next);
        setHasUserEdited(true);
    }, []);

    const handleBodyChange = useCallback((html: string, text: string) => {
        setBodyHtml(html);
        setBodyText(text);
        if (bodyUserInteractedRef.current) {
            setHasUserEdited(true);
        }
    }, []);

    const handleCloseDesktopAddressBook = useCallback(() => {
        setDesktopAddressBookOpen(false);
    }, []);

    const handleCloseMobileAddressBook = useCallback(() => {
        setMobileAddressBookOpen(false);
    }, []);

    const handleExpandDrop = useCallback((e: React.DragEvent<HTMLButtonElement>, targetField: 'cc' | 'bcc') => {
        const raw = e.dataTransfer.getData(RECIPIENT_DRAG_MIME);
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        try {
            const payload = JSON.parse(raw) as RecipientDragPayload;
            if (payload && payload.sourceField && typeof payload.sourceIndex === 'number') {
                moveRecipient(payload.sourceField, payload.sourceIndex, targetField);
            }
        } catch {
            // ignore invalid payload
        }
    }, [moveRecipient]);

    const toRightAction = useMemo(
        () =>
            (!showCc || !showBcc) && (
                <div className="flex items-center gap-2 text-xs">
                    {!showCc && (
                        <button
                            type="button"
                            onClick={() => setShowCc(true)}
                            onDragOver={(e) => {
                                if (e.dataTransfer.types.includes(RECIPIENT_DRAG_MIME)) {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                }
                            }}
                            onDragEnter={(e) => {
                                if (e.dataTransfer.types.includes(RECIPIENT_DRAG_MIME)) {
                                    setShowCc(true);
                                }
                            }}
                            onDrop={(e) => handleExpandDrop(e, 'cc')}
                            className="font-medium text-slate-500 hover:text-sky-600 transition px-1 py-0.5 rounded hover:bg-slate-100"
                        >
                            참조
                        </button>
                    )}
                    {!showBcc && (
                        <button
                            type="button"
                            onClick={() => setShowBcc(true)}
                            onDragOver={(e) => {
                                if (e.dataTransfer.types.includes(RECIPIENT_DRAG_MIME)) {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                }
                            }}
                            onDragEnter={(e) => {
                                if (e.dataTransfer.types.includes(RECIPIENT_DRAG_MIME)) {
                                    setShowBcc(true);
                                }
                            }}
                            onDrop={(e) => handleExpandDrop(e, 'bcc')}
                            className="font-medium text-slate-500 hover:text-sky-600 transition px-1 py-0.5 rounded hover:bg-slate-100"
                        >
                            숨은참조
                        </button>
                    )}
                </div>
            ),
        [showCc, showBcc, handleExpandDrop],
    );

    const ccRightAction = useMemo(
        () => (
            <button
                type="button"
                onClick={() => {
                    setShowCc(false);
                    setCc([]);
                }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-full hover:bg-slate-100 transition"
                title="참조 숨기기"
            >
                <X className="h-3.5 w-3.5" />
            </button>
        ),
        [],
    );

    const bccRightAction = useMemo(
        () => (
            <button
                type="button"
                onClick={() => {
                    setShowBcc(false);
                    setBcc([]);
                }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-full hover:bg-slate-100 transition"
                title="숨은참조 숨기기"
            >
                <X className="h-3.5 w-3.5" />
            </button>
        ),
        [],
    );

    const [sending, setSending] = useState(false);
    const [sendingStep, setSendingStep] = useState<'sending' | 'success'>('sending');
    const [sendingStatusMessage, setSendingStatusMessage] = useState('메일을 발송하고 있습니다');
    const [sendingDetailMessage, setSendingDetailMessage] = useState('수신 서버로 메일을 안전하게 전송하고 있습니다. 잠시만 기다려 주세요.');
    const [savingDraft, setSavingDraft] = useState(false);
    const [loadingInitial, setLoadingInitial] = useState(false);
    const [statusMessage, setStatusMessage] = useState<{
        type: 'success' | 'error';
        text: string;
    } | null>(null);

    // URL 쿼리 파라미터 처리 (핸드오프 복원, 답장, 전달, 임시저장 복원)
    useEffect(() => {
        const handoffToken = searchParams.get('handoff');
        if (handoffToken) {
            const restored = consumeComposeHandoff(handoffToken);
            if (restored) {
                setTo(restored.to);
                setCc(restored.cc);
                setBcc(restored.bcc);
                setShowCc(restored.showCc);
                setShowBcc(restored.showBcc);
                setSubject(restored.subject);
                setBodyHtml(restored.bodyHtml);
                setBodyText(restored.bodyText);
                setAttachments(restored.attachments);
                setDraftId(restored.draftId);
                setIsImportant(restored.isImportant);
                setIsSecure(restored.isSecure);
                setSecurityPassword(restored.securityPassword);
                setSecurityPasswordConfirm(restored.securityPasswordConfirm);
                setHasUserEdited(true);
                return;
            }
        }

        const mode = searchParams.get('mode');
        const replyId = searchParams.get('replyId');
        const existingDraftId = searchParams.get('draftId');
        const queryTo = searchParams.get('to');

        if (queryTo) {
            setTo([queryTo]);
        }

        if (existingDraftId) {
            setDraftId(existingDraftId);
        }

        const targetMailId = replyId || existingDraftId;
        if (targetMailId) {
            loadInitialMail(targetMailId, mode);
        } else {
            // 신규 메일 작성 시 사용자 서명 로드 및 적용
            loadUserSignature();
        }
    }, [searchParams]);

    const loadUserSignature = async () => {
        try {
            const sig = await fetchApi<{ useSignature: boolean; signatureHtml: string | null }>('/users/me/signature');
            if (sig && sig.useSignature && sig.signatureHtml) {
                setSignatureHtml(sig.signatureHtml);
                setBodyHtml(`<p><br/></p><br/>${sig.signatureHtml}`);
            }
        } catch (_) {}
    };

    const loadMailAttachments = async (mail: MailMessageDto): Promise<LocalAttachment[]> => {
        if (!mail.attachments || mail.attachments.length === 0) return [];
        const apiBase = process.env.NEXT_PUBLIC_API_URL || '';
        const loaded = await Promise.all(
            mail.attachments.map(async (att): Promise<LocalAttachment | null> => {
                try {
                    const res = await fetch(
                        `${apiBase}/api/mails/${mail.id}/attachments/${att.id}`,
                        { credentials: 'include', cache: 'no-store' },
                    );
                    if (!res.ok) return null;
                    const blob = await res.blob();
                    const contentBase64 = await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => {
                            if (typeof reader.result === 'string') {
                                resolve(reader.result.split(',')[1] || '');
                            } else {
                                reject(new Error('Failed to read attachment blob'));
                            }
                        };
                        reader.onerror = () => reject(reader.error);
                        reader.readAsDataURL(blob);
                    });
                    return {
                        id: `${att.id}-${Date.now()}`,
                        filename: att.filename,
                        contentType: att.contentType || blob.type || 'application/octet-stream',
                        sizeBytes: Number(att.sizeBytes) || blob.size,
                        contentBase64,
                    };
                } catch (err) {
                    console.warn('전달/임시저장 첨부파일 로드 실패:', att.filename, err);
                    return null;
                }
            }),
        );
        return loaded.filter((item): item is LocalAttachment => item !== null);
    };

    const loadInitialMail = async (mailId: string, mode: string | null) => {
        try {
            setLoadingInitial(true);
            const mail = await fetchApi<MailMessageDto>(`/mails/${mailId}`);
            if (!mail) return;

            const mailBodyHtml = mail.body?.html || (mail.body?.text ? `<p>${mail.body.text}</p>` : '');
            const formattedDate = new Date(mail.createdAt).toLocaleString('ko-KR');

            // 서명 로드 (답장/전달 시 인용문 앞에 첨부)
            let userSigHtml = '';
            if (mode === 'reply' || mode === 'replyAll' || mode === 'forward') {
                try {
                    const sig = await fetchApi<{ useSignature: boolean; signatureHtml: string | null }>('/users/me/signature');
                    if (sig && sig.useSignature && sig.signatureHtml) {
                        setSignatureHtml(sig.signatureHtml);
                        userSigHtml = `<br/>${sig.signatureHtml}`;
                    }
                } catch (_) {}
            }

            const senderEmailPure = extractPureEmail(mail.sender);
            const formattedSenderChip = formatRecipientEntry({
                email: senderEmailPure || mail.sender,
                name: mail.senderName,
            });
            const formattedFromQuote =
                mail.senderName && !mail.sender.includes(mail.senderName)
                    ? `${mail.senderName} &lt;${mail.sender}&gt;`
                    : mail.sender;

            if (mode === 'reply') {
                // 보낸사람에게 답장
                let aiDraftHtml = '<p></p>';
                if (typeof window !== 'undefined') {
                    const savedDraft = sessionStorage.getItem('ai_reply_draft');
                    if (savedDraft) {
                        setTimeout(() => sessionStorage.removeItem('ai_reply_draft'), 1500);
                        aiDraftHtml = savedDraft
                            .split('\n')
                            .map((line) => `<p>${line || '<br/>'}</p>`)
                            .join('');
                        setBodyText(savedDraft);
                    }
                }
                setTo([formattedSenderChip]);
                setSubject(mail.subject?.startsWith('Re:') ? mail.subject : `Re: ${mail.subject || ''}`);
                setBodyHtml(
                    `${aiDraftHtml}${userSigHtml}<br/><div class="quote" style="border-left: 2px solid #cbd5e1; padding-left: 12px; margin-top: 16px; color: #64748b;">` +
                    `----- Original Message -----<br/>` +
                    `<b>From:</b> ${formattedFromQuote}<br/>` +
                    `<b>Date:</b> ${formattedDate}<br/>` +
                    `<b>Subject:</b> ${mail.subject || '(제목 없음)'}<br/><br/>` +
                    `${mailBodyHtml}</div>`,
                );
            } else if (mode === 'replyAll') {
                // 전체 답장 (발신자 + 기존 수신자 중 나를 제외)
                const allRecipients = (mail.recipients || [])
                    .filter((r) => extractPureEmail(r.address).toLowerCase() !== user?.email?.toLowerCase())
                    .map((r) =>
                        formatRecipientEntry({
                            email: extractPureEmail(r.address) || r.address,
                            name: r.name,
                        }),
                    );

                setTo([formattedSenderChip]);
                if (allRecipients.length > 0) {
                    setCc(allRecipients);
                    setShowCc(true);
                }
                setSubject(mail.subject?.startsWith('Re:') ? mail.subject : `Re: ${mail.subject || ''}`);
                setBodyHtml(
                    `<p></p>${userSigHtml}<br/><div class="quote" style="border-left: 2px solid #cbd5e1; padding-left: 12px; margin-top: 16px; color: #64748b;">` +
                    `----- Original Message -----<br/>` +
                    `<b>From:</b> ${formattedFromQuote}<br/>` +
                    `<b>Date:</b> ${formattedDate}<br/>` +
                    `<b>Subject:</b> ${mail.subject || '(제목 없음)'}<br/><br/>` +
                    `${mailBodyHtml}</div>`,
                );
            } else if (mode === 'forward') {
                // 전달
                setSubject(mail.subject?.startsWith('Fwd:') ? mail.subject : `Fwd: ${mail.subject || ''}`);
                setBodyHtml(
                    `<p></p>${userSigHtml}<br/><div class="quote" style="border-left: 2px solid #cbd5e1; padding-left: 12px; margin-top: 16px; color: #64748b;">` +
                    `---------- Forwarded message ---------<br/>` +
                    `<b>From:</b> ${formattedFromQuote}<br/>` +
                    `<b>Date:</b> ${formattedDate}<br/>` +
                    `<b>Subject:</b> ${mail.subject || '(제목 없음)'}<br/><br/>` +
                    `${mailBodyHtml}</div>`,
                );
            } else {
                // 임시저장 내용 복원
                const toList = (mail.recipients || [])
                    .filter((r) => r.type === 'TO')
                    .map((r) =>
                        formatRecipientEntry({
                            email: extractPureEmail(r.address) || r.address,
                            name: r.name,
                        }),
                    );
                const ccList = (mail.recipients || [])
                    .filter((r) => r.type === 'CC')
                    .map((r) =>
                        formatRecipientEntry({
                            email: extractPureEmail(r.address) || r.address,
                            name: r.name,
                        }),
                    );
                const bccList = (mail.recipients || [])
                    .filter((r) => r.type === 'BCC')
                    .map((r) =>
                        formatRecipientEntry({
                            email: extractPureEmail(r.address) || r.address,
                            name: r.name,
                        }),
                    );

                if (toList.length > 0) setTo(toList);
                if (ccList.length > 0) {
                    setCc(ccList);
                    setShowCc(true);
                }
                if (bccList.length > 0) {
                    setBcc(bccList);
                    setShowBcc(true);
                }
                setSubject(mail.subject || '');
                setBodyHtml(mailBodyHtml);
            }

            if (mode === 'forward' || !mode) {
                const loadedAtts = await loadMailAttachments(mail);
                if (loadedAtts.length > 0) {
                    setAttachments(loadedAtts);
                }
            }
        } catch (err: any) {
            console.error('기존 메일 로드 실패:', err);
        } finally {
            setLoadingInitial(false);
        }
    };

    const handleSend = async () => {
        if (quotaBlockMessage) {
            setStatusMessage({
                type: 'error',
                text: quotaBlockMessage,
            });
            return;
        }

        if (to.length === 0) {
            setStatusMessage({
                type: 'error',
                text: '받는 사람 이메일 주소를 1개 이상 입력해 주세요.',
            });
            return;
        }

        if (isSecure) {
            if (!securityPassword || securityPassword.trim().length < 4) {
                setStatusMessage({
                    type: 'error',
                    text: '보안 메일 비밀번호는 최소 4자 이상 입력해 주세요.',
                });
                return;
            }
            if (securityPassword !== securityPasswordConfirm) {
                setStatusMessage({
                    type: 'error',
                    text: '보안 메일 비밀번호와 비밀번호 확인이 일치하지 않습니다.',
                });
                return;
            }
        }

        try {
            setSending(true);
            setSendingStep('sending');
            setSendingStatusMessage(
                driveAttachments.length > 0
                    ? '드라이브 대용량 링크 생성 및 메일 발송 중'
                    : attachments.length > 0
                      ? '첨부파일 업로드 및 메일 발송 중'
                      : '메일을 발송하고 있습니다'
            );
            setSendingDetailMessage(
                driveAttachments.length > 0
                    ? `드라이브 대용량 링크 ${driveAttachments.length}건 생성 및 메일을 서버로 전송하고 있습니다.`
                    : attachments.length > 0
                      ? `첨부파일 ${attachments.length}개(${formatFileSize(totalAttachmentBytes)}) 및 메일 본문을 서버로 전송하고 있습니다.`
                      : '수신 서버로 메일을 안전하게 전송하고 있습니다. 잠시만 기다려 주세요.'
            );
            setStatusMessage(null);

            const createdDriveLinks = await createDrivePublicLinksForAttachments(driveAttachments);
            const driveHtmlCard = buildDriveLinksHtmlCard(createdDriveLinks);
            const driveTextCard = buildDriveLinksTextCard(createdDriveLinks);

            const baseBodyHtml = ensureMailTableBorders(bodyHtml || '<p></p>');
            const finalBodyHtml = driveHtmlCard ? `${baseBodyHtml}${driveHtmlCard}` : baseBodyHtml;
            const finalBodyText = driveTextCard ? `${bodyText || ''}${driveTextCard}` : (bodyText || '');

            const mode = searchParams.get('mode');
            const replyId = searchParams.get('replyId');

            const payload: any = {
                to: to.map(extractPureEmail),
                cc: cc.length > 0 ? cc.map(extractPureEmail) : undefined,
                bcc: bcc.length > 0 ? bcc.map(extractPureEmail) : undefined,
                subject: subject.trim() || '(제목 없음)',
                bodyHtml: finalBodyHtml,
                bodyText: finalBodyText,
                attachments: attachments.map((att) => ({
                    filename: att.filename,
                    contentType: att.contentType,
                    sizeBytes: att.sizeBytes,
                    contentBase64: att.contentBase64,
                })),
                isImportant,
                isSecure,
                securityPassword: isSecure ? securityPassword.trim() : undefined,
                replyToMailId:
                    (mode === 'reply' || mode === 'replyAll') && replyId ? replyId : undefined,
                forwardFromMailId: mode === 'forward' && replyId ? replyId : undefined,
            };

            await fetchApi('/mails/send', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            refreshStorageUsage?.();
            broadcastComposeEvent({ type: 'MAIL_SENT', draftId: draftId || undefined });

            const popupActive =
                isPopupMode ||
                (typeof window !== 'undefined' &&
                    (new URLSearchParams(window.location.search).get('popup') === '1' ||
                        window.name.startsWith('lemail_compose_')));

            // 근태관리(ams) 결재 신청 로직과 동일하게 성공 시에는 setSending(false)를 호출하지 않고
            // 화면 전환이 완료되어 컴포넌트가 unmount될 때까지 로딩 상태를 유지합니다.
            setSendingStep('success');
            setSendingStatusMessage('메일 발송이 완료되었습니다!');
            setSendingDetailMessage(
                popupActive
                    ? '새창을 닫고 있습니다. 잠시만 기다려 주세요...'
                    : '보낸편지함으로 이동하고 있습니다. 잠시만 기다려 주세요...'
            );

            setHasUserEdited(false);
            registerUnsavedGuard(false);

            setStatusMessage({
                type: 'success',
                text: popupActive
                    ? '메일이 성공적으로 발송되었습니다.'
                    : '메일이 성공적으로 발송되었습니다. 보낸편지함으로 이동합니다...',
            });

            if (popupActive) {
                setPopupCloseBlocked(false);
                setTimeout(() => {
                    window.close();
                }, 600);
                // 브라우저 정책상 window.close()가 차단된 경우 수동 닫기 버튼 폴백 UI 노출
                setTimeout(() => {
                    if (!window.closed) {
                        setPopupCloseBlocked(true);
                    }
                }, 1300);
            } else {
                setTimeout(() => {
                    startNavigation('/mail/sent');
                    router.push('/mail/sent');
                }, 800);
            }
        } catch (err: any) {
            console.error('메일 발송 오류:', err);
            // 실패했을 때만 로딩 상태를 해제하여 사용자가 내용 수정 및 재시도할 수 있도록 합니다.
            setSending(false);
            setSendingStep('sending');
            setStatusMessage({
                type: 'error',
                text: err.message || '메일 발송 중 오류가 발생했습니다.',
            });
        }
    };

    const handleSaveDraft = async () => {
        try {
            setSavingDraft(true);
            setStatusMessage(null);

            const payload = {
                draftId: draftId || undefined,
                to: to.length > 0 ? to.map(extractPureEmail) : undefined,
                cc: cc.length > 0 ? cc.map(extractPureEmail) : undefined,
                bcc: bcc.length > 0 ? bcc.map(extractPureEmail) : undefined,
                subject: subject.trim() || '(임시저장 메일)',
                bodyHtml: ensureMailTableBorders(bodyHtml || '<p></p>'),
                bodyText: bodyText || '',
            };

            const res = await fetchApi<{ success: boolean; draftId: string }>('/mails/drafts', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            if (res.draftId) {
                setDraftId(res.draftId);
            }

            broadcastComposeEvent({
                type: 'DRAFT_SAVED',
                draftId: res.draftId || draftId || undefined,
            });

            setHasUserEdited(false);
            setStatusMessage({
                type: 'success',
                text: '임시보관함에 저장되었습니다.',
            });

            setTimeout(() => {
                setStatusMessage(null);
            }, 3000);
        } catch (err: any) {
            console.error('임시저장 오류:', err);
            setStatusMessage({
                type: 'error',
                text: err.message || '임시저장 중 오류가 발생했습니다.',
            });
        } finally {
            setSavingDraft(false);
        }
    };

    const handleClosePopup = () => {
        if (hasUserEdited && !sending) {
            const confirmed = window.confirm(
                '작성 중인 내용이 저장되지 않았습니다. 창을 닫으시겠습니까?'
            );
            if (!confirmed) return;
        }
        setHasUserEdited(false);
        registerUnsavedGuard(false);
        window.close();
    };

    const handlePopoutToNewWindow = () => {
        const handoffResult = saveComposeHandoff({
            to,
            cc,
            bcc,
            showCc,
            showBcc,
            subject,
            bodyHtml,
            bodyText,
            attachments,
            draftId,
            mode: searchParams.get('mode'),
            replyId: searchParams.get('replyId'),
            isImportant,
            isSecure,
            securityPassword,
            securityPasswordConfirm,
        });

        if (!handoffResult.ok || !handoffResult.token) {
            setStatusMessage({
                type: 'error',
                text:
                    handoffResult.error ||
                    '작성 중인 내용을 새창으로 이관할 수 없습니다. 임시저장 후 새창에서 열어주세요.',
            });
            return;
        }

        const modeParam = searchParams.get('mode');
        const validMode =
            modeParam === 'reply' || modeParam === 'replyAll' || modeParam === 'forward'
                ? modeParam
                : undefined;

        const opened = openComposeWindow({
            handoffToken: handoffResult.token,
            mode: validMode,
            replyId: searchParams.get('replyId') || undefined,
            draftId: draftId || undefined,
        });

        if (!opened) {
            // 팝업 차단 시 핸드오프 키 정리
            consumeComposeHandoff(handoffResult.token);
            setStatusMessage({
                type: 'error',
                text: '브라우저에서 팝업이 차단되었습니다. 팝업 허용 후 다시 시도해 주세요.',
            });
            return;
        }

        setHasUserEdited(false);
        registerUnsavedGuard(false);
        if (window.history.length > 1) {
            router.back();
        } else {
            router.push('/mail/inbox');
        }
    };

    const isComposeGuardActive = hasUserEdited && !sending;

    useEffect(() => {
        registerUnsavedGuard(
            isComposeGuardActive,
            '작성 중인 메일이 있습니다. 저장하지 않고 다른 화면으로 이동할까요?',
        );
        return () => {
            registerUnsavedGuard(false);
        };
    }, [isComposeGuardActive, registerUnsavedGuard]);

    useEffect(() => {
        if (!isComposeGuardActive) return;
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isComposeGuardActive]);

    if (!authLoading && !isAuthenticated) {
        return (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 px-6 text-center shadow-sm">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 mb-4">
                    <AlertCircle className="h-7 w-7" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">로그인이 필요한 서비스입니다</h2>
                <p className="mt-1 text-sm text-slate-500 max-w-sm">
                    메일을 작성하고 발송하시려면 먼저 계정으로 로그인해 주세요.
                </p>
                <Link
                    href="/login"
                    className="mt-6 flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-sky-700 transition"
                >
                    <LogIn className="h-4 w-4" />
                    <span>로그인 페이지로 이동</span>
                </Link>
            </div>
        );
    }

    return (
        <div className="flex-1 flex flex-col min-h-0 bg-white overflow-hidden">
            {/* 편지 발송 및 첨부파일 업로드 로딩 오버레이 */}
            {sending && (
                <div
                    role="alertdialog"
                    aria-busy="true"
                    aria-modal="true"
                    className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
                >
                    <div className="relative w-full max-w-md rounded-2xl bg-white p-6 sm:p-8 shadow-2xl border border-slate-100 flex flex-col items-center text-center space-y-5">
                        {/* 상단 애니메이션 아이콘 */}
                        <div className="relative flex items-center justify-center">
                            {sendingStep === 'success' ? (
                                <div className="h-20 w-20 rounded-full bg-emerald-50 flex items-center justify-center animate-in zoom-in-75 duration-300">
                                    <CheckCircle2 className="h-10 w-10 text-emerald-600" />
                                </div>
                            ) : (
                                <>
                                    <div className="h-20 w-20 rounded-full bg-sky-50 flex items-center justify-center">
                                        {attachments.length > 0 ? (
                                            <Upload className="h-9 w-9 text-sky-600 animate-bounce" />
                                        ) : (
                                            <Send className="h-9 w-9 text-sky-600 animate-pulse" />
                                        )}
                                    </div>
                                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                        <Loader2 className="h-24 w-24 text-sky-500 animate-spin opacity-30" />
                                    </div>
                                </>
                            )}
                        </div>

                        {/* 메시지 영역 */}
                        <div className="space-y-2">
                            <h3 className="text-lg font-bold text-slate-900">
                                {sendingStatusMessage}
                            </h3>
                            {sendingStep === 'sending' && attachments.length > 0 ? (
                                <div className="space-y-1.5">
                                    <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700 border border-sky-100">
                                        <span>첨부파일 {attachments.length}개</span>
                                        <span className="text-sky-400">·</span>
                                        <span>{formatFileSize(totalAttachmentBytes)}</span>
                                    </div>
                                    <p className="text-xs text-slate-500">
                                        {sendingDetailMessage}
                                    </p>
                                    <p className="text-[11px] text-slate-400">
                                        네트워크 및 파일 용량에 따라 시간이 걸릴 수 있습니다.
                                    </p>
                                </div>
                            ) : (
                                <p className="text-xs text-slate-500">
                                    {sendingDetailMessage}
                                </p>
                            )}
                        </div>

                        {/* 진행 프로그레스 바 */}
                        <div className="w-full space-y-2.5 pt-1">
                            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                                <div
                                    className={`h-full rounded-full w-full transition-all duration-500 ${
                                        sendingStep === 'success'
                                            ? 'bg-emerald-500'
                                            : 'bg-gradient-to-r from-sky-500 via-indigo-500 to-sky-500 animate-pulse'
                                    }`}
                                />
                            </div>
                            <p
                                className={`text-[11px] font-medium rounded-lg py-1.5 px-3 border transition-colors ${
                                    sendingStep === 'success'
                                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                        : 'text-amber-600 bg-amber-50 border-amber-200/60'
                                }`}
                            >
                                {sendingStep === 'success'
                                    ? isPopupMode
                                        ? popupCloseBlocked
                                            ? '브라우저 정책으로 창이 자동으로 닫히지 않았습니다. 아래 버튼을 눌러 창을 닫아 주세요.'
                                            : '새창을 안전하게 닫고 있습니다. 잠시만 기다려 주세요.'
                                        : '화면을 안전하게 이동하고 있습니다. 잠시만 기다려 주세요.'
                                    : '메일 전송이 완료될 때까지 브라우저 창을 닫거나 새로고침하지 마세요.'}
                            </p>
                            {sendingStep === 'success' && isPopupMode && popupCloseBlocked && (
                                <button
                                    type="button"
                                    onClick={() => window.close()}
                                    className="w-full rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0077ed] transition"
                                >
                                    창 닫기
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* iCloud Style Slim Header Toolbar */}
            <div className="h-12 shrink-0 px-4 sm:px-6 border-b border-black/[0.06] flex items-center justify-between gap-2 bg-white/95 backdrop-blur-md">
                <div className="flex items-center gap-2.5 min-w-0">
                    {isPopupMode ? (
                        <button
                            type="button"
                            onClick={handleClosePopup}
                            className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                            title="창 닫기"
                            aria-label="창 닫기"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => router.back()}
                            className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                            title="뒤로 가기"
                        >
                            <ArrowLeft className="h-4 w-4" />
                        </button>
                    )}
                    <div className="flex items-baseline gap-2.5 min-w-0">
                        <h1 className="text-[15px] font-semibold tracking-tight text-[#1d1d1f] shrink-0">
                            새 메일
                        </h1>
                        <span className="hidden sm:inline text-[12px] text-[#86868b] truncate">
                            보내는 사람: <span className="font-medium text-[#1d1d1f]">{user?.name}</span> ({user?.email})
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                    {!isPopupMode && (
                        <button
                            type="button"
                            onClick={handlePopoutToNewWindow}
                            disabled={sending || savingDraft}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
                            title="새창으로 전환"
                        >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">새창</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setDesktopAddressBookOpen((prev) => !prev)}
                        className={`hidden lg:inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                            desktopAddressBookOpen
                                ? 'bg-[#007aff]/12 text-[#0071e3]'
                                : 'text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]'
                        }`}
                        title={desktopAddressBookOpen ? '주소록 패널 숨기기' : '주소록 패널 열기'}
                    >
                        <BookUser className="h-3.5 w-3.5" />
                        <span>주소록</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setMobileAddressBookOpen(true)}
                        className="inline-flex lg:hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                    >
                        <BookUser className="h-3.5 w-3.5 text-[#0071e3]" />
                        <span>주소록</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleSaveDraft}
                        disabled={savingDraft || sending}
                        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
                    >
                        {savingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        <span>임시저장</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleSend}
                        disabled={sending || savingDraft || isSendBlockedByQuota}
                        title={quotaBlockMessage || undefined}
                        className="flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-50 transition"
                    >
                        {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        <span>보내기</span>
                    </button>
                </div>
            </div>

            {/* 사서함 용량 부족 경고 배너 */}
            {quotaBlockMessage && (
                <div className="flex items-center gap-2 rounded-xl p-3.5 text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200">
                    <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>{quotaBlockMessage}</span>
                </div>
            )}

            {/* 상태 알림 배너 */}
            {statusMessage && (
                <div
                    className={`flex items-center justify-between rounded-xl p-3.5 text-xs font-medium ${statusMessage.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                >
                    <div className="flex items-center gap-2">
                        {statusMessage.type === 'success' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : (
                            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
                        )}
                        <span>{statusMessage.text}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setStatusMessage(null)}
                        className="rounded p-0.5 hover:bg-black/5"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}

            {loadingInitial && (
                <div className="flex items-center justify-center py-6 text-xs text-slate-500 gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                    <span>기존 메일 데이터를 불러오는 중...</span>
                </div>
            )}

            {/* Main Content: 2-column iCloud layout (Compose Canvas + Address Book Pane) */}
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
                {/* Main Mail Form Canvas */}
                <div className="flex-1 min-w-0 w-full h-full overflow-y-auto bg-white p-5 sm:p-6 space-y-5">
                {/* Card 1: 수신자 및 제목 */}
                <div className="relative z-20 rounded-2xl bg-white border border-black/[0.08]">
                    <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
                        수신자 및 제목
                    </div>
                    <div className="divide-y divide-black/[0.05] text-[13px]">
                        {/* TO */}
                        <RecipientInput
                            label="받는사람"
                            fieldType="to"
                            recipients={to}
                            onChange={handleToChange}
                            onDropRecipient={moveRecipient}
                            placeholder="수신자 이메일 주소 입력 후 Enter"
                            rightAction={toRightAction}
                        />

                        {/* CC */}
                        {showCc && (
                            <RecipientInput
                                label="참조 (Cc)"
                                fieldType="cc"
                                recipients={cc}
                                onChange={handleCcChange}
                                onDropRecipient={moveRecipient}
                                placeholder="참조 이메일 주소 입력 후 Enter"
                                rightAction={ccRightAction}
                            />
                        )}

                        {/* BCC */}
                        {showBcc && (
                            <RecipientInput
                                label="숨은참조"
                                fieldType="bcc"
                                recipients={bcc}
                                onChange={handleBccChange}
                                onDropRecipient={moveRecipient}
                                placeholder="숨은참조 이메일 주소 입력 후 Enter"
                                rightAction={bccRightAction}
                            />
                        )}

                        {/* SUBJECT */}
                        <div className="px-4 py-2.5 flex items-center gap-3">
                            <label className="w-20 text-xs text-[#86868b] shrink-0">
                                제목
                            </label>
                            <input
                                type="text"
                                value={subject}
                                onChange={(e) => {
                                    setSubject(e.target.value);
                                    setHasUserEdited(true);
                                }}
                                placeholder="메일 제목을 입력하세요"
                                data-testid="compose-subject-input"
                                className="flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                            />
                            <button
                                type="button"
                                onClick={() => setIsImportant(!isImportant)}
                                aria-pressed={isImportant}
                                aria-label="중요 메일로 발송"
                                title="중요 메일로 발송"
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition shrink-0 ${
                                    isImportant
                                        ? 'bg-[#ff9500]/12 border-[#ff9500]/30 text-[#b25000]'
                                        : 'bg-[#f5f5f7] border-black/[0.06] text-[#6e6e73] hover:bg-black/[0.05]'
                                }`}
                            >
                                <Star
                                    className={`h-3.5 w-3.5 ${
                                        isImportant ? 'fill-[#ff9500] text-[#ff9500]' : 'text-[#86868b]'
                                    }`}
                                />
                                <span>중요</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Card 2: 보안 메일 설정 섹션 */}
                <div
                    className={`rounded-2xl border overflow-hidden transition-all ${
                        isSecure
                            ? 'border-[#0071e3]/30 bg-[#007aff]/[0.03]'
                            : 'border-black/[0.08] bg-white'
                    }`}
                >
                    <div
                        className={`px-4 py-2.5 border-b flex items-center justify-between gap-2 ${
                            isSecure
                                ? 'bg-[#007aff]/[0.06] border-[#0071e3]/15'
                                : 'bg-black/[0.02] border-black/[0.06]'
                        }`}
                    >
                        <span className="text-[11px] font-semibold text-[#6e6e73]">보안 메일 설정</span>
                        {isSecure && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#0071e3]/12 px-2 py-0.5 text-[11px] font-semibold text-[#0071e3]">
                                <Lock className="h-3 w-3" />
                                <span>암호화 보호 활성</span>
                            </span>
                        )}
                    </div>
                    <div className="px-4 py-3">
                        <ToggleSwitch
                            checked={isSecure}
                            onChange={(checked) => {
                                setIsSecure(checked);
                                if (!checked) {
                                    setSecurityPassword('');
                                    setSecurityPasswordConfirm('');
                                }
                            }}
                            size="sm"
                            color="sky"
                            label={
                                <span className="inline-flex items-center gap-1.5">
                                    <ShieldCheck className={`h-4 w-4 ${isSecure ? 'text-[#0071e3]' : 'text-[#86868b]'}`} />
                                    <span className={`text-xs font-semibold ${isSecure ? 'text-[#1d1d1f]' : 'text-[#6e6e73]'}`}>
                                        보안 메일로 발송 (본문 PDF 암호화 및 첨부파일 암호화 압축)
                                    </span>
                                </span>
                            }
                        />
                    </div>

                    {isSecure && (
                        <div className="px-4 pb-4 pt-3 border-t border-[#0071e3]/15 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                        열람 비밀번호 <span className="text-rose-500">* (최소 4자)</span>
                                    </label>
                                    <div className="relative">
                                        <input
                                            type={showPassword ? 'text' : 'password'}
                                            value={securityPassword}
                                            onChange={(e) => setSecurityPassword(e.target.value)}
                                            placeholder="수신자가 입력할 비밀번호"
                                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 pr-9"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                            tabIndex={-1}
                                            title={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                                        >
                                            {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                        </button>
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                        비밀번호 확인 <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type={showPassword ? 'text' : 'password'}
                                        value={securityPasswordConfirm}
                                        onChange={(e) => setSecurityPasswordConfirm(e.target.value)}
                                        placeholder="비밀번호 재입력"
                                        className={`w-full rounded-lg border bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 ${
                                            securityPasswordConfirm && securityPassword !== securityPasswordConfirm
                                                ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500'
                                                : 'border-slate-300 focus:border-sky-500 focus:ring-sky-500'
                                        }`}
                                    />
                                    {securityPasswordConfirm && securityPassword !== securityPasswordConfirm && (
                                        <p className="mt-1 text-[11px] text-rose-600 font-medium">비밀번호가 일치하지 않습니다.</p>
                                    )}
                                </div>
                            </div>

                            <div className="rounded-lg bg-sky-100/70 p-2.5 text-[11px] text-sky-900 leading-relaxed flex items-start gap-2">
                                <span className="text-sky-600 font-bold shrink-0">ℹ️</span>
                                <span>
                                    <strong>안내:</strong> 발송 시 메일 본문은 설정한 암호로 보호된 <strong>[보안메일_본문.pdf]</strong>로 자동 변환되어 첨부되며, 기존 첨부파일은 동일한 암호가 걸린 <strong>[보안메일_첨부파일.zip]</strong>으로 묶여 첨부됩니다. 메일 본문에는 이미지와 함께 열람 안내 문구가 수신자에게 전송됩니다. 수신자는 아웃룩(Outlook) 등 메일 프로그램에서 해당 암호를 입력해야 열람할 수 있습니다.
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                {/* AI Compose Bar */}
                <MailComposeAiBar
                    subject={subject}
                    bodyText={bodyText}
                    bodyHtml={bodyHtml}
                    signatureHtml={signatureHtml}
                    composeMode={composeMode}
                    onLoadingChange={setAiGenerating}
                    onApply={(res) => {
                        if (res.subject && !subject.trim()) {
                            setSubject(res.subject);
                        }
                        setBodyHtml(res.bodyHtml);
                        setBodyText(res.bodyText);
                        setHasUserEdited(true);
                    }}
                />

                {/* Card 3: 메일 본문 */}
                <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden transition-all focus-within:border-[#0071e3] focus-within:ring-2 focus-within:ring-[#0071e3]/15">
                    <div className="flex items-center justify-between px-4 py-2 bg-black/[0.02] border-b border-black/[0.06]">
                        <span className="text-[11px] font-semibold text-[#6e6e73]">본문</span>
                        <button
                            type="button"
                            onClick={() => setToolbarCollapsed((prev) => !prev)}
                            aria-expanded={!toolbarCollapsed}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
                        >
                            <span>{toolbarCollapsed ? '서식 도구 펼치기' : '서식 도구 접기'}</span>
                            {toolbarCollapsed ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                                <ChevronUp className="h-3.5 w-3.5" />
                            )}
                        </button>
                    </div>
                    <div
                        className="relative"
                        onKeyDownCapture={() => {
                            bodyUserInteractedRef.current = true;
                        }}
                        onPasteCapture={() => {
                            bodyUserInteractedRef.current = true;
                        }}
                        onPointerDownCapture={() => {
                            bodyUserInteractedRef.current = true;
                        }}
                    >
                        {aiGenerating && (
                            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-white/75 backdrop-blur-[2px]">
                                <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0071e3]/20 border-t-[#0071e3]" />
                                <p className="text-xs font-semibold text-[#0071e3]">
                                    AI가 메일 본문을 작성하고 있습니다...
                                </p>
                            </div>
                        )}
                        <MailEditor
                            value={bodyHtml}
                            onChange={handleBodyChange}
                            placeholder="메일 본문을 자유롭게 작성하세요..."
                            minHeight="480px"
                            toolbarCollapsed={toolbarCollapsed}
                            borderless
                        />
                    </div>
                </div>

                {/* Card 4: 첨부파일 */}
                <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
                    <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                        첨부파일
                    </div>
                    <div className="p-3">
                        <AttachmentUploader
                            attachments={attachments}
                            onChange={(next) => {
                                setAttachments(next);
                                setHasUserEdited(true);
                            }}
                            driveAttachments={driveAttachments}
                            onDriveAttachmentsChange={(next) => {
                                setDriveAttachments(next);
                                setHasUserEdited(true);
                            }}
                            onOpenDrivePicker={() => setDrivePickerOpen(true)}
                        />
                    </div>
                </div>

                <DriveFilePickerModal
                    isOpen={drivePickerOpen}
                    onClose={() => setDrivePickerOpen(false)}
                    existingItemIds={driveAttachments.map((d) => d.itemId)}
                    onConfirm={(selected) => {
                        setDriveAttachments((prev) => {
                            const existing = new Set(prev.map((p) => p.itemId));
                            const additions = selected.filter((s) => !existing.has(s.itemId));
                            return additions.length > 0 ? [...prev, ...additions] : prev;
                        });
                        setHasUserEdited(true);
                    }}
                />

                {/* Footer Actions */}
                <div className="flex items-center justify-between border-t border-black/[0.06] pt-4 mt-6">
                    <button
                        type="button"
                        onClick={() => {
                            if (isPopupMode) {
                                handleClosePopup();
                                return;
                            }
                            if (!hasUserEdited || confirm('작성 중인 내용이 저장되지 않을 수 있습니다. 취소하시겠습니까?')) {
                                registerUnsavedGuard(false);
                                router.back();
                            }
                        }}
                        className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                    >
                        {isPopupMode ? '창 닫기' : '작성 취소'}
                    </button>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleSaveDraft}
                            disabled={savingDraft || sending}
                            className="flex items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-3.5 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-50 transition"
                        >
                            {savingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            <span>임시저장</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleSend}
                            disabled={sending || savingDraft || isSendBlockedByQuota}
                            title={quotaBlockMessage || undefined}
                            data-testid="compose-send-button"
                            className="flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-[#0077ed] active:scale-[0.98] disabled:opacity-50 transition"
                        >
                            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                            <span>보내기</span>
                        </button>
                    </div>
                </div>
            </div>

                {/* Desktop Right Address Book Pane */}
                {desktopAddressBookOpen && (
                    <aside className="hidden lg:flex lg:flex-col w-80 xl:w-96 shrink-0 h-full min-h-0 border-l border-black/[0.08] bg-[#f5f5f7]/40">
                        <ComposeAddressBookPanel
                            to={to}
                            cc={cc}
                            bcc={bcc}
                            onToggleRecipient={toggleRecipientFromBook}
                            onAddRecipientsBulk={addRecipientsBulkFromBook}
                            onClose={handleCloseDesktopAddressBook}
                            className="h-full border-none rounded-none shadow-none bg-transparent"
                        />
                    </aside>
                )}
            </div>

            {/* Mobile/Tablet Address Book Drawer */}
            {mobileAddressBookOpen && (
                <div
                    className="!mt-0 fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs lg:hidden"
                    onClick={handleCloseMobileAddressBook}
                >
                    <div
                        className="w-full max-w-sm h-full bg-white shadow-2xl p-4 flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <ComposeAddressBookPanel
                            to={to}
                            cc={cc}
                            bcc={bcc}
                            onToggleRecipient={toggleRecipientFromBook}
                            onAddRecipientsBulk={addRecipientsBulkFromBook}
                            onClose={handleCloseMobileAddressBook}
                            className="h-full border-none shadow-none"
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

export default function ComposeMailPage() {
    return (
        <Suspense
            fallback={
                <div className="flex items-center justify-center py-20 text-slate-400 text-xs">
                    <Loader2 className="h-6 w-6 animate-spin text-sky-600 mr-2" />
                    <span>메일 작성 화면 로딩 중...</span>
                </div>
            }
        >
            <ComposeMailContent />
        </Suspense>
    );
}
