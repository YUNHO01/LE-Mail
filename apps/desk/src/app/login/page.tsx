'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Lock, Mail, ArrowRight, AlertCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

export default function DeskLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { refreshUser } = useAuth();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || '로그인에 실패했습니다.');
        return;
      }
      if (data.token && typeof window !== 'undefined') {
        localStorage.setItem('lemail_token', data.token);
      }
      await refreshUser();
      router.replace('/kanban');
    } catch {
      setError('서버에 연결할 수 없습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12 sm:px-6">
      {/* 배경 오피스 이미지 및 딤드 오버레이 */}
      <div className="absolute inset-0 -z-10">
        <Image
          src="/images/login-bg.jpg"
          alt="업무 데스크 로그인 배경"
          fill
          priority
          className="object-cover object-center"
          sizes="100vw"
        />
        <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" />
      </div>

      {/* Top Brand Header */}
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0a84ff] to-[#005bb5] text-white shadow-xl shadow-blue-500/30 ring-4 ring-white/20">
          <svg viewBox="0 0 40 40" className="h-9 w-9" fill="none" aria-hidden="true">
            <rect x="8" y="10" width="6.5" height="20" rx="2.2" fill="white" />
            <rect x="16.75" y="10" width="6.5" height="13" rx="2.2" fill="white" />
            <rect x="25.5" y="10" width="6.5" height="16.5" rx="2.2" fill="white" />
            <circle cx="32.5" cy="10.5" r="4" fill="#818CF8" />
          </svg>
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-white drop-shadow-md">
          LE Mail 업무 데스크
        </h1>
        <p className="mt-1.5 text-xs font-medium text-slate-200 drop-shadow-sm sm:text-sm">
          칸반 보드 및 사내 협업 포털 · 웹메일 계정으로 로그인하세요
        </p>
      </div>

      {/* Main Login Card */}
      <div className="w-full max-w-[420px] rounded-3xl border border-white/40 bg-white/95 p-8 shadow-2xl backdrop-blur-md sm:p-10">
        <div className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Lock className="h-5 w-5 text-blue-600" />
          <span>로그인</span>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">이메일 또는 계정</label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@lineedge.com"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">비밀번호</label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-sm font-semibold text-white shadow-md shadow-blue-600/30 transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50"
          >
            {submitting ? (
              <span>로그인 중...</span>
            ) : (
              <>
                <span>로그인</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
