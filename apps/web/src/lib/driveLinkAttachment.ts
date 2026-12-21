import type {
  DriveLinkAttachmentItem,
  DrivePublicLink,
  ServiceLinksDto,
} from '@lemail/shared-types';
import { fetchApi } from '@/lib/api';

const DEFAULT_DRIVE_URL = (
  process.env.NEXT_PUBLIC_DRIVE_URL || 'http://localhost:9600'
).replace(/\/$/, '');

export interface CreatedDriveAttachmentLink {
  item: DriveLinkAttachmentItem;
  link: DrivePublicLink;
  fullShareUrl: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export async function resolveDriveBaseUrl(): Promise<string> {
  try {
    const links = await fetchApi<ServiceLinksDto>('/service-links');
    if (links?.driveUrl) {
      return links.driveUrl.replace(/\/$/, '');
    }
  } catch {
    // fallback to environment default
  }
  return DEFAULT_DRIVE_URL;
}

export async function createDrivePublicLinksForAttachments(
  items: DriveLinkAttachmentItem[],
): Promise<CreatedDriveAttachmentLink[]> {
  if (items.length === 0) return [];
  const driveBaseUrl = await resolveDriveBaseUrl();

  const created: CreatedDriveAttachmentLink[] = [];
  for (const item of items) {
    const expiresAt =
      item.expiresInDays !== null
        ? new Date(Date.now() + item.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

    const link = await fetchApi<DrivePublicLink>(`/drive/items/${item.itemId}/public-links`, {
      method: 'POST',
      body: JSON.stringify({
        expiresAt,
        maxDownloads: item.maxDownloads ?? null,
        password: item.password || null,
        allowDownload: true,
      }),
    });

    const sharePath = link.shareUrl || `/s/${link.token}`;
    const fullShareUrl = `${driveBaseUrl}${sharePath.startsWith('/') ? sharePath : `/${sharePath}`}`;
    created.push({ item, link, fullShareUrl });
  }
  return created;
}

export function buildDriveLinksHtmlCard(links: CreatedDriveAttachmentLink[]): string {
  if (links.length === 0) return '';

  const fontStack =
    "'Malgun Gothic','Apple SD Gothic Neo',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

  const rowsHtml = links
    .map(({ item, link, fullShareUrl }) => {
      const safeName = escapeHtml(link.fileName || item.name);
      const safeUrl = escapeHtml(fullShareUrl);
      const sizeText = formatFileSize(link.sizeBytes ?? item.sizeBytes);
      const expiryText = link.expiresAt
        ? `만료: ${new Date(link.expiresAt).toLocaleDateString('ko-KR')}`
        : '만료 기간 제한 없음';
      const extraMeta = [
        sizeText,
        expiryText,
        link.maxDownloads ? `최대 ${link.maxDownloads}회` : null,
        link.hasPassword ? '비밀번호 보호' : null,
      ]
        .filter(Boolean)
        .join(' · ');

      return `
        <tr>
          <td bgcolor="#ffffff" style="padding:12px 16px;border-top:1px solid #e5e7eb;background-color:#ffffff;font-family:${fontStack};">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
              <tr>
                <td valign="middle" style="vertical-align:middle;font-family:${fontStack};">
                  <p style="margin:0 0 3px 0;font-size:13px;font-weight:600;color:#111827;line-height:1.4;font-family:${fontStack};">${safeName}</p>
                  <p style="margin:0;font-size:12px;color:#6b7280;line-height:1.4;font-family:${fontStack};">${escapeHtml(extraMeta)}</p>
                </td>
                <td valign="middle" align="right" style="vertical-align:middle;text-align:right;white-space:nowrap;padding-left:16px;">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" align="right" style="border-collapse:separate;">
                    <tr>
                      <td align="center" bgcolor="#0071e3" style="background-color:#0071e3;border-radius:6px;padding:8px 16px;">
                        <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="font-size:12px;font-weight:600;color:#ffffff;text-decoration:none;display:inline-block;line-height:1.2;font-family:${fontStack};">다운로드</a>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join('');

  return `
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;">
  <tr><td height="20" style="font-size:20px;line-height:20px;">&nbsp;</td></tr>
</table>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="#f8fafc" style="border-collapse:collapse;border:1px solid #dbeafe;background-color:#f8fafc;font-family:${fontStack};">
  <tr>
    <td bgcolor="#eff6ff" style="padding:10px 16px;background-color:#eff6ff;color:#1e40af;font-size:12px;font-weight:700;font-family:${fontStack};">
      드라이브 첨부파일 (${links.length}개)
    </td>
  </tr>
  ${rowsHtml}
</table>`.trim();
}

export function buildDriveLinksTextCard(links: CreatedDriveAttachmentLink[]): string {
  if (links.length === 0) return '';
  const lines = links.map(({ item, link, fullShareUrl }) => {
    const name = link.fileName || item.name;
    const size = formatFileSize(link.sizeBytes ?? item.sizeBytes);
    const exp = link.expiresAt
      ? `만료: ${new Date(link.expiresAt).toLocaleDateString('ko-KR')}`
      : '만료 제한 없음';
    const pw = link.hasPassword ? ' [비밀번호 보호]' : '';
    return `- ${name} (${size}, ${exp}${pw}): ${fullShareUrl}`;
  });
  return `\n\n[드라이브 첨부파일 (${links.length}개)]\n${lines.join('\n')}`;
}
