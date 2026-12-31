'use client';

import React, { useEffect, useState } from 'react';
import {
  AlignLeft,
  Calendar,
  CheckSquare,
  Hash,
  ListFilter,
  MoveVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import type { FormElementInstance } from '@lemail/shared-types';
import type { FormElement, SubmitFunction } from '../FormElements';
import { useDesigner } from '../DesignerContext';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import { DatePicker } from '@/components/common/DatePicker';
import { SelectDropdown } from '@/components/common/SelectDropdown';
import { resolveLabelAlignClass, resolveLabelCols } from '../layoutUtils';

function useBasicFieldEditor(elementInstance: FormElementInstance, defaultLabel: string) {
  const { updateElement } = useDesigner();
  const attrs = elementInstance.extraAttributes ?? {};
  const [label, setLabel] = useState(String(attrs.label ?? defaultLabel));
  const [placeHolder, setPlaceHolder] = useState(String(attrs.placeHolder ?? ''));
  const [required, setRequired] = useState(Boolean(attrs.required));

  useEffect(() => {
    const next = elementInstance.extraAttributes ?? {};
    setLabel(String(next.label ?? defaultLabel));
    setPlaceHolder(String(next.placeHolder ?? ''));
    setRequired(Boolean(next.required));
  }, [elementInstance, defaultLabel]);

  const commit = (patch: Record<string, unknown>) => {
    updateElement(elementInstance.id, {
      ...elementInstance,
      extraAttributes: {
        ...(elementInstance.extraAttributes ?? {}),
        ...patch,
      },
    });
  };

  return { label, setLabel, placeHolder, setPlaceHolder, required, setRequired, commit };
}

function BasicPropertiesForm({
  elementInstance,
  defaultLabel,
  showPlaceholder = true,
}: {
  elementInstance: FormElementInstance;
  defaultLabel: string;
  showPlaceholder?: boolean;
}) {
  const { label, setLabel, placeHolder, setPlaceHolder, required, setRequired, commit } =
    useBasicFieldEditor(elementInstance, defaultLabel);

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">라벨</label>
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => commit({ label })}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
        />
      </div>
      {showPlaceholder && (
        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">안내 문구</label>
          <input
            type="text"
            value={placeHolder}
            onChange={(e) => setPlaceHolder(e.target.value)}
            onBlur={() => commit({ placeHolder })}
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>
      )}
      <div className="flex items-center justify-between rounded-lg border border-black/[0.08] px-3 py-2">
        <span className="text-xs font-medium text-[#1d1d1f]">필수 입력</span>
        <ToggleSwitch
          checked={required}
          onChange={(val) => {
            setRequired(val);
            commit({ required: val });
          }}
          size="sm"
        />
      </div>
    </div>
  );
}

function renderFieldShell(
  elementInstance: FormElementInstance,
  fallbackLabel: string,
  control: React.ReactNode,
) {
  const attrs = elementInstance.extraAttributes ?? {};
  const label = String(attrs.label ?? fallbackLabel);
  const required = Boolean(attrs.required);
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
        {control}
      </div>
    </div>
  );
}

type NumberFormatMode = 'plain' | 'accounting';
type NumberTextAlign = 'left' | 'right';

function sanitizeNumericInput(raw: string, decimalPlaces: number): string {
  const cleaned = raw.replace(/,/g, '').replace(/[^0-9.-]/g, '');
  let result = '';
  let hasDot = false;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === '-') {
      if (i === 0) result += ch;
      continue;
    }
    if (ch === '.') {
      if (decimalPlaces > 0 && !hasDot) {
        hasDot = true;
        result += ch;
      }
      continue;
    }
    result += ch;
  }
  return result;
}

function formatDisplayNumber(
  raw: string,
  numberFormat: NumberFormatMode,
  decimalPlaces: number,
): string {
  const normalized = raw.replace(/,/g, '').trim();
  if (!normalized) return '';
  const num = Number(normalized);
  if (!Number.isFinite(num)) return '';
  return new Intl.NumberFormat('ko-KR', {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
    useGrouping: numberFormat === 'accounting',
  }).format(num);
}

function toCanonicalNumericString(raw: string, decimalPlaces: number): string {
  const normalized = raw.replace(/,/g, '').trim();
  if (!normalized) return '';
  const num = Number(normalized);
  if (!Number.isFinite(num)) return '';
  return num.toFixed(decimalPlaces);
}

function NumberFieldDesignerComponent({ elementInstance }: { elementInstance: FormElementInstance }) {
  const attrs = elementInstance.extraAttributes ?? {};
  const numberFormat: NumberFormatMode =
    attrs.numberFormat === 'accounting' ? 'accounting' : 'plain';
  const decimalPlaces =
    typeof attrs.decimalPlaces === 'number' ? Math.min(4, Math.max(0, attrs.decimalPlaces)) : 0;
  const textAlign: NumberTextAlign = attrs.textAlign === 'right' ? 'right' : 'left';
  const unitText = typeof attrs.unitText === 'string' ? attrs.unitText.trim() : '';
  const rawDefault = String(attrs.defaultValue ?? '');
  const displayDefault = rawDefault
    ? formatDisplayNumber(rawDefault, numberFormat, decimalPlaces)
    : '';
  const placeholderRaw = String(attrs.placeHolder ?? '0');
  const displayPlaceholder =
    numberFormat === 'accounting' && /^[0-9.-]+$/.test(placeholderRaw)
      ? formatDisplayNumber(placeholderRaw, numberFormat, decimalPlaces) || placeholderRaw
      : placeholderRaw;

  return renderFieldShell(
    elementInstance,
    '숫자',
    <div className="flex items-center gap-1.5">
      <input
        type="text"
        readOnly
        disabled
        value={displayDefault}
        placeholder={displayPlaceholder}
        className={`w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] tabular-nums ${
          textAlign === 'right' ? 'text-right' : 'text-left'
        }`}
      />
      {unitText && <span className="text-xs text-[#86868b] shrink-0">{unitText}</span>}
    </div>,
  );
}

function NumberFieldFormComponent({
  elementInstance,
  submitValue,
  defaultValue,
  disabled,
}: {
  elementInstance: FormElementInstance;
  submitValue?: SubmitFunction;
  defaultValue?: string;
  disabled?: boolean;
}) {
  const attrs = elementInstance.extraAttributes ?? {};
  const numberFormat: NumberFormatMode =
    attrs.numberFormat === 'accounting' ? 'accounting' : 'plain';
  const decimalPlaces =
    typeof attrs.decimalPlaces === 'number' ? Math.min(4, Math.max(0, attrs.decimalPlaces)) : 0;
  const textAlign: NumberTextAlign = attrs.textAlign === 'right' ? 'right' : 'left';
  const unitText = typeof attrs.unitText === 'string' ? attrs.unitText.trim() : '';

  const initialRaw = defaultValue ?? String(attrs.defaultValue ?? '');
  const [rawValue, setRawValue] = useState(initialRaw);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    setRawValue(defaultValue ?? String(elementInstance.extraAttributes?.defaultValue ?? ''));
  }, [defaultValue, elementInstance]);

  const displayValue = focused
    ? rawValue
    : formatDisplayNumber(rawValue, numberFormat, decimalPlaces);

  const placeholderRaw = String(attrs.placeHolder ?? '0');
  const displayPlaceholder =
    numberFormat === 'accounting' && /^[0-9.-]+$/.test(placeholderRaw)
      ? formatDisplayNumber(placeholderRaw, numberFormat, decimalPlaces) || placeholderRaw
      : placeholderRaw;

  return renderFieldShell(
    elementInstance,
    '숫자',
    <div className="flex items-center gap-1.5">
      <input
        type="text"
        inputMode="decimal"
        readOnly={disabled}
        value={displayValue}
        placeholder={displayPlaceholder}
        onFocus={() => {
          if (disabled) return;
          setFocused(true);
          setRawValue((prev) => prev.replace(/,/g, ''));
        }}
        onChange={(e) => {
          if (disabled) return;
          setRawValue(sanitizeNumericInput(e.target.value, decimalPlaces));
        }}
        onBlur={() => {
          setFocused(false);
          const canonical = toCanonicalNumericString(rawValue, decimalPlaces);
          setRawValue(canonical);
          submitValue?.(elementInstance.id, canonical);
        }}
        className={`w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] tabular-nums focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition ${
          textAlign === 'right' ? 'text-right' : 'text-left'
        }`}
      />
      {unitText && <span className="text-xs text-[#86868b] shrink-0">{unitText}</span>}
    </div>,
  );
}

function NumberFieldPropertiesComponent({ elementInstance }: { elementInstance: FormElementInstance }) {
  const { updateElement } = useDesigner();
  const attrs = elementInstance.extraAttributes ?? {};
  const numberFormat: NumberFormatMode =
    attrs.numberFormat === 'accounting' ? 'accounting' : 'plain';
  const decimalPlaces =
    typeof attrs.decimalPlaces === 'number' ? Math.min(4, Math.max(0, attrs.decimalPlaces)) : 0;
  const textAlign: NumberTextAlign = attrs.textAlign === 'right' ? 'right' : 'left';
  const [unitText, setUnitText] = useState(typeof attrs.unitText === 'string' ? attrs.unitText : '');

  useEffect(() => {
    const nextAttrs = elementInstance.extraAttributes ?? {};
    setUnitText(typeof nextAttrs.unitText === 'string' ? nextAttrs.unitText : '');
  }, [elementInstance]);

  const updateNumberAttr = (patch: Record<string, unknown>) => {
    updateElement(elementInstance.id, {
      ...elementInstance,
      extraAttributes: {
        ...(elementInstance.extraAttributes ?? {}),
        ...patch,
      },
    });
  };

  return (
    <div className="space-y-3">
      <BasicPropertiesForm elementInstance={elementInstance} defaultLabel="숫자" />

      <div className="pt-2 border-t border-black/[0.06] space-y-2.5">
        <p className="text-[11px] font-semibold text-[#6e6e73]">숫자 포맷 설정</p>

        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">표시 형식</label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => updateNumberAttr({ numberFormat: 'plain' })}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                numberFormat === 'plain'
                  ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
                  : 'border-black/[0.1] bg-white text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              일반 숫자
            </button>
            <button
              type="button"
              onClick={() => updateNumberAttr({ numberFormat: 'accounting', textAlign: 'right' })}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                numberFormat === 'accounting'
                  ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
                  : 'border-black/[0.1] bg-white text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              회계 (천단위 쉼표)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-medium text-[#1d1d1f] mb-1">정렬</label>
            <SelectDropdown
              options={[
                { value: 'left', label: '왼쪽 정렬' },
                { value: 'right', label: '오른쪽 정렬' },
              ]}
              value={textAlign}
              onChange={(val) => updateNumberAttr({ textAlign: val })}
              fullWidth
              size="sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#1d1d1f] mb-1">소수점 자리수</label>
            <SelectDropdown
              options={[
                { value: '0', label: '0자리 (정수)' },
                { value: '1', label: '1자리 (0.0)' },
                { value: '2', label: '2자리 (0.00)' },
                { value: '3', label: '3자리 (0.000)' },
                { value: '4', label: '4자리 (0.0000)' },
              ]}
              value={String(decimalPlaces)}
              onChange={(val) => updateNumberAttr({ decimalPlaces: Number(val) })}
              fullWidth
              size="sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">단위 표시 (선택)</label>
          <input
            type="text"
            value={unitText}
            placeholder="예: 원, %, USD"
            onChange={(e) => setUnitText(e.target.value)}
            onBlur={() => updateNumberAttr({ unitText: unitText.trim() })}
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}

export const NumberFieldFormElement: FormElement = {
  type: 'NumberField',
  construct: (id) => ({
    id,
    type: 'NumberField',
    extraAttributes: {
      label: '숫자',
      placeHolder: '0',
      required: false,
      layout: 'horizontal',
      labelWidth: 96,
      numberFormat: 'plain',
      decimalPlaces: 0,
      textAlign: 'left',
      unitText: '',
    },
  }),
  designerBtnElement: { icon: Hash, label: '숫자 입력' },
  designerComponent: (props) => <NumberFieldDesignerComponent {...props} />,
  formComponent: (props) => <NumberFieldFormComponent {...props} />,
  propertiesComponent: (props) => <NumberFieldPropertiesComponent {...props} />,
  validate: (el, val) => (el.extraAttributes?.required ? val.trim().length > 0 : true),
};

export const TextAreaFieldFormElement: FormElement = {
  type: 'TextAreaField',
  construct: (id) => ({
    id,
    type: 'TextAreaField',
    extraAttributes: { label: '요약/비고', placeHolder: '내용을 입력하세요', required: false, layout: 'horizontal', labelWidth: 96 },
  }),
  designerBtnElement: { icon: AlignLeft, label: '여러 줄 텍스트' },
  designerComponent: ({ elementInstance }) =>
    renderFieldShell(
      elementInstance,
      '요약/비고',
      <textarea
        readOnly
        disabled
        rows={3}
        placeholder={String(elementInstance.extraAttributes?.placeHolder ?? '')}
        className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] resize-none"
      />,
    ),
  formComponent: ({ elementInstance, submitValue, defaultValue, disabled }) =>
    renderFieldShell(
      elementInstance,
      '요약/비고',
      <textarea
        readOnly={disabled}
        rows={3}
        defaultValue={defaultValue ?? String(elementInstance.extraAttributes?.defaultValue ?? '')}
        placeholder={String(elementInstance.extraAttributes?.placeHolder ?? '')}
        onBlur={(e) => submitValue?.(elementInstance.id, e.target.value)}
        className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition resize-y"
      />,
    ),
  propertiesComponent: ({ elementInstance }) => (
    <BasicPropertiesForm elementInstance={elementInstance} defaultLabel="요약/비고" />
  ),
  validate: (el, val) => (el.extraAttributes?.required ? val.trim().length > 0 : true),
};

export const DateFieldFormElement: FormElement = {
  type: 'DateField',
  construct: (id) => ({
    id,
    type: 'DateField',
    extraAttributes: {
      label: '일자',
      placeHolder: '날짜를 선택하세요',
      required: false,
      layout: 'horizontal',
      labelWidth: 96,
    },
  }),
  designerBtnElement: { icon: Calendar, label: '날짜 선택' },
  designerComponent: ({ elementInstance }) =>
    renderFieldShell(
      elementInstance,
      '일자',
      <DatePicker
        disabled
        value={String(elementInstance.extraAttributes?.defaultValue ?? '')}
        placeholder={String(elementInstance.extraAttributes?.placeHolder ?? '날짜를 선택하세요')}
        inputClassName="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f]"
      />,
    ),
  formComponent: ({ elementInstance, submitValue, defaultValue, disabled }) =>
    renderFieldShell(
      elementInstance,
      '일자',
      <DatePicker
        disabled={disabled}
        allowClear
        defaultValue={defaultValue ?? String(elementInstance.extraAttributes?.defaultValue ?? '')}
        placeholder={String(elementInstance.extraAttributes?.placeHolder ?? '날짜를 선택하세요')}
        onChange={(dateStr) => submitValue?.(elementInstance.id, dateStr)}
        inputClassName="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
      />,
    ),
  propertiesComponent: ({ elementInstance }) => (
    <BasicPropertiesForm elementInstance={elementInstance} defaultLabel="일자" />
  ),
  validate: (el, val) => (el.extraAttributes?.required ? val.trim().length > 0 : true),
};

interface SelectOptionItem {
  label: string;
  value: string;
}

function normalizeSelectOptions(raw: unknown): SelectOptionItem[] {
  if (!Array.isArray(raw)) {
    return [
      { label: '옵션 1', value: 'option_1' },
      { label: '옵션 2', value: 'option_2' },
    ];
  }
  return raw
    .map((item) => {
      if (typeof item === 'string') {
        return { label: item, value: item };
      }
      if (item && typeof item === 'object') {
        const obj = item as { label?: unknown; value?: unknown };
        const label = typeof obj.label === 'string' ? obj.label : '';
        const value = typeof obj.value === 'string' ? obj.value : label;
        return { label, value };
      }
      return null;
    })
    .filter((item): item is SelectOptionItem => item !== null);
}

function SelectFieldFormComponent({
  elementInstance,
  submitValue,
  defaultValue,
  disabled,
}: {
  elementInstance: FormElementInstance;
  submitValue?: SubmitFunction;
  defaultValue?: string;
  disabled?: boolean;
}) {
  const opts = normalizeSelectOptions(elementInstance.extraAttributes?.options);
  const [selected, setSelected] = useState(
    defaultValue ?? String(elementInstance.extraAttributes?.defaultValue ?? ''),
  );

  useEffect(() => {
    setSelected(defaultValue ?? String(elementInstance.extraAttributes?.defaultValue ?? ''));
  }, [defaultValue, elementInstance]);

  return renderFieldShell(
    elementInstance,
    '선택 항목',
    <SelectDropdown
      options={opts.map((o) => ({
        value: o.value || o.label,
        label: o.label || o.value,
      }))}
      value={selected}
      onChange={(nextVal) => {
        setSelected(nextVal);
        submitValue?.(elementInstance.id, nextVal);
      }}
      placeholder="선택하세요"
      fullWidth
      size="sm"
      disabled={disabled}
    />,
  );
}

export const SelectFieldFormElement: FormElement = {
  type: 'SelectField',
  construct: (id) => ({
    id,
    type: 'SelectField',
    extraAttributes: {
      label: '선택 항목',
      options: [
        { label: '옵션 1', value: 'option_1' },
        { label: '옵션 2', value: 'option_2' },
      ],
      required: false,
      layout: 'horizontal',
      labelWidth: 96,
    },
  }),
  designerBtnElement: { icon: ListFilter, label: '드롭다운 선택' },
  designerComponent: ({ elementInstance }) => {
    const opts = normalizeSelectOptions(elementInstance.extraAttributes?.options);
    const firstValue = opts[0] ? opts[0].value || opts[0].label : '';
    return renderFieldShell(
      elementInstance,
      '선택 항목',
      <SelectDropdown
        options={opts.map((o) => ({
          value: o.value || o.label,
          label: o.label || o.value,
        }))}
        value={String(elementInstance.extraAttributes?.defaultValue ?? firstValue)}
        onChange={() => {}}
        placeholder="선택하세요"
        fullWidth
        size="sm"
        disabled
      />,
    );
  },
  formComponent: (props) => <SelectFieldFormComponent {...props} />,
  propertiesComponent: ({ elementInstance }) => {
    const { updateElement } = useDesigner();
    const [options, setOptions] = useState<SelectOptionItem[]>(() =>
      normalizeSelectOptions(elementInstance.extraAttributes?.options),
    );

    useEffect(() => {
      setOptions(normalizeSelectOptions(elementInstance.extraAttributes?.options));
    }, [elementInstance]);

    const commitOptions = (nextOptions: SelectOptionItem[]) => {
      setOptions(nextOptions);
      updateElement(elementInstance.id, {
        ...elementInstance,
        extraAttributes: {
          ...(elementInstance.extraAttributes ?? {}),
          options: nextOptions,
        },
      });
    };

    const handleAddOption = () => {
      const nextIndex = options.length + 1;
      commitOptions([
        ...options,
        { label: `옵션 ${nextIndex}`, value: `option_${nextIndex}` },
      ]);
    };

    const handleUpdateOption = (index: number, field: 'label' | 'value', nextVal: string) => {
      const updated = options.map((opt, idx) =>
        idx === index ? { ...opt, [field]: nextVal } : opt,
      );
      setOptions(updated);
    };

    const handleRemoveOption = (index: number) => {
      const updated = options.filter((_, idx) => idx !== index);
      commitOptions(updated);
    };

    return (
      <div className="space-y-3">
        <BasicPropertiesForm elementInstance={elementInstance} defaultLabel="선택 항목" showPlaceholder={false} />
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-[#1d1d1f]">선택 옵션 (label / value)</label>
            <button
              type="button"
              onClick={handleAddOption}
              className="inline-flex items-center gap-1 rounded-md border border-[#0071e3]/30 bg-[#0071e3]/8 px-2 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3]/15 transition"
            >
              <Plus className="h-3 w-3" />
              옵션 추가
            </button>
          </div>

          {options.length === 0 ? (
            <p className="rounded-lg border border-dashed border-black/[0.12] px-3 py-2 text-center text-[11px] text-[#86868b]">
              옵션 추가 버튼을 눌러 항목을 추가하세요.
            </p>
          ) : (
            <div className="space-y-1.5">
              {options.map((opt, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-1.5">
                  <input
                    type="text"
                    value={opt.label}
                    placeholder="표시명 (label)"
                    onChange={(e) => handleUpdateOption(idx, 'label', e.target.value)}
                    onBlur={() => commitOptions(options)}
                    className="col-span-5 rounded-lg border border-black/[0.12] px-2 py-1 text-xs focus:border-[#0071e3] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={opt.value}
                    placeholder="값 (value)"
                    onChange={(e) => handleUpdateOption(idx, 'value', e.target.value)}
                    onBlur={() => commitOptions(options)}
                    className="col-span-5 rounded-lg border border-black/[0.12] px-2 py-1 text-xs font-mono focus:border-[#0071e3] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveOption(idx)}
                    className="col-span-2 inline-flex items-center justify-center rounded-lg border border-black/[0.08] p-1.5 text-[#86868b] hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition"
                    title="옵션 삭제"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  },
  validate: (el, val) => (el.extraAttributes?.required ? val.trim().length > 0 : true),
};

export const CheckboxFieldFormElement: FormElement = {
  type: 'CheckboxField',
  construct: (id) => ({
    id,
    type: 'CheckboxField',
    extraAttributes: { label: '확인 여부', required: false },
  }),
  designerBtnElement: { icon: CheckSquare, label: '체크박스' },
  designerComponent: ({ elementInstance }) => (
    <label className="flex items-center gap-2 text-xs font-medium text-[#1d1d1f]">
      <input type="checkbox" disabled className="rounded border-black/20" />
      <span>{String(elementInstance.extraAttributes?.label ?? '확인 여부')}</span>
    </label>
  ),
  formComponent: ({ elementInstance, submitValue, defaultValue, disabled }) => (
    <label className="flex items-center gap-2 text-xs font-medium text-[#1d1d1f]">
      <input
        type="checkbox"
        disabled={disabled}
        defaultChecked={defaultValue === 'true'}
        onChange={(e) => submitValue?.(elementInstance.id, e.target.checked ? 'true' : 'false')}
        className="rounded border-black/20"
      />
      <span>{String(elementInstance.extraAttributes?.label ?? '확인 여부')}</span>
    </label>
  ),
  propertiesComponent: ({ elementInstance }) => (
    <BasicPropertiesForm elementInstance={elementInstance} defaultLabel="확인 여부" showPlaceholder={false} />
  ),
  validate: (el, val) => (el.extraAttributes?.required ? val === 'true' : true),
};

export const SpacerFieldFormElement: FormElement = {
  type: 'SpacerField',
  construct: (id) => ({
    id,
    type: 'SpacerField',
    extraAttributes: { height: 20 },
  }),
  designerBtnElement: { icon: MoveVertical, label: '여백' },
  designerComponent: ({ elementInstance }) => {
    const h = typeof elementInstance.extraAttributes?.height === 'number' ? elementInstance.extraAttributes.height : 20;
    return (
      <div className="w-full flex items-center justify-center text-[10px] text-[#86868b] bg-[#f5f5f7]/60 rounded" style={{ height: h }}>
        여백 ({h}px)
      </div>
    );
  },
  formComponent: ({ elementInstance }) => {
    const h = typeof elementInstance.extraAttributes?.height === 'number' ? elementInstance.extraAttributes.height : 20;
    return <div style={{ height: h }} />;
  },
  propertiesComponent: ({ elementInstance }) => {
    const { updateElement } = useDesigner();
    const h = typeof elementInstance.extraAttributes?.height === 'number' ? elementInstance.extraAttributes.height : 20;
    return (
      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">여백 높이 (px)</label>
        <input
          type="number"
          min={4}
          max={160}
          defaultValue={h}
          onBlur={(e) =>
            updateElement(elementInstance.id, {
              ...elementInstance,
              extraAttributes: {
                ...(elementInstance.extraAttributes ?? {}),
                height: Number(e.target.value) || 20,
              },
            })
          }
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs"
        />
      </div>
    );
  },
  validate: () => true,
};
