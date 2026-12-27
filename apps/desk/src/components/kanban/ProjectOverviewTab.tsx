'use client';

import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  CalendarClock,
  CalendarOff,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  FolderKanban,
  Info,
  Layers,
  Link2,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  DeskCycleDto,
  DeskLaneDto,
  DeskModuleDto,
  DeskProjectDto,
  DeskProjectMemberDto,
  DeskProjectMetricsDto,
  DeskProjectRelationsSummaryDto,
  DeskTaskDto,
  DeskTaskStatus,
} from '@lemail/shared-types';
import { deskApi } from '../../lib/deskApi';
import {
  PRIORITY_BADGE_CLASSES,
  PRIORITY_LABELS,
  STATUS_LABELS,
  VISIBILITY_LABELS,
} from '../../lib/labels';
import { formatProjectNotesPlainText } from '../../lib/text';
import {
  RISK_THRESHOLDS,
  computeProjectOverview,
  type ProjectHealthLevel,
} from '../../lib/overviewMetrics';

const ProjectWorkflowCanvas = dynamic(
  () => import('./ProjectWorkflowCanvas').then((m) => m.ProjectWorkflowCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-xl border border-black/[0.08] bg-white shadow-xs h-[460px] flex items-center justify-center text-xs text-[#86868b]">
        워크플로우 캔버스를 불러오는 중...
      </div>
    ),
  },
);

interface ProjectOverviewTabProps {
  project: DeskProjectDto;
  tasks: DeskTaskDto[];
  lanes: DeskLaneDto[];
  members: DeskProjectMemberDto[];
  users: { id: string; name: string; email: string }[];
  modules: DeskModuleDto[];
  cycles: DeskCycleDto[];
  onSelectTask: (task: DeskTaskDto) => void;
}

type RiskCategoryKey =
  | 'schedule'
  | 'blockedByDependencies'
  | 'stale'
  | 'neglectedPriority'
  | 'overloadedAssignees'
  | 'cycleRisks'
  | 'missingDueDate';

const HEALTH_STYLES: Record<
  ProjectHealthLevel,
  { badge: string; dot: string; icon: React.ComponentType<{ className?: string }> }
> = {
  on_track: {
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    dot: 'bg-emerald-500',
    icon: ShieldCheck,
  },
  needs_attention: {
    badge: 'bg-amber-50 text-amber-700 border-amber-200/80',
    dot: 'bg-amber-500',
    icon: AlertTriangle,
  },
  at_risk: {
    badge: 'bg-red-50 text-red-700 border-red-200/80',
    dot: 'bg-red-500',
    icon: ShieldAlert,
  },
};

const STATUS_BAR_COLORS: Record<DeskTaskStatus, string> = {
  backlog: 'bg-slate-300',
  todo: 'bg-slate-400',
  doing: 'bg-[#0071e3]',
  review: 'bg-violet-500',
  blocked: 'bg-rose-500',
  done: 'bg-emerald-500',
};

const STATUS_DOT_COLORS: Record<DeskTaskStatus, string> = {
  backlog: 'bg-slate-300',
  todo: 'bg-slate-400',
  doing: 'bg-[#0071e3]',
  review: 'bg-violet-500',
  blocked: 'bg-rose-500',
  done: 'bg-emerald-500',
};

const ROLE_LABELS: Record<string, string> = {
  owner: '관리자',
  member: '멤버',
  viewer: '열람자',
};

function formatShortDate(isoOrYmd: string | null | undefined): string {
  if (!isoOrYmd) return '-';
  const datePart = isoOrYmd.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return datePart;
  return `${parts[1]}.${parts[2]}`;
}

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed.slice(0, 1).toUpperCase();
}

function formatDurationCompact(seconds: number): string {
  if (!seconds || seconds <= 0) return '0분';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remH = hours % 24;
    return remH > 0 ? `${days}일 ${remH}시간` : `${days}일`;
  }
  if (hours > 0) return mins > 0 ? `${hours}시간 ${mins}분` : `${hours}시간`;
  return `${Math.max(1, mins)}분`;
}

export function ProjectOverviewTab({
  project,
  tasks,
  lanes,
  members,
  users,
  modules,
  cycles,
  onSelectTask,
}: ProjectOverviewTabProps) {
  const [projectRelations, setProjectRelations] = useState<DeskProjectRelationsSummaryDto | null>(null);
  const [projectMetrics, setProjectMetrics] = useState<DeskProjectMetricsDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    deskApi
      .getProjectRelations(project.id)
      .then((res) => {
        if (!cancelled) setProjectRelations(res);
      })
      .catch(() => {
        if (!cancelled) setProjectRelations(null);
      });
    deskApi
      .getProjectMetrics(project.id)
      .then((res) => {
        if (!cancelled) setProjectMetrics(res);
      })
      .catch(() => {
        if (!cancelled) setProjectMetrics(null);
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, tasks.length]);

  const metrics = useMemo(
    () =>
      computeProjectOverview({
        tasks,
        lanes,
        members,
        users,
        modules,
        cycles,
        projectRelations,
      }),
    [tasks, lanes, members, users, modules, cycles, projectRelations],
  );

  const userNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) map.set(u.id, u.name);
    for (const m of members) {
      if (m.userName) map.set(m.userId, m.userName);
    }
    return map;
  }, [users, members]);

  const laneNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of lanes) map.set(l.id, l.name);
    return map;
  }, [lanes]);

  const [notesExpanded, setNotesExpanded] = useState(false);

  // Initial accordion open state: open up to 2 highest-priority non-empty risk categories
  const defaultOpenMap = useMemo(() => {
    const ordered: { key: RiskCategoryKey; count: number }[] = [
      { key: 'schedule', count: metrics.risks.schedule.length },
      { key: 'blockedByDependencies', count: metrics.risks.blockedByDependencies.length },
      { key: 'stale', count: metrics.risks.stale.length },
      { key: 'neglectedPriority', count: metrics.risks.neglectedPriority.length },
      { key: 'cycleRisks', count: metrics.risks.cycleRisks.length },
      { key: 'overloadedAssignees', count: metrics.risks.overloadedAssignees.length },
      { key: 'missingDueDate', count: metrics.risks.missingDueDate.length },
    ];
    const openKeys: Record<RiskCategoryKey, boolean> = {
      schedule: false,
      blockedByDependencies: false,
      stale: false,
      neglectedPriority: false,
      overloadedAssignees: false,
      cycleRisks: false,
      missingDueDate: false,
    };
    let opened = 0;
    for (const item of ordered) {
      if (item.count > 0 && opened < 2) {
        openKeys[item.key] = true;
        opened += 1;
      }
    }
    return openKeys;
  }, [
    metrics.risks.schedule.length,
    metrics.risks.stale.length,
    metrics.risks.neglectedPriority.length,
    metrics.risks.cycleRisks.length,
    metrics.risks.overloadedAssignees.length,
    metrics.risks.missingDueDate.length,
  ]);

  const [openOverrides, setOpenOverrides] = useState<Partial<Record<RiskCategoryKey, boolean>>>({});

  const isCategoryOpen = (key: RiskCategoryKey) =>
    openOverrides[key] !== undefined ? Boolean(openOverrides[key]) : defaultOpenMap[key];

  const toggleCategory = (key: RiskCategoryKey) => {
    setOpenOverrides((prev) => ({
      ...prev,
      [key]: !isCategoryOpen(key),
    }));
  };

  const allCategoryKeys: RiskCategoryKey[] = [
    'schedule',
    'blockedByDependencies',
    'stale',
    'neglectedPriority',
    'overloadedAssignees',
    'cycleRisks',
    'missingDueDate',
  ];
  const anyExpanded = allCategoryKeys.some((k) => isCategoryOpen(k));

  const toggleAllCategories = () => {
    const nextVal = !anyExpanded;
    const next: Partial<Record<RiskCategoryKey, boolean>> = {};
    for (const k of allCategoryKeys) next[k] = nextVal;
    setOpenOverrides(next);
  };

  const healthStyle = HEALTH_STYLES[metrics.health.level];
  const HealthIcon = healthStyle.icon;

  const maxWorkloadTotal = useMemo(
    () => Math.max(1, ...metrics.assigneeWorkload.map((w) => w.total)),
    [metrics.assigneeWorkload],
  );

  const renderAssignees = (assigneeIds: string[]) => {
    if (assigneeIds.length === 0) {
      return <span className="text-[11px] text-[#86868b]">미지정</span>;
    }
    const names = assigneeIds.map((id) => userNameMap.get(id) || '알 수 없음');
    return (
      <span className="text-[11px] text-[#6e6e73] truncate max-w-[120px]" title={names.join(', ')}>
        {names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0]}
      </span>
    );
  };

  const riskCategories: {
    key: RiskCategoryKey;
    title: string;
    criterion: string;
    count: number;
    severity: 'high' | 'medium' | 'low';
    icon: React.ComponentType<{ className?: string }>;
    content: React.ReactNode;
  }[] = [
    {
      key: 'blockedByDependencies',
      title: '선행 업무 차단',
      criterion: '미완료 선행(blocks) 업무로 인해 착수·완료가 대기 중인 업무',
      count: metrics.risks.blockedByDependencies.length,
      severity: metrics.risks.blockedByDependencies.length >= 3 ? 'high' : 'medium',
      icon: Link2,
      content:
        metrics.risks.blockedByDependencies.length === 0 ? (
          <p className="text-xs text-[#86868b] py-1">미완료 선행 업무에 차단된 업무가 없습니다.</p>
        ) : (
          <div className="space-y-1.5">
            {metrics.risks.blockedByDependencies.slice(0, 8).map((item) => {
              const targetTask = tasks.find((t) => t.id === item.taskId);
              return (
                <div
                  key={item.taskId}
                  onClick={() => targetTask && onSelectTask(targetTask)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-black/[0.06] bg-[#fafafa] px-3 py-2 text-xs hover:bg-[#f5f5f7] cursor-pointer transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-[#0071e3] shrink-0">
                        {item.projectKey}-{item.taskNumber}
                      </span>
                      <span className="truncate font-medium text-[#1d1d1f]">{item.title}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-rose-700">
                      <span className="font-semibold">선행 블로커:</span>
                      {item.blockers.map((b) => (
                        <span
                          key={b.taskId}
                          className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 font-mono"
                        >
                          {b.projectKey}-{b.taskNumber} ({STATUS_LABELS[b.status] || b.status})
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ),
    },
    {
      key: 'schedule',
      title: '마감 초과 & 임박',
      criterion: `마감일 경과 또는 D-${RISK_THRESHOLDS.DUE_SOON_DAYS} 이내 미완료 업무`,
      count: metrics.risks.schedule.length,
      severity: metrics.risks.overdueCount > 0 ? 'high' : 'medium',
      icon: CalendarClock,
      content:
        metrics.risks.schedule.length === 0 ? (
          <p className="py-3 text-center text-xs text-[#86868b]">
            마감 초과되거나 임박한 업무가 없습니다.
          </p>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {metrics.risks.schedule.map((item) => (
              <button
                key={item.task.id}
                type="button"
                onClick={() => onSelectTask(item.task)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[#f5f5f7]/80"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-[#86868b]">
                    {project.projectKey}-{item.task.taskNumber}
                  </span>
                  <span className="truncate text-xs font-medium text-[#1d1d1f]">
                    {item.task.title}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  {renderAssignees(item.task.assigneeIds)}
                  <span className="hidden sm:inline-block rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#6e6e73]">
                    {laneNameMap.get(item.task.laneId) || STATUS_LABELS[item.task.status]}
                  </span>
                  {item.kind === 'overdue' ? (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">
                      D+{item.daysLate} 지연
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                      {item.daysUntilDue === 0 ? '오늘 마감' : `D-${item.daysUntilDue} 임박`}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        ),
    },
    {
      key: 'stale',
      title: '장기 정체 (Stale)',
      criterion: `진행 중(doing) 상태에서 ${RISK_THRESHOLDS.STALE_DAYS}일 이상 업데이트 없음`,
      count: metrics.risks.stale.length,
      severity: 'high',
      icon: Clock,
      content:
        metrics.risks.stale.length === 0 ? (
          <p className="py-3 text-center text-xs text-[#86868b]">
            장기 정체된 진행 중 업무가 없습니다.
          </p>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {metrics.risks.stale.map((item) => (
              <button
                key={item.task.id}
                type="button"
                onClick={() => onSelectTask(item.task)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[#f5f5f7]/80"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-[#86868b]">
                    {project.projectKey}-{item.task.taskNumber}
                  </span>
                  <span className="truncate text-xs font-medium text-[#1d1d1f]">
                    {item.task.title}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  {renderAssignees(item.task.assigneeIds)}
                  <span className="hidden sm:inline-block rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#6e6e73]">
                    {laneNameMap.get(item.task.laneId) || STATUS_LABELS[item.task.status]}
                  </span>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
                    {item.staleDays}일 정체
                  </span>
                </div>
              </button>
            ))}
          </div>
        ),
    },
    {
      key: 'neglectedPriority',
      title: '긴급/높음 우선순위 방치',
      criterion: '긴급·높음 미완료 업무 중 담당자 미지정 또는 미착수(백로그/할 일)',
      count: metrics.risks.neglectedPriority.length,
      severity: 'high',
      icon: Flame,
      content:
        metrics.risks.neglectedPriority.length === 0 ? (
          <p className="py-3 text-center text-xs text-[#86868b]">
            방치된 긴급/높음 우선순위 업무가 없습니다.
          </p>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {metrics.risks.neglectedPriority.map((item) => (
              <button
                key={item.task.id}
                type="button"
                onClick={() => onSelectTask(item.task)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[#f5f5f7]/80"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-[#86868b]">
                    {project.projectKey}-{item.task.taskNumber}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      PRIORITY_BADGE_CLASSES[item.task.priority]
                    }`}
                  >
                    {PRIORITY_LABELS[item.task.priority]}
                  </span>
                  <span className="truncate text-xs font-medium text-[#1d1d1f]">
                    {item.task.title}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.reasons.includes('unassigned') && (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">
                      담당자 없음
                    </span>
                  )}
                  {item.reasons.includes('unstarted') && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                      미착수
                    </span>
                  )}
                  {item.task.dueDate && (
                    <span className="hidden sm:inline-block text-[11px] text-[#86868b] ml-1">
                      ~{formatShortDate(item.task.dueDate)}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        ),
    },
    {
      key: 'overloadedAssignees',
      title: '담당자 업무 과부하',
      criterion: `진행 중(WIP) ${RISK_THRESHOLDS.OVERLOAD_WIP_COUNT}건 이상 또는 미완료 업무 ${RISK_THRESHOLDS.OVERLOAD_SHARE_PCT}% 이상 점유`,
      count: metrics.risks.overloadedAssignees.length,
      severity: 'medium',
      icon: UserCheck,
      content:
        metrics.risks.overloadedAssignees.length === 0 ? (
          <p className="py-3 text-center text-xs text-[#86868b]">
            업무가 과도하게 편중된 담당자가 없습니다.
          </p>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {metrics.risks.overloadedAssignees.map((person) => (
              <div key={person.userId} className="px-3.5 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0071e3]/10 text-[11px] font-semibold text-[#0071e3]">
                      {getInitials(person.userName)}
                    </span>
                    <span className="text-xs font-semibold text-[#1d1d1f]">{person.userName}</span>
                    <div className="flex items-center gap-1">
                      {person.reasons.includes('wip') && (
                        <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700">
                          진행 중 {person.doingCount}건
                        </span>
                      )}
                      {person.reasons.includes('share') && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                          미완료 점유 {person.openSharePct}%
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] text-[#86868b]">
                    미완료 총 {person.openCount}건
                  </span>
                </div>
                {person.doingTasks.length > 0 && (
                  <div className="pl-8 space-y-1">
                    {person.doingTasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSelectTask(t)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] text-[#424245] hover:bg-[#f5f5f7] transition-colors"
                      >
                        <span className="truncate">
                          <span className="font-mono text-[#86868b] mr-1.5">
                            {project.projectKey}-{t.taskNumber}
                          </span>
                          {t.title}
                        </span>
                        {t.dueDate && (
                          <span className="shrink-0 text-[10px] text-[#86868b]">
                            ~{formatShortDate(t.dueDate)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ),
    },
    {
      key: 'cycleRisks',
      title: '사이클 일정 리스크',
      criterion: `진행 중 사이클 경과율 ${RISK_THRESHOLDS.CYCLE_LAG_MIN_ELAPSED_PCT}%+ & 완료율 격차 ${RISK_THRESHOLDS.CYCLE_LAG_GAP_PCT}%p+ 지연`,
      count: metrics.risks.cycleRisks.length,
      severity: 'high',
      icon: Repeat,
      content:
        metrics.risks.cycleRisks.length === 0 ? (
          <p className="py-3 text-center text-xs text-[#86868b]">
            일정 대비 완료율이 뒤처진 활성 사이클이 없습니다.
          </p>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {metrics.risks.cycleRisks.map((cr) => (
              <div key={cr.cycle.id} className="px-3.5 py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#1d1d1f]">{cr.cycle.name}</span>
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">
                      경과 {cr.elapsedPct}% vs 완료 {cr.completionPct}% (-{cr.gapPct}%p)
                    </span>
                  </div>
                  <span className="text-[11px] text-[#86868b]">
                    {cr.daysRemaining === 0 ? '오늘 종료' : `D-${cr.daysRemaining}`} · 잔여{' '}
                    {cr.remainingTasks.length}건
                  </span>
                </div>
                <div className="space-y-1 pl-2">
                  {cr.remainingTasks.slice(0, 5).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSelectTask(t)}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] text-[#424245] hover:bg-[#f5f5f7] transition-colors"
                    >
                      <span className="truncate">
                        <span className="font-mono text-[#86868b] mr-1.5">
                          {project.projectKey}-{t.taskNumber}
                        </span>
                        {t.title}
                      </span>
                      <span className="shrink-0 text-[10px] text-[#86868b]">
                        {STATUS_LABELS[t.status]}
                      </span>
                    </button>
                  ))}
                  {cr.remainingTasks.length > 5 && (
                    <p className="px-2 text-[10px] text-[#86868b]">
                      외 잔여 업무 {cr.remainingTasks.length - 5}건
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        ),
    },
    {
      key: 'missingDueDate',
      title: '마감일 미설정 누락',
      criterion: '일정 추적이 불가능한 마감일 미지정 미완료 업무',
      count: metrics.risks.missingDueDate.length,
      severity: 'low',
      icon: CalendarOff,
      content:
        metrics.risks.missingDueDate.length === 0 ? (
          <p className="py-3 text-center text-xs text-[#86868b]">
            모든 미완료 업무에 마감일이 설정되어 있습니다.
          </p>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {metrics.risks.missingDueDate.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onSelectTask(task)}
                className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[#f5f5f7]/80"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-[#86868b]">
                    {project.projectKey}-{task.taskNumber}
                  </span>
                  <span className="truncate text-xs font-medium text-[#1d1d1f]">{task.title}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {renderAssignees(task.assigneeIds)}
                  <span className="rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#6e6e73]">
                    {STATUS_LABELS[task.status]}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    마감일 없음
                  </span>
                </div>
              </button>
            ))}
          </div>
        ),
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-8">
      {/* 1. 프로젝트 요약 헤더 바 */}
      <div className="rounded-xl border border-black/[0.08] bg-white px-5 py-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#f5f5f7] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1d1d1f]">
                {project.projectKey}
              </span>
              <span className="rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[11px] font-medium text-[#6e6e73]">
                {VISIBILITY_LABELS[project.visibility]}
              </span>
              <span className="text-[11px] text-[#86868b]">
                생성 {formatShortDate(project.createdAt)} · 업데이트 {formatShortDate(project.updatedAt)}
              </span>
            </div>
            {(() => {
              const plainNotes = formatProjectNotesPlainText(project.notes);
              if (!plainNotes) {
                return (
                  <p className="text-xs text-[#86868b]">
                    등록된 프로젝트 설명이 없습니다. 설정 탭에서 프로젝트 목표와 안내를 추가할 수 있습니다.
                  </p>
                );
              }
              return (
                <div className="text-xs leading-relaxed text-[#424245]">
                  <p className={`whitespace-pre-line ${notesExpanded ? '' : 'line-clamp-2'}`}>
                    {plainNotes}
                  </p>
                  {plainNotes.length > 120 && (
                    <button
                      type="button"
                      onClick={() => setNotesExpanded((v) => !v)}
                      className="mt-0.5 text-[11px] font-medium text-[#0071e3] hover:underline"
                    >
                      {notesExpanded ? '접기' : '더 보기'}
                    </button>
                  )}
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-3 shrink-0 self-start lg:self-center">
            {/* 참여 멤버 아바타 스택 */}
            <div className="flex items-center gap-2">
              <div className="flex -space-x-1.5">
                {members.slice(0, 6).map((m) => {
                  const displayName = m.userName || userNameMap.get(m.userId) || '?';
                  return (
                    <div
                      key={m.id}
                      title={`${displayName} (${ROLE_LABELS[m.role] || m.role})`}
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[#f5f5f7] text-[11px] font-semibold text-[#1d1d1f]"
                    >
                      {getInitials(displayName)}
                    </div>
                  );
                })}
                {members.length > 6 && (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-black/[0.06] text-[10px] font-semibold text-[#6e6e73]">
                    +{members.length - 6}
                  </div>
                )}
              </div>
              <span className="text-[11px] text-[#86868b]">{members.length}명</span>
            </div>

            <div className="h-5 w-px bg-black/[0.08]" />

            {/* 종합 프로젝트 건강도 배지 */}
            <div
              title={metrics.health.reasons.join(' · ')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${healthStyle.badge}`}
            >
              <HealthIcon className="h-3.5 w-3.5" />
              <span>건강도: {metrics.health.label}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. 상단 핵심 KPI 스트립 */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: 전체 진행률 */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6e6e73]">전체 진행률</span>
            <span className="text-lg font-bold tracking-tight text-[#0071e3]">
              {metrics.kpi.progressPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#f5f5f7]">
            <div
              className="h-full rounded-full bg-[#0071e3] transition-all duration-300"
              style={{ width: `${metrics.kpi.progressPct}%` }}
            />
          </div>
          <p className="text-[11px] text-[#86868b]">
            전체 {metrics.kpi.total}건 중 {metrics.kpi.done}건 완료
          </p>
        </div>

        {/* KPI 2: 진행 중 (WIP) */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6e6e73]">진행 중 (WIP)</span>
            <FolderKanban className="h-4 w-4 text-[#0071e3]" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tracking-tight text-[#1d1d1f]">
              {metrics.kpi.doing}
            </span>
            <span className="text-xs text-[#86868b]">건</span>
          </div>
          <p className="text-[11px] text-[#86868b]">
            할 일 {metrics.kpi.todo} · 백로그 {metrics.kpi.backlog}
          </p>
        </div>

        {/* KPI 3: 마감 초과 */}
        <div
          className={`rounded-xl border p-4 shadow-xs space-y-1.5 ${
            metrics.kpi.overdue > 0
              ? 'border-red-200/90 bg-red-50/30'
              : 'border-black/[0.08] bg-white'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-medium ${
                metrics.kpi.overdue > 0 ? 'text-red-700' : 'text-[#6e6e73]'
              }`}
            >
              마감 초과
            </span>
            <AlertTriangle
              className={`h-4 w-4 ${metrics.kpi.overdue > 0 ? 'text-red-500' : 'text-[#86868b]'}`}
            />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-bold tracking-tight ${
                metrics.kpi.overdue > 0 ? 'text-red-600' : 'text-[#1d1d1f]'
              }`}
            >
              {metrics.kpi.overdue}
            </span>
            <span className="text-xs text-[#86868b]">건</span>
          </div>
          <p className="text-[11px] text-[#86868b]">
            {RISK_THRESHOLDS.DUE_SOON_DAYS}일 내 마감 임박{' '}
            <span className={metrics.kpi.dueSoon > 0 ? 'font-semibold text-amber-700' : ''}>
              {metrics.kpi.dueSoon}건
            </span>
          </p>
        </div>

        {/* KPI 4: 최근 7일 완료 (Velocity) */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-4 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6e6e73]">최근 7일 완료</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tracking-tight text-[#1d1d1f]">
              {metrics.kpi.completedLast7d}
            </span>
            <span className="text-xs text-[#86868b]">건</span>
          </div>
          <div className="flex items-center gap-1 text-[11px]">
            {metrics.kpi.velocityDelta > 0 ? (
              <>
                <TrendingUp className="h-3 w-3 text-emerald-600" />
                <span className="font-medium text-emerald-600">
                  직전 7일 대비 +{metrics.kpi.velocityDelta}건
                </span>
              </>
            ) : metrics.kpi.velocityDelta < 0 ? (
              <>
                <TrendingDown className="h-3 w-3 text-amber-600" />
                <span className="font-medium text-amber-600">
                  직전 7일 대비 {metrics.kpi.velocityDelta}건
                </span>
              </>
            ) : (
              <span className="text-[#86868b]">직전 7일과 동일 ({metrics.kpi.completedPrev7d}건)</span>
            )}
          </div>
        </div>
      </div>

      {/* 3. 프로젝트 위험 요소 센터 (6대 위험 카테고리 아코디언) */}
      <div className="rounded-xl border border-black/[0.08] bg-white shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldAlert
              className={`h-4 w-4 ${
                metrics.risks.totalAlertCategories > 0 ? 'text-red-500' : 'text-emerald-500'
              }`}
            />
            <h2 className="text-sm font-bold text-[#1d1d1f]">프로젝트 위험 요소</h2>
            {metrics.risks.totalAlertCategories > 0 ? (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">
                6개 영역 중 {metrics.risks.totalAlertCategories}개 감지
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                모든 위험 지표 양호
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-[11px] text-[#86868b]">
              항목 클릭 시 우측 상세 드로어가 열립니다
            </span>
            <button
              type="button"
              onClick={toggleAllCategories}
              className="rounded-md border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#6e6e73] hover:bg-[#f5f5f7] hover:text-[#1d1d1f] transition-colors"
            >
              {anyExpanded ? '모두 접기' : '모두 펼치기'}
            </button>
          </div>
        </div>

        <div className="divide-y divide-black/[0.06]">
          {riskCategories.map((cat) => {
            const Icon = cat.icon;
            const open = isCategoryOpen(cat.key);
            const hasRisk = cat.count > 0;
            const badgeClass = !hasRisk
              ? 'bg-emerald-50 text-emerald-700'
              : cat.severity === 'high'
                ? 'bg-red-50 text-red-600'
                : cat.severity === 'medium'
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-slate-100 text-slate-600';

            return (
              <div key={cat.key}>
                <button
                  type="button"
                  onClick={() => toggleCategory(cat.key)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-[#f5f5f7]/60"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {open ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#86868b]" />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        !hasRisk
                          ? 'text-[#86868b]'
                          : cat.severity === 'high'
                            ? 'text-red-500'
                            : cat.severity === 'medium'
                              ? 'text-amber-500'
                              : 'text-slate-500'
                      }`}
                    />
                    <span className="text-xs font-semibold text-[#1d1d1f]">{cat.title}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}>
                      {hasRisk ? `${cat.count}건` : '이상 없음'}
                    </span>
                  </div>
                  <div
                    className="hidden md:flex items-center gap-1 text-[11px] text-[#86868b] truncate max-w-md"
                    title={cat.criterion}
                  >
                    <Info className="h-3 w-3 shrink-0" />
                    <span className="truncate">{cat.criterion}</span>
                  </div>
                </button>

                {open && (
                  <div className="border-t border-black/[0.04] bg-[#fbfbfd] px-3 py-1">
                    {cat.content}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. 상태·레인별 분포 & 담당자별 업무 부하 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 4-A. 상태 · 레인별 분포 */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1d1d1f]">상태 · 레인별 분포</h3>
            <span className="text-[11px] text-[#86868b]">활성 업무 {metrics.kpi.total}건</span>
          </div>

          {/* 4대 상태 스택 바 */}
          <div className="space-y-2">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#f5f5f7]">
              {metrics.statusDistribution.map(
                (st) =>
                  st.count > 0 && (
                    <div
                      key={st.status}
                      style={{ width: `${(st.count / Math.max(1, metrics.kpi.total)) * 100}%` }}
                      className={`${STATUS_BAR_COLORS[st.status]} transition-all duration-300`}
                      title={`${st.label}: ${st.count}건 (${st.pct}%)`}
                    />
                  ),
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {metrics.statusDistribution.map((st) => (
                <div key={st.status} className="flex items-center gap-1.5 text-[11px]">
                  <span className={`h-2 w-2 rounded-full ${STATUS_DOT_COLORS[st.status]}`} />
                  <span className="text-[#6e6e73]">{st.label}</span>
                  <span className="font-semibold text-[#1d1d1f]">{st.count}</span>
                  <span className="text-[#86868b]">({st.pct}%)</span>
                </div>
              ))}
            </div>
          </div>

          {/* 평균 체류시간 (Cycle / Review / Blocked) */}
          {projectMetrics && (
            <div className="border-t border-black/[0.06] pt-3 grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#f5f5f7]/70 px-2.5 py-2">
                <p className="text-[10px] text-[#6e6e73]">평균 Cycle Time</p>
                <p className="text-xs font-bold text-[#1d1d1f] mt-0.5">
                  {formatDurationCompact(projectMetrics.avgCycleTimeSeconds)}
                </p>
              </div>
              <div className="rounded-lg bg-violet-50/70 px-2.5 py-2">
                <p className="text-[10px] text-violet-700">평균 Review 체류</p>
                <p className="text-xs font-bold text-violet-900 mt-0.5">
                  {formatDurationCompact(projectMetrics.avgReviewTimeSeconds)}
                </p>
              </div>
              <div className="rounded-lg bg-rose-50/70 px-2.5 py-2">
                <p className="text-[10px] text-rose-700">평균 Blocked 체류</p>
                <p className="text-xs font-bold text-rose-900 mt-0.5">
                  {formatDurationCompact(projectMetrics.avgBlockedTimeSeconds)}
                </p>
              </div>
            </div>
          )}

          {/* 커스텀 레인별 분포 */}
          <div className="border-t border-black/[0.06] pt-3 space-y-2.5">
            <p className="text-[11px] font-semibold text-[#6e6e73]">보드 레인별 현황</p>
            {metrics.laneDistribution.length === 0 ? (
              <p className="text-xs text-[#86868b]">등록된 레인이 없습니다.</p>
            ) : (
              <div className="space-y-2">
                {metrics.laneDistribution.map(({ lane, count, pct }) => (
                  <div key={lane.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-[#1d1d1f] truncate">{lane.name}</span>
                        <span className="rounded bg-[#f5f5f7] px-1.5 py-0.5 text-[10px] text-[#6e6e73]">
                          {STATUS_LABELS[lane.status]}
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-[#1d1d1f] shrink-0">
                        {count}건 <span className="font-normal text-[#86868b]">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#f5f5f7]">
                      <div
                        className={`h-full rounded-full ${STATUS_BAR_COLORS[lane.status]} transition-all duration-300`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4-B. 담당자별 업무 부하 (Workload) */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#6e6e73]" />
              <h3 className="text-sm font-bold text-[#1d1d1f]">담당자별 업무 부하</h3>
            </div>
            <div className="flex items-center gap-2.5 text-[10px] text-[#6e6e73]">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-red-500" />
                지연
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#0071e3]" />
                진행
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-slate-300" />
                대기
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                완료
              </span>
            </div>
          </div>

          {metrics.assigneeWorkload.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#86868b]">
              표시할 담당자 업무 데이터가 없습니다.
            </p>
          ) : (
            <div className="space-y-3">
              {metrics.assigneeWorkload.map((w) => {
                // Separate overdue from open segments for clear visual bar without double counting
                const overdueBar = Math.min(w.overdue, w.open);
                const remainingOpen = Math.max(0, w.open - overdueBar);
                const doingBar = Math.min(w.doing, remainingOpen);
                const waitingBar = Math.max(0, remainingOpen - doingBar);

                const scalePct = (n: number) => `${(n / maxWorkloadTotal) * 100}%`;

                return (
                  <div key={w.userId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                            w.isUnassigned
                              ? 'bg-slate-100 text-slate-500'
                              : 'bg-[#0071e3]/10 text-[#0071e3]'
                          }`}
                        >
                          {w.isUnassigned ? '?' : getInitials(w.userName)}
                        </span>
                        <span
                          className={`truncate font-medium ${
                            w.isUnassigned ? 'text-[#6e6e73]' : 'text-[#1d1d1f]'
                          }`}
                        >
                          {w.userName}
                        </span>
                        {w.isOverloaded && (
                          <span className="shrink-0 rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700">
                            과부하
                          </span>
                        )}
                        {w.overdue > 0 && (
                          <span className="shrink-0 rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                            지연 {w.overdue}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-[#86868b]">
                        진행 <strong className="text-[#1d1d1f]">{w.doing}</strong> · 대기{' '}
                        {w.waiting} · 완료 {w.done}
                      </span>
                    </div>

                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#f5f5f7]">
                      {overdueBar > 0 && (
                        <div
                          style={{ width: scalePct(overdueBar) }}
                          className="bg-red-500 transition-all duration-300"
                          title={`지연 ${w.overdue}건`}
                        />
                      )}
                      {doingBar > 0 && (
                        <div
                          style={{ width: scalePct(doingBar) }}
                          className="bg-[#0071e3] transition-all duration-300"
                          title={`진행 중 ${w.doing}건`}
                        />
                      )}
                      {waitingBar > 0 && (
                        <div
                          style={{ width: scalePct(waitingBar) }}
                          className="bg-slate-300 transition-all duration-300"
                          title={`대기 ${w.waiting}건`}
                        />
                      )}
                      {w.done > 0 && (
                        <div
                          style={{ width: scalePct(w.done) }}
                          className="bg-emerald-500 transition-all duration-300"
                          title={`완료 ${w.done}건`}
                        />
                      )}
                    </div>
                  </div>
                );
              })}

              {metrics.hasMultiAssigneeTasks && (
                <p className="pt-1 text-[10px] text-[#86868b]">
                  * 복수 담당자가 지정된 업무는 각 담당자의 업무 부하에 각각 집계됩니다.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 5. 사이클(스프린트)별 진행률 & 모듈별 진행률 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 5-A. 사이클별 진행률 */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Repeat className="h-4 w-4 text-[#6e6e73]" />
              <h3 className="text-sm font-bold text-[#1d1d1f]">사이클(스프린트)별 진행률</h3>
            </div>
            <span className="text-[11px] text-[#86868b]">{metrics.cycleProgress.length}개</span>
          </div>

          {metrics.cycleProgress.length === 0 ? (
            <div className="rounded-lg border border-dashed border-black/[0.1] bg-[#fbfbfd] px-4 py-6 text-center text-xs text-[#86868b]">
              등록된 사이클이 없습니다. 설정 탭에서 스프린트/사이클을 추가하면 일정 대비 진척도를 추적할 수 있습니다.
            </div>
          ) : (
            <div className="space-y-3.5">
              {metrics.cycleProgress.map((cp) => {
                const stateBadge =
                  cp.state === 'active'
                    ? 'bg-sky-50 text-[#0071e3]'
                    : cp.state === 'upcoming'
                      ? 'bg-slate-100 text-slate-600'
                      : 'bg-emerald-50 text-emerald-700';
                const stateLabel =
                  cp.state === 'active' ? '진행 중' : cp.state === 'upcoming' ? '예정' : '종료';

                return (
                  <div
                    key={cp.cycle.id}
                    className={`rounded-lg border p-3 space-y-2 ${
                      cp.isAtRisk
                        ? 'border-red-200 bg-red-50/20'
                        : 'border-black/[0.06] bg-[#fbfbfd]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-[#1d1d1f] truncate">
                          {cp.cycle.name}
                        </span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${stateBadge}`}>
                          {stateLabel}
                        </span>
                        {cp.isAtRisk && (
                          <span className="shrink-0 rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                            일정 지연
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-[#1d1d1f]">
                        {cp.done}/{cp.total} ({cp.completionPct}%)
                      </span>
                    </div>

                    {/* 완료율 바 + 기간 경과율 마커 */}
                    <div className="relative h-2 w-full rounded-full bg-black/[0.06]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          cp.isAtRisk ? 'bg-red-500' : 'bg-[#0071e3]'
                        }`}
                        style={{ width: `${cp.completionPct}%` }}
                      />
                      {cp.state === 'active' && (
                        <div
                          title={`기간 경과율 ${cp.elapsedPct}%`}
                          className="absolute -top-0.5 h-3 w-0.5 rounded-full bg-[#1d1d1f]/70"
                          style={{ left: `calc(${cp.elapsedPct}% - 1px)` }}
                        />
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#86868b]">
                      <span>
                        {formatShortDate(cp.cycle.startDate)} ~ {formatShortDate(cp.cycle.endDate)}
                      </span>
                      <span>
                        {cp.state === 'active'
                          ? `기간 ${cp.elapsedPct}% 경과 · ${
                              cp.daysRemaining === 0 ? '오늘 종료' : `D-${cp.daysRemaining}`
                            }`
                          : cp.state === 'upcoming'
                            ? `${cp.daysRemaining}일 후 시작`
                            : '기간 종료'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 5-B. 모듈별 진행률 */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#6e6e73]" />
              <h3 className="text-sm font-bold text-[#1d1d1f]">모듈별 진행률</h3>
            </div>
            <span className="text-[11px] text-[#86868b]">{modules.length}개</span>
          </div>

          {metrics.moduleProgress.length === 0 ? (
            <div className="rounded-lg border border-dashed border-black/[0.1] bg-[#fbfbfd] px-4 py-6 text-center text-xs text-[#86868b]">
              등록된 모듈이 없습니다. 설정 탭에서 기능/영역별 모듈을 추가하면 파트별 진척도를 확인할 수 있습니다.
            </div>
          ) : (
            <div className="space-y-3">
              {metrics.moduleProgress.map((mp) => (
                <div key={mp.moduleId || '__unassigned_mod__'} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`truncate font-medium ${
                          mp.isUnassignedModule ? 'text-[#6e6e73]' : 'text-[#1d1d1f]'
                        }`}
                        title={mp.description || mp.name}
                      >
                        {mp.name}
                      </span>
                      {mp.overdue > 0 && (
                        <span className="shrink-0 rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                          지연 {mp.overdue}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-[#1d1d1f]">
                      {mp.done}/{mp.total}{' '}
                      <span className="font-normal text-[#86868b]">({mp.completionPct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#f5f5f7]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        mp.isUnassignedModule
                          ? 'bg-slate-400'
                          : mp.completionPct === 100
                            ? 'bg-emerald-500'
                            : 'bg-[#0071e3]'
                      }`}
                      style={{ width: `${mp.completionPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 6. n8n 스타일 업무 워크플로우 (선행/후행 관계 시각화) */}
      <ProjectWorkflowCanvas
        projectId={project.id}
        projectKey={project.projectKey}
        tasks={tasks}
        modules={modules}
        cycles={cycles}
        userNameMap={userNameMap}
        onSelectTask={onSelectTask}
      />
    </div>
  );
}
