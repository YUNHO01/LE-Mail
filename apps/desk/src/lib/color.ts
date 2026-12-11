export const DEFAULT_GROUP_COLOR = '#0071e3';

/**
 * Normalizes a hex color (#RGB or #RRGGBB) to #RRGGBB.
 * Falls back to `fallback` when missing or invalid.
 */
export function normalizeHexColor(
  hex?: string | null,
  fallback: string = DEFAULT_GROUP_COLOR,
): string {
  const raw = (hex ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const r = raw[1];
    const g = raw[2];
    const b = raw[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

/**
 * Converts a hex color (#RGB or #RRGGBB) to an `rgba(r, g, b, alpha)` string.
 * Falls back to DEFAULT_GROUP_COLOR when the input is missing or malformed.
 */
export function hexToRgba(hex: string | null | undefined, alpha: number): string {
  const normalized = normalizeHexColor(hex);
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  const clampedAlpha = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clampedAlpha})`;
}

/**
 * Returns true when the given hex color has high relative luminance
 * so dark foreground text should be used for readability.
 */
export function isLightHexColor(hex: string | null | undefined): boolean {
  const normalized = normalizeHexColor(hex);
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.42;
}
