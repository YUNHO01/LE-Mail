import type {
  DeskCycleDto,
  DeskLaneDto,
  DeskModuleDto,
  DeskPriority,
  DeskProjectBlockedTaskDto,
  DeskProjectMemberDto,
  DeskProjectRelationsSummaryDto,
  DeskTaskDto,
  DeskTaskStatus,
} from '@lemail/shared-types';
import { STATUS_LABELS, getOverdueInfo } from './labels';

export const RISK_THRESHOLDS = {
  DUE_SOON_DAYS: 3,
  STALE_DAYS: 5,
  OVERLOAD_WIP_COUNT: 4,
  OVERLOAD_SHARE_MIN_OPEN_TASKS: 5,
  OVERLOAD_SHARE_PCT: 40,
  CYCLE_LAG_MIN_ELAPSED_PCT: 50,
  CYCLE_LAG_GAP_PCT: 20,
  HEALTH_AT_RISK_OVERDUE_COUNT: 3,
  HEALTH_AT_RISK_OVERDUE_SHARE_PCT: 20,
} as const;

export type ProjectHealthLevel = 'on_track' | 'needs_attention' | 'at_risk';

export interface OverviewKpi {
  total: number;
  done: number;
  doing: number;
  todo: number;
  backlog: number;
  open: number;
  progressPct: number;
  overdue: number;
  dueSoon: number;
  completedLast7d: number;
  completedPrev7d: number;
  velocityDelta: number;
}

export interface ProjectHealthSummary {
  level: ProjectHealthLevel;
  label: string;
  reasons: string[];
}

export interface ScheduleRiskItem {
  task: DeskTaskDto;
  kind: 'overdue' | 'due_soon';
  daysLate: number;
  daysUntilDue: number;
}

export interface StaleRiskItem {
  task: DeskTaskDto;
  staleDays: number;
}

export interface NeglectedPriorityRiskItem {
  task: DeskTaskDto;
  reasons: ('unassigned' | 'unstarted')[];
}

export interface OverloadedAssigneeRiskItem {
  userId: string;
  userName: string;
  doingCount: number;
  openCount: number;
  openSharePct: number;
  reasons: ('wip' | 'share')[];
  doingTasks: DeskTaskDto[];
}

export interface CycleRiskItem {
  cycle: DeskCycleDto;
  daysRemaining: number;
  elapsedPct: number;
  completionPct: number;
  gapPct: number;
  totalTasks: number;
  doneTasks: number;
  remainingTasks: DeskTaskDto[];
}

export interface OverviewRisks {
  schedule: ScheduleRiskItem[];
  overdueCount: number;
  dueSoonCount: number;
  stale: StaleRiskItem[];
  neglectedPriority: NeglectedPriorityRiskItem[];
  overloadedAssignees: OverloadedAssigneeRiskItem[];
  cycleRisks: CycleRiskItem[];
  missingDueDate: DeskTaskDto[];
  blockedByDependencies: DeskProjectBlockedTaskDto[];
  totalAlertCategories: number;
}

export interface StatusDistributionItem {
  status: DeskTaskStatus;
  label: string;
  count: number;
  pct: number;
}

export interface LaneDistributionItem {
  lane: DeskLaneDto;
  count: number;
  pct: number;
}

export interface AssigneeWorkloadItem {
  userId: string;
  userName: string;
  userEmail?: string;
  isUnassigned: boolean;
  total: number;
  done: number;
  doing: number;
  waiting: number;
  overdue: number;
  open: number;
  isOverloaded: boolean;
}

export interface CycleProgressItem {
  cycle: DeskCycleDto;
  state: 'active' | 'upcoming' | 'ended';
  daysRemaining: number;
  elapsedPct: number;
  total: number;
  done: number;
  open: number;
  overdue: number;
  completionPct: number;
  isAtRisk: boolean;
}

export interface ModuleProgressItem {
  moduleId: string | null;
  name: string;
  description: string;
  total: number;
  done: number;
  open: number;
  overdue: number;
  completionPct: number;
  isUnassignedModule: boolean;
}

export interface ProjectOverviewMetrics {
  kpi: OverviewKpi;
  health: ProjectHealthSummary;
  risks: OverviewRisks;
  statusDistribution: StatusDistributionItem[];
  laneDistribution: LaneDistributionItem[];
  assigneeWorkload: AssigneeWorkloadItem[];
  hasMultiAssigneeTasks: boolean;
  cycleProgress: CycleProgressItem[];
  moduleProgress: ModuleProgressItem[];
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const PRIORITY_RANK: Record<DeskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

const STATUS_RANK: Record<DeskTaskStatus, number> = {
  blocked: 0,
  review: 1,
  doing: 2,
  todo: 3,
  backlog: 4,
  done: 5,
};

function parseDateMidnight(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

function getTodayMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function getDaysSinceIso(isoStr: string | null | undefined, nowMs: number): number {
  if (!isoStr) return 0;
  const ts = new Date(isoStr).getTime();
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, Math.floor((nowMs - ts) / MS_PER_DAY));
}

export function computeProjectOverview(params: {
  tasks: DeskTaskDto[];
  lanes: DeskLaneDto[];
  members: DeskProjectMemberDto[];
  users: { id: string; name: string; email: string }[];
  modules: DeskModuleDto[];
  cycles: DeskCycleDto[];
  projectRelations?: DeskProjectRelationsSummaryDto | null;
  now?: Date;
}): ProjectOverviewMetrics {
  const { tasks, lanes, members, users, modules, cycles, projectRelations } = params;
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const todayMidnight = getTodayMidnight(now);

  // User lookup map (members + tenant users)
  const userMap = new Map<string, { name: string; email?: string }>();
  for (const u of users) {
    userMap.set(u.id, { name: u.name, email: u.email });
  }
  for (const m of members) {
    if (!userMap.has(m.userId) || m.userName) {
      userMap.set(m.userId, {
        name: m.userName || userMap.get(m.userId)?.name || '이름 없음',
        email: m.userEmail || userMap.get(m.userId)?.email,
      });
    }
  }

  // Only count active (non-archived) tasks
  const activeTasks = tasks.filter((t) => !t.archivedAt);
  const total = activeTasks.length;

  let done = 0;
  let doing = 0;
  let review = 0;
  let blocked = 0;
  let todo = 0;
  let backlog = 0;
  let overdue = 0;
  let dueSoon = 0;
  let completedLast7d = 0;
  let completedPrev7d = 0;
  let hasUrgentOverdue = false;
  let hasMultiAssigneeTasks = false;

  const sevenDaysAgoMs = nowMs - 7 * MS_PER_DAY;
  const fourteenDaysAgoMs = nowMs - 14 * MS_PER_DAY;

  const scheduleRisks: ScheduleRiskItem[] = [];
  const staleRisks: StaleRiskItem[] = [];
  const neglectedPriorityRisks: NeglectedPriorityRiskItem[] = [];
  const missingDueDateRisks: DeskTaskDto[] = [];

  for (const task of activeTasks) {
    if (task.assigneeIds.length > 1) {
      hasMultiAssigneeTasks = true;
    }

    if (task.status === 'done') {
      done += 1;
      const doneTs = new Date(task.completedAt || task.updatedAt).getTime();
      if (!Number.isNaN(doneTs)) {
        if (doneTs >= sevenDaysAgoMs && doneTs <= nowMs) {
          completedLast7d += 1;
        } else if (doneTs >= fourteenDaysAgoMs && doneTs < sevenDaysAgoMs) {
          completedPrev7d += 1;
        }
      }
      continue;
    }

    if (task.status === 'doing') doing += 1;
    else if (task.status === 'review') review += 1;
    else if (task.status === 'blocked') blocked += 1;
    else if (task.status === 'todo') todo += 1;
    else backlog += 1;

    // 1. Schedule risk (overdue / due soon) & 6. Missing due date
    if (!task.dueDate) {
      missingDueDateRisks.push(task);
    } else {
      const overdueInfo = getOverdueInfo(task.dueDate, task.status);
      if (overdueInfo.isOverdue) {
        overdue += 1;
        if (task.priority === 'urgent') {
          hasUrgentOverdue = true;
        }
        scheduleRisks.push({
          task,
          kind: 'overdue',
          daysLate: overdueInfo.daysLate,
          daysUntilDue: -overdueInfo.daysLate,
        });
      } else {
        const dueMidnight = parseDateMidnight(task.dueDate);
        if (dueMidnight !== null) {
          const daysUntilDue = Math.round((dueMidnight - todayMidnight) / MS_PER_DAY);
          if (daysUntilDue >= 0 && daysUntilDue <= RISK_THRESHOLDS.DUE_SOON_DAYS) {
            dueSoon += 1;
            scheduleRisks.push({
              task,
              kind: 'due_soon',
              daysLate: 0,
              daysUntilDue,
            });
          }
        }
      }
    }

    // 2. Stale risk (doing + >= 5 days without update)
    if (task.status === 'doing') {
      const staleDays = getDaysSinceIso(task.updatedAt, nowMs);
      if (staleDays >= RISK_THRESHOLDS.STALE_DAYS) {
        staleRisks.push({ task, staleDays });
      }
    }

    // 3. Neglected high/urgent priority (unassigned or unstarted)
    if (task.priority === 'urgent' || task.priority === 'high') {
      const reasons: ('unassigned' | 'unstarted')[] = [];
      if (task.assigneeIds.length === 0) reasons.push('unassigned');
      if (task.status === 'backlog' || task.status === 'todo') reasons.push('unstarted');
      if (reasons.length > 0) {
        neglectedPriorityRisks.push({ task, reasons });
      }
    }
  }

  const open = total - done;
  const progressPct = total > 0 ? Math.round((done / total) * 100) : 0;

  // Sort risks
  scheduleRisks.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'overdue' ? -1 : 1;
    if (a.kind === 'overdue') return b.daysLate - a.daysLate;
    return a.daysUntilDue - b.daysUntilDue;
  });

  staleRisks.sort((a, b) => b.staleDays - a.staleDays);

  neglectedPriorityRisks.sort((a, b) => {
    const pDiff = PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority];
    if (pDiff !== 0) return pDiff;
    return b.reasons.length - a.reasons.length;
  });

  missingDueDateRisks.sort((a, b) => {
    const sDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (sDiff !== 0) return sDiff;
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  });

  // 4. Assignee Workload & Overload Risk
  const workloadMap = new Map<
    string,
    {
      userId: string;
      userName: string;
      userEmail?: string;
      done: number;
      doing: number;
      waiting: number;
      overdue: number;
      doingTasks: DeskTaskDto[];
    }
  >();

  for (const m of members) {
    const info = userMap.get(m.userId);
    workloadMap.set(m.userId, {
      userId: m.userId,
      userName: info?.name || m.userName || '이름 없음',
      userEmail: info?.email || m.userEmail,
      done: 0,
      doing: 0,
      waiting: 0,
      overdue: 0,
      doingTasks: [],
    });
  }

  let unassignedDone = 0;
  let unassignedDoing = 0;
  let unassignedWaiting = 0;
  let unassignedOverdue = 0;

  for (const task of activeTasks) {
    const isTaskOverdue = getOverdueInfo(task.dueDate, task.status).isOverdue;
    if (task.assigneeIds.length === 0) {
      if (task.status === 'done') unassignedDone += 1;
      else if (task.status === 'doing') unassignedDoing += 1;
      else unassignedWaiting += 1;
      if (isTaskOverdue) unassignedOverdue += 1;
      continue;
    }

    for (const uid of task.assigneeIds) {
      if (!workloadMap.has(uid)) {
        const info = userMap.get(uid);
        workloadMap.set(uid, {
          userId: uid,
          userName: info?.name || '알 수 없음',
          userEmail: info?.email,
          done: 0,
          doing: 0,
          waiting: 0,
          overdue: 0,
          doingTasks: [],
        });
      }
      const entry = workloadMap.get(uid)!;
      if (task.status === 'done') entry.done += 1;
      else if (task.status === 'doing') {
        entry.doing += 1;
        entry.doingTasks.push(task);
      } else {
        entry.waiting += 1;
      }
      if (isTaskOverdue) entry.overdue += 1;
    }
  }

  const overloadedAssignees: OverloadedAssigneeRiskItem[] = [];
  const assigneeWorkload: AssigneeWorkloadItem[] = [];

  for (const entry of workloadMap.values()) {
    const entryOpen = entry.doing + entry.waiting;
    const entryTotal = entryOpen + entry.done;
    const openSharePct = open > 0 ? Math.round((entryOpen / open) * 100) : 0;
    const overloadReasons: ('wip' | 'share')[] = [];

    if (entry.doing >= RISK_THRESHOLDS.OVERLOAD_WIP_COUNT) {
      overloadReasons.push('wip');
    }
    if (
      open >= RISK_THRESHOLDS.OVERLOAD_SHARE_MIN_OPEN_TASKS &&
      openSharePct >= RISK_THRESHOLDS.OVERLOAD_SHARE_PCT
    ) {
      overloadReasons.push('share');
    }

    const isOverloaded = overloadReasons.length > 0;
    if (isOverloaded) {
      overloadedAssignees.push({
        userId: entry.userId,
        userName: entry.userName,
        doingCount: entry.doing,
        openCount: entryOpen,
        openSharePct,
        reasons: overloadReasons,
        doingTasks: entry.doingTasks,
      });
    }

    assigneeWorkload.push({
      userId: entry.userId,
      userName: entry.userName,
      userEmail: entry.userEmail,
      isUnassigned: false,
      total: entryTotal,
      done: entry.done,
      doing: entry.doing,
      waiting: entry.waiting,
      overdue: entry.overdue,
      open: entryOpen,
      isOverloaded,
    });
  }

  overloadedAssignees.sort((a, b) => b.doingCount - a.doingCount || b.openCount - a.openCount);
  assigneeWorkload.sort((a, b) => b.open - a.open || b.done - a.done || a.userName.localeCompare(b.userName));

  const unassignedTotal = unassignedDone + unassignedDoing + unassignedWaiting;
  if (unassignedTotal > 0) {
    assigneeWorkload.push({
      userId: '__unassigned__',
      userName: '담당자 미지정',
      isUnassigned: true,
      total: unassignedTotal,
      done: unassignedDone,
      doing: unassignedDoing,
      waiting: unassignedWaiting,
      overdue: unassignedOverdue,
      open: unassignedDoing + unassignedWaiting,
      isOverloaded: false,
    });
  }

  // 5. Cycle Progress & Cycle Schedule Risk
  const cycleRisks: CycleRiskItem[] = [];
  const cycleProgress: CycleProgressItem[] = cycles.map((cycle) => {
    const cTasks = activeTasks.filter((t) => t.cycleId === cycle.id);
    const cDone = cTasks.filter((t) => t.status === 'done').length;
    const cOpen = cTasks.length - cDone;
    const cOverdue = cTasks.filter((t) => getOverdueInfo(t.dueDate, t.status).isOverdue).length;
    const completionPct = cTasks.length > 0 ? Math.round((cDone / cTasks.length) * 100) : 0;

    const startMs = parseDateMidnight(cycle.startDate);
    const endMs = parseDateMidnight(cycle.endDate);

    let state: 'active' | 'upcoming' | 'ended' = 'active';
    let daysRemaining = 0;
    let elapsedPct = 0;

    if (startMs !== null && endMs !== null) {
      if (todayMidnight < startMs) {
        state = 'upcoming';
        daysRemaining = Math.round((startMs - todayMidnight) / MS_PER_DAY);
        elapsedPct = 0;
      } else if (todayMidnight > endMs) {
        state = 'ended';
        daysRemaining = 0;
        elapsedPct = 100;
      } else {
        state = 'active';
        daysRemaining = Math.round((endMs - todayMidnight) / MS_PER_DAY);
        const totalDuration = Math.max(1, endMs - startMs);
        elapsedPct = Math.min(100, Math.max(0, Math.round(((todayMidnight - startMs) / totalDuration) * 100)));
      }
    }

    const gapPct = elapsedPct - completionPct;
    const isAtRisk =
      state === 'active' &&
      cTasks.length > 0 &&
      elapsedPct >= RISK_THRESHOLDS.CYCLE_LAG_MIN_ELAPSED_PCT &&
      gapPct >= RISK_THRESHOLDS.CYCLE_LAG_GAP_PCT;

    if (isAtRisk) {
      cycleRisks.push({
        cycle,
        daysRemaining,
        elapsedPct,
        completionPct,
        gapPct,
        totalTasks: cTasks.length,
        doneTasks: cDone,
        remainingTasks: cTasks.filter((t) => t.status !== 'done'),
      });
    }

    return {
      cycle,
      state,
      daysRemaining,
      elapsedPct,
      total: cTasks.length,
      done: cDone,
      open: cOpen,
      overdue: cOverdue,
      completionPct,
      isAtRisk,
    };
  });

  const cycleStateRank = { active: 0, upcoming: 1, ended: 2 };
  cycleProgress.sort((a, b) => {
    const sDiff = cycleStateRank[a.state] - cycleStateRank[b.state];
    if (sDiff !== 0) return sDiff;
    if (a.state === 'ended') return b.cycle.endDate.localeCompare(a.cycle.endDate);
    return a.cycle.startDate.localeCompare(b.cycle.startDate);
  });

  // Module Progress
  const sortedModules = [...modules].sort((a, b) => a.sortOrder - b.sortOrder);
  const moduleProgress: ModuleProgressItem[] = sortedModules.map((mod) => {
    const mTasks = activeTasks.filter((t) => t.moduleId === mod.id);
    const mDone = mTasks.filter((t) => t.status === 'done').length;
    const mOpen = mTasks.length - mDone;
    const mOverdue = mTasks.filter((t) => getOverdueInfo(t.dueDate, t.status).isOverdue).length;
    return {
      moduleId: mod.id,
      name: mod.name,
      description: mod.description,
      total: mTasks.length,
      done: mDone,
      open: mOpen,
      overdue: mOverdue,
      completionPct: mTasks.length > 0 ? Math.round((mDone / mTasks.length) * 100) : 0,
      isUnassignedModule: false,
    };
  });

  const unmodTasks = activeTasks.filter((t) => !t.moduleId);
  if (unmodTasks.length > 0 && modules.length > 0) {
    const mDone = unmodTasks.filter((t) => t.status === 'done').length;
    const mOverdue = unmodTasks.filter((t) => getOverdueInfo(t.dueDate, t.status).isOverdue).length;
    moduleProgress.push({
      moduleId: null,
      name: '모듈 미분류',
      description: '모듈이 지정되지 않은 업무',
      total: unmodTasks.length,
      done: mDone,
      open: unmodTasks.length - mDone,
      overdue: mOverdue,
      completionPct: Math.round((mDone / unmodTasks.length) * 100),
      isUnassignedModule: true,
    });
  }

  // Status & Lane Distribution
  const statusCounts: Record<DeskTaskStatus, number> = {
    backlog,
    todo,
    doing,
    review,
    blocked,
    done,
  };
  const statusOrder: DeskTaskStatus[] = ['backlog', 'todo', 'doing', 'review', 'blocked', 'done'];
  const statusDistribution: StatusDistributionItem[] = statusOrder.map((st) => ({
    status: st,
    label: STATUS_LABELS[st],
    count: statusCounts[st],
    pct: total > 0 ? Math.round((statusCounts[st] / total) * 100) : 0,
  }));

  const sortedLanes = [...lanes].sort((a, b) => a.sortOrder - b.sortOrder);
  const laneDistribution: LaneDistributionItem[] = sortedLanes.map((lane) => {
    const count = activeTasks.filter((t) => t.laneId === lane.id).length;
    return {
      lane,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  });

  // Health Status Calculation
  const healthReasons: string[] = [];
  const overdueSharePct = open > 0 ? (overdue / open) * 100 : 0;

  const blockedByDependencies = projectRelations?.blockedTasks ?? [];

  const isAtRisk =
    overdue >= RISK_THRESHOLDS.HEALTH_AT_RISK_OVERDUE_COUNT ||
    (open > 0 && overdueSharePct >= RISK_THRESHOLDS.HEALTH_AT_RISK_OVERDUE_SHARE_PCT) ||
    hasUrgentOverdue ||
    cycleRisks.length > 0;

  const isNeedsAttention =
    !isAtRisk &&
    (overdue >= 1 ||
      dueSoon >= 1 ||
      staleRisks.length >= 1 ||
      neglectedPriorityRisks.length >= 1 ||
      overloadedAssignees.length >= 1 ||
      blockedByDependencies.length >= 1);

  if (overdue > 0) healthReasons.push(`마감 초과 ${overdue}건`);
  if (hasUrgentOverdue) healthReasons.push('긴급 업무 마감 초과');
  if (cycleRisks.length > 0) healthReasons.push(`사이클 지연 ${cycleRisks.length}건`);
  if (blockedByDependencies.length > 0) {
    healthReasons.push(`선행 업무 차단 ${blockedByDependencies.length}건`);
  }
  if (dueSoon > 0) healthReasons.push(`마감 임박 ${dueSoon}건`);
  if (staleRisks.length > 0) healthReasons.push(`장기 정체 ${staleRisks.length}건`);
  if (neglectedPriorityRisks.length > 0) healthReasons.push(`핵심 업무 방치 ${neglectedPriorityRisks.length}건`);
  if (overloadedAssignees.length > 0) healthReasons.push(`담당자 과부하 ${overloadedAssignees.length}명`);

  let healthLevel: ProjectHealthLevel = 'on_track';
  let healthLabel = '양호';
  if (isAtRisk) {
    healthLevel = 'at_risk';
    healthLabel = '위험';
  } else if (isNeedsAttention) {
    healthLevel = 'needs_attention';
    healthLabel = '주의';
  }

  const totalAlertCategories = [
    scheduleRisks.length > 0,
    blockedByDependencies.length > 0,
    staleRisks.length > 0,
    neglectedPriorityRisks.length > 0,
    overloadedAssignees.length > 0,
    cycleRisks.length > 0,
    missingDueDateRisks.length > 0,
  ].filter(Boolean).length;

  return {
    kpi: {
      total,
      done,
      doing,
      todo,
      backlog,
      open,
      progressPct,
      overdue,
      dueSoon,
      completedLast7d,
      completedPrev7d,
      velocityDelta: completedLast7d - completedPrev7d,
    },
    health: {
      level: healthLevel,
      label: healthLabel,
      reasons: healthReasons.length > 0 ? healthReasons : ['감지된 주요 위험 요소 없음'],
    },
    risks: {
      schedule: scheduleRisks,
      overdueCount: overdue,
      dueSoonCount: dueSoon,
      stale: staleRisks,
      neglectedPriority: neglectedPriorityRisks,
      overloadedAssignees,
      cycleRisks,
      missingDueDate: missingDueDateRisks,
      blockedByDependencies,
      totalAlertCategories,
    },
    statusDistribution,
    laneDistribution,
    assigneeWorkload,
    hasMultiAssigneeTasks,
    cycleProgress,
    moduleProgress,
  };
}
