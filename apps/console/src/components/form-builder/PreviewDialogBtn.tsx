'use client';

import React, { useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import type { FormElementInstance } from '@lemail/shared-types';
import { useDesigner } from './DesignerContext';
import { FormElements } from './FormElements';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { resolveColSpan, resolvePaperDimensions } from './layoutUtils';

export function PreviewDialogBtn() {
  const { elements, layoutConfig } = useDesigner();
  const [open, setOpen] = useState(false);
  const [readOnlyMode, setReadOnlyMode] = useState(false);

  const paper = resolvePaperDimensions(layoutConfig);
  const pageCount = Math.max(1, layoutConfig.pageCount ?? 1);
  const modalMaxWidth = paper.orientation === 'LANDSCAPE' ? 'max-w-6xl' : 'max-w-4xl';

  const pages = useMemo(() => {
    const grouped: FormElementInstance[][] = Array.from({ length: pageCount }, () => []);
    elements.forEach((el) => {
      const raw = el.extraAttributes?.pageIndex;
      const idx = typeof raw === 'number' && raw >= 0 ? Math.min(pageCount - 1, raw) : 0;
      grouped[idx].push(el);
    });
    return grouped;
  }, [elements, pageCount]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 py-1.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] transition"
      >
        <Eye className="h-3.5 w-3.5 text-[#6e6e73]" />
        미리보기
      </button>

      <ConsoleModal
        open={open}
        onClose={() => setOpen(false)}
        title={`양식 미리보기 (A4 ${paper.orientation === 'LANDSCAPE' ? '가로' : '세로'} · ${pageCount}페이지)`}
        subtitle={`A4 규격 (${paper.width}×${paper.minHeight}px) 기준으로 실제 문서 표시 모습을 확인합니다.`}
        icon={<Eye className="h-4 w-4" />}
        maxWidthClass={modalMaxWidth}
        footer={
          <div className="flex w-full items-center justify-between">
            <label className="inline-flex items-center gap-2 text-xs text-[#6e6e73] cursor-pointer">
              <input
                type="checkbox"
                checked={readOnlyMode}
                onChange={(e) => setReadOnlyMode(e.target.checked)}
                className="rounded border-black/20"
              />
              전체 읽기 전용 모드로 보기
            </label>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-xl bg-[#0071e3] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] transition"
            >
              닫기
            </button>
          </div>
        }
      >
        <style>{`@media print { @page { size: A4 ${paper.orientation === 'LANDSCAPE' ? 'landscape' : 'portrait'}; margin: 0; } }`}</style>
        <div className="p-6 sm:p-8 bg-[#f5f5f7] overflow-auto flex flex-col items-center gap-6">
          {pages.map((pageElements, pageIdx) => (
            <div key={`preview-page-${pageIdx}`} className="flex flex-col items-center shrink-0">
              {pageCount > 1 && (
                <div
                  className="mb-1.5 text-[11px] font-medium text-[#6e6e73] w-full flex justify-between print:hidden"
                  style={{ width: paper.width }}
                >
                  <span>
                    {pageIdx + 1} / {pageCount} 페이지
                  </span>
                </div>
              )}
              <div
                style={{
                  width: paper.width,
                  minHeight: paper.minHeight,
                  paddingLeft: paper.paddingX,
                  paddingRight: paper.paddingX,
                  paddingTop: paper.paddingY,
                  paddingBottom: paper.paddingY,
                }}
                className={`shrink-0 bg-white rounded-sm border border-black/[0.1] shadow-sm grid grid-cols-12 gap-4 content-start ${
                  pageIdx < pageCount - 1 ? 'print:break-after-page' : ''
                }`}
              >
                {pageElements.length === 0 ? (
                  <div className="col-span-12 py-16 text-center text-xs text-[#86868b]">
                    {pageIdx + 1}페이지에 배치된 요소가 없습니다.
                  </div>
                ) : (
                  pageElements.map((el) => {
                    const FormComponent = FormElements[el.type].formComponent;
                    const colSpan = resolveColSpan(el.extraAttributes);
                    return (
                      <div
                        key={el.id}
                        style={{ gridColumn: `span ${colSpan} / span ${colSpan}` }}
                      >
                        <FormComponent elementInstance={el} disabled={readOnlyMode} />
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ))}
        </div>
      </ConsoleModal>
    </>
  );
}
