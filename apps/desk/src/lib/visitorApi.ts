import type {
  CreateVisitorRequest,
  PublicVisitorPassDto,
  PublicVisitorPreRegisterRequest,
  PublicWalkInRegisterRequest,
  PublicWalkInSiteInfoDto,
  ReceptionDashboardSummaryDto,
  ReceptionDispatchWalkInRequest,
  UpdateVisitorRequest,
  VisitorApproveRequest,
  VisitorCheckInRequest,
  VisitorRequestDetailDto,
  VisitorRequestDto,
  VisitorSiteDto,
  VisitorZoneDto,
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

export class VisitorApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'VisitorApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit, withAuth = true): Promise<T> {
  const res = await fetch(`/api${path}`, {
    cache: 'no-store',
    ...init,
    headers: {
      ...(withAuth ? authHeaders() : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new VisitorApiError(body.message || `API Error: ${res.status}`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export interface VisitorMetaResponse {
  sites: VisitorSiteDto[];
  zones: VisitorZoneDto[];
  isSecurityApprover: boolean;
  isReceptionist: boolean;
  pendingApprovalCount: number;
  requireDeviceDeclaration: boolean;
  allowVehicleRegistration: boolean;
}

export interface ReceptionDashboardResponse {
  summary: ReceptionDashboardSummaryDto;
  items: VisitorRequestDto[];
}

export interface WalkInCreatePayload {
  siteId: string;
  zoneId: string;
  hostUserId: string;
  visitorName: string;
  visitorCompany?: string | null;
  visitorEmail: string;
  visitorPhone: string;
  purpose: string;
  vehicleNumber?: string | null;
  devices?: { name: string; serialNumber?: string; quantity?: number }[];
  noDevices?: boolean;
  passBadgeNumber?: string | null;
  idVerified: boolean;
  devicesVerified: boolean;
}

export const visitorApi = {
  getMeta: () => request<VisitorMetaResponse>('/desk/visitors/meta'),

  listMyVisitors: (params?: { status?: string; search?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.search) sp.set('search', params.search);
    const qs = sp.toString();
    return request<VisitorRequestDto[]>(`/desk/visitors/requests${qs ? `?${qs}` : ''}`);
  },

  getDetail: (id: string) => request<VisitorRequestDetailDto>(`/desk/visitors/requests/${id}`),

  createInvite: (dto: CreateVisitorRequest) =>
    request<VisitorRequestDetailDto>('/desk/visitors/requests', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  updateInvite: (id: string, dto: UpdateVisitorRequest) =>
    request<VisitorRequestDetailDto>(`/desk/visitors/requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  cancelInvite: (id: string, reason: string) =>
    request<{ ok: boolean }>(`/desk/visitors/requests/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  listPendingApprovals: () => request<VisitorRequestDto[]>('/desk/visitors/approvals'),

  approveRequest: (id: string, dto?: VisitorApproveRequest) =>
    request<{ ok: boolean; status: string }>(`/desk/visitors/requests/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(dto ?? {}),
    }),

  rejectRequest: (id: string, reason: string) =>
    request<{ ok: boolean; status: string }>(`/desk/visitors/requests/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getReceptionDashboard: (params?: {
    date?: string;
    siteId?: string;
    status?: string;
    search?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params?.date) sp.set('date', params.date);
    if (params?.siteId) sp.set('siteId', params.siteId);
    if (params?.status) sp.set('status', params.status);
    if (params?.search) sp.set('search', params.search);
    const qs = sp.toString();
    return request<ReceptionDashboardResponse>(
      `/desk/visitors/reception/dashboard${qs ? `?${qs}` : ''}`,
    );
  },

  checkIn: (id: string, dto: VisitorCheckInRequest) =>
    request<{ ok: boolean }>(`/desk/visitors/reception/${id}/check-in`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  checkOut: (id: string) =>
    request<{ ok: boolean }>(`/desk/visitors/reception/${id}/check-out`, {
      method: 'POST',
    }),

  createWalkIn: (dto: WalkInCreatePayload) =>
    request<VisitorRequestDetailDto>('/desk/visitors/reception/walk-in', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  getReceptionWalkInQr: (siteId: string) =>
    request<{ siteId: string; siteName: string; token: string; walkInUrl: string }>(
      `/desk/visitors/reception/walk-in-qr/${encodeURIComponent(siteId)}`,
    ),

  dispatchWalkIn: (id: string, dto: ReceptionDispatchWalkInRequest) =>
    request<VisitorRequestDetailDto>(
      `/desk/visitors/reception/requests/${encodeURIComponent(id)}/dispatch`,
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
    ),

  addVisitorToContacts: (dto: {
    name: string;
    company?: string | null;
    position?: string | null;
    email?: string;
    phone?: string;
  }) =>
    request<{ id: string }>('/contacts', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  // Public token endpoints (no login required)
  getPublicPass: (token: string) =>
    request<PublicVisitorPassDto>(`/public/visitors/pass/${encodeURIComponent(token)}`, undefined, false),

  submitPublicPass: (token: string, dto: PublicVisitorPreRegisterRequest) =>
    request<PublicVisitorPassDto>(
      `/public/visitors/pass/${encodeURIComponent(token)}`,
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
      false,
    ),

  getPublicWalkInSite: (siteToken: string) =>
    request<PublicWalkInSiteInfoDto>(
      `/public/visitors/walk-in/${encodeURIComponent(siteToken)}`,
      undefined,
      false,
    ),

  submitPublicWalkIn: (siteToken: string, dto: PublicWalkInRegisterRequest) =>
    request<{ ok: boolean; id: string; reservationCode: string; status: string }>(
      `/public/visitors/walk-in/${encodeURIComponent(siteToken)}`,
      {
        method: 'POST',
        body: JSON.stringify(dto),
      },
      false,
    ),
};
