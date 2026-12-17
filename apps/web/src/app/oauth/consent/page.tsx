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

function ConsentContent() {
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

  // 인라인 로그인 폼 (OAuth 팝업 세션 지원)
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
    <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white shadow-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-black/[0.06] flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[15px] font-semibold text-[#1d1d1f]">LEMail 외부 AI 앱 연동 승인</h1>
            <p className="text-xs text-[#86868b]">OAuth 2.1 MCP 접근 권한 요청</p>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="rounded-xl border border-[#ff3b30]/20 bg-[#ff3b30]/[0.06] p-3 text-xs text-[#d70015] flex items-center gap-2">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-xs text-[#86868b]">요청 정보를 확인하고 있습니다...</div>
          ) : needsLogin ? (
            <form onSubmit={handleLogin} className="space-y-3">
              <div className="rounded-xl bg-[#f5f5f7] p-3 text-xs text-[#6e6e73] flex items-center gap-2">
                <Lock className="h-4 w-4 shrink-0 text-[#0071e3]" />
                <span>계정 권한 승인을 위해 LEMail에 로그인해 주세요.</span>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1d1d1f] mb-1">이메일</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="user@company.com"
                  className="w-full h-[38px] rounded-lg border border-black/[0.12] px-3 text-xs focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1d1d1f] mb-1">비밀번호</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-[38px] rounded-lg border border-black/[0.12] px-3 text-xs focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loggingIn}
                className="w-full h-[38px] rounded-lg bg-[#0071e3] text-xs font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50 transition"
              >
                {loggingIn ? '로그인 중...' : '로그인 후 계속하기'}
              </button>
            </form>
          ) : info ? (
            <>
              <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/70 p-4 space-y-1.5">
                <div className="text-xs text-[#86868b]">연결 요청 애플리케이션</div>
                <div className="text-sm font-semibold text-[#1d1d1f]">{info.clientName}</div>
                <div className="text-[11px] font-mono text-[#6e6e73] break-all">{info.redirectUri}</div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#1d1d1f]">요청된 접근 권한</div>
                {[
                  {
                    value: 'mcp:read',
                    title: '읽기 권한 (mcp:read)',
                    desc: '메일·폴더·주소록·캘린더·업무 데스크 조회',
                  },
                  {
                    value: 'mcp:write',
                    title: '쓰기 권한 (mcp:write)',
                    desc: '메일 발송/이동/임시저장, 일정·연락처·데스크 업무 등록 및 수정',
                  },
                ].map((opt) => (
                  <label
                    key={opt.value}
                    className="flex items-start gap-2.5 rounded-xl border border-black/[0.08] p-3 cursor-pointer hover:bg-[#f5f5f7]/50"
                  >
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(opt.value)}
                      onChange={() => toggleScope(opt.value)}
                      className="mt-0.5 rounded border-black/20 text-[#0071e3]"
                    />
                    <div className="text-xs">
                      <div className="font-semibold text-[#1d1d1f]">{opt.title}</div>
                      <div className="text-[#6e6e73] mt-0.5">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision(false)}
                  className="flex-1 h-[40px] rounded-xl border border-black/[0.12] bg-white text-xs font-semibold text-[#1d1d1f] hover:bg-[#f5f5f7] disabled:opacity-50 transition"
                >
                  거부
                </button>
                <button
                  type="button"
                  disabled={submitting || selectedScopes.length === 0}
                  onClick={() => handleDecision(true)}
                  className="flex-1 h-[40px] rounded-xl bg-[#0071e3] text-xs font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition"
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

export default function OAuthConsentPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center text-xs text-[#86868b]">
          불러오는 중...
        </div>
      }
    >
      <ConsentContent />
    </Suspense>
  );
}
