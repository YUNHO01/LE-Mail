import type {
  AdminFacilityBookingListQuery,
  AdminFacilityListQuery,
  ApproveFacilityBookingRequest,
  CancelFacilityBookingRequest,
  CreateFacilityGroupRequest,
  CreateFacilityRequest,
  FacilityBookingDetailDto,
  FacilityBookingDto,
  FacilityBookingHistoryDto,
  FacilityBookingListResponse,
  FacilityDetailDto,
  FacilityGroupDto,
  FacilityListResponse,
  FacilityManagerDto,
  RejectFacilityBookingRequest,
  ReorderFacilityGroupsRequest,
  SetFacilityManagersRequest,
  UpdateFacilityGroupRequest,
  UpdateFacilityRequest,
} from '@lemail/shared-types';
import { fetchApi } from './api';

export const adminFacilityGroupsApi = {
  list: (includeInactive = true) =>
    fetchApi<FacilityGroupDto[]>(
      `/admin/facility-groups?includeInactive=${includeInactive ? 'true' : 'false'}`,
    ),

  create: (dto: CreateFacilityGroupRequest) =>
    fetchApi<FacilityGroupDto>('/admin/facility-groups', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  update: (id: string, dto: UpdateFacilityGroupRequest) =>
    fetchApi<FacilityGroupDto>(`/admin/facility-groups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  reorder: (dto: ReorderFacilityGroupsRequest) =>
    fetchApi<void>('/admin/facility-groups/reorder', {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),

  delete: (id: string) =>
    fetchApi<void>(`/admin/facility-groups/${id}`, {
      method: 'DELETE',
    }),
};

export const adminFacilitiesApi = {
  list: (query?: AdminFacilityListQuery) => {
    const sp = new URLSearchParams();
    if (query?.groupId) sp.set('groupId', query.groupId);
    if (query?.status) sp.set('status', query.status);
    if (query?.approvalPolicy) sp.set('approvalPolicy', query.approvalPolicy);
    if (query?.search) sp.set('search', query.search);
    if (query?.page !== undefined) sp.set('page', String(query.page));
    if (query?.pageSize !== undefined) sp.set('pageSize', String(query.pageSize));
    const qs = sp.toString();
    return fetchApi<FacilityListResponse>(`/admin/facilities${qs ? `?${qs}` : ''}`);
  },

  get: (id: string) => fetchApi<FacilityDetailDto>(`/admin/facilities/${id}`),

  create: (dto: CreateFacilityRequest) =>
    fetchApi<FacilityDetailDto>('/admin/facilities', {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  update: (id: string, dto: UpdateFacilityRequest) =>
    fetchApi<FacilityDetailDto>(`/admin/facilities/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    }),

  delete: (id: string) =>
    fetchApi<void>(`/admin/facilities/${id}`, {
      method: 'DELETE',
    }),

  getManagers: (id: string) =>
    fetchApi<FacilityManagerDto[]>(`/admin/facilities/${id}/managers`),

  setManagers: (id: string, dto: SetFacilityManagersRequest) =>
    fetchApi<FacilityManagerDto[]>(`/admin/facilities/${id}/managers`, {
      method: 'PUT',
      body: JSON.stringify(dto),
    }),
};

export const adminFacilityBookingsApi = {
  list: (query?: AdminFacilityBookingListQuery) => {
    const sp = new URLSearchParams();
    if (query?.facilityId) sp.set('facilityId', query.facilityId);
    if (query?.groupId) sp.set('groupId', query.groupId);
    if (query?.status) sp.set('status', query.status);
    if (query?.requesterId) sp.set('requesterId', query.requesterId);
    if (query?.startFrom) sp.set('startFrom', query.startFrom);
    if (query?.endTo) sp.set('endTo', query.endTo);
    if (query?.search) sp.set('search', query.search);
    if (query?.page !== undefined) sp.set('page', String(query.page));
    if (query?.pageSize !== undefined) sp.set('pageSize', String(query.pageSize));
    const qs = sp.toString();
    return fetchApi<FacilityBookingListResponse>(`/admin/facility-bookings${qs ? `?${qs}` : ''}`);
  },

  get: (id: string) => fetchApi<FacilityBookingDetailDto>(`/admin/facility-bookings/${id}`),

  histories: (id: string) =>
    fetchApi<FacilityBookingHistoryDto[]>(`/admin/facility-bookings/${id}/histories`),

  approve: (id: string, dto?: ApproveFacilityBookingRequest) =>
    fetchApi<FacilityBookingDto>(`/admin/facility-bookings/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(dto ?? {}),
    }),

  reject: (id: string, dto: RejectFacilityBookingRequest) =>
    fetchApi<FacilityBookingDto>(`/admin/facility-bookings/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),

  cancel: (id: string, dto: CancelFacilityBookingRequest) =>
    fetchApi<FacilityBookingDto>(`/admin/facility-bookings/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
};
