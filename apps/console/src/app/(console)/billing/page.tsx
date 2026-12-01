'use client';

import { useEffect, useState } from 'react';

interface BillingResponse {
  entitlement: {
    tenantId: string;
    planCode: string;
    planName: string;
    maxUsers: number | null;
    storageLimitBytes: number | null;
    mcpMonthlyLimit: number;
    isExpired: boolean;
  };
  usage: {
    activeUsers: number;
    storageUsedBytes: number;
    mcpMonthKey: string;
    mcpCallCount: number;
  };
}

interface PublicPlan {
  id: string;
  code: string;
  name: string;
  maxUsers: number | null;
  storageLimitTotalBytes: number | null;
  storageLimitPerUserBytes: number | null;
  mcpMonthlyLimit: number;
}

export default function ConsoleBillingPage() {
  const [sub, setSub] = useState<BillingResponse | null>(null);
  const [plans, setPlans] = useState<PublicPlan[]>([]);

  useEffect(() => {
    fetch('/api/billing/subscription')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSub(d))
      .catch(() => {});
    fetch('/api/billing/plans')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => Array.isArray(d) && setPlans(d))
      .catch(() => {});
  }, []);

  const formatGb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GB`;

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">요금제 및 사용량</h1>
        <p className="text-sm text-slate-500 mt-1">
          현재 테넌트의 구독 플랜과 좌석·스토리지·MCP 사용량을 확인합니다.
        </p>
      </div>

      {sub && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">현재 요금제</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {sub.entitlement.planName}
            </div>
            <div className="text-xs text-sky-600 mt-1">{sub.entitlement.planCode}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">활성 사용자 / 정원</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {sub.usage.activeUsers} / {sub.entitlement.maxUsers ?? '무제한'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">스토리지 사용량</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {formatGb(sub.usage.storageUsedBytes)}
              {sub.entitlement.storageLimitBytes
                ? ` / ${formatGb(sub.entitlement.storageLimitBytes)}`
                : ''}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">
              MCP 호출 ({sub.usage.mcpMonthKey})
            </div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {sub.usage.mcpCallCount.toLocaleString()} /{' '}
              {sub.entitlement.mcpMonthlyLimit.toLocaleString()}건
            </div>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">제공 요금제</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.id}
              className={`rounded-xl border p-5 bg-white ${
                sub?.entitlement.planCode === p.code
                  ? 'border-sky-500 ring-1 ring-sky-500'
                  : 'border-slate-200'
              }`}
            >
              <div className="text-base font-bold text-slate-900">{p.name}</div>
              <div className="text-xs text-slate-400 mb-3">{p.code}</div>
              <ul className="text-sm text-slate-600 space-y-1">
                <li>최대 좌석: {p.maxUsers ? `${p.maxUsers}명` : '무제한'}</li>
                <li>
                  용량:{' '}
                  {p.storageLimitTotalBytes
                    ? `기업 총 ${Math.round(p.storageLimitTotalBytes / 1024 ** 3)}GB`
                    : p.storageLimitPerUserBytes
                      ? `1인당 ${Math.round(p.storageLimitPerUserBytes / 1024 ** 3)}GB`
                      : '협의'}
                </li>
                <li>MCP 월 한도: {p.mcpMonthlyLimit.toLocaleString()}건</li>
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
