'use client';

import React from 'react';
import { useDraggable } from '@dnd-kit/core';
import { FormElements, type FormElement } from './FormElements';
import type { ElementsType } from '@lemail/shared-types';

function SidebarBtnElement({ formElement }: { formElement: FormElement }) {
  const { label, icon: Icon } = formElement.designerBtnElement;
  const draggable = useDraggable({
    id: `designer-btn-${formElement.type}`,
    data: {
      type: formElement.type,
      isDesignerBtnElement: true,
    },
  });

  return (
    <button
      ref={draggable.setNodeRef}
      type="button"
      {...draggable.listeners}
      {...draggable.attributes}
      className={`flex flex-col items-center justify-center gap-1.5 h-20 rounded-xl border border-black/[0.08] bg-white hover:border-[#0071e3]/50 hover:bg-[#0071e3]/[0.03] cursor-grab active:cursor-grabbing transition shadow-2xs ${
        draggable.isDragging ? 'ring-2 ring-[#0071e3] opacity-60' : ''
      }`}
    >
      <Icon className="h-5 w-5 text-[#0071e3]" />
      <span className="text-[11px] font-medium text-[#1d1d1f] text-center px-1 leading-tight">
        {label}
      </span>
    </button>
  );
}

export function SidebarBtnElementDragOverlay({ formElement }: { formElement: FormElement }) {
  const { label, icon: Icon } = formElement.designerBtnElement;
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 h-20 w-28 rounded-xl border border-[#0071e3] bg-white shadow-lg opacity-90 cursor-grabbing">
      <Icon className="h-5 w-5 text-[#0071e3]" />
      <span className="text-[11px] font-medium text-[#1d1d1f]">{label}</span>
    </div>
  );
}

const DOC_ELEMENTS: ElementsType[] = [
  'DocumentTitleField',
  'GroupField',
  'TextField',
  'RichTextField',
  'SeparatorField',
  'SpacerField',
];

const INPUT_ELEMENTS: ElementsType[] = [
  'NumberField',
  'TextAreaField',
  'DateField',
  'SelectField',
  'CheckboxField',
];

export function FormElementsSidebar() {
  return (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-2.5">
          문서 구성 요소
        </p>
        <div className="grid grid-cols-2 gap-2">
          {DOC_ELEMENTS.map((type) => (
            <SidebarBtnElement key={type} formElement={FormElements[type]} />
          ))}
        </div>
      </div>

      <div>
        <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-2.5">
          추가 입력 요소
        </p>
        <div className="grid grid-cols-2 gap-2">
          {INPUT_ELEMENTS.map((type) => (
            <SidebarBtnElement key={type} formElement={FormElements[type]} />
          ))}
        </div>
      </div>
    </div>
  );
}
