'use client';

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Type } from 'lucide-react';
import type { ElementsType, FormElementInstance } from '@lemail/shared-types';
import type { FormElement, SubmitFunction } from '../FormElements';
import { useDesigner } from '../DesignerContext';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import { resolveLabelAlignClass, resolveLabelCols } from '../layoutUtils';

const type: ElementsType = 'TextField';

const extraAttributes = {
  label: '제 목',
  helperText: '',
  required: false,
  placeHolder: '내용을 입력하세요',
  layout: 'horizontal' as const,
  labelCols: 3,
  labelAlign: 'left' as const,
  colSpan: 12,
};

const propertiesSchema = z.object({
  label: z.string().min(1, '라벨을 입력하세요.').max(60),
  placeHolder: z.string().max(100),
  helperText: z.string().max(200),
  required: z.boolean(),
});

type PropertiesFormValues = z.infer<typeof propertiesSchema>;

function DesignerComponent({ elementInstance }: { elementInstance: FormElementInstance }) {
  const attrs = elementInstance.extraAttributes ?? {};
  const label = String(attrs.label ?? extraAttributes.label);
  const placeHolder = String(attrs.placeHolder ?? '');
  const helperText = String(attrs.helperText ?? '');
  const required = Boolean(attrs.required);
  const readOnly = Boolean(attrs.readOnly);
  const defaultValue = String(attrs.defaultValue ?? '');
  const isHorizontal = (attrs.layout || 'horizontal') === 'horizontal';
  const labelCols = resolveLabelCols(attrs);
  const labelAlignClass = resolveLabelAlignClass(attrs);

  return (
    <div
      className={isHorizontal ? 'grid grid-cols-12 items-center gap-3 w-full' : 'flex flex-col gap-1.5 w-full'}
    >
      <label
        className={`text-xs text-[#86868b] shrink-0 ${labelAlignClass}`}
        style={isHorizontal ? { gridColumn: `span ${labelCols} / span ${labelCols}` } : undefined}
      >
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </label>

      <div
        className="min-w-0"
        style={
          isHorizontal
            ? { gridColumn: `span ${12 - labelCols} / span ${12 - labelCols}` }
            : undefined
        }
      >
        {readOnly ? (
          <div className="text-xs font-medium text-[#1d1d1f] py-1">
            {defaultValue || placeHolder || '-'}
          </div>
        ) : (
          <input
            type="text"
            readOnly
            disabled
            value={defaultValue}
            placeholder={placeHolder}
            className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b]"
          />
        )}
        {helperText && <p className="text-[11px] text-[#86868b] mt-1">{helperText}</p>}
      </div>
    </div>
  );
}

function FormComponent({
  elementInstance,
  submitValue,
  isInvalid,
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
  const label = String(attrs.label ?? extraAttributes.label);
  const placeHolder = String(attrs.placeHolder ?? '');
  const helperText = String(attrs.helperText ?? '');
  const required = Boolean(attrs.required);
  const isReadOnly = Boolean(attrs.readOnly) || Boolean(disabled);
  const initialVal = defaultValue ?? String(attrs.defaultValue ?? '');
  const isHorizontal = (attrs.layout || 'horizontal') === 'horizontal';
  const labelCols = resolveLabelCols(attrs);
  const labelAlignClass = resolveLabelAlignClass(attrs);

  const [value, setValue] = useState(initialVal);
  const [error, setError] = useState(false);

  useEffect(() => {
    setError(isInvalid === true);
  }, [isInvalid]);

  return (
    <div
      className={isHorizontal ? 'grid grid-cols-12 items-center gap-3 w-full' : 'flex flex-col gap-1.5 w-full'}
    >
      <label
        className={`text-xs shrink-0 ${labelAlignClass} ${error ? 'text-red-600' : 'text-[#86868b]'}`}
        style={isHorizontal ? { gridColumn: `span ${labelCols} / span ${labelCols}` } : undefined}
      >
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </label>

      <div
        className="min-w-0"
        style={
          isHorizontal
            ? { gridColumn: `span ${12 - labelCols} / span ${12 - labelCols}` }
            : undefined
        }
      >
        {isReadOnly ? (
          <div className="text-xs font-medium text-[#1d1d1f] py-1">
            {value || '-'}
          </div>
        ) : (
          <input
            type="text"
            value={value}
            placeholder={placeHolder}
            onChange={(e) => setValue(e.target.value)}
            onBlur={(e) => {
              if (!submitValue) return;
              const valid = TextFieldFormElement.validate(elementInstance, e.target.value);
              setError(!valid);
              if (valid) submitValue(elementInstance.id, e.target.value);
            }}
            className={`w-full rounded-lg border bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] focus:outline-none transition ${
              error
                ? 'border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500/20'
                : 'border-black/[0.12] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20'
            }`}
          />
        )}
        {helperText && (
          <p className={`text-[11px] mt-1 ${error ? 'text-red-600' : 'text-[#86868b]'}`}>
            {helperText}
          </p>
        )}
      </div>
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
      label: String(attrs.label ?? extraAttributes.label),
      placeHolder: String(attrs.placeHolder ?? ''),
      helperText: String(attrs.helperText ?? ''),
      required: Boolean(attrs.required),
    },
  });

  useEffect(() => {
    const nextAttrs = elementInstance.extraAttributes ?? {};
    form.reset({
      label: String(nextAttrs.label ?? extraAttributes.label),
      placeHolder: String(nextAttrs.placeHolder ?? ''),
      helperText: String(nextAttrs.helperText ?? ''),
      required: Boolean(nextAttrs.required),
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

  const watchRequired = form.watch('required');

  return (
    <form
      onBlur={form.handleSubmit(applyChanges)}
      onSubmit={(e) => e.preventDefault()}
      className="space-y-3"
    >
      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">라벨</label>
        <input
          type="text"
          {...form.register('label')}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">안내 문구 (Placeholder)</label>
        <input
          type="text"
          {...form.register('placeHolder')}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">보조 설명</label>
        <input
          type="text"
          {...form.register('helperText')}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        />
      </div>

      <div className="flex items-center justify-between rounded-lg border border-black/[0.08] px-3 py-2">
        <span className="text-xs font-medium text-[#1d1d1f]">필수 입력</span>
        <ToggleSwitch
          checked={watchRequired}
          onChange={(val) => {
            form.setValue('required', val);
            form.handleSubmit(applyChanges)();
          }}
          size="sm"
        />
      </div>
    </form>
  );
}

export const TextFieldFormElement: FormElement = {
  type,
  construct: (id: string) => ({
    id,
    type,
    extraAttributes: { ...extraAttributes },
  }),
  designerBtnElement: {
    icon: Type,
    label: '텍스트 입력',
  },
  designerComponent: DesignerComponent,
  formComponent: FormComponent,
  propertiesComponent: PropertiesComponent,
  validate: (formElement, currentValue) => {
    if (formElement.extraAttributes?.required) {
      return currentValue.trim().length > 0;
    }
    return true;
  },
};
