import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { LemailMcpConfig } from './config.js';

export type McpScope = 'mcp:read' | 'mcp:write';

export class LemailApiClient {
  private token: string | null = null;
  private scopes: McpScope[] = ['mcp:read', 'mcp:write'];
  private readonly invocationStorage = new AsyncLocalStorage<string>();

  constructor(private readonly config: LemailMcpConfig) {
    if (config.apiToken) {
      this.token = config.apiToken;
    }
  }

  runWithInvocation<T>(fn: () => T): T {
    const existing = this.invocationStorage.getStore();
    if (existing) {
      return fn();
    }
    return this.invocationStorage.run(randomUUID(), fn);
  }

  private async ensureAuth(): Promise<void> {
    if (this.token) return;

    if (this.config.apiKey) {
      const res = await fetch(`${this.config.apiUrl}/auth/exchange-api-key`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.config.apiKey,
        },
        body: JSON.stringify({ apiKey: this.config.apiKey }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`API Key 인증 실패 (${res.status}): ${text}`);
      }
      const data = (await res.json()) as { accessToken: string; scopes?: McpScope[] };
      this.token = data.accessToken;
      if (Array.isArray(data.scopes)) {
        this.scopes = data.scopes;
      }
      return;
    }

    if (this.config.email && this.config.password) {
      const res = await fetch(`${this.config.apiUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: this.config.email,
          password: this.config.password,
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`로그인 인증 실패 (${res.status}): ${text}`);
      }
      const data = (await res.json()) as { accessToken: string };
      this.token = data.accessToken;
      return;
    }

    throw new Error(
      '인증 정보가 설정되지 않았습니다. LEMAIL_API_KEY, LEMAIL_API_TOKEN 또는 LEMAIL_EMAIL/LEMAIL_PASSWORD를 설정해 주세요.',
    );
  }

  async hasScope(scope: McpScope): Promise<boolean> {
    await this.ensureAuth();
    return this.scopes.includes(scope);
  }

  private async fetchWithAuth(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<Response> {
    await this.ensureAuth();
    const url = `${this.config.apiUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const invocationId = this.invocationStorage.getStore() || randomUUID();

    const doFetch = async () =>
      fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.token}`,
          'X-MCP-Client': 'lemail-mcp-server',
          'X-MCP-Invocation-Id': invocationId,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

    let res = await doFetch();
    if (res.status === 401) {
      this.token = null;
      await this.ensureAuth();
      res = await doFetch();
    }

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`LEMail API 오류 (${res.status} ${method} ${path}): ${text}`);
    }
    return res;
  }

  async request<T = any>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const res = await this.fetchWithAuth(method, path, body);
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return (await res.json()) as T;
    }
    return (await res.text()) as unknown as T;
  }

  async requestBinary(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<{ buffer: Buffer; contentType: string; fileName: string | null }> {
    const res = await this.fetchWithAuth(method, path, body);
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const disposition = res.headers.get('content-disposition') || '';
    let fileName: string | null = null;
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;\r\n]+)/i);
    if (utf8Match?.[1]) {
      try {
        fileName = decodeURIComponent(utf8Match[1].trim());
      } catch {
        fileName = utf8Match[1].trim();
      }
    } else {
      const basicMatch = disposition.match(/filename="?([^";\r\n]+)"?/i);
      if (basicMatch?.[1]) {
        fileName = basicMatch[1].trim();
      }
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    return { buffer, contentType, fileName };
  }

  // ==========================================
  // Enterprise Drive (/api/drive/*) Helpers
  // ==========================================
  driveListItems(qs: string) {
    return this.request('GET', `/drive/items${qs}`);
  }

  driveListRecent() {
    return this.request('GET', '/drive/items/recent');
  }

  driveListSharedWithMe() {
    return this.request('GET', '/drive/shared-with-me');
  }

  driveGetQuota() {
    return this.request('GET', '/drive/quota');
  }

  driveDownloadFile(id: string) {
    return this.requestBinary('GET', `/drive/items/${encodeURIComponent(id)}/download`);
  }

  driveListShares(id: string) {
    return this.request('GET', `/drive/items/${encodeURIComponent(id)}/shares`);
  }

  driveListPublicLinks(id: string) {
    return this.request('GET', `/drive/items/${encodeURIComponent(id)}/public-links`);
  }

  driveCreateFolder(body: { name: string; parentId?: string | null; scope?: string }) {
    return this.request('POST', '/drive/folders', body);
  }

  driveUploadSingleFile(body: {
    fileName: string;
    contentBase64: string;
    parentId?: string | null;
    scope?: string;
    mimeType?: string;
  }) {
    return this.request('POST', '/drive/upload/single', body);
  }

  driveRenameItem(id: string, name: string) {
    return this.request('PATCH', `/drive/items/${encodeURIComponent(id)}/rename`, { name });
  }

  driveMoveItem(id: string, targetParentId: string | null) {
    return this.request('POST', `/drive/items/${encodeURIComponent(id)}/move`, { targetParentId });
  }

  driveCopyItem(id: string, body: { targetParentId?: string | null; name?: string }) {
    return this.request('POST', `/drive/items/${encodeURIComponent(id)}/copy`, body);
  }

  driveTrashItem(id: string) {
    return this.request('POST', `/drive/items/${encodeURIComponent(id)}/trash`);
  }

  driveRestoreItem(id: string) {
    return this.request('POST', `/drive/items/${encodeURIComponent(id)}/restore`);
  }

  driveUpsertShare(
    id: string,
    body: { targetType: string; targetId: string; permission?: string },
  ) {
    return this.request('POST', `/drive/items/${encodeURIComponent(id)}/shares`, body);
  }

  driveDeleteShare(id: string, shareId: string) {
    return this.request(
      'DELETE',
      `/drive/items/${encodeURIComponent(id)}/shares/${encodeURIComponent(shareId)}`,
    );
  }

  driveCreatePublicLink(
    id: string,
    body: {
      password?: string;
      expiresAt?: string;
      maxDownloads?: number;
      allowDownload?: boolean;
    },
  ) {
    return this.request('POST', `/drive/items/${encodeURIComponent(id)}/public-links`, body);
  }

  driveDeletePublicLink(id: string, linkId: string) {
    return this.request(
      'DELETE',
      `/drive/items/${encodeURIComponent(id)}/public-links/${encodeURIComponent(linkId)}`,
    );
  }
}
