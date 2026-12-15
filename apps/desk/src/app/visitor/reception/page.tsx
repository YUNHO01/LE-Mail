'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardList,
  Copy,
  ExternalLink,
  LogIn,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ContactSearchResultDto,
  ReceptionDashboardSummaryDto,
  VisitorRequestDto,
  VisitorSiteDto,
  VisitorZoneDto,
} from '@lemail/shared-types';
import { deskApi } from '../../../lib/deskApi';
import { visitorApi } from '../../../lib/visitorApi';
import { DatePicker } from '../../../components/common/DatePicker';
import { SelectDropdown, type SelectDropdownOption } from '../../../components/common/SelectDropdown';
import { VISITOR_STATUS_BADGE } from '../../../components/visitor/VisitorDetailDrawer';

export default function VisitorReceptionPage() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sites, setSites] = useState<VisitorSiteDto[]>([]);
  const [zones, setZones] = useState<VisitorZoneDto[]>([]);
  const [summary, setSummary] = useState<ReceptionDashboardSummaryDto>({
    date: '',
    expectedCount: 0,
    checkedInCount: 0,
    checkedOutCount: 0,
    noShowCount: 0,
  });
  const [items, setItems] = useState<VisitorRequestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Check-in modal state
  const [checkInTarget, setCheckInTarget] = useState<VisitorRequestDto | null>(null);
  const [badgeNo, setBadgeNo] = useState('');
  const [idVerified, setIdVerified] = useState(true);
  const [devicesVerified, setDevicesVerified] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Walk-in modal state
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [wiSiteId, setWiSiteId] = useState('');
  const [wiZoneId, setWiZoneId] = useState('');
  const [wiHostUserId, setWiHostUserId] = useState('');
  const [wiName, setWiName] = useState('');
  const [wiCompany, setWiCompany] = useState('');
  const [wiEmail, setWiEmail] = useState('');
  const [wiPhone, setWiPhone] = useState('');
  const [wiPurpose, setWiPurpose] = useState('');
  const [wiBadge, setWiBadge] = useState('');

  // Walk-in QR modal state
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrSiteId, setQrSiteId] = useState('');
  const [qrInfo, setQrInfo] = useState<{ siteName: string; walkInUrl: string } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrCopied, setQrCopied] = useState(false);

  // Dispatch Walk-in (안내데스크 확인 -> 담당자 지정 및 승인 요청) modal state
  const [dispatchTarget, setDispatchTarget] = useState<VisitorRequestDto | null>(null);
  const [dHostQuery, setDHostQuery] = useState('');
  const [dHostResults, setDHostResults] = useState<ContactSearchResultDto[]>([]);
  const [dHostUserId, setDHostUserId] = useState('');
  const [dHostLabel, setDHostLabel] = useState('');
  const [dName, setDName] = useState('');
  const [dCompany, setDCompany] = useState('');
  const [dPosition, setDPosition] = useState('');
  const [dEmail, setDEmail] = useState('');
  const [dPhone, setDPhone] = useState('');
  const [dPurpose, setDPurpose] = useState('');
  const [dCompanionCount, setDCompanionCount] = useState(0);
  const [dispatching, setDispatching] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [meta, res] = await Promise.all([
        visitorApi.getMeta(),
        visitorApi.getReceptionDashboard({
          date,
          siteId: siteId || undefined,
          status,
          search: search.trim() || undefined,
        }),
      ]);
      setSites(meta.sites);
      setZones(meta.zones);
      setSummary(res.summary);
      setItems(res.items);
      if (!wiSiteId && meta.sites[0]) {
        setWiSiteId(meta.sites[0].id);
        setWiZoneId(meta.zones.find((z) => z.siteId === meta.sites[0].id)?.id || '');
      }
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '안내데스크 현황을 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, [date, siteId, status, search, wiSiteId]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInTarget) return;
    setSubmitting(true);
    try {
      await visitorApi.checkIn(checkInTarget.id, {
        passBadgeNumber: badgeNo.trim() || null,
        idVerified,
        devicesVerified,
      });
      setCheckInTarget(null);
      setBadgeNo('');
      setToast({ type: 'success', message: `${checkInTarget.visitorName} 입실(체크인)이 완료되었습니다.` });
      await loadDashboard();
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '체크인 처리 실패',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async (item: VisitorRequestDto) => {
    try {
      await visitorApi.checkOut(item.id);
      setToast({ type: 'success', message: `${item.visitorName} 퇴실(체크아웃)이 완료되었습니다.` });
      await loadDashboard();
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '체크아웃 처리 실패',
      });
    }
  };

  const handleCreateWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wiSiteId || !wiZoneId || !wiHostUserId.trim() || !wiName.trim() || !wiPhone.trim() || !wiPurpose.trim()) {
      setToast({ type: 'error', message: '필수 항목을 모두 입력해 주세요.' });
      return;
    }
    setSubmitting(true);
    try {
      await visitorApi.createWalkIn({
        siteId: wiSiteId,
        zoneId: wiZoneId,
        hostUserId: wiHostUserId.trim(),
        visitorName: wiName.trim(),
        visitorCompany: wiCompany.trim() || null,
        visitorEmail: wiEmail.trim() || 'walkin@local',
        visitorPhone: wiPhone.trim(),
        purpose: wiPurpose.trim(),
        passBadgeNumber: wiBadge.trim() || null,
        idVerified: true,
        devicesVerified: true,
      });
      setWalkInOpen(false);
      setWiName('');
      setWiCompany('');
      setWiEmail('');
      setWiPhone('');
      setWiPurpose('');
      setWiBadge('');
      setToast({ type: 'success', message: '현장 방문(Walk-in) 등록 및 입실 처리가 완료되었습니다.' });
      await loadDashboard();
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Walk-in 등록 실패',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const siteOptions: SelectDropdownOption<string>[] = [
    { value: '', label: '전체 방문 그룹' },
    ...sites.map((s) => ({ value: s.id, label: s.name })),
  ];

  const statusOptions: SelectDropdownOption<string>[] = [
    { value: 'ALL', label: '전체 상태' },
    { value: 'RECEPTION_PENDING', label: '안내데스크 확인 대기' },
    { value: 'REQUESTED', label: '승인 대기' },
    { value: 'APPROVED', label: '방문 확정' },
    { value: 'REJECTED', label: '반려' },
    { value: 'CHECKED_IN', label: '입실 중' },
    { value: 'CHECKED_OUT', label: '퇴실 완료' },
    { value: 'NO_SHOW', label: '미방문' },
  ];

  const openQrModal = async (targetSiteId?: string) => {
    const sid = targetSiteId || siteId || sites[0]?.id || '';
    if (!sid) {
      setToast({ type: 'error', message: '방문관리가 활성화된 사업장이 없습니다.' });
      return;
    }
    setQrSiteId(sid);
    setQrModalOpen(true);
    setQrLoading(true);
    try {
      const res = await visitorApi.getReceptionWalkInQr(sid);
      setQrInfo({
        siteName: res.siteName,
        walkInUrl: `${window.location.origin}${res.walkInUrl}`,
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '현장 등록 QR 조회 실패',
      });
      setQrModalOpen(false);
    } finally {
      setQrLoading(false);
    }
  };

  const openDispatchModal = (item: VisitorRequestDto) => {
    setDispatchTarget(item);
    setDHostQuery(item.requestedHostName || '');
    setDHostUserId(item.hostUserId || '');
    setDHostLabel(item.hostName || '');
    setDName(item.visitorName);
    setDCompany(item.visitorCompany || '');
    setDPosition(item.visitorPosition || '');
    setDEmail(item.visitorEmail);
    setDPhone(item.visitorPhone);
    setDPurpose(item.purpose);
    setDCompanionCount(item.companionCount ?? 0);
    setDHostResults([]);
  };

  useEffect(() => {
    if (!dispatchTarget) return;
    const q = dHostQuery.trim();
    if (!q) {
      setDHostResults([]);
      return;
    }
    const t = setTimeout(() => {
      deskApi
        .searchContacts(q)
        .then((res) => setDHostResults(res.filter((c) => c.source === 'SYSTEM_USER').slice(0, 15)))
        .catch(() => setDHostResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [dispatchTarget, dHostQuery]);

  const handleConfirmDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchTarget || !dHostUserId) {
      setToast({ type: 'error', message: '사내 담당자를 검색해 선택해 주세요.' });
      return;
    }
    setDispatching(true);
    try {
      await visitorApi.dispatchWalkIn(dispatchTarget.id, {
        hostUserId: dHostUserId,
        visitorName: dName.trim() || undefined,
        visitorCompany: dCompany.trim() || null,
        visitorPosition: dPosition.trim() || null,
        visitorEmail: dEmail.trim() || undefined,
        visitorPhone: dPhone.trim() || undefined,
        purpose: dPurpose.trim() || undefined,
        companionCount: dCompanionCount,
      });
      setDispatchTarget(null);
      setToast({
        type: 'success',
        message: '담당자에게 방문 승인 요청 및 알림을 전송했습니다.',
      });
      await loadDashboard();
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '담당자 요청 전송 실패',
      });
    } finally {
      setDispatching(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.08] bg-white px-5 py-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <ClipboardList className="h-5 w-5 text-[#0071e3]" />
          <div>
            <h1 className="text-base font-bold text-[#1d1d1f] leading-tight">방문 리셉션</h1>
            <p className="text-[11px] text-[#86868b]">
              당일 방문 예정자 확인, QR/예약번호 체크인·체크아웃 및 현장 Walk-in 등록을 처리합니다.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-3 py-1.5 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03] transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
          <button
            type="button"
            onClick={() => void openQrModal()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0071e3]/30 bg-[#0071e3]/5 px-3 py-1.5 text-xs font-semibold text-[#0071e3] hover:bg-[#0071e3]/10 transition"
          >
            <QrCode className="h-4 w-4" />
            <span>현장 등록 QR</span>
          </button>
          <button
            type="button"
            onClick={() => setWalkInOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0077ed] transition"
          >
            <Plus className="h-4 w-4" />
            <span>현장 방문(Walk-in)</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="px-5 pt-3 shrink-0">
          <div
            className={`rounded-xl border px-4 py-2 text-xs font-medium ${
              toast.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}

      {/* 요약 카드 4종 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 px-5 pt-4 shrink-0">
        {[
          { label: '방문 예정', value: summary.expectedCount, color: 'text-[#0071e3]' },
          { label: '입실 중', value: summary.checkedInCount, color: 'text-emerald-600' },
          { label: '퇴실 완료', value: summary.checkedOutCount, color: 'text-slate-700' },
          { label: '미방문 (No-Show)', value: summary.noShowCount, color: 'text-orange-600' },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 px-4 py-3"
          >
            <div className="text-[11px] font-medium text-[#86868b]">{card.label}</div>
            <div className={`mt-1 text-2xl font-bold ${card.color}`}>{card.value}</div>
          </div>
        ))}
      </div>

      {/* 필터 바 */}
      <div className="flex flex-wrap items-center gap-2 px-5 py-3 shrink-0">
        <div className="w-[148px]">
          <DatePicker size="sm" value={date} onChange={setDate} placeholder="조회 일자" />
        </div>
        <div className="w-40">
          <SelectDropdown size="sm" fullWidth value={siteId} options={siteOptions} onChange={setSiteId} />
        </div>
        <div className="w-32">
          <SelectDropdown size="sm" fullWidth value={status} options={statusOptions} onChange={setStatus} />
        </div>
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="QR/예약번호/방문자명 검색"
            className="w-full rounded-lg border border-black/[0.1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
          />
        </div>
      </div>

      {/* 목록 */}
      <div className="flex-1 overflow-y-auto px-5 pb-5">
        <div className="rounded-xl border border-black/[0.08] bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-black/[0.06] bg-[#f5f5f7]/70 text-[11px] font-semibold text-[#6e6e73]">
              <tr>
                <th className="px-4 py-2.5">예약번호</th>
                <th className="px-4 py-2.5">상태</th>
                <th className="px-4 py-2.5">방문자 (소속)</th>
                <th className="px-4 py-2.5">접견인</th>
                <th className="px-4 py-2.5">방문 장소</th>
                <th className="px-4 py-2.5">방문증</th>
                <th className="px-4 py-2.5 text-right">입·퇴실 처리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.04]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#86868b]">
                    불러오는 중...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#86868b]">
                    해당 조건의 방문객이 없습니다.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const badge = VISITOR_STATUS_BADGE[item.status] || {
                    label: item.status,
                    className: 'border-slate-200 bg-slate-100 text-slate-700',
                  };
                  return (
                    <tr key={item.id} className="hover:bg-[#f5f5f7]/50">
                      <td className="px-4 py-3 font-mono text-[11px]">{item.reservationCode}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#1d1d1f]">
                        {item.visitorName}
                        {item.visitorCompany ? ` (${item.visitorCompany})` : ''}
                      </td>
                      <td className="px-4 py-3">
                        {item.hostName || item.requestedHostName || '-'}
                      </td>
                      <td className="px-4 py-3">
                        {item.siteName} / {item.zoneName || '미지정'}
                        {item.status === 'REJECTED' && item.terminatedReason && (
                          <div className="text-[10px] text-rose-600 truncate max-w-[180px]">
                            사유: {item.terminatedReason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono">{item.passBadgeNumber || '-'}</td>
                      <td className="px-4 py-3 text-right space-x-1.5">
                        {(item.status === 'RECEPTION_PENDING' || item.status === 'REQUESTED') && (
                          <button
                            type="button"
                            onClick={() => openDispatchModal(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100"
                          >
                            <Send className="h-3 w-3" />
                            <span>담당자 지정·요청</span>
                          </button>
                        )}
                        {item.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCheckInTarget(item);
                              setBadgeNo('');
                              setIdVerified(true);
                              setDevicesVerified(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0077ed]"
                          >
                            <LogIn className="h-3 w-3" />
                            <span>체크인</span>
                          </button>
                        )}
                        {item.status === 'CHECKED_IN' && (
                          <button
                            type="button"
                            onClick={() => handleCheckOut(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            <LogOut className="h-3 w-3" />
                            <span>체크아웃</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 현장 등록 QR 모달 */}
      {qrModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4"
          onClick={() => setQrModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 shadow-2xl space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-left">
              <h3 className="text-sm font-bold text-[#1d1d1f]">현장 방문객 셀프 등록 QR</h3>
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                className="rounded-lg p-1 text-[#6e6e73] hover:bg-black/[0.05]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {sites.length > 1 && (
              <div className="text-left">
                <SelectDropdown
                  size="sm"
                  fullWidth
                  value={qrSiteId}
                  onChange={(val) => void openQrModal(val)}
                  options={sites.map((s) => ({ value: s.id, label: s.name }))}
                />
              </div>
            )}
            {qrLoading ? (
              <div className="py-10 text-xs text-[#86868b]">QR 링크를 불러오는 중...</div>
            ) : qrInfo ? (
              <div className="space-y-3">
                <div className="mx-auto flex h-44 w-44 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#0071e3]/30 bg-[#f5f5f7] p-4">
                  <QrCode className="h-24 w-24 text-[#1d1d1f]" />
                  <span className="mt-2 text-[11px] font-semibold text-[#0071e3]">
                    {qrInfo.siteName}
                  </span>
                </div>
                <p className="text-xs text-[#6e6e73]">
                  외부 방문객에게 아래 링크 또는 QR을 안내하여 직접 방문 정보를 등록하도록 안내하세요.
                </p>
                <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] font-mono text-[#1d1d1f] break-all text-left">
                  {qrInfo.walkInUrl}
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(qrInfo.walkInUrl).then(() => {
                        setQrCopied(true);
                        setTimeout(() => setQrCopied(false), 1800);
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-3.5 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{qrCopied ? '복사됨' : '링크 복사'}</span>
                  </button>
                  <a
                    href={qrInfo.walkInUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071e3] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0077ed]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>등록 화면 열기</span>
                  </a>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* 안내데스크 확인 · 담당자 지정 및 승인 요청 모달 */}
      {dispatchTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4"
          onClick={() => !dispatching && setDispatchTarget(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-black/[0.08] bg-white p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#1d1d1f]">
                  현장 방문 확인 및 담당자 요청 전송
                </h3>
                <p className="text-[11px] text-[#86868b]">
                  외부인 기재 담당자: {dispatchTarget.requestedHostName || '미기재'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !dispatching && setDispatchTarget(null)}
                className="rounded-lg p-1 text-[#6e6e73] hover:bg-black/[0.05]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDispatch} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-[#1d1d1f]">
                  사내 담당자 검색 및 지정 *
                </label>
                <input
                  type="text"
                  value={dHostQuery}
                  onChange={(e) => setDHostQuery(e.target.value)}
                  placeholder="담당자 이름 또는 이메일로 검색..."
                  className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
                />
                {dHostUserId && (
                  <div className="mt-1 text-[11px] font-semibold text-[#0071e3]">
                    선택된 담당자: {dHostLabel || dHostUserId}
                  </div>
                )}
                {dHostResults.length > 0 && (
                  <div className="mt-1.5 max-h-32 overflow-y-auto rounded-lg border border-black/[0.1] divide-y divide-black/[0.06]">
                    {dHostResults.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setDHostUserId(u.id);
                          setDHostLabel(`${u.name} (${u.email})`);
                          setDHostResults([]);
                        }}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-[#f5f5f7]"
                      >
                        <span className="font-semibold text-[#1d1d1f]">{u.name}</span>
                        <span className="text-[11px] text-[#86868b]">
                          {u.email}
                          {u.department ? ` · ${u.department}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-semibold text-[#1d1d1f]">방문자명 *</label>
                  <input
                    type="text"
                    required
                    value={dName}
                    onChange={(e) => setDName(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#1d1d1f]">소속 회사</label>
                  <input
                    type="text"
                    value={dCompany}
                    onChange={(e) => setDCompany(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#1d1d1f]">직책</label>
                  <input
                    type="text"
                    value={dPosition}
                    onChange={(e) => setDPosition(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#1d1d1f]">동반자 수</label>
                  <input
                    type="number"
                    min={0}
                    value={dCompanionCount}
                    onChange={(e) => setDCompanionCount(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#1d1d1f]">이메일 *</label>
                  <input
                    type="email"
                    required
                    value={dEmail}
                    onChange={(e) => setDEmail(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#1d1d1f]">연락처 *</label>
                  <input
                    type="tel"
                    required
                    value={dPhone}
                    onChange={(e) => setDPhone(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[#1d1d1f]">방문 목적 *</label>
                <input
                  type="text"
                  required
                  value={dPurpose}
                  onChange={(e) => setDPurpose(e.target.value)}
                  className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={dispatching}
                  onClick={() => setDispatchTarget(null)}
                  className="h-8 rounded-lg border border-black/[0.1] px-3.5 font-medium text-[#424245]"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={dispatching || !dHostUserId}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{dispatching ? '전송 중...' : '담당자에게 요청 전송'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 체크인 모달 */}
      {checkInTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
          onClick={() => setCheckInTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#0071e3]" />
                <h3 className="text-sm font-semibold text-[#1d1d1f]">
                  입실(체크인) 처리 - {checkInTarget.visitorName}
                </h3>
              </div>
              <button type="button" onClick={() => setCheckInTarget(null)}>
                <X className="h-4 w-4 text-[#86868b]" />
              </button>
            </div>
            <form onSubmit={handleCheckIn} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-[#1d1d1f] mb-1">임시 방문증 번호</label>
                <input
                  type="text"
                  value={badgeNo}
                  onChange={(e) => setBadgeNo(e.target.value)}
                  placeholder="예: V-012"
                  className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                />
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={idVerified}
                  onChange={(e) => setIdVerified(e.target.checked)}
                />
                <span>신분증 본인 확인 완료</span>
              </label>
              {checkInTarget.devices.length > 0 && (
                <div className="rounded-lg border border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] space-y-1">
                  <div className="font-semibold text-[#1d1d1f]">신고된 반입 물품</div>
                  <div className="text-[#424245]">
                    {checkInTarget.devices
                      .map(
                        (d) =>
                          `${d.name}${d.serialNumber ? ` (${d.serialNumber})` : ''}${
                            d.quantity && d.quantity > 1 ? ` x${d.quantity}` : ''
                          }`,
                      )
                      .join(', ')}
                  </div>
                </div>
              )}
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={devicesVerified}
                  onChange={(e) => setDevicesVerified(e.target.checked)}
                />
                <span>반입 물품 확인 및 보안 스티커 부착 완료</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCheckInTarget(null)}
                  className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 font-medium"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0071e3] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0077ed]"
                >
                  {submitting ? '처리 중...' : '입실 확정'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Walk-in 모달 */}
      {walkInOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4"
          onClick={() => setWalkInOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[#1d1d1f]">현장 방문 (Walk-in) 빠른 등록</h3>
              <button type="button" onClick={() => setWalkInOpen(false)}>
                <X className="h-4 w-4 text-[#86868b]" />
              </button>
            </div>
            <form onSubmit={handleCreateWalkIn} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">방문 그룹 *</label>
                  <SelectDropdown
                    value={wiSiteId}
                    options={sites.map((s) => ({ value: s.id, label: s.name }))}
                    onChange={(v) => {
                      setWiSiteId(v);
                      setWiZoneId(zones.find((z) => z.siteId === v)?.id || '');
                    }}
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">방문 시설 *</label>
                  <SelectDropdown
                    value={wiZoneId}
                    options={zones
                      .filter((z) => !wiSiteId || z.siteId === wiSiteId)
                      .map((z) => ({ value: z.id, label: z.name }))}
                    onChange={setWiZoneId}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">접견인 ID *</label>
                  <input
                    type="text"
                    value={wiHostUserId}
                    onChange={(e) => setWiHostUserId(e.target.value)}
                    placeholder="접견인 사용자 UUID"
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">방문증 번호</label>
                  <input
                    type="text"
                    value={wiBadge}
                    onChange={(e) => setWiBadge(e.target.value)}
                    placeholder="V-101"
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">방문자 이름 *</label>
                  <input
                    type="text"
                    value={wiName}
                    onChange={(e) => setWiName(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">소속</label>
                  <input
                    type="text"
                    value={wiCompany}
                    onChange={(e) => setWiCompany(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">연락처 *</label>
                  <input
                    type="text"
                    value={wiPhone}
                    onChange={(e) => setWiPhone(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">이메일</label>
                  <input
                    type="email"
                    value={wiEmail}
                    onChange={(e) => setWiEmail(e.target.value)}
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">방문 목적 *</label>
                <input
                  type="text"
                  value={wiPurpose}
                  onChange={(e) => setWiPurpose(e.target.value)}
                  className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWalkInOpen(false)}
                  className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 font-medium"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0071e3] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0077ed]"
                >
                  {submitting ? '등록 중...' : '등록 및 입실'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
