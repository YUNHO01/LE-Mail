'use client';

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type {
  FormAutoBindSource,
  FormElementInstance,
  FormFieldLayout,
  FormLabelAlign,
} from '@lemail/shared-types';
import { useDesigner } from './DesignerContext';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import {
  CUSTOM_FIELD_KEY_VALUE,
  FORM_FIELD_KEY_GROUPS,
  isPresetFieldKey,
} from './fieldKeyRegistry';
import { resolveColSpan, resolveLabelCols } from './layoutUtils';

const commonPropertiesSchema = z.object({
  fieldKey: z
    .string()
    .max(64, '64자 이하로 입력하세요.')
    .regex(/^[a-zA-Z0-9_.]*$/, '영문, 숫자, 언더스코어(_), 점(.)만 허용됩니다.'),
  defaultValue: z.string().max(500),
  autoBindSource: z.enum(['NONE', 'TENANT_NAME', 'USER_NAME', 'DEPT_NAME', 'TODAY']),
  readOnly: z.boolean(),
  layout: z.enum(['vertical', 'horizontal']),
  labelCols: z.number().min(1).max(11),
  labelAlign: z.enum(['left', 'center', 'right']),
  colSpan: z.number().min(1).max(12),
});

type CommonPropertiesFormValues = z.infer<typeof commonPropertiesSchema>;

const AUTO_BIND_OPTIONS: { value: FormAutoBindSource; label: string }[] = [
  { value: 'NONE', label: '없음 (직접 입력)' },
  { value: 'TENANT_NAME', label: '테넌트 / 회사명' },
  { value: 'USER_NAME', label: '작성자 성명' },
  { value: 'DEPT_NAME', label: '작성자 부서명' },
  { value: 'TODAY', label: '작성일자 (YYYY-MM-DD)' },
];

export function CommonPropertiesSection({
  elementInstance,
}: {
  elementInstance: FormElementInstance;
}) {
  const { updateElement } = useDesigner();
  const attrs = elementInstance.extraAttributes ?? {};
  const initialFieldKey = typeof attrs.fieldKey === 'string' ? attrs.fieldKey : '';

  const [isCustomKeyMode, setIsCustomKeyMode] = useState<boolean>(
    Boolean(initialFieldKey) && !isPresetFieldKey(initialFieldKey),
  );

  const form = useForm<CommonPropertiesFormValues>({
    resolver: zodResolver(commonPropertiesSchema),
    mode: 'onBlur',
    defaultValues: {
      fieldKey: initialFieldKey,
      defaultValue: typeof attrs.defaultValue === 'string' ? attrs.defaultValue : '',
      autoBindSource: (attrs.autoBindSource as FormAutoBindSource) || 'NONE',
      readOnly: Boolean(attrs.readOnly),
      layout: (attrs.layout as FormFieldLayout) || 'horizontal',
      labelCols: resolveLabelCols(attrs),
      labelAlign: (attrs.labelAlign as FormLabelAlign) || 'left',
      colSpan: resolveColSpan(attrs),
    },
  });

  useEffect(() => {
    const nextAttrs = elementInstance.extraAttributes ?? {};
    const nextKey = typeof nextAttrs.fieldKey === 'string' ? nextAttrs.fieldKey : '';
    setIsCustomKeyMode(Boolean(nextKey) && !isPresetFieldKey(nextKey));
    form.reset({
      fieldKey: nextKey,
      defaultValue: typeof nextAttrs.defaultValue === 'string' ? nextAttrs.defaultValue : '',
      autoBindSource: (nextAttrs.autoBindSource as FormAutoBindSource) || 'NONE',
      readOnly: Boolean(nextAttrs.readOnly),
      layout: (nextAttrs.layout as FormFieldLayout) || 'horizontal',
      labelCols: resolveLabelCols(nextAttrs),
      labelAlign: (nextAttrs.labelAlign as FormLabelAlign) || 'left',
      colSpan: resolveColSpan(nextAttrs),
    });
  }, [elementInstance, form]);

  const applyChanges = (values: CommonPropertiesFormValues) => {
    updateElement(elementInstance.id, {
      ...elementInstance,
      extraAttributes: {
        ...(elementInstance.extraAttributes ?? {}),
        fieldKey: values.fieldKey?.trim() || undefined,
        defaultValue: values.defaultValue || undefined,
        autoBindSource: values.autoBindSource,
        readOnly: values.readOnly,
        layout: values.layout,
        labelCols: Math.min(11, Math.max(1, Number(values.labelCols) || 3)),
        labelAlign: values.labelAlign,
        colSpan: Math.min(12, Math.max(1, Number(values.colSpan) || 12)),
      },
    });
  };

  const watchFieldKey = form.watch('fieldKey');
  const watchLayout = form.watch('layout');
  const watchReadOnly = form.watch('readOnly');
  const watchColSpan = form.watch('colSpan');
  const watchLabelCols = form.watch('labelCols');
  const watchLabelAlign = form.watch('labelAlign');

  const selectValue = isCustomKeyMode
    ? CUSTOM_FIELD_KEY_VALUE
    : isPresetFieldKey(watchFieldKey)
      ? watchFieldKey
      : '';

  return (
    <div className="pt-4 mt-4 border-t border-black/[0.08] space-y-3.5">
      <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider">
        정보 및 레이아웃 속성
      </p>

      <form
        onBlur={form.handleSubmit(applyChanges)}
        onSubmit={(e) => e.preventDefault()}
        className="space-y-3"
      >
        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">
            데이터 식별 키 (fieldKey)
          </label>
          <select
            value={selectValue}
            onChange={(e) => {
              const selected = e.target.value;
              if (selected === CUSTOM_FIELD_KEY_VALUE) {
                setIsCustomKeyMode(true);
                if (isPresetFieldKey(watchFieldKey)) {
                  form.setValue('fieldKey', '');
                }
              } else {
                setIsCustomKeyMode(false);
                form.setValue('fieldKey', selected);
                form.handleSubmit(applyChanges)();
              }
            }}
            className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          >
            <option value="">미지정 (일반 입력 필드)</option>
            {FORM_FIELD_KEY_GROUPS.map((group) => (
              <optgroup key={group.groupId} label={group.groupLabel}>
                {group.items.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value={CUSTOM_FIELD_KEY_VALUE}>직접입력...</option>
          </select>

          {isCustomKeyMode && (
            <input
              type="text"
              {...form.register('fieldKey')}
              placeholder="커스텀 키 입력 (예: custom_budget_code)"
              className="mt-1.5 w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs font-mono focus:border-[#0071e3] focus:outline-none"
            />
          )}

          {form.formState.errors.fieldKey && (
            <p className="text-[11px] text-red-600 mt-0.5">
              {form.formState.errors.fieldKey.message}
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">
            초기 기본값
          </label>
          <input
            type="text"
            {...form.register('defaultValue')}
            placeholder="예: 내부결재"
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">
            자동 바인딩 소스
          </label>
          <select
            {...form.register('autoBindSource')}
            onChange={(e) => {
              form.setValue('autoBindSource', e.target.value as FormAutoBindSource);
              form.handleSubmit(applyChanges)();
            }}
            className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          >
            {AUTO_BIND_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-black/[0.08] px-3 py-2 bg-[#f5f5f7]/50">
          <div>
            <p className="text-xs font-medium text-[#1d1d1f]">읽기 전용 (고정값)</p>
            <p className="text-[10px] text-[#86868b]">입력 박스 없이 텍스트로 표시</p>
          </div>
          <ToggleSwitch
            checked={watchReadOnly}
            onChange={(val) => {
              form.setValue('readOnly', val);
              form.handleSubmit(applyChanges)();
            }}
            size="sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-medium text-[#1d1d1f] mb-1">
              라벨 배치
            </label>
            <select
              {...form.register('layout')}
              onChange={(e) => {
                form.setValue('layout', e.target.value as FormFieldLayout);
                form.handleSubmit(applyChanges)();
              }}
              className="w-full rounded-lg border border-black/[0.12] bg-white px-2 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
            >
              <option value="horizontal">가로형</option>
              <option value="vertical">세로형</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#1d1d1f] mb-1">
              그리드 폭 (12열 기준)
            </label>
            <select
              value={watchColSpan}
              onChange={(e) => {
                const v = Math.min(12, Math.max(1, Number(e.target.value) || 12));
                form.setValue('colSpan', v);
                form.handleSubmit(applyChanges)();
              }}
              className="w-full rounded-lg border border-black/[0.12] bg-white px-2 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
            >
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((n) => (
                <option key={n} value={n}>
                  {n}열 {n === 12 ? '(전체)' : n === 6 ? '(절반)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {watchLayout === 'horizontal' && (
            <div>
              <label className="block text-xs font-medium text-[#1d1d1f] mb-1">
                라벨 너비 (열)
              </label>
              <select
                value={watchLabelCols}
                onChange={(e) => {
                  const v = Math.min(11, Math.max(1, Number(e.target.value) || 3));
                  form.setValue('labelCols', v);
                  form.handleSubmit(applyChanges)();
                }}
                className="w-full rounded-lg border border-black/[0.12] bg-white px-2 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
              >
                {Array.from({ length: 11 }, (_, idx) => idx + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}열 / 12열
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={watchLayout === 'horizontal' ? '' : 'col-span-2'}>
            <label className="block text-xs font-medium text-[#1d1d1f] mb-1">
              라벨 위치 (정렬)
            </label>
            <div className="grid grid-cols-3 rounded-lg border border-black/[0.12] bg-[#f5f5f7] p-0.5 text-[11px]">
              {(
                [
                  { value: 'left', label: '왼쪽' },
                  { value: 'center', label: '중간' },
                  { value: 'right', label: '오른쪽' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    form.setValue('labelAlign', opt.value);
                    form.handleSubmit(applyChanges)();
                  }}
                  className={`rounded-md py-1 font-medium transition ${
                    watchLabelAlign === opt.value
                      ? 'bg-white text-[#0071e3] shadow-2xs font-semibold'
                      : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
