import type {
  CommonFieldAttributes,
  FormElementInstance,
  FormLabelAlign,
  FormLayoutConfig,
  FormPaperOrientation,
} from '@lemail/shared-types';

export interface FormRowItem {
  element: FormElementInstance;
  index: number;
  colSpan: number;
}

export interface FormRow {
  items: FormRowItem[];
  usedCols: number;
  remainingCols: number;
  insertAfterIndex: number;
}

export function groupElementsIntoRows(elements: FormElementInstance[]): FormRow[] {
  const rows: FormRow[] = [];
  let currentItems: FormRowItem[] = [];
  let usedCols = 0;

  elements.forEach((el, index) => {
    const colSpan = resolveColSpan(el.extraAttributes);
    if (currentItems.length > 0 && usedCols + colSpan > 12) {
      const lastIdx = currentItems[currentItems.length - 1].index;
      rows.push({
        items: currentItems,
        usedCols,
        remainingCols: Math.max(0, 12 - usedCols),
        insertAfterIndex: lastIdx + 1,
      });
      currentItems = [];
      usedCols = 0;
    }
    currentItems.push({ element: el, index, colSpan });
    usedCols += colSpan;
  });

  if (currentItems.length > 0) {
    const lastIdx = currentItems[currentItems.length - 1].index;
    rows.push({
      items: currentItems,
      usedCols,
      remainingCols: Math.max(0, 12 - usedCols),
      insertAfterIndex: lastIdx + 1,
    });
  }

  return rows;
}

export const A4_PORTRAIT_WIDTH = 794;
export const A4_PORTRAIT_HEIGHT = 1123;
export const A4_LANDSCAPE_WIDTH = 1123;
export const A4_LANDSCAPE_HEIGHT = 794;

export function resolvePaperDimensions(config?: FormLayoutConfig | null): {
  orientation: FormPaperOrientation;
  width: number;
  minHeight: number;
  paddingX: number;
  paddingY: number;
  showBorder: boolean;
} {
  const orientation: FormPaperOrientation =
    config?.orientation === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT';
  const width =
    orientation === 'LANDSCAPE' ? A4_LANDSCAPE_WIDTH : A4_PORTRAIT_WIDTH;
  const minHeight =
    orientation === 'LANDSCAPE' ? A4_LANDSCAPE_HEIGHT : A4_PORTRAIT_HEIGHT;
  const paddingX =
    typeof config?.paddingX === 'number' && !Number.isNaN(config.paddingX)
      ? Math.min(120, Math.max(16, config.paddingX))
      : 48;
  const paddingY =
    typeof config?.paddingY === 'number' && !Number.isNaN(config.paddingY)
      ? Math.min(120, Math.max(16, config.paddingY))
      : 40;
  const showBorder = config?.showBorder !== false;

  return { orientation, width, minHeight, paddingX, paddingY, showBorder };
}

export function resolveColSpan(attrs?: Record<string, unknown> & CommonFieldAttributes): number {
  const raw = attrs?.colSpan;
  if (typeof raw !== 'number' || Number.isNaN(raw)) return 12;
  return Math.min(12, Math.max(1, Math.round(raw)));
}

export function resolveLabelCols(attrs?: Record<string, unknown> & CommonFieldAttributes): number {
  if (typeof attrs?.labelCols === 'number' && !Number.isNaN(attrs.labelCols)) {
    return Math.min(11, Math.max(1, Math.round(attrs.labelCols)));
  }
  // 기존 labelWidth(px) 하위 호환
  if (typeof attrs?.labelWidth === 'number' && !Number.isNaN(attrs.labelWidth)) {
    const approx = Math.round(attrs.labelWidth / 50);
    return Math.min(11, Math.max(1, approx));
  }
  return 3;
}

export function resolveLabelAlignClass(
  attrs?: Record<string, unknown> & CommonFieldAttributes,
): string {
  const align = attrs?.labelAlign as FormLabelAlign | undefined;
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}
