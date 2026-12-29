import type {
  ContactSearchResultDto,
  DeskCycleDto,
  DeskHomeResponse,
  DeskLabelDto,
  DeskLaneDto,
  DeskModuleDto,
  DeskPinDto,
  DeskProjectAttachmentDto,
  DeskProjectDto,
  DeskProjectMemberDto,
  DeskProjectMetricsDto,
  DeskProjectRelationsSummaryDto,
  DeskProjectWorkflowDto,
  DeskTaskAttachmentDto,
  DeskTaskChangeDto,
  DeskTaskCommentDto,
  DeskTaskDto,
  DeskTaskKindDto,
  DeskTaskRelationItemDto,
  DeskTaskRelationsSummaryDto,
  ServiceLinksDto,
  UpdateDeskProjectPreferenceDto,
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    cache: 'no-store',
    ...init,
    credentials: 'include',
    headers: {
      ...authHeaders(),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `요청 실패 (${res.status})`);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const deskApi = {
  getHome: () => request<DeskHomeResponse>('/desk/home'),

  search: (q: string) =>
    request<{ projects: DeskProjectDto[]; tasks: DeskTaskDto[] }>(
      `/desk/search?q=${encodeURIComponent(q)}`,
    ),

  listProjects: () => request<DeskProjectDto[]>('/desk/projects'),

  createProject: (body: {
    name: string;
    projectKey?: string;
    notes?: string;
    visibility?: 'private' | 'department' | 'tenant';
    color?: string;
  }) =>
    request<DeskProjectDto>('/desk/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getProject: (idOrKey: string) =>
    request<DeskProjectDto>(`/desk/projects/${encodeURIComponent(idOrKey)}`),

  updateProjectPreference: (projectId: string, body: UpdateDeskProjectPreferenceDto) =>
    request<DeskProjectDto>(`/desk/projects/${encodeURIComponent(projectId)}/preference`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  deleteProject: (projectId: string) =>
    request<void>(`/desk/projects/${projectId}`, { method: 'DELETE' }),

  listMembers: (projectId: string) =>
    request<DeskProjectMemberDto[]>(`/desk/projects/${projectId}/members`),

  listLanes: (projectId: string) =>
    request<DeskLaneDto[]>(`/desk/projects/${projectId}/lanes`),

  createLane: (projectId: string, body: { name: string; status: string }) =>
    request<DeskLaneDto>(`/desk/projects/${projectId}/lanes`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listTasks: (projectId: string, archived = false) =>
    request<DeskTaskDto[]>(`/desk/projects/${projectId}/tasks?archived=${archived}`),

  listTasksPaged: (
    projectId: string,
    opts?: {
      query?: string;
      limit?: number;
      offset?: number;
      compact?: boolean;
      archived?: boolean;
    },
  ) => {
    const params = new URLSearchParams();
    if (opts?.query) params.set('query', opts.query);
    if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts?.offset !== undefined) params.set('offset', String(opts.offset));
    if (opts?.compact !== undefined) params.set('compact', String(opts.compact));
    if (opts?.archived !== undefined) params.set('archived', String(opts.archived));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{
      items: Array<{
        id: string;
        projectKey?: string | null;
        taskNumber: number;
        title: string;
        status: string;
      }>;
      total: number;
      limit: number;
      offset: number;
      hasMore: boolean;
    }>(`/desk/projects/${projectId}/tasks/paged${qs}`);
  },

  createTask: (
    projectId: string,
    body: {
      title: string;
      laneId?: string;
      notes?: string;
      priority?: string;
      kind?: string;
      dueDate?: string;
    },
  ) =>
    request<DeskTaskDto>(`/desk/projects/${projectId}/tasks`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateTask: (
    taskId: string,
    body: {
      title?: string;
      notes?: string;
      laneId?: string;
      priority?: string;
      kind?: string;
      dueDate?: string;
      clearDueDate?: boolean;
      moduleId?: string;
      clearModuleId?: boolean;
      cycleId?: string;
      clearCycleId?: boolean;
      sortOrder?: number;
      labelIds?: string[];
      assigneeIds?: string[];
    },
  ) =>
    request<DeskTaskDto>(`/desk/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  archiveTask: (taskId: string) =>
    request<void>(`/desk/tasks/${taskId}/archive`, { method: 'POST' }),

  restoreTask: (taskId: string) =>
    request<void>(`/desk/tasks/${taskId}/restore`, { method: 'POST' }),

  deleteTask: (taskId: string) =>
    request<void>(`/desk/tasks/${taskId}`, { method: 'DELETE' }),

  listComments: (taskId: string) =>
    request<DeskTaskCommentDto[]>(`/desk/tasks/${taskId}/comments`),

  createComment: (taskId: string, content: string) =>
    request<DeskTaskCommentDto>(`/desk/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  updateComment: (taskId: string, commentId: string, content: string) =>
    request<DeskTaskCommentDto>(`/desk/tasks/${taskId}/comments/${commentId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),

  deleteComment: (taskId: string, commentId: string) =>
    request<void>(`/desk/tasks/${taskId}/comments/${commentId}`, {
      method: 'DELETE',
    }),

  listHistory: (taskId: string) =>
    request<DeskTaskChangeDto[]>(`/desk/tasks/${taskId}/history`),

  updateProject: (
    projectId: string,
    body: {
      name?: string;
      notes?: string;
      visibility?: string;
      themeColors?: string[];
      themeMode?: string;
      themeIntensity?: number;
      themeGrain?: number;
      archived?: boolean;
    },
  ) =>
    request<DeskProjectDto>(`/desk/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listModules: (projectId: string) =>
    request<DeskModuleDto[]>(`/desk/projects/${projectId}/modules`),

  createModule: (projectId: string, body: { name: string; description?: string }) =>
    request<DeskModuleDto>(`/desk/projects/${projectId}/modules`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listCycles: (projectId: string) =>
    request<DeskCycleDto[]>(`/desk/projects/${projectId}/cycles`),

  createCycle: (
    projectId: string,
    body: { name: string; startDate: string; endDate: string },
  ) =>
    request<DeskCycleDto>(`/desk/projects/${projectId}/cycles`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listLabels: (projectId: string) =>
    request<DeskLabelDto[]>(`/desk/projects/${projectId}/labels`),

  createLabel: (projectId: string, body: { name: string; color?: string }) =>
    request<DeskLabelDto>(`/desk/projects/${projectId}/labels`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listPins: () => request<DeskPinDto[]>('/desk/pins'),

  createPin: (body: { projectId: string; kind: 'task' | 'cycle' | 'module'; itemId: string }) =>
    request<DeskPinDto>('/desk/pins', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deletePin: (pinId: string) =>
    request<void>(`/desk/pins/${pinId}`, { method: 'DELETE' }),

  exportProject: (projectId: string) =>
    request<Record<string, unknown>>(`/desk/projects/${projectId}/export`),

  listProjectAttachments: (projectId: string, includeArchived = false) =>
    request<DeskProjectAttachmentDto[]>(
      `/desk/projects/${projectId}/attachments${includeArchived ? '?includeArchived=true' : ''}`,
    ),

  listAttachments: (taskId: string) =>
    request<DeskTaskAttachmentDto[]>(`/desk/tasks/${taskId}/attachments`),

  uploadAttachment: (
    taskId: string,
    body: { fileName: string; contentType: string; contentBase64: string },
  ) =>
    request<DeskTaskAttachmentDto>(`/desk/tasks/${taskId}/attachments/upload`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  attachFromDrive: (taskId: string, driveItemIds: string[]) =>
    request<DeskTaskAttachmentDto[]>(`/desk/tasks/${taskId}/attachments/from-drive`, {
      method: 'POST',
      body: JSON.stringify({ driveItemIds }),
    }),

  deleteAttachment: (attachmentId: string) =>
    request<void>(`/desk/attachments/${attachmentId}`, { method: 'DELETE' }),

  listRelations: (taskId: string) =>
    request<DeskTaskRelationsSummaryDto>(`/desk/tasks/${taskId}/relations`),

  addRelation: (taskId: string, body: { targetTaskId: string; relationType?: 'blocks' | 'relates_to' }) =>
    request<DeskTaskRelationItemDto>(`/desk/tasks/${taskId}/relations`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  removeRelation: (taskId: string, relationId: string) =>
    request<void>(`/desk/tasks/${taskId}/relations/${relationId}`, { method: 'DELETE' }),

  getProjectMetrics: (projectId: string) =>
    request<DeskProjectMetricsDto>(`/desk/projects/${projectId}/metrics`),

  getProjectRelations: (projectId: string) =>
    request<DeskProjectRelationsSummaryDto>(`/desk/projects/${projectId}/relations`),

  getProjectWorkflow: (projectId: string) =>
    request<DeskProjectWorkflowDto>(`/desk/projects/${projectId}/workflow`),

  listUsers: () =>
    request<{ id: string; name: string; email: string; company?: string | null; department?: string | null }[]>('/desk/users'),

  searchContacts: (q: string) =>
    request<ContactSearchResultDto[]>(`/contacts/search?q=${encodeURIComponent(q)}`),

  upsertMember: (projectId: string, body: { userId: string; role: 'owner' | 'member' | 'viewer' }) =>
    request<void>(`/desk/projects/${projectId}/members`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteMember: (projectId: string, userId: string) =>
    request<void>(`/desk/projects/${projectId}/members/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),

  updateLane: (laneId: string, body: { name?: string; status?: string; sortOrder?: number }) =>
    request<DeskLaneDto>(`/desk/lanes/${laneId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteLane: (laneId: string) =>
    request<void>(`/desk/lanes/${laneId}`, { method: 'DELETE' }),

  deleteModule: (moduleId: string) =>
    request<void>(`/desk/modules/${moduleId}`, { method: 'DELETE' }),

  deleteCycle: (cycleId: string) =>
    request<void>(`/desk/cycles/${cycleId}`, { method: 'DELETE' }),

  deleteLabel: (labelId: string) =>
    request<void>(`/desk/labels/${labelId}`, { method: 'DELETE' }),

  importProject: (jsonBody: Record<string, unknown>) =>
    request<DeskProjectDto>('/desk/import', {
      method: 'POST',
      body: JSON.stringify(jsonBody),
    }),

  listKinds: (projectId: string) =>
    request<DeskTaskKindDto[]>(`/desk/projects/${projectId}/kinds`),

  createKind: (projectId: string, body: { name: string; color?: string }) =>
    request<DeskTaskKindDto>(`/desk/projects/${projectId}/kinds`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateKind: (kindId: string, body: { name?: string; color?: string; sortOrder?: number }) =>
    request<DeskTaskKindDto>(`/desk/kinds/${kindId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteKind: (kindId: string) =>
    request<void>(`/desk/kinds/${kindId}`, { method: 'DELETE' }),

  getServiceLinks: () => request<ServiceLinksDto>('/service-links'),
};
