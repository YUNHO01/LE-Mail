'use client';

import React from 'react';
import { X } from 'lucide-react';
import { useDesigner } from './DesignerContext';
import { FormElements } from './FormElements';
import { CommonPropertiesSection } from './CommonPropertiesSection';

export function PropertiesFormSidebar() {
  const { selectedElement, setSelectedElement } = useDesigner();
  if (!selectedElement) return null;

  const PropertiesForm = FormElements[selectedElement.type].propertiesComponent;

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-black/[0.08]">
        <div>
          <p className="text-xs font-semibold text-[#1d1d1f]">요소 속성</p>
          <p className="text-[10px] text-[#86868b] font-mono">{selectedElement.type}</p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedElement(null)}
          className="rounded-lg p-1 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          title="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <PropertiesForm elementInstance={selectedElement} />
      <CommonPropertiesSection elementInstance={selectedElement} />
    </div>
  );
}
