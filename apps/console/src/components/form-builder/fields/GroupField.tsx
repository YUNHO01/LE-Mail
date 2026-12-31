'use client';

import React, { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useDroppable } from '@dnd-kit/core';
import { LayoutGrid, Trash2 } from 'lucide-react';
import type { ElementsType, FormElementInstance } from '@lemail/shared-types';
import { FormElements, type FormElement, type SubmitFunction } from '../FormElements';
import { useDesigner } from '../DesignerContext';
import { ToggleSwitch } from '../../common/ToggleSwitch';
import { groupElementsIntoRows, resolveColSpan } from '../layoutUtils';

const type: ElementsType = 'GroupField';

const extraAttributes = {
  title: '그룹 정보',
  showHeader: true,
  showRowDividers: true,
  colSpan: 12,
};

const propertiesSchema = z.object({
  title: z.string().min(1, '그룹 제목을 입력하세요.').max(100),
  showHeader: z.boolean(),
  showRowDividers: z.boolean(),
  colSpan: z.number().min(1).max(12),
});

type PropertiesFormValues = z.infer<typeof propertiesSchema>;

function DesignerComponent({ elementInstance }: { elementInstance: FormElementInstance }) {
  const { selectedElement, setSelectedElement, removeElement } = useDesigner();
  const attrs = elementInstance.extraAttributes ?? {};
  const title = typeof attrs.title === 'string' && attrs.title.trim() ? attrs.title : '그룹 정보';
  const showHeader = attrs.showHeader !== false;
  const showRowDividers = attrs.showRowDividers !== false;
  const children = elementInstance.children ?? [];

  const droppable = useDroppable({
    id: `group-drop-${elementInstance.id}`,
    data: {
      isGroupDropArea: true,
      groupId: elementInstance.id,
    },
  });

  const rows = useMemo(() => groupElementsIntoRows(children), [children]);

  return (
    <div
      className={`w-full rounded-2xl border bg-white overflow-hidden transition ${
        droppable.isOver
          ? 'border-[#0071e3] ring-2 ring-[#0071e3]/20 bg-[#0071e3]/[0.02]'
          : 'border-black/[0.08]'
      }`}
    >
      {showHeader && (
        <div className="bg-black/[0.02] px-4 py-2.5 border-b border-black/[0.06] flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#6e6e73]">{title}</span>
          <span className="text-[10px] text-[#86868b]">{children.length}개 필드</span>
        </div>
      )}

      <div ref={droppable.setNodeRef} className="min-h-[72px]">
        {children.length === 0 ? (
          <div className="m-3 flex min-h-[60px] items-center justify-center rounded-xl border border-dashed border-black/[0.12] bg-black/[0.015] px-4 py-3 text-center text-xs text-[#86868b]">
            좌측 요소를 여기에 드래그하여 그룹 안에 배치하세요
          </div>
        ) : (
          <div>
            {rows.map((row, rowIdx) => (
              <div
                key={rowIdx}
                className={`grid grid-cols-12 gap-3 px-4 py-2.5 ${
                  showRowDividers && rowIdx > 0 ? 'border-t border-black/[0.05]' : ''
                }`}
              >
                {row.items.map((item) => {
                  const child = item.element;
                  const childColSpan = item.colSpan;
                  const ChildDesigner = FormElements[child.type]?.designerComponent;
                  const isChildSelected = selectedElement?.id === child.id;

                  return (
                    <div
                      key={child.id}
                      style={{ gridColumn: `span ${childColSpan} / span ${childColSpan}` }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedElement(child);
                      }}
                      className={`group/child relative rounded-lg border px-2.5 py-2 cursor-pointer transition ${
                        isChildSelected
                          ? 'border-[#0071e3] ring-2 ring-[#0071e3]/20 bg-[#0071e3]/[0.02]'
                          : 'border-transparent hover:border-black/[0.12] hover:bg-black/[0.015]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeElement(child.id);
                        }}
                        className="absolute right-1.5 top-1.5 z-20 hidden group-hover/child:inline-flex rounded-md bg-red-500 p-1 text-white hover:bg-red-600 shadow-xs transition"
                        title="하위 요소 삭제"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                      <div className="pointer-events-none w-full">
                        {ChildDesigner ? (
                          <ChildDesigner elementInstance={child} />
                        ) : (
                          <span className="text-xs text-slate-400">{child.type}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FormComponent({
  elementInstance,
  submitValue,
  isInvalid,
  defaultValue,
}: {
  elementInstance: FormElementInstance;
  submitValue?: SubmitFunction;
  isInvalid?: boolean;
  defaultValue?: string;
}) {
  const attrs = elementInstance.extraAttributes ?? {};
  const title = typeof attrs.title === 'string' && attrs.title.trim() ? attrs.title : '그룹 정보';
  const showHeader = attrs.showHeader !== false;
  const showRowDividers = attrs.showRowDividers !== false;
  const children = elementInstance.children ?? [];

  const rows = useMemo(() => groupElementsIntoRows(children), [children]);

  return (
    <div className="w-full rounded-2xl border border-black/[0.08] bg-white overflow-hidden">
      {showHeader && (
        <div className="bg-black/[0.02] px-4 py-2.5 border-b border-black/[0.06]">
          <h4 className="text-[11px] font-semibold text-[#6e6e73]">{title}</h4>
        </div>
      )}
      {children.length > 0 && (
        <div>
          {rows.map((row, rowIdx) => (
            <div
              key={rowIdx}
              className={`grid grid-cols-12 gap-3 px-4 py-2.5 ${
                showRowDividers && rowIdx > 0 ? 'border-t border-black/[0.05]' : ''
              }`}
            >
              {row.items.map((item) => {
                const child = item.element;
                const childColSpan = item.colSpan;
                const ChildForm = FormElements[child.type]?.formComponent;
                return (
                  <div
                    key={child.id}
                    style={{ gridColumn: `span ${childColSpan} / span ${childColSpan}` }}
                  >
                    {ChildForm && (
                      <ChildForm
                        elementInstance={child}
                        submitValue={submitValue}
                        isInvalid={isInvalid}
                        defaultValue={defaultValue}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PropertiesComponent({ elementInstance }: { elementInstance: FormElementInstance }) {
  const { updateElement } = useDesigner();
  const attrs = elementInstance.extraAttributes ?? {};

  const form = useForm<PropertiesFormValues>({
    resolver: zodResolver(propertiesSchema),
    mode: 'onBlur',
    defaultValues: {
      title: typeof attrs.title === 'string' && attrs.title.trim() ? attrs.title : '그룹 정보',
      showHeader: attrs.showHeader !== false,
      showRowDividers: attrs.showRowDividers !== false,
      colSpan: resolveColSpan(attrs),
    },
  });

  useEffect(() => {
    const nextAttrs = elementInstance.extraAttributes ?? {};
    form.reset({
      title:
        typeof nextAttrs.title === 'string' && nextAttrs.title.trim()
          ? nextAttrs.title
          : '그룹 정보',
      showHeader: nextAttrs.showHeader !== false,
      showRowDividers: nextAttrs.showRowDividers !== false,
      colSpan: resolveColSpan(nextAttrs),
    });
  }, [elementInstance, form]);

  const applyChanges = (values: PropertiesFormValues) => {
    updateElement(elementInstance.id, {
      ...elementInstance,
      extraAttributes: {
        ...(elementInstance.extraAttributes ?? {}),
        ...values,
      },
    });
  };

  return (
    <form
      onBlur={form.handleSubmit(applyChanges)}
      onSubmit={(e) => e.preventDefault()}
      className="space-y-3"
    >
      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">그룹 제목</label>
        <input
          type="text"
          {...form.register('title')}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        />
        {form.formState.errors.title && (
          <p className="mt-1 text-[11px] text-red-500">{form.formState.errors.title.message}</p>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">그리드 폭 (12열 기준)</label>
        <select
          value={form.watch('colSpan')}
          onChange={(e) => {
            const next = Number(e.target.value);
            form.setValue('colSpan', next);
            applyChanges({ ...form.getValues(), colSpan: next });
          }}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none bg-white"
        >
          {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}열 ({Math.round((n / 12) * 100)}%)
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-black/[0.08] px-3 py-2">
        <span className="text-xs font-medium text-[#1d1d1f]">그룹 헤더 표시</span>
        <ToggleSwitch
          checked={form.watch('showHeader')}
          onChange={(checked) => {
            form.setValue('showHeader', checked);
            applyChanges({ ...form.getValues(), showHeader: checked });
          }}
          size="sm"
        />
      </div>

      <div className="flex items-center justify-between rounded-lg border border-black/[0.08] px-3 py-2">
        <span className="text-xs font-medium text-[#1d1d1f]">행 구분선 표시</span>
        <ToggleSwitch
          checked={form.watch('showRowDividers')}
          onChange={(checked) => {
            form.setValue('showRowDividers', checked);
            applyChanges({ ...form.getValues(), showRowDividers: checked });
          }}
          size="sm"
        />
      </div>
    </form>
  );
}

export const GroupFieldFormElement: FormElement = {
  type,
  construct: (id: string) => ({
    id,
    type,
    extraAttributes: { ...extraAttributes },
    children: [],
  }),
  designerBtnElement: {
    icon: LayoutGrid,
    label: '그룹 박스',
  },
  designerComponent: DesignerComponent,
  formComponent: FormComponent,
  propertiesComponent: PropertiesComponent,
  validate: () => true,
};
