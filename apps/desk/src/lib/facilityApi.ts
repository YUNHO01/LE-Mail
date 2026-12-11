import type {
  ApproveFacilityBookingRequest,
  CancelFacilityBookingRequest,
  CreateFacilityBookingRequest,
  CreateFacilityBookingResponse,
  DeskFacilityListQuery,
  FacilityBookingDetailDto,
  FacilityBookingDto,
  FacilityBookingHistoryDto,
  FacilityBookingListResponse,
  FacilityDetailDto,
  FacilityDto,
  FacilityGroupDto,
  FacilityTimelineQuery,
  FacilityTimelineResponse,
  MyFacilityBookingListQuery,
  PendingApprovalListQuery,
  RejectFacilityBookingRequest,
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

export class FacilityApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'FacilityApiError';
    this.status = status;
  }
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
    throw new FacilityApiError(err.message || `요청 실패 (${res.status})`, res.status);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const facilityApi = {
  listGroups: () => request<FacilityGroupDto[]>('/desk/facility-groups'),

  listFacilities: (query?: DeskFacilityListQuery) => {
    const sp = new URLSearchParams();
    if (query?.groupId) sp.set('groupId', query.groupId);
    if (query?.status) sp.set('status', query.status);
    if (query?.search?.trim()) sp.set('search', query.search.trim());
    if (query?.onlyManageable !== undefined) {
      sp.set('onlyManageable', String(query.onlyManageable));
    }
    const qs = sp.toString();
    return request<FacilityDto[]>(`/desk/facilities${qs ? `?${qs}` : ''}`);
  },

  getFacility: (id: string) =>
    request<FacilityDetailDto>(`/desk/facilities/${encodeURIComponent(id)}`),

  getTimeline: (query: FacilityTimelineQuery) => {
    const sp = new URLSearchParams();
    sp.set('startAt', query.startAt);
    sp.set('endAt', query.endAt);
    if (query.facilityId) sp.set('facilityId', query.facilityId);
    if (query.groupId) sp.set('groupId', query.groupId);
    return request<FacilityTimelineResponse>(
      `/desk/facility-bookings/timeline?${sp.toString()}`,
    );
  },

  createBooking: (body: CreateFacilityBookingRequest) =>
    request<CreateFacilityBookingResponse>('/desk/facility-bookings', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listMyBookings: (query?: MyFacilityBookingListQuery) => {
    const sp = new URLSearchParams();
    if (query?.status) sp.set('status', query.status);
    if (query?.upcomingOnly !== undefined) {
      sp.set('upcomingOnly', String(query.upcomingOnly));
    }
    if (query?.startFrom) sp.set('startFrom', query.startFrom);
    if (query?.endTo) sp.set('endTo', query.endTo);
    if (query?.page) sp.set('page', String(query.page));
    if (query?.pageSize) sp.set('pageSize', String(query.pageSize));
    const qs = sp.toString();
    return request<FacilityBookingListResponse>(
      `/desk/facility-bookings/my${qs ? `?${qs}` : ''}`,
    );
  },

  getBooking: (id: string) =>
    request<FacilityBookingDetailDto>(`/desk/facility-bookings/${encodeURIComponent(id)}`),

  listBookingHistories: (id: string) =>
    request<FacilityBookingHistoryDto[]>(
      `/desk/facility-bookings/${encodeURIComponent(id)}/histories`,
    ),

  cancelBooking: (id: string, body: CancelFacilityBookingRequest) =>
    request<FacilityBookingDto>(
      `/desk/facility-bookings/${encodeURIComponent(id)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  listPendingApprovals: (query?: PendingApprovalListQuery) => {
    const sp = new URLSearchParams();
    if (query?.facilityId) sp.set('facilityId', query.facilityId);
    if (query?.page) sp.set('page', String(query.page));
    if (query?.pageSize) sp.set('pageSize', String(query.pageSize));
    const qs = sp.toString();
    return request<FacilityBookingListResponse>(
      `/desk/facility-bookings/pending-approvals${qs ? `?${qs}` : ''}`,
    );
  },

  approveBooking: (id: string, body?: ApproveFacilityBookingRequest) =>
    request<FacilityBookingDto>(
      `/desk/facility-bookings/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      },
    ),

  rejectBooking: (id: string, body: RejectFacilityBookingRequest) =>
    request<FacilityBookingDto>(
      `/desk/facility-bookings/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),
};
