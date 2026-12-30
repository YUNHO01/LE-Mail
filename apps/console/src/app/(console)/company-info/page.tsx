'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  History,
  Info,
  Save,
  Search,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import type {
  CompanySettingsAuditLogDto,
  CompanySettingsDto,
  CompCancelExpiredPolicy,
  LeaveBasisType,
  LeavePolicyDto,
} from '@lemail/shared-types';
import { adminCompanyInfoApi, adminLeaveApi } from '@/lib/api';
import {
  DaumPostcodeModal,
  PageHeader,
  SelectDropdown,
  ToggleSwitch,
} from '@/components/common';
import { ConsoleModal } from '@/components/common/ConsoleModal';

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, idx) => {
  const m = String(idx + 1).padStart(2, '0');
  return { value: m, label: `${idx + 1}월` };
});

const DAY_OPTIONS = Array.from({ length: 31 }, (_, idx) => {
  const d = String(idx + 1).padStart(2, '0');
  return { value: d, label: `${idx + 1}일` };
});

const WEEKDAYS = [
  { value: 1, label: '월' },
  { value: 2, label: '화' },
  { value: 3, label: '수' },
  { value: 4, label: '목' },
  { value: 5, label: '금' },
  { value: 6, label: '토' },
  { value: 7, label: '일' },
];

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Seoul', label: 'Asia/Seoul (KST, UTC+09:00)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST, UTC+09:00)' },
  { value: 'UTC', label: 'UTC (UTC+00:00)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PST/PDT)' },
];

const FIELD_LABELS: Record<string, string> = {
  companyName: '회사명(국문)',
  companyNameEn: '회사명(영문)',
  businessNumber: '사업자등록번호',
  representativeName: '대표자명',
  contactPhone: '대표 연락처',
  contactEmail: '대표 이메일',
  postalCode: '우편번호',
  address: '사업장 주소',
  detailAddress: '상세주소',
  fiscalStartMmdd: '회계연도 기산일',
  defaultLeaveBasis: '기본 연차 산정 방식',
  workDays: '기본 근무 요일',
  dailyWorkMinutes: '1일 소정 근로시간(분)',
  timezone: '기본 타임존',
};

export default function AdminCompanyInfoPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // 폼 상태
  const [companyName, setCompanyName] = useState('');
  const [companyNameEn, setCompanyNameEn] = useState('');
  const [businessNumber, setBusinessNumber] = useState('');
  const [representativeName, setRepresentativeName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [detailAddress, setDetailAddress] = useState('');
  const [postcodeOpen, setPostcodeOpen] = useState(false);
  const detailAddressInputRef = useRef<HTMLInputElement>(null);

  const [fiscalMonth, setFiscalMonth] = useState('01');
  const [fiscalDay, setFiscalDay] = useState('01');
  const [defaultLeaveBasis, setDefaultLeaveBasis] =
    useState<LeaveBasisType>('FISCAL_YEAR');
  const [workDays, setWorkDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [dailyWorkHours, setDailyWorkHours] = useState<number>(8);
  const [timezone, setTimezone] = useState('Asia/Seoul');
  const [note, setNote] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string>('');

  // 연차 및 대체휴가 기본 정책 상태
  const [carryOverEnabled, setCarryOverEnabled] = useState(false);
  const [carryOverMaxHours, setCarryOverMaxHours] = useState(0);
  const [prorateUnderOneYear, setProrateUnderOneYear] = useState(true);
  const [compDefaultExpiryMonths, setCompDefaultExpiryMonths] = useState<string>('3');
  const [compCancelExpiredPolicy, setCompCancelExpiredPolicy] =
    useState<CompCancelExpiredPolicy>('RESTORE_EXPIRED');
  const [compCancelGraceDays, setCompCancelGraceDays] = useState(7);
  const [policyUpdatedAt, setPolicyUpdatedAt] = useState<string>('');

  // 감사 로그 모달
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLogs, setAuditLogs] = useState<CompanySettingsAuditLogDto[]>([]);

  const applyDto = useCallback((dto: CompanySettingsDto) => {
    setCompanyName(dto.companyName || '');
    setCompanyNameEn(dto.companyNameEn || '');
    setBusinessNumber(dto.businessNumber || '');
    setRepresentativeName(dto.representativeName || '');
    setContactPhone(dto.contactPhone || '');
    setContactEmail(dto.contactEmail || '');
    setPostalCode(dto.postalCode || '');
    setAddress(dto.address || '');
    setDetailAddress(dto.detailAddress || '');

    const [m, d] = (dto.fiscalStartMmdd || '01-01').split('-');
    setFiscalMonth(m || '01');
    setFiscalDay(d || '01');
    setDefaultLeaveBasis(dto.defaultLeaveBasis || 'FISCAL_YEAR');
    setWorkDays(dto.workDays?.length ? dto.workDays : [1, 2, 3, 4, 5]);
    setDailyWorkHours(
      Math.max(1, Math.round(((dto.dailyWorkMinutes || 480) / 60) * 100) / 100),
    );
    setTimezone(dto.timezone || 'Asia/Seoul');
    setUpdatedAt(dto.updatedAt || '');
  }, []);

  const applyPolicyDto = useCallback((pol: LeavePolicyDto) => {
    setCarryOverEnabled(pol.carryOverEnabled);
    setCarryOverMaxHours(Math.round((pol.carryOverMaxMinutes / 60) * 10) / 10);
    setProrateUnderOneYear(pol.prorateUnderOneYear);
    setCompDefaultExpiryMonths(
      pol.compDefaultExpiryMonths ? String(pol.compDefaultExpiryMonths) : '',
    );
    setCompCancelExpiredPolicy(pol.compCancelExpiredPolicy);
    setCompCancelGraceDays(pol.compCancelGraceDays);
    setPolicyUpdatedAt(pol.updatedAt || '');
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [dto, pol] = await Promise.all([
        adminCompanyInfoApi.get(),
        adminLeaveApi.getPolicy(),
      ]);
      applyDto(dto);
      applyPolicyDto(pol);
    } catch (err) {
      setMessage({
        type: 'error',
        text:
          err instanceof Error ? err.message : '기본 정보를 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, [applyDto, applyPolicyDto]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleWorkDay = (dayVal: number) => {
    setWorkDays((prev) => {
      if (prev.includes(dayVal)) {
        if (prev.length <= 1) return prev; // 최소 1일 유지
        return prev.filter((d) => d !== dayVal);
      }
      return [...prev, dayVal].sort((a, b) => a - b);
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    const minutes = Math.round(Number(dailyWorkHours) * 60);
    if (!Number.isFinite(minutes) || minutes < 60 || minutes > 1440) {
      setMessage({
        type: 'error',
        text: '1일 소정 근로시간은 1시간 ~ 24시간 사이여야 합니다.',
      });
      return;
    }

    setSaving(true);
    try {
      const [updated, updatedPolicy] = await Promise.all([
        adminCompanyInfoApi.update({
          companyName: companyName.trim(),
          companyNameEn: companyNameEn.trim() || null,
          businessNumber: businessNumber.trim() || null,
          representativeName: representativeName.trim() || null,
          contactPhone: contactPhone.trim() || null,
          contactEmail: contactEmail.trim() || null,
          postalCode: postalCode.trim() || null,
          address: address.trim() || null,
          detailAddress: detailAddress.trim() || null,
          fiscalStartMmdd: `${fiscalMonth}-${fiscalDay}`,
          defaultLeaveBasis,
          workDays,
          dailyWorkMinutes: minutes,
          timezone,
          note: note.trim() || undefined,
        }),
        adminLeaveApi.updatePolicy({
          carryOverEnabled,
          carryOverMaxMinutes: Math.round(Number(carryOverMaxHours) * 60),
          prorateUnderOneYear,
          compDefaultExpiryMonths: compDefaultExpiryMonths.trim()
            ? Number(compDefaultExpiryMonths)
            : null,
          compCancelExpiredPolicy,
          compCancelGraceDays: Number(compCancelGraceDays) || 0,
        }),
      ]);
      applyDto(updated);
      applyPolicyDto(updatedPolicy);
      setNote('');
      setMessage({
        type: 'success',
        text: '회사 기본 정보, 회계·근무 기준 및 연차 기본 정책이 저장되었습니다.',
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '저장에 실패했습니다.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openAuditModal = async () => {
    setAuditModalOpen(true);
    setAuditLoading(true);
    try {
      const logs = await adminCompanyInfoApi.listAuditLogs(50);
      setAuditLogs(logs);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '변경 이력을 불러오지 못했습니다.',
      });
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="기본 정보 관리"
        subtitle="회사 기본 정보와 회계연도 기산일·소정 근로시간 등 인사/연차 정책 기준을 관리합니다."
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openAuditModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3.5 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] transition-colors"
            >
              <History className="h-3.5 w-3.5 text-[#6e6e73]" />
              변경 이력
            </button>
            <button
              type="submit"
              form="company-info-form"
              disabled={saving || loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50 transition-colors"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '저장 중...' : '저장'}
            </button>
          </div>
        }
      />

      {message && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-medium ${
            message.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {message.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <div>
          <p className="font-semibold">회계연도 기산일 및 근로시간 변경 안내</p>
          <p className="mt-0.5 text-sky-800">
            기산일 및 1일 소정 근로시간을 변경해도 이미 부여된 과거/당해 연차는 유지되며, 변경 이후 신규 생성 및 재계산부터 반영됩니다.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-black/[0.08] bg-white p-12 text-center text-xs text-[#6e6e73]">
          기본 정보를 불러오는 중입니다...
        </div>
      ) : (
        <form id="company-info-form" onSubmit={handleSave} className="space-y-6">
          {/* 카드 1: 회사 기본 정보 */}
          <section className="rounded-2xl border border-black/[0.08] bg-white p-6">
            <div className="mb-4 flex items-center gap-2 border-b border-black/[0.06] pb-3">
              <Building2 className="h-4 w-4 text-[#0071e3]" />
              <h2 className="text-sm font-semibold text-[#1d1d1f]">회사 기본 정보</h2>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  회사명 (국문)
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="예: 주식회사 라인엣지"
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  회사명 (영문)
                </label>
                <input
                  type="text"
                  value={companyNameEn}
                  onChange={(e) => setCompanyNameEn(e.target.value)}
                  placeholder="예: LineEdge Inc."
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  사업자등록번호
                </label>
                <input
                  type="text"
                  value={businessNumber}
                  onChange={(e) => setBusinessNumber(e.target.value)}
                  placeholder="예: 123-45-67890"
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs font-mono outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  대표자명
                </label>
                <input
                  type="text"
                  value={representativeName}
                  onChange={(e) => setRepresentativeName(e.target.value)}
                  placeholder="예: 홍길동"
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  대표 연락처
                </label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="예: 02-1234-5678"
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  대표 이메일
                </label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="예: hr@company.com"
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  사업장 주소
                </label>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      placeholder="우편번호"
                      maxLength={20}
                      className="h-9 w-32 rounded-xl border border-black/[0.12] px-3 text-xs font-mono outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setPostcodeOpen(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.12] bg-slate-50 px-3 text-xs font-medium text-[#1d1d1f] transition hover:bg-slate-100"
                    >
                      <Search className="h-3.5 w-3.5 text-[#0071e3]" />
                      <span>주소 검색</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="주소 검색으로 입력하거나 도로명 주소를 직접 입력하세요 (예: 서울특별시 강남구 테헤란로 123)"
                    className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                  />
                  <input
                    ref={detailAddressInputRef}
                    type="text"
                    value={detailAddress}
                    onChange={(e) => setDetailAddress(e.target.value)}
                    placeholder="상세주소 입력 (예: 10층 1001호)"
                    maxLength={255}
                    className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 카드 2: 회계연도 및 근무 기준 */}
          <section className="rounded-2xl border border-black/[0.08] bg-white p-6">
            <div className="mb-4 flex items-center justify-between border-b border-black/[0.06] pb-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#0071e3]" />
                <h2 className="text-sm font-semibold text-[#1d1d1f]">
                  회계연도 및 근무 기준
                </h2>
              </div>
              {updatedAt && (
                <span className="text-[11px] text-[#6e6e73]">
                  최근 수정: {new Date(updatedAt).toLocaleString('ko-KR')}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  회계연도 기준일 (기산일)
                </label>
                <div className="flex items-center gap-2">
                  <div className="w-28">
                    <SelectDropdown
                      options={MONTH_OPTIONS}
                      value={fiscalMonth}
                      onChange={(val) => setFiscalMonth(val)}
                      size="sm"
                      fullWidth
                    />
                  </div>
                  <div className="w-28">
                    <SelectDropdown
                      options={DAY_OPTIONS}
                      value={fiscalDay}
                      onChange={(val) => setFiscalDay(val)}
                      size="sm"
                      fullWidth
                    />
                  </div>
                  <span className="text-xs text-[#6e6e73]">
                    (매년 {fiscalMonth}-{fiscalDay} 기준)
                  </span>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  기본 연차 산정 방식
                </label>
                <SelectDropdown
                  options={[
                    { value: 'FISCAL_YEAR', label: '회계연도 기준 (기산일 일괄 부여)' },
                    { value: 'HIRE_DATE', label: '입사일 기준 (개인 입사일 기준)' },
                  ]}
                  value={defaultLeaveBasis}
                  onChange={(val) => setDefaultLeaveBasis(val as LeaveBasisType)}
                  size="sm"
                  fullWidth
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  기본 근무 요일
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const active = workDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => toggleWorkDay(day.value)}
                        className={`h-8 w-9 rounded-xl text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#0071e3] text-white'
                            : 'border border-black/[0.1] bg-[#f5f5f7] text-[#6e6e73] hover:bg-black/[0.06]'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  1일 소정 근로시간 (반차·대체휴가 환산 기준)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={24}
                    step={0.5}
                    value={dailyWorkHours}
                    onChange={(e) => setDailyWorkHours(Number(e.target.value))}
                    className="h-9 w-28 rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                  />
                  <span className="text-xs text-[#6e6e73]">
                    시간 ({Math.round(dailyWorkHours * 60)}분 = 1일)
                  </span>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  기본 타임존
                </label>
                <SelectDropdown
                  options={TIMEZONE_OPTIONS}
                  value={timezone}
                  onChange={(val) => setTimezone(val)}
                  size="sm"
                  fullWidth
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#1d1d1f]">
                  변경 사유 메모 (감사 로그 기록용, 선택)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="예: 2027년 사규 개정에 따른 회계연도 기산일 확인"
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 text-xs outline-none focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20"
                />
              </div>
            </div>
          </section>

          {/* 카드 3: 연차 및 대체휴가 기본 정책 */}
          <section className="rounded-2xl border border-black/[0.08] bg-white p-6 space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-black/[0.06] pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#0071e3]" />
                <h2 className="text-sm font-semibold text-[#1d1d1f]">
                  연차 및 대체휴가 기본 정책
                </h2>
              </div>
              {policyUpdatedAt && (
                <span className="text-[11px] text-[#6e6e73]">
                  최근 수정: {new Date(policyUpdatedAt).toLocaleString('ko-KR')}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[#f5f5f7] px-4 py-3">
              <div>
                <p className="font-semibold text-[#1d1d1f]">
                  1년 미만 입사자 월차·비례연차 자동 계산
                </p>
                <p className="text-[11px] text-[#6e6e73]">
                  연차 일괄 생성 시 입사일 기준으로 1년 미만 월차 및 회계연도 비례연차를 자동 산정합니다.
                </p>
              </div>
              <ToggleSwitch
                checked={prorateUnderOneYear}
                onChange={setProrateUnderOneYear}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between rounded-xl border border-black/[0.08] px-4 py-3">
                <div>
                  <p className="font-semibold text-[#1d1d1f]">미사용 연차 이월 허용</p>
                  <p className="text-[11px] text-[#6e6e73]">
                    다음 회계연도로 미사용 연차 이월 여부를 설정합니다.
                  </p>
                </div>
                <ToggleSwitch
                  checked={carryOverEnabled}
                  onChange={setCarryOverEnabled}
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-[#1d1d1f]">
                  최대 이월 한도 (시간)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  disabled={!carryOverEnabled}
                  value={carryOverMaxHours}
                  onChange={(e) => setCarryOverMaxHours(Number(e.target.value))}
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 outline-none focus:border-[#0071e3] disabled:bg-[#f5f5f7]"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-[#1d1d1f]">
                  대체휴가 기본 유효기간 (개월, 비워두면 무기한)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={compDefaultExpiryMonths}
                  onChange={(e) => setCompDefaultExpiryMonths(e.target.value)}
                  placeholder="예: 3 (비우면 무기한)"
                  className="h-9 w-full rounded-xl border border-black/[0.12] px-3 outline-none focus:border-[#0071e3]"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-[#1d1d1f]">
                  만료 경과 대체휴가 취소·반려 시 원복 정책
                </label>
                <SelectDropdown
                  options={[
                    { value: 'RESTORE_EXPIRED', label: '만료 상태 그대로 복원' },
                    { value: 'EXTEND_GRACE_DAYS', label: '취소일 기준 유예기간 부여' },
                  ]}
                  value={compCancelExpiredPolicy}
                  onChange={(v) =>
                    setCompCancelExpiredPolicy(v as CompCancelExpiredPolicy)
                  }
                  size="sm"
                  fullWidth
                />
              </div>

              {compCancelExpiredPolicy === 'EXTEND_GRACE_DAYS' && (
                <div>
                  <label className="mb-1.5 block font-medium text-[#1d1d1f]">
                    취소 원복 시 유예 일수 (일)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={compCancelGraceDays}
                    onChange={(e) => setCompCancelGraceDays(Number(e.target.value))}
                    className="h-9 w-full rounded-xl border border-black/[0.12] px-3 outline-none focus:border-[#0071e3]"
                  />
                </div>
              )}
            </div>
          </section>
        </form>
      )}

      {/* Daum 우편번호 검색 모달 */}
      <DaumPostcodeModal
        isOpen={postcodeOpen}
        onClose={() => setPostcodeOpen(false)}
        onComplete={(result) => {
          setPostalCode(result.zonecode);
          setAddress(result.address);
          setTimeout(() => detailAddressInputRef.current?.focus(), 50);
        }}
      />

      {/* 변경 이력 모달 */}
      <ConsoleModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
        title="기본 정보 변경 이력"
        maxWidthClass="max-w-3xl"
      >
        {auditLoading ? (
          <div className="py-10 text-center text-xs text-[#6e6e73]">
            변경 이력을 불러오는 중입니다...
          </div>
        ) : auditLogs.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#6e6e73]">
            기록된 변경 이력이 없습니다.
          </div>
        ) : (
          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-3.5 text-xs"
              >
                <div className="mb-2 flex items-center justify-between text-[11px] text-[#6e6e73]">
                  <span className="font-semibold text-[#1d1d1f]">
                    {log.actorUserName || log.actorUserId}
                  </span>
                  <span>{new Date(log.createdAt).toLocaleString('ko-KR')}</span>
                </div>
                {log.note && (
                  <p className="mb-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-[#1d1d1f]">
                    사유: {log.note}
                  </p>
                )}
                <div className="space-y-1">
                  {Object.entries(log.changedFields || {}).map(([field, diff]) => (
                    <div
                      key={field}
                      className="flex flex-wrap items-center gap-1.5 text-[11px]"
                    >
                      <span className="font-medium text-[#1d1d1f]">
                        {FIELD_LABELS[field] || field}:
                      </span>
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through">
                        {JSON.stringify(diff.old)}
                      </span>
                      <span className="text-[#6e6e73]">→</span>
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                        {JSON.stringify(diff.new)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </ConsoleModal>
    </div>
  );
}
