'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import {
  AlertCircle,
  CheckCircle2,
  HardDrive,
  Info,
  Kanban,
  Link2,
  Mail,
  RefreshCw,
  Save,
} from 'lucide-react';

export default function PlatformLinksPage() {
  const router = useRouter();
  const [webmailUrl, setWebmailUrl] = useState('');
  const [deskUrl, setDeskUrl] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadLinks = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetch('/api/platform/links');
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.message || '링크 설정을 불러오지 못했습니다.');
      }
      const data = await res.json();
      setWebmailUrl(data.webmailUrl || '');
      setDeskUrl(data.deskUrl || '');
      setDriveUrl(data.driveUrl || '');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '링크 설정을 불러오지 못했습니다.';
      setNotice({ type: 'error', text: msg });
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadLinks();
  }, [loadLinks]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/platform/links', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webmailUrl: webmailUrl.trim(),
          deskUrl: deskUrl.trim(),
          driveUrl: driveUrl.trim(),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.message || '링크 설정 저장에 실패했습니다.');
      }
      const saved = await res.json();
      setWebmailUrl(saved.webmailUrl || '');
      setDeskUrl(saved.deskUrl || '');
      setDriveUrl(saved.driveUrl || '');
      setNotice({
        type: 'success',
        text: '플랫폼 기본 서비스 이동 링크가 저장되었습니다. 웹메일, 업무 데스크 및 드라이브 메뉴에 즉시 반영됩니다.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '링크 설정 저장에 실패했습니다.';
      setNotice({ type: 'error', text: msg });
    } finally {
      setSaving(false);
    }
  };

  return (
    <PlatformShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
              <Link2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#1d1d1f]">링크 관리</h1>
              <p className="text-xs text-[#6e6e73]">
                웹메일, 업무 데스크, 드라이브 간 메뉴 이동에 사용되는 플랫폼 전역 서비스 주소를 관리합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadLinks}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-50 transition self-start sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
        </div>

        <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 flex items-start gap-2.5">
          <Info className="h-4 w-4 text-[#0071e3] shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold">플랫폼 전역 서비스 도메인 안내</p>
            <p className="text-sky-800">
              이곳에 등록한 URL은 모든 테넌트의 기본 서비스 이동 링크로 적용됩니다. 값을 비워 두면 빌드 시 설정된 기본값(
              <code className="font-mono">http://localhost:9000</code> /{' '}
              <code className="font-mono">http://localhost:9500</code> /{' '}
              <code className="font-mono">http://localhost:9600</code>)으로 동작합니다.
            </p>
          </div>
        </div>

        {notice && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs flex items-center gap-2 ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs space-y-6"
        >
          <div className="space-y-2">
            <label
              htmlFor="webmailUrl"
              className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f]"
            >
              <Mail className="h-4 w-4 text-[#0071e3]" />
              <span>웹메일 URL</span>
            </label>
            <p className="text-xs text-[#6e6e73]">
              업무 데스크 및 드라이브 메뉴의 <strong>웹메일로 이동</strong> 링크에서 사용됩니다. (경로 제외 기본 도메인 입력)
            </p>
            <input
              id="webmailUrl"
              type="url"
              value={webmailUrl}
              onChange={(e) => setWebmailUrl(e.target.value)}
              placeholder="https://mail.yourdomain.com"
              disabled={loading || saving}
              className="w-full rounded-xl border border-black/[0.1] bg-[#f5f5f7]/60 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none transition"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="deskUrl"
              className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f]"
            >
              <Kanban className="h-4 w-4 text-[#0071e3]" />
              <span>업무 데스크 URL</span>
            </label>
            <p className="text-xs text-[#6e6e73]">
              웹메일 및 드라이브 메뉴의 <strong>데스크로 이동</strong> 링크에서 사용됩니다. (경로 제외 기본 도메인 입력)
            </p>
            <input
              id="deskUrl"
              type="url"
              value={deskUrl}
              onChange={(e) => setDeskUrl(e.target.value)}
              placeholder="https://desk.yourdomain.com"
              disabled={loading || saving}
              className="w-full rounded-xl border border-black/[0.1] bg-[#f5f5f7]/60 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none transition"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="driveUrl"
              className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f]"
            >
              <HardDrive className="h-4 w-4 text-[#0071e3]" />
              <span>드라이브 URL</span>
            </label>
            <p className="text-xs text-[#6e6e73]">
              웹메일 및 업무 데스크 메뉴의 <strong>드라이브로 이동</strong> 링크에서 사용됩니다. (경로 제외 기본 도메인 입력)
            </p>
            <input
              id="driveUrl"
              type="url"
              value={driveUrl}
              onChange={(e) => setDriveUrl(e.target.value)}
              placeholder="https://drive.yourdomain.com"
              disabled={loading || saving}
              className="w-full rounded-xl border border-black/[0.1] bg-[#f5f5f7]/60 px-3.5 py-2.5 text-sm text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:bg-white focus:outline-none transition"
            />
          </div>

          <div className="pt-2 border-t border-black/[0.06] flex justify-end">
            <button
              type="submit"
              disabled={loading || saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0071e3] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50 transition shadow-xs"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? '저장 중...' : '설정 저장'}</span>
            </button>
          </div>
        </form>
      </div>
    </PlatformShell>
  );
}
