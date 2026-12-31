'use client';

import React, { useMemo, useState } from 'react';
import { useDndMonitor, useDraggable, useDroppable, type DragEndEvent } from '@dnd-kit/core';
import { FilePlus2, Plus, Trash2 } from 'lucide-react';
import type { ElementsType, FormElementInstance } from '@lemail/shared-types';
import { useDesigner } from './DesignerContext';
import { FormElements } from './FormElements';
import { DesignerSidebar } from './DesignerSidebar';
import {
  groupElementsIntoRows,
  resolveColSpan,
  resolvePaperDimensions,
} from './layoutUtils';

function generateElementId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `el_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

function getPageIndex(element: FormElementInstance): number {
  const raw = element.extraAttributes?.pageIndex;
  return typeof raw === 'number' && raw >= 0 ? raw : 0;
}

function withAttrs(
  element: FormElementInstance,
  patch: Record<string, unknown>,
): FormElementInstance {
  return {
    ...element,
    extraAttributes: {
      ...(element.extraAttributes ?? {}),
      ...patch,
    },
  };
}

function RowRemainingDropZone({
  pageIndex,
  rowIdx,
  afterElementId,
  remainingCols,
}: {
  pageIndex: number;
  rowIdx: number;
  afterElementId: string;
  remainingCols: number;
}) {
  const droppable = useDroppable({
    id: `row-remaining-${pageIndex}-${rowIdx}-${afterElementId}`,
    data: {
      isRowRemainingSlot: true,
      pageIndex,
      afterElementId,
      remainingCols,
    },
  });

  return (
    <div
      ref={droppable.setNodeRef}
      style={{ gridColumn: `span ${remainingCols} / span ${remainingCols}` }}
      className={`min-h-[68px] rounded-xl border-2 border-dashed flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-medium transition ${
        droppable.isOver
          ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
          : 'border-slate-200 bg-slate-50/60 text-slate-400 hover:border-slate-300'
      }`}
    >
      <Plus className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">여기에 배치 ({remainingCols}열)</span>
    </div>
  );
}

function DesignerElementWrapper({ element }: { element: FormElementInstance }) {
  const { removeElement, selectedElement, setSelectedElement } = useDesigner();
  const [mouseIsOver, setMouseIsOver] = useState(false);

  const topHalf = useDroppable({
    id: `${element.id}-top`,
    data: {
      type: element.type,
      elementId: element.id,
      isTopHalfDesignerElement: true,
    },
  });

  const bottomHalf = useDroppable({
    id: `${element.id}-bottom`,
    data: {
      type: element.type,
      elementId: element.id,
      isBottomHalfDesignerElement: true,
    },
  });

  const leftHalf = useDroppable({
    id: `${element.id}-left`,
    data: {
      type: element.type,
      elementId: element.id,
      isLeftHalfDesignerElement: true,
    },
  });

  const rightHalf = useDroppable({
    id: `${element.id}-right`,
    data: {
      type: element.type,
      elementId: element.id,
      isRightHalfDesignerElement: true,
    },
  });

  const draggable = useDraggable({
    id: `${element.id}-drag-handler`,
    data: {
      type: element.type,
      elementId: element.id,
      isDesignerElement: true,
    },
  });

  if (draggable.isDragging) return null;

  const DesignerComponent = FormElements[element.type].designerComponent;
  const isSelected = selectedElement?.id === element.id;
  const colSpan = resolveColSpan(element.extraAttributes);

  return (
    <div
      ref={draggable.setNodeRef}
      {...draggable.listeners}
      {...draggable.attributes}
      style={{ gridColumn: `span ${colSpan} / span ${colSpan}` }}
      onMouseEnter={() => setMouseIsOver(true)}
      onMouseLeave={() => setMouseIsOver(false)}
      onClick={(e) => {
        e.stopPropagation();
        setSelectedElement(element);
      }}
      className={`relative flex flex-col text-[#1d1d1f] rounded-xl border px-4 py-3 cursor-pointer transition ${
        isSelected
          ? 'border-[#0071e3] ring-2 ring-[#0071e3]/20 bg-[#0071e3]/[0.02]'
          : 'border-transparent hover:border-black/[0.12] hover:bg-black/[0.015]'
      }`}
    >
      {/* 좌/우 분할 드롭존 */}
      <div
        ref={leftHalf.setNodeRef}
        className={`absolute h-full top-0 left-0 rounded-l-xl z-10 ${
          element.type === 'GroupField' ? 'w-3' : 'w-7'
        }`}
      />
      <div
        ref={rightHalf.setNodeRef}
        className={`absolute h-full top-0 right-0 rounded-r-xl z-10 ${
          element.type === 'GroupField' ? 'w-3' : 'w-7'
        }`}
      />

      {/* 상/하단 드롭존 (중앙 영역) */}
      <div
        ref={topHalf.setNodeRef}
        className={`absolute top-0 rounded-t-xl ${
          element.type === 'GroupField' ? 'left-3 right-3 h-3' : 'left-7 right-7 h-1/2'
        }`}
      />
      <div
        ref={bottomHalf.setNodeRef}
        className={`absolute bottom-0 rounded-b-xl ${
          element.type === 'GroupField' ? 'left-3 right-3 h-3' : 'left-7 right-7 h-1/2'
        }`}
      />

      {topHalf.isOver && (
        <div className="absolute top-0 left-0 w-full h-[3px] bg-[#0071e3] rounded-t-xl z-20" />
      )}
      {leftHalf.isOver && (
        <div className="absolute top-0 left-0 h-full w-[3px] bg-[#0071e3] rounded-l-xl z-20" />
      )}
      {rightHalf.isOver && (
        <div className="absolute top-0 right-0 h-full w-[3px] bg-[#0071e3] rounded-r-xl z-20" />
      )}

      {mouseIsOver && (
        <div className="absolute right-2 top-2 z-20 flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              removeElement(element.id);
            }}
            className="rounded-lg bg-red-500 p-1.5 text-white hover:bg-red-600 shadow-xs transition"
            title="요소 삭제"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className={element.type === 'GroupField' ? 'pointer-events-auto w-full' : 'pointer-events-none w-full'}>
        <DesignerComponent elementInstance={element} />
      </div>

      {bottomHalf.isOver && (
        <div className="absolute bottom-0 left-0 w-full h-[3px] bg-[#0071e3] rounded-b-xl z-20" />
      )}
    </div>
  );
}

function PageCanvas({
  pageIndex,
  pageCount,
  pageElements,
  paper,
  onRemovePage,
}: {
  pageIndex: number;
  pageCount: number;
  pageElements: FormElementInstance[];
  paper: ReturnType<typeof resolvePaperDimensions>;
  onRemovePage: (pageIndex: number) => void;
}) {
  const rows = useMemo(() => groupElementsIntoRows(pageElements), [pageElements]);

  const droppable = useDroppable({
    id: `designer-page-drop-${pageIndex}`,
    data: {
      isDesignerDropArea: true,
      pageIndex,
    },
  });

  return (
    <div className="flex flex-col items-center shrink-0">
      <div
        className="mb-2 flex items-center justify-between text-[11px] text-[#6e6e73]"
        style={{ width: paper.width }}
      >
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#1d1d1f]">
            {pageIndex + 1}페이지
          </span>
          <span>
            A4 {paper.orientation === 'LANDSCAPE' ? '가로 (297×210mm)' : '세로 (210×297mm)'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono">
            {paper.width}×{paper.minHeight}px · 여백 {paper.paddingX}/{paper.paddingY}px
          </span>
          {pageCount > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemovePage(pageIndex);
              }}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-red-600 hover:bg-red-50 transition"
              title="이 페이지 삭제"
            >
              <Trash2 className="h-3 w-3" />
              페이지 삭제
            </button>
          )}
        </div>
      </div>

      <div
        ref={droppable.setNodeRef}
        style={{
          width: paper.width,
          minHeight: paper.minHeight,
          paddingLeft: paper.paddingX,
          paddingRight: paper.paddingX,
          paddingTop: paper.paddingY,
          paddingBottom: paper.paddingY,
        }}
        className={`relative shrink-0 h-fit bg-white rounded-sm border shadow-sm grid grid-cols-12 gap-3 content-start transition ${
          droppable.isOver
            ? 'border-[#0071e3] ring-2 ring-[#0071e3]/20'
            : 'border-black/[0.12]'
        }`}
      >
        {pageElements.length === 0 ? (
          <div className="col-span-12 flex-1 min-h-[420px] flex flex-col items-center justify-center text-center border-2 border-dashed border-black/[0.08] rounded-xl p-8">
            <p className="text-sm font-semibold text-[#1d1d1f]">
              {pageIndex + 1}페이지에 구성 요소를 드래그하세요
            </p>
            <p className="text-xs text-[#86868b] mt-1.5">
              우측 요소 팔레트 또는 다른 페이지의 요소를 이곳으로 드래그해 배치할 수 있습니다.
            </p>
          </div>
        ) : (
          rows.map((row, rowIdx) => {
            const lastEl = row.items[row.items.length - 1]?.element;
            return (
              <React.Fragment key={`p${pageIndex}-row-${rowIdx}-${row.items[0]?.element.id}`}>
                {row.items.map(({ element }) => (
                  <DesignerElementWrapper key={element.id} element={element} />
                ))}
                {row.remainingCols > 0 && lastEl && (
                  <RowRemainingDropZone
                    pageIndex={pageIndex}
                    rowIdx={rowIdx}
                    afterElementId={lastEl.id}
                    remainingCols={row.remainingCols}
                  />
                )}
              </React.Fragment>
            );
          })
        )}
      </div>
    </div>
  );
}

export function Designer() {
  const {
    elements,
    setElements,
    layoutConfig,
    addPage,
    removePage,
    addElement,
    selectedElement,
    setSelectedElement,
  } = useDesigner();
  const paper = resolvePaperDimensions(layoutConfig);
  const pageCount = Math.max(1, layoutConfig.pageCount ?? 1);

  const elementsByPage = useMemo(() => {
    const map = new Map<number, FormElementInstance[]>();
    for (let i = 0; i < pageCount; i += 1) {
      map.set(i, []);
    }
    elements.forEach((el) => {
      const pIdx = Math.min(pageCount - 1, getPageIndex(el));
      const list = map.get(pIdx) ?? [];
      list.push(el);
      map.set(pIdx, list);
    });
    return map;
  }, [elements, pageCount]);

  useDndMonitor({
    onDragEnd: (event: DragEndEvent) => {
      const { active, over } = event;
      if (!active || !over) return;

      const isDesignerBtnElement = Boolean(active.data?.current?.isDesignerBtnElement);
      const isDraggingElement = Boolean(active.data?.current?.isDesignerElement);
      const isDroppingOverDesignerDropArea = Boolean(over.data?.current?.isDesignerDropArea);

      // 1. 페이지 빈/하단 드롭 영역
      if (isDroppingOverDesignerDropArea) {
        const targetPageIndex = Number(over.data?.current?.pageIndex ?? 0);

        if (isDesignerBtnElement) {
          const type = active.data?.current?.type as ElementsType;
          const constructed = FormElements[type].construct(generateElementId());
          const newElement = withAttrs(constructed, { pageIndex: targetPageIndex });
          addElement(elements.length, newElement);
          setSelectedElement(newElement);
          return;
        }

        if (isDraggingElement) {
          const activeId = active.data?.current?.elementId as string;
          const activeIdx = elements.findIndex((el) => el.id === activeId);
          if (activeIdx === -1) return;
          const moved = withAttrs(elements[activeIdx], { pageIndex: targetPageIndex });
          setElements((prev) => [...prev.filter((el) => el.id !== activeId), moved]);
          setSelectedElement(moved);
          return;
        }
      }

      // 2. 행의 우측 남은 공간 슬롯(RowRemainingDropZone)에 드롭
      const isRowRemainingSlot = Boolean(over.data?.current?.isRowRemainingSlot);
      if (isRowRemainingSlot) {
        const targetPageIndex = Number(over.data?.current?.pageIndex ?? 0);
        const afterElementId = over.data?.current?.afterElementId as string;
        const remainingCols = Number(over.data?.current?.remainingCols ?? 6);
        const afterIdx = elements.findIndex((el) => el.id === afterElementId);
        const insertIndex = afterIdx === -1 ? elements.length : afterIdx + 1;

        if (isDesignerBtnElement) {
          const type = active.data?.current?.type as ElementsType;
          const constructed = FormElements[type].construct(generateElementId());
          const newElement = withAttrs(constructed, {
            colSpan: remainingCols,
            pageIndex: targetPageIndex,
          });
          addElement(insertIndex, newElement);
          setSelectedElement(newElement);
          return;
        }

        if (isDraggingElement) {
          const activeId = active.data?.current?.elementId as string;
          const activeIdx = elements.findIndex((el) => el.id === activeId);
          if (activeIdx === -1) return;
          const moved = withAttrs(elements[activeIdx], {
            colSpan: remainingCols,
            pageIndex: targetPageIndex,
          });
          setElements((prev) => {
            const filtered = prev.filter((el) => el.id !== activeId);
            const newAfterIdx = filtered.findIndex((el) => el.id === afterElementId);
            const targetIdx = newAfterIdx === -1 ? filtered.length : newAfterIdx + 1;
            filtered.splice(targetIdx, 0, moved);
            return filtered;
          });
          setSelectedElement(moved);
          return;
        }
      }

      // 3. 그룹 박스 내부 드롭 영역(isGroupDropArea)에 드롭
      const isGroupDropArea = Boolean(over.data?.current?.isGroupDropArea);
      if (isGroupDropArea) {
        const targetGroupId = over.data?.current?.groupId as string | undefined;
        if (!targetGroupId) return;

        if (isDesignerBtnElement) {
          const type = active.data?.current?.type as ElementsType;
          if (type === 'GroupField') return;
          const newElement = FormElements[type].construct(generateElementId());
          setElements((prev) =>
            prev.map((el) =>
              el.id === targetGroupId
                ? { ...el, children: [...(el.children ?? []), newElement] }
                : el,
            ),
          );
          setSelectedElement(newElement);
          return;
        }

        if (isDraggingElement) {
          const activeId = active.data?.current?.elementId as string;
          if (activeId === targetGroupId) return;
          const activeIdx = elements.findIndex((el) => el.id === activeId);
          if (activeIdx === -1) return;
          const moving = elements[activeIdx];
          if (moving.type === 'GroupField') return;

          setElements((prev) =>
            prev
              .filter((el) => el.id !== activeId)
              .map((el) =>
                el.id === targetGroupId
                  ? { ...el, children: [...(el.children ?? []), moving] }
                  : el,
              ),
          );
          setSelectedElement(moving);
          return;
        }
      }

      const isTopHalf = Boolean(over.data?.current?.isTopHalfDesignerElement);
      const isBottomHalf = Boolean(over.data?.current?.isBottomHalfDesignerElement);
      const isLeftHalf = Boolean(over.data?.current?.isLeftHalfDesignerElement);
      const isRightHalf = Boolean(over.data?.current?.isRightHalfDesignerElement);
      const isSideHalf = isLeftHalf || isRightHalf;
      const isOverElement = isTopHalf || isBottomHalf || isSideHalf;

      if (!isOverElement) return;

      const overId = over.data?.current?.elementId as string;
      const overIdx = elements.findIndex((el) => el.id === overId);
      if (overIdx === -1) return;
      const targetEl = elements[overIdx];
      const targetPageIndex = getPageIndex(targetEl);

      // 3. 팔레트 -> 기존 요소 위/아래 또는 좌/우 분할
      if (isDesignerBtnElement) {
        const type = active.data?.current?.type as ElementsType;
        let newElement = withAttrs(FormElements[type].construct(generateElementId()), {
          pageIndex: targetPageIndex,
        });

        if (isSideHalf) {
          const targetCols = resolveColSpan(targetEl.extraAttributes);
          const nextTargetCols = targetCols === 12 ? 6 : targetCols;
          const newCols = targetCols === 12 ? 6 : Math.max(1, 12 - targetCols);
          newElement = withAttrs(newElement, { colSpan: newCols, pageIndex: targetPageIndex });

          setElements((prev) => {
            const next = [...prev];
            if (targetCols === 12) {
              next[overIdx] = withAttrs(targetEl, { colSpan: nextTargetCols });
            }
            const insertIdx = isRightHalf ? overIdx + 1 : overIdx;
            next.splice(insertIdx, 0, newElement);
            return next;
          });
          setSelectedElement(newElement);
          return;
        }

        const insertIdx = isBottomHalf ? overIdx + 1 : overIdx;
        addElement(insertIdx, newElement);
        setSelectedElement(newElement);
        return;
      }

      // 4. 기존 요소 재정렬 (위/아래 또는 좌/우, 페이지 이동 포함)
      if (isDraggingElement) {
        const activeId = active.data?.current?.elementId as string;
        if (activeId === overId) return;

        const activeIdx = elements.findIndex((el) => el.id === activeId);
        if (activeIdx === -1) return;

        let activeElement = withAttrs(elements[activeIdx], { pageIndex: targetPageIndex });

        if (isSideHalf) {
          const targetCols = resolveColSpan(targetEl.extraAttributes);
          const nextTargetCols = targetCols === 12 ? 6 : targetCols;
          const movedCols = targetCols === 12 ? 6 : Math.max(1, 12 - targetCols);
          activeElement = withAttrs(activeElement, { colSpan: movedCols });

          setElements((prev) => {
            const updated = prev.map((el) =>
              el.id === overId && targetCols === 12
                ? withAttrs(el, { colSpan: nextTargetCols })
                : el,
            );
            const filtered = updated.filter((el) => el.id !== activeId);
            const newOverIdx = filtered.findIndex((el) => el.id === overId);
            const insertIdx = isRightHalf ? newOverIdx + 1 : newOverIdx;
            filtered.splice(Math.max(0, insertIdx), 0, activeElement);
            return filtered;
          });
          setSelectedElement(activeElement);
          return;
        }

        setElements((prev) => {
          const filtered = prev.filter((el) => el.id !== activeId);
          const newOverIdx = filtered.findIndex((el) => el.id === overId);
          const insertIdx = isBottomHalf ? newOverIdx + 1 : newOverIdx;
          filtered.splice(Math.max(0, insertIdx), 0, activeElement);
          return filtered;
        });
        setSelectedElement(activeElement);
      }
    },
  });

  const handleRemovePage = (pageIndex: number) => {
    const pageEls = elementsByPage.get(pageIndex) ?? [];
    if (
      pageEls.length > 0 &&
      !confirm(`${pageIndex + 1}페이지에 ${pageEls.length}개의 요소가 있습니다. 페이지를 삭제하시겠습니까?`)
    ) {
      return;
    }
    removePage(pageIndex);
  };

  return (
    <div className="flex w-full h-full overflow-hidden">
      <div
        className="flex-1 h-full overflow-auto p-6 sm:p-8 flex flex-col items-center gap-8 bg-[#f5f5f7]"
        onClick={() => {
          if (selectedElement) setSelectedElement(null);
        }}
      >
        {Array.from({ length: pageCount }, (_, pageIdx) => (
          <PageCanvas
            key={`page-${pageIdx}`}
            pageIndex={pageIdx}
            pageCount={pageCount}
            pageElements={elementsByPage.get(pageIdx) ?? []}
            paper={paper}
            onRemovePage={handleRemovePage}
          />
        ))}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addPage();
          }}
          className="inline-flex items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white/80 px-6 py-3 text-xs font-semibold text-slate-700 hover:border-[#0071e3] hover:text-[#0071e3] hover:bg-white transition shrink-0"
        >
          <FilePlus2 className="h-4 w-4" />
          페이지 추가 ({pageCount + 1}페이지)
        </button>
      </div>

      <DesignerSidebar />
    </div>
  );
}
