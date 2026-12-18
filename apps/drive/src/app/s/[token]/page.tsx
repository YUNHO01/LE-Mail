'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { driveApi, type PublicDriveLinkInfo } from '../../../lib/driveApi';
import { Download, Lock, AlertCircle, FileText } from 'lucide-react';
import { DriveLogoMark } from '../../../components/common/DriveLogo';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export default function PublicShareLinkPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || '';

  const [info, setInfo] = useState<PublicDriveLinkInfo | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    driveApi
      .getPublicLinkInfo(token)
      .then(setInfo)
      .catch((err) => setError(err.message || '유효하지 않거나 만료된 공유 링크입니다.'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    setDownloadError('');
    try {
      const qs = new URLSearchParams({ download: 'true' });
      if (password) qs.set('password', password);
      const res = await fetch(
        `/api/public/drive/${encodeURIComponent(token)}/download?${qs.toString()}`,
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setDownloadError(err.message || '다운로드에 실패했습니다. 비밀번호를 확인해 주세요.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = info?.itemName || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError('네트워크 오류가 발생했습니다.');
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f5f5f7] px-4 py-12">
      <div className="mb-6 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0a84ff] to-[#005bb5] text-white shadow-xs">
          <DriveLogoMark className="h-6 w-6" />
        </div>
        <span className="text-lg font-bold tracking-tight text-[#1d1d1f]">LE Mail 드라이브</span>
      </div>

      <div className="w-full max-w-md rounded-3xl border border-black/[0.08] bg-white p-8 shadow-xl">
        {loading ? (
          <div className="flex justify-center py-8">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0071e3] border-t-transparent" />
          </div>
        ) : error ? (
          <div className="text-center">
            <AlertCircle className="mx-auto mb-3 h-10 w-10 text-rose-500" />
            <h1 className="text-base font-semibold text-[#1d1d1f]">링크에 접근할 수 없습니다</h1>
            <p className="mt-2 text-xs text-[#6e6e73]">{error}</p>
          </div>
        ) : info ? (
          <form onSubmit={handleDownload} className="space-y-5">
            <div className="flex items-center gap-3 rounded-2xl bg-[#f5f5f7] p-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-[#0071e3] shadow-xs">
                <FileText className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold text-[#1d1d1f]">{info.itemName}</h1>
                <p className="mt-0.5 text-xs text-[#6e6e73]">
                  {formatBytes(info.sizeBytes)}
                  {info.expiresAt
                    ? ` · 만료 ${new Date(info.expiresAt).toLocaleDateString('ko-KR')}`
                    : ''}
                </p>
              </div>
            </div>

            {info.hasPassword && (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f]">
                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                  <span>공유 링크 비밀번호</span>
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="비밀번호를 입력하세요"
                  className="mt-1.5 w-full rounded-xl border border-black/[0.12] px-3.5 py-2.5 text-sm outline-none focus:border-[#0071e3]"
                />
              </div>
            )}

            {downloadError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {downloadError}
              </div>
            )}

            {info.allowDownload ? (
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0071e3] py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0062c4]"
              >
                <Download className="h-4 w-4" />
                <span>파일 다운로드</span>
              </button>
            ) : (
              <p className="text-center text-xs text-[#86868b]">
                이 링크는 다운로드가 제한되어 있습니다.
              </p>
            )}
          </form>
        ) : null}
      </div>
    </div>
  );
}
