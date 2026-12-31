'use client';

import React from 'react';
import type { ElementsType, FormElementInstance } from '@lemail/shared-types';
import { DocumentTitleFieldFormElement } from './fields/DocumentTitleField';
import { TextFieldFormElement } from './fields/TextField';
import { SeparatorFieldFormElement } from './fields/SeparatorField';
import { RichTextFieldFormElement } from './fields/RichTextField';
import { GroupFieldFormElement } from './fields/GroupField';
import {
  CheckboxFieldFormElement,
  DateFieldFormElement,
  NumberFieldFormElement,
  SelectFieldFormElement,
  SpacerFieldFormElement,
  TextAreaFieldFormElement,
} from './fields/BasicFields';

export type SubmitFunction = (key: string, value: string) => void;

export type FormElement = {
  type: ElementsType;
  construct: (id: string) => FormElementInstance;
  designerBtnElement: {
    icon: React.ElementType;
    label: string;
  };
  designerComponent: React.FC<{
    elementInstance: FormElementInstance;
  }>;
  formComponent: React.FC<{
    elementInstance: FormElementInstance;
    submitValue?: SubmitFunction;
    isInvalid?: boolean;
    defaultValue?: string;
    disabled?: boolean;
  }>;
  propertiesComponent: React.FC<{
    elementInstance: FormElementInstance;
  }>;
  validate: (formElement: FormElementInstance, currentValue: string) => boolean;
};

export const FormElements: Record<ElementsType, FormElement> = {
  DocumentTitleField: DocumentTitleFieldFormElement,
  TextField: TextFieldFormElement,
  NumberField: NumberFieldFormElement,
  TextAreaField: TextAreaFieldFormElement,
  DateField: DateFieldFormElement,
  SelectField: SelectFieldFormElement,
  CheckboxField: CheckboxFieldFormElement,
  SeparatorField: SeparatorFieldFormElement,
  SpacerField: SpacerFieldFormElement,
  RichTextField: RichTextFieldFormElement,
  GroupField: GroupFieldFormElement,
};
