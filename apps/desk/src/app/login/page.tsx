'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Kanban, Lock, Mail } from 'lucide-react';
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
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#0071e3] text-white shadow-xl shadow-blue-500/30 ring-4 ring-white/20">
          <Kanban className="h-8 w-8" />
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-white drop-shadow-md">
          LE-Mail 업무 데스크
        </h1>
        <p className="mt-1.5 text-xs font-medium text-slate-200 drop-shadow-sm sm:text-sm">
          칸반 보드 및 사내 협업 포털 · 웹메일 계정으로 로그인하세요
        </p>
      </div>

      {/* Main Login Card */}
      <div className="w-full max-w-[400px] rounded-3xl border border-white/40 bg-white/95 p-8 shadow-2xl backdrop-blur-md sm:p-9">
        <div className="mb-5 flex items-center gap-2 text-lg font-bold text-[#1d1d1f]">
          <Lock className="h-5 w-5 text-[#0071e3]" />
          <span>로그인</span>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-600">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">이메일</label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868b]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-2.5 pl-10 pr-3 text-sm text-[#1d1d1f] transition focus:border-[#0071e3] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">비밀번호</label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868b]" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-2.5 pl-10 pr-3 text-sm text-[#1d1d1f] transition focus:border-[#0071e3] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 w-full rounded-xl bg-[#0071e3] py-3 text-sm font-semibold text-white shadow-md shadow-blue-600/30 transition hover:bg-[#0062c4] disabled:opacity-50"
          >
            {submitting ? '로그인 중...' : '로그인'}
          </button>
        </form>
      </div>
    </div>
  );
}
