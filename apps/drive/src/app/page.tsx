'use client';

import React, { Suspense, useRef, useState, useCallback } from 'react';
import type { DriveItem } from '@lemail/shared-types';
import { DriveExplorer } from '../components/drive/DriveExplorer';
import {
  UploadQueuePanel,
  runUploadTask,
  type UploadTaskItem,
} from '../components/upload/UploadQueuePanel';
import { FilePreviewModal } from '../components/preview/FilePreviewModal';
import { ShareSettingsModal } from '../components/share/ShareSettingsModal';

export default function DriveHomePage() {
  const [uploadTasks, setUploadTasks] = useState<UploadTaskItem[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const pauseFlagsRef = useRef<Record<string, boolean>>({});
  const cancelFlagsRef = useRef<Record<string, boolean>>({});

  const [previewItem, setPreviewItem] = useState<DriveItem | null>(null);
  const [previewFiles, setPreviewFiles] = useState<DriveItem[]>([]);
  const [shareItem, setShareItem] = useState<DriveItem | null>(null);

  const handleUploadFiles = useCallback(
    (files: FileList | File[], parentId: string | null, scope: 'MY' | 'TEAM') => {
      const list = Array.from(files);
      const newTasks: UploadTaskItem[] = list.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        parentId,
        scope,
        status: 'queued',
        progress: 0,
      }));
      setUploadTasks((prev) => [...newTasks, ...prev]);

      for (const t of newTasks) {
        runUploadTask(t, setUploadTasks, pauseFlagsRef, cancelFlagsRef, () => {
          setRefreshTrigger((n) => n + 1);
        });
      }
    },
    [],
  );

  const handleRetryTask = useCallback((taskId: string) => {
    setUploadTasks((prev) => {
      const target = prev.find((t) => t.id === taskId);
      if (target) {
        runUploadTask(target, setUploadTasks, pauseFlagsRef, cancelFlagsRef, () => {
          setRefreshTrigger((n) => n + 1);
        });
      }
      return prev;
    });
  }, []);

  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0071e3] border-t-transparent" />
        </div>
      }
    >
      <DriveExplorer
        refreshTrigger={refreshTrigger}
        onUploadFiles={handleUploadFiles}
        onPreviewFile={(item, allFiles) => {
          setPreviewItem(item);
          setPreviewFiles(allFiles);
        }}
        onOpenShareModal={(item) => setShareItem(item)}
      />
      <UploadQueuePanel
        tasks={uploadTasks}
        setTasks={setUploadTasks}
        pauseFlagsRef={pauseFlagsRef}
        cancelFlagsRef={cancelFlagsRef}
        onRetryTask={handleRetryTask}
      />
      <FilePreviewModal
        item={previewItem}
        files={previewFiles}
        onSelect={setPreviewItem}
        onClose={() => setPreviewItem(null)}
      />
      <ShareSettingsModal item={shareItem} onClose={() => setShareItem(null)} />
    </Suspense>
  );
}
