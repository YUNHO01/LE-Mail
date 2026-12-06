'use client';

import React, { useState } from 'react';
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
    <div className="flex min-h-screen items-center justify-center bg-[#f5f5f7] px-4">
      <div className="w-full max-w-sm rounded-2xl border border-black/[0.08] bg-white p-8 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0071e3] text-white shadow-sm">
            <Kanban className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-[#1d1d1f]">LE-Mail 업무 데스크</h1>
          <p className="mt-1 text-xs text-[#86868b]">웹메일 계정으로 로그인하세요</p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">이메일</label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-[#86868b]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-lg border border-black/[0.12] bg-white py-2 pl-9 pr-3 text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#1d1d1f]">비밀번호</label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-[#86868b]" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-black/[0.12] bg-white py-2 pl-9 pr-3 text-sm text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[#0071e3] py-2.5 text-sm font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50 transition"
          >
            {submitting ? '로그인 중...' : '로그인'}
          </button>
        </form>
      </div>
    </div>
  );
}
