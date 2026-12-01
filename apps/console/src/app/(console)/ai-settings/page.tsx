'use client';

import React, { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { AiProvider } from '@lemail/shared-types';
import { PageHeader, ToggleSwitch } from '@/components/common';
import { RefreshCw, Save, Sparkles, Info, AlertTriangle } from 'lucide-react';

interface SettingMetadata {
  description: string;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  isEncrypted: boolean;
  isSecret: boolean;
}

interface AiSettingsResponse {
  step: number;
  category: string;
  categoryLabel: string;
  settings: Record<string, any>;
  metadata: Record<string, SettingMetadata>;
}

const AI_FIELD_HELP: Record<
  string,
  {
    title: string;
    desc: string;
    recommended: string;
    tip?: string;
  }
> = {
  AI_PERSONAL_EXTERNAL_ENABLED: {
    title: '개인용 외부 AI 사용 허용',
    desc: '사용자가 환경설정에서 본인의 외부 AI API Key(OpenAI, Gemini, Anthropic 등)를 등록해 메일·주소록·일정에서 AI 보조 기능을 사용할 수 있도록 허용합니다.',
    recommended: 'false (사내 보안 정책 검토 후 활성화 권장)',
    tip: '저장 즉시 런타임에 반영되며 비활성화 시 모든 사용자 AI 메뉴와 API가 차단됩니다.',
  },
  AI_IMAGE_ANALYSIS_ENABLED: {
    title: '본문 이미지 외부 AI 해석(Vision) 허용',
    desc: '메일 본문에 포함된 인라인 이미지(cid, Base64)를 외부 AI로 전송해 내용 요약, OCR 텍스트 추출, 명함 인식을 수행하도록 허용합니다.',
    recommended: 'false (이미지 내 민감 문서 유출 우려 시 비활성화 유지)',
  },
  AI_ALLOWED_PROVIDERS: {
    title: '허용할 외부 AI 제공자',
    desc: '사용자가 선택할 수 있는 외부 AI 서비스 제공자 목록입니다. 사내 승인된 제공자만 허용할 수 있습니다.',
    recommended: '["OPENAI","GEMINI","ANTHROPIC","CUSTOM"]',
  },
  AI_MAX_CONTEXT_CHARS: {
    title: '외부 AI 전송 최대 본문 글자 수',
    desc: '메일 본문이나 서명을 외부 AI로 전송할 때 잘라내는 최대 문자 수입니다. 과도한 토큰 소모 및 대용량 데이터 유출을 방지합니다.',
    recommended: '15000 (약 1.5만 자)',
  },
  MCP_SERVER_ENABLED: {
    title: '원격 MCP(Model Context Protocol) 서버 허용',
    desc: '사용자가 개인 API Key를 발급하여 Claude Desktop, Cursor, 사내 AI 에이전트 등과 LEMail을 MCP 표준 프로토콜로 연동할 수 있도록 허용합니다.',
    recommended: 'true',
  },
  MCP_ALLOW_DIRECT_SEND: {
    title: 'MCP 에이전트 메일 직접 발송 허용',
    desc: 'AI 에이전트가 send_mail 도구를 통해 사용자 확인 없이 메일을 즉시 발송할 수 있도록 허용합니다. false로 두면 임시보관함 저장(create_draft)만 허용됩니다.',
    recommended: 'false (보안상 임시저장 후 웹메일에서 직접 발송 권장)',
  },
};

const ALL_AI_PROVIDERS: { id: AiProvider; label: string }[] = [
  { id: AiProvider.OPENAI, label: 'OpenAI (GPT)' },
  { id: AiProvider.GEMINI, label: 'Google Gemini' },
  { id: AiProvider.ANTHROPIC, label: 'Anthropic Claude' },
  { id: AiProvider.CUSTOM, label: '사내 로컬 LLM (Ollama/vLLM 등)' },
];

export default function ConsoleAiSettingsPage() {
  const [data, setData] = useState<AiSettingsResponse | null>(null);
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetchApi<AiSettingsResponse>('/admin/ai-settings');
      setData(res);
      setFormValues(res.settings || {});
    } catch (err: any) {
      alert(`AI 지원 설정을 불러오지 못했습니다: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await fetchApi('/admin/ai-settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: formValues }),
      });
      alert('AI 지원 정책이 성공적으로 저장되었습니다.');
      await loadData();
    } catch (err: any) {
      alert(`설정 저장 실패: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleProvider = (provider: AiProvider) => {
    const current: string[] = Array.isArray(formValues.AI_ALLOWED_PROVIDERS)
      ? formValues.AI_ALLOWED_PROVIDERS
      : [];
    const next = current.includes(provider)
      ? current.filter((p) => p !== provider)
      : [...current, provider];
    setFormValues((prev) => ({ ...prev, AI_ALLOWED_PROVIDERS: next }));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI 지원"
        subtitle="소속 조직 사용자의 개인 외부 AI(OpenAI, Gemini, Claude 등) 및 원격 MCP 연동 정책을 제어합니다."
        icon={<Sparkles className="h-6 w-6 text-[#0071e3]" />}
        action={
          <button onClick={loadData} disabled={loading} className="btn btn-secondary gap-1.5">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
        }
      />

      {loading ? (
        <div className="flex h-64 items-center justify-center rounded-xl border border-black/[0.08] bg-white text-sm text-[#86868b]">
          AI 정책 설정을 불러오는 중입니다...
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="rounded-xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-5">
            {Object.keys(formValues).length === 0 ? (
              <div className="text-sm text-[#86868b]">표시할 AI 설정 항목이 없습니다.</div>
            ) : (
              Object.keys(formValues).map((key) => {
                const val = formValues[key];
                const meta = data?.metadata?.[key];
                const help = AI_FIELD_HELP[key];

                return (
                  <div
                    key={key}
                    className="grid grid-cols-1 gap-3 border-b border-black/[0.06] pb-5 last:border-b-0 last:pb-0 lg:grid-cols-12"
                  >
                    <div className="lg:col-span-6 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#1d1d1f]">
                          {help?.title || key}
                        </span>
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-[#6e6e73]">
                          {key}
                        </code>
                      </div>
                      <p className="text-xs leading-relaxed text-[#6e6e73]">
                        {help?.desc || meta?.description || ''}
                      </p>
                      {help?.recommended && (
                        <div className="flex items-center gap-1 text-[11px] text-[#0071e3]">
                          <Info className="h-3.5 w-3.5 shrink-0" />
                          <span>권장값: {help.recommended}</span>
                        </div>
                      )}
                      {help?.tip && (
                        <div className="flex items-center gap-1 text-[11px] text-amber-600">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{help.tip}</span>
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-6 flex items-center justify-end">
                      {key === 'AI_ALLOWED_PROVIDERS' ? (
                        <div className="flex flex-wrap justify-end gap-2">
                          {ALL_AI_PROVIDERS.map((prov) => {
                            const checked = Array.isArray(val) && val.includes(prov.id);
                            return (
                              <button
                                key={prov.id}
                                type="button"
                                onClick={() => toggleProvider(prov.id)}
                                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                                  checked
                                    ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
                                    : 'border-slate-200 bg-white text-[#6e6e73] hover:bg-slate-50'
                                }`}
                              >
                                {prov.label}
                              </button>
                            );
                          })}
                        </div>
                      ) : meta?.valueType === 'boolean' || typeof val === 'boolean' ? (
                        <ToggleSwitch
                          checked={Boolean(val)}
                          onChange={(checked) =>
                            setFormValues((prev) => ({ ...prev, [key]: checked }))
                          }
                          label={val ? '허용 (Enabled)' : '차단 (Disabled)'}
                        />
                      ) : (
                        <input
                          type={meta?.valueType === 'number' ? 'number' : 'text'}
                          value={val ?? ''}
                          onChange={(e) =>
                            setFormValues((prev) => ({
                              ...prev,
                              [key]:
                                meta?.valueType === 'number'
                                  ? Number(e.target.value)
                                  : e.target.value,
                            }))
                          }
                          className="form-input w-full max-w-xs text-right"
                        />
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="btn btn-primary gap-2 px-5 py-2.5">
              <Save className="h-4 w-4" />
              <span>{saving ? '저장 중...' : 'AI 정책 저장'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
