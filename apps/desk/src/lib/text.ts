const ENTITY_MAP: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
};

const ENTITY_REGEX = /&(?:nbsp|amp|lt|gt|quot|#39|#x27);/g;
const HTML_TAG_REGEX = /<\/?[a-zA-Z][^>]*>/g;

export function decodeHtmlEntities(text: string): string {
  return text.replace(ENTITY_REGEX, (m) => ENTITY_MAP[m] ?? m);
}

/**
 * HTML 또는 일반 텍스트 형식의 프로젝트 설명을 태그 없는 가독성 있는 텍스트(줄바꿈·불릿 유지)로 정규화합니다.
 */
export function formatProjectNotesPlainText(raw: string | null | undefined): string {
  if (!raw) return '';
  if (!HTML_TAG_REGEX.test(raw)) {
    return decodeHtmlEntities(raw).trim();
  }

  let normalized = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|li|tr|ul|ol)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(HTML_TAG_REGEX, ' ');

  normalized = decodeHtmlEntities(normalized)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalized;
}

/**
 * 한 줄 요약/검색용 HTML 태그 제거 유틸리티
 */
export function stripHtmlTags(html: string | null | undefined): string {
  if (!html) return '';
  return formatProjectNotesPlainText(html).replace(/\s+/g, ' ').trim();
}
