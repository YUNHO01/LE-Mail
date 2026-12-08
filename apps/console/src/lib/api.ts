import type {
  CreateOrgRankDto,
  CreateOrgTitleDto,
  DepartmentDto,
  OrgRankDto,
  OrgTitleDto,
  RankPresetType,
  UpdateOrgRankDto,
  UpdateOrgTitleDto,
} from '@lemail/shared-types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';
const CONSOLE_USER_STORAGE_KEY = 'lemail_console_user';

export async function fetchApi<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}/api${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const response = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      ...headers,
      ...options?.headers,
    },
  });

  if (!response.ok) {
    if (response.status === 401) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('lemail_token');
        localStorage.removeItem(CONSOLE_USER_STORAGE_KEY);
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login?reason=session_expired';
        }
      }
    }

    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.message || `API request failed with status ${response.status}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}

export const licenseApi = {
  getStatus: () => fetchApi<import('@lemail/shared-types').SystemLicenseInfo>('/admin/license/status'),
  register: (licenseContent: string) =>
    fetchApi<import('@lemail/shared-types').SystemLicenseInfo>('/admin/license/register', {
      method: 'POST',
      body: JSON.stringify({ licenseContent }),
    }),
};

export const adminBoardsApi = {
  list: () => fetchApi<import('@lemail/shared-types').AdminBoardDto[]>('/admin/boards'),
  create: (dto: import('@lemail/shared-types').CreateBoardDto) =>
    fetchApi<import('@lemail/shared-types').AdminBoardDto>('/admin/boards', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  update: (id: string, dto: import('@lemail/shared-types').UpdateBoardDto) =>
    fetchApi<import('@lemail/shared-types').AdminBoardDto>(`/admin/boards/${id}`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),
  reorder: (boardIds: string[]) =>
    fetchApi<{ success: boolean }>('/admin/boards/reorder', {
      method: 'PUT',
      body: JSON.stringify({ boardIds }),
    }),
  delete: (id: string) =>
    fetchApi<void>(`/admin/boards/${id}`, {
      method: 'DELETE',
    }),
  getPermissions: (id: string) =>
    fetchApi<import('@lemail/shared-types').BoardPermissionDto[]>(
      `/admin/boards/${id}/permissions`,
    ),
  setPermissions: (
    id: string,
    permissions: import('@lemail/shared-types').BoardPermissionRuleInput[],
  ) =>
    fetchApi<import('@lemail/shared-types').BoardPermissionDto[]>(
      `/admin/boards/${id}/permissions`,
      {
        method: 'PUT',
        body: JSON.stringify({ permissions }),
      },
    ),
  listReports: (params?: { status?: string; boardId?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.boardId) sp.set('boardId', params.boardId);
    const qs = sp.toString();
    return fetchApi<import('@lemail/shared-types').BoardReportDto[]>(
      `/admin/boards/reports${qs ? `?${qs}` : ''}`,
    );
  },
  resolveReport: (
    reportId: string,
    dto: import('@lemail/shared-types').ResolveBoardReportDto,
  ) =>
    fetchApi<import('@lemail/shared-types').BoardReportDto>(
      `/admin/boards/reports/${reportId}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
    ),
};

export const adminHolidaysApi = {
  listByYear: (year: number) =>
    fetchApi<import('@lemail/shared-types').SystemHolidayDto[]>(
      `/admin/holidays?year=${year}`,
    ),

  getSyncSettings: () =>
    fetchApi<import('@lemail/shared-types').HolidaySyncSettingsDto>(
      '/admin/holidays/settings',
    ),

  saveSyncSettings: (dto: {
    autoSyncEnabled?: boolean;
    kasiApiKey?: string;
    clearKasiApiKey?: boolean;
    icsFeedUrl?: string;
  }) =>
    fetchApi<import('@lemail/shared-types').HolidaySyncSettingsDto>(
      '/admin/holidays/settings',
      {
        method: 'PATCH',
        body: JSON.stringify(dto),
      },
    ),

  syncNow: (years?: number[]) =>
    fetchApi<import('@lemail/shared-types').HolidaySyncResultDto>(
      '/admin/holidays/sync',
      {
        method: 'POST',
        body: JSON.stringify({ years }),
      },
    ),

  importIcs: (icsContent: string) =>
    fetchApi<import('@lemail/shared-types').HolidaySyncResultDto>(
      '/admin/holidays/import-ics',
      {
        method: 'POST',
        body: JSON.stringify({ icsContent }),
      },
    ),

  create: (dto: import('@lemail/shared-types').CreateHolidayDto) =>
    fetchApi<import('@lemail/shared-types').SystemHolidayDto>('/admin/holidays', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  update: (id: string, dto: import('@lemail/shared-types').UpdateHolidayDto) =>
    fetchApi<import('@lemail/shared-types').SystemHolidayDto>(
      `/admin/holidays/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(dto),
      },
    ),

  delete: (id: string) =>
    fetchApi<{ deleted: boolean }>(`/admin/holidays/${id}`, {
      method: 'DELETE',
    }),
};

export interface DepartmentTreeNodeDto extends DepartmentDto {
  userCount: number;
  children: DepartmentTreeNodeDto[];
}

export const orgApi = {
  getDepartments: (includeInactive = false) =>
    fetchApi<DepartmentDto[]>(
      `/org/departments${includeInactive ? '?includeInactive=true' : ''}`,
    ),

  getDepartmentTree: (includeInactive = false) =>
    fetchApi<DepartmentTreeNodeDto[]>(
      `/org/departments/tree${includeInactive ? '?includeInactive=true' : ''}`,
    ),

  createDepartment: (dto: {
    name: string;
    code?: string | null;
    parentId?: string | null;
    sortOrder?: number;
    managerEmployeeId?: string | null;
    isActive?: boolean;
  }) =>
    fetchApi<DepartmentDto>('/org/departments', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateDepartment: (
    id: string,
    dto: {
      name?: string;
      code?: string | null;
      parentId?: string | null;
      sortOrder?: number;
      managerEmployeeId?: string | null;
      isActive?: boolean;
    },
  ) =>
    fetchApi<DepartmentDto>(`/org/departments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteDepartment: (id: string) =>
    fetchApi<{ success: boolean; message: string }>(`/org/departments/${id}`, {
      method: 'DELETE',
    }),

  moveDepartment: (
    id: string,
    dto: { targetParentId?: string | null; targetIndex?: number },
  ) =>
    fetchApi<DepartmentDto>(`/org/departments/${id}/move`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  getRanks: () => fetchApi<OrgRankDto[]>('/org/ranks'),

  createRank: (dto: CreateOrgRankDto) =>
    fetchApi<OrgRankDto>('/org/ranks', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateRank: (id: string, dto: UpdateOrgRankDto) =>
    fetchApi<OrgRankDto>(`/org/ranks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  bulkDeleteRanks: (ids: string[]) =>
    fetchApi<{ deletedCount: number }>('/org/ranks/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  applyRankPreset: (preset: RankPresetType) =>
    fetchApi<{ addedCount: number; skippedCount: number; items: OrgRankDto[] }>(
      '/org/ranks/preset',
      {
        method: 'POST',
        body: JSON.stringify({ preset }),
      },
    ),

  getTitles: () => fetchApi<OrgTitleDto[]>('/org/titles'),

  createTitle: (dto: CreateOrgTitleDto) =>
    fetchApi<OrgTitleDto>('/org/titles', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateTitle: (id: string, dto: UpdateOrgTitleDto) =>
    fetchApi<OrgTitleDto>(`/org/titles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  bulkDeleteTitles: (ids: string[]) =>
    fetchApi<{ deletedCount: number }>('/org/titles/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
};

export const adminLinksApi = {
  getLinks: () =>
    fetchApi<import('@lemail/shared-types').ServiceLinksDto>('/admin/settings/links'),

  saveLinks: (dto: import('@lemail/shared-types').ServiceLinksDto) =>
    fetchApi<import('@lemail/shared-types').ServiceLinksDto>('/admin/settings/links', {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),
};
