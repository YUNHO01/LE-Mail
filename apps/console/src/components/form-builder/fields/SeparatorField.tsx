'use client';

import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Minus } from 'lucide-react';
import type { ElementsType, FormElementInstance } from '@lemail/shared-types';
import type { FormElement } from '../FormElements';
import { useDesigner } from '../DesignerContext';

const type: ElementsType = 'SeparatorField';

const extraAttributes = {
  thickness: 1,
  color: '#334155',
  marginY: 8,
};

const propertiesSchema = z.object({
  thickness: z.number().min(1).max(6),
  color: z.string().min(4).max(20),
  marginY: z.number().min(0).max(40),
});

type PropertiesFormValues = z.infer<typeof propertiesSchema>;

function SeparatorDisplay({ elementInstance }: { elementInstance: FormElementInstance }) {
  const attrs = elementInstance.extraAttributes ?? {};
  const thickness = typeof attrs.thickness === 'number' ? attrs.thickness : 1;
  const color = typeof attrs.color === 'string' ? attrs.color : '#334155';
  const marginY = typeof attrs.marginY === 'number' ? attrs.marginY : 8;

  return (
    <div className="w-full" style={{ paddingTop: marginY, paddingBottom: marginY }}>
      <hr style={{ borderTopWidth: thickness, borderColor: color }} />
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
      thickness: typeof attrs.thickness === 'number' ? attrs.thickness : 1,
      color: typeof attrs.color === 'string' ? attrs.color : '#334155',
      marginY: typeof attrs.marginY === 'number' ? attrs.marginY : 8,
    },
  });

  useEffect(() => {
    const nextAttrs = elementInstance.extraAttributes ?? {};
    form.reset({
      thickness: typeof nextAttrs.thickness === 'number' ? nextAttrs.thickness : 1,
      color: typeof nextAttrs.color === 'string' ? nextAttrs.color : '#334155',
      marginY: typeof nextAttrs.marginY === 'number' ? nextAttrs.marginY : 8,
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
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">선 두께 (px)</label>
          <input
            type="number"
            min={1}
            max={6}
            {...form.register('thickness', { valueAsNumber: true })}
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#1d1d1f] mb-1">상하 여백 (px)</label>
          <input
            type="number"
            min={0}
            max={40}
            {...form.register('marginY', { valueAsNumber: true })}
            className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#1d1d1f] mb-1">선 색상</label>
        <input
          type="text"
          {...form.register('color')}
          className="w-full rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs font-mono focus:border-[#0071e3] focus:outline-none"
        />
      </div>
    </form>
  );
}

export const SeparatorFieldFormElement: FormElement = {
  type,
  construct: (id: string) => ({
    id,
    type,
    extraAttributes: { ...extraAttributes },
  }),
  designerBtnElement: {
    icon: Minus,
    label: '구분선',
  },
  designerComponent: SeparatorDisplay,
  formComponent: SeparatorDisplay,
  propertiesComponent: PropertiesComponent,
  validate: () => true,
};
