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

export const adminCompanyInfoApi = {
  get: () =>
    fetchApi<import('@lemail/shared-types').CompanySettingsDto>('/admin/company-info'),

  update: (dto: import('@lemail/shared-types').UpdateCompanySettingsDto) =>
    fetchApi<import('@lemail/shared-types').CompanySettingsDto>('/admin/company-info', {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),

  listAuditLogs: (limit = 50) =>
    fetchApi<import('@lemail/shared-types').CompanySettingsAuditLogDto[]>(
      `/admin/company-info/audit-logs?limit=${limit}`,
    ),
};

export interface AnnualGrantPreviewItemDto {
  userId: string;
  userName: string;
  departmentName?: string | null;
  hireDate?: string | null;
  baseMinutes: number;
  monthlyMinutes: number;
  carryOverMinutes: number;
  totalMinutes: number;
  alreadyExists: boolean;
}

export interface LeaveAdjustmentDto {
  id: string;
  userId: string;
  userName?: string | null;
  leaveYear: number;
  deltaMinutes: number;
  reason: string;
  actorUserId: string;
  createdAt: string;
}

export const adminLeaveApi = {
  getPolicy: () =>
    fetchApi<import('@lemail/shared-types').LeavePolicyDto>('/admin/leave/policy'),

  updatePolicy: (dto: import('@lemail/shared-types').UpdateLeavePolicyDto) =>
    fetchApi<import('@lemail/shared-types').LeavePolicyDto>('/admin/leave/policy', {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),

  listTypes: (params?: { activeOnly?: boolean; payType?: string; deductPool?: string }) => {
    const qs = new URLSearchParams();
    if (params?.activeOnly) qs.set('activeOnly', 'true');
    if (params?.payType) qs.set('payType', params.payType);
    if (params?.deductPool) qs.set('deductPool', params.deductPool);
    const q = qs.toString();
    return fetchApi<import('@lemail/shared-types').LeaveTypeDto[]>(
      `/leave/types${q ? `?${q}` : ''}`,
    );
  },

  createType: (dto: import('@lemail/shared-types').CreateLeaveTypeDto) =>
    fetchApi<import('@lemail/shared-types').LeaveTypeDto>('/admin/leave/types', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateType: (id: string, dto: import('@lemail/shared-types').UpdateLeaveTypeDto) =>
    fetchApi<import('@lemail/shared-types').LeaveTypeDto>(`/admin/leave/types/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteType: (id: string) =>
    fetchApi<{ success: boolean; id: string }>(`/admin/leave/types/${id}`, {
      method: 'DELETE',
    }),

  listBalances: (params: {
    year: number;
    departmentId?: string;
    unassigned?: boolean;
    search?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams({ year: String(params.year) });
    if (params.departmentId) qs.set('departmentId', params.departmentId);
    if (params.unassigned) qs.set('unassigned', 'true');
    if (params.search) qs.set('search', params.search);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return fetchApi<import('@lemail/shared-types').PaginatedLeaveBalancesResponse>(
      `/admin/leave/balances?${qs.toString()}`,
    );
  },

  exportBalancesCsv: async (params: {
    year: number;
    departmentId?: string;
    unassigned?: boolean;
    search?: string;
  }) => {
    const qs = new URLSearchParams({ year: String(params.year) });
    if (params.departmentId) qs.set('departmentId', params.departmentId);
    if (params.unassigned) qs.set('unassigned', 'true');
    if (params.search) qs.set('search', params.search);
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('admin_token') : null;
    const base = process.env.NEXT_PUBLIC_API_URL || '';
    const res = await fetch(`${base}/api/admin/leave/balances/export?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('CSV 다운로드 실패');
    return res.blob();
  },

  previewAnnualGrants: (dto: { leaveYear: number; userIds?: string[] }) =>
    fetchApi<AnnualGrantPreviewItemDto[]>('/admin/leave/annual-grants/preview', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  generateAnnualGrants: (dto: {
    leaveYear: number;
    userIds?: string[];
    overwrite?: boolean;
  }) =>
    fetchApi<{ leaveYear: number; processedCount: number; periodStart: string; periodEnd: string }>(
      '/admin/leave/annual-grants/generate',
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
    ),

  createAdjustment: (dto: import('@lemail/shared-types').CreateLeaveAdjustmentDto) =>
    fetchApi<LeaveAdjustmentDto>('/admin/leave/adjustments', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  listAdjustments: (params?: { userId?: string; year?: number }) => {
    const qs = new URLSearchParams();
    if (params?.userId) qs.set('userId', params.userId);
    if (params?.year) qs.set('year', String(params.year));
    const q = qs.toString();
    return fetchApi<LeaveAdjustmentDto[]>(`/admin/leave/adjustments${q ? `?${q}` : ''}`);
  },

  createCompGrant: (
    dto: import('@lemail/shared-types').CreateLeaveCompGrantDto & { noExpiry?: boolean },
  ) =>
    fetchApi<import('@lemail/shared-types').LeaveCompGrantDto>('/admin/leave/comp-grants', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  listCompGrants: (userId?: string) =>
    fetchApi<import('@lemail/shared-types').LeaveCompGrantDto[]>(
      `/admin/leave/comp-grants${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`,
    ),

  listUsages: (params?: {
    year?: number;
    departmentId?: string;
    userId?: string;
    status?: string;
    payType?: string;
    deductPool?: string;
    sourceType?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.year) qs.set('year', String(params.year));
    if (params?.departmentId) qs.set('departmentId', params.departmentId);
    if (params?.userId) qs.set('userId', params.userId);
    if (params?.status) qs.set('status', params.status);
    if (params?.payType) qs.set('payType', params.payType);
    if (params?.deductPool) qs.set('deductPool', params.deductPool);
    if (params?.sourceType) qs.set('sourceType', params.sourceType);
    const q = qs.toString();
    return fetchApi<import('@lemail/shared-types').LeaveUsageDto[]>(
      `/leave/usages${q ? `?${q}` : ''}`,
    );
  },

  previewUsage: (dto: import('@lemail/shared-types').LeaveUsagePreviewRequestDto) =>
    fetchApi<import('@lemail/shared-types').LeaveUsagePreviewResponseDto>(
      '/leave/usages/preview',
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
    ),

  createUsage: (dto: import('@lemail/shared-types').CreateLeaveUsageDto) =>
    fetchApi<import('@lemail/shared-types').LeaveUsageDto>('/leave/usages', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  cancelUsage: (id: string, reason?: string) =>
    fetchApi<import('@lemail/shared-types').LeaveUsageDto>(`/leave/usages/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  batchAdjust: (dto: import('@lemail/shared-types').BatchLeaveAdjustDto) =>
    fetchApi<import('@lemail/shared-types').BatchLeaveAdjustResultDto>('/admin/leave/batch-adjust', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  getUserGrantHistory: (userId: string, year?: number) => {
    const qs = year !== undefined ? `?year=${year}` : '';
    return fetchApi<import('@lemail/shared-types').UserLeaveGrantHistoryDto>(
      `/admin/leave/users/${userId}/grant-history${qs}`,
    );
  },
};

export const adminBatchApi = {
  listConfigs: () =>
    fetchApi<import('@lemail/shared-types').TenantBatchConfigDto[]>('/admin/batches'),

  updateConfig: (
    code: import('@lemail/shared-types').LeaveBatchCode,
    dto: import('@lemail/shared-types').UpdateTenantBatchConfigDto,
  ) =>
    fetchApi<import('@lemail/shared-types').TenantBatchConfigDto>(`/admin/batches/${code}`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),

  listLogs: (params?: {
    batchCode?: import('@lemail/shared-types').LeaveBatchCode;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.batchCode) qs.set('batchCode', params.batchCode);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return fetchApi<import('@lemail/shared-types').TenantBatchLogDto[]>(
      `/admin/batches/logs${q ? `?${q}` : ''}`,
    );
  },

  runManual: (dto: import('@lemail/shared-types').RunLeaveBatchRequestDto) =>
    fetchApi<import('@lemail/shared-types').RunLeaveBatchResponseDto>('/admin/batches/run', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
};

export const formsApi = {
  // Categories
  listCategories: (activeOnly?: boolean) => {
    const qs = activeOnly ? '?activeOnly=true' : '';
    return fetchApi<import('@lemail/shared-types').FormCategoryDto[]>(
      `/admin/form-categories${qs}`,
    );
  },

  createCategory: (dto: import('@lemail/shared-types').CreateFormCategoryDto) =>
    fetchApi<import('@lemail/shared-types').FormCategoryDto>('/admin/form-categories', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateCategory: (id: string, dto: import('@lemail/shared-types').UpdateFormCategoryDto) =>
    fetchApi<import('@lemail/shared-types').FormCategoryDto>(`/admin/form-categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteCategory: (id: string) =>
    fetchApi<void>(`/admin/form-categories/${id}`, {
      method: 'DELETE',
    }),

  // Forms
  listForms: (params?: {
    categoryId?: string;
    status?: import('@lemail/shared-types').FormStatus;
    search?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.categoryId) qs.set('categoryId', params.categoryId);
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize));
    const q = qs.toString();
    return fetchApi<import('@lemail/shared-types').FormListResponseDto>(
      `/admin/forms${q ? `?${q}` : ''}`,
    );
  },

  getForm: (id: string) =>
    fetchApi<import('@lemail/shared-types').FormDto>(`/admin/forms/${id}`),

  createForm: (dto: import('@lemail/shared-types').CreateFormDto) =>
    fetchApi<import('@lemail/shared-types').FormDto>('/admin/forms', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateForm: (id: string, dto: import('@lemail/shared-types').UpdateFormDto) =>
    fetchApi<import('@lemail/shared-types').FormDto>(`/admin/forms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteForm: (id: string) =>
    fetchApi<void>(`/admin/forms/${id}`, {
      method: 'DELETE',
    }),

  duplicateForm: (id: string) =>
    fetchApi<import('@lemail/shared-types').FormDto>(`/admin/forms/${id}/duplicate`, {
      method: 'POST',
    }),

  publishForm: (id: string) =>
    fetchApi<import('@lemail/shared-types').FormDto>(`/admin/forms/${id}/publish`, {
      method: 'POST',
    }),

  listRevisions: (id: string) =>
    fetchApi<import('@lemail/shared-types').FormRevisionDto[]>(`/admin/forms/${id}/revisions`),

  restoreRevision: (id: string, version: number) =>
    fetchApi<import('@lemail/shared-types').FormDto>(
      `/admin/forms/${id}/revisions/${version}/restore`,
      { method: 'POST' },
    ),
};
