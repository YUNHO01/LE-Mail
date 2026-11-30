const fs = require('fs');
const path = require('path');

function loadPdfKit() {
  const candidates = [
    path.resolve(__dirname, '../../api/node_modules/pdfkit'),
    path.resolve(process.cwd(), '../api/node_modules/pdfkit'),
    path.resolve(process.cwd(), 'apps/api/node_modules/pdfkit'),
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
  const candidates = [
    { reg: 'C:\\Windows\\Fonts\\malgun.ttf', bold: 'C:\\Windows\\Fonts\\malgunbd.ttf' },
    { reg: 'C:\\Windows\\Fonts\\batang.ttc', bold: 'C:\\Windows\\Fonts\\batang.ttc' },
    { reg: '/usr/share/fonts/truetype/nanum/NanumGothic.ttf', bold: '/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf' },
    { reg: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', bold: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc' },
    { reg: '/System/Library/Fonts/AppleSDGothicNeo.ttc', bold: '/System/Library/Fonts/AppleSDGothicNeo.ttc' },
  ];
  for (const c of candidates) {
    if (fs.existsSync(c.reg)) {
      return { regular: c.reg, bold: fs.existsSync(c.bold) ? c.bold : c.reg };
    }
  }
  return { regular: null, bold: null };
}

function htmlToPlain(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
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
  doc.text(`발송일시: ${formattedDate}`, startX + 320, currentY + 17, { align: 'right', width: 170 });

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
  const plain = (params.bodyHtml && params.bodyHtml.trim()) ? htmlToPlain(params.bodyHtml) : (params.bodyText || '');
  doc.text(plain || '(본문 내용 없음)', startX, 180, { width: 505, lineGap: 4 });

  doc.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
