'use client';

import React, { useEffect, useState } from 'react';
import { driveApi } from '../../lib/driveApi';
import {
  X,
  Pause,
  Play,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export interface UploadTaskItem {
  id: string;
  file: File;
  parentId: string | null;
  scope: 'MY';
  status: 'queued' | 'uploading' | 'paused' | 'completed' | 'error' | 'cancelled';
  progress: number;
  error?: string;
  sessionId?: string;
  nextPart?: number;
  totalParts?: number;
  chunkSize?: number;
}

const CHUNK_THRESHOLD_BYTES = 5 * 1024 * 1024; // 5 MiB
const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024;
const AUTO_CLOSE_DELAY_MS = 3000;

interface UploadQueuePanelProps {
  tasks: UploadTaskItem[];
  setTasks: React.Dispatch<React.SetStateAction<UploadTaskItem[]>>;
  pauseFlagsRef: React.MutableRefObject<Record<string, boolean>>;
  cancelFlagsRef: React.MutableRefObject<Record<string, boolean>>;
  onRetryTask: (taskId: string) => void;
}

export async function runUploadTask(
  task: UploadTaskItem,
  setTasks: React.Dispatch<React.SetStateAction<UploadTaskItem[]>>,
  pauseFlagsRef: React.MutableRefObject<Record<string, boolean>>,
  cancelFlagsRef: React.MutableRefObject<Record<string, boolean>>,
  onCompleted: () => void,
) {
  const update = (patch: Partial<UploadTaskItem>) => {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, ...patch } : t)));
  };

  try {
    update({ status: 'uploading', error: undefined });

    if (task.file.size <= CHUNK_THRESHOLD_BYTES) {
      const buf = await task.file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const contentBase64 = btoa(binary);
      await driveApi.uploadSingle({
        fileName: task.file.name,
        parentId: task.parentId,
        scope: task.scope,
        mimeType: task.file.type || 'application/octet-stream',
        contentBase64,
      });
      update({ status: 'completed', progress: 100 });
      window.dispatchEvent(new Event('drive:refresh-quota'));
      onCompleted();
      return;
    }

    let sessionId = task.sessionId;
    let chunkSize = task.chunkSize || DEFAULT_CHUNK_SIZE;
    let totalParts = task.totalParts || Math.ceil(task.file.size / chunkSize);
    let nextPart = task.nextPart || 1;

    if (!sessionId) {
      const init = await driveApi.initChunkedUpload({
        fileName: task.file.name,
        totalSize: task.file.size,
        chunkSize,
        parentId: task.parentId,
        scope: task.scope,
        mimeType: task.file.type || 'application/octet-stream',
      });
      sessionId = init.sessionId;
      chunkSize = init.chunkSize;
      totalParts = init.totalChunks;
      update({ sessionId, chunkSize, totalParts, nextPart: 1 });
    }

    for (let partNo = nextPart; partNo <= totalParts; partNo++) {
      if (cancelFlagsRef.current[task.id]) {
        if (sessionId) await driveApi.abortChunkedUpload(sessionId).catch(() => {});
        update({ status: 'cancelled' });
        return;
      }
      if (pauseFlagsRef.current[task.id]) {
        update({ status: 'paused', nextPart: partNo });
        return;
      }

      const start = (partNo - 1) * chunkSize;
      const end = Math.min(task.file.size, start + chunkSize);
      const blob = task.file.slice(start, end);
      await driveApi.uploadChunkPart(sessionId, partNo, blob);
      const progress = Math.round((partNo / totalParts) * 95);
      update({ progress, nextPart: partNo + 1 });
    }

    await driveApi.completeChunkedUpload(sessionId);
    update({ status: 'completed', progress: 100 });
    window.dispatchEvent(new Event('drive:refresh-quota'));
    onCompleted();
  } catch (err: any) {
    update({
      status: 'error',
      error: err?.message || '업로드 중 오류가 발생했습니다.',
    });
  }
}

export const UploadQueuePanel: React.FC<UploadQueuePanelProps> = ({
  tasks,
  setTasks,
  pauseFlagsRef,
  cancelFlagsRef,
  onRetryTask,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (tasks.length === 0) return;
    const allFinished = tasks.every(
      (t) => t.status === 'completed' || t.status === 'cancelled',
    );
    if (!allFinished) return;

    const timer = setTimeout(() => {
      setTasks([]);
    }, AUTO_CLOSE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [tasks, setTasks]);

  if (tasks.length === 0) return null;

  const activeCount = tasks.filter(
    (t) => t.status === 'uploading' || t.status === 'queued',
  ).length;
  const quotaErrors = tasks.filter(
    (t) => t.status === 'error' && (t.error?.includes('용량') || t.error?.includes('한도')),
  );

  return (
    <div className="fixed bottom-4 right-4 z-40 w-80 overflow-hidden rounded-2xl border border-black/[0.1] bg-white shadow-2xl sm:w-96">
      <div className="flex items-center justify-between border-b border-black/[0.06] bg-[#f5f5f7] px-4 py-2.5">
        <span className="text-xs font-semibold text-[#1d1d1f]">
          {activeCount > 0 ? `업로드 중 (${activeCount}건)` : `업로드 완료 (${tasks.length}건)`}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded p-1 text-[#6e6e73] hover:bg-black/[0.05]"
          >
            {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setTasks((prev) => prev.filter((t) => t.status === 'uploading'))}
            className="rounded p-1 text-[#6e6e73] hover:bg-black/[0.05]"
            title="완료/오류 항목 닫기"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {quotaErrors.length > 0 && !collapsed && (
        <div className="flex items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-[11px] font-medium text-rose-700">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>스토리지 용량 한도를 초과하여 일부 업로드를 중단했습니다.</span>
        </div>
      )}

      {!collapsed && (
        <div className="max-h-64 divide-y divide-black/[0.05] overflow-y-auto">
          {tasks.map((t) => (
            <div key={t.id} className="px-4 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium text-[#1d1d1f]">{t.file.name}</span>
                <div className="flex shrink-0 items-center gap-1">
                  {t.status === 'uploading' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          pauseFlagsRef.current[t.id] = true;
                        }}
                        title="일시정지"
                        className="rounded p-1 text-[#6e6e73] hover:bg-black/[0.05]"
                      >
                        <Pause className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          cancelFlagsRef.current[t.id] = true;
                        }}
                        title="취소"
                        className="rounded p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  {t.status === 'paused' && (
                    <button
                      type="button"
                      onClick={() => {
                        pauseFlagsRef.current[t.id] = false;
                        onRetryTask(t.id);
                      }}
                      title="재개"
                      className="rounded p-1 text-[#0071e3] hover:bg-sky-50"
                    >
                      <Play className="h-3 w-3" />
                    </button>
                  )}
                  {t.status === 'error' && (
                    <button
                      type="button"
                      onClick={() => onRetryTask(t.id)}
                      title="재시도"
                      className="rounded p-1 text-[#0071e3] hover:bg-sky-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  )}
                  {t.status === 'completed' && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {t.status === 'uploading' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
                  )}
                </div>
              </div>

              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
                <div
                  className={`h-full rounded-full transition-all ${
                    t.status === 'error'
                      ? 'bg-rose-500'
                      : t.status === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-[#0071e3]'
                  }`}
                  style={{ width: `${t.progress}%` }}
                />
              </div>

              {t.error && <p className="mt-1 text-[11px] text-rose-600">{t.error}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
