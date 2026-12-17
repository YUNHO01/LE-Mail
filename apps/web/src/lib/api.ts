import type {
  DepartmentDto,
  FacilityDto,
  PushSettingsResponse,
  PushSubscriptionItem,
  RegisterPushSubscriptionDto,
  UpdatePushSettingsDto,
  VapidPublicKeyResponse,
} from '@lemail/shared-types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';

export async function fetchApi<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}/api${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    credentials: 'include',
    headers: {
      ...headers,
      ...options?.headers,
    },
  });

  if (!response.ok) {
    if (response.status === 401) {
      // 세션 만료 또는 미인증 에러 발생 시 로컬 세션 클리어 및 로그인 페이지 이동
      if (typeof window !== 'undefined') {
        localStorage.removeItem('lemail_token');
        localStorage.removeItem('lemail_user');
        if (
          !window.location.pathname.startsWith('/login') &&
          !window.location.pathname.startsWith('/oauth/')
        ) {
          window.location.href = '/login?reason=session_expired';
        }
      }
    }

    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.message || `API request failed with status ${response.status}`);
  }

  return response.json();
}

export const facilityApi = {
  listFacilities: () =>
    fetchApi<FacilityDto[]>('/desk/facilities?status=ACTIVE'),
};

export const contactsApi = {
  getContacts: (params?: {
    search?: string;
    groupId?: string;
    page?: number;
    limit?: number;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.search) searchParams.set('search', params.search);
    if (params?.groupId) searchParams.set('groupId', params.groupId);
    if (params?.page) searchParams.set('page', String(params.page));
    if (params?.limit) searchParams.set('limit', String(params.limit));
    const qs = searchParams.toString();
    return fetchApi<{
      items: import('@lemail/shared-types').ContactDto[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/contacts${qs ? `?${qs}` : ''}`);
  },

  getCompanyUsers: (departmentId?: string) => {
    const qs = departmentId ? `?departmentId=${encodeURIComponent(departmentId)}` : '';
    return fetchApi<import('@lemail/shared-types').UserDto[]>(`/contacts/company-users${qs}`);
  },

  getContactById: (id: string) =>
    fetchApi<import('@lemail/shared-types').ContactDto>(`/contacts/${id}`),

  createContact: (dto: import('@lemail/shared-types').CreateContactDto) =>
    fetchApi<import('@lemail/shared-types').ContactDto>('/contacts', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateContact: (id: string, dto: import('@lemail/shared-types').UpdateContactDto) =>
    fetchApi<import('@lemail/shared-types').ContactDto>(`/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteContact: (id: string) =>
    fetchApi<{ success: boolean; id: string }>(`/contacts/${id}`, {
      method: 'DELETE',
    }),

  bulkDeleteContacts: (ids: string[]) =>
    fetchApi<{ success: boolean; count: number }>('/contacts/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  toggleStar: (id: string) =>
    fetchApi<import('@lemail/shared-types').ContactDto>(`/contacts/${id}/star`, {
      method: 'PATCH',
    }),

  search: (q: string) =>
    fetchApi<import('@lemail/shared-types').ContactSearchResultDto[]>(
      `/contacts/search?q=${encodeURIComponent(q)}`,
    ),

  checkEmails: (emails: string[]) =>
    fetchApi<import('@lemail/shared-types').CheckContactEmailsResponseDto>(
      '/contacts/check-emails',
      {
        method: 'POST',
        body: JSON.stringify({ emails }),
      },
    ),

  getGroups: () =>
    fetchApi<import('@lemail/shared-types').ContactGroupDto[]>('/contacts/groups'),

  createGroup: (dto: import('@lemail/shared-types').CreateContactGroupDto) =>
    fetchApi<import('@lemail/shared-types').ContactGroupDto>('/contacts/groups', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateGroup: (id: string, dto: import('@lemail/shared-types').UpdateContactGroupDto) =>
    fetchApi<import('@lemail/shared-types').ContactGroupDto>(`/contacts/groups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteGroup: (id: string) =>
    fetchApi<{ success: boolean; id: string }>(`/contacts/groups/${id}`, {
      method: 'DELETE',
    }),

  importContacts: (dto: {
    fileContent: string;
    filename: string;
    duplicateAction?: import('@lemail/shared-types').DuplicateContactAction;
  }) =>
    fetchApi<import('@lemail/shared-types').ImportContactsResultDto>('/contacts/import', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
};

export const calendarApi = {
  getCalendars: () =>
    fetchApi<import('@lemail/shared-types').CalendarDto[]>('/calendar/calendars'),

  createCalendar: (dto: import('@lemail/shared-types').CreateCalendarDto) =>
    fetchApi<import('@lemail/shared-types').CalendarDto>('/calendar/calendars', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateCalendar: (id: string, dto: import('@lemail/shared-types').UpdateCalendarDto) =>
    fetchApi<import('@lemail/shared-types').CalendarDto>(`/calendar/calendars/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteCalendar: (id: string) =>
    fetchApi<{ deleted: boolean }>(`/calendar/calendars/${id}`, {
      method: 'DELETE',
    }),

  getEvents: (params?: {
    start?: string;
    end?: string;
    calendarIds?: string[];
    search?: string;
  }) => {
    const searchParams = new URLSearchParams();
    if (params?.start) searchParams.set('start', params.start);
    if (params?.end) searchParams.set('end', params.end);
    if (params?.calendarIds && params.calendarIds.length > 0) {
      searchParams.set('calendarIds', params.calendarIds.join(','));
    }
    if (params?.search) searchParams.set('search', params.search);
    const qs = searchParams.toString();
    return fetchApi<import('@lemail/shared-types').CalendarEventDto[]>(
      `/calendar/events${qs ? `?${qs}` : ''}`,
    );
  },

  createEvent: (dto: import('@lemail/shared-types').CreateCalendarEventDto) =>
    fetchApi<import('@lemail/shared-types').CalendarEventDto>('/calendar/events', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateEvent: (id: string, dto: import('@lemail/shared-types').UpdateCalendarEventDto) =>
    fetchApi<import('@lemail/shared-types').CalendarEventDto>(`/calendar/events/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  deleteEvent: (id: string) =>
    fetchApi<{ deleted: boolean }>(`/calendar/events/${id}`, {
      method: 'DELETE',
    }),

  importIcs: (icsContent: string, calendarId?: string) =>
    fetchApi<{ imported: number }>('/calendar/import-ics', {
      method: 'POST',
      body: JSON.stringify({ icsContent, calendarId }),
    }),

  exportIcs: async (params?: { start?: string; end?: string; calendarIds?: string[] }) => {
    const searchParams = new URLSearchParams();
    if (params?.start) searchParams.set('start', params.start);
    if (params?.end) searchParams.set('end', params.end);
    if (params?.calendarIds && params.calendarIds.length > 0) {
      searchParams.set('calendarIds', params.calendarIds.join(','));
    }
    const qs = searchParams.toString();
    const res = await fetch(`${API_BASE_URL}/api/calendar/export-ics${qs ? `?${qs}` : ''}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error('ICS 내보내기에 실패했습니다.');
    }
    return res.blob();
  },
};

export interface DepartmentTreeNodeDto extends DepartmentDto {
  tenantId?: string | null;
  tenantName?: string | null;
  userCount: number;
  children: DepartmentTreeNodeDto[];
}

export const orgApi = {
  getDepartments: (includeInactive = false) =>
    fetchApi<DepartmentDto[]>(
      `/org/departments${includeInactive ? '?includeInactive=true' : ''}`,
    ),

  getDepartmentTree: (includeInactive = false, includeShared = false) => {
    const params = new URLSearchParams();
    if (includeInactive) params.set('includeInactive', 'true');
    if (includeShared) params.set('includeShared', 'true');
    const qs = params.toString();
    return fetchApi<DepartmentTreeNodeDto[]>(`/org/departments/tree${qs ? `?${qs}` : ''}`);
  },
};

export const pushApi = {
  getVapidPublicKey: () =>
    fetchApi<VapidPublicKeyResponse>('/push/vapid-public-key'),

  getSettingsAndSubscriptions: () =>
    fetchApi<PushSettingsResponse>('/push/subscriptions'),

  registerSubscription: (dto: RegisterPushSubscriptionDto) =>
    fetchApi<PushSubscriptionItem>('/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  removeSubscription: (id: string) =>
    fetchApi<{ success: boolean }>(`/push/subscriptions/${id}`, {
      method: 'DELETE',
    }),

  updateSettings: (dto: UpdatePushSettingsDto) =>
    fetchApi<PushSettingsResponse>('/push/settings', {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  sendTestNotification: () =>
    fetchApi<{ sent: number; failed: number }>('/push/test', {
      method: 'POST',
    }),
};



