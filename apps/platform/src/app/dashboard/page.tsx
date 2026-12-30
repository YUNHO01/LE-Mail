'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import {
  LatencyResourceChart,
  TrafficPoint,
  TrafficStackedChart,
} from '@/components/MonitoringCharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Clock,
  Cpu,
  HardDrive,
  Layers,
  Mail,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';

interface Overview {
  deploymentMode: string;
  totalTenants: number;
  activeTenants: number;
  totalUsers: number;
  totalStorageBytes: number;
  totalMails: number;
}

interface ApiInstanceInfo {
  instanceId: string;
  memMb: number;
  cpuPct: number;
  uptimeSeconds: number;
}

interface ImapInstanceInfo {
  instanceId: string;
  activeConnections: number;
  maxConnections: number;
  isHealthy: boolean;
}

interface InfraOverview {
  uptimeSeconds: number;
  instanceCount?: number;
  apiInstances?: ApiInstanceInfo[];
  memory: {
    rssMb: number;
    heapUsedMb: number;
  };
  queue: {
    queueName: string;
    counts: {
      waiting: number;
      active: number;
      completed: number;
      failed: number;
      delayed: number;
    };
  };
  imap: {
    activeConnections: number;
    maxConnections: number;
    isHealthy: boolean;
    instanceCount?: number;
    instances?: ImapInstanceInfo[];
  };
  clamav: {
    enabled: boolean;
    host: string;
    port: number;
    isHealthy: boolean;
    latencyMs: number;
  };
}

interface TrafficResponse {
  range: string;
  stepMinutes: number;
  summary: {
    totalRequests: number;
    s2xx: number;
    s3xx: number;
    s4xx: number;
    s5xx: number;
    totalErrors: number;
    errorRatePct: number;
    avgLatencyMs: number;
    currentRpm: number;
  };
  series: TrafficPoint[];
}

interface UsageItem {
  route: string;
  method: string;
  path: string;
  totalCalls: number;
  errorCalls: number;
  errorRatePct: number;
}

interface ErrorLogItem {
  id: string;
  requestId: string;
  method: string;
  routePattern: string;
  requestPath: string;
  statusCode: number;
  errorType: string;
  errorMessage: string;
  latencyMs: number;
  clientIp: string | null;
  userAgent?: string | null;
  createdAt: string;
}

type TimeRange = '15m' | '1h' | '6h' | '24h' | '2d' | '3d';

const TIME_RANGES: { value: TimeRange; label: string }[] = [
  { value: '15m', label: '15m' },
  { value: '1h', label: '1h' },
  { value: '6h', label: '6h' },
  { value: '24h', label: '24h' },
  { value: '2d', label: '2d' },
  { value: '3d', label: '3d' },
];

const REFRESH_OPTIONS = [
  { value: 5000, label: '5s' },
  { value: 10000, label: '10s' },
  { value: 30000, label: '30s' },
  { value: 0, label: 'Off' },
];

function formatBytes(bytes: number) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

function formatDateTime(iso: string) {
  try {
    return new Date(iso).toLocaleString('ko-KR', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

function methodBadgeClass(method: string) {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-sky-500/15 text-sky-400 border-sky-500/30';
    case 'POST':
      return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    case 'PUT':
    case 'PATCH':
      return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
    case 'DELETE':
      return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
    default:
      return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
  }
}

function statusBadgeClass(status: number) {
  if (status >= 500) return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
  if (status >= 400) return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
  return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
}

export default function SystemMonitoringPage() {
  const router = useRouter();
  const [range, setRange] = useState<TimeRange>('1h');
  const [refreshMs, setRefreshMs] = useState<number>(10000);
  const [loading, setLoading] = useState(true);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [infra, setInfra] = useState<InfraOverview | null>(null);
  const [traffic, setTraffic] = useState<TrafficResponse | null>(null);
  const [usage, setUsage] = useState<UsageItem[]>([]);

  // Error logs state (15 days retention)
  const [errorStatusFilter, setErrorStatusFilter] = useState<'all' | '4xx' | '5xx'>('5xx');
  const [errorSearch, setErrorSearch] = useState('');
  const [errorPage, setErrorPage] = useState(1);
  const [errors, setErrors] = useState<ErrorLogItem[]>([]);
  const [errorTotal, setErrorTotal] = useState(0);
  const [selectedError, setSelectedError] = useState<ErrorLogItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showInstances, setShowInstances] = useState(false);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const errParams = new URLSearchParams({
        page: String(errorPage),
        limit: '10',
        status: errorStatusFilter,
      });
      if (errorSearch.trim()) {
        errParams.set('search', errorSearch.trim());
      }

      const [ovRes, infraRes, trafficRes, usageRes, errRes] = await Promise.all([
        fetch('/api/platform/overview'),
        fetch('/api/platform/monitoring/infra'),
        fetch(`/api/platform/monitoring/traffic?range=${range}`),
        fetch(`/api/platform/monitoring/usage?range=${range}`),
        fetch(`/api/platform/monitoring/errors?${errParams.toString()}`),
      ]);

      const responses = [ovRes, infraRes, trafficRes, usageRes, errRes];
      if (responses.some((r) => r.status === 401 || r.status === 403)) {
        router.push('/login');
        return;
      }

      if (ovRes.ok) setOverview(await ovRes.json());
      if (infraRes.ok) setInfra(await infraRes.json());
      if (trafficRes.ok) setTraffic(await trafficRes.json());
      if (usageRes.ok) {
        const uData = await usageRes.json();
        setUsage(uData.items ?? []);
      }
      if (errRes.ok) {
        const eData = await errRes.json();
        setErrors(eData.items ?? []);
        setErrorTotal(eData.total ?? 0);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [router, range, errorPage, errorStatusFilter, errorSearch]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  useEffect(() => {
    if (!refreshMs) return;
    const timer = setInterval(loadMetrics, refreshMs);
    return () => clearInterval(timer);
  }, [loadMetrics, refreshMs]);

  const openErrorDetail = async (item: ErrorLogItem) => {
    setSelectedError(item);
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/platform/monitoring/errors/${item.id}`);
      if (res.ok) {
        setSelectedError(await res.json());
      }
    } catch {
      // keep summary item if detail fetch fails
    } finally {
      setDetailLoading(false);
    }
  };

  const maxUsageCalls = Math.max(1, ...usage.map((u) => u.totalCalls));
  const totalErrorPages = Math.max(1, Math.ceil(errorTotal / 10));

  return (
    <PlatformShell>
      <div className="space-y-6">
        {/* Header & Grafana-style Toolbar */}
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-3 border-b border-black/[0.06]">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">시스템 모니터링</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                트래픽 3일 · 오류 로그 15일 보관
              </span>
            </div>
            <p className="text-sm text-[#86868b] mt-1">
              API 호출 트래픽(Redis 3일 집계), 오류 상세(보안정보 제외 15일 보관), 인프라 및 테넌트 사용량을 실시간 관제합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Time range selector (up to 2d, 3d) */}
            <div className="inline-flex items-center rounded-lg border border-black/[0.08] bg-white p-0.5 shadow-xs">
              <Clock className="h-3.5 w-3.5 text-[#86868b] ml-2 mr-1.5" />
              {TIME_RANGES.map((tr) => (
                <button
                  key={tr.value}
                  onClick={() => setRange(tr.value)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                    range === tr.value
                      ? 'bg-[#0071e3] text-white shadow-xs'
                      : 'text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-black/[0.04]'
                  }`}
                >
                  {tr.label}
                </button>
              ))}
            </div>

            {/* Auto-refresh interval */}
            <select
              value={refreshMs}
              onChange={(e) => setRefreshMs(Number(e.target.value))}
              aria-label="자동 새로고침 주기"
              className="rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] shadow-xs outline-none"
            >
              {REFRESH_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  자동갱신: {opt.label}
                </option>
              ))}
            </select>

            <button
              onClick={loadMetrics}
              disabled={loading}
              className="btn btn-secondary gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>새로고침</span>
            </button>
          </div>
        </div>

        {/* 1. API & 플랫폼 핵심 KPI */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-white shadow-sm">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>API 호출 ({range})</span>
              <Zap className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono">
              {(traffic?.summary.totalRequests ?? 0).toLocaleString()}
            </div>
            <div className="mt-1 text-[11px] text-sky-400 font-mono">
              현재 {traffic?.summary.currentRpm ?? 0} req/min
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-white shadow-sm">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>오류율 ({range})</span>
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono">
              {traffic?.summary.errorRatePct ?? 0}%
            </div>
            <div className="mt-1 text-[11px] font-mono">
              <span className="text-amber-400">4xx: {traffic?.summary.s4xx ?? 0}</span>
              <span className="text-slate-600 mx-1.5">|</span>
              <span className="text-rose-400">5xx: {traffic?.summary.s5xx ?? 0}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-white shadow-sm">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>평균 응답시간</span>
              <Activity className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono">
              {traffic?.summary.avgLatencyMs ?? 0} <span className="text-sm font-normal text-slate-400">ms</span>
            </div>
            <div className="mt-1 text-[11px] text-emerald-400 font-mono">
              2xx 정상: {(traffic?.summary.s2xx ?? 0).toLocaleString()}건
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs text-[#86868b]">
              <span>활성 테넌트 / 사용자</span>
              <Users className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="mt-2 text-xl font-bold text-[#1d1d1f]">
              {overview ? `${overview.activeTenants}/${overview.totalTenants}` : '-'}
            </div>
            <div className="mt-1 text-[11px] text-[#86868b]">
              사용자 {overview ? overview.totalUsers.toLocaleString() : '-'}명
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs text-[#86868b]">
              <span>누적 스토리지</span>
              <HardDrive className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-xl font-bold text-[#1d1d1f]">
              {overview ? formatBytes(overview.totalStorageBytes) : '-'}
            </div>
            <div className="mt-1 text-[11px] text-[#86868b]">
              모드: {overview?.deploymentMode ?? '-'}
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs text-[#86868b]">
              <span>총 처리 메일</span>
              <Mail className="h-4 w-4 text-sky-600" />
            </div>
            <div className="mt-2 text-xl font-bold text-[#1d1d1f]">
              {overview ? overview.totalMails.toLocaleString() : '-'}
            </div>
            <div className="mt-1 text-[11px] text-[#86868b]">
              큐 대기: {infra?.queue?.counts?.waiting ?? 0}건
            </div>
          </div>
        </div>

        {/* 2. Grafana 스타일 시계열 차트 패널 */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-5 text-white shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold">API 호출 트래픽 & 상태 코드 분포</h2>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-300">
                <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-xs bg-emerald-500" />2xx/3xx</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-xs bg-amber-500" />4xx</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-xs bg-rose-500" />5xx</span>
              </div>
            </div>
            <TrafficStackedChart series={traffic?.series ?? []} />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-5 text-white shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-sky-400" />
                <h2 className="text-sm font-semibold">응답 지연시간 (ms) & 서버 CPU 추이</h2>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-300">
                <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-xs bg-sky-400" />Latency (ms)</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-xs bg-violet-400" />CPU (%)</span>
              </div>
            </div>
            <LatencyResourceChart series={traffic?.series ?? []} />
          </div>
        </div>

        {/* 3. 공용 인프라 실시간 상태 */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#86868b]">IMAP 활성 연결</span>
              <Radio className="h-4 w-4 text-violet-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-[#1d1d1f]">{infra?.imap?.activeConnections ?? 0}</span>
              <span className="text-xs text-[#86868b]">세션</span>
            </div>
            <div className="mt-1 text-xs font-medium">
              {infra?.imap?.isHealthy ? (
                <span className="text-emerald-600">
                  정상 가동 (1143/1993) · {infra.imap.instanceCount ?? 1}개 인스턴스
                </span>
              ) : (
                <span className="text-amber-600">서비스 오프라인</span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#86868b]">ClamAV 백신 엔진</span>
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-xl font-bold text-[#1d1d1f]">
                {infra?.clamav?.isHealthy ? '정상 작동' : infra?.clamav?.enabled ? '오프라인' : '비활성'}
              </span>
              {infra?.clamav?.isHealthy && (
                <span className="text-xs text-[#86868b]">{infra.clamav.latencyMs}ms</span>
              )}
            </div>
            <div className="mt-1 text-xs text-[#86868b] font-mono">
              {infra?.clamav ? `${infra.clamav.host}:${infra.clamav.port}` : '-'}
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#86868b]">인바운드 메일 큐</span>
              <Layers className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2 text-xs font-mono">
              <span>대기 <strong className="text-base text-[#1d1d1f]">{infra?.queue?.counts?.waiting ?? 0}</strong></span>
              <span className="text-emerald-600">완료 {infra?.queue?.counts?.completed ?? 0}</span>
              <span className="text-rose-600">실패 {infra?.queue?.counts?.failed ?? 0}</span>
            </div>
            <div className="mt-1 text-xs text-[#86868b]">
              큐: {infra?.queue?.queueName ?? 'inbound-mail'}
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#86868b]">API 메모리 / 가동 시간</span>
              <Server className="h-4 w-4 text-sky-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-[#1d1d1f]">{infra?.memory?.rssMb ?? '-'}</span>
              <span className="text-xs text-[#86868b]">MB RSS ({infra?.instanceCount ?? 1}대 합계)</span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-[#86868b]">
              <span>최대 가동: {Math.floor((infra?.uptimeSeconds ?? 0) / 60)}분</span>
              {((infra?.apiInstances?.length ?? 0) > 0 || (infra?.imap?.instances?.length ?? 0) > 0) && (
                <button
                  type="button"
                  onClick={() => setShowInstances((v) => !v)}
                  className="text-[11px] font-semibold text-[#0071e3] hover:underline"
                >
                  {showInstances ? '인스턴스 숨기기' : '인스턴스 상세'}
                </button>
              )}
            </div>
          </div>
        </div>

        {showInstances && (
          <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-[#1d1d1f]">활성 컨테이너 / 프로세스 인스턴스 목록</h3>
              <span className="text-[11px] text-[#86868b]">
                API {infra?.apiInstances?.length ?? 0}대 · IMAP {infra?.imap?.instances?.length ?? 0}대
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {(infra?.apiInstances ?? []).map((inst) => (
                <div
                  key={`api-${inst.instanceId}`}
                  className="flex items-center justify-between rounded-lg border border-black/[0.06] bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="inline-block rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 mr-2">
                      API
                    </span>
                    <span className="font-mono font-medium text-[#1d1d1f]">{inst.instanceId}</span>
                  </div>
                  <div className="shrink-0 font-mono text-[11px] text-[#6e6e73]">
                    {inst.memMb} MB · CPU {inst.cpuPct}% · {Math.floor(inst.uptimeSeconds / 60)}m
                  </div>
                </div>
              ))}
              {(infra?.imap?.instances ?? []).map((inst) => (
                <div
                  key={`imap-${inst.instanceId}`}
                  className="flex items-center justify-between rounded-lg border border-black/[0.06] bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="inline-block rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-bold text-violet-700 mr-2">
                      IMAP
                    </span>
                    <span className="font-mono font-medium text-[#1d1d1f]">{inst.instanceId}</span>
                  </div>
                  <div className="shrink-0 font-mono text-[11px] text-[#6e6e73]">
                    연결 {inst.activeConnections}/{inst.maxConnections}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. 엔드포인트 사용량 Top N & 최근 오류 로그 (3일 보관) */}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* API Usage Top Endpoints */}
          <div className="xl:col-span-5 rounded-xl border border-black/[0.08] bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-[#1d1d1f] flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#0071e3]" />
                <span>API 엔드포인트 사용량 Top 20</span>
              </h2>
              <span className="text-[11px] text-[#86868b]">Redis 일별 집계</span>
            </div>
            {usage.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#86868b]">
                집계된 API 호출 내역이 없습니다.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {usage.map((u) => {
                  const pct = Math.max(4, Math.round((u.totalCalls / maxUsageCalls) * 100));
                  return (
                    <div key={u.route} className="rounded-lg border border-black/[0.05] bg-slate-50/70 p-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold font-mono ${methodBadgeClass(u.method)}`}
                          >
                            {u.method}
                          </span>
                          <span className="truncate font-mono text-[#1d1d1f]" title={u.path}>
                            {u.path}
                          </span>
                        </div>
                        <div className="shrink-0 font-mono text-[11px] text-[#1d1d1f]">
                          <strong>{u.totalCalls.toLocaleString()}</strong>
                          {u.errorCalls > 0 && (
                            <span className="ml-1.5 text-rose-600">({u.errorRatePct}% err)</span>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0071e3]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Error Logs Table */}
          <div className="xl:col-span-7 rounded-xl border border-black/[0.08] bg-white p-5 shadow-sm flex flex-col">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
              <div>
                <h2 className="text-sm font-bold text-[#1d1d1f] flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                  <span>API 오류 로그 (최근 15일 보관)</span>
                </h2>
                <p className="text-[11px] text-[#86868b] mt-0.5">
                  행 클릭 시 상세 내역을 확인할 수 있습니다. 인증 토큰·비밀번호 등 보안 정보는 저장되지 않습니다.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={errorStatusFilter}
                  onChange={(e) => {
                    setErrorPage(1);
                    setErrorStatusFilter(e.target.value as 'all' | '4xx' | '5xx');
                  }}
                  aria-label="오류 상태 필터"
                  className="rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f]"
                >
                  <option value="all">전체 (4xx/5xx)</option>
                  <option value="4xx">4xx 클라이언트 오류</option>
                  <option value="5xx">5xx 서버 오류</option>
                </select>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-[#86868b] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={errorSearch}
                    onChange={(e) => {
                      setErrorPage(1);
                      setErrorSearch(e.target.value);
                    }}
                    placeholder="경로/메시지 검색"
                    className="w-40 sm:w-48 rounded-lg border border-black/[0.08] bg-white pl-8 pr-2.5 py-1.5 text-xs text-[#1d1d1f] outline-none focus:border-[#0071e3]"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/[0.06] text-[11px] text-[#86868b]">
                    <th className="py-2 pr-2 font-medium">시각</th>
                    <th className="py-2 px-2 font-medium">상태</th>
                    <th className="py-2 px-2 font-medium">엔드포인트</th>
                    <th className="py-2 px-2 font-medium">오류 메시지</th>
                    <th className="py-2 pl-2 text-right font-medium">지연</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05]">
                  {errors.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-[#86868b]">
                        최근 15일간 기록된 API 오류가 없습니다.
                      </td>
                    </tr>
                  ) : (
                    errors.map((err) => (
                      <tr
                        key={err.id}
                        onClick={() => openErrorDetail(err)}
                        className="cursor-pointer hover:bg-slate-50 transition-colors"
                      >
                        <td className="py-2.5 pr-2 whitespace-nowrap font-mono text-[11px] text-[#6e6e73]">
                          {formatDateTime(err.createdAt)}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <span
                            className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold font-mono ${statusBadgeClass(err.statusCode)}`}
                          >
                            {err.statusCode}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 max-w-[200px] truncate font-mono text-[#1d1d1f]">
                          <span className="text-[#86868b] mr-1">{err.method}</span>
                          {err.routePattern}
                        </td>
                        <td className="py-2.5 px-2 max-w-[220px] truncate text-[#1d1d1f]">
                          {err.errorMessage}
                        </td>
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap font-mono text-[#6e6e73]">
                          {err.latencyMs}ms
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {errorTotal > 10 && (
              <div className="mt-3 pt-3 border-t border-black/[0.06] flex items-center justify-between text-xs text-[#6e6e73]">
                <span>총 {errorTotal.toLocaleString()}건</span>
                <div className="flex items-center gap-1.5">
                  <button
                    disabled={errorPage <= 1}
                    onClick={() => setErrorPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-black/[0.08] px-2.5 py-1 disabled:opacity-40 hover:bg-black/[0.03]"
                  >
                    이전
                  </button>
                  <span className="font-mono px-1.5">
                    {errorPage} / {totalErrorPages}
                  </span>
                  <button
                    disabled={errorPage >= totalErrorPages}
                    onClick={() => setErrorPage((p) => Math.min(totalErrorPages, p + 1))}
                    className="rounded border border-black/[0.08] px-2.5 py-1 disabled:opacity-40 hover:bg-black/[0.03]"
                  >
                    다음
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 오류 상세 보기 모달 */}
      {selectedError && (
        <div
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
          onClick={() => setSelectedError(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between px-5 py-3.5 border-b border-black/[0.08] bg-[#f5f5f7]">
              <div className="flex items-center gap-2.5">
                <span
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold font-mono ${statusBadgeClass(selectedError.statusCode)}`}
                >
                  HTTP {selectedError.statusCode}
                </span>
                <div>
                  <h3 className="text-[14px] font-semibold text-[#1d1d1f]">API 오류 상세 정보</h3>
                  <p className="text-[11px] text-[#86868b]">요청 추적 및 오류 내역을 확인합니다.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedError(null)}
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                aria-label="닫기"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {detailLoading && (
                <div className="text-[11px] text-[#86868b]">상세 정보를 불러오는 중...</div>
              )}

              <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                  요청 기본 정보
                </div>
                <div className="divide-y divide-black/[0.05]">
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">Request ID</span>
                    <span className="font-mono text-[#1d1d1f] break-all">{selectedError.requestId}</span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">발생 시각</span>
                    <span className="font-mono text-[#1d1d1f]">{formatDateTime(selectedError.createdAt)}</span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">오류 유형</span>
                    <span className="font-semibold text-rose-600">{selectedError.errorType}</span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">응답 지연시간</span>
                    <span className="font-mono text-[#1d1d1f]">{selectedError.latencyMs} ms</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                  요청 경로 (민감 파라미터 마스킹됨)
                </div>
                <div className="p-3.5 space-y-1.5">
                  <div className="rounded-lg bg-slate-900 text-slate-100 p-3 font-mono break-all">
                    <span className="text-sky-400 mr-2">{selectedError.method}</span>
                    <span>{selectedError.requestPath}</span>
                  </div>
                  <div className="text-[11px] text-[#86868b] font-mono">
                    라우트 패턴: {selectedError.routePattern}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                  오류 메시지
                </div>
                <div className="p-3.5">
                  <pre className="rounded-lg bg-rose-50 border border-rose-200 text-rose-900 p-3 font-mono whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                    {selectedError.errorMessage}
                  </pre>
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                  클라이언트 환경
                </div>
                <div className="divide-y divide-black/[0.05]">
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">클라이언트 IP</span>
                    <span className="font-mono text-[#1d1d1f]">{selectedError.clientIp ?? '-'}</span>
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <span className="text-[#86868b] text-xs w-24 shrink-0">User-Agent</span>
                    <span className="font-mono text-[#1d1d1f] truncate" title={selectedError.userAgent ?? ''}>
                      {selectedError.userAgent ?? '-'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end px-6 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
              <button
                type="button"
                onClick={() => setSelectedError(null)}
                className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98]"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </PlatformShell>
  );
}
