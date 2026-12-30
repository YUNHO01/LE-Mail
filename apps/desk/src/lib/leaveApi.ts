import type {
  LeaveUsageDto,
  UserLeaveBalanceDto,
  UserLeaveGrantHistoryDto,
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

export class LeaveApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'LeaveApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    cache: 'no-store',
    ...init,
    headers: {
      ...authHeaders(),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new LeaveApiError(body.message || `API Error: ${res.status}`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const leaveApi = {
  getMyBalance: (userId: string, year?: number) => {
    const qs = year !== undefined ? `?year=${year}` : '';
    return request<UserLeaveBalanceDto>(
      `/leave/users/${encodeURIComponent(userId)}/balance${qs}`,
    );
  },

  listMyUsages: (params?: {
    year?: number;
    payType?: string;
    deductPool?: string;
    status?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.year !== undefined) qs.set('year', String(params.year));
    if (params?.payType) qs.set('payType', params.payType);
    if (params?.deductPool) qs.set('deductPool', params.deductPool);
    if (params?.status) qs.set('status', params.status);
    const q = qs.toString();
    return request<LeaveUsageDto[]>(`/leave/usages${q ? `?${q}` : ''}`);
  },

  getMyGrantHistory: (userId: string, year?: number) => {
    const qs = year !== undefined ? `?year=${year}` : '';
    return request<UserLeaveGrantHistoryDto>(
      `/leave/users/${encodeURIComponent(userId)}/grant-history${qs}`,
    );
  },
};
