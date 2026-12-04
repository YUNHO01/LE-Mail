'use client';

import type { LocalAttachment } from '@/components/mail/AttachmentUploader';

export interface OpenComposeWindowOptions {
  mode?: 'reply' | 'replyAll' | 'forward';
  replyId?: string;
  draftId?: string;
  to?: string;
  handoffToken?: string;
}

export interface ComposeBroadcastEvent {
  type: 'MAIL_SENT' | 'DRAFT_SAVED';
  draftId?: string;
  timestamp: number;
}

export interface ComposeHandoffPayload {
  to: string[];
  cc: string[];
  bcc: string[];
  showCc: boolean;
  showBcc: boolean;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  attachments: LocalAttachment[];
  draftId: string | null;
  mode: string | null;
  replyId: string | null;
  isImportant: boolean;
  isSecure: boolean;
  securityPassword: string;
  securityPasswordConfirm: string;
}

const COMPOSE_CHANNEL_NAME = 'lemail_compose_events';
const HANDOFF_STORAGE_PREFIX = 'lemail_compose_handoff_';
const openComposeWindows = new Map<string, Window>();

function buildComposeUrl(options: OpenComposeWindowOptions, popup: boolean): string {
  const params = new URLSearchParams();
  if (popup) {
    params.set('popup', '1');
  }
  if (options.mode) {
    params.set('mode', options.mode);
  }
  if (options.replyId) {
    params.set('replyId', options.replyId);
  }
  if (options.draftId) {
    params.set('draftId', options.draftId);
  }
  if (options.to) {
    params.set('to', options.to);
  }
  if (options.handoffToken) {
    params.set('handoff', options.handoffToken);
  }
  const query = params.toString();
  return query ? `/mail/compose?${query}` : '/mail/compose';
}

function getDeterministicWindowName(options: OpenComposeWindowOptions): {
  windowName: string;
  reusable: boolean;
} {
  if (options.draftId) {
    return {
      windowName: `lemail_compose_draft_${options.draftId}`,
      reusable: true,
    };
  }
  if (options.replyId) {
    return {
      windowName: `lemail_compose_${options.mode || 'reply'}_${options.replyId}`,
      reusable: true,
    };
  }
  return {
    windowName: `lemail_compose_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    reusable: false,
  };
}

/**
 * 메일 쓰기를 독립 팝업 새창으로 엽니다.
 * 동일한 draftId / replyId 요청은 기존 창이 열려 있을 때 해당 창으로 포커스합니다.
 */
export function openComposeWindow(options: OpenComposeWindowOptions = {}): boolean {
  if (typeof window === 'undefined') return false;

  const { windowName, reusable } = getDeterministicWindowName(options);

  if (reusable) {
    const existing = openComposeWindows.get(windowName);
    if (existing && !existing.closed) {
      existing.focus();
      return true;
    }
  }

  const url = buildComposeUrl(options, true);
  const availW = window.screen?.availWidth || 1440;
  const availH = window.screen?.availHeight || 1140;
  const width = Math.min(1250, Math.max(720, availW - 80));
  const height = Math.min(1060, Math.max(580, availH - 80));
  const left = Math.max(0, Math.round((window.screenX || 0) + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round((window.screenY || 0) + (window.outerHeight - height) / 2));

  const features = [
    `width=${width}`,
    `height=${height}`,
    `left=${left}`,
    `top=${top}`,
    'resizable=yes',
    'scrollbars=yes',
  ].join(',');

  const popup = window.open(url, windowName, features);

  if (popup && !popup.closed) {
    openComposeWindows.set(windowName, popup);
    popup.focus();
    return true;
  }

  // 팝업이 차단된 경우 일반 새 탭으로 fallback 시도
  const fallbackTab = window.open(url, '_blank');
  if (fallbackTab) {
    fallbackTab.focus();
    return true;
  }

  return false;
}

export function broadcastComposeEvent(event: Omit<ComposeBroadcastEvent, 'timestamp'>): void {
  if (typeof window === 'undefined') return;
  const payload: ComposeBroadcastEvent = {
    ...event,
    timestamp: Date.now(),
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(COMPOSE_CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
      return;
    } catch {
      // BroadcastChannel 실패 시 무시
    }
  }
}

export function subscribeComposeEvents(
  handler: (event: ComposeBroadcastEvent) => void
): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }

  const channel = new BroadcastChannel(COMPOSE_CHANNEL_NAME);
  const onMessage = (ev: MessageEvent<ComposeBroadcastEvent>) => {
    if (ev.data && (ev.data.type === 'MAIL_SENT' || ev.data.type === 'DRAFT_SAVED')) {
      handler(ev.data);
    }
  };
  channel.addEventListener('message', onMessage);

  return () => {
    channel.removeEventListener('message', onMessage);
    channel.close();
  };
}

export function saveComposeHandoff(payload: ComposeHandoffPayload): {
  ok: boolean;
  token?: string;
  error?: string;
} {
  if (typeof window === 'undefined') {
    return { ok: false, error: '브라우저 환경에서만 지원됩니다.' };
  }

  const token = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const key = `${HANDOFF_STORAGE_PREFIX}${token}`;
  try {
    localStorage.setItem(key, JSON.stringify(payload));
    return { ok: true, token };
  } catch {
    return {
      ok: false,
      error: '첨부파일 용량이 커서 작성 중인 내용을 새창으로 바로 이관할 수 없습니다.',
    };
  }
}

export function consumeComposeHandoff(token: string): ComposeHandoffPayload | null {
  if (typeof window === 'undefined' || !token) return null;
  const key = `${HANDOFF_STORAGE_PREFIX}${token}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    localStorage.removeItem(key);
    return JSON.parse(raw) as ComposeHandoffPayload;
  } catch {
    return null;
  }
}
