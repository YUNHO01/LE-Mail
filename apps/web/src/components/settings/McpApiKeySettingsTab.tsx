'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Key,
  Layers,
  Plus,
  Power,
  RefreshCw,
  Search,
  Shield,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  CreateIntegrationApiKeyRequest,
  CreateIntegrationApiKeyResponse,
  IntegrationApiKeyItem,
  McpApiKeyScope,
} from '@lemail/shared-types';
import { fetchApi } from '@/lib/api';
import { DatePicker } from '../common';

const SCOPE_OPTIONS: Array<{
  value: McpApiKeyScope;
  label: string;
  desc: string;
}> = [
  {
    value: McpApiKeyScope.MCP_READ,
    label: '읽기 (mcp:read)',
    desc: '메일 목록/검색/본문, 폴더, 주소록, 캘린더 일정 조회',
  },
  {
    value: McpApiKeyScope.MCP_WRITE,
    label: '쓰기 (mcp:write)',
    desc: '읽음/별표/폴더 이동, 휴지통 이동, 임시저장, 일정·연락처 등록',
  },
];

export function McpApiKeySettingsTab() {
  const [apiKeys, setApiKeys] = useState<IntegrationApiKeyItem[]>([]);
  const [oauthConnections, setOauthConnections] = useState<
    Array<{
      clientId: string;
      clientName: string;
      scopes: string[];
      connectedAt?: string | null;
      lastUsedAt?: string | null;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // 발급 모달
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<McpApiKeyScope[]>([
    McpApiKeyScope.MCP_READ,
  ]);
  const [submitting, setSubmitting] = useState(false);

  // 1회 노출 비밀키 모달
  const [createdSecret, setCreatedSecret] = useState<CreateIntegrationApiKeyResponse | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [copiedSseConfig, setCopiedSseConfig] = useState(false);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const [data, conns] = await Promise.all([
        fetchApi<IntegrationApiKeyItem[]>('/auth/api-keys'),
        fetchApi<any[]>('/oauth/connections').catch(() => []),
      ]);
      setApiKeys(Array.isArray(data) ? data : []);
      setOauthConnections(Array.isArray(conns) ? conns : []);
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'API Key 목록을 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  const handleRevokeOAuthConnection = async (clientId: string, clientName: string) => {
    if (!confirm(`'${clientName}' 앱과의 OAuth 연결을 해제하시겠습니까?`)) return;
    try {
      await fetchApi(`/oauth/connections/${encodeURIComponent(clientId)}`, { method: 'DELETE' });
      setNotice({ type: 'success', text: `'${clientName}' 연결이 해제되었습니다.` });
      await loadKeys();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || '연결 해제에 실패했습니다.' });
    }
  };

  const filteredKeys = useMemo(() => {
    return apiKeys.filter((item) => {
      if (statusFilter === 'ACTIVE' && !item.isActive) return false;
      if (statusFilter === 'INACTIVE' && item.isActive) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchName = item.name.toLowerCase().includes(q);
        const matchPrefix = item.keyPrefix.toLowerCase().includes(q);
        const matchDesc = (item.description || '').toLowerCase().includes(q);
        if (!matchName && !matchPrefix && !matchDesc) return false;
      }
      return true;
    });
  }, [apiKeys, statusFilter, search]);

  const toggleScope = (scope: McpApiKeyScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setCreateError('API Key 명칭을 입력해 주세요.');
      return;
    }
    if (selectedScopes.length === 0) {
      setCreateError('최소 1개 이상의 권한 스코프를 선택해 주세요.');
      return;
    }

    setSubmitting(true);
    setCreateError(null);
    setNotice(null);
    try {
      const payload: CreateIntegrationApiKeyRequest = {
        name: name.trim(),
        description: description.trim() || undefined,
        scopes: selectedScopes,
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : undefined,
      };
      const res = await fetchApi<CreateIntegrationApiKeyResponse>('/auth/api-keys', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCreatedSecret(res);
      setCopiedSecret(false);
      setIsCreateOpen(false);
      setName('');
      setDescription('');
      setExpiresAt('');
      setSelectedScopes([McpApiKeyScope.MCP_READ]);
      await loadKeys();
    } catch (err: any) {
      setCreateError(err?.message || 'API Key 발급에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (item: IntegrationApiKeyItem) => {
    try {
      await fetchApi<IntegrationApiKeyItem>(`/auth/api-keys/${item.id}/toggle`, {
        method: 'PATCH',
      });
      setNotice({
        type: 'success',
        text: `'${item.name}' 키가 ${item.isActive ? '비활성화' : '활성화'}되었습니다.`,
      });
      await loadKeys();
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || '상태 변경에 실패했습니다.',
      });
    }
  };

  const handleDelete = async (item: IntegrationApiKeyItem) => {
    setConfirmDeleteId(null);
    try {
      await fetchApi(`/auth/api-keys/${item.id}`, { method: 'DELETE' });
      setNotice({ type: 'success', text: `'${item.name}' API Key가 폐기되었습니다.` });
      await loadKeys();
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'API Key 삭제에 실패했습니다.',
      });
    }
  };

  const apiOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://mail.example.com';
  const sseEndpointUrl = `${apiOrigin}/api/mcp/sse`;

  const sseConfigSnippet = useMemo(() => {
    const keyPlaceholder = createdSecret?.rawKey || '<발급받은_API_KEY>';
    return JSON.stringify(
      {
        mcpServers: {
          lemail: {
            serverUrl: sseEndpointUrl,
            headers: {
              'X-API-Key': keyPlaceholder,
            },
          },
        },
      },
      null,
      2,
    );
  }, [sseEndpointUrl, createdSecret]);

  const clientConfigSnippet = useMemo(() => {
    const keyPlaceholder = createdSecret?.rawKey || '<발급받은_API_KEY>';
    return JSON.stringify(
      {
        mcpServers: {
          lemail: {
            command: 'npx',
            args: ['-y', '@lineedge/lemail-mcp-server@latest'],
            env: {
              LEMAIL_API_URL: `${apiOrigin}/api`,
              LEMAIL_API_KEY: keyPlaceholder,
            },
          },
        },
      },
      null,
      2,
    );
  }, [apiOrigin, createdSecret]);

  const copyText = async (text: string, kind: 'secret' | 'config' | 'sseConfig') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'secret') setCopiedSecret(true);
      if (kind === 'config') setCopiedConfig(true);
      if (kind === 'sseConfig') setCopiedSseConfig(true);
      setTimeout(() => {
        if (kind === 'secret') setCopiedSecret(false);
        if (kind === 'config') setCopiedConfig(false);
        if (kind === 'sseConfig') setCopiedSseConfig(false);
      }, 2000);
    } catch {
      setNotice({ type: 'error', text: '클립보드 복사에 실패했습니다.' });
    }
  };

  const [showGuide, setShowGuide] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!isCreateOpen && !createdSecret) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isCreateOpen) {
          setIsCreateOpen(false);
          setCreateError(null);
        } else if (createdSecret && copiedSecret) {
          setCreatedSecret(null);
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isCreateOpen, createdSecret, copiedSecret]);

  return (
    <>
      <div className="space-y-6 rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs">
        {/* 상단 요약 및 발급 버튼 */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-black/[0.06] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0071e3]/10 text-[#0071e3]">
              <Key className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#1d1d1f]">MCP 연동 API Key 관리</h3>
              <p className="text-xs text-[#6e6e73]">
                Claude Desktop, Cursor 등 외부 AI 클라이언트에서 내 메일·주소록·캘린더에 안전하게 접근할 수 있는 개인용 API Key를 발급합니다.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadKeys}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#0071e3]' : ''}`} />
              <span>새로고침</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 text-xs font-semibold text-white shadow-xs hover:bg-[#0062c4] transition"
            >
              <Plus className="h-4 w-4" />
              <span>새 API Key 발급</span>
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
              notice.type === 'success'
                ? 'border-[#34c759]/30 bg-[#34c759]/10 text-[#248a3d]'
                : 'border-[#ff3b30]/25 bg-[#ff3b30]/[0.06] text-[#d70015]'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* 검색 및 필터 */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#86868b]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="키 명칭, 접두어(lem_...), 설명 검색"
              className="h-[38px] w-full rounded-lg border border-black/[0.1] bg-white pl-9 pr-3 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`h-8 rounded-lg px-3 text-xs font-semibold transition ${
                  statusFilter === st
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-white border border-black/[0.1] text-[#6e6e73] hover:bg-black/[0.03]'
                }`}
              >
                {st === 'ALL' ? '전체' : st === 'ACTIVE' ? '활성' : '비활성'}
              </button>
            ))}
          </div>
        </div>

        {/* API Key 목록 */}
        <div className="overflow-hidden rounded-xl border border-black/[0.08] bg-white">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#86868b]">API Key 목록을 불러오는 중...</div>
          ) : filteredKeys.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Key className="mx-auto h-8 w-8 text-[#d2d2d7]" />
              <p className="text-sm font-semibold text-[#1d1d1f]">발급된 API Key가 없습니다.</p>
              <p className="text-xs text-[#86868b]">우측 상단의 &lsquo;새 API Key 발급&rsquo; 버튼을 눌러 연동 키를 생성해 주세요.</p>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06]">
              {filteredKeys.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 hover:bg-black/[0.02] transition"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#1d1d1f]">{item.name}</span>
                      <code className="rounded bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-mono text-[#6e6e73]">
                        {item.keyPrefix}...
                      </code>
                      {item.isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#34c759]/12 px-2 py-0.5 text-[11px] font-semibold text-[#248a3d]">
                          <CheckCircle2 className="h-3 w-3" /> 활성
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#f5f5f7] px-2 py-0.5 text-[11px] font-semibold text-[#6e6e73]">
                          <XCircle className="h-3 w-3" /> 비활성
                        </span>
                      )}
                      {item.scopes.map((sc) => (
                        <span
                          key={sc}
                          className="inline-flex items-center gap-1 rounded-md bg-[#0071e3]/10 px-2 py-0.5 text-[11px] font-medium text-[#0071e3]"
                        >
                          <Shield className="h-3 w-3" />
                          {sc}
                        </span>
                      ))}
                    </div>
                    {item.description && (
                      <p className="text-xs text-[#6e6e73] truncate">{item.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#86868b] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        만료일: {item.expiresAt ? new Date(item.expiresAt).toLocaleDateString() : '무기한'}
                      </span>
                      <span>
                        마지막 사용:{' '}
                        {item.lastUsedAt
                          ? new Date(item.lastUsedAt).toLocaleString()
                          : '사용 이력 없음'}
                      </span>
                      <span>생성일: {new Date(item.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(item)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] transition"
                      title={item.isActive ? '비활성화' : '활성화'}
                    >
                      <Power className="h-3.5 w-3.5" />
                      <span>{item.isActive ? '비활성화' : '활성화'}</span>
                    </button>
                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center gap-1 rounded-lg border border-[#ff3b30]/25 bg-[#ff3b30]/[0.06] px-2 py-1 text-xs">
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="rounded bg-[#ff3b30] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#d70015] transition"
                        >
                          폐기 확인
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#6e6e73] hover:bg-black/[0.05] transition"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#ff3b30]/25 bg-[#ff3b30]/[0.06] px-2.5 text-xs font-semibold text-[#ff3b30] hover:bg-[#ff3b30]/12 transition"
                        title="영구 폐기"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>폐기</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 점진적 공개: MCP 지원 기능 및 클라이언트 연동 가이드 */}
        <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            aria-expanded={showGuide}
            className="w-full flex items-center justify-between px-4 py-3 text-left text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] transition"
          >
            <span className="inline-flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#0071e3]" />
              <span>MCP 연동 가이드 및 지원 기능 보기</span>
            </span>
            <span className="text-[11px] font-medium text-[#0071e3]">
              {showGuide ? '접기' : '펼치기'}
            </span>
          </button>

          {showGuide && (
            <div className="border-t border-black/[0.06] bg-white p-5 space-y-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#0071e3]" />
                  <h4 className="text-xs font-bold text-[#1d1d1f]">MCP 지원 기능 요약</h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg bg-[#f5f5f7] p-3.5 space-y-1.5">
                    <div className="font-bold text-[#1d1d1f]">읽기 기능 (mcp:read)</div>
                    <ul className="space-y-1 text-[#6e6e73] list-disc list-inside">
                      <li>메일함(폴더) 목록·미읽음 현황 및 사서함 용량 조회</li>
                      <li>메일 목록 조회, 키워드 검색, 정제된 본문·첨부 메타데이터 확인</li>
                      <li>개인 주소록 및 사내 임직원 조직도 검색</li>
                      <li>내 캘린더·공유 캘린더 및 일정 조회</li>
                    </ul>
                  </div>
                  <div className="rounded-lg bg-[#f5f5f7] p-3.5 space-y-1.5">
                    <div className="font-bold text-[#1d1d1f]">쓰기 기능 (mcp:write)</div>
                    <ul className="space-y-1 text-[#6e6e73] list-disc list-inside">
                      <li>메일 읽음/별표 전환, 폴더 이동, 휴지통 이동(영구 삭제 불가), 스팸 신고</li>
                      <li>임시보관함 초안 저장(create_draft) 및 정책 허용 시 발송(send_mail)</li>
                      <li>사용자 정의 메일함 생성 및 개인 주소록 연락처 등록</li>
                      <li>캘린더 새 일정 등록 및 기존 일정 수정</li>
                    </ul>
                  </div>
                </div>
                <p className="text-[11px] text-[#6e6e73]">
                  기본 제공 프롬프트: <code className="rounded bg-[#f5f5f7] px-1.5 py-0.5">daily_mail_briefing</code>(오늘의 메일·일정 브리핑),{' '}
                  <code className="rounded bg-[#f5f5f7] px-1.5 py-0.5">reply_mail_draft</code>(메일 회신 초안 작성)
                </p>
              </div>

              <div className="border-t border-black/[0.06] pt-4 space-y-4">
                <div>
                  <h4 className="text-xs font-bold text-[#1d1d1f]">MCP 클라이언트 연동 설정</h4>
                  <p className="text-[11px] text-[#6e6e73] mt-0.5">
                    사용 중인 AI 클라이언트에 따라 <strong>원격 MCP 서버 직접 연결</strong> 또는 <strong>로컬 stdio 브릿지 연결</strong> 중 한 가지를 선택해 설정하세요.
                  </p>
                </div>

                {/* 방식 1: 원격 MCP 서버 직접 연결 */}
                <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#1d1d1f]">
                        방식 1. 원격 MCP 서버 직접 연결 <span className="font-normal text-[#6e6e73]">(별도 패키지 설치 불필요)</span>
                      </div>
                      <p className="text-[11px] text-[#6e6e73] mt-0.5">
                        Antigravity, Cursor, Gemini 등 원격 HTTP/SSE URL을 지원하는 클라이언트에서 사용합니다.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(sseConfigSnippet, 'sseConfig')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03]"
                    >
                      {copiedSseConfig ? <Check className="h-3.5 w-3.5 text-[#248a3d]" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedSseConfig ? '복사됨' : '원격 SSE JSON 복사'}</span>
                    </button>
                  </div>

                  <div className="text-xs text-[#6e6e73] space-y-1.5">
                    <p>
                      <strong className="text-[#1d1d1f]">• Streamable HTTP (OAuth 2.1):</strong>{' '}
                      <code className="rounded bg-white px-1.5 py-0.5 border border-black/[0.06]">
                        {`${apiOrigin}/api/mcp`}
                      </code>
                    </p>
                    <p className="rounded-lg bg-[#0071e3]/[0.06] border border-[#0071e3]/15 px-2.5 py-1.5 text-[11px] text-[#005bb5]">
                      <strong>권장:</strong> Gemini 연동은 앱 대신 <strong>웹 브라우저(gemini.google.com)</strong>에서 먼저 진행하는 것을 추천합니다. 브라우저에서 한 번 연결하면 동일 Google 계정의 Gemini 앱에도 자동 동기화됩니다.
                    </p>
                    <p>
                      <strong className="text-[#1d1d1f]">• 원격 SSE (API Key 인증):</strong>{' '}
                      <code className="rounded bg-white px-1.5 py-0.5 border border-black/[0.06]">
                        {sseEndpointUrl}
                      </code>{' '}
                      (헤더{' '}
                      <code className="rounded bg-white px-1.5 py-0.5 border border-black/[0.06]">
                        X-API-Key
                      </code>{' '}
                      또는{' '}
                      <code className="rounded bg-white px-1.5 py-0.5 border border-black/[0.06]">
                        Authorization: Bearer
                      </code>
                      )
                    </p>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-[#1d1d1f] p-3 text-[11px] font-mono text-[#f5f5f7]">
                    {sseConfigSnippet}
                  </pre>
                </div>

                {/* 방식 2: 로컬 stdio 브릿지 연결 */}
                <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#1d1d1f]">
                        방식 2. 로컬 stdio 브릿지 연결 <span className="font-normal text-[#6e6e73]">(npx @lineedge/lemail-mcp-server)</span>
                      </div>
                      <p className="text-[11px] text-[#6e6e73] mt-0.5">
                        Claude Desktop 등 로컬 stdio 실행만 지원하는 클라이언트에서 사용합니다. (Node.js 필요)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(clientConfigSnippet, 'config')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03]"
                    >
                      {copiedConfig ? <Check className="h-3.5 w-3.5 text-[#248a3d]" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedConfig ? '복사됨' : 'stdio JSON 복사'}</span>
                    </button>
                  </div>

                  <div className="text-xs text-[#6e6e73] space-y-1.5">
                    <p>
                      <strong className="text-[#1d1d1f]">• REST API 기본 경로 (LEMAIL_API_URL):</strong>{' '}
                      <code className="rounded bg-white px-1.5 py-0.5 border border-black/[0.06]">
                        {`${apiOrigin}/api`}
                      </code>
                    </p>
                    <p className="rounded-lg bg-amber-50 border border-amber-200/80 px-2.5 py-1.5 text-[11px] text-amber-800">
                      <strong>주의:</strong> <code className="font-mono">LEMAIL_API_URL</code>에는 <code className="font-mono">/api/mcp/sse</code>가 아닌{' '}
                      <strong><code className="font-mono">{`${apiOrigin}/api`}</code></strong>를 입력해야 합니다. 브릿지가 내부적으로 REST API(<code className="font-mono">/api/auth/exchange-api-key</code> 등)를 호출해 동작합니다.
                    </p>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-[#1d1d1f] p-3 text-[11px] font-mono text-[#f5f5f7]">
                    {clientConfigSnippet}
                  </pre>
                </div>
              </div>

              <div className="border-t border-black/[0.06] pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-[#1d1d1f]">연결된 AI 에이전트 / OAuth 앱 (Gemini 등)</h4>
                    <p className="text-[11px] text-[#6e6e73] mt-0.5">
                      OAuth 2.1로 연결된 외부 에이전트의 접근 권한을 확인하고 언제든 해제할 수 있습니다.
                    </p>
                  </div>
                </div>
                {oauthConnections.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-black/[0.1] bg-[#f5f5f7]/40 px-3 py-3 text-xs text-[#86868b]">
                    현재 OAuth 2.1로 연결된 외부 AI 앱이 없습니다.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {oauthConnections.map((conn) => (
                      <div
                        key={conn.clientId}
                        className="flex items-center justify-between gap-3 rounded-lg border border-black/[0.08] bg-white px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#1d1d1f] truncate">{conn.clientName}</div>
                          <div className="text-[11px] text-[#6e6e73] font-mono truncate">
                            스코프: {(conn.scopes || []).join(', ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRevokeOAuthConnection(conn.clientId, conn.clientName)}
                          className="shrink-0 rounded-lg border border-[#ff3b30]/25 bg-[#ff3b30]/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-[#d70015] hover:bg-[#ff3b30]/15 transition"
                        >
                          연결 해제
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-black/[0.06] pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#1d1d1f]">Antigravity / AI 에이전트 Desk 스킬 다운로드</h4>
                    <p className="text-[11px] text-[#6e6e73] mt-0.5">
                      다운로드한 <code className="rounded bg-[#f5f5f7] px-1 py-0.5">SKILL.md</code>를 워크스페이스 <code className="rounded bg-[#f5f5f7] px-1 py-0.5">.agent/skills/&lt;스킬명&gt;/SKILL.md</code> 또는 글로벌 <code className="rounded bg-[#f5f5f7] px-1 py-0.5">~/.gemini/config/skills/&lt;스킬명&gt;/SKILL.md</code>에 배치하세요.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  {[
                    {
                      id: 'desk-product-dev',
                      title: '제품 개발 자동화',
                      desc: '기획·설계 등록 및 구현대기 순차 구현',
                    },
                    {
                      id: 'desk-ops-project',
                      title: '일반 프로젝트 운영',
                      desc: 'WBS 등록 및 초안대기 순차 작성',
                    },
                    {
                      id: 'desk-ops-meeting',
                      title: '회의록·팔로업 자동화',
                      desc: '회의록 분석 등록 및 후속대기 메일 초안',
                    },
                  ].map((skill) => (
                    <a
                      key={skill.id}
                      href={`${apiOrigin}/api/mcp/skills/${skill.id}`}
                      download={`${skill.id}-SKILL.md`}
                      className="group flex items-center justify-between gap-2 rounded-lg border border-black/[0.08] bg-[#f5f5f7]/70 p-3 hover:border-[#0071e3]/40 hover:bg-[#0071e3]/[0.04] transition"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#1d1d1f] truncate">{skill.title}</div>
                        <div className="text-[11px] text-[#6e6e73] truncate">{skill.desc}</div>
                        <div className="text-[10px] font-mono text-[#0071e3] mt-0.5">{skill.id}</div>
                      </div>
                      <Download className="h-4 w-4 shrink-0 text-[#0071e3] group-hover:translate-y-0.5 transition-transform" />
                    </a>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 발급 모달 */}
      {isCreateOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="새 MCP API Key 발급"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsCreateOpen(false);
              setCreateError(null);
            }
          }}
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-lg max-h-[90vh] flex-col rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7]">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
                  <Layers className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[14px] font-semibold text-[#1d1d1f]">새 MCP API Key 발급</h4>
                  <p className="text-[11px] text-[#86868b]">외부 AI 도구 연동에 사용할 키를 생성합니다.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCreateOpen(false);
                  setCreateError(null);
                }}
                className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                aria-label="닫기"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {createError && (
                <div className="flex items-center gap-2 rounded-xl border border-[#ff3b30]/20 bg-[#ff3b30]/10 px-3.5 py-2.5 text-xs font-medium text-[#ff3b30]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="relative z-10 rounded-2xl bg-white border border-black/[0.08]">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
                  기본 정보
                </div>
                <div className="divide-y divide-black/[0.05] text-[13px]">
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-20 shrink-0">
                      명칭 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="예: 업무용 Claude Desktop"
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                      required
                    />
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-20 shrink-0">설명</label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="용도 또는 사용 기기 메모 (선택)"
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                    />
                  </div>

                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-20 shrink-0">만료일</label>
                    <div className="flex-1 min-w-0">
                      <DatePicker
                        value={expiresAt}
                        onChange={setExpiresAt}
                        minDate={new Date()}
                        allowClear
                        placeholder="연도-월-일 (미지정 시 무기한)"
                        className="w-full"
                        inputClassName="h-[34px] text-[13px]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
                  허용 권한 스코프 <span className="text-[#ff3b30]">*</span>
                </div>
                <div className="divide-y divide-black/[0.05]">
                  {SCOPE_OPTIONS.map((opt) => (
                    <label
                      key={opt.value}
                      className="flex items-start gap-2.5 px-4 py-2.5 cursor-pointer hover:bg-black/[0.02] transition"
                    >
                      <input
                        type="checkbox"
                        checked={selectedScopes.includes(opt.value)}
                        onChange={() => toggleScope(opt.value)}
                        className="mt-0.5 rounded border-black/20 accent-[#0071e3]"
                      />
                      <div className="text-xs">
                        <div className="font-semibold text-[#1d1d1f]">{opt.label}</div>
                        <div className="text-[#86868b]">{opt.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 px-6 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-50"
              >
                {submitting ? '발급 중...' : '발급하기'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 1회 노출 비밀키 확인 모달 (복사 전 배경 클릭/Esc 닫기 차단) */}
      {createdSecret && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="API Key가 발급되었습니다"
          onClick={(e) => {
            if (e.target === e.currentTarget && copiedSecret) {
              setCreatedSecret(null);
            }
          }}
          className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-2.5 border-b border-black/[0.08] px-5 py-3.5 bg-[#f5f5f7]">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#34c759]/12 text-[#248a3d]">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-[14px] font-semibold text-[#1d1d1f]">API Key가 발급되었습니다</h4>
                <p className="text-[11px] text-[#86868b]">발급된 키는 1회만 표시됩니다.</p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-[#d70015] font-medium bg-[#ff3b30]/[0.06] border border-[#ff3b30]/20 rounded-xl p-3">
                보안을 위해 전체 API Key는 이 창을 닫으면 다시 확인할 수 없습니다. 반드시 안전한 곳에 복사해 보관하세요.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={createdSecret.rawKey}
                  className="h-[38px] flex-1 rounded-lg border border-black/[0.12] bg-[#f5f5f7] px-3 text-xs font-mono text-[#1d1d1f]"
                />
                <button
                  type="button"
                  onClick={() => copyText(createdSecret.rawKey, 'secret')}
                  className="inline-flex h-[38px] items-center gap-1 rounded-lg bg-[#1d1d1f] px-3.5 text-xs font-semibold text-white hover:bg-black transition"
                >
                  {copiedSecret ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedSecret ? '복사 완료' : '복사'}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end px-6 py-3.5 bg-[#f5f5f7]/70 border-t border-black/[0.08]">
              <button
                type="button"
                onClick={() => setCreatedSecret(null)}
                className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98]"
              >
                확인 완료
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
