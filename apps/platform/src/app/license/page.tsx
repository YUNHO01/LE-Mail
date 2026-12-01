'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import type { SystemLicenseInfo } from '@lemail/shared-types';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  FileCheck2,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  Users,
} from 'lucide-react';

export default function PlatformLicensePage() {
  const router = useRouter();
  const [licenseInfo, setLicenseInfo] = useState<SystemLicenseInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadLicenseStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/platform/license/status');
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: data?.message || '라이선스 상태를 불러오지 못했습니다.',
        });
        return;
      }
      setLicenseInfo(data);
    } catch {
      setFeedback({ type: 'error', message: '네트워크 연결 오류가 발생했습니다.' });
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadLicenseStatus();
  }, [loadLicenseStatus]);

  const processLicenseFile = async (file: File) => {
    if (!file.name.endsWith('.lic') && !file.name.endsWith('.json')) {
      setFeedback({
        type: 'error',
        message: '라이선스 파일(.lic 또는 .json)만 업로드할 수 있습니다.',
      });
      return;
    }

    setUploading(true);
    setFeedback(null);
    try {
      const licenseContent = await file.text();
      const res = await fetch('/api/platform/license/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseContent }),
      });
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: data?.message || '라이선스 등록에 실패했습니다. 올바른 발급 파일인지 확인해 주세요.',
        });
        return;
      }
      setLicenseInfo(data);
      setFeedback({
        type: 'success',
        message: '플랫폼 전역 정품 라이선스가 성공적으로 등록 및 동기화되었습니다.',
      });
    } catch {
      setFeedback({ type: 'error', message: '라이선스 등록 중 네트워크 오류가 발생했습니다.' });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processLicenseFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processLicenseFile(e.target.files[0]);
    }
  };

  const isUnlimited = Boolean(licenseInfo?.isUnlimited);
  const maxUsers = licenseInfo?.maxUsers ?? 0;
  const currentUsers = licenseInfo?.currentUsers ?? 0;
  const usagePercent =
    maxUsers > 0 ? Math.min(100, Math.round((currentUsers / maxUsers) * 100)) : 0;

  return (
    <PlatformShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-black/[0.06]">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">라이선스 관리</h1>
            <p className="text-sm text-[#86868b] mt-1">
              SaaS 및 On-Premise(다중 자회사 테넌트 포함) 전체 인스턴스에 적용되는 전역 라이선스와 전체 활성 사용자 정원을 관리합니다.
            </p>
          </div>
          <button
            onClick={loadLicenseStatus}
            disabled={loading}
            className="btn btn-secondary gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {licenseInfo && !licenseInfo.isValid && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">유효한 시스템 라이선스가 필요합니다</div>
              <div>{licenseInfo.message}</div>
            </div>
          </div>
        )}

        {/* 요약 카드 */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-sm space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#86868b]">
              <span>인증 상태</span>
              {licenseInfo?.isValid ? (
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-rose-600" />
              )}
            </div>
            <div className="text-lg font-bold text-[#1d1d1f]">
              {loading ? '확인 중...' : licenseInfo?.isValid ? '정상 인증됨' : '미등록 / 무효'}
            </div>
            <div className="text-[11px] text-[#6e6e73]">
              무결성: {licenseInfo?.fileIntegrityMatched ? '일치 (정상)' : '불일치 / 미확인'}
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-sm space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#86868b]">
              <span>발급 기관 / 라이선스 ID</span>
              <Building2 className="h-4 w-4 text-[#0071e3]" />
            </div>
            <div className="text-lg font-bold text-[#1d1d1f] truncate">
              {licenseInfo?.organizationName || '미등록'}
            </div>
            <div className="text-[11px] text-[#6e6e73] truncate">
              ID: <code>{licenseInfo?.licenseId || '-'}</code>
            </div>
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-sm space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#86868b]">
              <span>전체 테넌트 활성 사용자</span>
              <Users className="h-4 w-4 text-[#0071e3]" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg font-bold text-[#0071e3]">{currentUsers}</span>
              <span className="text-xs text-[#6e6e73]">
                / {maxUsers}명
              </span>
            </div>
            {maxUsers > 0 && (
              <div className="space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      usagePercent >= 95
                        ? 'bg-rose-500'
                        : usagePercent >= 80
                          ? 'bg-amber-500'
                          : 'bg-[#0071e3]'
                    }`}
                    style={{ width: `${usagePercent}%` }}
                  />
                </div>
                <div className="text-[11px] text-[#6e6e73]">사용률 {usagePercent}% (모든 테넌트 합산)</div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-black/[0.08] bg-white p-5 shadow-sm space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#86868b]">
              <span>유효 기간</span>
              <Calendar className="h-4 w-4 text-[#0071e3]" />
            </div>
            <div className="text-lg font-bold text-[#1d1d1f]">
              {isUnlimited
                ? '영구 (무제한)'
                : licenseInfo?.expiresAt
                  ? licenseInfo.expiresAt.slice(0, 10)
                  : '-'}
            </div>
            <div className="text-[11px] text-[#6e6e73]">
              {isUnlimited
                ? '만료 제한 없음'
                : licenseInfo?.daysRemaining !== undefined && licenseInfo?.daysRemaining !== null
                  ? `만료까지 ${licenseInfo.daysRemaining}일 남음`
                  : `발급일: ${licenseInfo?.issuedAt ? licenseInfo.issuedAt.slice(0, 10) : '-'}`}
            </div>
          </div>
        </div>

        {/* 라이선스 파일 등록 */}
        <div className="rounded-xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-black/[0.06]">
            <KeyRound className="h-4 w-4 text-[#0071e3]" />
            <div>
              <h2 className="text-sm font-bold text-[#1d1d1f]">전역 라이선스 파일 등록 / 갱신</h2>
              <p className="text-xs text-[#6e6e73]">
                발급받은 `.lic` 또는 `.json` 라이선스 파일을 업로드하면 전체 테넌트에 즉시 반영됩니다.
              </p>
            </div>
          </div>

          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            onClick={() => !uploading && fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
              dragActive
                ? 'border-[#0071e3] bg-[#0071e3]/5'
                : 'border-slate-200 hover:border-[#0071e3]/50 hover:bg-slate-50/70'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".lic,.json"
              onChange={handleFileChange}
              className="hidden"
            />
            <UploadCloud className="mx-auto h-9 w-9 text-[#0071e3] mb-2" />
            <div className="text-sm font-semibold text-[#1d1d1f]">
              {uploading ? '라이선스 검증 및 등록 중...' : '클릭하거나 라이선스 파일을 이곳에 드래그하세요'}
            </div>
            <div className="mt-1 text-xs text-[#86868b]">지원 형식: .lic, .json (서명 검증 및 DB·파일 무결성 동기화)</div>
          </div>

          {licenseInfo?.registeredAt && (
            <div className="flex items-center gap-2 text-xs text-[#6e6e73]">
              <FileCheck2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                최근 등록 일시: {licenseInfo.registeredAt.slice(0, 19).replace('T', ' ')}
              </span>
            </div>
          )}
        </div>
      </div>
    </PlatformShell>
  );
}
