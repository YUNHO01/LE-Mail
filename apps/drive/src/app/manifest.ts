import type { MetadataRoute } from 'next';
import { getServerBrandName } from '../lib/brand';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brandName = await getServerBrandName();

  return {
    name: 'LE Mail 드라이브',
    short_name: 'LE Mail 드라이브',
    description: `${brandName} 엔터프라이즈 파일 저장소 및 팀 공유 드라이브`,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    launch_handler: {
      client_mode: ['navigate-existing', 'auto'],
    },
    background_color: '#f5f5f7',
    theme_color: '#0071e3',
    lang: 'ko',
    icons: [
      {
        src: '/icons/icon-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
