'use client';

import React, { useState, useEffect } from 'react';
import {
    X,
    Trash2,
    MapPin,
    AlignLeft,
    Calendar as CalendarIcon,
    Clock,
    Repeat,
    Bell,
    Users,
    Plus,
    Loader2,
} from 'lucide-react';
import {
    CalendarDto,
    CalendarEventDto,
    CreateCalendarEventDto,
    UpdateCalendarEventDto,
    CreateCalendarAttendeeDto,
    ContactSearchResultDto,
    FacilityDto,
} from '@lemail/shared-types';
import { contactsApi, facilityApi, pushApi } from '../../lib/api';
import { FacilityTreeSelect } from './FacilityTreeSelect';
import { useAuth } from '../../contexts/AuthContext';
import { DatePicker, SelectDropdown, ToggleSwitch, type SelectDropdownOption } from '../common';
import { formatDateInputValue, formatTimeInputValue } from './dateUtils';
import { CalendarAiParseBar } from '../ai/CalendarAiParseBar';

export interface EventDraftInitial {
    title?: string;
    description?: string;
    location?: string;
    sourceMailId?: string;
    attendees?: CreateCalendarAttendeeDto[];
}

interface EventModalProps {
    isOpen: boolean;
    onClose: () => void;
    calendars: CalendarDto[];
    initialEvent?: CalendarEventDto | null;
    initialDraft?: EventDraftInitial | null;
    defaultDate?: Date | null;
    defaultIsAllDay?: boolean;
    onSave: (
        payload: CreateCalendarEventDto | UpdateCalendarEventDto,
        eventId?: string,
    ) => Promise<void>;
    onDelete?: (eventId: string) => Promise<void>;
}

const RECURRENCE_OPTIONS = [
    { value: '', label: '반복 안 함' },
    { value: 'FREQ=DAILY;INTERVAL=1', label: '매일' },
    { value: 'FREQ=WEEKLY;INTERVAL=1', label: '매주' },
    { value: 'FREQ=MONTHLY;INTERVAL=1', label: '매월' },
    { value: 'FREQ=YEARLY;INTERVAL=1', label: '매년' },
];

const TIME_OPTIONS: SelectDropdownOption<string>[] = Array.from({ length: 48 }, (_, idx) => {
    const mins = idx * 30;
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    const val = `${hh}:${mm}`;
    return { value: val, label: val };
});

function buildTimeOptionsWithCurrent(currentValue: string): SelectDropdownOption<string>[] {
    if (!currentValue || TIME_OPTIONS.some((o) => o.value === currentValue)) {
        return TIME_OPTIONS;
    }
    return [...TIME_OPTIONS, { value: currentValue, label: currentValue }].sort((a, b) =>
        a.value.localeCompare(b.value),
    );
}

const REMINDER_OPTIONS = [
    { value: '', label: '알림 없음' },
    { value: '0', label: '일정 시작 시간' },
    { value: '10', label: '10분 전' },
    { value: '30', label: '30분 전' },
    { value: '60', label: '1시간 전' },
    { value: '1440', label: '1일 전' },
];

const REMINDER_CHANNEL_OPTIONS = [
    { value: 'BOTH', label: '이메일 + 웹 푸시' },
    { value: 'PUSH', label: '웹 푸시만' },
    { value: 'EMAIL', label: '이메일만' },
];

export const EventModal: React.FC<EventModalProps> = ({
    isOpen,
    onClose,
    calendars,
    initialEvent,
    initialDraft,
    defaultDate,
    defaultIsAllDay = false,
    onSave,
    onDelete,
}) => {
    const { user } = useAuth();
    const isEdit = Boolean(initialEvent);
    const isReadOnly = Boolean(initialEvent?.isReadOnly);
    const writableCalendars = calendars.filter(
        (c) => c.type !== 'HOLIDAY' && (!user?.id || c.userId === user.id),
    );

    const [title, setTitle] = useState('');
    const [calendarId, setCalendarId] = useState('');
    const [isAllDay, setIsAllDay] = useState(false);
    const [startDate, setStartDate] = useState('');
    const [startTime, setStartTime] = useState('09:00');
    const [endDate, setEndDate] = useState('');
    const [endTime, setEndTime] = useState('10:00');
    const [rrule, setRrule] = useState('');
    const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
    const [reminderMinutes, setReminderMinutes] = useState('');
    const [reminderChannel, setReminderChannel] = useState<'EMAIL' | 'PUSH' | 'BOTH'>('BOTH');
    const [location, setLocation] = useState('');
    const [selectedFacilityId, setSelectedFacilityId] = useState('');
    const [facilities, setFacilities] = useState<FacilityDto[]>([]);
    const [description, setDescription] = useState('');
    interface LocalAttendee extends CreateCalendarAttendeeDto {
        source?: 'SYSTEM_USER' | 'CONTACT' | 'MANUAL';
        company?: string | null;
        department?: string | null;
    }

    const [attendees, setAttendees] = useState<LocalAttendee[]>([]);
    const [attendeeQuery, setAttendeeQuery] = useState('');
    const [searchResults, setSearchResults] = useState<ContactSearchResultDto[]>([]);
    const [searchingContacts, setSearchingContacts] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        setError('');
        setAttendeeQuery('');
        setSearchResults([]);
        setSelectedFacilityId('');
        facilityApi
            .listFacilities()
            .then((res) => setFacilities(Array.isArray(res) ? res : []))
            .catch(() => setFacilities([]));

        const defaultCal =
            writableCalendars.find((c) => c.isDefault)?.id ||
            writableCalendars[0]?.id ||
            '';

        if (initialEvent) {
            const s = new Date(initialEvent.startAt);
            const e = new Date(initialEvent.endAt);
            setTitle(initialEvent.title);
            setCalendarId(initialEvent.calendarId || defaultCal);
            setIsAllDay(Boolean(initialEvent.isAllDay));
            setStartDate(formatDateInputValue(s));
            setStartTime(formatTimeInputValue(s));
            setEndDate(formatDateInputValue(e));
            setEndTime(formatTimeInputValue(e));
            setRrule(initialEvent.rrule || '');
            setRecurrenceEndDate(
                initialEvent.recurrenceEndAt
                    ? formatDateInputValue(new Date(initialEvent.recurrenceEndAt))
                    : '',
            );
            setReminderMinutes(
                initialEvent.reminderMinutesBefore !== null &&
                    initialEvent.reminderMinutesBefore !== undefined
                    ? String(initialEvent.reminderMinutesBefore)
                    : '',
            );
            setReminderChannel(initialEvent.reminderChannel || 'BOTH');
            setLocation(initialEvent.location || '');
            setDescription(initialEvent.description || '');
            setAttendees(
                (initialEvent.attendees || []).map((a) => ({
                    email: a.email,
                    name: a.name ?? null,
                })),
            );
        } else {
            const base = defaultDate ? new Date(defaultDate) : new Date();
            const endBase = new Date(base);
            if (
                !defaultDate ||
                (base.getHours() === 0 && base.getMinutes() === 0 && !defaultIsAllDay)
            ) {
                const now = new Date();
                const totalMins = now.getHours() * 60 + now.getMinutes();
                const roundedStart = Math.min(Math.ceil(totalMins / 30) * 30, 23 * 60);
                const endMins = Math.min(roundedStart + 60, 23 * 60 + 30);
                base.setHours(Math.floor(roundedStart / 60), roundedStart % 60, 0, 0);
                endBase.setTime(base.getTime());
                endBase.setHours(Math.floor(endMins / 60), endMins % 60, 0, 0);
            } else {
                endBase.setHours(base.getHours() + 1);
            }
            setTitle(initialDraft?.title || '');
            setCalendarId(defaultCal);
            setIsAllDay(defaultIsAllDay);
            setStartDate(formatDateInputValue(base));
            setStartTime(formatTimeInputValue(base));
            setEndDate(formatDateInputValue(endBase));
            setEndTime(formatTimeInputValue(endBase));
            setRrule('');
            setRecurrenceEndDate('');
            setReminderMinutes('10');
            setReminderChannel('BOTH');
            pushApi
                .getSettingsAndSubscriptions()
                .then((res) => {
                    if (res?.calendarNotifyChannel) {
                        setReminderChannel(res.calendarNotifyChannel);
                    }
                })
                .catch(() => {});
            setLocation(initialDraft?.location || '');
            setDescription(initialDraft?.description || '');
            setAttendees(initialDraft?.attendees || []);
        }
    }, [isOpen, initialEvent, initialDraft, defaultDate, defaultIsAllDay, calendars]);

    // 참석자 주소록 자동완성 검색
    useEffect(() => {
        const q = attendeeQuery.trim();
        if (!q || q.length < 1) {
            setSearchResults([]);
            setSearchingContacts(false);
            return;
        }
        let cancelled = false;
        setSearchingContacts(true);
        const timer = setTimeout(async () => {
            try {
                const res = await contactsApi.search(q);
                if (!cancelled) setSearchResults(res || []);
            } catch {
                if (!cancelled) setSearchResults([]);
            } finally {
                if (!cancelled) setSearchingContacts(false);
            }
        }, 200);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [attendeeQuery]);

    if (!isOpen) return null;

    const addAttendee = (
        email: string,
        name?: string | null,
        meta?: { source?: 'SYSTEM_USER' | 'CONTACT' | 'MANUAL'; company?: string | null; department?: string | null },
    ) => {
        const normalized = email.trim().toLowerCase();
        if (!normalized || !normalized.includes('@')) return;
        if (attendees.some((a) => a.email.toLowerCase() === normalized)) return;
        setAttendees((prev) => [
            ...prev,
            {
                email: normalized,
                name: name || null,
                source: meta?.source || 'MANUAL',
                company: meta?.company ?? null,
                department: meta?.department ?? null,
            },
        ]);
        setAttendeeQuery('');
        setSearchResults([]);
    };

    const removeAttendee = (email: string) => {
        setAttendees((prev) => prev.filter((a) => a.email !== email));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim()) {
            setError('일정 제목을 입력해 주세요.');
            return;
        }

        const startIso = isAllDay
            ? new Date(`${startDate}T00:00:00`).toISOString()
            : new Date(`${startDate}T${startTime}:00`).toISOString();
        const endIso = isAllDay
            ? new Date(`${endDate}T23:59:59`).toISOString()
            : new Date(`${endDate}T${endTime}:00`).toISOString();

        if (new Date(endIso) < new Date(startIso)) {
            setError('종료 일시는 시작 일시보다 빠를 수 없습니다.');
            return;
        }

        setSubmitting(true);
        setError('');
        try {
            await onSave(
                {
                    calendarId: calendarId || undefined,
                    title: title.trim(),
                    location: location.trim() || null,
                    description: description.trim() || null,
                    startAt: startIso,
                    endAt: endIso,
                    isAllDay,
                    rrule: rrule || null,
                    recurrenceEndAt:
                        rrule && recurrenceEndDate
                            ? new Date(`${recurrenceEndDate}T23:59:59`).toISOString()
                            : null,
                    reminderMinutesBefore:
                        reminderMinutes !== '' ? Number(reminderMinutes) : null,
                    reminderChannel: reminderMinutes !== '' ? reminderChannel : undefined,
                    sourceMailId: initialDraft?.sourceMailId || undefined,
                    facilityId: selectedFacilityId || null,
                    attendees: attendees.map((a) => ({ email: a.email, name: a.name ?? null })),
                },
                initialEvent?.id,
            );
            onClose();
        } catch (err: any) {
            setError(err?.message || '일정 저장 중 오류가 발생했습니다.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!initialEvent || !onDelete) return;
        if (!confirm('이 일정을 삭제하시겠습니까?')) return;
        setSubmitting(true);
        try {
            await onDelete(initialEvent.id);
            onClose();
        } catch (err: any) {
            setError(err?.message || '일정 삭제 중 오류가 발생했습니다.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4">
            <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-black/[0.08] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/[0.08] bg-[#f5f5f7] shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
                            <CalendarIcon className="h-4 w-4" />
                        </div>
                        <h2 className="text-[14px] font-semibold text-[#1d1d1f]">
                            {isReadOnly ? '일정 상세 (읽기 전용)' : isEdit ? '일정 수정' : '새 일정 등록'}
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-[#86868b] hover:bg-black/[0.06] hover:text-[#1d1d1f] transition-colors"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
                    <div className="flex-1 overflow-y-auto p-6 space-y-4">
                        {error && (
                            <div className="rounded-xl bg-[#ff3b30]/[0.06] border border-[#ff3b30]/20 px-3.5 py-2.5 text-xs font-medium text-[#d70015]">
                                {error}
                            </div>
                        )}

                        {!isReadOnly && (
                            <CalendarAiParseBar
                                onParsed={(parsed) => {
                                    if (parsed.title) setTitle(parsed.title);
                                    if (parsed.location) setLocation(parsed.location);
                                    if (parsed.description) setDescription(parsed.description);
                                    if (typeof parsed.isAllDay === 'boolean') setIsAllDay(parsed.isAllDay);
                                    if (parsed.startAt) {
                                        const s = new Date(parsed.startAt);
                                        if (!Number.isNaN(s.getTime())) {
                                            setStartDate(formatDateInputValue(s));
                                            setStartTime(formatTimeInputValue(s));
                                        }
                                    }
                                    if (parsed.endAt) {
                                        const e = new Date(parsed.endAt);
                                        if (!Number.isNaN(e.getTime())) {
                                            setEndDate(formatDateInputValue(e));
                                            setEndTime(formatTimeInputValue(e));
                                        }
                                    }
                                }}
                            />
                        )}

                        {/* 1. 제목 카드 */}
                        <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                                <span className="flex items-center gap-1.5">
                                    <CalendarIcon className="h-3.5 w-3.5 text-[#0071e3]" />
                                    <span>제목 *</span>
                                </span>
                            </div>
                            <div className="p-3.5">
                                <input
                                    type="text"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="일정 제목을 입력하세요"
                                    autoFocus
                                    className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
                                />
                            </div>
                        </div>

                        {/* 2. 일정 카드 */}
                        <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                                <span className="flex items-center gap-1.5">
                                    <Clock className="h-3.5 w-3.5 text-[#0071e3]" />
                                    <span>일정 *</span>
                                </span>
                                <ToggleSwitch
                                    checked={isAllDay}
                                    onChange={setIsAllDay}
                                    disabled={isReadOnly}
                                    label="종일 일정"
                                    showStatusText={false}
                                    color="sky"
                                />
                            </div>
                            <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <span className="block text-[11px] font-medium text-[#6e6e73] mb-1">시작</span>
                                    <div className="flex gap-1.5">
                                        <DatePicker
                                            value={startDate}
                                            onChange={(val) => {
                                                setStartDate(val);
                                                if (val && val > endDate) setEndDate(val);
                                            }}
                                            disabled={isReadOnly}
                                            size="sm"
                                            className="flex-1"
                                        />
                                        {!isAllDay && (
                                            <SelectDropdown
                                                size="sm"
                                                value={startTime}
                                                options={buildTimeOptionsWithCurrent(startTime)}
                                                onChange={setStartTime}
                                                disabled={isReadOnly}
                                                triggerIcon={<Clock className="h-3.5 w-3.5 text-[#6e6e73]" />}
                                                className="w-28 shrink-0"
                                            />
                                        )}
                                    </div>
                                </div>
                                <div>
                                    <span className="block text-[11px] font-medium text-[#6e6e73] mb-1">종료</span>
                                    <div className="flex gap-1.5">
                                        <DatePicker
                                            value={endDate}
                                            onChange={setEndDate}
                                            minDate={startDate}
                                            disabled={isReadOnly}
                                            size="sm"
                                            className="flex-1"
                                        />
                                        {!isAllDay && (
                                            <SelectDropdown
                                                size="sm"
                                                value={endTime}
                                                options={buildTimeOptionsWithCurrent(endTime)}
                                                onChange={setEndTime}
                                                disabled={isReadOnly}
                                                triggerIcon={<Clock className="h-3.5 w-3.5 text-[#6e6e73]" />}
                                                className="w-28 shrink-0"
                                            />
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* 3. 시설 / 장소 카드 */}
                        <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                                <span className="flex items-center gap-1.5">
                                    <MapPin className="h-3.5 w-3.5 text-[#0071e3]" />
                                    <span>시설 / 장소</span>
                                </span>
                                <span className="text-[11px] font-normal text-[#86868b]">선택</span>
                            </div>
                            <div className="p-3.5 space-y-2">
                                {facilities.length > 0 && (
                                    <FacilityTreeSelect
                                        facilities={facilities}
                                        value={selectedFacilityId}
                                        onChange={(fac) => {
                                            if (fac) {
                                                setSelectedFacilityId(fac.id);
                                                setLocation(
                                                    fac.location
                                                        ? `${fac.name} (${fac.location})`
                                                        : fac.name,
                                                );
                                            }
                                        }}
                                    />
                                )}
                                <input
                                    type="text"
                                    value={location}
                                    onChange={(e) => {
                                        setLocation(e.target.value);
                                        if (!e.target.value) setSelectedFacilityId('');
                                    }}
                                    placeholder="회의실 직접 입력 또는 화상회의 링크"
                                    className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
                                />
                            </div>
                        </div>

                        {/* 4. 참석자 카드 */}
                        <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60">
                            <div className="flex items-center justify-between gap-2 rounded-t-2xl px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                                <span className="flex items-center gap-1.5">
                                    <Users className="h-3.5 w-3.5 text-[#0071e3]" />
                                    <span>참석자</span>
                                </span>
                                <span className="rounded-full bg-[#0071e3]/10 px-2 py-0.5 text-[10px] font-bold text-[#0071e3]">
                                    {attendees.length}명
                                </span>
                            </div>
                            <div className="p-3.5">
                            <div className="relative">
                                <div className="flex gap-1.5">
                                    <input
                                        type="text"
                                        value={attendeeQuery}
                                        onChange={(e) => setAttendeeQuery(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                if (attendeeQuery.includes('@')) {
                                                    addAttendee(attendeeQuery);
                                                }
                                            }
                                        }}
                                        placeholder="이름 또는 이메일 검색 후 선택 (직접 입력 시 Enter)"
                                        className="flex-1 rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
                                    />
                                    {attendeeQuery.includes('@') && (
                                        <button
                                            type="button"
                                            onClick={() => addAttendee(attendeeQuery)}
                                            className="inline-flex items-center gap-1 rounded-xl bg-black/[0.05] px-3 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.09] transition-colors"
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                            추가
                                        </button>
                                    )}
                                </div>

                                {attendeeQuery.trim().length > 0 && (searchingContacts || searchResults.length > 0) && (
                                    <div className="absolute left-0 right-0 mt-1 max-h-44 overflow-y-auto rounded-xl border border-black/[0.08] bg-white shadow-lg z-20 divide-y divide-black/[0.06]">
                                        {searchingContacts && (
                                            <div className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-[11px] text-[#86868b]">
                                                <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                                                <span>참석자 조회 중...</span>
                                            </div>
                                        )}
                                        {searchResults.map((c) => {
                                            const subInfo = Array.from(
                                                new Set([c.company, c.department].filter(Boolean)),
                                            ).join(' · ');
                                            const isContact = c.source === 'CONTACT';
                                            return (
                                                <button
                                                    key={`${c.source}-${c.id}`}
                                                    type="button"
                                                    onClick={() =>
                                                        addAttendee(c.email, c.name, {
                                                            source: c.source,
                                                            company: c.company,
                                                            department: c.department,
                                                        })
                                                    }
                                                    className="w-full text-left px-3.5 py-2 text-xs hover:bg-[#0071e3]/[0.05] flex items-center justify-between transition-colors"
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
                                                            isContact
                                                                ? 'bg-black/[0.05] text-[#6e6e73]'
                                                                : 'border border-sky-200/70 bg-sky-50 text-[#0071e3]'
                                                        }`}
                                                    >
                                                        {isContact ? '주소록' : '사내'}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {attendees.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mt-2">
                                    {attendees.map((a) => {
                                        const aff = a.company || a.department;
                                        return (
                                            <span
                                                key={a.email}
                                                className="inline-flex items-center gap-1 rounded-full bg-[#0071e3]/10 border border-[#0071e3]/20 px-2.5 py-0.5 text-[11px] font-medium text-[#0071e3]"
                                                title={`${a.name || a.email} (${a.email})${aff ? ` - ${aff}` : ''}`}
                                            >
                                                {a.source && a.source !== 'MANUAL' && (
                                                    <span className="rounded bg-white/80 px-1 py-px text-[9px] font-semibold text-[#0071e3]">
                                                        {a.source === 'SYSTEM_USER' ? '사내' : '주소록'}
                                                    </span>
                                                )}
                                                <span>{a.name ? `${a.name} (${a.email})` : a.email}</span>
                                                {aff && <span className="text-[10px] opacity-80">· {aff}</span>}
                                                <button
                                                    type="button"
                                                    onClick={() => removeAttendee(a.email)}
                                                    className="text-[#0071e3]/70 hover:text-[#0071e3]"
                                                >
                                                    <X className="h-3 w-3" />
                                                </button>
                                            </span>
                                        );
                                    })}
                                </div>
                            )}
                            </div>
                        </div>

                        {/* 5. 메모 카드 */}
                        <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                                <span className="flex items-center gap-1.5">
                                    <AlignLeft className="h-3.5 w-3.5 text-[#0071e3]" />
                                    <span>메모</span>
                                </span>
                                <span className="text-[11px] font-normal text-[#86868b]">선택</span>
                            </div>
                            <div className="p-3.5">
                                <textarea
                                    rows={3}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="일정에 대한 상세 내용을 입력하세요"
                                    className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 text-[13px] text-[#1d1d1f] placeholder:text-[#86868b] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20 resize-none"
                                />
                            </div>
                        </div>

                        {/* 6. 기타 카드 (캘린더, 반복, 알림) */}
                        <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                                <span className="flex items-center gap-1.5">
                                    <Repeat className="h-3.5 w-3.5 text-[#0071e3]" />
                                    <span>기타</span>
                                </span>
                            </div>
                            <div className="p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[11px] font-semibold text-[#6e6e73] mb-1.5">
                                        캘린더
                                    </label>
                                    <SelectDropdown
                                        options={(isReadOnly ? calendars : writableCalendars).map((c) => ({
                                            value: c.id,
                                            label: c.name,
                                            icon: (
                                                <span
                                                    className="h-2.5 w-2.5 rounded-full shrink-0"
                                                    style={{ backgroundColor: c.color }}
                                                />
                                            ),
                                        }))}
                                        value={calendarId}
                                        onChange={setCalendarId}
                                        disabled={isReadOnly}
                                        size="md"
                                        fullWidth
                                    />
                                </div>
                                <div>
                                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6e6e73] mb-1.5">
                                        <Repeat className="h-3.5 w-3.5 text-[#86868b]" />
                                        <span>반복</span>
                                    </label>
                                    <SelectDropdown
                                        options={RECURRENCE_OPTIONS}
                                        value={rrule}
                                        onChange={setRrule}
                                        disabled={isReadOnly}
                                        size="md"
                                        fullWidth
                                    />
                                    {rrule && (
                                        <div className="mt-1.5 flex items-center gap-2">
                                            <span className="text-[11px] text-[#6e6e73] shrink-0">종료일:</span>
                                            <DatePicker
                                                value={recurrenceEndDate}
                                                onChange={setRecurrenceEndDate}
                                                minDate={startDate}
                                                allowClear
                                                disabled={isReadOnly}
                                                size="xs"
                                                className="flex-1"
                                            />
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6e6e73] mb-1.5">
                                        <Bell className="h-3.5 w-3.5 text-[#86868b]" />
                                        <span>일정 알림</span>
                                    </label>
                                    <SelectDropdown
                                        options={REMINDER_OPTIONS}
                                        value={reminderMinutes}
                                        onChange={setReminderMinutes}
                                        disabled={isReadOnly}
                                        size="md"
                                        fullWidth
                                    />
                                    {reminderMinutes !== '' && (
                                        <div className="mt-1.5">
                                            <SelectDropdown
                                                options={REMINDER_CHANNEL_OPTIONS}
                                                value={reminderChannel}
                                                onChange={(val) =>
                                                    setReminderChannel((val as 'EMAIL' | 'PUSH' | 'BOTH') || 'BOTH')
                                                }
                                                disabled={isReadOnly}
                                                size="sm"
                                                fullWidth
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center justify-between px-6 py-3.5 border-t border-black/[0.08] bg-[#f5f5f7]/70 shrink-0">
                        <div>
                            {!isReadOnly && isEdit && onDelete && (
                                <button
                                    type="button"
                                    onClick={handleDelete}
                                    disabled={submitting}
                                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-[#d70015] hover:bg-[#ff3b30]/10 transition-colors disabled:opacity-50"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>삭제</span>
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={submitting}
                                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition-colors"
                            >
                                {isReadOnly ? '닫기' : '취소'}
                            </button>
                            {!isReadOnly && (
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition-colors disabled:opacity-50"
                                >
                                    {submitting ? '저장 중...' : isEdit ? '수정 저장' : '일정 등록'}
                                </button>
                            )}
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
};
