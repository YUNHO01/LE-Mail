'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import type { ElementsType, FormElementInstance } from '@lemail/shared-types';
import type { FormElement, SubmitFunction } from '../FormElements';
import { useDesigner } from '../DesignerContext';

const QuillEditor = dynamic(
  () => import('@/components/common/QuillEditor').then((m) => m.QuillEditor),
  { ssr: false },
);

const type: ElementsType = 'RichTextField';

const extraAttributes = {
  label: '',
  placeholder: '내용을 입력하십시오.',
  minHeight: 360,
  defaultHtml: '',
  fieldKey: 'doc.body',
};

const propertiesSchema = z.object({
  label: z.string().max(60),
  placeholder: z.string().max(120),
  minHeight: z.number().min(120).max(900),
  defaultHtml: z.string().max(50000),
});

type PropertiesFormValues = z.infer<typeof propertiesSchema>;

function DesignerComponent({ elementInstance }: { elementInstance: FormElementInstance }) {
  const attrs = elementInstance.extraAttributes ?? {};
  const label = String(attrs.label ?? '');
  const placeholder = String(attrs.placeholder ?? extraAttributes.placeholder);
  const minHeight = typeof attrs.minHeight === 'number' ? attrs.minHeight : 360;
  const defaultHtml = String(attrs.defaultHtml ?? '');

  return (
    <div className="w-full rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 bg-black/[0.02] border-b border-black/[0.06]">
        <span className="text-[11px] font-semibold text-[#6e6e73]">{label || '본문'}</span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6e6e73]">
          <span>서식 도구 접기</span>
          <ChevronUp className="h-3.5 w-3.5" />
        </span>
      </div>
      <QuillEditor
        value={defaultHtml}
        onChange={() => {}}
        readOnly={true}
        showToolbar={true}
        placeholder={placeholder}
        minHeight={`${Math.min(minHeight, 360)}px`}
      />
    </div>
  );
}

function FormComponent({
  elementInstance,
  submitValue,
  defaultValue,
  disabled,
}: {
  elementInstance: FormElementInstance;
  submitValue?: SubmitFunction;
  isInvalid?: boolean;
  defaultValue?: string;
  disabled?: boolean;
}) {
  const attrs = elementInstance.extraAttributes ?? {};
  const label = String(attrs.label ?? '');
  const placeholder = String(attrs.placeholder ?? extraAttributes.placeholder);
  const minHeight = typeof attrs.minHeight === 'number' ? attrs.minHeight : 360;
  const initialHtml = defaultValue ?? String(attrs.defaultHtml ?? '');

  const [html, setHtml] = useState(initialHtml);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);

  useEffect(() => {
    setHtml(defaultValue ?? String(elementInstance.extraAttributes?.defaultHtml ?? ''));
  }, [defaultValue, elementInstance]);

  return (
    <div className="w-full rounded-2xl bg-white border border-black/[0.08] overflow-hidden transition-all focus-within:border-[#0071e3] focus-within:ring-2 focus-within:ring-[#0071e3]/15">
      <div className="flex items-center justify-between px-4 py-2 bg-black/[0.02] border-b border-black/[0.06]">
        <span className="text-[11px] font-semibold text-[#6e6e73]">{label || '본문'}</span>
        {!disabled && (
          <button
            type="button"
            onClick={() => setToolbarCollapsed((prev) => !prev)}
            aria-expanded={!toolbarCollapsed}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
          >
            <span>{toolbarCollapsed ? '서식 도구 펼치기' : '서식 도구 접기'}</span>
            {toolbarCollapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>
      <QuillEditor
        value={html}
        onChange={(nextHtml) => {
          setHtml(nextHtml);
          if (submitValue) submitValue(elementInstance.id, nextHtml);
        }}
        onBlur={(nextHtml) => {
          if (submitValue) submitValue(elementInstance.id, nextHtml);
        }}
        readOnly={Boolean(disabled)}
        showToolbar={!disabled && !toolbarCollapsed}
        placeholder={placeholder}
        minHeight={`${minHeight}px`}
      />
    </div>
  );
}

function PropertiesComponent({ elementInstance }: { elementInstance: FormElementInstance }) {
  const { updateElement } = useDesigner();
  const attrs = elementInstance.extraAttributes ?? {};
  const initialHtml = String(attrs.defaultHtml ?? '');
  const [editorHtml, setEditorHtml] = useState(initialHtml);

  const form = useForm<PropertiesFormValues>({
    resolver: zodResolver(propertiesSchema),
    mode: 'onBlur',
    defaultValues: {
      label: String(attrs.label ?? ''),
      placeholder: String(attrs.placeholder ?? extraAttributes.placeholder),
      minHeight: typeof attrs.minHeight === 'number' ? attrs.minHeight : 360,
      defaultHtml: initialHtml,
    },
  });

  useEffect(() => {
    const nextAttrs = elementInstance.extraAttributes ?? {};
    const nextHtml = String(nextAttrs.defaultHtml ?? '');
    setEditorHtml(nextHtml);
    form.reset({
      label: String(nextAttrs.label ?? ''),
      placeholder: String(nextAttrs.placeholder ?? extraAttributes.placeholder),
      minHeight: typeof nextAttrs.minHeight === 'number' ? nextAttrs.minHeight : 360,
      defaultHtml: nextHtml,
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
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">상단 라벨 (선택)</label>
        <input
          type="text"
          {...form.register('label')}
          placeholder="비워두면 라벨 없이 본문만 표시"
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">안내 문구</label>
          <input
            type="text"
            {...form.register('placeholder')}
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">최소 높이 (px)</label>
          <input
            type="number"
            min={120}
            max={900}
            {...form.register('minHeight', { valueAsNumber: true })}
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="block text-xs font-medium text-[#1d1d1f]">
            기본 본문 템플릿 (Quill)
          </label>
          <button
            type="button"
            onClick={() => {
              form.setValue('defaultHtml', editorHtml);
              form.handleSubmit(applyChanges)();
            }}
            className="text-[11px] font-semibold text-[#0071e3] hover:underline"
          >
            적용
          </button>
        </div>
        <QuillEditor
          value={editorHtml}
          onChange={(nextHtml) => {
            setEditorHtml(nextHtml);
            form.setValue('defaultHtml', nextHtml);
          }}
          onBlur={(nextHtml) => {
            setEditorHtml(nextHtml);
            form.setValue('defaultHtml', nextHtml);
            form.handleSubmit(applyChanges)();
          }}
          placeholder="양식 기본 본문(표, 안내 문구 등)을 작성하세요."
          minHeight="180px"
        />
      </div>
    </form>
  );
}

export const RichTextFieldFormElement: FormElement = {
  type,
  construct: (id: string) => ({
    id,
    type,
    extraAttributes: { ...extraAttributes },
  }),
  designerBtnElement: {
    icon: FileText,
    label: '본문 에디터',
  },
  designerComponent: DesignerComponent,
  formComponent: FormComponent,
  propertiesComponent: PropertiesComponent,
  validate: () => true,
};
