'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Play,
  RefreshCw,
  Save,
  XCircle,
} from 'lucide-react';
import type {
  LeaveBatchCode,
  TenantBatchConfigDto,
  TenantBatchLogDto,
} from '@lemail/shared-types';
import { adminBatchApi, adminLeaveApi } from '@/lib/api';
import { PageHeader, SelectDropdown, ToggleSwitch } from '@/components/common';
import { ConsoleModal } from '@/components/common/ConsoleModal';

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => ({
  value: String(h),
  label: `${String(h).padStart(2, '0')}시`,
}));

const MINUTE_OPTIONS = Array.from({ length: 12 }, (_, idx) => {
  const m = idx * 5;
  return { value: String(m), label: `${String(m).padStart(2, '0')}분` };
});

const BATCH_LABEL_MAP: Record<LeaveBatchCode, string> = {
  LEAVE_ANNUAL_GRANT: '회계연도 기산일 연차 일괄 부여',
  LEAVE_MONTHLY_UNDER_1Y: '입사 1년 미만 월차 자동 부여',
};

interface ConfigDraft {
  enabled: boolean;
  runHour: number;
  runMinute: number;
}

export default function AdminBatchesPage() {
  const [configs, setConfigs] = useState<TenantBatchConfigDto[]>([]);
  const [drafts, setDrafts] = useState<Record<string, ConfigDraft>>({});
  const [logs, setLogs] = useState<TenantBatchLogDto[]>([]);
  const [filterCode, setFilterCode] = useState<'ALL' | LeaveBatchCode>('ALL');
  const [loading, setLoading] = useState(true);
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // 수동 실행 모달 상태
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [runTargetConfig, setRunTargetConfig] = useState<TenantBatchConfigDto | null>(null);
  const [runYear, setRunYear] = useState<number>(new Date().getFullYear());
  const [runOverwrite, setRunOverwrite] = useState(false);
  const [runningManual, setRunningManual] = useState(false);
  const [previewItems, setPreviewItems] = useState<
    Awaited<ReturnType<typeof adminLeaveApi.previewAnnualGrants>> | null
  >(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgList, logList] = await Promise.all([
        adminBatchApi.listConfigs(),
        adminBatchApi.listLogs({
          batchCode: filterCode === 'ALL' ? undefined : filterCode,
          limit: 50,
        }),
      ]);
      setConfigs(cfgList);
      const nextDrafts: Record<string, ConfigDraft> = {};
      for (const c of cfgList) {
        nextDrafts[c.batchCode] = {
          enabled: c.enabled,
          runHour: c.runHour,
          runMinute: c.runMinute,
        };
      }
      setDrafts(nextDrafts);
      setLogs(logList);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '배치 정보를 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, [filterCode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveConfig = async (code: LeaveBatchCode) => {
    const draft = drafts[code];
    if (!draft) return;
    setSavingCode(code);
    setMessage(null);
    try {
      const updated = await adminBatchApi.updateConfig(code, {
        enabled: draft.enabled,
        runHour: draft.runHour,
        runMinute: draft.runMinute,
      });
      setConfigs((prev) => prev.map((c) => (c.batchCode === code ? updated : c)));
      setMessage({
        type: 'success',
        text: `[${updated.name}] 배치 설정이 저장되었습니다.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '배치 설정 저장에 실패했습니다.',
      });
    } finally {
      setSavingCode(null);
    }
  };

  const openRunModal = (cfg: TenantBatchConfigDto) => {
    setRunTargetConfig(cfg);
    setRunYear(new Date().getFullYear());
    setRunOverwrite(false);
    setPreviewItems(null);
    setRunModalOpen(true);
  };

  const handleLoadPreview = async () => {
    setPreviewLoading(true);
    try {
      const items = await adminLeaveApi.previewAnnualGrants({ leaveYear: runYear });
      setPreviewItems(items);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '미리보기 조회에 실패했습니다.',
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleRunManual = async () => {
    if (!runTargetConfig) return;
    setRunningManual(true);
    setMessage(null);
    try {
      const res = await adminBatchApi.runManual({
        batchCode: runTargetConfig.batchCode,
        leaveYear:
          runTargetConfig.batchCode === 'LEAVE_ANNUAL_GRANT' ? runYear : undefined,
        overwrite:
          runTargetConfig.batchCode === 'LEAVE_ANNUAL_GRANT' ? runOverwrite : undefined,
      });
      setRunModalOpen(false);
      setMessage({ type: 'success', text: res.message });
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '수동 배치 실행에 실패했습니다.',
      });
    } finally {
      setRunningManual(false);
    }
  };

  const yearOptions = useMemo(() => {
    const cur = new Date().getFullYear();
    return [cur - 1, cur, cur + 1].map((y) => ({ value: String(y), label: `${y}년` }));
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="배치 관리"
        icon={<CalendarClock className="h-6 w-6 text-[#0071e3]" />}
        subtitle="테넌트별 연차 자동 생성 스케줄(기산일 연차·이월 및 입사 1년 미만 월차)을 설정하고 실행 이력과 수동 실행을 관리합니다."
        action={
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-[#f5f5f7] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
        }
      />

      {message && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs ${
            message.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {message.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{message.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="text-xs font-semibold opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* 배치 작업 설정 카드 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {configs.map((cfg) => {
          const draft = drafts[cfg.batchCode] || {
            enabled: cfg.enabled,
            runHour: cfg.runHour,
            runMinute: cfg.runMinute,
          };
          const isSaving = savingCode === cfg.batchCode;
          const isAnnual = cfg.batchCode === 'LEAVE_ANNUAL_GRANT';

          return (
            <section
              key={cfg.batchCode}
              className="flex flex-col justify-between rounded-2xl border border-black/[0.08] bg-white p-6"
            >
              <div>
                <div className="mb-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-[#1d1d1f]">{cfg.name}</h2>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                      {cfg.batchCode}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#6e6e73]">
                    {cfg.description}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-[#f5f5f7] px-3.5 py-2.5 text-[11px] text-[#6e6e73]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#1d1d1f]">
                    <Clock className="h-3.5 w-3.5 text-[#0071e3]" />
                    기준 타임존: {cfg.timezone}
                  </span>
                  <span>·</span>
                  <span>
                    {isAnnual
                      ? `실행 조건: 매년 기산일(${cfg.fiscalStartMmdd})`
                      : '실행 조건: 매일(입사일 기준 해당 월차 도래자)'}
                  </span>
                  {cfg.lastRunAt && (
                    <>
                      <span>·</span>
                      <span>
                        최근 자동 실행: {new Date(cfg.lastRunAt).toLocaleString('ko-KR')}
                      </span>
                    </>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <span className="text-xs font-medium text-[#1d1d1f]">실행 시각</span>
                  <div className="w-24">
                    <SelectDropdown
                      options={HOUR_OPTIONS}
                      value={String(draft.runHour)}
                      onChange={(v) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [cfg.batchCode]: { ...draft, runHour: Number(v) },
                        }))
                      }
                      size="sm"
                      fullWidth
                    />
                  </div>
                  <div className="w-24">
                    <SelectDropdown
                      options={MINUTE_OPTIONS}
                      value={String(Math.floor(draft.runMinute / 5) * 5)}
                      onChange={(v) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [cfg.batchCode]: { ...draft, runMinute: Number(v) },
                        }))
                      }
                      size="sm"
                      fullWidth
                    />
                  </div>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-4">
                <ToggleSwitch
                  checked={draft.enabled}
                  onChange={(val) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [cfg.batchCode]: { ...draft, enabled: val },
                    }))
                  }
                  label="자동 실행"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openRunModal(cfg)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-black/[0.12] bg-white px-3 text-xs font-medium text-[#1d1d1f] transition hover:bg-[#f5f5f7]"
                  >
                    <Play className="h-3.5 w-3.5 text-[#0071e3]" />
                    <span>수동 즉시 실행</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleSaveConfig(cfg.batchCode)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#0071e3] px-3.5 text-xs font-semibold text-white transition hover:bg-[#0077ed] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{isSaving ? '저장 중...' : '설정 저장'}</span>
                  </button>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* 실행 이력 테이블 */}
      <section className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#1d1d1f]">배치 실행 이력</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
              {logs.length}
            </span>
          </div>
          <div className="w-56">
            <SelectDropdown
              options={[
                { value: 'ALL', label: '전체 배치 작업' },
                { value: 'LEAVE_ANNUAL_GRANT', label: '회계연도 기산일 연차 일괄 부여' },
                { value: 'LEAVE_MONTHLY_UNDER_1Y', label: '입사 1년 미만 월차 자동 부여' },
              ]}
              value={filterCode}
              onChange={(v) => setFilterCode(v as 'ALL' | LeaveBatchCode)}
              size="sm"
              fullWidth
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-black/[0.06] bg-[#f5f5f7]/70 font-medium text-[#6e6e73]">
                <th className="px-4 py-3 whitespace-nowrap">실행 일시</th>
                <th className="px-4 py-3 whitespace-nowrap">배치 작업</th>
                <th className="px-4 py-3 whitespace-nowrap">방식</th>
                <th className="px-4 py-3 whitespace-nowrap">상태</th>
                <th className="px-4 py-3 whitespace-nowrap text-right">대상</th>
                <th className="px-4 py-3 whitespace-nowrap text-right">부여</th>
                <th className="px-4 py-3 whitespace-nowrap text-right">스킵</th>
                <th className="px-4 py-3 whitespace-nowrap">실행자</th>
                <th className="px-4 py-3">상세 요약</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05] text-[#1d1d1f]">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-[#6e6e73]">
                    {loading ? '실행 이력을 불러오는 중입니다...' : '아직 실행된 배치 이력이 없습니다.'}
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap text-[#6e6e73]">
                      {new Date(log.startedAt).toLocaleString('ko-KR')}
                    </td>
                    <td className="px-4 py-3 font-medium whitespace-nowrap">
                      {BATCH_LABEL_MAP[log.batchCode] || log.batchCode}
                      {log.targetYear ? (
                        <span className="ml-1.5 text-[11px] text-[#6e6e73]">
                          ({log.targetYear}년)
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          log.triggerType === 'AUTO'
                            ? 'bg-sky-50 text-sky-700'
                            : 'bg-violet-50 text-violet-700'
                        }`}
                      >
                        {log.triggerType === 'AUTO' ? '자동' : '수동'}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          log.status === 'SUCCESS'
                            ? 'bg-emerald-50 text-emerald-700'
                            : log.status === 'FAILED'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {log.status === 'SUCCESS'
                          ? '성공'
                          : log.status === 'FAILED'
                            ? '실패'
                            : '스킵'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{log.targetCount}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">
                      {log.grantedCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#6e6e73]">
                      {log.skippedCount}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#6e6e73]">
                      {log.triggeredByName || (log.triggerType === 'AUTO' ? '시스템 스케줄러' : '-')}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-[#6e6e73]">
                      {log.errorMessage ? (
                        <span className="inline-flex items-center gap-1 text-rose-600">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          {log.errorMessage}
                        </span>
                      ) : log.summaryJson ? (
                        <span className="font-mono">
                          {Object.entries(log.summaryJson)
                            .map(([k, v]) => `${k}: ${String(v)}`)
                            .join(' · ')}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 수동 실행 모달 */}
      <ConsoleModal
        open={runModalOpen}
        onClose={() => setRunModalOpen(false)}
        title={runTargetConfig ? `${runTargetConfig.name} 수동 실행` : '수동 배치 실행'}
        subtitle={
          runTargetConfig
            ? `${runTargetConfig.batchCode} · 기준 타임존 ${runTargetConfig.timezone}`
            : undefined
        }
        icon={<Play className="h-4 w-4" />}
        maxWidthClass="max-w-2xl"
        closeDisabled={runningManual}
        closeOnBackdrop={!runningManual}
        footer={
          <>
            <button
              type="button"
              disabled={runningManual}
              onClick={() => setRunModalOpen(false)}
              className="h-9 rounded-xl border border-black/[0.12] bg-white px-4 text-xs font-medium text-[#1d1d1f] transition hover:bg-[#f5f5f7] disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="button"
              disabled={runningManual || !runTargetConfig}
              onClick={handleRunManual}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 text-xs font-semibold text-white transition hover:bg-[#0077ed] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{runningManual ? '실행 중...' : '지금 실행'}</span>
            </button>
          </>
        }
      >
        {runTargetConfig && (
          <div className="space-y-4 p-6">
            <p className="text-xs leading-relaxed text-[#6e6e73]">{runTargetConfig.description}</p>

            {runTargetConfig.batchCode === 'LEAVE_ANNUAL_GRANT' ? (
              <>
                <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[#f5f5f7] p-3.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[#1d1d1f]">대상 연도</span>
                    <div className="w-28">
                      <SelectDropdown
                        options={yearOptions}
                        value={String(runYear)}
                        onChange={(v) => {
                          setRunYear(Number(v));
                          setPreviewItems(null);
                        }}
                        size="sm"
                        fullWidth
                      />
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#1d1d1f]">
                    <input
                      type="checkbox"
                      checked={runOverwrite}
                      onChange={(e) => setRunOverwrite(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#0071e3]"
                    />
                    <span>이미 생성된 사원도 덮어쓰기</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleLoadPreview}
                    disabled={previewLoading}
                    className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/[0.12] bg-white px-3 text-xs font-medium text-[#1d1d1f] transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    {previewLoading ? '조회 중...' : '대상자 미리보기'}
                  </button>
                </div>

                {previewItems && (
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-black/[0.08]">
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead className="sticky top-0 border-b border-black/[0.06] bg-slate-50 text-[#6e6e73]">
                        <tr>
                          <th className="px-3.5 py-2.5">이름</th>
                          <th className="px-3.5 py-2.5">부서</th>
                          <th className="px-3.5 py-2.5">입사일</th>
                          <th className="px-3.5 py-2.5 text-right">기본+월차(h)</th>
                          <th className="px-3.5 py-2.5 text-right">이월(h)</th>
                          <th className="px-3.5 py-2.5 text-center">상태</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.05]">
                        {previewItems.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-3.5 py-8 text-center text-[#6e6e73]">
                              미리보기 대상 재직 사원이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          previewItems.map((it) => (
                            <tr key={it.userId} className="hover:bg-slate-50/70">
                              <td className="px-3.5 py-2.5 font-medium">{it.userName}</td>
                              <td className="px-3.5 py-2.5 text-[#6e6e73]">
                                {it.departmentName || '-'}
                              </td>
                              <td className="px-3.5 py-2.5 font-mono text-[#6e6e73]">
                                {it.hireDate || '-'}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono">
                                {Math.round(((it.baseMinutes + it.monthlyMinutes) / 60) * 10) / 10}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono text-sky-700">
                                {Math.round((it.carryOverMinutes / 60) * 10) / 10}
                              </td>
                              <td className="px-3.5 py-2.5 text-center">
                                {it.alreadyExists ? (
                                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">
                                    기존 존재
                                  </span>
                                ) : (
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">
                                    신규 부여
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl bg-[#f5f5f7] p-3.5 text-xs leading-relaxed text-[#6e6e73]">
                오늘({runTargetConfig.timezone} 기준) 입사 1년 미만 월차 기준일이 도래한 재직
                사원에게 +1일(소정 근로시간)을 부여하며, 이미 해당 회차가 부여된 사원은 자동으로
                건너뜁니다.
              </div>
            )}
          </div>
        )}
      </ConsoleModal>
    </div>
  );
}
