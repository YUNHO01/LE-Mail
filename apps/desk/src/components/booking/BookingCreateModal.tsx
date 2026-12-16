'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CalendarCheck2,
  Check,
  Clock,
  FileText,
  Info,
  Loader2,
  Repeat,
  Search,
  ShieldCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type {
  CreateFacilityBookingResponse,
  FacilityDto,
  VisitorSiteDto,
  VisitorZoneDto,
} from '@lemail/shared-types';
import { FacilityApiError, facilityApi } from '../../lib/facilityApi';
import { deskApi } from '../../lib/deskApi';
import { DatePicker } from '../common/DatePicker';
import { SelectDropdown, type SelectDropdownOption } from '../common/SelectDropdown';
import { ToggleSwitch } from '../common/ToggleSwitch';
import { VisitorFacilityTreeSelect } from '../visitor/VisitorFacilityTreeSelect';
import type { SlotRangeSelection } from './FacilityTimelineGrid';

export interface BookingCreateModalProps {
  open: boolean;
  initialSelection: SlotRangeSelection | null;
  facilities: FacilityDto[];
  onClose: () => void;
  onCreated: (res: CreateFacilityBookingResponse, facility: FacilityDto) => void;
  onConflict?: () => void;
}

interface DeskUserOption {
  id: string;
  name: string;
  email: string;
  company?: string | null;
  department?: string | null;
  phone?: string | null;
  source?: 'SYSTEM_USER' | 'CONTACT';
}

type RecurrenceFreq = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

const RECURRENCE_FREQ_OPTIONS: SelectDropdownOption<RecurrenceFreq>[] = [
  { value: 'WEEKLY', label: '매주' },
  { value: 'BIWEEKLY', label: '격주 (2주마다)' },
  { value: 'MONTHLY', label: '매월' },
];

const RECURRENCE_COUNT_OPTIONS: SelectDropdownOption<string>[] = Array.from(
  { length: 11 },
  (_, idx) => {
    const n = idx + 2;
    return { value: String(n), label: `${n}회` };
  },
);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getTodayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function parseHhmmToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToHhmm(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function buildIsoFromDateAndHhmm(dateYmd: string, hhmm: string): string {
  const [y, m, d] = dateYmd.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  return dt.toISOString();
}

function formatDurationText(mins: number): string {
  if (mins <= 0) return '0분';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

export const BookingCreateModal: React.FC<BookingCreateModalProps> = ({
  open,
  initialSelection,
  facilities,
  onClose,
  onCreated,
  onConflict,
}) => {
  const [facilityId, setFacilityId] = useState<string>('');
  const [date, setDate] = useState<string>(getTodayYmd);
  const [startTime, setStartTime] = useState<string>('09:00');
  const [endTime, setEndTime] = useState<string>('10:00');
  const [title, setTitle] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [attendeeCountInput, setAttendeeCountInput] = useState<string>('1');

  // Attendee autocomplete state (SYSTEM_USER + CONTACT via searchContacts)
  const [searchingContacts, setSearchingContacts] = useState(false);
  const [attendeeSearch, setAttendeeSearch] = useState('');
  const [selectedAttendees, setSelectedAttendees] = useState<DeskUserOption[]>([]);
  const [attendeeDropdownOpen, setAttendeeDropdownOpen] = useState(false);
  const [contactCandidates, setContactCandidates] = useState<DeskUserOption[]>([]);

  // Recurrence state
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceFreq, setRecurrenceFreq] = useState<RecurrenceFreq>('WEEKLY');
  const [recurrenceCount, setRecurrenceCount] = useState<string>('4');

  // Submit & error state
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isConflictError, setIsConflictError] = useState(false);

  const todayYmd = useMemo(() => getTodayYmd(), []);

  const activeFacilities = useMemo(
    () => facilities.filter((f) => f.status === 'ACTIVE'),
    [facilities],
  );

  const selectedFacility = useMemo(
    () =>
      facilities.find((f) => f.id === facilityId) ??
      activeFacilities[0] ??
      null,
    [facilities, facilityId, activeFacilities],
  );

  // Sync form state when modal opens with a new initialSelection
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setIsConflictError(false);
    setTitle('');
    setPurpose('');
    setSelectedAttendees([]);
    setAttendeeSearch('');
    setContactCandidates([]);
    setSearchingContacts(false);
    setAttendeeCountInput('1');
    setAttendeeDropdownOpen(false);
    setIsRecurring(false);
    setRecurrenceFreq('WEEKLY');
    setRecurrenceCount('4');

    if (initialSelection) {
      setFacilityId(initialSelection.facility.id);
      setDate(initialSelection.date);
      setStartTime(initialSelection.startTime);
      setEndTime(initialSelection.endTime);
    } else if (activeFacilities.length > 0) {
      setFacilityId(activeFacilities[0].id);
      setDate(todayYmd);
      setStartTime('09:00');
      setEndTime('10:00');
    }
  }, [open, initialSelection, activeFacilities, todayYmd]);

  // Esc key to close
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

  const facilityOptions: SelectDropdownOption<string>[] = useMemo(
    () =>
      facilities.map((f) => ({
        value: f.id,
        label:
          f.status === 'ACTIVE'
            ? `${f.name}${f.location ? ` (${f.location})` : ''}`
            : `${f.name} [${f.status === 'MAINTENANCE' ? '점검중' : '비활성'}]`,
        disabled: f.status !== 'ACTIVE',
      })),
    [facilities],
  );

  useEffect(() => {
    const q = attendeeSearch.trim();
    if (!open || !q) {
      setContactCandidates([]);
      setSearchingContacts(false);
      return;
    }
    let cancelled = false;
    setSearchingContacts(true);
    const timer = setTimeout(async () => {
      try {
        const res = await deskApi.searchContacts(q);
        if (!cancelled) {
          setContactCandidates(
            res.map((c) => ({
              id: c.source === 'SYSTEM_USER' ? c.id : `contact:${c.email}`,
              name: c.name,
              email: c.email,
              company: c.company,
              department: c.department,
              phone: c.phone,
              source: c.source,
            })),
          );
        }
      } catch {
        if (!cancelled) setContactCandidates([]);
      } finally {
        if (!cancelled) setSearchingContacts(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, attendeeSearch]);

  const { facilityTreeSites, facilityTreeZones } = useMemo(() => {
    const groupMap = new Map<string, VisitorSiteDto>();
    const zones: VisitorZoneDto[] = [];
    for (const f of facilities) {
      if (f.status !== 'ACTIVE') continue;
      const gid = f.groupId || 'ungrouped';
      const gname = f.groupName || '기타 시설';
      if (!groupMap.has(gid)) {
        groupMap.set(gid, {
          id: gid,
          tenantId: f.tenantId,
          name: gname,
          code: null,
          address: null,
          description: null,
          isActive: true,
          sortOrder: 0,
          createdAt: '',
          updatedAt: '',
        });
      }
      zones.push({
        id: f.id,
        tenantId: f.tenantId,
        siteId: gid,
        siteName: gname,
        name: f.location ? `${f.name} (${f.location})` : f.name,
        code: f.code,
        securityLevel: 'GENERAL' as VisitorZoneDto['securityLevel'],
        description: f.description,
        isActive: true,
        sortOrder: f.sortOrder,
        createdAt: '',
        updatedAt: '',
      });
    }
    return { facilityTreeSites: Array.from(groupMap.values()), facilityTreeZones: zones };
  }, [facilities]);

  const operatingStartMins = useMemo(() => {
    const parsed = parseHhmmToMinutes(selectedFacility?.operatingStartTime);
    return parsed ?? 0;
  }, [selectedFacility?.operatingStartTime]);

  const operatingEndMins = useMemo(() => {
    const parsed = parseHhmmToMinutes(selectedFacility?.operatingEndTime);
    return parsed ?? 24 * 60;
  }, [selectedFacility?.operatingEndTime]);

  const startTimeOptions: SelectDropdownOption<string>[] = useMemo(() => {
    const opts: SelectDropdownOption<string>[] = [];
    for (let mins = 0; mins < 24 * 60; mins += 30) {
      const hhmm = minutesToHhmm(mins);
      const outsideOperating =
        mins < operatingStartMins || mins >= operatingEndMins;
      opts.push({
        value: hhmm,
        label: hhmm,
        disabled: outsideOperating,
      });
    }
    return opts;
  }, [operatingStartMins, operatingEndMins]);

  const startMins = useMemo(
    () => parseHhmmToMinutes(startTime) ?? 9 * 60,
    [startTime],
  );
  const endMins = useMemo(
    () => parseHhmmToMinutes(endTime) ?? 10 * 60,
    [endTime],
  );

  const endTimeOptions: SelectDropdownOption<string>[] = useMemo(() => {
    const opts: SelectDropdownOption<string>[] = [];
    for (let mins = 30; mins <= 24 * 60; mins += 30) {
      const hhmm = minutesToHhmm(mins);
      const invalidRange = mins <= startMins;
      const outsideOperating =
        mins <= operatingStartMins || mins > operatingEndMins;
      opts.push({
        value: hhmm,
        label: hhmm,
        disabled: invalidRange || outsideOperating,
      });
    }
    return opts;
  }, [startMins, operatingStartMins, operatingEndMins]);

  const handleStartTimeChange = useCallback(
    (nextStart: string) => {
      setStartTime(nextStart);
      const nextStartM = parseHhmmToMinutes(nextStart) ?? 0;
      const curEndM = parseHhmmToMinutes(endTime) ?? 0;
      if (curEndM <= nextStartM) {
        const candidate = Math.min(nextStartM + 60, operatingEndMins);
        const fallback = Math.min(nextStartM + 30, 24 * 60);
        setEndTime(minutesToHhmm(candidate > nextStartM ? candidate : fallback));
      }
    },
    [endTime, operatingEndMins],
  );

  const maxDateYmd = useMemo(() => {
    if (!selectedFacility) return undefined;
    if (selectedFacility.maxAdvanceDays < 0) return undefined;
    return addDaysYmd(todayYmd, selectedFacility.maxAdvanceDays);
  }, [selectedFacility, todayYmd]);

  const durationMins = endMins - startMins;
  const exceedsMaxDuration =
    Boolean(selectedFacility) &&
    (selectedFacility?.maxDurationMinutes ?? 0) > 0 &&
    durationMins > (selectedFacility?.maxDurationMinutes ?? 0);

  const parsedAttendeeCount = useMemo(() => {
    const n = Number(attendeeCountInput);
    if (!Number.isFinite(n) || n < 1) return null;
    return Math.floor(n);
  }, [attendeeCountInput]);

  const exceedsCapacity =
    Boolean(selectedFacility?.capacity) &&
    parsedAttendeeCount !== null &&
    parsedAttendeeCount > (selectedFacility?.capacity ?? 0);

  const filteredUsers = useMemo(() => {
    const q = attendeeSearch.trim().toLowerCase();
    if (!q) return [];
    const selectedIds = new Set(selectedAttendees.map((u) => u.id));
    const merged: DeskUserOption[] = [];
    const seenEmails = new Set<string>();
    for (const u of contactCandidates) {
      const emailKey = u.email.toLowerCase();
      if (seenEmails.has(emailKey)) continue;
      seenEmails.add(emailKey);
      merged.push(u);
    }
    return merged
      .map((u) => ({ ...u, selected: selectedIds.has(u.id) }))
      .slice(0, 15);
  }, [contactCandidates, attendeeSearch, selectedAttendees]);

  const toggleAttendee = useCallback((user: DeskUserOption) => {
    setSelectedAttendees((prev) => {
      const exists = prev.some((u) => u.id === user.id);
      const next = exists
        ? prev.filter((u) => u.id !== user.id)
        : [...prev, user];
      setAttendeeCountInput(String(Math.max(1, next.length)));
      return next;
    });
  }, []);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsConflictError(false);

    if (!selectedFacility) {
      setErrorMsg('예약 가능한 시설을 선택해 주세요.');
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg('예약 제목을 입력해 주세요.');
      return;
    }
    if (trimmedTitle.length > 200) {
      setErrorMsg('예약 제목은 200자 이내로 입력해 주세요.');
      return;
    }
    if (!date) {
      setErrorMsg('예약 날짜를 선택해 주세요.');
      return;
    }
    if (endMins <= startMins) {
      setErrorMsg('종료 시각은 시작 시각보다 이후여야 합니다.');
      return;
    }
    if (exceedsMaxDuration) {
      setErrorMsg(
        `이 시설의 최대 이용 시간(${selectedFacility.maxDurationMinutes}분)을 초과했습니다.`,
      );
      return;
    }

    const startAtIso = buildIsoFromDateAndHhmm(date, startTime);
    const endAtIso = buildIsoFromDateAndHhmm(date, endTime);
    if (new Date(startAtIso).getTime() <= Date.now()) {
      setErrorMsg('과거 시간대로는 예약할 수 없습니다.');
      return;
    }

    const trimmedPurpose = purpose.trim();
    const attendeeLine =
      selectedAttendees.length > 0
        ? `참석자: ${selectedAttendees.map((u) => u.name).join(', ')}`
        : '';
    const combinedPurpose = [trimmedPurpose, attendeeLine]
      .filter(Boolean)
      .join('\n\n');

    const recurrenceRule =
      selectedFacility.allowRecurring && isRecurring
        ? `FREQ=${recurrenceFreq};COUNT=${recurrenceCount}`
        : null;

    const externalAttendees = selectedAttendees
      .filter((u) => u.id.startsWith('contact:'))
      .map((u) => ({ name: u.name, email: u.email }));

    setSubmitting(true);
    try {
      const res = await facilityApi.createBooking({
        facilityId: selectedFacility.id,
        title: trimmedTitle,
        purpose: combinedPurpose || null,
        attendeeCount: parsedAttendeeCount,
        startAt: startAtIso,
        endAt: endAtIso,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul',
        recurrenceRule,
        externalAttendees: externalAttendees.length > 0 ? externalAttendees : undefined,
      });
      onCreated(res, selectedFacility);
    } catch (err) {
      if (err instanceof FacilityApiError && err.status === 409) {
        setIsConflictError(true);
        setErrorMsg(
          '선택한 시간대에 방금 다른 예약이 등록되었습니다. 다른 시간대를 선택해 주세요.',
        );
        onConflict?.();
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : '예약 신청에 실패했습니다.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
              <CalendarCheck2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-[#1d1d1f]">
                시설 예약 신청
              </h2>
              <p className="text-[11px] text-[#6e6e73]">
                예약 시간과 목적을 입력해 시설을 신청합니다.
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

        {/* Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col min-h-0 overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* Error / Conflict Banner */}
            {errorMsg && (
              <div
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                  isConflictError
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {isConflictError ? '예약 시간 충돌' : '입력 또는 요청 오류'}
                  </p>
                  <p className="leading-relaxed">{errorMsg}</p>
                </div>
              </div>
            )}

            {/* Policy Banner */}
            {selectedFacility && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  selectedFacility.approvalPolicy === 'INSTANT'
                    ? 'border-sky-200 bg-sky-50/70 text-sky-900'
                    : 'border-amber-200 bg-amber-50/70 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {selectedFacility.approvalPolicy === 'INSTANT' ? (
                    <>
                      <Zap className="h-3.5 w-3.5 text-sky-600" />
                      <span>즉시 확정 시설</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                      <span>담당자 승인 필요 시설</span>
                    </>
                  )}
                </div>
                <p className="mt-1 text-[11px] opacity-90">
                  {selectedFacility.approvalPolicy === 'INSTANT'
                    ? '시간 충돌이 없으면 신청 즉시 예약이 확정됩니다.'
                    : '신청 시 "승인 대기" 상태가 되며, 시설 담당자 또는 관리자의 승인 후 확정됩니다.'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-medium">
                  <span className="rounded-md bg-white/80 px-2 py-0.5 border border-black/[0.06]">
                    운영시간:{' '}
                    {selectedFacility.operatingStartTime &&
                    selectedFacility.operatingEndTime
                      ? `${selectedFacility.operatingStartTime} ~ ${selectedFacility.operatingEndTime}`
                      : '24시간'}
                  </span>
                  <span className="rounded-md bg-white/80 px-2 py-0.5 border border-black/[0.06]">
                    사전 예약:{' '}
                    {selectedFacility.maxAdvanceDays === 0
                      ? '당일만'
                      : `최대 ${selectedFacility.maxAdvanceDays}일 전`}
                  </span>
                  <span className="rounded-md bg-white/80 px-2 py-0.5 border border-black/[0.06]">
                    최대 이용:{' '}
                    {selectedFacility.maxDurationMinutes === 0
                      ? '제한 없음'
                      : formatDurationText(selectedFacility.maxDurationMinutes)}
                  </span>
                  {selectedFacility.capacity && (
                    <span className="rounded-md bg-white/80 px-2 py-0.5 border border-black/[0.06]">
                      정원: {selectedFacility.capacity}명
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* 1. 제목 카드 */}
            <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>제목 <span className="text-rose-500">*</span></span>
                </span>
              </div>
              <div className="p-3.5">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  placeholder="예: 주간 스프린트 리뷰 회의"
                  required
                  className="h-[38px] w-full rounded-xl border border-black/[0.12] bg-white px-3 text-sm text-[#1d1d1f] placeholder-[#86868b] outline-none transition focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15"
                />
              </div>
            </div>

            {/* 2. 일정 카드 */}
            <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>일정 <span className="text-rose-500">*</span></span>
                </span>
                <span className="text-[11px] font-medium text-[#6e6e73]">
                  이용 시간:{' '}
                  <strong className="text-[#1d1d1f]">
                    {durationMins > 0 ? formatDurationText(durationMins) : '확인 필요'}
                  </strong>
                </span>
              </div>
              <div className="p-3.5 space-y-2">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <span className="mb-1 block text-[11px] font-medium text-[#6e6e73]">날짜</span>
                    <DatePicker
                      value={date}
                      onChange={setDate}
                      minDate={todayYmd}
                      maxDate={maxDateYmd}
                      size="md"
                    />
                  </div>

                  <div>
                    <span className="mb-1 block text-[11px] font-medium text-[#6e6e73]">시작 시각</span>
                    <SelectDropdown
                      options={startTimeOptions}
                      value={startTime}
                      onChange={handleStartTimeChange}
                      triggerIcon={<Clock className="h-3.5 w-3.5 text-[#6e6e73]" />}
                      size="md"
                      fullWidth
                    />
                  </div>

                  <div>
                    <span className="mb-1 block text-[11px] font-medium text-[#6e6e73]">종료 시각</span>
                    <SelectDropdown
                      options={endTimeOptions}
                      value={endTime}
                      onChange={setEndTime}
                      triggerIcon={<Clock className="h-3.5 w-3.5 text-[#6e6e73]" />}
                      size="md"
                      fullWidth
                    />
                  </div>
                </div>

                {exceedsMaxDuration && selectedFacility && (
                  <p className="text-[11px] font-medium text-rose-600">
                    최대 이용 시간({formatDurationText(selectedFacility.maxDurationMinutes)}) 초과
                  </p>
                )}
              </div>
            </div>

            {/* 3. 시설 카드 */}
            <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                <span className="flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>시설 <span className="text-rose-500">*</span></span>
                </span>
              </div>
              <div className="p-3.5">
                <VisitorFacilityTreeSelect
                  sites={facilityTreeSites}
                  zones={facilityTreeZones}
                  value={facilityId}
                  onChange={(selectedFacilityId) => setFacilityId(selectedFacilityId)}
                  headerLabel="시설 선택"
                  placeholder="시설을 선택하세요"
                  size="md"
                  fullWidth
                />
              </div>
            </div>

            {/* 4. 참석자 카드 */}
            <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                <span className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>참석자</span>
                </span>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-normal text-[#6e6e73]">총 인원</span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={attendeeCountInput}
                    onChange={(e) => setAttendeeCountInput(e.target.value)}
                    className="h-7 w-16 rounded-lg border border-black/[0.1] bg-white px-2 text-center text-xs font-medium text-[#1d1d1f] outline-none focus:border-[#0071e3]"
                  />
                  <span className="text-[11px] font-normal text-[#6e6e73]">명</span>
                </div>
              </div>
              <div className="p-3.5 space-y-2">

              {exceedsCapacity && selectedFacility?.capacity && (
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    시설 수용 정원({selectedFacility.capacity}명)을 초과했습니다.
                  </span>
                </div>
              )}

              {/* Search input */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
                <input
                  type="text"
                  value={attendeeSearch}
                  onFocus={() => {
                    if (attendeeSearch.trim().length > 0) {
                      setAttendeeDropdownOpen(true);
                    }
                  }}
                  onChange={(e) => {
                    const next = e.target.value;
                    setAttendeeSearch(next);
                    setAttendeeDropdownOpen(next.trim().length > 0);
                  }}
                  placeholder="이름 또는 이메일로 참석자 검색..."
                  className="h-8 w-full rounded-lg border border-black/[0.1] bg-white pl-8 pr-10 text-xs text-[#1d1d1f] placeholder-[#86868b] outline-none transition focus:border-[#0071e3]"
                />
                <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                  {searchingContacts && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
                  )}
                  {attendeeDropdownOpen && attendeeSearch.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAttendeeDropdownOpen(false)}
                      className="text-[10px] font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
                    >
                      닫기
                    </button>
                  )}
                </div>
              </div>

              {/* Candidate list */}
              {attendeeDropdownOpen && attendeeSearch.trim().length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-lg border border-black/[0.08] bg-white divide-y divide-black/[0.05]">
                  {searchingContacts && (
                    <div className="flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] text-[#86868b]">
                      <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                      <span>참석자 조회 중...</span>
                    </div>
                  )}
                  {!searchingContacts && filteredUsers.length === 0 ? (
                    <div className="px-3 py-2 text-center text-[11px] text-[#86868b]">
                      일치하는 사용자가 없습니다.
                    </div>
                  ) : (
                    filteredUsers.map((u) => {
                      const subInfo = Array.from(
                        new Set([u.company, u.department].filter(Boolean)),
                      ).join(' · ');
                      const isContact = u.source === 'CONTACT';
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => toggleAttendee(u)}
                          className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition ${
                            u.selected
                              ? 'bg-[#0071e3]/8 text-[#0071e3]'
                              : 'text-[#1d1d1f] hover:bg-[#0071e3]/[0.05]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate">
                              <span className="font-semibold">{u.name}</span>
                              <span className="ml-1.5 text-[11px] text-[#6e6e73]">
                                {u.email}
                              </span>
                            </div>
                            {(subInfo || u.phone) && (
                              <div className="mt-0.5 truncate text-[10px] text-[#86868b]">
                                {[subInfo, u.phone].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                          <div className="ml-2 flex shrink-0 items-center gap-1.5">
                            {u.selected && <Check className="h-3.5 w-3.5 text-[#0071e3]" />}
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                isContact
                                  ? 'bg-black/[0.05] text-[#6e6e73]'
                                  : 'border border-sky-200/70 bg-sky-50 text-[#0071e3]'
                              }`}
                            >
                              {isContact ? '주소록' : '사내'}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {/* Selected chips */}
              {selectedAttendees.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {selectedAttendees.map((u) => {
                    const aff = u.company || u.department;
                    return (
                      <span
                        key={u.id}
                        className="inline-flex items-center gap-1 rounded-full border border-[#0071e3]/20 bg-[#0071e3]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#0071e3]"
                        title={`${u.name} (${u.email})${aff ? ` - ${aff}` : ''}`}
                      >
                        <span className="rounded bg-white/80 px-1 py-px text-[9px] font-semibold text-[#0071e3]">
                          {u.source === 'CONTACT' ? '주소록' : '사내'}
                        </span>
                        <span>{u.name}</span>
                        {aff && <span className="text-[10px] opacity-80">({aff})</span>}
                        <button
                          type="button"
                          onClick={() => toggleAttendee(u)}
                          className="rounded-full p-0.5 hover:bg-[#0071e3]/15"
                          title="제거"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
              </div>
            </div>

            {/* 5. 메모 카드 (선택 입력) */}
            <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                <span className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[#0071e3]" />
                  <span>메모</span>
                </span>
                <span className="text-[11px] font-normal text-[#86868b]">선택</span>
              </div>
              <div className="p-3.5">
                <textarea
                  rows={3}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="회의 안건이나 시설 이용 시 참고 사항을 입력하세요 (선택)"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] outline-none transition focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/15 resize-none"
                />
              </div>
            </div>

            {/* 6. 기타 카드 (반복 예약) */}
            {selectedFacility?.allowRecurring && (
              <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                  <span className="flex items-center gap-1.5">
                    <Repeat className="h-3.5 w-3.5 text-[#0071e3]" />
                    <span>기타 (반복 예약)</span>
                  </span>
                  <ToggleSwitch
                    checked={isRecurring}
                    onChange={setIsRecurring}
                    size="sm"
                    showStatusText={false}
                  />
                </div>
                {isRecurring && (
                  <div className="p-3.5 grid grid-cols-2 gap-2">
                    <SelectDropdown<RecurrenceFreq>
                      options={RECURRENCE_FREQ_OPTIONS}
                      value={recurrenceFreq}
                      onChange={setRecurrenceFreq}
                      size="sm"
                      fullWidth
                    />
                    <SelectDropdown
                      options={RECURRENCE_COUNT_OPTIONS}
                      value={recurrenceCount}
                      onChange={setRecurrenceCount}
                      size="sm"
                      fullWidth
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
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
              disabled={submitting || !selectedFacility}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0077ed] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {selectedFacility?.approvalPolicy === 'APPROVAL'
                  ? '승인 요청하기'
                  : '예약 확정하기'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
