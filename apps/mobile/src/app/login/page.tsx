'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { Mail, Lock, ArrowRight, AlertCircle, Info, Fingerprint } from 'lucide-react';
import { BIOMETRIC_HINT_EMAIL_KEY, isBiometricSupported } from '../../lib/webauthn';

function MobileLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, loginWithBiometric, isAuthenticated, isLoading } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loginPhase, setLoginPhase] = useState<'idle' | 'authenticating' | 'biometric' | 'redirecting'>('idle');
  const [redirectMessage, setRedirectMessage] = useState('받은 편지함으로 이동 중입니다...');
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const isBusy = loginPhase !== 'idle';

  useEffect(() => {
    isBiometricSupported().then((ok) => {
      setBiometricAvailable(ok);
    });
    if (typeof window !== 'undefined') {
      const hintEmail = localStorage.getItem(BIOMETRIC_HINT_EMAIL_KEY);
      if (hintEmail) {
        setEmail((prev) => prev || hintEmail);
      }
    }
  }, []);

  useEffect(() => {
    if (!isLoading && isAuthenticated && loginPhase === 'idle') {
      setRedirectMessage('받은 편지함으로 이동 중입니다...');
      setLoginPhase('redirecting');
      router.replace('/mail/inbox');
    }
  }, [isLoading, isAuthenticated, loginPhase, router]);

  useEffect(() => {
    const reason = searchParams.get('reason');
    if (reason === 'session_expired') {
      setInfoMessage('세션이 만료되었거나 인증이 해제되었습니다. 다시 로그인해 주세요.');
    } else if (reason === 'license_required') {
      setError('유효한 시스템 라이선스가 등록되어 있지 않거나 만료되었습니다. 내부 관리자 콘솔에서 라이선스를 확인해 주세요.');
    } else if (reason === 'error') {
      setInfoMessage('일시적인 시스템 오류로 인해 로그아웃되었습니다. 다시 로그인해 주세요.');
    }
  }, [searchParams]);

  // 안전 타이머: 라우트 전환이 비정상 지연될 경우 10초 후 로딩 상태 해제
  useEffect(() => {
    if (loginPhase !== 'redirecting') return;
    const timer = setTimeout(() => {
      setLoginPhase('idle');
      setError('화면 이동이 지연되고 있습니다. 다시 시도해 주세요.');
    }, 10000);
    return () => clearTimeout(timer);
  }, [loginPhase]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setError(null);
    setLoginPhase('authenticating');

    try {
      const res = await login(email, password);
      if (res.success) {
        // 관리자(SYSTEM_ADMIN) 포함 모든 사용자는 사용자 웹메일로 이동
        setRedirectMessage('받은 편지함으로 이동 중입니다...');
        setLoginPhase('redirecting');
        router.push('/mail/inbox');
      } else {
        setError(res.message || '로그인에 실패했습니다.');
        setLoginPhase('idle');
      }
    } catch (err: any) {
      setError(err.message || '네트워크 연결 오류가 발생했습니다.');
      setLoginPhase('idle');
    }
  };

  const handleBiometricLogin = async () => {
    if (isBusy) return;
    setError(null);
    setLoginPhase('biometric');
    try {
      const res = await loginWithBiometric(email);
      if (res.success) {
        setRedirectMessage('받은 편지함으로 이동 중입니다...');
        setLoginPhase('redirecting');
        router.push('/mail/inbox');
      } else {
        setError(res.message || '생체인식 로그인에 실패했습니다.');
        setLoginPhase('idle');
      }
    } catch (err: any) {
      setError(err.message || '생체인식 로그인 중 오류가 발생했습니다.');
      setLoginPhase('idle');
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-4 py-8">
      <div className="absolute inset-0 -z-10">
        <Image
          src="/images/login-bg.jpg"
          alt="모바일 웹메일 로그인 배경"
          fill
          priority
          className="object-cover object-center"
          sizes="100vw"
        />
        <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-[2px]" />
      </div>

      <div className="mb-8 flex flex-col items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-xl shadow-sky-500/30 ring-4 ring-white/20">
          <svg viewBox="0 0 40 40" className="h-9 w-9" fill="none" aria-hidden="true">
            <rect x="6" y="10" width="28" height="20" rx="4" fill="white" />
            <path
              d="M8.5 12.5L20 21.5L31.5 12.5"
              stroke="#0284C7"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="32.5" cy="11.5" r="4" fill="#38BDF8" />
          </svg>
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-white drop-shadow-md">
          LE Mail 모바일
        </h1>
        <p className="mt-1.5 text-xs font-medium text-slate-200 drop-shadow-sm sm:text-sm">
          언제 어디서나 안전하게 접속하는 기업용 웹메일
        </p>
      </div>

      <div className="w-full max-w-[420px] rounded-3xl border border-white/40 bg-white/95 p-8 shadow-2xl backdrop-blur-md sm:p-10">
        <div className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Lock className="h-5 w-5 text-blue-600" />
          <span>로그인</span>
        </div>

        {infoMessage && (
          <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <Info className="h-4 w-4 flex-shrink-0 text-amber-600" />
            <span>{infoMessage}</span>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 flex-shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-slate-700">
              이메일 또는 계정
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@lineedge.com"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
              비밀번호
            </label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-blue-100 bg-blue-50/60 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-sm font-semibold text-white shadow-md shadow-blue-600/30 transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50"
          >
            <span>
              {loginPhase === 'redirecting'
                ? '이동 중...'
                : loginPhase === 'authenticating'
                  ? '로그인 중...'
                  : '로그인'}
            </span>
            {loginPhase === 'idle' && <ArrowRight className="h-4 w-4" />}
          </button>

          {biometricAvailable && (
            <button
              type="button"
              onClick={handleBiometricLogin}
              disabled={isBusy}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Fingerprint className="h-4 w-4 text-[#007AFF]" />
              <span>{loginPhase === 'biometric' ? '생체인식 확인 중...' : '생체인식으로 로그인'}</span>
            </button>
          )}
        </form>
      </div>

      {/* 로그인 요청 및 화면 이동 완료까지 유지되는 전체 로딩 오버레이 */}
      {isBusy && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4 backdrop-blur-sm"
        >
          <div className="flex w-full max-w-xs flex-col items-center gap-4 rounded-2xl border border-white/40 bg-white/95 px-6 py-7 text-center shadow-2xl">
            <div className="relative flex items-center justify-center">
              <div className="h-11 w-11 rounded-full border-[3px] border-sky-100" />
              <div className="absolute inset-0 h-11 w-11 animate-spin rounded-full border-[3px] border-[#007AFF] border-t-transparent" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-800">
                {loginPhase === 'redirecting'
                  ? redirectMessage
                  : loginPhase === 'biometric'
                    ? '생체인식을 확인하고 있습니다...'
                    : '로그인 중입니다...'}
              </p>
              <p className="text-xs text-slate-500">잠시만 기다려 주세요.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MobileLoginPage() {
  return (
    <Suspense fallback={null}>
      <MobileLoginForm />
    </Suspense>
  );
}
