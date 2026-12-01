'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  Save,
  Send,
  Server,
  ShieldCheck,
  Wifi,
  XCircle,
} from 'lucide-react';

interface SettingMetadata {
  description: string | null;
  valueType: 'string' | 'number' | 'boolean' | 'json';
  isEncrypted: boolean;
  isSecret: boolean;
  restartRequired: string;
  targetModule: string;
}

interface StepResponse {
  step: number;
  category: string;
  categoryLabel: string;
  settings: Record<string, any>;
  metadata: Record<string, SettingMetadata>;
}

type PlatformTabKey = 'server' | 'inbound' | 'outbound' | 'auth' | 'infra' | 'password';

interface AdminProfile {
  id: string;
  email: string;
  name: string;
  role: string;
}

const TABS: Array<{
  key: PlatformTabKey;
  step: number;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  summary: string;
}> = [
  {
    key: 'server',
    step: 1,
    label: '기본 서버',
    icon: Server,
    summary: 'API 서버 포트, 동시성 스레드 풀, 디스크 스풀 및 메일 아카이브 경로를 설정합니다.',
  },
  {
    key: 'inbound',
    step: 2,
    label: '메일 수신 (SMTP)',
    icon: Mail,
    summary: 'ESMTP 수신 리스닝 포트, 동시 접속 제한, 역방향 프록시 및 사서함 캐시 유효 시간을 제어합니다.',
  },
  {
    key: 'outbound',
    step: 3,
    label: '발송 & 릴레이',
    icon: Send,
    summary: '자체 Haraka MTA 발송 및 상위 스마트호스트(Google Workspace, SES, 사내 릴레이)를 설정합니다.',
  },
  {
    key: 'auth',
    step: 4,
    label: '보안 & JWT 인증',
    icon: ShieldCheck,
    summary: 'JWT 액세스 토큰 서명 키, 토큰 유효 기간 및 기본 시스템 관리자 계정 정보를 관리합니다.',
  },
  {
    key: 'infra',
    step: 5,
    label: '인프라 (DB & Redis)',
    icon: Database,
    summary: 'MySQL 데이터베이스 및 작업 큐, IMAP 실시간 Push에 사용되는 Redis 연결을 설정합니다.',
  },
  {
    key: 'password',
    step: 0,
    label: '관리자 암호 변경',
    icon: KeyRound,
    summary: '현재 로그인한 플랫폼 관리자(PLATFORM_ADMIN) 계정의 로그인 비밀번호를 변경합니다.',
  },
];

const FIELD_HELP: Record<string, { title: string; desc: string; recommended: string; tip?: string }> = {
  PORT: {
    title: 'API 서버 HTTP 리스닝 포트',
    desc: 'LEMail 코어 백엔드 REST API 서버가 수신 대기할 HTTP 네트워크 포트입니다.',
    recommended: '9200 (기본값)',
    tip: '포트 변경 시 API 서버 전체 재기동이 필요합니다.',
  },
  WORKER_CONCURRENCY: {
    title: 'MIME 파싱 백그라운드 작업자 수',
    desc: '수신된 원시 EML 메일 및 대용량 첨부파일을 병렬 파싱하는 작업자 동시 실행 개수입니다.',
    recommended: '4 ~ 8',
  },
  MAIL_SPOOL_DIR: {
    title: '수신 원시 EML 임시 스풀 경로',
    desc: '인바운드 SMTP로 수신된 메일 스트림이 즉시 기록되는 디스크 스풀 경로입니다.',
    recommended: './mail-spool',
  },
  MAIL_ARCHIVE_DIR: {
    title: '영구 메일 아카이브 저장 경로',
    desc: '원본 메일(.eml)이 영구 보존되는 아카이브 스토리지 경로입니다.',
    recommended: './mail-archive',
  },
  MAIL_SPOOL_CLEANUP: {
    title: '스풀 원본 즉시 자동 정리',
    desc: '메일 파싱 완료 직후 임시 스풀 파일을 즉시 삭제할지 여부입니다.',
    recommended: 'false',
  },
  SMTP_PORT: {
    title: 'ESMTP 수신 리스닝 포트',
    desc: '외부 메일 서버 및 내부 클라이언트로부터 메일을 수신하는 ESMTP 서버 포트입니다.',
    recommended: '2525 또는 25',
  },
  SMTP_MAX_CLIENTS: {
    title: '최대 동시 접속 SMTP 클라이언트 수',
    desc: '동시에 허용할 SMTP 인바운드 TCP 세션의 최대 연결 수입니다.',
    recommended: '100 ~ 500',
  },
  SMTP_USE_PROXY: {
    title: 'HAProxy / PROXY 프로토콜 지원',
    desc: 'L4 로드밸런서 뒤에서 실제 클라이언트 IP를 확인하기 위해 PROXY 프로토콜을 활성화합니다.',
    recommended: 'false',
  },
  MAILBOX_CACHE_TTL: {
    title: '사서함 존재 여부 캐시 유효 시간 (초)',
    desc: 'Redis에 캐싱하는 사서함 존재 여부의 유효 기간(초)입니다.',
    recommended: '60 ~ 300',
  },
  HARAKA_ENABLED: {
    title: 'Haraka Direct MX 아웃바운드 발송 활성화',
    desc: 'Haraka MTA 엔진을 통해 수신자 도메인의 DNS MX 레코드로 직접 발송합니다.',
    recommended: 'true',
  },
  HARAKA_HOST: {
    title: 'Haraka MTA 호스트 주소',
    desc: 'Haraka MTA 서비스의 바인딩 IP 주소입니다.',
    recommended: '127.0.0.1',
  },
  HARAKA_PORT: {
    title: 'Haraka MTA 포트 번호',
    desc: 'Haraka MTA 서비스가 수신 대기하는 포트 번호입니다.',
    recommended: '2526',
  },
  SMTP_RELAY_ENABLED: {
    title: '외부 스마트호스트 SMTP 릴레이 활성화',
    desc: 'AWS SES, Google Workspace 등 상위 릴레이 서버를 경유하여 메일을 발송합니다.',
    recommended: 'false (직접 발송 시) 또는 true (릴레이 사용 시)',
  },
  SMTP_RELAY_HOST: {
    title: 'SMTP 릴레이 호스트',
    desc: '상위 릴레이 메일 서버 주소입니다.',
    recommended: 'email-smtp.ap-northeast-2.amazonaws.com 등',
  },
  SMTP_RELAY_PORT: {
    title: 'SMTP 릴레이 포트',
    desc: '상위 릴레이 서버 포트 번호입니다.',
    recommended: '587 또는 465',
  },
  SMTP_RELAY_SECURE: {
    title: 'SSL/TLS 암호화 강제 여부',
    desc: '465 포트는 true, 587(STARTTLS)은 false로 설정합니다.',
    recommended: 'false',
  },
  SMTP_RELAY_USER: {
    title: '릴레이 인증 계정',
    desc: '상위 릴레이 서버 인증 아이디입니다.',
    recommended: 'SMTP 사용자명',
  },
  SMTP_RELAY_PASS: {
    title: '릴레이 인증 비밀번호',
    desc: 'AES-256-GCM 암호화되어 보관됩니다.',
    recommended: '변경 시에만 입력',
  },
  JWT_SECRET: {
    title: 'JWT 토큰 서명 시크릿 키',
    desc: '로그인 세션 토큰의 전자 서명에 사용되는 암호화 키입니다.',
    recommended: '32자 이상 무작위 문자열',
    tip: '변경 시 전체 사용자 재로그인이 필요합니다.',
  },
  JWT_EXPIRES_IN: {
    title: 'JWT 액세스 토큰 유효 기간',
    desc: '로그인 후 발급되는 토큰의 유효 기간입니다.',
    recommended: '1d',
  },
  DB_HOST: { title: 'MySQL 호스트', desc: '공유 MySQL 서버 호스트입니다.', recommended: '127.0.0.1' },
  DB_PORT: { title: 'MySQL 포트', desc: 'MySQL 포트 번호입니다.', recommended: '3306 또는 3300' },
  DB_USERNAME: { title: 'MySQL 사용자 이름', desc: 'DB 접속 계정명입니다.', recommended: 'lemail' },
  DB_PASSWORD: { title: 'MySQL 비밀번호', desc: 'AES-256-GCM으로 암호화 보관됩니다.', recommended: '변경 시에만 입력' },
  DB_DATABASE: { title: 'MySQL 데이터베이스명', desc: '스키마 이름입니다.', recommended: 'lemaildb' },
  DB_POOL_SIZE: { title: 'DB 커넥션 풀 크기', desc: '최대 커넥션 풀 크기입니다.', recommended: '20 ~ 50' },
  REDIS_HOST: { title: 'Redis 호스트', desc: 'Redis 서버 주소입니다.', recommended: '127.0.0.1' },
  REDIS_PORT: { title: 'Redis 포트', desc: 'Redis 포트 번호입니다.', recommended: '6379' },
  REDIS_PASSWORD: { title: 'Redis 비밀번호', desc: 'Redis 인증 비밀번호입니다.', recommended: '없으면 비움' },
};

export default function PlatformSettingsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<PlatformTabKey>('server');
  const [tabData, setTabData] = useState<StepResponse | null>(null);
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState<Record<string, boolean>>({});
  const [modulesStatus, setModulesStatus] = useState<any>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // 플랫폼 관리자 암호 변경 상태
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeTabMeta = TABS.find((t) => t.key === activeTab) || TABS[0];

  const loadProfile = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/profile');
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      if (res.ok) {
        setAdminProfile(await res.json());
      }
    } catch {
      // ignore
    }
  }, [router]);

  const loadStep = useCallback(
    async (step: number) => {
      setLoading(true);
      setTestResult(null);
      try {
        const res = await fetch(`/api/platform/settings/step/${step}`);
        if (res.status === 401 || res.status === 403) {
          router.push('/login');
          return;
        }
        const json: StepResponse = await res.json();
        setTabData(json);
        setFormValues(json.settings || {});
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    },
    [router],
  );

  const loadModulesStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/platform/settings/modules-status');
      if (res.ok) setModulesStatus(await res.json());
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'password') {
      setLoading(false);
      setTestResult(null);
      if (!adminProfile) {
        loadProfile();
      }
      return;
    }
    loadStep(activeTabMeta.step);
    if (activeTab === 'server') {
      loadModulesStatus();
    }
  }, [activeTab, activeTabMeta.step, adminProfile, loadProfile, loadStep, loadModulesStatus]);

  const calculateStrength = (pass: string) => {
    if (!pass) return { score: 0, label: '', color: 'bg-slate-200' };
    let score = 0;
    if (pass.length >= 8) score += 1;
    if (pass.length >= 12) score += 1;
    if (/[A-Za-z]/.test(pass) && /[0-9]/.test(pass)) score += 1;
    if (/[^A-Za-z0-9]/.test(pass)) score += 1;

    if (score <= 1) return { score: 1, label: '위험 (취약)', color: 'bg-rose-500' };
    if (score <= 2) return { score: 2, label: '보통', color: 'bg-amber-500' };
    if (score === 3) return { score: 3, label: '적정', color: 'bg-sky-500' };
    return { score: 4, label: '매우 안전', color: 'bg-emerald-500' };
  };

  const pwStrength = calculateStrength(newPassword);
  const isPwMatch = Boolean(newPassword && confirmPassword && newPassword === confirmPassword);
  const isPwMismatch = Boolean(confirmPassword && newPassword !== confirmPassword);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage(null);

    if (!currentPassword) {
      setPwMessage({ type: 'error', text: '현재 비밀번호를 입력해 주세요.' });
      return;
    }
    if (!newPassword) {
      setPwMessage({ type: 'error', text: '새 비밀번호를 입력해 주세요.' });
      return;
    }
    if (newPassword.length < 8) {
      setPwMessage({ type: 'error', text: '새 비밀번호는 최소 8자 이상이어야 합니다.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMessage({ type: 'error', text: '새 비밀번호와 비밀번호 확인이 일치하지 않습니다.' });
      return;
    }
    if (currentPassword === newPassword) {
      setPwMessage({ type: 'error', text: '새 비밀번호는 현재 비밀번호와 다르게 입력해 주세요.' });
      return;
    }

    setPwSaving(true);
    try {
      const res = await fetch('/api/users/me/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPwMessage({
          type: 'error',
          text: json?.message || '비밀번호 변경에 실패했습니다.',
        });
        return;
      }
      setPwMessage({
        type: 'success',
        text: json?.message || '비밀번호가 성공적으로 변경되었습니다.',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      setPwMessage({
        type: 'error',
        text: '네트워크 연결 오류가 발생했습니다.',
      });
    } finally {
      setPwSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/platform/settings/step/${activeTabMeta.step}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: formValues }),
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json?.message || '설정 저장에 실패했습니다.');
        return;
      }
      alert(
        json.restartRequired
          ? `설정이 저장되었습니다. 반영 대상 모듈: ${(json.targetModules || []).join(', ')}`
          : '설정이 성공적으로 저장되었습니다.',
      );
      await loadStep(activeTabMeta.step);
    } finally {
      setSaving(false);
    }
  };

  const handleRevealSecret = async (key: string) => {
    if (showPassword[key]) {
      setShowPassword((p) => ({ ...p, [key]: false }));
      return;
    }
    const res = await fetch('/api/platform/settings/reveal-secret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    if (res.ok) {
      const json = await res.json();
      setFormValues((prev) => ({ ...prev, [key]: json.value ?? '' }));
      setShowPassword((p) => ({ ...p, [key]: true }));
    }
  };

  const handleTestRelay = async () => {
    const res = await fetch('/api/platform/settings/test-relay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: formValues.SMTP_RELAY_HOST,
        port: Number(formValues.SMTP_RELAY_PORT || 587),
        user: formValues.SMTP_RELAY_USER,
        pass: formValues.SMTP_RELAY_PASS,
      }),
    });
    if (res.ok) setTestResult(await res.json());
  };

  const handleTestRedis = async () => {
    const res = await fetch('/api/platform/settings/test-redis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: formValues.REDIS_HOST,
        port: Number(formValues.REDIS_PORT || 6379),
        password: formValues.REDIS_PASSWORD,
      }),
    });
    if (res.ok) setTestResult(await res.json());
  };

  return (
    <PlatformShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-black/[0.06]">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">시스템 설정</h1>
            <p className="text-sm text-[#86868b] mt-1">
              플랫폼 전역 서버, SMTP, 보안 및 인프라 연결 설정을 관리합니다. (PLATFORM_ADMIN 전용)
            </p>
          </div>
          <button
            onClick={() => (activeTab === 'password' ? loadProfile() : loadStep(activeTabMeta.step))}
            disabled={loading}
            className="btn btn-secondary gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
        </div>

        {/* 탭 바 */}
        <div className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#0071e3] text-white shadow-sm'
                    : 'bg-white border border-black/[0.08] text-[#1d1d1f] hover:bg-slate-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* 모듈 상태 패널 (기본 서버 탭) */}
        {activeTab === 'server' && modulesStatus && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { name: 'SMTP Ingestion', info: modulesStatus.smtpIngestion },
              { name: 'Haraka MTA', info: modulesStatus.haraka },
              { name: 'IMAP Service', info: modulesStatus.imap },
            ].map((m) => {
              const running = m.info?.status === 'RUNNING';
              return (
                <div
                  key={m.name}
                  className="rounded-xl border border-black/[0.08] bg-white p-4 flex items-center justify-between shadow-sm"
                >
                  <div>
                    <div className="text-xs font-semibold text-[#1d1d1f]">{m.name}</div>
                    <div className="text-[11px] text-[#86868b]">
                      Port: {Array.isArray(m.info?.ports) ? m.info.ports.join(', ') : m.info?.port}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      running
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {m.info?.status || 'UNKNOWN'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {activeTab === 'password' ? (
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="rounded-xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-black/[0.06]">
                <div className="text-xs text-[#6e6e73]">{activeTabMeta.summary}</div>
                {adminProfile && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] shrink-0">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#0071e3]" />
                    <span>{adminProfile.name || '플랫폼 관리자'}</span>
                    <span className="text-[#86868b]">({adminProfile.email})</span>
                  </div>
                )}
              </div>

              {pwMessage && (
                <div
                  className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
                    pwMessage.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {pwMessage.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{pwMessage.text}</span>
                </div>
              )}

              <div className="max-w-lg space-y-5">
                {/* 현재 비밀번호 */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">
                    현재 비밀번호
                  </label>
                  <div className="relative flex items-center gap-1.5">
                    <input
                      type={showCurrentPw ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="현재 사용 중인 비밀번호를 입력하세요"
                      autoComplete="current-password"
                      className="form-input w-full"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      className="btn-sm btn-secondary shrink-0"
                      title={showCurrentPw ? '숨기기' : '표시'}
                    >
                      {showCurrentPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                {/* 새 비밀번호 */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">
                    새 비밀번호
                  </label>
                  <div className="relative flex items-center gap-1.5">
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="최소 8자 이상 (영문, 숫자, 특수문자 조합 권장)"
                      autoComplete="new-password"
                      className="form-input w-full"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      className="btn-sm btn-secondary shrink-0"
                      title={showNewPw ? '숨기기' : '표시'}
                    >
                      {showNewPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  {newPassword && (
                    <div className="space-y-1 pt-1">
                      <div className="flex gap-1">
                        {[1, 2, 3, 4].map((level) => (
                          <div
                            key={level}
                            className={`h-1.5 flex-1 rounded-full transition-colors ${
                              pwStrength.score >= level ? pwStrength.color : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#86868b]">비밀번호 보안 강도</span>
                        <span className="font-semibold text-[#1d1d1f]">{pwStrength.label}</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 새 비밀번호 확인 */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1d1d1f]">
                    새 비밀번호 확인
                  </label>
                  <div className="relative flex items-center gap-1.5">
                    <input
                      type={showConfirmPw ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="새 비밀번호를 한 번 더 입력하세요"
                      autoComplete="new-password"
                      className="form-input w-full"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((v) => !v)}
                      className="btn-sm btn-secondary shrink-0"
                      title={showConfirmPw ? '숨기기' : '표시'}
                    >
                      {showConfirmPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  {isPwMatch && (
                    <div className="flex items-center gap-1 text-[11px] text-emerald-600">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>새 비밀번호가 일치합니다.</span>
                    </div>
                  )}
                  {isPwMismatch && (
                    <div className="flex items-center gap-1 text-[11px] text-red-600">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>새 비밀번호와 일치하지 않습니다.</span>
                    </div>
                  )}
                </div>

                <div className="rounded-lg bg-slate-50 border border-black/[0.06] p-3 text-[11px] text-[#6e6e73] space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-[#1d1d1f]">
                    <Info className="h-3.5 w-3.5 text-[#0071e3] shrink-0" />
                    <span>비밀번호 변경 안내</span>
                  </div>
                  <p>• 새 비밀번호는 최소 8자 이상이어야 하며, 현재 비밀번호와 달라야 합니다.</p>
                  <p>• 변경 후 다음 로그인부터 새 비밀번호가 적용됩니다.</p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={pwSaving}
                className="btn btn-primary gap-1.5 px-5"
              >
                <KeyRound className="h-4 w-4" />
                <span>{pwSaving ? '변경 중...' : '암호 변경'}</span>
              </button>
            </div>
          </form>
        ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="rounded-xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-5">
            <div className="text-xs text-[#6e6e73] pb-3 border-b border-black/[0.06]">
              {activeTabMeta.summary}
            </div>

            {loading ? (
              <div className="py-12 text-center text-sm text-[#86868b]">설정을 불러오는 중...</div>
            ) : (
              Object.keys(formValues)
                .filter((k) => {
                  const lower = k.toLowerCase();
                  return !lower.startsWith('ams_') && !lower.startsWith('ams.');
                })
                .map((key) => {
                  const val = formValues[key];
                  const meta = tabData?.metadata?.[key];
                  const help = FIELD_HELP[key];
                  const isSecret = Boolean(meta?.isSecret);

                  return (
                    <div
                      key={key}
                      className="grid grid-cols-1 gap-3 border-b border-black/[0.06] pb-5 last:border-b-0 last:pb-0 lg:grid-cols-12"
                    >
                      <div className="lg:col-span-6 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#1d1d1f]">
                            {help?.title || key}
                          </span>
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-[#6e6e73]">
                            {key}
                          </code>
                          {meta?.isEncrypted && (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                              <Lock className="h-2.5 w-2.5" /> 암호화
                            </span>
                          )}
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

                      <div className="lg:col-span-6 flex items-center justify-end gap-2">
                        {meta?.valueType === 'boolean' || typeof val === 'boolean' ? (
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(val)}
                              onChange={(e) =>
                                setFormValues((prev) => ({ ...prev, [key]: e.target.checked }))
                              }
                              className="h-4 w-4 rounded border-slate-300 text-[#0071e3]"
                            />
                            <span className="text-xs font-medium text-[#1d1d1f]">
                              {val ? '활성화' : '비활성화'}
                            </span>
                          </label>
                        ) : (
                          <div className="relative flex w-full max-w-xs items-center gap-1.5">
                            <input
                              type={isSecret && !showPassword[key] ? 'password' : meta?.valueType === 'number' ? 'number' : 'text'}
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
                              className="form-input w-full"
                            />
                            {isSecret && (
                              <button
                                type="button"
                                onClick={() => handleRevealSecret(key)}
                                className="btn-sm btn-secondary shrink-0"
                                title="원문 보기"
                              >
                                {showPassword[key] ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
            )}
          </div>

          {testResult && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
                testResult.success
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {activeTab === 'outbound' && (
              <button type="button" onClick={handleTestRelay} className="btn btn-secondary gap-1.5">
                <Wifi className="h-4 w-4" />
                <span>SMTP 릴레이 연결 테스트</span>
              </button>
            )}
            {activeTab === 'infra' && (
              <button type="button" onClick={handleTestRedis} className="btn btn-secondary gap-1.5">
                <Wifi className="h-4 w-4" />
                <span>Redis 연결 테스트</span>
              </button>
            )}
            <button type="submit" disabled={saving || loading} className="btn btn-primary gap-1.5 px-5">
              <Save className="h-4 w-4" />
              <span>{saving ? '저장 중...' : '설정 저장'}</span>
            </button>
          </div>
        </form>
        )}
      </div>
    </PlatformShell>
  );
}
