'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Lock, Shield, XCircle } from 'lucide-react';
import { fetchApi } from '@/lib/api';

interface AuthorizeInfo {
  clientId: string;
  clientName: string;
  redirectUri: string;
  scopes: string[];
}

function MobileConsentContent() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id') || '';
  const redirectUri = searchParams.get('redirect_uri') || '';
  const codeChallenge = searchParams.get('code_challenge') || '';
  const scopeParam = searchParams.get('scope') || 'mcp:read mcp:write';
  const stateParam = searchParams.get('state') || '';

  const [info, setInfo] = useState<AuthorizeInfo | null>(null);
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['mcp:read', 'mcp:write']);
  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const loadInfo = useCallback(async () => {
    if (!clientId || !redirectUri || !codeChallenge) {
      setError('필수 OAuth 인가 파라미터가 누락되었습니다.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: scopeParam,
      });
      const data = await fetchApi<AuthorizeInfo>(`/oauth/authorize/info?${params.toString()}`);
      setInfo(data);
      setSelectedScopes(data.scopes.length > 0 ? data.scopes : ['mcp:read']);
      setNeedsLogin(false);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (err?.status === 401 || msg.includes('인증') || msg.includes('401')) {
        setNeedsLogin(true);
      } else {
        setError(msg || 'OAuth 클라이언트 정보를 확인하지 못했습니다.');
      }
    } finally {
      setLoading(false);
    }
  }, [clientId, redirectUri, codeChallenge, scopeParam]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setError(null);
    try {
      const loginRes = await fetchApi<{ accessToken?: string; user?: unknown }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (typeof window !== 'undefined' && loginRes?.accessToken) {
        localStorage.setItem('lemail_token', loginRes.accessToken);
        if (loginRes.user) {
          localStorage.setItem('lemail_user', JSON.stringify(loginRes.user));
        }
      }
      await loadInfo();
    } catch (err: any) {
      setError(err?.message || '로그인에 실패했습니다.');
    } finally {
      setLoggingIn(false);
    }
  };

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const handleDecision = async (approved: boolean) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetchApi<{ redirectUrl: string }>('/oauth/authorize/approve', {
        method: 'POST',
        body: JSON.stringify({
          clientId,
          redirectUri,
          codeChallenge,
          scopes: selectedScopes,
          state: stateParam || undefined,
          approved,
        }),
      });
      window.location.href = res.redirectUrl;
    } catch (err: any) {
      setError(err?.message || '인가 처리에 실패했습니다.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#007AFF]/10 text-[#007AFF]">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-900">LEMail 외부 AI 앱 연동 승인</h1>
            <p className="text-[11px] text-slate-500">OAuth 2.1 MCP 접근 권한 요청</p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-center gap-2">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-500">요청 정보를 확인 중입니다...</div>
          ) : needsLogin ? (
            <form onSubmit={handleLogin} className="space-y-3">
              <div className="rounded-xl bg-slate-100 p-3 text-xs text-slate-600 flex items-center gap-2">
                <Lock className="h-4 w-4 shrink-0 text-[#007AFF]" />
                <span>권한 승인을 위해 LEMail 계정으로 로그인해 주세요.</span>
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@company.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs focus:border-[#007AFF] focus:outline-none"
              />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs focus:border-[#007AFF] focus:outline-none"
              />
              <button
                type="submit"
                disabled={loggingIn}
                className="w-full rounded-xl bg-[#007AFF] py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {loggingIn ? '로그인 중...' : '로그인 후 계속하기'}
              </button>
            </form>
          ) : info ? (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                <div className="text-[11px] text-slate-500">연결 요청 애플리케이션</div>
                <div className="text-sm font-bold text-slate-900">{info.clientName}</div>
                <div className="text-[11px] font-mono text-slate-500 break-all">{info.redirectUri}</div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800">요청된 접근 권한</div>
                {[
                  {
                    value: 'mcp:read',
                    title: '읽기 권한 (mcp:read)',
                    desc: '메일·폴더·주소록·캘린더·업무 데스크 조회',
                  },
                  {
                    value: 'mcp:write',
                    title: '쓰기 권한 (mcp:write)',
                    desc: '메일 발송/이동/임시저장, 일정·연락처·데스크 업무 등록/수정',
                  },
                ].map((opt) => (
                  <label
                    key={opt.value}
                    className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(opt.value)}
                      onChange={() => toggleScope(opt.value)}
                      className="mt-0.5 rounded border-slate-300 text-[#007AFF]"
                    />
                    <div className="text-xs">
                      <div className="font-semibold text-slate-900">{opt.title}</div>
                      <div className="text-slate-500 mt-0.5">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision(false)}
                  className="flex-1 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                >
                  거부
                </button>
                <button
                  type="button"
                  disabled={submitting || selectedScopes.length === 0}
                  onClick={() => handleDecision(true)}
                  className="flex-1 rounded-xl bg-[#007AFF] py-2.5 text-xs font-semibold text-white disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{submitting ? '처리 중...' : '연결 승인'}</span>
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function MobileOAuthConsentPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-500">
          불러오는 중...
        </div>
      }
    >
      <MobileConsentContent />
    </Suspense>
  );
}
