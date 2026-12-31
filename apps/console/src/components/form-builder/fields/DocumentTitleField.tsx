'use client';

import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Heading1 } from 'lucide-react';
import type { ElementsType, FormElementInstance } from '@lemail/shared-types';
import type { FormElement } from '../FormElements';
import { useDesigner } from '../DesignerContext';

const type: ElementsType = 'DocumentTitleField';

const extraAttributes = {
  text: '문서 제목',
  align: 'center' as 'left' | 'center' | 'right',
  fontSize: 24,
  fontWeight: 'bold' as 'semibold' | 'bold',
};

const propertiesSchema = z.object({
  text: z.string().min(1, '타이틀 문구를 입력하세요.').max(120),
  align: z.enum(['left', 'center', 'right']),
  fontSize: z.number().min(14).max(48),
  fontWeight: z.enum(['semibold', 'bold']),
});

type PropertiesFormValues = z.infer<typeof propertiesSchema>;

function TitleDisplay({ elementInstance }: { elementInstance: FormElementInstance }) {
  const attrs = elementInstance.extraAttributes ?? {};
  const text = String(attrs.text ?? extraAttributes.text);
  const align = (attrs.align as 'left' | 'center' | 'right') || 'center';
  const fontSize = typeof attrs.fontSize === 'number' ? attrs.fontSize : 24;
  const fontWeight = attrs.fontWeight === 'semibold' ? 'font-semibold' : 'font-bold';
  const alignClass =
    align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center';

  return (
    <div className={`w-full py-2 text-[#1d1d1f] tracking-tight ${alignClass} ${fontWeight}`} style={{ fontSize }}>
      {text}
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
      text: String(attrs.text ?? extraAttributes.text),
      align: (attrs.align as 'left' | 'center' | 'right') || 'center',
      fontSize: typeof attrs.fontSize === 'number' ? attrs.fontSize : 24,
      fontWeight: attrs.fontWeight === 'semibold' ? 'semibold' : 'bold',
    },
  });

  useEffect(() => {
    const nextAttrs = elementInstance.extraAttributes ?? {};
    form.reset({
      text: String(nextAttrs.text ?? extraAttributes.text),
      align: (nextAttrs.align as 'left' | 'center' | 'right') || 'center',
      fontSize: typeof nextAttrs.fontSize === 'number' ? nextAttrs.fontSize : 24,
      fontWeight: nextAttrs.fontWeight === 'semibold' ? 'semibold' : 'bold',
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
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">타이틀 문구</label>
        <input
          type="text"
          {...form.register('text')}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">정렬</label>
          <select
            {...form.register('align')}
            onChange={(e) => {
              form.setValue('align', e.target.value as 'left' | 'center' | 'right');
              form.handleSubmit(applyChanges)();
            }}
            className="w-full rounded-lg border border-black/[0.12] bg-white px-2 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          >
            <option value="left">왼쪽</option>
            <option value="center">가운데</option>
            <option value="right">오른쪽</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">크기 (px)</label>
          <input
            type="number"
            min={14}
            max={48}
            {...form.register('fontSize', { valueAsNumber: true })}
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">굵기</label>
        <select
          {...form.register('fontWeight')}
          onChange={(e) => {
            form.setValue('fontWeight', e.target.value as 'semibold' | 'bold');
            form.handleSubmit(applyChanges)();
          }}
          className="w-full rounded-lg border border-black/[0.12] bg-white px-2 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        >
          <option value="bold">굵게 (Bold)</option>
          <option value="semibold">중간 굵기 (Semibold)</option>
        </select>
      </div>
    </form>
  );
}

export const DocumentTitleFieldFormElement: FormElement = {
  type,
  construct: (id: string) => ({
    id,
    type,
    extraAttributes: { ...extraAttributes },
  }),
  designerBtnElement: {
    icon: Heading1,
    label: '문서 타이틀',
  },
  designerComponent: TitleDisplay,
  formComponent: TitleDisplay,
  propertiesComponent: PropertiesComponent,
  validate: () => true,
};
