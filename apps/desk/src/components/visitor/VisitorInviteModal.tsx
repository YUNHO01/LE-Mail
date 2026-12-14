'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  Clock,
  Laptop,
  Loader2,
  MapPin,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  ContactSearchResultDto,
  VisitorDeviceItem,
  VisitorSiteDto,
  VisitorZoneDto,
} from '@lemail/shared-types';
import { deskApi } from '../../lib/deskApi';
import { visitorApi } from '../../lib/visitorApi';
import { DatePicker } from '../common/DatePicker';
import { SelectDropdown, type SelectDropdownOption } from '../common/SelectDropdown';
import { ToggleSwitch } from '../common/ToggleSwitch';
import { VisitorFacilityTreeSelect } from './VisitorFacilityTreeSelect';

interface VisitorInviteModalProps {
  open: boolean;
  sites: VisitorSiteDto[];
  zones: VisitorZoneDto[];
  onClose: () => void;
  onCreated: () => void;
}

interface InviteVisitorEntry {
  name: string;
  company: string;
  email: string;
  phone: string;
  source?: 'CONTACT' | 'SYSTEM_USER' | 'MANUAL';
}

const TIME_OPTIONS: SelectDropdownOption<string>[] = Array.from({ length: 48 }, (_, idx) => {
  const mins = idx * 30;
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  const val = `${hh}:${mm}`;
  return { value: val, label: val };
});

function formatDurationLabel(startTime: string, endTime: string): string | null {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return null;
  const diff = eh * 60 + em - (sh * 60 + sm);
  if (diff <= 0) return null;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h > 0 && m > 0) return `${h}시간 ${m}분`;
  if (h > 0) return `${h}시간`;
  return `${m}분`;
}

export const VisitorInviteModal: React.FC<VisitorInviteModalProps> = ({
  open,
  sites,
  zones,
  onClose,
  onCreated,
}) => {
  const [siteId, setSiteId] = useState('');
  const [zoneId, setZoneId] = useState('');

  // 다중 방문객 (주소록 검색 + 직접 입력)
  const [visitors, setVisitors] = useState<InviteVisitorEntry[]>([]);
  const [contactQuery, setContactQuery] = useState('');
  const [contactResults, setContactResults] = useState<ContactSearchResultDto[]>([]);
  const [searchingContacts, setSearchingContacts] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualCompany, setManualCompany] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualPhone, setManualPhone] = useState('');

  const [purpose, setPurpose] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:00');
  const [devices, setDevices] = useState<VisitorDeviceItem[]>([]);
  const [bookFacility, setBookFacility] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultSite = sites[0]?.id || '';
    setSiteId(defaultSite);
    const defaultZone = zones.find((z) => z.siteId === defaultSite)?.id || zones[0]?.id || '';
    setZoneId(defaultZone);
    setVisitors([]);
    setContactQuery('');
    setContactResults([]);
    setManualOpen(false);
    setManualName('');
    setManualCompany('');
    setManualEmail('');
    setManualPhone('');
    setPurpose('');
    setVehicleNumber('');
    setVisitDate(new Date().toISOString().slice(0, 10));
    setStartTime('10:00');
    setEndTime('11:00');
    setDevices([]);
    setBookFacility(false);
    setError(null);
  }, [open, sites, zones]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, submitting, onClose]);

  useEffect(() => {
    const q = contactQuery.trim();
    if (!open || !q) {
      setContactResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingContacts(true);
      try {
        const res = await deskApi.searchContacts(q);
        if (!cancelled) setContactResults(res);
      } catch {
        if (!cancelled) setContactResults([]);
      } finally {
        if (!cancelled) setSearchingContacts(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, contactQuery]);

  if (!open) return null;

  const selectedZone = zones.find((z) => z.id === zoneId);
  const durationLabel = formatDurationLabel(startTime, endTime);

  const addContactVisitor = (c: ContactSearchResultDto) => {
    const normEmail = c.email.trim().toLowerCase();
    if (visitors.some((v) => v.email.trim().toLowerCase() === normEmail)) {
      setContactQuery('');
      setContactResults([]);
      return;
    }
    setVisitors((prev) => [
      ...prev,
      {
        name: c.name,
        company: c.company || c.department || '',
        email: c.email,
        phone: c.phone || '',
        source: c.source,
      },
    ]);
    setContactQuery('');
    setContactResults([]);
  };

  const handleAddManualVisitor = () => {
    if (!manualName.trim() || !manualEmail.trim() || !manualPhone.trim()) {
      setError('직접 추가 시 방문자 이름, 이메일, 연락처는 필수입니다.');
      return;
    }
    const normEmail = manualEmail.trim().toLowerCase();
    if (visitors.some((v) => v.email.trim().toLowerCase() === normEmail)) {
      setError('이미 추가된 이메일입니다.');
      return;
    }
    setError(null);
    setVisitors((prev) => [
      ...prev,
      {
        name: manualName.trim(),
        company: manualCompany.trim(),
        email: manualEmail.trim(),
        phone: manualPhone.trim(),
        source: 'MANUAL',
      },
    ]);
    setManualName('');
    setManualCompany('');
    setManualEmail('');
    setManualPhone('');
    setManualOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteId || !zoneId || !purpose.trim()) {
      setError('방문 시설과 방문 목적은 필수입니다.');
      return;
    }
    if (visitors.length === 0) {
      setError('주소록 검색 또는 직접 입력으로 최소 1명 이상의 방문객을 추가해 주세요.');
      return;
    }
    const missingContact = visitors.find((v) => !v.name.trim() || !v.email.trim() || !v.phone.trim());
    if (missingContact) {
      setError(`'${missingContact.name || missingContact.email}' 방문객의 연락처(및 이메일)를 입력해 주세요.`);
      return;
    }
    if (!durationLabel) {
      setError('종료 시각은 시작 시각보다 이후여야 합니다.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const plannedStartAt = new Date(`${visitDate}T${startTime}:00`).toISOString();
      const plannedEndAt = new Date(`${visitDate}T${endTime}:00`).toISOString();
      const validDevices = devices.filter((d) => d.name.trim());

      for (let i = 0; i < visitors.length; i += 1) {
        const v = visitors[i];
        await visitorApi.createInvite({
          siteId,
          zoneId,
          visitorName: v.name.trim(),
          visitorCompany: v.company.trim() || null,
          visitorEmail: v.email.trim(),
          visitorPhone: v.phone.trim(),
          purpose: purpose.trim(),
          vehicleNumber: vehicleNumber.trim() || null,
          devices: validDevices,
          plannedStartAt,
          plannedEndAt,
          bookFacility: i === 0 ? bookFacility : false,
        });
      }
      window.dispatchEvent(new Event('visitor:refresh'));
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '방문 초청 등록에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header (BookingCreateModal.tsx 동일 규격) */}
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
              <CalendarPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-[#1d1d1f]">방문객 사전 초청 등록</h2>
              <p className="text-[11px] text-[#6e6e73]">
                주소록 검색 또는 직접 입력으로 여러 방문객을 한 번에 초청합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#86868b] transition hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body + Sticky Footer */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* Error Banner */}
            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-0.5">
                  <p className="font-semibold">입력 또는 요청 오류</p>
                  <p className="leading-relaxed">{error}</p>
                </div>
              </div>
            )}

            {/* Info Banner */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <MapPin className="h-3.5 w-3.5 text-sky-600" />
                <span>
                  {selectedZone
                    ? `${selectedZone.siteName || '방문 그룹'} · ${selectedZone.name}`
                    : '방문 장소 선택'}
                </span>
              </div>
              <p className="mt-1 text-[11px] opacity-90">
                초청 등록 시 내 캘린더 일정에 자동 등록되며, 승인 시 각 방문객에게 QR 패스 링크가 발송됩니다.
              </p>
            </div>

            {/* Facility Tree Select */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                방문 시설 <span className="text-[#ff3b30]">*</span>
              </label>
              <VisitorFacilityTreeSelect
                sites={sites}
                zones={zones}
                value={zoneId}
                onChange={(selectedZoneId, selectedSiteId) => {
                  setZoneId(selectedZoneId);
                  setSiteId(selectedSiteId);
                }}
                headerLabel="방문 시설 선택"
                placeholder="방문 시설을 선택하세요"
                size="md"
                fullWidth
              />
              <div className="mt-2 flex items-center justify-between rounded-xl border border-black/[0.06] bg-[#f5f5f7]/50 px-3 py-2">
                <div>
                  <div className="text-[11px] font-semibold text-[#1d1d1f]">선택한 시설 동시 예약</div>
                  <div className="text-[10px] text-[#86868b]">
                    ON 시 방문 시간에 맞춰 해당 시설(회의실) 예약도 함께 등록합니다.
                  </div>
                </div>
                <ToggleSwitch
                  size="sm"
                  checked={bookFacility}
                  onChange={setBookFacility}
                  showStatusText={false}
                />
              </div>
            </div>

            {/* Date & Time Row */}
            <div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                    방문 날짜 <span className="text-[#ff3b30]">*</span>
                  </label>
                  <DatePicker
                    size="sm"
                    value={visitDate}
                    onChange={setVisitDate}
                    placeholder="방문 날짜"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                    시작 시각 <span className="text-[#ff3b30]">*</span>
                  </label>
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={startTime}
                    options={TIME_OPTIONS}
                    onChange={setStartTime}
                    triggerIcon={<Clock className="h-3.5 w-3.5 text-[#6e6e73]" />}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                    종료 시각 <span className="text-[#ff3b30]">*</span>
                  </label>
                  <SelectDropdown
                    size="sm"
                    fullWidth
                    value={endTime}
                    options={TIME_OPTIONS}
                    onChange={setEndTime}
                    triggerIcon={<Clock className="h-3.5 w-3.5 text-[#6e6e73]" />}
                  />
                </div>
              </div>
              {durationLabel && (
                <p className="mt-1.5 text-[11px] text-[#6e6e73]">
                  방문 시간: <span className="font-semibold text-[#1d1d1f]">{durationLabel}</span>
                </p>
              )}
            </div>

            {/* Visitors Multi-Select (주소록 검색 + 다중 추가 + 직접 입력) */}
            <div className="space-y-2.5 rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f]">
                  <Users className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>
                    초청 방문객 <span className="text-[#ff3b30]">*</span>
                  </span>
                  <span className="rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10px] font-bold text-[#0071e3]">
                    {visitors.length}명
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setManualOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.03] transition"
                >
                  <UserPlus className="h-3 w-3 text-[#0071e3]" />
                  <span>{manualOpen ? '직접 입력 닫기' : '직접 입력 추가'}</span>
                </button>
              </div>

              {/* 주소록 검색 */}
              <div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
                  <input
                    type="text"
                    value={contactQuery}
                    onChange={(e) => setContactQuery(e.target.value)}
                    placeholder="이름 또는 이메일로 주소록·사내 검색..."
                    className="h-8 w-full rounded-lg border border-black/[0.1] bg-white pl-8 pr-8 text-xs text-[#1d1d1f] placeholder-[#86868b] outline-none transition focus:border-[#0071e3]"
                  />
                  {searchingContacts && (
                    <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0071e3]" />
                  )}
                </div>

                {contactResults.length > 0 && (
                  <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-black/[0.08] bg-white shadow-md divide-y divide-black/[0.05]">
                    {contactResults.map((c) => {
                      const alreadyAdded = visitors.some(
                        (v) => v.email.trim().toLowerCase() === c.email.trim().toLowerCase(),
                      );
                      const subInfo = Array.from(
                        new Set([c.company, c.department].filter(Boolean)),
                      ).join(' · ');
                      const isContact = c.source === 'CONTACT';
                      return (
                        <button
                          key={`${c.source}-${c.id}`}
                          type="button"
                          onClick={() => addContactVisitor(c)}
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#0071e3]/[0.05] transition"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate">
                              <span className="font-semibold text-[#1d1d1f]">{c.name}</span>
                              <span className="ml-1.5 text-[11px] text-[#6e6e73]">{c.email}</span>
                            </div>
                            {(subInfo || c.phone) && (
                              <div className="mt-0.5 truncate text-[10px] text-[#86868b]">
                                {[subInfo, c.phone].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                          <span
                            className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              alreadyAdded
                                ? 'border border-emerald-200/70 bg-emerald-50 text-emerald-700'
                                : isContact
                                  ? 'bg-black/[0.05] text-[#6e6e73]'
                                  : 'border border-sky-200/70 bg-sky-50 text-[#0071e3]'
                            }`}
                          >
                            {alreadyAdded ? '추가됨' : isContact ? '주소록' : '사내'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 직접 입력 폼 */}
              {manualOpen && (
                <div className="rounded-lg border border-black/[0.08] bg-white p-3 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="방문자 이름 *"
                      className="rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={manualCompany}
                      onChange={(e) => setManualCompany(e.target.value)}
                      placeholder="소속 회사/기관 (선택)"
                      className="rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                    <input
                      type="email"
                      value={manualEmail}
                      onChange={(e) => setManualEmail(e.target.value)}
                      placeholder="이메일 *"
                      className="rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={manualPhone}
                      onChange={(e) => setManualPhone(e.target.value)}
                      placeholder="연락처 * (010-1234-5678)"
                      className="rounded-lg border border-black/[0.12] px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAddManualVisitor}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0077ed]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>방문객 목록에 추가</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 추가된 방문객 목록 */}
              {visitors.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {visitors.map((v, idx) => (
                    <div
                      key={`${v.email}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/[0.08] bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              v.source === 'SYSTEM_USER'
                                ? 'border border-sky-200/70 bg-sky-50 text-[#0071e3]'
                                : 'bg-black/[0.05] text-[#6e6e73]'
                            }`}
                          >
                            {v.source === 'SYSTEM_USER'
                              ? '사내'
                              : v.source === 'CONTACT'
                                ? '주소록'
                                : '직접입력'}
                          </span>
                          <span className="font-semibold text-[#1d1d1f]">{v.name}</span>
                          {v.company && (
                            <span className="text-[11px] text-[#6e6e73]">({v.company})</span>
                          )}
                          <span className="text-[11px] text-[#86868b]">{v.email}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-[10px] text-[#86868b]">연락처:</span>
                          <input
                            type="text"
                            value={v.phone}
                            onChange={(e) => {
                              const next = [...visitors];
                              next[idx] = { ...next[idx], phone: e.target.value };
                              setVisitors(next);
                            }}
                            placeholder="010-0000-0000 (필수)"
                            className="h-6 w-36 rounded border border-black/[0.1] px-2 text-[11px] text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setVisitors(visitors.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1 text-[#86868b] hover:bg-rose-50 hover:text-rose-600 transition"
                        title="제거"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Purpose & Vehicle */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                  방문 목적 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="예: 프로젝트 미팅"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                  차량번호
                </label>
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="예: 12가3456 (선택)"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
            </div>

            {/* Devices Section Card */}
            <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f]">
                  <Laptop className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>반입 물품 (노트북/저장매체 등)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDevices([...devices, { name: '', serialNumber: '' }])}
                  className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.03] transition"
                >
                  <Plus className="h-3 w-3" />
                  <span>물품 추가</span>
                </button>
              </div>
              {devices.length === 0 ? (
                <p className="text-[11px] text-[#86868b]">
                  노트북·저장매체 등 반입 물품이 있는 경우 추가해 주세요.
                </p>
              ) : (
                <div className="space-y-2">
                  {devices.map((d, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={d.name}
                        onChange={(e) => {
                          const next = [...devices];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setDevices(next);
                        }}
                        placeholder="품명 (예: 노트북)"
                        className="flex-1 rounded-xl border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={d.serialNumber || ''}
                        onChange={(e) => {
                          const next = [...devices];
                          next[idx] = { ...next[idx], serialNumber: e.target.value };
                          setDevices(next);
                        }}
                        placeholder="시리얼번호 (선택)"
                        className="flex-1 rounded-xl border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setDevices(devices.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1.5 text-[#86868b] hover:bg-rose-50 hover:text-rose-600 transition"
                        aria-label="물품 삭제"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-8 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0077ed] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {submitting
                  ? '등록 중...'
                  : visitors.length > 1
                    ? `${visitors.length}명 초청 등록하기`
                    : '초청 등록하기'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
