#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadConfig } from './config.js';
import { LemailApiClient, McpScope } from './api-client.js';
import { loadBundledDeskSkill, runInstallSkillCli } from './skill-installer.js';

function inferContentType(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    '.md': 'text/markdown; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  return map[ext] || 'application/octet-stream';
}

const MAX_MAIL_BODY_CHARS = 10000;
const MAX_INLINE_ATTACHMENT_BYTES = 5 * 1024 * 1024;

function isTextLikeAttachment(contentType: string, fileName: string): boolean {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/x-javascript' ||
    mime === 'application/yaml' ||
    mime === 'application/x-yaml' ||
    mime === 'application/toml' ||
    mime === 'application/sql' ||
    mime === 'application/x-sh' ||
    mime.endsWith('+json') ||
    mime.endsWith('+xml')
  ) {
    return true;
  }
  const ext = path.extname(fileName).toLowerCase();
  return [
    '.md',
    '.markdown',
    '.txt',
    '.json',
    '.csv',
    '.tsv',
    '.xml',
    '.yaml',
    '.yml',
    '.html',
    '.htm',
    '.css',
    '.js',
    '.ts',
    '.tsx',
    '.jsx',
    '.sql',
    '.log',
    '.ini',
    '.conf',
    '.env',
    '.toml',
    '.sh',
    '.py',
    '.rs',
    '.go',
    '.java',
  ].includes(ext);
}

function jsonResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function scopeDenied(scope: McpScope) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: `권한 부족: 이 도구를 실행하려면 '${scope}' 스코프가 필요합니다.`,
      },
    ],
  };
}

function sanitizeMailBody(textBody?: string | null, htmlBody?: string | null) {
  let raw = (textBody || '').trim();
  if (!raw && htmlBody) {
    raw = htmlBody
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  if (raw.length > MAX_MAIL_BODY_CHARS) {
    return {
      text: `${raw.slice(0, MAX_MAIL_BODY_CHARS)}\n\n... [본문이 길어 ${MAX_MAIL_BODY_CHARS}자에서 잘렸습니다]`,
      truncated: true,
    };
  }
  return { text: raw, truncated: false };
}

function getTodayRangeIso() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  return { start: start.toISOString(), end: end.toISOString() };
}

async function main() {
  const config = loadConfig();
  const api = new LemailApiClient(config);

  const server = new McpServer({
    name: config.serverName,
    version: config.serverVersion,
  });

  // 도구·리소스·프롬프트 1회 호출당 단일 X-MCP-Invocation-Id를 자동 전파하여
  // 내부 다중 REST API 호출이 1건의 MCP 호출로 정확히 집계되도록 래핑합니다.
  const wrapRegistration = <K extends 'registerTool' | 'registerResource' | 'registerPrompt'>(
    method: K,
  ) => {
    const original = (server[method] as (...args: any[]) => any).bind(server);
    (server as any)[method] = (...args: any[]) => {
      if (args.length > 0 && typeof args[args.length - 1] === 'function') {
        const handler = args[args.length - 1];
        args[args.length - 1] = (...handlerArgs: any[]) =>
          api.runWithInvocation(() => handler(...handlerArgs));
      }
      return original(...args);
    };
  };
  wrapRegistration('registerTool');
  wrapRegistration('registerResource');
  wrapRegistration('registerPrompt');

  // ==========================================
  // 1. Resources
  // ==========================================
  server.registerResource(
    'user_profile',
    'lemail://user/profile',
    {
      title: '내 계정 프로필 및 사서함 정보',
      description: '로그인한 사용자의 기본 정보 및 사서함 용량 정보',
      mimeType: 'application/json',
    },
    async (uri) => {
      const profile = await api.request('GET', '/auth/profile');
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(profile, null, 2) }],
      };
    },
  );

  server.registerResource(
    'mail_folders',
    'lemail://mail/folders',
    {
      title: '내 메일함(폴더) 목록',
      description: '시스템 및 사용자 정의 메일함 목록과 미읽음 건수',
      mimeType: 'application/json',
    },
    async (uri) => {
      const folders = await api.request('GET', '/mail-folders');
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(folders, null, 2) }],
      };
    },
  );

  server.registerResource(
    'inbox_recent',
    'lemail://mail/inbox/recent',
    {
      title: '최근 받은편지함 메일 목록',
      description: '최근 메일 15건 요약 목록',
      mimeType: 'application/json',
    },
    async (uri) => {
      const mails = await api.request('GET', '/mails?page=1&limit=15');
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(mails, null, 2) }],
      };
    },
  );

  server.registerResource(
    'desk_workflow_skill',
    'lemail://desk/workflow-skill',
    {
      title: 'LEMail Desk 제품 개발 자동화 워크플로우 스킬',
      description: '제품 기획·일괄등록 및 구현대기 레인 순차구현 표준 절차(SKILL.md)',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: loadBundledDeskSkill('desk-product-dev') }],
      };
    },
  );

  server.registerResource(
    'desk_ops_workflow_skill',
    'lemail://desk/ops-workflow-skill',
    {
      title: 'LEMail Desk 일반 기업·비개발 프로젝트 워크플로우 스킬',
      description: '기획·행사·TF·경영지원 WBS 등록 및 초안대기 레인 순차처리 표준 절차(SKILL.md)',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: loadBundledDeskSkill('desk-ops-project') }],
      };
    },
  );

  server.registerResource(
    'desk_meeting_workflow_skill',
    'lemail://desk/meeting-workflow-skill',
    {
      title: 'LEMail Desk 회의록 분석 및 미완료 팔로업 워크플로우 스킬',
      description: '회의록·녹취록 분석, 액션아이템 누적 등록 및 후속대기 팔로업 메일 초안 작성 표준 절차(SKILL.md)',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: loadBundledDeskSkill('desk-ops-meeting') }],
      };
    },
  );

  server.registerResource(
    'desk_rfp_workflow_skill',
    'lemail://desk/rfp-workflow-skill',
    {
      title: 'LEMail Desk RFP 제안 준비 및 수주 후 프로젝트 전환 워크플로우 스킬',
      description: '제안요청서(RFP) 분석, Fit-Gap·조견표·제안서 초안 작성 및 수주 후 PM/개발 전환 표준 절차(SKILL.md)',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: loadBundledDeskSkill('desk-rfp-proposal') }],
      };
    },
  );

  server.registerResource(
    'calendar_today',
    'lemail://calendar/today',
    {
      title: '오늘의 캘린더 일정',
      description: '오늘 날짜 기준 일정 목록',
      mimeType: 'application/json',
    },
    async (uri) => {
      const { start, end } = getTodayRangeIso();
      const events = await api.request(
        'GET',
        `/calendar/events?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
      );
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(events, null, 2) }],
      };
    },
  );

  // ==========================================
  // 2. Read Tools (mcp:read)
  // ==========================================
  server.registerTool(
    'get_my_profile',
    {
      description: '로그인한 사용자 본인의 계정 정보 및 사서함 기본 정보를 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.request('GET', '/auth/profile'));
    },
  );

  server.registerTool(
    'list_folders',
    {
      description: '내 메일함(폴더) 목록과 미읽음 건수를 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.request('GET', '/mail-folders'));
    },
  );

  server.registerTool(
    'list_mails',
    {
      description: '폴더별 또는 전체 사서함의 메일 목록을 페이지네이션으로 조회합니다.',
      inputSchema: {
        folderId: z.string().optional().describe('조회할 메일함 ID'),
        page: z.number().int().min(1).default(1).describe('페이지 번호'),
        limit: z.number().int().min(1).max(50).default(20).describe('페이지당 건수'),
      },
    },
    async ({ folderId, page, limit }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (folderId) params.set('folderId', folderId);
      return jsonResult(await api.request('GET', `/mails?${params.toString()}`));
    },
  );

  server.registerTool(
    'search_mails',
    {
      description: '키워드로 내 메일을 검색합니다.',
      inputSchema: {
        search: z.string().min(1).describe('검색 키워드'),
        folderId: z.string().optional().describe('폴더 ID 제한'),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(50).default(20),
      },
    },
    async ({ search, folderId, page, limit }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const params = new URLSearchParams({
        search,
        page: String(page),
        limit: String(limit),
      });
      if (folderId) params.set('folderId', folderId);
      return jsonResult(await api.request('GET', `/mails?${params.toString()}`));
    },
  );

  server.registerTool(
    'get_mail_detail',
    {
      description: '메일 ID로 정제된 본문, 수신자, 첨부파일 메타데이터를 조회합니다.',
      inputSchema: {
        messageId: z.string().min(1).describe('메일 ID'),
        folderId: z.string().optional().describe('폴더 ID'),
      },
    },
    async ({ messageId, folderId }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const qs = folderId ? `?folderId=${encodeURIComponent(folderId)}` : '';
      const detail = await api.request('GET', `/mails/${encodeURIComponent(messageId)}${qs}`);
      const sanitized = sanitizeMailBody(detail.body?.text, detail.body?.html);
      return jsonResult({
        id: detail.id,
        subject: detail.subject,
        sender: detail.sender,
        direction: detail.direction,
        status: detail.status,
        isRead: detail.isRead,
        isStarred: detail.isStarred,
        folderId: detail.folderId,
        createdAt: detail.createdAt,
        recipients: detail.recipients,
        bodyText: sanitized.text,
        bodyTruncated: sanitized.truncated,
        attachments: (detail.attachments || []).map((att: any) => ({
          id: att.id,
          filename: att.filename,
          contentType: att.contentType,
          sizeBytes: att.sizeBytes,
        })),
      });
    },
  );

  server.registerTool(
    'search_contacts',
    {
      description: '개인 주소록 및 사내 조직도에서 연락처를 검색합니다.',
      inputSchema: {
        keyword: z.string().min(1).describe('검색 키워드'),
      },
    },
    async ({ keyword }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const [personalContacts, quickSearchMatches] = await Promise.all([
        api.request('GET', `/contacts?search=${encodeURIComponent(keyword)}&page=1&limit=20`),
        api.request('GET', `/contacts/search?q=${encodeURIComponent(keyword)}`),
      ]);
      return jsonResult({ personalContacts, quickSearchMatches });
    },
  );

  server.registerTool(
    'list_company_users',
    {
      description: '사내 임직원 주소록 목록을 조회합니다.',
      inputSchema: {
        departmentId: z.string().optional().describe('부서 ID 필터'),
      },
    },
    async ({ departmentId }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const qs = departmentId ? `?departmentId=${encodeURIComponent(departmentId)}` : '';
      return jsonResult(await api.request('GET', `/contacts/company-users${qs}`));
    },
  );

  server.registerTool(
    'list_calendars',
    {
      description: '내 캘린더 및 공유 캘린더 목록을 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.request('GET', '/calendar/calendars'));
    },
  );

  server.registerTool(
    'list_events',
    {
      description: '기간 및 검색어로 캘린더 일정을 조회합니다.',
      inputSchema: {
        start: z.string().optional(),
        end: z.string().optional(),
        calendarIds: z.string().optional(),
        search: z.string().optional(),
      },
    },
    async ({ start, end, calendarIds, search }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const today = getTodayRangeIso();
      const params = new URLSearchParams({
        start: start || today.start,
        end: end || today.end,
      });
      if (calendarIds) params.set('calendarIds', calendarIds);
      if (search) params.set('search', search);
      return jsonResult(await api.request('GET', `/calendar/events?${params.toString()}`));
    },
  );

  // ==========================================
  // 3. Write Tools (mcp:write)
  // ==========================================
  server.registerTool(
    'mark_mail_read',
    {
      description: '메일의 읽음/안읽음 상태를 변경합니다.',
      inputSchema: {
        messageId: z.string().min(1),
        isRead: z.boolean(),
        folderId: z.string().optional(),
      },
    },
    async ({ messageId, isRead, folderId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('PATCH', `/mails/${encodeURIComponent(messageId)}/read`, {
          isRead,
          folderId,
        }),
      );
    },
  );

  server.registerTool(
    'toggle_mail_star',
    {
      description: '메일 중요(별표) 표시를 설정/해제합니다.',
      inputSchema: {
        messageId: z.string().min(1),
        isStarred: z.boolean(),
        folderId: z.string().optional(),
      },
    },
    async ({ messageId, isStarred, folderId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('PATCH', `/mails/${encodeURIComponent(messageId)}/star`, {
          isStarred,
          folderId,
        }),
      );
    },
  );

  server.registerTool(
    'move_mail',
    {
      description: '메일을 지정한 폴더로 이동합니다.',
      inputSchema: {
        messageId: z.string().min(1),
        targetFolderId: z.string().min(1),
      },
    },
    async ({ messageId, targetFolderId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('PATCH', `/mails/${encodeURIComponent(messageId)}/move`, {
          targetFolderId,
        }),
      );
    },
  );

  server.registerTool(
    'delete_mail',
    {
      description: '메일을 휴지통으로 이동합니다. (영구 삭제 불가)',
      inputSchema: {
        messageId: z.string().min(1),
      },
    },
    async ({ messageId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      const folders = (await api.request('GET', '/mail-folders')) as Array<{
        id: string;
        type?: string;
      }>;
      const trash = folders.find((f) => f.type === 'TRASH');
      if (!trash) {
        throw new Error('휴지통 폴더를 찾을 수 없습니다.');
      }
      return jsonResult(
        await api.request('PATCH', `/mails/${encodeURIComponent(messageId)}/move`, {
          targetFolderId: trash.id,
        }),
      );
    },
  );

  server.registerTool(
    'report_spam',
    {
      description: '수신 메일을 스팸으로 신고하고 스팸함으로 이동합니다.',
      inputSchema: {
        messageId: z.string().min(1),
      },
    },
    async ({ messageId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/mails/${encodeURIComponent(messageId)}/report-spam`),
      );
    },
  );

  server.registerTool(
    'create_draft',
    {
      description: '새 메일 또는 회신 초안을 임시보관함에 저장합니다.',
      inputSchema: {
        draftId: z.string().optional(),
        to: z.array(z.string().email()).optional(),
        cc: z.array(z.string().email()).optional(),
        bcc: z.array(z.string().email()).optional(),
        subject: z.string().optional(),
        bodyText: z.string().optional(),
        bodyHtml: z.string().optional(),
      },
    },
    async ({ draftId, to, cc, bcc, subject, bodyText, bodyHtml }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      const safeHtml =
        bodyHtml || (bodyText ? `<p>${bodyText.replace(/\n/g, '<br/>')}</p>` : '');
      return jsonResult(
        await api.request('POST', '/mails/drafts', {
          draftId,
          to,
          cc,
          bcc,
          subject,
          bodyText,
          bodyHtml: safeHtml,
        }),
      );
    },
  );

  server.registerTool(
    'send_mail',
    {
      description: '메일을 발송합니다. (직접 발송 정책 허용 시 권장, 기본은 create_draft 권장)',
      inputSchema: {
        to: z.array(z.string().email()).min(1),
        cc: z.array(z.string().email()).optional(),
        bcc: z.array(z.string().email()).optional(),
        subject: z.string().min(1),
        bodyText: z.string().optional(),
        bodyHtml: z.string().optional(),
      },
    },
    async ({ to, cc, bcc, subject, bodyText, bodyHtml }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      const safeHtml =
        bodyHtml || (bodyText ? `<p>${bodyText.replace(/\n/g, '<br/>')}</p>` : '');
      return jsonResult(
        await api.request('POST', '/mails/send', {
          to,
          cc,
          bcc,
          subject,
          bodyText,
          bodyHtml: safeHtml,
        }),
      );
    },
  );

  server.registerTool(
    'send_web_push',
    {
      description:
        '지정한 사내 사용자(단일 또는 다중)에게 Web Push 알림을 전송합니다. userIds, emails, names 또는 recipients 중 최소 1개 이상을 지정해야 합니다.',
      inputSchema: {
        userIds: z.array(z.string()).optional(),
        emails: z.array(z.string().email()).optional(),
        names: z.array(z.string()).optional(),
        recipients: z.array(z.string()).optional(),
        title: z.string().min(1),
        body: z.string().optional(),
        message: z.string().optional(),
        url: z.string().optional(),
        icon: z.string().optional(),
        badge: z.string().optional(),
        tag: z.string().optional(),
      },
    },
    async ({ userIds, emails, names, recipients, title, body, message, url, icon, badge, tag }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', '/push/send', {
          targetUserIds: userIds,
          targetEmails: emails,
          targetNames: names,
          recipients,
          title,
          body: body ?? message ?? '',
          url,
          icon,
          badge,
          tag,
        }),
      );
    },
  );

  server.registerTool(
    'create_folder',
    {
      description: '사용자 정의 메일함(폴더)을 생성합니다.',
      inputSchema: {
        name: z.string().min(1).max(100),
        parentId: z.string().optional(),
      },
    },
    async ({ name, parentId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.request('POST', '/mail-folders', { name, parentId }));
    },
  );

  server.registerTool(
    'create_contact',
    {
      description: '개인 주소록에 새 연락처를 등록합니다.',
      inputSchema: {
        name: z.string().min(1),
        email: z.string().email().optional(),
        phone: z.string().optional(),
        company: z.string().optional(),
        department: z.string().optional(),
        position: z.string().optional(),
        memo: z.string().optional(),
      },
    },
    async (dto) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.request('POST', '/contacts', dto));
    },
  );

  server.registerTool(
    'create_event',
    {
      description: '캘린더에 새 일정을 등록합니다.',
      inputSchema: {
        calendarId: z.string().optional(),
        title: z.string().min(1),
        description: z.string().optional(),
        location: z.string().optional(),
        startAt: z.string(),
        endAt: z.string(),
        isAllDay: z.boolean().optional(),
      },
    },
    async (dto) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.request('POST', '/calendar/events', dto));
    },
  );

  server.registerTool(
    'update_event',
    {
      description: '기존 캘린더 일정을 수정합니다.',
      inputSchema: {
        eventId: z.string().min(1),
        title: z.string().optional(),
        description: z.string().optional(),
        location: z.string().optional(),
        startAt: z.string().optional(),
        endAt: z.string().optional(),
        isAllDay: z.boolean().optional(),
      },
    },
    async ({ eventId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('PATCH', `/calendar/events/${encodeURIComponent(eventId)}`, dto),
      );
    },
  );

  // ==========================================
  // 3.5. Desk (Kanban / Product Dev Automation) Tools
  // ==========================================
  server.registerTool(
    'desk_list_projects',
    {
      description: '업무 데스크(Desk) 칸반 프로젝트 목록을 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.request('GET', '/desk/projects'));
    },
  );

  server.registerTool(
    'desk_get_project_context',
    {
      description: '지정한 Desk 프로젝트의 기본 정보와 레인·업무유형·사이클·모듈·라벨 메타데이터를 한 번에 조회합니다.',
      inputSchema: {
        projectId: z.string().min(1).describe('Desk 프로젝트 ID'),
      },
    },
    async ({ projectId }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const pid = encodeURIComponent(projectId);
      const [project, lanes, taskKinds, cycles, modules, labels] = await Promise.all([
        api.request('GET', `/desk/projects/${pid}`),
        api.request('GET', `/desk/projects/${pid}/lanes`),
        api.request('GET', `/desk/projects/${pid}/kinds`),
        api.request('GET', `/desk/projects/${pid}/cycles`),
        api.request('GET', `/desk/projects/${pid}/modules`),
        api.request('GET', `/desk/projects/${pid}/labels`),
      ]);
      return jsonResult({ project, lanes, taskKinds, cycles, modules, labels });
    },
  );

  const taskAttachmentSchema = z.object({
    filePath: z.string().optional().describe('로컬 파일 경로 (지정 시 파일명·Base64·Content-Type 자동 추출)'),
    fileName: z.string().optional().describe('첨부파일명 (filePath 미지정 시 필수)'),
    contentText: z.string().optional().describe('텍스트/마크다운 파일 본문(UTF-8)'),
    contentBase64: z.string().optional().describe('Base64 인코딩된 이미지/바이너리 본문'),
    contentType: z.string().optional().describe('MIME 타입 (생략 시 파일 확장자 기준 자동 추론)'),
  });

  type TaskAttachmentInput = z.infer<typeof taskAttachmentSchema>;

  const resolveAttachmentPayload = (
    att: TaskAttachmentInput,
  ):
    | { ok: true; data: { fileName: string; contentType: string; contentBase64: string } }
    | { ok: false; error: string } => {
    let resolvedName = att.fileName?.trim();
    let resolvedBase64 = att.contentBase64?.trim();

    if (att.filePath && att.filePath.trim()) {
      const absPath = path.resolve(att.filePath.trim());
      if (!fs.existsSync(absPath)) {
        return { ok: false, error: `파일을 찾을 수 없습니다: ${absPath}` };
      }
      const buf = fs.readFileSync(absPath);
      resolvedName = resolvedName || path.basename(absPath);
      resolvedBase64 = buf.toString('base64');
    } else if (!resolvedBase64 && att.contentText !== undefined && att.contentText !== '') {
      resolvedBase64 = Buffer.from(att.contentText, 'utf-8').toString('base64');
    }

    if (!resolvedName || !resolvedBase64) {
      return {
        ok: false,
        error: 'filePath를 지정하거나, fileName과 함께 contentText 또는 contentBase64를 전달해 주세요.',
      };
    }

    return {
      ok: true,
      data: {
        fileName: resolvedName,
        contentType: att.contentType?.trim() || inferContentType(resolvedName),
        contentBase64: resolvedBase64,
      },
    };
  };

  server.registerTool(
    'desk_bootstrap_project',
    {
      description: '제품 개발을 위한 Desk 프로젝트·6단계 레인·업무유형·사이클·모듈·라벨·업무를 단일 요청으로 일괄 생성합니다.',
      inputSchema: {
        name: z.string().min(1).describe('프로젝트 이름'),
        projectKey: z.string().optional().describe('영문 대문자 1~5자 프로젝트 키'),
        notes: z.string().optional().describe('프로젝트 개요 및 아키텍처 요약'),
        visibility: z.enum(['private', 'department', 'tenant']).optional(),
        icon: z.string().optional(),
        color: z.string().optional(),
        lanes: z
          .array(
            z.object({
              name: z.string().min(1),
              status: z.enum(['backlog', 'todo', 'doing', 'review', 'blocked', 'done']),
              sortOrder: z.number().int().optional(),
            }),
          )
          .optional()
          .describe('생략 시 AI 제품개발 표준 6단계 레인 자동 생성'),
        taskKinds: z
          .array(
            z.object({
              code: z.string().optional(),
              name: z.string().min(1),
              color: z.string().optional(),
              isDefault: z.boolean().optional(),
              sortOrder: z.number().int().optional(),
            }),
          )
          .optional(),
        cycles: z
          .array(
            z.object({
              name: z.string().min(1),
              startDate: z.string().min(1).describe('YYYY-MM-DD'),
              endDate: z.string().min(1).describe('YYYY-MM-DD'),
              sortOrder: z.number().int().optional(),
            }),
          )
          .optional(),
        modules: z
          .array(
            z.object({
              name: z.string().min(1),
              description: z.string().optional(),
              sortOrder: z.number().int().optional(),
            }),
          )
          .optional(),
        labels: z
          .array(
            z.object({
              name: z.string().min(1),
              color: z.string().optional(),
              sortOrder: z.number().int().optional(),
            }),
          )
          .optional(),
        tasks: z
          .array(
            z.object({
              title: z.string().min(1),
              notes: z.string().optional(),
              laneName: z.string().optional(),
              priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
              kind: z.string().optional(),
              dueDate: z.string().optional(),
              moduleName: z.string().optional(),
              cycleName: z.string().optional(),
              labelNames: z.array(z.string()).optional(),
              sortOrder: z.number().int().optional(),
              assigneeIds: z.array(z.string()).optional().describe('담당자 ID 목록 (생략 시 호출자 본인 자동 배정)'),
              blockedByTitles: z.array(z.string()).optional().describe('선행(차단) 업무 제목 목록 — task_relations 자동 등록'),
              relatesToTitles: z.array(z.string()).optional().describe('연관 업무 제목 목록 — task_relations 자동 등록'),
              attachments: z.array(taskAttachmentSchema).optional().describe('업무 생성 시 함께 등록할 첨부파일/이미지 목록'),
            }),
          )
          .optional(),
      },
    },
    async (dto) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      const payload = { ...dto };
      if (payload.tasks && payload.tasks.length > 0) {
        const resolvedTasks = [];
        for (const task of payload.tasks) {
          if (task.attachments && task.attachments.length > 0) {
            const resolvedAtts = [];
            for (const att of task.attachments) {
              const res = resolveAttachmentPayload(att);
              if (!res.ok) {
                return { isError: true, content: [{ type: 'text' as const, text: res.error }] };
              }
              resolvedAtts.push(res.data);
            }
            resolvedTasks.push({ ...task, attachments: resolvedAtts });
          } else {
            resolvedTasks.push(task);
          }
        }
        payload.tasks = resolvedTasks;
      }
      return jsonResult(await api.request('POST', '/desk/projects/bootstrap', payload));
    },
  );

  server.registerTool(
    'desk_list_tasks',
    {
      description:
        'Desk 프로젝트 내 업무 목록을 조회합니다. 검색어(query)·담당자(assigneeId)·페이지네이션(limit/offset)·compact 모드를 지원합니다.',
      inputSchema: {
        projectId: z.string().min(1),
        laneId: z.string().optional(),
        cycleId: z.string().optional(),
        moduleId: z.string().optional(),
        status: z.string().optional(),
        archived: z.boolean().optional(),
        query: z.string().optional().describe('제목/본문 검색어'),
        assigneeId: z.string().optional().describe('담당자 사용자 ID'),
        limit: z.number().int().min(1).max(200).optional().describe('페이지 크기 (기본 50, 최대 200)'),
        offset: z.number().int().min(0).optional().describe('시작 오프셋 (기본 0)'),
        compact: z.boolean().optional().describe('true 시 본문/메타 제외한 경량 필드만 반환'),
      },
    },
    async ({ projectId, laneId, cycleId, moduleId, status, archived, query, assigneeId, limit, offset, compact }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const params = new URLSearchParams();
      if (laneId) params.set('laneId', laneId);
      if (cycleId) params.set('cycleId', cycleId);
      if (moduleId) params.set('moduleId', moduleId);
      if (status) params.set('status', status);
      if (archived !== undefined) params.set('archived', String(archived));
      if (query && query.trim()) params.set('query', query.trim());
      if (assigneeId) params.set('assigneeId', assigneeId);
      if (limit !== undefined) params.set('limit', String(limit));
      if (offset !== undefined) params.set('offset', String(offset));
      if (compact !== undefined) params.set('compact', String(compact));
      const qs = params.toString() ? `?${params.toString()}` : '';
      return jsonResult(
        await api.request('GET', `/desk/projects/${encodeURIComponent(projectId)}/tasks/paged${qs}`),
      );
    },
  );

  server.registerTool(
    'desk_get_task_detail',
    {
      description: 'Desk 업무의 본문·댓글·변경이력·첨부파일을 함께 조회합니다.',
      inputSchema: {
        projectId: z.string().min(1),
        taskId: z.string().min(1),
      },
    },
    async ({ projectId, taskId }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      let tid = encodeURIComponent(taskId);
      let relationsError: string | null = null;
      const [tasks, comments, history, attachments, relations] = await Promise.all([
        api.request('GET', `/desk/projects/${encodeURIComponent(projectId)}/tasks?archived=false`) as Promise<
          Array<Record<string, unknown>>
        >,
        api.request('GET', `/desk/tasks/${tid}/comments`),
        api.request('GET', `/desk/tasks/${tid}/history`),
        api.request('GET', `/desk/tasks/${tid}/attachments`),
        api.request('GET', `/desk/tasks/${tid}/relations`).catch((err: unknown) => {
          relationsError = err instanceof Error ? err.message : String(err);
          return {
            blocking: [],
            blockedBy: [],
            relatesTo: [],
            hasOpenBlockers: null,
            openBlockerCount: null,
            unavailable: true,
            error: relationsError,
          };
        }),
      ]);
      const task = tasks.find((t) => t.id === taskId) || null;
      return jsonResult({
        task,
        comments,
        history,
        attachments,
        relations,
        ...(relationsError ? { relationsUnavailable: true, relationsError } : {}),
      });
    },
  );

  let cachedMyUserId: string | null = null;
  const resolveMyUserId = async (): Promise<string | null> => {
    if (cachedMyUserId) return cachedMyUserId;
    try {
      const me = (await api.request('GET', '/auth/me')) as { id?: string } | null;
      if (me?.id) {
        cachedMyUserId = me.id;
        return me.id;
      }
    } catch {
      // 프로필 조회 실패 시 무시
    }
    return null;
  };

  server.registerTool(
    'desk_create_task',
    {
      description:
        'Desk 프로젝트에 새 업무를 생성합니다. assigneeIds 생략 시 호출자 본인이 자동 배정되며, kindName/moduleName/labelNames는 미존재 시 자동 생성되고, attachments를 통해 이미지/첨부파일을 함께 등록할 수 있습니다.',
      inputSchema: {
        projectId: z.string().min(1),
        title: z.string().min(1),
        laneId: z.string().optional(),
        notes: z.string().optional(),
        priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
        kind: z.string().optional(),
        kindName: z.string().optional().describe('업무유형 이름 (미존재 시 자동 생성)'),
        dueDate: z.string().optional(),
        moduleId: z.string().optional(),
        moduleName: z.string().optional().describe('모듈 이름 (미존재 시 자동 생성)'),
        cycleId: z.string().optional(),
        labelIds: z.array(z.string()).optional(),
        labelNames: z.array(z.string()).optional().describe('라벨 이름 목록 (미존재 시 자동 생성)'),
        assigneeIds: z.array(z.string()).optional().describe('담당자 ID 목록 (생략 시 호출자 본인 자동 배정)'),
        blockedByTaskIds: z.array(z.string()).optional().describe('선행(차단) 업무 ID 목록 — task_relations 자동 등록'),
        blocksTaskIds: z.array(z.string()).optional().describe('후행(차단할) 업무 ID 목록 — task_relations 자동 등록'),
        relatesToTaskIds: z.array(z.string()).optional().describe('연관 업무 ID 목록 — task_relations 자동 등록'),
        attachments: z.array(taskAttachmentSchema).optional().describe('업무 생성 시 함께 등록할 첨부파일/이미지 목록'),
      },
    },
    async ({ projectId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      const payload: Record<string, unknown> = { ...dto };
      if (!dto.assigneeIds || dto.assigneeIds.length === 0) {
        const myId = await resolveMyUserId();
        if (myId) {
          payload.assigneeIds = [myId];
        }
      }
      if (dto.attachments && dto.attachments.length > 0) {
        const resolvedAtts = [];
        for (const att of dto.attachments) {
          const res = resolveAttachmentPayload(att);
          if (!res.ok) {
            return { isError: true, content: [{ type: 'text' as const, text: res.error }] };
          }
          resolvedAtts.push(res.data);
        }
        payload.attachments = resolvedAtts;
      }
      return jsonResult(
        await api.request('POST', `/desk/projects/${encodeURIComponent(projectId)}/tasks`, payload),
      );
    },
  );

  server.registerTool(
    'desk_update_task',
    {
      description:
        'Desk 업무를 수정합니다 (레인 이동, 본문, 우선순위, 유형, 사이클/모듈/라벨, 정렬순서 등). kindName/moduleName/labelNames는 미존재 시 자동 생성되며, labelNames 단독 전달 시 기존 라벨을 유지한 채 추가되고 labelIds와 함께 전달 시 교체됩니다.',
      inputSchema: {
        taskId: z.string().min(1),
        title: z.string().optional(),
        notes: z.string().optional(),
        laneId: z.string().optional(),
        priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
        kind: z.string().optional(),
        kindName: z.string().optional().describe('업무유형 이름 (미존재 시 자동 생성)'),
        dueDate: z.string().optional(),
        moduleId: z.string().optional(),
        moduleName: z.string().optional().describe('모듈 이름 (미존재 시 자동 생성)'),
        cycleId: z.string().optional(),
        sortOrder: z.number().int().optional(),
        labelIds: z.array(z.string()).optional(),
        labelNames: z
          .array(z.string())
          .optional()
          .describe('라벨 이름 목록 (미존재 시 자동 생성, 단독 전달 시 기존 라벨 유지+추가, labelIds와 함께 전달 시 교체)'),
        assigneeIds: z.array(z.string()).optional(),
        blockedByTaskIds: z.array(z.string()).optional().describe('선행(차단) 업무 ID 목록 — task_relations 자동 등록 (DAG 검증)'),
        blocksTaskIds: z.array(z.string()).optional().describe('후행(차단할) 업무 ID 목록 — task_relations 자동 등록 (DAG 검증)'),
        relatesToTaskIds: z.array(z.string()).optional().describe('연관 업무 ID 목록 — task_relations 자동 등록'),
        ignoreBlockers: z
          .boolean()
          .optional()
          .describe('true 지정 시 미완료 선행 블로커 체크를 우회해 레인 강제 이동'),
      },
    },
    async ({ taskId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      const payload =
        dto.laneId && !dto.ignoreBlockers ? { ...dto, enforceBlockers: true } : dto;
      return jsonResult(
        await api.request('PATCH', `/desk/tasks/${encodeURIComponent(taskId)}`, payload),
      );
    },
  );

  server.registerTool(
    'desk_move_task_lane',
    {
      description:
        'Desk 업무를 지정한 레인으로 이동합니다. 미완료 선행 블로커가 있으면 doing/review/done 이동을 차단하며, ignoreBlockers=true로 우회할 수 있습니다.',
      inputSchema: {
        taskId: z.string().min(1),
        laneId: z.string().min(1),
        ignoreBlockers: z
          .boolean()
          .optional()
          .describe('true 지정 시 미완료 선행 블로커 체크를 우회해 강제 이동'),
      },
    },
    async ({ taskId, laneId, ignoreBlockers }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('PATCH', `/desk/tasks/${encodeURIComponent(taskId)}`, {
          laneId,
          ignoreBlockers: Boolean(ignoreBlockers),
          enforceBlockers: !ignoreBlockers,
        }),
      );
    },
  );

  server.registerTool(
    'desk_archive_task',
    {
      description: 'Desk 업무를 보관 처리합니다.',
      inputSchema: {
        taskId: z.string().min(1),
      },
    },
    async ({ taskId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      await api.request('POST', `/desk/tasks/${encodeURIComponent(taskId)}/archive`);
      return jsonResult({ success: true, taskId });
    },
  );

  server.registerTool(
    'desk_upload_task_attachment',
    {
      description:
        'Desk 업무에 로컬 파일(filePath), 텍스트 원문(contentText), 또는 Base64 데이터(contentBase64)를 첨부파일로 업로드합니다.',
      inputSchema: {
        taskId: z.string().min(1).describe('Desk 업무 ID'),
        filePath: z.string().optional().describe('로컬 파일 경로 (지정 시 파일명·Base64·Content-Type 자동 추출)'),
        fileName: z.string().optional().describe('첨부파일명 (filePath 미지정 시 필수)'),
        contentText: z.string().optional().describe('텍스트/마크다운 파일 본문(UTF-8). 로컬 파일 저장 없이 바로 업로드 시 사용'),
        contentBase64: z.string().optional().describe('Base64 인코딩된 파일 본문 (filePath/contentText 미지정 시 사용)'),
        contentType: z.string().optional().describe('MIME 타입 (생략 시 파일 확장자 기준 자동 추론)'),
      },
    },
    async ({ taskId, filePath, fileName, contentText, contentBase64, contentType }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');

      const resolved = resolveAttachmentPayload({
        filePath,
        fileName,
        contentText,
        contentBase64,
        contentType,
      });
      if (!resolved.ok) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: resolved.error }],
        };
      }

      return jsonResult(
        await api.request(
          'POST',
          `/desk/tasks/${encodeURIComponent(taskId)}/attachments/upload`,
          resolved.data,
        ),
      );
    },
  );

  server.registerTool(
    'desk_download_task_attachment',
    {
      description:
        'Desk 업무 첨부파일을 다운로드합니다. outputPath를 지정하면 로컬 파일로 저장하고, 생략 시 텍스트/JSON/마크다운은 UTF-8 원문(contentText), 바이너리는 Base64(contentBase64)로 반환합니다.',
      inputSchema: {
        attachmentId: z.string().min(1).describe('Desk 첨부파일 ID (desk_get_task_detail의 attachments[].id)'),
        outputPath: z
          .string()
          .optional()
          .describe('로컬 저장 경로 (파일 또는 디렉터리 경로. 지정 시 디스크에 저장하고 저장 경로·메타데이터만 반환)'),
      },
    },
    async ({ attachmentId, outputPath }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');

      const { buffer, contentType, fileName } = await api.requestBinary(
        'GET',
        `/desk/attachments/${encodeURIComponent(attachmentId)}/download`,
      );
      const resolvedFileName = fileName || attachmentId;
      const fileSize = buffer.byteLength;

      if (outputPath && outputPath.trim()) {
        const trimmed = outputPath.trim();
        const absTarget = path.resolve(trimmed);
        const isDirTarget =
          trimmed.endsWith('/') ||
          trimmed.endsWith('\\') ||
          (fs.existsSync(absTarget) && fs.statSync(absTarget).isDirectory());
        const safeName = path.basename(resolvedFileName).replace(/[\/\\:*?"<>|]/g, '_') || attachmentId;
        const finalPath = isDirTarget ? path.join(absTarget, safeName) : absTarget;
        fs.mkdirSync(path.dirname(finalPath), { recursive: true });
        fs.writeFileSync(finalPath, buffer);
        return jsonResult({
          attachmentId,
          fileName: resolvedFileName,
          contentType,
          fileSize,
          savedPath: finalPath,
        });
      }

      if (fileSize > MAX_INLINE_ATTACHMENT_BYTES) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: `첨부파일 크기(${fileSize} bytes)가 인라인 반환 한도(${MAX_INLINE_ATTACHMENT_BYTES} bytes)를 초과합니다. outputPath를 지정하여 로컬 파일로 저장해 주세요.`,
            },
          ],
        };
      }

      if (isTextLikeAttachment(contentType, resolvedFileName)) {
        return jsonResult({
          attachmentId,
          fileName: resolvedFileName,
          contentType,
          fileSize,
          encoding: 'utf-8',
          contentText: buffer.toString('utf-8'),
        });
      }

      return jsonResult({
        attachmentId,
        fileName: resolvedFileName,
        contentType,
        fileSize,
        encoding: 'base64',
        contentBase64: buffer.toString('base64'),
      });
    },
  );

  server.registerTool(
    'desk_add_task_comment',
    {
      description: 'Desk 업무에 진행 시작·구현 결과·검증 로그·실패 사유 등의 댓글을 등록합니다.',
      inputSchema: {
        taskId: z.string().min(1),
        content: z.string().min(1),
        mentions: z.array(z.string()).optional(),
      },
    },
    async ({ taskId, content, mentions }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/tasks/${encodeURIComponent(taskId)}/comments`, {
          content,
          mentions,
        }),
      );
    },
  );

  server.registerTool(
    'desk_update_task_comment',
    {
      description: 'Desk 업무에 등록된 댓글 내용을 수정합니다.',
      inputSchema: {
        taskId: z.string().min(1),
        commentId: z.string().min(1),
        content: z.string().min(1),
        mentions: z.array(z.string()).optional(),
      },
    },
    async ({ taskId, commentId, content, mentions }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request(
          'PUT',
          `/desk/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`,
          { content, mentions },
        ),
      );
    },
  );

  server.registerTool(
    'desk_delete_task_comment',
    {
      description: 'Desk 업무에 등록된 댓글을 삭제합니다.',
      inputSchema: {
        taskId: z.string().min(1),
        commentId: z.string().min(1),
      },
    },
    async ({ taskId, commentId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      await api.request(
        'DELETE',
        `/desk/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`,
      );
      return jsonResult({ success: true, taskId, commentId });
    },
  );

  server.registerTool(
    'desk_create_lane',
    {
      description: 'Desk 프로젝트에 새 레인을 추가합니다.',
      inputSchema: {
        projectId: z.string().min(1),
        name: z.string().min(1),
        status: z.enum(['backlog', 'todo', 'doing', 'review', 'blocked', 'done']),
        sortOrder: z.number().int().optional(),
      },
    },
    async ({ projectId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/projects/${encodeURIComponent(projectId)}/lanes`, dto),
      );
    },
  );

  server.registerTool(
    'desk_create_task_kind',
    {
      description: 'Desk 프로젝트에 새 업무유형을 추가합니다.',
      inputSchema: {
        projectId: z.string().min(1),
        name: z.string().min(1),
        color: z.string().optional(),
        sortOrder: z.number().int().optional(),
      },
    },
    async ({ projectId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/projects/${encodeURIComponent(projectId)}/kinds`, dto),
      );
    },
  );

  server.registerTool(
    'desk_create_cycle',
    {
      description: 'Desk 프로젝트에 새 사이클을 추가합니다.',
      inputSchema: {
        projectId: z.string().min(1),
        name: z.string().min(1),
        startDate: z.string().min(1),
        endDate: z.string().min(1),
        sortOrder: z.number().int().optional(),
      },
    },
    async ({ projectId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/projects/${encodeURIComponent(projectId)}/cycles`, dto),
      );
    },
  );

  server.registerTool(
    'desk_create_module',
    {
      description: 'Desk 프로젝트에 새 모듈을 추가합니다.',
      inputSchema: {
        projectId: z.string().min(1),
        name: z.string().min(1),
        description: z.string().optional(),
        sortOrder: z.number().int().optional(),
      },
    },
    async ({ projectId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/projects/${encodeURIComponent(projectId)}/modules`, dto),
      );
    },
  );

  server.registerTool(
    'desk_create_label',
    {
      description: 'Desk 프로젝트에 새 라벨을 추가합니다.',
      inputSchema: {
        projectId: z.string().min(1),
        name: z.string().min(1),
        color: z.string().optional(),
        sortOrder: z.number().int().optional(),
      },
    },
    async ({ projectId, ...dto }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/projects/${encodeURIComponent(projectId)}/labels`, dto),
      );
    },
  );

  server.registerTool(
    'desk_add_task_relation',
    {
      description: 'Desk 업무 간 선행/후행(blocks) 또는 연관(relates_to) 관계를 등록합니다 (DAG 순환 참조 검증 포함).',
      inputSchema: {
        taskId: z.string().min(1).describe('원본 업무 ID'),
        targetTaskId: z.string().min(1).describe('대상 업무 ID'),
        relationType: z.enum(['blocks', 'relates_to']).optional().describe('관계 유형 (기본 blocks)'),
      },
    },
    async ({ taskId, targetTaskId, relationType }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/tasks/${encodeURIComponent(taskId)}/relations`, {
          targetTaskId,
          relationType: relationType ?? 'blocks',
        }),
      );
    },
  );

  server.registerTool(
    'desk_remove_task_relation',
    {
      description: 'Desk 업무 간 선행/후행 또는 연관 관계를 삭제합니다.',
      inputSchema: {
        taskId: z.string().min(1),
        relationId: z.string().min(1),
      },
    },
    async ({ taskId, relationId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      await api.request(
        'DELETE',
        `/desk/tasks/${encodeURIComponent(taskId)}/relations/${encodeURIComponent(relationId)}`,
      );
      return jsonResult({ success: true, taskId, relationId });
    },
  );

  server.registerTool(
    'visitor_list_meta',
    {
      description: '방문관리가 활성화된 시설 그룹·시설 목록 및 내 권한(리셉션/보안) 정보를 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.request('GET', '/desk/visitors/meta'));
    },
  );

  server.registerTool(
    'visitor_list_requests',
    {
      description: '내 방문 초청 및 접견 일정 목록을 조회합니다.',
      inputSchema: {
        status: z.string().optional(),
        search: z.string().optional(),
      },
    },
    async ({ status, search }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (search) params.set('search', search);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return jsonResult(await api.request('GET', `/desk/visitors/requests${qs}`));
    },
  );

  server.registerTool(
    'visitor_create_invite',
    {
      description: '방문객 사전 초청을 등록합니다 (내 캘린더에도 자동 등록).',
      inputSchema: {
        siteId: z.string().min(1),
        zoneId: z.string().min(1),
        visitorName: z.string().min(1),
        visitorCompany: z.string().optional(),
        visitorEmail: z.string().email(),
        visitorPhone: z.string().min(1),
        purpose: z.string().min(1),
        vehicleNumber: z.string().optional(),
        plannedStartAt: z.string().min(1),
        plannedEndAt: z.string().min(1),
      },
    },
    async (dto) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.request('POST', '/desk/visitors/requests', dto));
    },
  );

  server.registerTool(
    'visitor_approve_request',
    {
      description: '배정된 방문 요청을 승인합니다.',
      inputSchema: { requestId: z.string().min(1) },
    },
    async ({ requestId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/visitors/requests/${encodeURIComponent(requestId)}/approve`),
      );
    },
  );

  server.registerTool(
    'visitor_reject_request',
    {
      description: '방문 요청을 반려합니다 (반려 사유 필수).',
      inputSchema: { requestId: z.string().min(1), reason: z.string().min(1) },
    },
    async ({ requestId, reason }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/visitors/requests/${encodeURIComponent(requestId)}/reject`, {
          reason,
        }),
      );
    },
  );

  server.registerTool(
    'visitor_cancel_request',
    {
      description: '방문 예약을 취소합니다 (취소 사유 필수).',
      inputSchema: { requestId: z.string().min(1), reason: z.string().min(1) },
    },
    async ({ requestId, reason }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(
        await api.request('POST', `/desk/visitors/requests/${encodeURIComponent(requestId)}/cancel`, {
          reason,
        }),
      );
    },
  );

  server.registerTool(
    'visitor_reception_dashboard',
    {
      description: '안내데스크 당일 방문객 현황 및 요약을 조회합니다 (리셉션 권한 필요).',
      inputSchema: {
        date: z.string().optional(),
        siteId: z.string().optional(),
        status: z.string().optional(),
        search: z.string().optional(),
      },
    },
    async ({ date, siteId, status, search }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const params = new URLSearchParams();
      if (date) params.set('date', date);
      if (siteId) params.set('siteId', siteId);
      if (status) params.set('status', status);
      if (search) params.set('search', search);
      const qs = params.toString() ? `?${params.toString()}` : '';
      return jsonResult(await api.request('GET', `/desk/visitors/reception/dashboard${qs}`));
    },
  );

  // ==========================================
  // 3-2. Enterprise Drive Tools (drive_*)
  // ==========================================
  server.registerTool(
    'drive_list_items',
    {
      description: '드라이브 폴더/파일 목록 조회 (MY/TEAM, 폴더, 검색어 q, 확장자 ext 필터)',
      inputSchema: {
        parentId: z.string().optional(),
        scope: z.string().optional(),
        sortBy: z.string().optional(),
        sortDir: z.string().optional(),
        itemType: z.string().optional(),
        starredOnly: z.boolean().optional(),
        q: z.string().optional(),
        ext: z.string().optional(),
        limit: z.number().optional(),
      },
    },
    async ({ parentId, scope, sortBy, sortDir, itemType, starredOnly, q, ext, limit }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const params = new URLSearchParams();
      if (parentId) params.set('parentId', parentId);
      if (scope) params.set('scope', scope);
      if (sortBy) params.set('sortBy', sortBy);
      if (sortDir) params.set('sortDir', sortDir);
      if (itemType) params.set('itemType', itemType);
      if (starredOnly !== undefined) params.set('starredOnly', String(starredOnly));
      if (q) params.set('q', q);
      if (ext) params.set('ext', ext);
      if (limit !== undefined) params.set('limit', String(limit));
      const qs = params.toString() ? `?${params.toString()}` : '';
      return jsonResult(await api.driveListItems(qs));
    },
  );

  server.registerTool(
    'drive_list_recent',
    {
      description: '최근 사용한 드라이브 파일 목록을 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.driveListRecent());
    },
  );

  server.registerTool(
    'drive_list_shared_with_me',
    {
      description: '나에게 공유된 드라이브 항목 목록을 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.driveListSharedWithMe());
    },
  );

  server.registerTool(
    'drive_get_quota',
    {
      description: '드라이브 사용자 및 테넌트 스토리지 용량 요약을 조회합니다.',
      inputSchema: {},
    },
    async () => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.driveGetQuota());
    },
  );

  server.registerTool(
    'drive_download_file',
    {
      description:
        '드라이브 파일을 다운로드합니다. outputPath 지정 시 로컬에 저장하고, 미지정 시 텍스트는 contentText, 바이너리는 contentBase64를 반환합니다.',
      inputSchema: {
        id: z.string().min(1).describe('드라이브 파일 ID'),
        outputPath: z.string().optional().describe('로컬 저장 경로 (파일 또는 디렉터리)'),
      },
    },
    async ({ id, outputPath }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      const { buffer, contentType, fileName } = await api.driveDownloadFile(id);
      const resolvedName = fileName || `${id}.bin`;

      if (outputPath) {
        const resolved = path.resolve(outputPath);
        const targetPath =
          fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
            ? path.join(resolved, path.basename(resolvedName))
            : resolved;
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, buffer);
        return jsonResult({
          id,
          fileName: resolvedName,
          contentType,
          sizeBytes: buffer.length,
          savedPath: targetPath,
        });
      }

      if (buffer.length > MAX_INLINE_ATTACHMENT_BYTES) {
        throw new Error(
          `파일 크기(${buffer.length} bytes)가 인라인 반환 한도(${MAX_INLINE_ATTACHMENT_BYTES} bytes)를 초과합니다. outputPath를 지정하거나 drive_create_public_link를 사용해 주세요.`,
        );
      }

      if (isTextLikeAttachment(contentType, resolvedName)) {
        return jsonResult({
          id,
          name: resolvedName,
          mimeType: contentType,
          sizeBytes: buffer.length,
          encoding: 'utf-8',
          contentText: buffer.toString('utf8'),
        });
      }

      return jsonResult({
        id,
        name: resolvedName,
        mimeType: contentType,
        sizeBytes: buffer.length,
        encoding: 'base64',
        contentBase64: buffer.toString('base64'),
      });
    },
  );

  server.registerTool(
    'drive_list_shares',
    {
      description: '드라이브 항목의 내부 공유 대상 목록을 조회합니다.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.driveListShares(id));
    },
  );

  server.registerTool(
    'drive_list_public_links',
    {
      description: '드라이브 항목의 외부 공개 링크 목록을 조회합니다.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      if (!(await api.hasScope('mcp:read'))) return scopeDenied('mcp:read');
      return jsonResult(await api.driveListPublicLinks(id));
    },
  );

  server.registerTool(
    'drive_create_folder',
    {
      description: '드라이브에 새 폴더를 생성합니다.',
      inputSchema: {
        name: z.string().min(1),
        parentId: z.string().optional(),
        scope: z.string().optional(),
      },
    },
    async ({ name, parentId, scope }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveCreateFolder({ name, parentId, scope }));
    },
  );

  server.registerTool(
    'drive_upload_file',
    {
      description:
        '드라이브에 파일을 업로드합니다 (filePath, contentText 또는 contentBase64 지원, 쿼터 검증 포함).',
      inputSchema: {
        fileName: z.string().optional().describe('업로드할 파일명 (filePath 미지정 시 필수)'),
        filePath: z.string().optional().describe('로컬 파일 경로'),
        contentBase64: z.string().optional(),
        contentText: z.string().optional(),
        parentId: z.string().optional(),
        scope: z.string().optional(),
        mimeType: z.string().optional(),
      },
    },
    async ({ fileName, filePath, contentBase64, contentText, parentId, scope, mimeType }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      let resolvedName = fileName?.trim() || '';
      let b64 = contentBase64?.trim() || '';
      let resolvedMime = mimeType;

      if (filePath) {
        const absPath = path.resolve(filePath);
        const buf = fs.readFileSync(absPath);
        if (!resolvedName) resolvedName = path.basename(absPath);
        b64 = buf.toString('base64');
        if (!resolvedMime) resolvedMime = inferContentType(resolvedName);
      } else if (!b64 && contentText !== undefined) {
        b64 = Buffer.from(contentText, 'utf8').toString('base64');
        if (!resolvedMime && resolvedName) resolvedMime = inferContentType(resolvedName);
      }

      if (!resolvedName) {
        throw new Error('fileName 또는 filePath가 필요합니다.');
      }
      if (!b64) {
        throw new Error('filePath, contentBase64 또는 contentText 중 하나는 필수입니다.');
      }

      return jsonResult(
        await api.driveUploadSingleFile({
          fileName: resolvedName,
          contentBase64: b64,
          parentId,
          scope,
          mimeType: resolvedMime,
        }),
      );
    },
  );

  server.registerTool(
    'drive_rename_item',
    {
      description: '드라이브 항목의 이름을 변경합니다.',
      inputSchema: { id: z.string().min(1), name: z.string().min(1) },
    },
    async ({ id, name }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveRenameItem(id, name));
    },
  );

  server.registerTool(
    'drive_move_item',
    {
      description: '드라이브 항목을 다른 폴더(또는 루트)로 이동합니다.',
      inputSchema: {
        id: z.string().min(1),
        targetParentId: z.string().nullable().optional(),
      },
    },
    async ({ id, targetParentId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveMoveItem(id, targetParentId ?? null));
    },
  );

  server.registerTool(
    'drive_copy_item',
    {
      description: '드라이브 파일을 복사합니다.',
      inputSchema: {
        id: z.string().min(1),
        targetParentId: z.string().nullable().optional(),
        name: z.string().optional(),
      },
    },
    async ({ id, targetParentId, name }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveCopyItem(id, { targetParentId, name }));
    },
  );

  server.registerTool(
    'drive_trash_item',
    {
      description: '드라이브 항목을 휴지통으로 이동합니다.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveTrashItem(id));
    },
  );

  server.registerTool(
    'drive_restore_item',
    {
      description: '휴지통에 있는 드라이브 항목을 복원합니다.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveRestoreItem(id));
    },
  );

  server.registerTool(
    'drive_upsert_share',
    {
      description: '드라이브 항목의 내부 공유를 부여하거나 권한을 변경합니다 (USER 또는 DEPARTMENT).',
      inputSchema: {
        id: z.string().min(1),
        targetType: z.enum(['USER', 'DEPARTMENT']),
        targetId: z.string().min(1),
        permission: z.enum(['VIEW', 'EDIT', 'MANAGE']).optional(),
      },
    },
    async ({ id, targetType, targetId, permission }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveUpsertShare(id, { targetType, targetId, permission }));
    },
  );

  server.registerTool(
    'drive_delete_share',
    {
      description: '드라이브 항목의 내부 공유를 해제합니다.',
      inputSchema: { id: z.string().min(1), shareId: z.string().min(1) },
    },
    async ({ id, shareId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveDeleteShare(id, shareId));
    },
  );

  server.registerTool(
    'drive_create_public_link',
    {
      description:
        '드라이브 파일의 외부 공개 링크를 생성합니다 (shareUrl=/s/{token} 및 서비스 링크 기반 fullShareUrl 반환).',
      inputSchema: {
        id: z.string().min(1),
        password: z.string().optional(),
        expiresAt: z.string().optional(),
        maxDownloads: z.number().optional(),
        allowDownload: z.boolean().optional(),
      },
    },
    async ({ id, password, expiresAt, maxDownloads, allowDownload }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      const link = await api.driveCreatePublicLink(id, {
        password,
        expiresAt,
        maxDownloads,
        allowDownload,
      });
      let fullShareUrl: string | undefined;
      try {
        const svc = (await api.request('GET', '/service-links')) as { driveUrl?: string };
        if (svc?.driveUrl && link?.shareUrl) {
          const base = svc.driveUrl.replace(/\/$/, '');
          fullShareUrl = `${base}${link.shareUrl}`;
        }
      } catch {
        // optional enrichment
      }
      return jsonResult(fullShareUrl ? { ...link, fullShareUrl } : link);
    },
  );

  server.registerTool(
    'drive_delete_public_link',
    {
      description: '드라이브 파일의 외부 공개 링크를 삭제합니다.',
      inputSchema: { id: z.string().min(1), linkId: z.string().min(1) },
    },
    async ({ id, linkId }) => {
      if (!(await api.hasScope('mcp:write'))) return scopeDenied('mcp:write');
      return jsonResult(await api.driveDeletePublicLink(id, linkId));
    },
  );

  // ==========================================
  // 4. Prompts
  // ==========================================
  server.registerPrompt(
    'daily_mail_briefing',
    {
      description: '오늘 수신된 메일과 오늘의 일정을 종합해 일일 업무 브리핑을 작성합니다.',
    },
    async () => {
      const mails = await api.request('GET', '/mails?page=1&limit=20');
      const { start, end } = getTodayRangeIso();
      const events = await api.request(
        'GET',
        `/calendar/events?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
      );
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                '최근 받은 메일과 오늘의 캘린더 일정을 중요도 순으로 정리한 일일 업무 브리핑을 마크다운으로 작성해 주세요.',
                '',
                '### 최근 메일',
                JSON.stringify(mails, null, 2),
                '',
                '### 오늘 일정',
                JSON.stringify(events, null, 2),
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'reply_mail_draft',
    {
      description: '지정한 메일(messageId)을 바탕으로 정중한 회신 초안을 작성합니다.',
      argsSchema: {
        messageId: z.string().describe('원본 메일 ID'),
        tone: z.string().optional().describe('어조'),
      },
    },
    async ({ messageId, tone }) => {
      const detail = await api.request('GET', `/mails/${encodeURIComponent(messageId)}`);
      const sanitized = sanitizeMailBody(detail.body?.text, detail.body?.html);
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `아래 원본 메일에 대한 회신 초안을 작성해 주세요. (어조: ${tone || '정중한 비즈니스 어조'})`,
                '',
                `제목: ${detail.subject}`,
                `발신자: ${detail.sender}`,
                `본문:\n${sanitized.text}`,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'desk_product_dev_workflow',
    {
      description: 'LEMail Desk 제품 기획·일괄등록 및 구현대기 순차구현 표준 워크플로우 지침을 불러옵니다.',
    },
    async () => {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: loadBundledDeskSkill('desk-product-dev'),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'desk_ops_project_workflow',
    {
      description: 'LEMail Desk 비개발 일반 업무(기획·행사·TF·경영지원) WBS 등록 및 초안대기 순차처리 표준 워크플로우 지침을 불러옵니다.',
    },
    async () => {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: loadBundledDeskSkill('desk-ops-project'),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'desk_ops_meeting_workflow',
    {
      description: 'LEMail Desk 회의록·녹취록 분석, 액션아이템 등록 및 후속대기 팔로업 메일 초안 작성 표준 워크플로우 지침을 불러옵니다.',
    },
    async () => {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: loadBundledDeskSkill('desk-ops-meeting'),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'desk_rfp_proposal_workflow',
    {
      description: 'LEMail Desk RFP 분석, 제안 준비 보드 등록·초안 작성 및 수주 후 PM/개발 전환 표준 워크플로우 지침을 불러옵니다.',
    },
    async () => {
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: loadBundledDeskSkill('desk-rfp-proposal'),
            },
          },
        ],
      };
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `[LEMail MCP Server] 기동 완료 (버전: ${config.serverVersion}, API: ${config.apiUrl})`,
  );
}

if (process.argv[2] === 'install-skill') {
  try {
    runInstallSkillCli(process.argv.slice(3));
    process.exit(0);
  } catch (error) {
    console.error('[LEMail MCP Server] 스킬 설치 오류:', error);
    process.exit(1);
  }
} else {
  main().catch((error) => {
    console.error('[LEMail MCP Server] 실행 오류:', error);
    process.exit(1);
  });
}
