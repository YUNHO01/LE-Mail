export function extractImageBlocksHtml(html: string): string {
  if (!html) return '';
  const matches = html.match(/<img\b[^>]*>/gi);
  if (!matches || matches.length === 0) return '';
  return matches.map((tag) => `<p>${tag}</p>`).join('');
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|blockquote|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function plainTextToParagraphHtml(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      if (!line) return '<p><br/></p>';
      const escaped = line
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return `<p>${escaped}</p>`;
    })
    .join('');
}
