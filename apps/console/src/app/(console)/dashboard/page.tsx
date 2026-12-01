'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchApi } from '@/lib/api';
import {
  Mail,
  AlertTriangle,
  CheckCircle,
  RefreshCw,
  Send,
  ArrowUpRight,
  ShieldAlert,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';

interface TenantOverviewDto {
  todayMails?: {
    todayTotal?: number;
    todayInboundTotal?: number;
    todayInboundFailed?: number;
    todayOutboundTotal?: number;
    todayOutboundFailed?: number;
  };
  mailSummary?: {
    totalMails?: number;
    processedMails?: number;
    failedMails?: number;
    activeMailboxes?: number;
  };
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<TenantOverviewDto | null>(null);
  const [spamAnalytics, setSpamAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [overviewRes, spamRes] = await Promise.all([
        fetchApi<TenantOverviewDto>('/admin/monitoring/overview'),
        fetchApi<any>('/spam/analytics?range=7d').catch(() => null),
      ]);
      setData(overviewRes);
      setSpamAnalytics(spamRes);
    } catch (err: any) {
      setError(err.message || '데이터를 불러오는 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 10000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">모니터링 대시보드</h1>
          <p className="text-sm text-slate-500">
            소속 조직의 메일 수·발신 현황, 활성 사서함 및 스팸 보안 방어 상태를 실시간 확인합니다.
          </p>
        </div>
        <button
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm border border-slate-200 hover:bg-slate-50 transition"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span>새로고침</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 p-4 border border-red-200 text-sm text-red-700 flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tenant KPI Cards */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: 금일 수신 메일 */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">금일 수신 메일</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <Mail className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">
              {data?.todayMails?.todayInboundTotal ?? (data?.todayMails?.todayTotal ?? 0)}
            </span>
            <span className="text-xs text-slate-500">건</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 font-medium">
            {(data?.todayMails?.todayInboundFailed ?? 0) > 0 ? (
              <span className="text-rose-600 font-bold">수신 실패 {data?.todayMails?.todayInboundFailed}건</span>
            ) : (
              <span className="text-emerald-600">수신 정상 처리됨</span>
            )}
          </div>
        </div>

        {/* Card 2: 금일 발송 메일 */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">금일 발송 메일</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
              <Send className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{data?.todayMails?.todayOutboundTotal ?? 0}</span>
            <span className="text-xs text-slate-500">건</span>
          </div>
          <div className="mt-1 text-xs font-medium">
            {(data?.todayMails?.todayOutboundFailed ?? 0) > 0 ? (
              <Link
                href="/logs?direction=OUTBOUND&status=FAILED"
                className="inline-flex items-center gap-1 text-rose-600 font-bold hover:underline"
              >
                <span>발송 실패 {data?.todayMails?.todayOutboundFailed}건</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            ) : (
              <span className="text-emerald-600">발송 실패 없음</span>
            )}
          </div>
        </div>

        {/* Card 3: 활성 사서함 수 */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">활성 사서함</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <CheckCircle className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">{data?.mailSummary?.activeMailboxes ?? '-'}</span>
            <span className="text-xs text-slate-500">개</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            누적 처리 메일 {data?.mailSummary?.totalMails?.toLocaleString() ?? 0}통
          </p>
        </div>

        {/* Card 4: 최근 7일 스팸 차단율 */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">스팸 차단율 (7일)</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-sky-600">{spamAnalytics?.kpi?.blockRatePercent ?? 0}%</span>
            <span className="text-xs text-slate-500">차단됨</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            수신 {spamAnalytics?.kpi?.totalInbound ?? 0}건 중{' '}
            {(spamAnalytics?.kpi?.spamMails ?? 0) + (spamAnalytics?.kpi?.quarantinedMails ?? 0)}건 방어
          </p>
        </div>
      </div>

      {/* Spam & Security Defense Analytics Section */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-sky-600" />
              <span>스팸 및 보안 위협 방어 현황 (최근 7일)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              SPF/DKIM/DMARC 인증, RBL 블랙리스트, 악성 첨부파일 차단 및 격리소 수용 현황입니다.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/quarantine"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 transition border border-rose-200"
            >
              <span>격리함 이동</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
            <Link
              href="/spam-rules"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 text-slate-700 hover:bg-slate-100 transition border border-slate-200"
            >
              <span>스팸 룰 관리</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-xl bg-slate-50 p-4 border border-slate-200/80">
            <span className="text-xs font-medium text-slate-500">전체 스팸 차단율</span>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-sky-600">
                {spamAnalytics?.kpi?.blockRatePercent ?? 0}%
              </span>
              <span className="text-xs text-slate-500">차단됨</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              수신 {spamAnalytics?.kpi?.totalInbound ?? 0}건 중 {(spamAnalytics?.kpi?.spamMails ?? 0) + (spamAnalytics?.kpi?.quarantinedMails ?? 0)}건 방어
            </div>
          </div>

          <div className="rounded-xl bg-rose-50/60 p-4 border border-rose-200/80">
            <span className="text-xs font-medium text-rose-600">고위험 격리(Quarantined)</span>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-rose-700">
                {spamAnalytics?.kpi?.quarantinedMails ?? 0}
              </span>
              <span className="text-xs text-rose-600">건</span>
            </div>
            <div className="mt-1 text-[11px] text-rose-500">
              스팸 점수 10점 이상 / 악성코드
            </div>
          </div>

          <div className="rounded-xl bg-amber-50/60 p-4 border border-amber-200/80">
            <span className="text-xs font-medium text-amber-700">스팸메일함 이동</span>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-amber-700">
                {spamAnalytics?.kpi?.spamMails ?? 0}
              </span>
              <span className="text-xs text-amber-600">건</span>
            </div>
            <div className="mt-1 text-[11px] text-amber-600">
              의심 메일 (5.0 ~ 9.9점)
            </div>
          </div>

          <div className="rounded-xl bg-emerald-50/60 p-4 border border-emerald-200/80">
            <span className="text-xs font-medium text-emerald-700">활성 방어 규칙</span>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold text-emerald-700">
                {(spamAnalytics?.kpi?.activeRulesCount?.whitelist ?? 0) + (spamAnalytics?.kpi?.activeRulesCount?.blacklist ?? 0)}
              </span>
              <span className="text-xs text-emerald-600">개</span>
            </div>
            <div className="mt-1 text-[11px] text-emerald-600">
              허용 {spamAnalytics?.kpi?.activeRulesCount?.whitelist ?? 0}개 / 차단 {spamAnalytics?.kpi?.activeRulesCount?.blacklist ?? 0}개
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 text-xs space-y-3">
          <div className="font-semibold text-slate-800">위협 탐지 유형별 상세 분포</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-3 rounded-lg border border-slate-200">
              <div className="flex items-center justify-between text-slate-600 mb-1">
                <span>SPF/DKIM/DMARC 실패</span>
                <span className="font-bold text-slate-900">{spamAnalytics?.threatBreakdown?.authFailure ?? 0}건</span>
              </div>
              <div className="text-[11px] text-slate-400">발신 도메인 위조 차단</div>
            </div>

            <div className="bg-white p-3 rounded-lg border border-slate-200">
              <div className="flex items-center justify-between text-slate-600 mb-1">
                <span>RBL / KISA 블랙리스트</span>
                <span className="font-bold text-slate-900">{spamAnalytics?.threatBreakdown?.rblBlocked ?? 0}건</span>
              </div>
              <div className="text-[11px] text-slate-400">악성 발송 IP 대역 차단</div>
            </div>

            <div className="bg-white p-3 rounded-lg border border-slate-200">
              <div className="flex items-center justify-between text-slate-600 mb-1">
                <span>악성 첨부파일 / 바이러스</span>
                <span className="font-bold text-slate-900">{spamAnalytics?.threatBreakdown?.malwareAttachment ?? 0}건</span>
              </div>
              <div className="text-[11px] text-slate-400">위험 확장자 및 바이러스</div>
            </div>

            <div className="bg-white p-3 rounded-lg border border-slate-200">
              <div className="flex items-center justify-between text-slate-600 mb-1">
                <span>피싱/사기/블랙리스트</span>
                <span className="font-bold text-slate-900">
                  {(spamAnalytics?.threatBreakdown?.phishingKeyword ?? 0) + (spamAnalytics?.threatBreakdown?.blacklistRule ?? 0)}건
                </span>
              </div>
              <div className="text-[11px] text-slate-400">계정탈취 및 등록 규칙</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
