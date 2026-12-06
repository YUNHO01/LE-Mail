import './globals.css';
import type { Metadata } from 'next';
import { AuthProvider } from '../contexts/AuthContext';
import { DeskLayout } from '../components/layout/DeskLayout';

export const metadata: Metadata = {
  title: 'LE-Mail 업무 데스크',
  description: '칸반 보드 및 사내 협업 포털',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        <AuthProvider>
          <DeskLayout>{children}</DeskLayout>
        </AuthProvider>
      </body>
    </html>
  );
}
