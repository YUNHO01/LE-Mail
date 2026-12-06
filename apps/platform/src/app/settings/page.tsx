'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PlatformShell } from '@/components/PlatformShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  HardDrive,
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

type PlatformTabKey = 'server' | 'inbound' | 'outbound' | 'auth' | 'infra' | 'storage' | 'password';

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
    key: 'storage',
    step: 6,
    label: '파일 스토리지',
    icon: HardDrive,
    summary: '웹메일(EML·첨부) 및 Desk 업무 첨부파일을 로컬 디스크 또는 AWS S3 호환 오브젝트 스토리지로 통합 관리합니다.',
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
  HOLIDAY_AUTO_SYNC: {
    title: '공휴일 자동 동기화 활성화',
    desc: '한국천문연구원(KASI) 특일 정보 API 또는 보조 ICS 피드에서 공휴일 데이터를 자동으로 동기화할지 여부입니다.',
    recommended: 'true (활성화)',
  },
  HOLIDAY_ICS_URL: {
    title: '공휴일 보조 ICS 피드 URL',
    desc: 'KASI API 인증키가 없거나 호출에 실패할 때 대체로 사용하는 표준 iCalendar(.ics) 공개 피드 주소입니다.',
    recommended: '비워둠 (KASI API 우선 사용 시) 또는 공개 .ics URL',
  },
  HOLIDAY_KASI_API_KEY: {
    title: '공공데이터포털(KASI) 특일 정보 API 인증키',
    desc: '한국천문연구원 특일 정보 OpenAPI 호출에 사용되는 공공데이터포털 ServiceKey입니다. (1순위 동기화 소스)',
    recommended: '공공데이터포털 발급 ServiceKey',
    tip: '관리자 콘솔의 공휴일 관리 화면에서도 설정 및 즉시 동기화를 실행할 수 있습니다.',
  },
  HOLIDAY_LAST_SYNCED_AT: {
    title: '공휴일 마지막 동기화 일시',
    desc: '공휴일 데이터 동기화가 가장 최근에 실행된 시각(ISO 8601 UTC)입니다. 시스템에 의해 자동 갱신됩니다.',
    recommended: '시스템 자동 기록 (수동 수정 불필요)',
  },
  'org.shareAcrossTenants': {
    title: '테넌트 간 조직정보 공유 여부 (전역 기본값)',
    desc: '메일 쓰기 수신자 자동완성, 캘린더 일정 참석자 자동완성, 주소록 사내 임직원 정보 조회 시 테넌트의 조직정보를 다른 테넌트에도 노출할지 기본값을 설정합니다.',
    recommended: 'false (비공유 / 타 테넌트에 미노출)',
    tip: '테넌트 관리 화면에서 개별 테넌트마다 플랫폼 기본값 따름 / 공유 허용(타 테넌트에 노출) / 비공유(미노출)로 예외 설정할 수 있습니다.',
  },
  HOLIDAY_LAST_SYNC_STATUS: {
    title: '공휴일 마지막 동기화 결과',
    desc: '가장 최근 실행된 공휴일 동기화 작업의 성공 여부 및 반영 건수 요약입니다. 시스템에 의해 자동 갱신됩니다.',
    recommended: '시스템 자동 기록 (수동 수정 불필요)',
  },
  VAPID_PUBLIC_KEY: {
    title: 'Web Push VAPID 공개 키',
    desc: '브라우저 웹 푸시 알림 구독 시 클라이언트에 전달되는 VAPID 공개 키(Base64 URL-safe)입니다.',
    recommended: '시스템 자동 생성 값 유지',
  },
  VAPID_PRIVATE_KEY: {
    title: 'Web Push VAPID 개인 키',
    desc: '웹 푸시 알림 발송 시 JWT 서명에 사용되는 VAPID 개인 키입니다. AES-256-GCM으로 암호화되어 보관됩니다.',
    recommended: '시스템 자동 생성 값 유지',
    tip: '변경 시 기존 사용자의 웹 푸시 구독이 만료되어 재구독이 필요합니다.',
  },
  VAPID_SUBJECT: {
    title: 'Web Push VAPID 발신자 식별자 (Subject)',
    desc: '푸시 서비스 제공자에게 서버 관리자를 식별시키기 위한 mailto: 이메일 또는 https: URL입니다.',
    recommended: 'mailto:admin@example.com',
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
  STORAGE_BACKEND: {
    title: '스토리지 백엔드',
    desc: '웹메일과 Desk 파일 저장에 사용할 백엔드를 선택합니다. 변경 시 재기동 없이 즉시 반영됩니다.',
    recommended: 'local 또는 s3',
    tip: '기존에 저장된 파일은 경로 프리픽스(s3:// vs 로컬)로 자동 구분되어 무중단 호환됩니다.',
  },
  STORAGE_BASE_PATH: {
    title: '로컬 스토리지 기본 경로',
    desc: '백엔드가 local일 때(또는 S3 폴백 시) 파일을 저장할 루트 디렉토리입니다.',
    recommended: './archive',
  },
  S3_ENDPOINT: {
    title: 'S3 커스텀 엔드포인트',
    desc: 'AWS S3 공식 엔드포인트를 사용할 경우 비워두세요. MinIO, Cloudflare R2 등 S3 호환 스토리지 사용 시 URL을 입력합니다.',
    recommended: 'AWS S3는 비움 / MinIO는 http://127.0.0.1:9000',
  },
  S3_REGION: {
    title: 'S3 리전',
    desc: 'AWS S3 버킷 리전입니다.',
    recommended: 'ap-northeast-2',
  },
  S3_BUCKET: {
    title: 'S3 버킷 이름',
    desc: '메일 EML, 첨부파일, Desk 파일이 저장될 S3 버킷명입니다.',
    recommended: 'lemail-prod-storage',
  },
  S3_ACCESS_KEY_ID: {
    title: 'S3 Access Key ID',
    desc: 'IAM 또는 S3 호환 스토리지 액세스 키 ID입니다. AES-256-GCM으로 암호화 저장됩니다.',
    recommended: 'IAM Role 사용 시 비움',
  },
  S3_SECRET_ACCESS_KEY: {
    title: 'S3 Secret Access Key',
    desc: 'IAM 또는 S3 호환 스토리지 시크릿 키입니다. AES-256-GCM으로 암호화 보관됩니다.',
    recommended: '변경 시에만 입력',
  },
  S3_FORCE_PATH_STYLE: {
    title: 'S3 Path-Style 강제',
    desc: '버킷을 서브도메인 대신 경로(/bucket/key)로 접근합니다. MinIO 등 자체 호스팅 S3 호환 스토리지에서 활성화합니다.',
    recommended: 'AWS S3: 비활성화 / MinIO: 활성화',
  },
};

export default function PlatformSettingsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<PlatformTabKey>('server');
  const [pendingTab, setPendingTab] = useState<PlatformTabKey | null>(null);
  const [tabData, setTabData] = useState<StepResponse | null>(null);
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [initialValues, setInitialValues] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showPassword, setShowPassword] = useState<Record<string, boolean>>({});
  const [modulesStatus, setModulesStatus] = useState<any>(null);
  const [saveNotice, setSaveNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const tabParam = new URLSearchParams(window.location.search).get('tab') as PlatformTabKey | null;
    if (tabParam && TABS.some((t) => t.key === tabParam)) {
      setActiveTab(tabParam);
    }
  }, []);

  const isDirty = useMemo(() => {
    if (activeTab === 'password') return false;
    return JSON.stringify(formValues) !== JSON.stringify(initialValues);
  }, [activeTab, formValues, initialValues]);

  const handleTabSelect = (nextTab: PlatformTabKey) => {
    if (nextTab === activeTab) return;
    if (isDirty) {
      setPendingTab(nextTab);
      return;
    }
    setSaveNotice(null);
    setActiveTab(nextTab);
  };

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
        const loaded = json.settings || {};
        setTabData(json);
        setFormValues(loaded);
        setInitialValues(loaded);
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
    setSaveNotice(null);
    try {
      const normalizedSettings: Record<string, any> = { ...formValues };
      for (const key of Object.keys(normalizedSettings)) {
        const meta = tabData?.metadata?.[key];
        if (meta?.valueType === 'number') {
          const num = Number(normalizedSettings[key]);
          normalizedSettings[key] = Number.isFinite(num) ? num : 0;
        }
      }
      const res = await fetch(`/api/platform/settings/step/${activeTabMeta.step}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: normalizedSettings }),
      });
      if (res.status === 401 || res.status === 403) {
        router.push('/login');
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveNotice({
          type: 'error',
          message: json?.message || '설정 저장에 실패했습니다.',
        });
        return;
      }
      setSaveNotice({
        type: 'success',
        message: json.restartRequired
          ? `설정이 저장되었습니다. 반영 대상 모듈(재기동 필요): ${(json.targetModules || []).join(', ')}`
          : '설정이 성공적으로 저장되었습니다.',
      });
      await loadStep(activeTabMeta.step);
    } catch {
      setSaveNotice({ type: 'error', message: '설정 저장 중 네트워크 오류가 발생했습니다.' });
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
      setInitialValues((prev) => ({ ...prev, [key]: json.value ?? '' }));
      setShowPassword((p) => ({ ...p, [key]: true }));
    }
  };

  const handleTestRelay = async () => {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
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
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTestResult({
          success: false,
          message: json?.message || 'SMTP 릴레이 연결 테스트에 실패했습니다.',
        });
        return;
      }
      setTestResult(json);
    } catch {
      setTestResult({ success: false, message: '네트워크 연결 오류가 발생했습니다.' });
    } finally {
      setTesting(false);
    }
  };

  const handleTestRedis = async () => {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/platform/settings/test-redis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: formValues.REDIS_HOST,
          port: Number(formValues.REDIS_PORT || 6379),
          password: formValues.REDIS_PASSWORD,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTestResult({
          success: false,
          message: json?.message || 'Redis 연결 테스트에 실패했습니다.',
        });
        return;
      }
      setTestResult(json);
    } catch {
      setTestResult({ success: false, message: '네트워크 연결 오류가 발생했습니다.' });
    } finally {
      setTesting(false);
    }
  };

  const handleTestStorage = async () => {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/platform/settings/test-storage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formValues),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTestResult({
          success: false,
          message: json?.message || '스토리지 연결 테스트에 실패했습니다.',
        });
        return;
      }
      setTestResult(json);
    } catch {
      setTestResult({ success: false, message: '네트워크 연결 오류가 발생했습니다.' });
    } finally {
      setTesting(false);
    }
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {TABS.filter((t) => t.step > 0).map((tab) => {
              const Icon = tab.icon;
              const active = tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleTabSelect(tab.key)}
                  className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#0071e3] text-white shadow-sm'
                      : 'bg-white border border-black/[0.08] text-[#1d1d1f] hover:bg-slate-50'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {active && isDirty && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-amber-300"
                      title="저장되지 않은 변경사항 있음"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {TABS.filter((t) => t.step === 0).map((tab) => {
            const Icon = tab.icon;
            const active = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleTabSelect(tab.key)}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#1d1d1f] text-white shadow-sm'
                    : 'bg-white border border-black/[0.08] text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-slate-50'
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
                  if (lower.startsWith('ams_') || lower.startsWith('ams.')) return false;
                  if (activeTab === 'storage') {
                    const isS3 = String(formValues.STORAGE_BACKEND || 'local').toLowerCase() === 's3';
                    if (k === 'STORAGE_BACKEND') return true;
                    if (isS3) return k.startsWith('S3_');
                    return k === 'STORAGE_BASE_PATH';
                  }
                  return true;
                })
                .sort((a, b) => {
                  if (activeTab !== 'storage') return 0;
                  const order = [
                    'STORAGE_BACKEND',
                    'STORAGE_BASE_PATH',
                    'S3_BUCKET',
                    'S3_REGION',
                    'S3_ENDPOINT',
                    'S3_ACCESS_KEY_ID',
                    'S3_SECRET_ACCESS_KEY',
                    'S3_FORCE_PATH_STYLE',
                  ];
                  const ia = order.indexOf(a);
                  const ib = order.indexOf(b);
                  return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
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
                          <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(val)}
                            onClick={() =>
                              setFormValues((prev) => ({ ...prev, [key]: !Boolean(val) }))
                            }
                            className="inline-flex items-center gap-2.5 cursor-pointer group"
                          >
                            <span
                              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                                Boolean(val) ? 'bg-[#0071e3]' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                                  Boolean(val) ? 'translate-x-6' : 'translate-x-1'
                                }`}
                              />
                            </span>
                            <span className="text-xs font-medium text-[#1d1d1f] min-w-[46px] text-left">
                              {val ? '활성화' : '비활성화'}
                            </span>
                          </button>
                        ) : key === 'STORAGE_BACKEND' ? (
                          <div className="relative flex w-full max-w-md items-center gap-1.5">
                            <select
                              value={val ?? 'local'}
                              onChange={(e) => {
                                setTestResult(null);
                                setFormValues((prev) => ({ ...prev, [key]: e.target.value }));
                              }}
                              className="form-input w-full"
                            >
                              <option value="local">로컬 파일시스템 (local)</option>
                              <option value="s3">AWS S3 / S3 호환 스토리지 (s3)</option>
                            </select>
                          </div>
                        ) : (
                          <div className="relative flex w-full max-w-md items-center gap-1.5">
                            <input
                              type={isSecret && !showPassword[key] ? 'password' : meta?.valueType === 'number' ? 'number' : 'text'}
                              value={val ?? ''}
                              onChange={(e) =>
                                setFormValues((prev) => ({
                                  ...prev,
                                  [key]:
                                    meta?.valueType === 'number'
                                      ? e.target.value === ''
                                        ? ''
                                        : Number(e.target.value)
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

          {saveNotice && (
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
                saveNotice.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              <div className="flex items-center gap-2">
                {saveNotice.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{saveNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setSaveNotice(null)}
                className="text-[11px] opacity-70 hover:opacity-100"
              >
                닫기
              </button>
            </div>
          )}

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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[#86868b]">
              {isDirty && (
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-600">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>저장되지 않은 변경사항이 있습니다.</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {activeTab === 'outbound' && (
                <button
                  type="button"
                  disabled={testing || loading}
                  onClick={handleTestRelay}
                  className="btn btn-secondary gap-1.5"
                >
                  <Wifi className="h-4 w-4" />
                  <span>{testing ? '연결 테스트 중...' : 'SMTP 릴레이 연결 테스트'}</span>
                </button>
              )}
              {activeTab === 'infra' && (
                <button
                  type="button"
                  disabled={testing || loading}
                  onClick={handleTestRedis}
                  className="btn btn-secondary gap-1.5"
                >
                  <Wifi className="h-4 w-4" />
                  <span>{testing ? '연결 테스트 중...' : 'Redis 연결 테스트'}</span>
                </button>
              )}
              {activeTab === 'storage' && (
                <button
                  type="button"
                  disabled={testing || loading}
                  onClick={handleTestStorage}
                  className="btn btn-secondary gap-1.5"
                >
                  <Wifi className="h-4 w-4" />
                  <span>{testing ? '연결 테스트 중...' : '스토리지 연결 테스트'}</span>
                </button>
              )}
              <button type="submit" disabled={saving || loading} className="btn btn-primary gap-1.5 px-5">
                <Save className="h-4 w-4" />
                <span>{saving ? '저장 중...' : '설정 저장'}</span>
              </button>
            </div>
          </div>
        </form>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingTab)}
        onClose={() => setPendingTab(null)}
        onConfirm={() => {
          if (!pendingTab) return;
          const target = pendingTab;
          setPendingTab(null);
          setSaveNotice(null);
          setActiveTab(target);
        }}
        variant="warning"
        title="저장하지 않은 변경사항"
        confirmLabel="저장 안 하고 이동"
        description="현재 탭에서 수정한 설정이 아직 저장되지 않았습니다. 저장하지 않고 다른 탭으로 이동하면 변경 내용이 사라집니다."
      />
    </PlatformShell>
  );
}
