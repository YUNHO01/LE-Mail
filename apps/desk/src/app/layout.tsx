import './globals.css';
import type { Metadata, Viewport } from 'next';
import { AuthProvider } from '../contexts/AuthContext';
import { PwaProvider } from '../contexts/PwaContext';
import { DeskLayout } from '../components/layout/DeskLayout';

export const metadata: Metadata = {
  title: 'LE Mail 업무 데스크',
  description: '칸반 보드 및 사내 협업 포털',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'LE Mail 업무 데스크',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0071e3',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        <PwaProvider>
          <AuthProvider>
            <DeskLayout>{children}</DeskLayout>
          </AuthProvider>
        </PwaProvider>
      </body>
    </html>
  );
}
