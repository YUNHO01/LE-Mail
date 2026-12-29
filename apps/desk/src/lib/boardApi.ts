import type {
  AiMailDraftResultDto,
  AiPolicyDto,
  BoardAttachmentDto,
  BoardCommentDto,
  BoardFeedResponse,
  BoardPostDetailDto,
  BoardPostDto,
  BoardPostListResponse,
  BoardReactionSummaryDto,
  BoardReadStatusResponse,
  BoardWithMyPermissionDto,
  CreateBoardCommentDto,
  CreateBoardPostDto,
  UpdateBoardPostDto,
  UserAiSettingsDto,
} from '@lemail/shared-types';

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('lemail_token');
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }
  return headers;
}

export class BoardApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...authHeaders(),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new BoardApiError(err.message || `요청 실패 (${res.status})`, res.status);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const boardApi = {
  listBoards: () => request<BoardWithMyPermissionDto[]>('/boards'),

  getBoard: (boardId: string) => request<BoardWithMyPermissionDto>(`/boards/${boardId}`),

  getFeed: (params?: { page?: number; pageSize?: number; q?: string }) => {
    const sp = new URLSearchParams();
    if (params?.page) sp.set('page', String(params.page));
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
    if (params?.q?.trim()) sp.set('q', params.q.trim());
    const qs = sp.toString();
    return request<BoardFeedResponse>(`/boards/feed${qs ? `?${qs}` : ''}`);
  },

  listBookmarks: () => request<BoardPostDto[]>('/boards/bookmarks'),

  listPosts: (
    boardId: string,
    params?: {
      page?: number;
      pageSize?: number;
      prefix?: string;
      q?: string;
      searchBy?: 'all' | 'title' | 'author';
      fromDate?: string;
      toDate?: string;
    },
  ) => {
    const sp = new URLSearchParams();
    if (params?.page) sp.set('page', String(params.page));
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
    if (params?.prefix) sp.set('prefix', params.prefix);
    if (params?.q?.trim()) sp.set('q', params.q.trim());
    if (params?.searchBy) sp.set('searchBy', params.searchBy);
    if (params?.fromDate) sp.set('fromDate', params.fromDate);
    if (params?.toDate) sp.set('toDate', params.toDate);
    const qs = sp.toString();
    return request<BoardPostListResponse>(`/boards/${boardId}/posts${qs ? `?${qs}` : ''}`);
  },

  listDrafts: (boardId: string) => request<BoardPostDto[]>(`/boards/${boardId}/drafts`),

  getPost: (boardId: string, postId: string) =>
    request<BoardPostDetailDto>(`/boards/${boardId}/posts/${postId}`),

  createPost: (boardId: string, dto: CreateBoardPostDto) =>
    request<BoardPostDetailDto>(`/boards/${boardId}/posts`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updatePost: (boardId: string, postId: string, dto: UpdateBoardPostDto) =>
    request<BoardPostDetailDto>(`/boards/${boardId}/posts/${postId}`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),

  deletePost: (boardId: string, postId: string) =>
    request<void>(`/boards/${boardId}/posts/${postId}`, { method: 'DELETE' }),

  togglePin: (boardId: string, postId: string) =>
    request<{ id: string; isPinned: boolean }>(`/boards/${boardId}/posts/${postId}/pin`, {
      method: 'POST',
    }),

  uploadAttachment: (
    boardId: string,
    payload: {
      postId?: string | null;
      filename: string;
      contentType?: string;
      contentBase64: string;
      isInline?: boolean;
    },
  ) =>
    request<BoardAttachmentDto>(`/boards/${boardId}/attachments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  attachFromDrive: (
    boardId: string,
    payload: {
      driveItemIds: string[];
      postId?: string | null;
    },
  ) =>
    request<BoardAttachmentDto[]>(`/boards/${boardId}/attachments/from-drive`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAttachmentUrl: (boardId: string, attachmentId: string) =>
    `/api/boards/${boardId}/attachments/${attachmentId}`,

  deleteAttachment: (boardId: string, attachmentId: string) =>
    request<void>(`/boards/${boardId}/attachments/${attachmentId}`, { method: 'DELETE' }),

  listComments: (boardId: string, postId: string) =>
    request<BoardCommentDto[]>(`/boards/${boardId}/posts/${postId}/comments`),

  createComment: (boardId: string, postId: string, dto: CreateBoardCommentDto) =>
    request<BoardCommentDto>(`/boards/${boardId}/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateComment: (boardId: string, commentId: string, content: string) =>
    request<BoardCommentDto>(`/boards/${boardId}/comments/${commentId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),

  deleteComment: (boardId: string, commentId: string) =>
    request<void>(`/boards/${boardId}/comments/${commentId}`, { method: 'DELETE' }),

  toggleReaction: (boardId: string, postId: string, emoji = 'like') =>
    request<BoardReactionSummaryDto[]>(`/boards/${boardId}/posts/${postId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),

  toggleBookmark: (boardId: string, postId: string) =>
    request<{ postId: string; bookmarked: boolean }>(
      `/boards/${boardId}/posts/${postId}/bookmark`,
      { method: 'POST' },
    ),

  acknowledgePost: (boardId: string, postId: string) =>
    request<{ postId: string; acknowledgedAt: string }>(
      `/boards/${boardId}/posts/${postId}/acknowledge`,
      { method: 'POST' },
    ),

  getPostReads: (boardId: string, postId: string) =>
    request<BoardReadStatusResponse>(`/boards/${boardId}/posts/${postId}/reads`),

  reportPost: (
    boardId: string,
    postId: string,
    dto: { reason: string; detail?: string; commentId?: string },
  ) =>
    request<import('@lemail/shared-types').BoardReportDto>(
      `/boards/${boardId}/posts/${postId}/report`,
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
    ),

  summarizePostAi: (boardId: string, postId: string) =>
    request<{ postId: string; summary: string }>(
      `/boards/${boardId}/posts/${postId}/ai-summary`,
      { method: 'POST' },
    ),

  getAiPolicy: () => request<AiPolicyDto>('/ai/policy'),

  getAiSettings: () => request<UserAiSettingsDto>('/ai/settings'),

  draftPostAi: (dto: {
    mode: 'compose' | 'polish' | 'translate';
    prompt?: string;
    subject?: string;
    originalBody?: string;
    targetLanguage?: string;
    boardName?: string;
  }) =>
    request<AiMailDraftResultDto>('/ai/board/draft', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
};
