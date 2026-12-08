import type { MetadataRoute } from 'next';
import { getServerBrandName } from '../lib/brand';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brandName = await getServerBrandName();

  return {
    name: 'LE Mail 데스크',
    short_name: 'LE Mail 데스크',
    description: `${brandName} 칸반 보드 및 사내 협업 포털`,
    start_url: '/kanban',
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
    shortcuts: [
      {
        name: '칸반 보드',
        short_name: '칸반',
        url: '/kanban',
        icons: [{ src: '/icons/icon-192x192.png', sizes: '192x192' }],
      },
      {
        name: '사내 게시판',
        short_name: '게시판',
        url: '/board',
        icons: [{ src: '/icons/icon-192x192.png', sizes: '192x192' }],
      },
      {
        name: '자원 예약',
        short_name: '예약',
        url: '/booking',
        icons: [{ src: '/icons/icon-192x192.png', sizes: '192x192' }],
      },
    ],
  };
}
