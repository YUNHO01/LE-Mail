'use client';

import React, { useState } from 'react';
import { DragOverlay, useDndMonitor, type Active } from '@dnd-kit/core';
import type { ElementsType } from '@lemail/shared-types';
import { useDesigner } from './DesignerContext';
import { FormElements } from './FormElements';
import { SidebarBtnElementDragOverlay } from './FormElementsSidebar';

export function DragOverlayWrapper() {
  const { elements } = useDesigner();
  const [draggedItem, setDraggedItem] = useState<Active | null>(null);

  useDndMonitor({
    onDragStart: (event) => {
      setDraggedItem(event.active);
    },
    onDragCancel: () => {
      setDraggedItem(null);
    },
    onDragEnd: () => {
      setDraggedItem(null);
    },
  });

  if (!draggedItem) return null;

  let node: React.ReactNode = <div className="text-xs text-[#6e6e73]">드래그 중</div>;
  const isSidebarBtnElement = draggedItem.data?.current?.isDesignerBtnElement;

  if (isSidebarBtnElement) {
    const type = draggedItem.data?.current?.type as ElementsType;
    node = <SidebarBtnElementDragOverlay formElement={FormElements[type]} />;
  }

  const isDesignerElement = draggedItem.data?.current?.isDesignerElement;
  if (isDesignerElement) {
    const elementId = draggedItem.data?.current?.elementId;
    const element = elements.find((el) => el.id === elementId);
    if (element) {
      const DesignerElementComponent = FormElements[element.type].designerComponent;
      node = (
        <div className="flex bg-white border border-[#0071e3] rounded-xl w-full max-w-[700px] py-3 px-4 opacity-85 shadow-lg pointer-events-none">
          <DesignerElementComponent elementInstance={element} />
        </div>
      );
    }
  }

  return <DragOverlay>{node}</DragOverlay>;
}
