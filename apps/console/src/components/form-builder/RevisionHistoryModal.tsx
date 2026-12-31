'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { History, Loader2, RotateCcw } from 'lucide-react';
import type { FormDto, FormRevisionDto } from '@lemail/shared-types';
import { formsApi } from '@/lib/api';
import { ConsoleModal } from '@/components/common/ConsoleModal';

interface RevisionHistoryModalProps {
  formId: string;
  open: boolean;
  onClose: () => void;
  onRestored: (updated: FormDto) => void;
}

export function RevisionHistoryModal({
  formId,
  open,
  onClose,
  onRestored,
}: RevisionHistoryModalProps) {
  const [revisions, setRevisions] = useState<FormRevisionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoringVer, setRestoringVer] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRevisions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await formsApi.listRevisions(formId);
      setRevisions(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '버전 이력을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [formId]);

  useEffect(() => {
    if (open) {
      loadRevisions();
    }
  }, [open, loadRevisions]);

  const handleRestore = async (version: number) => {
    if (!confirm(`v${version} 스냅샷으로 현재 양식을 복원하시겠습니까?`)) {
      return;
    }
    setRestoringVer(version);
    setError(null);
    try {
      const updated = await formsApi.restoreRevision(formId, version);
      onRestored(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '버전 복원에 실패했습니다.');
    } finally {
      setRestoringVer(null);
    }
  };

  return (
    <ConsoleModal
      open={open}
      onClose={onClose}
      title="발행 버전 이력"
      subtitle="발행(Publish) 시 저장된 스냅샷을 조회하고 복원할 수 있습니다."
      icon={<History className="h-4 w-4" />}
      maxWidthClass="max-w-lg"
    >
      <div className="p-6 space-y-3">
        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#6e6e73]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
            이력을 불러오는 중...
          </div>
        ) : revisions.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#86868b]">
            아직 발행된 버전 이력이 없습니다.
          </div>
        ) : (
          <div className="border border-black/[0.08] rounded-xl divide-y divide-black/[0.06] overflow-hidden">
            {revisions.map((rev) => (
              <div
                key={rev.id}
                className="flex items-center justify-between gap-3 px-4 py-3 bg-white"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[#0071e3]/10 px-2 py-0.5 text-xs font-semibold text-[#0071e3] font-mono">
                      v{rev.version}
                    </span>
                    <span className="text-xs text-[#6e6e73]">
                      요소 {Array.isArray(rev.elementsJson) ? rev.elementsJson.length : 0}개
                    </span>
                  </div>
                  <p className="text-[11px] text-[#86868b] mt-1">
                    발행일시: {new Date(rev.publishedAt).toLocaleString('ko-KR')}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={restoringVer !== null}
                  onClick={() => handleRestore(rev.version)}
                  className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-50 transition"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#6e6e73]" />
                  {restoringVer === rev.version ? '복원 중...' : '복원'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ConsoleModal>
  );
}
