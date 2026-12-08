'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  CalendarDays,
  RefreshCw,
  Plus,
  Upload,
  Trash2,
  CheckCircle2,
  XCircle,
  Save,
  X,
  KeyRound,
  Globe,
} from 'lucide-react';
import {
  SystemHolidayDto,
  HolidaySyncSettingsDto,
  HolidaySource,
} from '@lemail/shared-types';
import { adminHolidaysApi } from '../../../lib/api';
import { PageHeader } from '../../../components/common/PageHeader';
import { ToggleSwitch } from '../../../components/common';
import { ConsoleModal } from '../../../components/common/ConsoleModal';

const SOURCE_LABELS: Record<HolidaySource, { label: string; cls: string }> = {
  KASI_API: {
    label: '천문연 API',
    cls: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  ADMIN_MANUAL: {
    label: '수동 등록',
    cls: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  ICS_IMPORT: {
    label: 'ICS 가져오기',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  SEED: {
    label: '기본 시드',
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export default function AdminHolidaysPage() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState<number>(currentYear);
  const [holidays, setHolidays] = useState<SystemHolidayDto[]>([]);
  const [settings, setSettings] = useState<HolidaySyncSettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // 설정 폼 상태
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [kasiApiKey, setKasiApiKey] = useState('');
  const [icsFeedUrl, setIcsFeedUrl] = useState('');

  // 공휴일 추가 모달
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newDate, setNewDate] = useState(`${currentYear}-01-01`);
  const [newName, setNewName] = useState('');
  const [newIsSubstitute, setNewIsSubstitute] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const icsInputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [list, syncCfg] = await Promise.all([
        adminHolidaysApi.listByYear(year),
        adminHolidaysApi.getSyncSettings(),
      ]);
      setHolidays(list || []);
      setSettings(syncCfg);
      setAutoSyncEnabled(syncCfg.autoSyncEnabled);
      setKasiApiKey('');
      setIcsFeedUrl(syncCfg.icsFeedUrl);
    } catch (err: any) {
      console.error('Failed to load holiday data:', err);
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const updated = await adminHolidaysApi.saveSyncSettings({
        autoSyncEnabled,
        ...(kasiApiKey.trim() ? { kasiApiKey: kasiApiKey.trim() } : {}),
        icsFeedUrl,
      });
      setSettings(updated);
      setKasiApiKey('');
      alert('공휴일 동기화 설정이 저장되었습니다.');
    } catch (err: any) {
      alert(err?.message || '설정 저장에 실패했습니다.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearApiKey = async () => {
    if (!confirm('등록된 KASI API 인증키를 삭제하시겠습니까?')) return;
    setSavingSettings(true);
    try {
      const updated = await adminHolidaysApi.saveSyncSettings({
        clearKasiApiKey: true,
      });
      setSettings(updated);
      setKasiApiKey('');
      alert('KASI API 인증키가 삭제되었습니다.');
    } catch (err: any) {
      alert(err?.message || '인증키 삭제에 실패했습니다.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await adminHolidaysApi.syncNow([year, year + 1]);
      alert(
        `${res.syncedYears.join(', ')}년 공휴일 동기화 완료 (반영: ${res.upserted}건, 수동 보호: ${res.skippedManual}건)`,
      );
      await loadData();
    } catch (err: any) {
      alert(err?.message || '공휴일 동기화에 실패했습니다.');
    } finally {
      setSyncing(false);
    }
  };

  const handleImportIcs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await adminHolidaysApi.importIcs(text);
      alert(`ICS 업로드 완료 (반영: ${res.upserted}건)`);
      await loadData();
    } catch (err: any) {
      alert(err?.message || 'ICS 가져오기에 실패했습니다.');
    } finally {
      if (icsInputRef.current) icsInputRef.current.value = '';
    }
  };

  const handleCreateHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newDate) return;
    setSubmitting(true);
    try {
      await adminHolidaysApi.create({
        holidayDate: newDate,
        name: newName.trim(),
        isSubstitute: newIsSubstitute,
      });
      setAddModalOpen(false);
      setNewName('');
      setNewIsSubstitute(false);
      await loadData();
    } catch (err: any) {
      alert(err?.message || '공휴일 등록에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (item: SystemHolidayDto) => {
    try {
      await adminHolidaysApi.update(item.id, { isActive: !item.isActive });
      await loadData();
    } catch (err: any) {
      alert(err?.message || '상태 변경에 실패했습니다.');
    }
  };

  const handleDelete = async (item: SystemHolidayDto) => {
    if (!confirm(`"${item.holidayDate} ${item.name}" 공휴일을 삭제하시겠습니까?`)) {
      return;
    }
    try {
      await adminHolidaysApi.delete(item.id);
      await loadData();
    } catch (err: any) {
      alert(err?.message || '공휴일 삭제에 실패했습니다.');
    }
  };

  const yearOptions = [
    currentYear - 1,
    currentYear,
    currentYear + 1,
    currentYear + 2,
    currentYear + 3,
  ];

  return (
    <div className="space-y-6">
      <input
        ref={icsInputRef}
        type="file"
        accept=".ics,text/calendar"
        onChange={handleImportIcs}
        className="hidden"
      />

      <PageHeader
        title="공휴일 관리"
        icon={<CalendarDays className="h-6 w-6 text-sky-600" />}
        subtitle="한국천문연구원 특일정보 API 자동 동기화 및 임시·대체공휴일을 관리합니다."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => icsInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-xs transition"
            >
              <Upload className="h-3.5 w-3.5 text-slate-500" />
              <span>.ics 일괄 업로드</span>
            </button>
            <button
              type="button"
              onClick={handleSyncNow}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 shadow-sm transition disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? '동기화 중...' : '천문연 API 즉시 동기화'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setNewDate(`${year}-01-01`);
                setAddModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 shadow-sm transition"
            >
              <Plus className="h-4 w-4" />
              <span>공휴일 추가</span>
            </button>
          </div>
        }
      />

      {/* 동기화 설정 카드 */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              자동 동기화 연동 설정 (1순위: 한국천문연구원 특일정보 API)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              마지막 동기화:{' '}
              <span className="font-medium text-slate-700">
                {settings?.lastSyncedAt
                  ? new Date(settings.lastSyncedAt).toLocaleString('ko-KR')
                  : '기록 없음'}
              </span>
              {settings?.lastSyncStatus && (
                <span className="ml-2 text-sky-600">
                  ({settings.lastSyncStatus})
                </span>
              )}
            </p>
          </div>

          <ToggleSwitch
            checked={autoSyncEnabled}
            onChange={setAutoSyncEnabled}
            label="주기적 자동 동기화 사용"
            color="indigo"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 1순위: 공공데이터포털(KASI) API */}
          <div className="rounded-xl border border-sky-100 bg-sky-50/30 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <KeyRound className="h-3.5 w-3.5 text-sky-600" />
                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700">
                  1순위
                </span>
                <span>공공데이터포털(KASI) API 인증키</span>
                {settings?.hasKasiApiKey ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" />
                    등록됨
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    미등록
                  </span>
                )}
              </label>
              {settings?.hasKasiApiKey && (
                <button
                  type="button"
                  onClick={handleClearApiKey}
                  disabled={savingSettings}
                  className="text-[11px] font-medium text-rose-600 hover:text-rose-700 disabled:opacity-50"
                >
                  인증키 삭제
                </button>
              )}
            </div>
            <input
              type="password"
              autoComplete="new-password"
              value={kasiApiKey}
              onChange={(e) => setKasiApiKey(e.target.value)}
              placeholder={
                settings?.hasKasiApiKey
                  ? '인증키가 등록되어 있습니다 (변경 시에만 새 키 입력)'
                  : 'Decoding 또는 Encoding ServiceKey'
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-mono text-slate-800 focus:border-sky-500 focus:outline-none"
            />
            <p className="text-[11px] leading-relaxed text-slate-500">
              공공데이터포털 <span className="font-medium text-slate-700">한국천문연구원 특일 정보</span> 서비스의{' '}
              <span className="font-medium text-slate-700">ServiceKey</span>만 입력하세요. (API URL은 서버에 기본 내장되어 있어 별도 입력이 필요하지 않습니다.)
            </p>
          </div>

          {/* 2순위: 보조 ICS 피드 URL */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Globe className="h-3.5 w-3.5 text-slate-500" />
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                  2순위 (보조)
                </span>
                <span>외부 ICS 피드 URL (선택 사항)</span>
                {icsFeedUrl.trim() ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    설정됨
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                    미설정
                  </span>
                )}
              </label>
            </div>
            <input
              type="url"
              value={icsFeedUrl}
              onChange={(e) => setIcsFeedUrl(e.target.value)}
              placeholder="https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
            />
            <div className="text-[11px] leading-relaxed text-slate-500 space-y-1">
              <p>
                <span className="font-medium text-slate-700">KASI API 인증키가 없거나 호출이 실패할 때</span> 대신 사용하는{' '}
                <span className="font-medium text-slate-700">표준 iCalendar(.ics) 공개 피드 주소</span>입니다. (공공데이터포털 API 주소를 입력하는 항목이 아닙니다.)
              </p>
              <p className="text-slate-400">
                예: Google 캘린더 대한민국 공휴일 공개 <code>basic.ics</code> URL 입력 또는 상단 &lsquo;.ics 일괄 업로드&rsquo; 사용
              </p>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 transition disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingSettings ? '저장 중...' : '연동 설정 저장'}</span>
          </button>
        </div>
      </form>

      {/* 연도별 공휴일 목록 */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {/* 1단 카드 헤더 (h-12) */}
        <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarDays className="h-4 w-4 text-sky-600 shrink-0" />
            <span className="text-xs font-bold text-slate-900">연도별 공휴일 목록</span>
            <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
              {holidays.length}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5">
              {yearOptions.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setYear(y)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    year === y
                      ? 'bg-white text-sky-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {y}년
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-xs text-slate-400">
            공휴일 목록을 불러오는 중입니다...
          </div>
        ) : holidays.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            {year}년 공휴일 데이터가 없습니다. 상단의 &lsquo;천문연 API 즉시 동기화&rsquo; 또는 &lsquo;공휴일 추가&rsquo;를 이용해 주세요.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                  <th className="px-4 py-3 whitespace-nowrap">날짜</th>
                  <th className="px-4 py-3 whitespace-nowrap">공휴일명</th>
                  <th className="px-4 py-3 whitespace-nowrap">구분</th>
                  <th className="px-4 py-3 whitespace-nowrap">출처</th>
                  <th className="px-4 py-3 whitespace-nowrap">캘린더 노출</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {holidays.map((item) => {
                  const srcMeta = SOURCE_LABELS[item.source] || SOURCE_LABELS.SEED;
                  const dow = new Date(`${item.holidayDate}T00:00:00`).toLocaleDateString(
                    'ko-KR',
                    { weekday: 'short' },
                  );
                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/70 transition ${
                        !item.isActive ? 'opacity-50' : ''
                      }`}
                    >
                      <td className="px-5 py-3 font-mono font-semibold text-slate-800">
                        {item.holidayDate}{' '}
                        <span className="text-slate-400 font-sans">({dow})</span>
                      </td>
                      <td className="px-5 py-3 font-semibold text-slate-900">
                        {item.name}
                      </td>
                      <td className="px-5 py-3">
                        {item.isSubstitute ? (
                          <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                            대체공휴일
                          </span>
                        ) : (
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                            법정/지정
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium ${srcMeta.cls}`}
                        >
                          {srcMeta.label}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(item)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                            item.isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {item.isActive ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" />
                              <span>표시 중</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3 w-3" />
                              <span>숨김</span>
                            </>
                          )}
                        </button>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                          title="삭제"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 공휴일 수동 등록 모달 */}
      <ConsoleModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        closeDisabled={submitting}
        maxWidthClass="max-w-md"
        icon={<CalendarDays className="h-4 w-4" />}
        title="공휴일 / 임시공휴일 등록"
        subtitle="회사 캘린더에 표시할 공휴일을 수동으로 추가합니다."
        footer={
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setAddModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
            >
              취소
            </button>
            <button
              type="submit"
              form="console-holiday-create-form"
              disabled={submitting}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-50"
            >
              {submitting ? '등록 중...' : '등록'}
            </button>
          </>
        }
      >
        <form id="console-holiday-create-form" onSubmit={handleCreateHoliday} className="p-6">
          <div className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
            <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] text-[11px] font-semibold text-[#6e6e73]">
              공휴일 정보
            </div>
            <div className="divide-y divide-black/[0.05] text-[13px]">
              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-20 shrink-0">
                  날짜 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>
              <div className="px-4 py-2.5 flex items-center gap-3">
                <label className="text-[#86868b] text-xs w-20 shrink-0">
                  명칭 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="예: 임시공휴일, 창립기념일"
                  required
                  className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
              </div>
              <div className="px-4 py-3 flex items-center gap-3">
                <span className="text-[#86868b] text-xs w-20 shrink-0">대체공휴일</span>
                <ToggleSwitch
                  checked={newIsSubstitute}
                  onChange={setNewIsSubstitute}
                  label="대체공휴일 여부"
                  color="sky"
                />
              </div>
            </div>
          </div>
        </form>
      </ConsoleModal>
    </div>
  );
}
