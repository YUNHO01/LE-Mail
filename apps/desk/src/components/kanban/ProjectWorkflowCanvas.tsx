'use client';

/**
 * ProjectWorkflowCanvas — n8n 스타일 업무 선행/후행 워크플로우 그래프
 *
 * [업그레이드 체크리스트 — React / Next.js / Tailwind 메이저 업그레이드 시 점검]
 * 1. @xyflow/react 는 apps/desk/package.json에 exact 버전("13.1.0")으로 고정됨.
 *    메이저 업그레이드 시 NodeProps / Edge / Handle API 변경 여부를 함께 확인.
 * 2. 하위 의존성(zustand, use-sync-external-store, react-compiler-runtime)의
 *    peerDependencies 충돌 및 React 중복 인스턴스(Invalid hook call) 발생 여부 확인.
 *    충돌 시 루트 package.json `resolutions`로 버전을 정렬.
 * 3. Next.js App Router SSR 오류 방지를 위해 호출부에서 `next/dynamic(..., { ssr: false })`
 *    경계를 유지.
 * 4. 현재 apps/desk는 Tailwind CSS v3.4.x를 사용하므로 여기서 style.css를 import함.
 *    향후 Tailwind CSS v4로 업그레이드할 경우 globals.css의 `@import "tailwindcss";`
 *    이후로 `@import "@xyflow/react/dist/style.css";`를 이동해 스타일 우선순위 충돌 방지.
 * 5. @dagrejs/dagre는 내장 TS 타입을 포함하므로 구 `@types/dagre`를 설치하지 말 것.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from '@dagrejs/dagre';
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import type {
  DeskCycleDto,
  DeskModuleDto,
  DeskProjectWorkflowEdgeDto,
  DeskTaskDto,
  DeskTaskStatus,
} from '@lemail/shared-types';
import { deskApi } from '../../lib/deskApi';
import { STATUS_LABELS } from '../../lib/labels';
import { SelectDropdown } from '../common/SelectDropdown';

const NODE_WIDTH = 224;
const NODE_HEIGHT = 96;

interface TaskWorkflowNodeData extends Record<string, unknown> {
  task: DeskTaskDto;
  taskKey: string;
  assigneeInitial?: string;
  hasOpenBlocker: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
}

type TaskWorkflowNodeType = Node<TaskWorkflowNodeData, 'taskNode'>;

const STATUS_STYLE: Record<
  DeskTaskStatus,
  { border: string; dot: string; badgeBg: string; badgeText: string }
> = {
  backlog: {
    border: 'border-slate-200',
    dot: 'bg-slate-400',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-600',
  },
  todo: {
    border: 'border-slate-300',
    dot: 'bg-slate-500',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-700',
  },
  doing: {
    border: 'border-[#0071e3]',
    dot: 'bg-[#0071e3]',
    badgeBg: 'bg-[#0071e3]/10',
    badgeText: 'text-[#0071e3]',
  },
  review: {
    border: 'border-violet-400',
    dot: 'bg-violet-500',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-700',
  },
  blocked: {
    border: 'border-rose-400',
    dot: 'bg-rose-500',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
  },
  done: {
    border: 'border-emerald-300',
    dot: 'bg-emerald-500',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
  },
};

const MINIMAP_COLORS: Record<DeskTaskStatus, string> = {
  backlog: '#94a3b8',
  todo: '#64748b',
  doing: '#0071e3',
  review: '#8b5cf6',
  blocked: '#f43f5e',
  done: '#10b981',
};

function TaskWorkflowNode({ data }: NodeProps<TaskWorkflowNodeType>) {
  const { task, taskKey, assigneeInitial, hasOpenBlocker, isHighlighted, isDimmed } = data;
  const st = STATUS_STYLE[task.status] || STATUS_STYLE.backlog;
  const isDone = task.status === 'done';

  const borderClass = hasOpenBlocker && !isDone
    ? 'border-rose-400 shadow-[0_0_0_1px_rgba(244,63,94,0.2)]'
    : st.border;

  return (
    <div
      className={`group relative w-[224px] rounded-2xl border bg-white px-3.5 py-2.5 shadow-sm transition-all duration-150 cursor-pointer hover:shadow-md ${borderClass} ${
        isHighlighted ? 'ring-2 ring-[#0071e3]/45 shadow-md' : ''
      } ${isDimmed ? 'opacity-25' : isDone ? 'opacity-80' : 'opacity-100'}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-slate-400"
      />
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {isDone ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
          )}
          <span className="font-mono text-[11px] font-bold text-[#1d1d1f] truncate">
            {taskKey}
          </span>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${st.badgeBg} ${st.badgeText}`}
        >
          {STATUS_LABELS[task.status] || task.status}
        </span>
      </div>

      <p
        className={`text-[12px] font-medium leading-[1.35] line-clamp-2 min-h-[32px] ${
          isDone ? 'text-[#6e6e73] line-through decoration-slate-300' : 'text-[#1d1d1f]'
        }`}
        title={task.title}
      >
        {task.title}
      </p>

      <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#86868b]">
        <div className="flex items-center gap-1.5 min-w-0">
          {hasOpenBlocker && !isDone && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-rose-600">
              <AlertCircle className="h-3 w-3" />
              선행 대기
            </span>
          )}
          {!hasOpenBlocker && task.dueDate && (
            <span className="truncate">{task.dueDate.slice(5)}</span>
          )}
        </div>
        {assigneeInitial && (
          <span className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#f5f5f7] border border-black/[0.08] px-1.5 text-[9px] font-semibold text-[#424245]">
            {assigneeInitial}
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-[#0071e3]"
      />
    </div>
  );
}

const NODE_TYPES = {
  taskNode: TaskWorkflowNode,
};

function computeDagreLayout(
  tasks: DeskTaskDto[],
  edges: DeskProjectWorkflowEdgeDto[],
): Map<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: 'LR',
    nodesep: 42,
    ranksep: 88,
    marginx: 32,
    marginy: 32,
  });

  for (const t of tasks) {
    g.setNode(t.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const e of edges) {
    if (e.relationType === 'blocks') {
      g.setEdge(e.sourceTaskId, e.targetTaskId);
    }
  }
  // Fall back to also placing relates_to nodes if no blocks edges exist for layout
  if (!edges.some((e) => e.relationType === 'blocks')) {
    for (const e of edges) {
      g.setEdge(e.sourceTaskId, e.targetTaskId);
    }
  }

  dagre.layout(g);

  const posMap = new Map<string, { x: number; y: number }>();
  for (const t of tasks) {
    const nodeWithPos = g.node(t.id);
    if (nodeWithPos) {
      posMap.set(t.id, {
        x: nodeWithPos.x - NODE_WIDTH / 2,
        y: nodeWithPos.y - NODE_HEIGHT / 2,
      });
    }
  }
  return posMap;
}

function collectConnectedChain(
  startId: string,
  edges: DeskProjectWorkflowEdgeDto[],
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>([startId]);
  const edgeIds = new Set<string>();

  const outAdj = new Map<string, DeskProjectWorkflowEdgeDto[]>();
  const inAdj = new Map<string, DeskProjectWorkflowEdgeDto[]>();
  for (const e of edges) {
    if (!outAdj.has(e.sourceTaskId)) outAdj.set(e.sourceTaskId, []);
    outAdj.get(e.sourceTaskId)!.push(e);
    if (!inAdj.has(e.targetTaskId)) inAdj.set(e.targetTaskId, []);
    inAdj.get(e.targetTaskId)!.push(e);
  }

  // Upstream (predecessors)
  const upQueue = [startId];
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for (const e of inAdj.get(cur) || []) {
      edgeIds.add(e.id);
      if (!nodeIds.has(e.sourceTaskId)) {
        nodeIds.add(e.sourceTaskId);
        upQueue.push(e.sourceTaskId);
      }
    }
  }

  // Downstream (successors)
  const downQueue = [startId];
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const e of outAdj.get(cur) || []) {
      edgeIds.add(e.id);
      if (!nodeIds.has(e.targetTaskId)) {
        nodeIds.add(e.targetTaskId);
        downQueue.push(e.targetTaskId);
      }
    }
  }

  return { nodeIds, edgeIds };
}

interface InnerFlowProps {
  nodes: TaskWorkflowNodeType[];
  edges: Edge[];
  showMiniMap: boolean;
  onSelectTask: (task: DeskTaskDto) => void;
  onHoverNode: (taskId: string | null) => void;
  fitTrigger: string;
}

function InnerWorkflowFlow({
  nodes,
  edges,
  showMiniMap,
  onSelectTask,
  onHoverNode,
  fitTrigger,
}: InnerFlowProps) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    const timer = setTimeout(() => {
      void fitView({ padding: 0.2, duration: 220 });
    }, 60);
    return () => clearTimeout(timer);
  }, [fitTrigger, fitView]);

  const handleNodeClick = useCallback(
    (_: React.MouseEvent, node: TaskWorkflowNodeType) => {
      onSelectTask(node.data.task);
    },
    [onSelectTask],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      fitView
      fitViewOptions={{ padding: 0.2 }}
      minZoom={0.25}
      maxZoom={1.75}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      proOptions={{ hideAttribution: true }}
      onNodeClick={handleNodeClick}
      onNodeMouseEnter={(_, node) => onHoverNode(node.id)}
      onNodeMouseLeave={() => onHoverNode(null)}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1.25} color="#cbd5e1" />
      <Controls showInteractive={false} className="!shadow-sm !border !border-black/[0.08] !rounded-xl !overflow-hidden" />
      {showMiniMap && (
        <MiniMap
          pannable
          zoomable
          nodeColor={(node) => {
            const d = node.data as TaskWorkflowNodeData | undefined;
            return d ? MINIMAP_COLORS[d.task.status] || '#94a3b8' : '#94a3b8';
          }}
          className="!rounded-xl !border !border-black/[0.08] !shadow-sm !bg-white/95"
        />
      )}
    </ReactFlow>
  );
}

export interface ProjectWorkflowCanvasProps {
  projectId: string;
  projectKey: string;
  tasks: DeskTaskDto[];
  modules: DeskModuleDto[];
  cycles: DeskCycleDto[];
  userNameMap: Map<string, string>;
  onSelectTask: (task: DeskTaskDto) => void;
}

export function ProjectWorkflowCanvas({
  projectId,
  projectKey,
  tasks,
  modules,
  cycles,
  userNameMap,
  onSelectTask,
}: ProjectWorkflowCanvasProps) {
  const [rawEdges, setRawEdges] = useState<DeskProjectWorkflowEdgeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [onlyConnected, setOnlyConnected] = useState(true);
  const [includeDone, setIncludeDone] = useState(true);
  const [showRelatesTo, setShowRelatesTo] = useState(false);
  const [cycleFilter, setCycleFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    deskApi
      .getProjectWorkflow(projectId)
      .then((res) => {
        if (!cancelled) setRawEdges(res.edges || []);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '워크플로우 관계를 불러오지 못했습니다.');
          setRawEdges([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, tasks.length]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const { visibleNodes, visibleEdges, isolatedCount, blockEdgeCount, relatesEdgeCount, fitTrigger } =
    useMemo(() => {
      const filteredTasks = tasks.filter((t) => {
        if (t.archivedAt) return false;
        if (!includeDone && t.status === 'done') return false;
        if (cycleFilter && t.cycleId !== cycleFilter) return false;
        if (moduleFilter && t.moduleId !== moduleFilter) return false;
        return true;
      });
      const taskMap = new Map<string, DeskTaskDto>(filteredTasks.map((t) => [t.id, t]));

      const activeEdges = rawEdges.filter((e) => {
        if (!taskMap.has(e.sourceTaskId) || !taskMap.has(e.targetTaskId)) return false;
        if (e.relationType === 'relates_to' && !showRelatesTo) return false;
        return true;
      });

      const connectedIds = new Set<string>();
      for (const e of activeEdges) {
        connectedIds.add(e.sourceTaskId);
        connectedIds.add(e.targetTaskId);
      }

      const isolated = filteredTasks.filter((t) => !connectedIds.has(t.id)).length;
      const finalTasks = onlyConnected
        ? filteredTasks.filter((t) => connectedIds.has(t.id))
        : filteredTasks;

      const openBlockerSet = new Set<string>();
      for (const e of rawEdges) {
        if (e.relationType !== 'blocks') continue;
        const src = tasks.find((t) => t.id === e.sourceTaskId);
        if (src && !src.archivedAt && src.status !== 'done') {
          openBlockerSet.add(e.targetTaskId);
        }
      }

      const posMap = computeDagreLayout(finalTasks, activeEdges);
      const chain =
        hoveredTaskId && taskMap.has(hoveredTaskId)
          ? collectConnectedChain(hoveredTaskId, activeEdges)
          : null;

      const nodes: TaskWorkflowNodeType[] = finalTasks.map((t) => {
        const firstAssignee = t.assigneeIds[0] ? userNameMap.get(t.assigneeIds[0]) : undefined;
        const pos = posMap.get(t.id) || { x: 0, y: 0 };
        const isHighlighted = chain ? chain.nodeIds.has(t.id) : false;
        const isDimmed = chain ? !chain.nodeIds.has(t.id) : false;
        return {
          id: t.id,
          type: 'taskNode',
          position: pos,
          data: {
            task: t,
            taskKey: `${t.projectKey || projectKey}-${t.taskNumber}`,
            assigneeInitial: firstAssignee ? firstAssignee.trim().slice(0, 1) : undefined,
            hasOpenBlocker: openBlockerSet.has(t.id),
            isHighlighted,
            isDimmed,
          },
        };
      });

      const edges: Edge[] = activeEdges.map((e) => {
        const srcTask = taskMap.get(e.sourceTaskId);
        const isRelates = e.relationType === 'relates_to';
        const srcDone = srcTask?.status === 'done';
        const srcDoingOrReview = srcTask?.status === 'doing' || srcTask?.status === 'review';
        const isChainEdge = chain ? chain.edgeIds.has(e.id) : false;
        const isDimmed = chain ? !isChainEdge : false;

        const strokeColor = isRelates
          ? '#94a3b8'
          : srcDone
            ? '#10b981'
            : srcDoingOrReview
              ? '#0071e3'
              : '#f43f5e';

        return {
          id: e.id,
          source: e.sourceTaskId,
          target: e.targetTaskId,
          type: 'default',
          animated: !isRelates && !srcDone && isChainEdge,
          markerEnd: isRelates
            ? undefined
            : {
                type: MarkerType.ArrowClosed,
                width: 16,
                height: 16,
                color: strokeColor,
              },
          style: {
            stroke: strokeColor,
            strokeWidth: isChainEdge ? 2.6 : isRelates ? 1.5 : 2,
            strokeDasharray: isRelates ? '5 4' : srcDone ? '4 3' : undefined,
            opacity: isDimmed ? 0.18 : isRelates ? 0.7 : 0.9,
          },
        };
      });

      return {
        visibleNodes: nodes,
        visibleEdges: edges,
        isolatedCount: isolated,
        blockEdgeCount: activeEdges.filter((e) => e.relationType === 'blocks').length,
        relatesEdgeCount: activeEdges.filter((e) => e.relationType === 'relates_to').length,
        fitTrigger: `${finalTasks.length}:${activeEdges.length}:${onlyConnected}:${includeDone}:${showRelatesTo}:${cycleFilter}:${moduleFilter}:${isFullscreen}`,
      };
    }, [
      tasks,
      rawEdges,
      onlyConnected,
      includeDone,
      showRelatesTo,
      cycleFilter,
      moduleFilter,
      hoveredTaskId,
      projectKey,
      userNameMap,
      isFullscreen,
    ]);

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-black/[0.06] bg-[#fbfbfd]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 mr-1">
          <GitBranch className="h-4 w-4 text-[#0071e3]" />
          <h3 className="text-sm font-bold text-[#1d1d1f]">업무 워크플로우</h3>
        </div>
        <span className="rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-medium text-[#6e6e73]">
          노드 {visibleNodes.length} · 선행/후행 {blockEdgeCount}
          {showRelatesTo ? ` · 연관 ${relatesEdgeCount}` : ''}
        </span>
        {onlyConnected && isolatedCount > 0 && (
          <span className="rounded-full bg-amber-50 border border-amber-200/70 px-2 py-0.5 text-[11px] font-medium text-amber-700">
            독립 업무 {isolatedCount}건 숨김
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOnlyConnected((v) => !v)}
          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
            onlyConnected
              ? 'border-[#0071e3]/30 bg-[#0071e3]/10 text-[#0071e3]'
              : 'border-black/[0.1] bg-white text-[#6e6e73] hover:bg-[#f5f5f7]'
          }`}
        >
          연결된 업무만
        </button>
        <button
          type="button"
          onClick={() => setIncludeDone((v) => !v)}
          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
            includeDone
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'border-black/[0.1] bg-white text-[#6e6e73] hover:bg-[#f5f5f7]'
          }`}
        >
          완료 포함
        </button>
        <button
          type="button"
          onClick={() => setShowRelatesTo((v) => !v)}
          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
            showRelatesTo
              ? 'border-slate-400 bg-slate-100 text-slate-800'
              : 'border-black/[0.1] bg-white text-[#6e6e73] hover:bg-[#f5f5f7]'
          }`}
        >
          연관 표시
        </button>

        {cycles.length > 0 && (
          <div className="w-[150px]">
            <SelectDropdown
              size="sm"
              fullWidth
              value={cycleFilter}
              onChange={setCycleFilter}
              options={[
                { value: '', label: '전체 사이클' },
                ...cycles.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          </div>
        )}
        {modules.length > 0 && (
          <div className="w-[140px]">
            <SelectDropdown
              size="sm"
              fullWidth
              value={moduleFilter}
              onChange={setModuleFilter}
              options={[
                { value: '', label: '전체 모듈' },
                ...modules.map((m) => ({ value: m.id, label: m.name })),
              ]}
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowMiniMap((v) => !v)}
          title={showMiniMap ? '미니맵 숨기기' : '미니맵 표시'}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
            showMiniMap
              ? 'border-[#0071e3]/30 bg-[#0071e3]/10 text-[#0071e3]'
              : 'border-black/[0.1] bg-white text-[#6e6e73] hover:bg-[#f5f5f7]'
          }`}
        >
          <MapIcon className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setIsFullscreen((v) => !v)}
          title={isFullscreen ? '원래 크기로' : '전체화면으로 보기'}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/[0.1] bg-white text-[#6e6e73] hover:bg-[#f5f5f7] transition"
        >
          {isFullscreen ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>
        {isFullscreen && (
          <button
            type="button"
            onClick={() => setIsFullscreen(false)}
            title="닫기 (ESC)"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/[0.1] bg-white text-[#6e6e73] hover:bg-[#f5f5f7] transition"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  const canvasBody = (heightClass: string) => (
    <div className={`relative w-full ${heightClass} bg-[#f8f9fb]`}>
      {loading ? (
        <div className="flex h-full items-center justify-center text-xs text-[#86868b]">
          워크플로우를 불러오는 중...
        </div>
      ) : error ? (
        <div className="flex h-full items-center justify-center text-xs text-rose-600 px-4 text-center">
          {error}
        </div>
      ) : visibleNodes.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-center px-4">
          <GitBranch className="h-6 w-6 text-slate-300" />
          <p className="text-xs font-medium text-[#6e6e73]">
            표시할 워크플로우 업무가 없습니다.
          </p>
          {onlyConnected && isolatedCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyConnected(false)}
              className="rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[11px] font-medium text-[#1d1d1f] hover:bg-[#f5f5f7] transition"
            >
              독립 업무 {isolatedCount}건 함께 보기
            </button>
          )}
        </div>
      ) : (
        <ReactFlowProvider>
          <InnerWorkflowFlow
            nodes={visibleNodes}
            edges={visibleEdges}
            showMiniMap={showMiniMap}
            onSelectTask={(task) => {
              if (isFullscreen) setIsFullscreen(false);
              onSelectTask(task);
            }}
            onHoverNode={setHoveredTaskId}
            fitTrigger={fitTrigger}
          />
        </ReactFlowProvider>
      )}
    </div>
  );

  const legend = (
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 border-t border-black/[0.06] bg-white text-[11px] text-[#86868b]">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-rose-500 rounded-full" />
          미완료 선행(차단)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-[#0071e3] rounded-full" />
          진행/리뷰 선행
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-emerald-500" />
          완료된 선행
        </span>
        {showRelatesTo && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
            연관(relates_to)
          </span>
        )}
      </div>
      <span>노드 마우스 오버: 체인 강조 · 클릭: 업무 상세 열람</span>
    </div>
  );

  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-white">
        {toolbar}
        {canvasBody('flex-1 min-h-0')}
        {legend}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-black/[0.08] bg-white shadow-xs overflow-hidden">
      {toolbar}
      {canvasBody('h-[460px]')}
      {legend}
    </div>
  );
}
