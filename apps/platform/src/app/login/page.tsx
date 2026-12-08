'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Mail, Lock, ArrowRight, AlertCircle, Eye, EyeOff } from 'lucide-react';

export default function PlatformLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/profile')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.role === 'PLATFORM_ADMIN') {
          router.replace('/dashboard');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/platform/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.message || '플랫폼 운영자 로그인에 실패했습니다.');
        setLoading(false);
        return;
      }
      router.push('/dashboard');
    } catch {
      setError('네트워크 연결 오류가 발생했습니다.');
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12 sm:px-6">
      {/* SaaS 플랫폼 운영 콘솔 배경 이미지 및 딤드 오버레이 */}
      <div className="absolute inset-0 -z-10">
        <Image
          src="/images/login-bg.jpg"
          alt="플랫폼 콘솔 로그인 배경"
          fill
          priority
          className="object-cover object-center"
          sizes="100vw"
        />
        <div className="absolute inset-0 bg-slate-950/35 backdrop-blur-[2px]" />
      </div>

      {/* Top Brand Header */}
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-blue-800 text-white shadow-xl shadow-blue-600/30 ring-4 ring-white/20">
          <svg viewBox="0 0 40 40" className="h-9 w-9" fill="none" aria-hidden="true">
            <path
              d="M14.5 29H27.5C30.8 29 33.5 26.4 33.5 23.2C33.5 20.3 31.3 17.9 28.4 17.5C27.5 13.4 23.9 10.5 19.6 10.5C14.7 10.5 10.8 14.3 10.6 19.1C8.3 19.8 6.5 21.9 6.5 24.4C6.5 27 8.6 29 11.3 29H14.5Z"
              fill="white"
            />
            <circle cx="16.5" cy="22" r="2" fill="#1D4ED8" />
            <circle cx="23.5" cy="22" r="2" fill="#1D4ED8" />
            <circle cx="20" cy="17" r="2" fill="#1D4ED8" />
            <path d="M16.5 22L20 17L23.5 22H16.5Z" stroke="#1D4ED8" strokeWidth="1.5" strokeLinejoin="round" />
            <circle cx="31.5" cy="11.5" r="4" fill="#60A5FA" />
          </svg>
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-white drop-shadow-md">
          LE Mail 플랫폼 콘솔
        </h1>
        <p className="mt-1.5 text-xs font-medium text-slate-200 drop-shadow-sm sm:text-sm">
          SaaS 전체 테넌트 · 요금제 운영 콘솔
        </p>
      </div>

      {/* Main Login Card */}
      <div className="w-full max-w-[420px] rounded-3xl border border-white/40 bg-white/95 p-8 shadow-2xl backdrop-blur-md sm:p-10">
        <div className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Lock className="h-5 w-5 text-blue-600" />
          <span>플랫폼 운영자 로그인</span>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              운영자 이메일
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="platform@lemail.cloud"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              비밀번호
            </label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-3 pl-10 pr-10 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-sm font-semibold text-white shadow-md shadow-blue-600/30 transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50"
          >
            <span>{loading ? '인증 확인 중...' : '플랫폼 콘솔 로그인'}</span>
            {!loading && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
