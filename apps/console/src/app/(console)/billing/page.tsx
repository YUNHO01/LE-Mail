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

interface StorageBreakdown {
  limitBytes: number | null;
  usedBytes: number;
  mailUsedBytes: number;
  nonMailUsedBytes: number;
  mailboxQuotaTotalBytes: number;
  effectiveAllocatedBytes: number;
  remainingBytes: number | null;
  isOverAllocated: boolean;
  services?: Array<{
    serviceCode: string;
    usedBytes: number;
    fileCount: number;
  }>;
}

const SERVICE_STORAGE_LABELS: Record<string, string> = {
  mail: '웹메일',
  desk: '업무 데스크',
  board: '사내 게시판',
  drive: '드라이브',
  calendar: '캘린더',
  approval: '전자결재',
  docs: '문서',
};

export default function ConsoleBillingPage() {
  const [sub, setSub] = useState<BillingResponse | null>(null);
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [storage, setStorage] = useState<StorageBreakdown | null>(null);

  useEffect(() => {
    fetch('/api/billing/subscription')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setSub(d))
      .catch(() => {});
    fetch('/api/billing/plans')
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => Array.isArray(d) && setPlans(d))
      .catch(() => {});
    fetch('/api/billing/storage')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setStorage(d))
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

      {storage && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">통합 스토리지 배정 현황 (방안 B 기준)</h2>
            {storage.limitBytes !== null && (storage.isOverAllocated || (storage.remainingBytes ?? 0) === 0) && (
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                {storage.isOverAllocated ? '초과 배정 · 요금제 변경 필요' : '타 서비스 여유 용량 없음'}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">메일함 배정 합계</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {formatGb(storage.mailboxQuotaTotalBytes)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">메일 실제 사용량</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {formatGb(storage.mailUsedBytes)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">타 서비스 사용량</div>
              <div className="mt-1 text-sm font-bold text-slate-900">
                {formatGb(storage.nonMailUsedBytes)}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">남은 가용 용량</div>
              <div
                className={`mt-1 text-sm font-bold ${
                  storage.limitBytes !== null && (storage.isOverAllocated || (storage.remainingBytes ?? 0) === 0)
                    ? 'text-rose-600'
                    : 'text-emerald-600'
                }`}
              >
                {storage.remainingBytes === null ? '무제한' : formatGb(storage.remainingBytes)}
              </div>
            </div>
          </div>

          {storage.services && storage.services.length > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <div className="mb-2 text-xs font-semibold text-slate-600">
                서비스별 스토리지 사용 현황
              </div>
              <div className="flex flex-wrap gap-2">
                {storage.services.map((svc) => (
                  <div
                    key={svc.serviceCode}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-slate-800">
                      {SERVICE_STORAGE_LABELS[svc.serviceCode.toLowerCase()] || svc.serviceCode}
                    </span>
                    <span className="ml-2 text-slate-600">{formatGb(svc.usedBytes)}</span>
                    <span className="ml-1.5 text-slate-400">({svc.fileCount.toLocaleString()}건)</span>
                  </div>
                ))}
              </div>
            </div>
          )}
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
