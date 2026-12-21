import type {
  DeskPriority,
  DeskProjectVisibility,
  DeskTaskKind,
  DeskTaskStatus,
} from '@lemail/shared-types';

export const STATUS_LABELS: Record<DeskTaskStatus, string> = {
  backlog: '백로그',
  todo: '할 일',
  doing: '진행 중',
  review: '리뷰/QA',
  blocked: '보류(이슈)',
  done: '완료',
};

export const KIND_LABELS: Record<DeskTaskKind, string> = {
  task: '업무',
  bug: '버그',
  feature: '기능',
  improvement: '개선',
};

export const KIND_BADGE_CLASSES: Record<DeskTaskKind, string> = {
  task: 'bg-slate-100 text-slate-700',
  bug: 'bg-red-50 text-red-700',
  feature: 'bg-sky-50 text-[#0071e3]',
  improvement: 'bg-emerald-50 text-emerald-700',
};

export const PRIORITY_LABELS: Record<DeskPriority, string> = {
  none: '없음',
  low: '낮음',
  medium: '보통',
  high: '높음',
  urgent: '긴급',
};

export const PRIORITY_BADGE_CLASSES: Record<DeskPriority, string> = {
  none: 'bg-gray-100 text-gray-500',
  low: 'bg-slate-100 text-slate-600',
  medium: 'bg-amber-50 text-amber-700',
  high: 'bg-orange-50 text-orange-700',
  urgent: 'bg-red-50 text-red-700',
};

export const VISIBILITY_LABELS: Record<DeskProjectVisibility, string> = {
  private: '개인 비공개',
  department: '부서 공유',
  tenant: '전사 공개',
};

export function getOverdueInfo(
  dueDate: string | null | undefined,
  status: DeskTaskStatus,
): { isOverdue: boolean; daysLate: number } {
  if (!dueDate || status === 'done') {
    return { isOverdue: false, daysLate: 0 };
  }
  const [y, m, d] = dueDate.split('-').map(Number);
  if (!y || !m || !d) return { isOverdue: false, daysLate: 0 };
  const dueTime = new Date(y, m - 1, d).getTime();
  const now = new Date();
  const todayTime = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (dueTime < todayTime) {
    const daysLate = Math.round((todayTime - dueTime) / (1000 * 60 * 60 * 24));
    return { isOverdue: true, daysLate };
  }
  return { isOverdue: false, daysLate: 0 };
}
