const fs = require('fs');
const path = require('path');

function loadPdfKit() {
  const candidates = [
    path.resolve(__dirname, '../../api/node_modules/pdfkit'),
    path.resolve(__dirname, '../../../node_modules/pdfkit'),
    path.resolve(process.cwd(), '../api/node_modules/pdfkit'),
    path.resolve(process.cwd(), 'apps/api/node_modules/pdfkit'),
    path.resolve(process.cwd(), 'node_modules/pdfkit'),
    'pdfkit',
  ];
  for (const c of candidates) {
    try {
      return require(c);
    } catch (_) {}
  }
  throw new Error('pdfkit module not found');
}

function resolveKoreanFont() {
  const bundledDir = path.join(__dirname, 'fonts');
  const candidates = [
    {
      reg: path.join(bundledDir, 'NanumGothic-Regular.ttf'),
      bold: path.join(bundledDir, 'NanumGothic-Bold.ttf'),
    },
    { reg: 'C:\\Windows\\Fonts\\malgun.ttf', bold: 'C:\\Windows\\Fonts\\malgunbd.ttf' },
    { reg: 'C:\\Windows\\Fonts\\batang.ttc', bold: 'C:\\Windows\\Fonts\\batang.ttc' },
    { reg: '/usr/share/fonts/truetype/nanum/NanumGothic.ttf', bold: '/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf' },
    { reg: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', bold: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc' },
    { reg: '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc', bold: '/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc' },
    { reg: '/System/Library/Fonts/AppleSDGothicNeo.ttc', bold: '/System/Library/Fonts/AppleSDGothicNeo.ttc' },
  ];
  for (const c of candidates) {
    if (fs.existsSync(c.reg)) {
      return { regular: c.reg, bold: fs.existsSync(c.bold) ? c.bold : c.reg };
    }
  }
  return { regular: null, bold: null };
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractDriveAttachmentCards(html) {
  const source = String(html || '');
  const markerMatch = source.match(/(?:대용량\s+)?드라이브\s+첨부파일\s*\(\d+개\)/);
  if (!markerMatch) {
    return { cleanedHtml: source, driveAttachments: [] };
  }

  // 카드 시작점: 스페이서 테이블 또는 카드 루트 테이블/div
  const markerIdx = markerMatch.index;
  let cardStart = source.lastIndexOf('<table', markerIdx);
  const divStart = source.lastIndexOf('<div', markerIdx);
  if (divStart > cardStart) {
    cardStart = divStart;
  }
  if (cardStart < 0) cardStart = markerIdx;

  // 스페이서 테이블(<td height="20"...>)이 바로 앞에 있으면 함께 제거
  const prefix = source.slice(0, cardStart);
  const spacerMatch = prefix.match(/<table[^>]*>\s*<tr>\s*<td[^>]*height="20"[^>]*>[\s\S]*?<\/table>\s*$/i);
  const cutStart = spacerMatch ? cardStart - spacerMatch[0].length : cardStart;

  const cardHtml = source.slice(cardStart);
  const cleanedHtml = source.slice(0, cutStart);

  // 각 파일 행에서 파일명, 메타데이터, 다운로드 URL 추출
  const driveAttachments = [];
  const rowRegex = /<p[^>]*>([\s\S]*?)<\/p>\s*<p[^>]*>([\s\S]*?)<\/p>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>/gi;
  let m;
  while ((m = rowRegex.exec(cardHtml)) !== null) {
    const name = decodeEntities(m[1].replace(/<[^>]+>/g, '')).trim();
    const meta = decodeEntities(m[2].replace(/<[^>]+>/g, '')).trim();
    const url = decodeEntities(m[3]).trim();
    if (name && url) {
      driveAttachments.push({ name, meta, url });
    }
  }

  // 구버전(div 기반) 카드 폴백 추출
  if (driveAttachments.length === 0) {
    const legacyRegex = /<div[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*>([\s\S]*?)<\/div>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>/gi;
    while ((m = legacyRegex.exec(cardHtml)) !== null) {
      const name = decodeEntities(m[1].replace(/<[^>]+>/g, '')).trim();
      const meta = decodeEntities(m[2].replace(/<[^>]+>/g, '')).trim();
      const url = decodeEntities(m[3]).trim();
      if (name && url) {
        driveAttachments.push({ name, meta, url });
      }
    }
  }

  return { cleanedHtml, driveAttachments };
}

function htmlToPlain(html) {
  const withLinks = String(html || '').replace(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, inner) => {
      const text = decodeEntities(inner.replace(/<[^>]+>/g, '')).trim();
      const cleanHref = decodeEntities(href).trim();
      if (!cleanHref || cleanHref.startsWith('#') || cleanHref.startsWith('javascript:')) {
        return text;
      }
      if (!text || text === cleanHref || text.includes(cleanHref)) {
        return cleanHref;
      }
      return `${text} (${cleanHref})`;
    }
  );

  const rawText = decodeEntities(
    withLinks
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  );

  return rawText
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function main() {
  const inputRaw = fs.readFileSync(0, 'utf8');
  const params = JSON.parse(inputRaw);
  const PDFDocument = loadPdfKit();
  const date = params.dateIso ? new Date(params.dateIso) : new Date();
  const doc = new PDFDocument({
    size: 'A4',
    margin: 45,
    userPassword: params.password,
    ownerPassword: params.password + '_owner_lemail_sec',
    permissions: {
      printing: 'highResolution',
      modifying: false,
      copying: true,
      annotating: false,
    },
    info: {
      Title: `[보안메일] ${params.subject || '(제목 없음)'}`,
      Author: params.senderName ? `${params.senderName} (${params.sender})` : params.sender,
      Subject: 'LEMail Enterprise Secure Mail Document',
      CreationDate: date,
    },
  });

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  doc.on('end', () => process.stdout.write(Buffer.concat(chunks)));

  const fonts = resolveKoreanFont();
  if (fonts.regular) doc.font(fonts.regular);

  const formattedDate = date.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const startX = 45;
  let currentY = 45;
  doc.roundedRect(startX, currentY, 505, 115, 8).fillAndStroke('#f8fafc', '#e2e8f0');
  doc.rect(startX + 15, currentY + 12, 100, 20).fill('#0284c7');
  doc.fillColor('#ffffff').fontSize(10);
  if (fonts.bold) doc.font(fonts.bold);
  doc.text('LEMail 보안 문서', startX + 22, currentY + 17);

  doc.fillColor('#64748b').fontSize(9);
  if (fonts.regular) doc.font(fonts.regular);
  doc.text(`발송일시: ${formattedDate}`, startX + 250, currentY + 17, { align: 'right', width: 240 });

  currentY += 40;
  doc.fillColor('#0f172a').fontSize(14);
  if (fonts.bold) doc.font(fonts.bold);
  doc.text(params.subject || '(제목 없음)', startX + 15, currentY, { width: 475 });

  currentY += 26;
  doc.fillColor('#475569').fontSize(9);
  if (fonts.regular) doc.font(fonts.regular);
  const senderStr = params.senderName ? `${params.senderName} <${params.sender}>` : params.sender;
  doc.text(`보낸사람: ${senderStr}`, startX + 15, currentY);

  currentY += 16;
  const toStr = (params.recipients || []).join(', ');
  const ccList = params.cc || [];
  const ccStr = ccList.length > 0 ? `  |  참조: ${ccList.join(', ')}` : '';
  doc.text(`받는사람: ${toStr}${ccStr}`, startX + 15, currentY, { width: 475 });

  doc.y = 180;
  doc.fillColor('#1e293b').fontSize(10.5);
  if (fonts.regular) doc.font(fonts.regular);

  const { cleanedHtml, driveAttachments } = extractDriveAttachmentCards(params.bodyHtml);
  const plain = (cleanedHtml && cleanedHtml.trim()) ? htmlToPlain(cleanedHtml) : (params.bodyText || '');
  doc.text(plain || '(본문 내용 없음)', startX, 180, { width: 505, lineGap: 4 });

  if (driveAttachments.length > 0) {
    let y = Math.max(doc.y + 18, 220);
    const pageBottom = doc.page.height - 60;

    if (y + 60 > pageBottom) {
      doc.addPage();
      y = 45;
    }

    // 카드 헤더
    doc.rect(startX, y, 505, 24).fillAndStroke('#eff6ff', '#dbeafe');
    doc.fillColor('#1e40af').fontSize(10);
    if (fonts.bold) doc.font(fonts.bold);
    doc.text(`드라이브 첨부파일 (${driveAttachments.length}개)`, startX + 12, y + 6, { width: 480 });
    y += 24;

    for (const item of driveAttachments) {
      const rowHeight = 62;
      if (y + rowHeight > pageBottom) {
        doc.addPage();
        y = 45;
      }

      doc.rect(startX, y, 505, rowHeight).fillAndStroke('#ffffff', '#e5e7eb');

      // 파일명
      doc.fillColor('#111827').fontSize(10);
      if (fonts.bold) doc.font(fonts.bold);
      doc.text(item.name, startX + 12, y + 9, { width: 390, ellipsis: true, lineBreak: false });

      // 메타데이터
      if (item.meta) {
        doc.fillColor('#6b7280').fontSize(8.5);
        if (fonts.regular) doc.font(fonts.regular);
        doc.text(item.meta, startX + 12, y + 23, { width: 390, ellipsis: true, lineBreak: false });
      }

      // 클릭 가능한 다운로드 URL
      doc.fillColor('#0071e3').fontSize(8);
      if (fonts.regular) doc.font(fonts.regular);
      doc.text(item.url, startX + 12, y + 36, {
        width: 390,
        link: item.url,
        underline: true,
      });

      // 우측 다운로드 버튼 (클릭 가능 링크)
      doc.roundedRect(startX + 418, y + 19, 75, 24, 5).fill('#0071e3');
      doc.fillColor('#ffffff').fontSize(9);
      if (fonts.bold) doc.font(fonts.bold);
      doc.text('다운로드', startX + 418, y + 25, {
        width: 75,
        align: 'center',
        link: item.url,
      });

      y += rowHeight;
    }
  }

  doc.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
