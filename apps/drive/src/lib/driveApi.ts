import type {
  DriveItem,
  DriveShare,
  DrivePublicLink,
  DriveUploadSession,
  DriveInitUploadRequest,
  DriveUploadPartResponse,
  DriveSingleUploadRequest,
  UserDriveQuotaSummary,
  DepartmentDto,
  ServiceLinksDto,
} from '@lemail/shared-types';

export interface DriveBreadcrumb {
  id: string;
  name: string;
}

export interface DriveListResponse {
  items: DriveItem[];
  breadcrumbs: DriveBreadcrumb[];
}

export interface PublicDriveLinkInfo {
  itemName: string;
  itemType: string;
  sizeBytes: number;
  mimeType?: string | null;
  hasPassword: boolean;
  allowDownload: boolean;
  expiresAt?: string | null;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('lemail_token');
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }
  return headers;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: authHeaders({
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || `요청 실패 (${res.status})`);
  }
  return res.json();
}

export const driveApi = {
  getServiceLinks: () => requestJson<ServiceLinksDto>('/api/service-links'),

  getQuota: () => requestJson<UserDriveQuotaSummary>('/api/drive/quota'),

  listUsers: () =>
    requestJson<
      {
        id: string;
        name: string;
        email: string;
        company?: string | null;
        department?: string | null;
      }[]
    >('/api/desk/users'),

  listDepartments: () => requestJson<DepartmentDto[]>('/api/org/departments'),

  listItems: (params: {
    parentId?: string | null;
    scope?: 'MY';
    sortBy?: 'name' | 'size' | 'updatedAt';
    sortDir?: 'asc' | 'desc';
    itemType?: 'FOLDER' | 'FILE';
    starredOnly?: boolean;
    q?: string;
    ext?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.parentId) qs.set('parentId', params.parentId);
    if (params.scope) qs.set('scope', params.scope);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (params.itemType) qs.set('itemType', params.itemType);
    if (params.starredOnly) qs.set('starredOnly', 'true');
    if (params.q) qs.set('q', params.q);
    if (params.ext) qs.set('ext', params.ext);
    return requestJson<DriveListResponse>(`/api/drive/items?${qs.toString()}`);
  },

  listRecent: () => requestJson<DriveItem[]>('/api/drive/items/recent'),
  listSharedWithMe: () => requestJson<DriveItem[]>('/api/drive/shared-with-me'),
  listTrash: () => requestJson<DriveItem[]>('/api/drive/trash'),

  createFolder: (name: string, parentId?: string | null, scope: 'MY' = 'MY') =>
    requestJson<DriveItem>('/api/drive/folders', {
      method: 'POST',
      body: JSON.stringify({ name, parentId: parentId || null, scope }),
    }),

  renameItem: (id: string, name: string) =>
    requestJson<DriveItem>(`/api/drive/items/${id}/rename`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  moveItem: (id: string, targetParentId: string | null) =>
    requestJson<DriveItem>(`/api/drive/items/${id}/move`, {
      method: 'POST',
      body: JSON.stringify({ targetParentId }),
    }),

  copyItem: (id: string, targetParentId: string | null, name?: string) =>
    requestJson<DriveItem>(`/api/drive/items/${id}/copy`, {
      method: 'POST',
      body: JSON.stringify({ targetParentId, name }),
    }),

  toggleStar: (id: string, isStarred?: boolean) =>
    requestJson<DriveItem>(`/api/drive/items/${id}/star`, {
      method: 'POST',
      body: JSON.stringify({ isStarred }),
    }),

  trashItem: (id: string) =>
    requestJson<{ trashedCount: number }>(`/api/drive/items/${id}/trash`, {
      method: 'POST',
    }),

  restoreItem: (id: string) =>
    requestJson<DriveItem>(`/api/drive/items/${id}/restore`, {
      method: 'POST',
    }),

  permanentDeleteItem: (id: string) =>
    requestJson<{ deletedCount: number; freedBytes: number }>(
      `/api/drive/items/${id}/permanent`,
      { method: 'DELETE' },
    ),

  emptyTrash: () =>
    requestJson<{ deletedCount: number; freedBytes: number }>('/api/drive/trash', {
      method: 'DELETE',
    }),

  uploadSingle: (payload: DriveSingleUploadRequest) =>
    requestJson<DriveItem>('/api/drive/files/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  initChunkedUpload: (payload: DriveInitUploadRequest) =>
    requestJson<DriveUploadSession>('/api/drive/uploads/init', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadChunkPart: async (
    sessionId: string,
    partNumber: number,
    chunk: Blob | ArrayBuffer,
  ): Promise<DriveUploadPartResponse> => {
    const res = await fetch(`/api/drive/uploads/${sessionId}/parts/${partNumber}`, {
      method: 'PUT',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/octet-stream' }),
      body: chunk,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `청크 업로드 실패 (${res.status})`);
    }
    return res.json();
  },

  completeChunkedUpload: (sessionId: string) =>
    requestJson<DriveItem>(`/api/drive/uploads/${sessionId}/complete`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  abortChunkedUpload: (sessionId: string) =>
    requestJson<{ aborted: boolean }>(`/api/drive/uploads/${sessionId}`, {
      method: 'DELETE',
    }),

  listShares: (itemId: string) =>
    requestJson<DriveShare[]>(`/api/drive/items/${itemId}/shares`),

  upsertShare: (
    itemId: string,
    payload: { targetType: 'USER' | 'DEPARTMENT'; targetId: string; permission: 'VIEW' | 'EDIT' | 'MANAGE' },
  ) =>
    requestJson<DriveShare>(`/api/drive/items/${itemId}/shares`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteShare: (itemId: string, shareId: string) =>
    requestJson<{ deleted: boolean }>(`/api/drive/items/${itemId}/shares/${shareId}`, {
      method: 'DELETE',
    }),

  listPublicLinks: (itemId: string) =>
    requestJson<DrivePublicLink[]>(`/api/drive/items/${itemId}/public-links`),

  createPublicLink: (
    itemId: string,
    payload: { password?: string; expiresAt?: string; maxDownloads?: number; allowDownload?: boolean },
  ) =>
    requestJson<DrivePublicLink>(`/api/drive/items/${itemId}/public-links`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deletePublicLink: (itemId: string, linkId: string) =>
    requestJson<{ deleted: boolean }>(`/api/drive/items/${itemId}/public-links/${linkId}`, {
      method: 'DELETE',
    }),

  getPublicLinkInfo: (token: string) =>
    requestJson<PublicDriveLinkInfo>(`/api/public/drive/${encodeURIComponent(token)}`),
};
