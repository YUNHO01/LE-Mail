import type {
  CreateVisitorBlacklistRequest,
  CreateVisitorTermRequest,
  UpsertVisitorPolicyRequest,
  VisitorAuditLogDto,
  VisitorBlacklistDto,
  VisitorPolicyDto,
  VisitorSiteDto,
  VisitorStaffRoleDto,
  VisitorTermDto,
  VisitorZoneDto,
} from '@lemail/shared-types';
import { fetchApi } from './api';

export interface VisitorLedgerItemDto {
  id: string;
  reservationCode: string;
  visitType: string;
  status: string;
  siteId: string;
  siteName: string;
  zoneId: string;
  zoneName: string;
  hostUserId: string;
  hostName: string;
  visitorName: string;
  visitorCompany: string | null;
  visitorEmail: string;
  visitorPhone: string;
  purpose: string;
  vehicleNumber: string | null;
  plannedStartAt: string;
  plannedEndAt: string;
  passBadgeNumber: string | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  terminatedReason: string | null;
  piiMaskedAt: string | null;
  createdAt: string;
}

export interface VisitorLedgerListResponse {
  items: VisitorLedgerItemDto[];
  total: number;
  page: number;
  pageSize: number;
}

export const adminVisitorsApi = {
  // Facility Groups enabled for Visitor Management (read-only projection)
  listSites: () => fetchApi<VisitorSiteDto[]>('/admin/visitors/sites'),

  // Facilities under Visitor-Management-enabled Groups (read-only projection)
  listZones: (siteId?: string) =>
    fetchApi<VisitorZoneDto[]>(
      siteId ? `/admin/visitors/zones?siteId=${encodeURIComponent(siteId)}` : '/admin/visitors/zones',
    ),

  // Policies
  listPolicies: () => fetchApi<VisitorPolicyDto[]>('/admin/visitors/policies'),
  upsertPolicy: (dto: UpsertVisitorPolicyRequest) =>
    fetchApi<VisitorPolicyDto>('/admin/visitors/policies', {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),

  // Terms
  listTerms: () => fetchApi<VisitorTermDto[]>('/admin/visitors/terms'),
  createTerm: (dto: CreateVisitorTermRequest) =>
    fetchApi<VisitorTermDto>('/admin/visitors/terms', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  activateTerm: (id: string) =>
    fetchApi<VisitorTermDto>(`/admin/visitors/terms/${id}/activate`, { method: 'POST' }),

  // Blacklist
  listBlacklist: () => fetchApi<VisitorBlacklistDto[]>('/admin/visitors/blacklist'),
  createBlacklist: (dto: CreateVisitorBlacklistRequest) =>
    fetchApi<VisitorBlacklistDto>('/admin/visitors/blacklist', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  toggleBlacklist: (id: string, isActive: boolean) =>
    fetchApi<VisitorBlacklistDto>(`/admin/visitors/blacklist/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  deleteBlacklist: (id: string) =>
    fetchApi<void>(`/admin/visitors/blacklist/${id}`, { method: 'DELETE' }),

  // Staff roles
  listStaffRoles: () => fetchApi<VisitorStaffRoleDto[]>('/admin/visitors/staff-roles'),
  createStaffRole: (dto: { userId: string; roleType: string; siteId?: string | null }) =>
    fetchApi<VisitorStaffRoleDto>('/admin/visitors/staff-roles', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  deleteStaffRole: (id: string) =>
    fetchApi<void>(`/admin/visitors/staff-roles/${id}`, { method: 'DELETE' }),

  // Ledger
  listRequests: (params: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') sp.set(k, String(v));
    });
    const qs = sp.toString();
    return fetchApi<VisitorLedgerListResponse>(
      `/admin/visitors/requests${qs ? `?${qs}` : ''}`,
    );
  },
  getAuditLogs: (id: string) =>
    fetchApi<VisitorAuditLogDto[]>(`/admin/visitors/requests/${id}/audit-logs`),
  forceCancelRequest: (id: string, reason: string) =>
    fetchApi<{ ok: boolean }>(`/admin/visitors/requests/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
};
