'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ClipboardList,
  Copy,
  ExternalLink,
  FileText,
  Laptop,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ContactSearchResultDto,
  ReceptionDashboardSummaryDto,
  VisitorDeviceItem,
  VisitorRequestDetailDto,
  VisitorRequestDto,
  VisitorSiteDto,
  VisitorZoneDto,
} from '@lemail/shared-types';
import QRCode from 'qrcode';
import { deskApi } from '../../../lib/deskApi';
import { visitorApi } from '../../../lib/visitorApi';
import { DatePicker } from '../../../components/common/DatePicker';
import { QrCodeImage } from '../../../components/common/QrCodeImage';
import { SelectDropdown, type SelectDropdownOption } from '../../../components/common/SelectDropdown';
import { VISITOR_STATUS_BADGE } from '../../../components/visitor/VisitorDetailDrawer';
import { VisitorDetailPane } from '../../../components/visitor/VisitorDetailPane';
import { VisitorFacilityTreeSelect } from '../../../components/visitor/VisitorFacilityTreeSelect';

function getTodayKst(): string {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  return kst.toISOString().slice(0, 10);
}

export default function VisitorReceptionPage() {
  const [date, setDate] = useState(getTodayKst);
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');

  const [sites, setSites] = useState<VisitorSiteDto[]>([]);
  const [zones, setZones] = useState<VisitorZoneDto[]>([]);
  const [allowVehicleRegistration, setAllowVehicleRegistration] = useState(true);
  const [requireDeviceDeclaration, setRequireDeviceDeclaration] = useState(false);
  const [summary, setSummary] = useState<ReceptionDashboardSummaryDto>({
    date: getTodayKst(),
    expectedCount: 0,
    checkedInCount: 0,
    checkedOutCount: 0,
    noShowCount: 0,
  });
  const [items, setItems] = useState<VisitorRequestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Check-in modal state
  const [checkInTarget, setCheckInTarget] = useState<VisitorRequestDto | null>(null);
  const [badgeNo, setBadgeNo] = useState('');
  const [idVerified, setIdVerified] = useState(false);
  const [devicesVerified, setDevicesVerified] = useState(false);

  // Check-out modal state
  const [checkOutTarget, setCheckOutTarget] = useState<VisitorRequestDetailDto | null>(null);
  const [checkOutRefresh, setCheckOutRefresh] = useState<(() => Promise<void>) | null>(null);
  const [badgeReturned, setBadgeReturned] = useState(false);
  const [stickerIntact, setStickerIntact] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Walk-in modal state
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [wiSiteId, setWiSiteId] = useState('');
  const [wiZoneId, setWiZoneId] = useState('');
  const [wiHostQuery, setWiHostQuery] = useState('');
  const [wiHostResults, setWiHostResults] = useState<ContactSearchResultDto[]>([]);
  const [wiHostSearching, setWiHostSearching] = useState(false);
  const [wiHostUserId, setWiHostUserId] = useState('');
  const [wiHostLabel, setWiHostLabel] = useState('');
  const [wiName, setWiName] = useState('');
  const [wiCompany, setWiCompany] = useState('');
  const [wiEmail, setWiEmail] = useState('');
  const [wiPhone, setWiPhone] = useState('');
  const [wiPurpose, setWiPurpose] = useState('');
  const [wiBadge, setWiBadge] = useState('');
  const [wiVehicleNumber, setWiVehicleNumber] = useState('');
  const [wiDevices, setWiDevices] = useState<VisitorDeviceItem[]>([]);
  const [wiNoDevicesConfirmed, setWiNoDevicesConfirmed] = useState(false);
  const [wiIdVerified, setWiIdVerified] = useState(false);
  const [wiDevicesVerified, setWiDevicesVerified] = useState(false);

  // Walk-in QR modal state
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrInfo, setQrInfo] = useState<{ siteName: string; walkInUrl: string } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrCopied, setQrCopied] = useState(false);

  // Dispatch Walk-in modal state
  const [dispatchTarget, setDispatchTarget] = useState<VisitorRequestDto | null>(null);
  const [dHostQuery, setDHostQuery] = useState('');
  const [dHostResults, setDHostResults] = useState<ContactSearchResultDto[]>([]);
  const [dHostSearching, setDHostSearching] = useState(false);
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

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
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
        setAllowVehicleRegistration(meta.allowVehicleRegistration ?? true);
        setRequireDeviceDeclaration(meta.requireDeviceDeclaration ?? false);
        setSummary(res.summary);
        setItems(res.items);
        setSelectedId((prev) => {
          if (prev && res.items.some((i) => i.id === prev)) return prev;
          return res.items[0]?.id ?? null;
        });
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
        setRefreshing(false);
      }
    },
    [date, siteId, status, search, wiSiteId],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!walkInOpen) {
      setWiHostSearching(false);
      return;
    }
    const q = wiHostQuery.trim();
    if (!q) {
      setWiHostResults([]);
      setWiHostSearching(false);
      return;
    }
    let cancelled = false;
    setWiHostSearching(true);
    const t = setTimeout(() => {
      deskApi
        .searchContacts(q)
        .then((res) => {
          if (!cancelled) {
            setWiHostResults(res.filter((c) => c.source === 'SYSTEM_USER').slice(0, 15));
          }
        })
        .catch(() => {
          if (!cancelled) setWiHostResults([]);
        })
        .finally(() => {
          if (!cancelled) setWiHostSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [walkInOpen, wiHostQuery]);

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInTarget || !idVerified || !devicesVerified) return;
    setSubmitting(true);
    try {
      await visitorApi.checkIn(checkInTarget.id, {
        passBadgeNumber: badgeNo.trim() || null,
        idVerified,
        devicesVerified,
      });
      const targetName = checkInTarget.visitorName;
      setCheckInTarget(null);
      setBadgeNo('');
      setDetailRefreshKey((k) => k + 1);
      window.dispatchEvent(new Event('visitor:refresh'));
      setToast({ type: 'success', message: `${targetName} 체크인이 완료되었습니다.` });
      await loadDashboard(true);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '체크인 처리 실패',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkOutTarget || !badgeReturned || !stickerIntact) return;
    setSubmitting(true);
    try {
      await visitorApi.checkOut(checkOutTarget.id);
      const targetName = checkOutTarget.visitorName;
      const refreshFn = checkOutRefresh;
      setCheckOutTarget(null);
      setCheckOutRefresh(null);
      setDetailRefreshKey((k) => k + 1);
      window.dispatchEvent(new Event('visitor:refresh'));
      setToast({ type: 'success', message: `${targetName} 체크아웃이 완료되었습니다.` });
      if (refreshFn) await refreshFn();
      await loadDashboard(true);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '체크아웃 처리 실패',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wiIdVerified || !wiDevicesVerified) return;
    if (!wiSiteId || !wiZoneId || !wiHostUserId.trim() || !wiName.trim() || !wiPhone.trim() || !wiPurpose.trim()) {
      setToast({ type: 'error', message: '필수 항목을 모두 입력해 주세요.' });
      return;
    }
    const validDevices = wiDevices
      .map((d) => ({
        name: d.name.trim(),
        serialNumber: d.serialNumber?.trim() || undefined,
        quantity: d.quantity || 1,
      }))
      .filter((d) => d.name.length > 0);
    if (requireDeviceDeclaration && validDevices.length === 0 && !wiNoDevicesConfirmed) {
      setToast({
        type: 'error',
        message: '반입 물품을 1개 이상 추가하거나 "반입 물품이 없습니다"를 체크해 주세요.',
      });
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
        vehicleNumber: allowVehicleRegistration ? wiVehicleNumber.trim() || null : null,
        devices: validDevices,
        noDevices: validDevices.length === 0 ? wiNoDevicesConfirmed : false,
        passBadgeNumber: wiBadge.trim() || null,
        idVerified: wiIdVerified,
        devicesVerified: wiDevicesVerified,
      });
      setWalkInOpen(false);
      setWiIdVerified(false);
      setWiDevicesVerified(false);
      setWiVehicleNumber('');
      setWiDevices([]);
      setWiNoDevicesConfirmed(false);
      setWiHostQuery('');
      setWiHostResults([]);
      setWiHostUserId('');
      setWiHostLabel('');
      setWiName('');
      setWiCompany('');
      setWiEmail('');
      setWiPhone('');
      setWiPurpose('');
      setWiBadge('');
      setToast({ type: 'success', message: '현장 방문(Walk-in) 등록 및 체크인 처리가 완료되었습니다.' });
      setDetailRefreshKey((k) => k + 1);
      window.dispatchEvent(new Event('visitor:refresh'));
      await loadDashboard(true);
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
    { value: 'CHECKED_IN', label: '체크인 중' },
    { value: 'CHECKED_OUT', label: '체크아웃 완료' },
    { value: 'NO_SHOW', label: '미방문' },
  ];

  const openQrModal = async (targetSiteId?: string) => {
    const sid = targetSiteId || siteId || sites[0]?.id || '';
    if (!sid) {
      setToast({ type: 'error', message: '방문관리가 활성화된 사업장이 없습니다.' });
      return;
    }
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

  const handlePrintWalkInQr = async () => {
    if (!qrInfo?.walkInUrl) return;
    try {
      const dataUrl = await QRCode.toDataURL(qrInfo.walkInUrl, {
        width: 1024,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#1d1d1f', light: '#ffffff' },
      });
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (!doc) {
        iframe.remove();
        return;
      }
      doc.open();
      doc.write(
        `<!doctype html><html><head><title>현장 방문객 셀프 등록 QR</title><style>@page{margin:12mm;}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fff;}img{width:140mm;height:140mm;max-width:85vw;max-height:85vh;object-fit:contain;display:block;}</style></head><body><img id="qr-img" src="${dataUrl}" alt="현장 방문객 셀프 등록 QR" /></body></html>`,
      );
      doc.close();
      const img = doc.getElementById('qr-img') as HTMLImageElement | null;
      const triggerPrint = () => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 1000);
      };
      if (img && !img.complete) {
        img.onload = triggerPrint;
      } else {
        triggerPrint();
      }
    } catch {
      setToast({ type: 'error', message: 'QR 인쇄 준비에 실패했습니다.' });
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
    if (!dispatchTarget) {
      setDHostSearching(false);
      return;
    }
    const q = dHostQuery.trim();
    if (!q) {
      setDHostResults([]);
      setDHostSearching(false);
      return;
    }
    let cancelled = false;
    setDHostSearching(true);
    const t = setTimeout(() => {
      deskApi
        .searchContacts(q)
        .then((res) => {
          if (!cancelled) {
            setDHostResults(res.filter((c) => c.source === 'SYSTEM_USER').slice(0, 15));
          }
        })
        .catch(() => {
          if (!cancelled) setDHostResults([]);
        })
        .finally(() => {
          if (!cancelled) setDHostSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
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
      setDetailRefreshKey((k) => k + 1);
      window.dispatchEvent(new Event('visitor:refresh'));
      setToast({
        type: 'success',
        message: '담당자에게 방문 승인 요청 및 알림을 전송했습니다.',
      });
      await loadDashboard(true);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : '담당자 요청 전송 실패',
      });
    } finally {
      setDispatching(false);
    }
  };

  const renderReceptionActions = (
    detail: VisitorRequestDetailDto,
    { refresh }: { refresh: () => Promise<void> },
  ) => {
    return (
      <div className="flex items-center gap-1.5">
        {(detail.status === 'RECEPTION_PENDING' || detail.status === 'REQUESTED') && (
          <button
            type="button"
            onClick={() => openDispatchModal(detail)}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-[#0071e3]/10 hover:text-[#0071e3]"
          >
            <Send className="h-3.5 w-3.5 text-[#0071e3]" />
            <span>담당자 지정</span>
          </button>
        )}
        {detail.status === 'APPROVED' && (
          <button
            type="button"
            onClick={() => {
              setCheckInTarget(detail);
              setBadgeNo('');
              setIdVerified(false);
              setDevicesVerified(false);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-[#0071e3]/10 hover:text-[#0071e3]"
          >
            <LogIn className="h-3.5 w-3.5 text-[#0071e3]" />
            <span>체크인</span>
          </button>
        )}
        {detail.status === 'CHECKED_IN' && (
          <button
            type="button"
            onClick={() => {
              setCheckOutTarget(detail);
              setCheckOutRefresh(() => refresh);
              setBadgeReturned(false);
              setStickerIntact(false);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.05] hover:text-[#1d1d1f]"
          >
            <LogOut className="h-3.5 w-3.5 text-[#6e6e73]" />
            <span>체크아웃</span>
          </button>
        )}
      </div>
    );
  };

  const statCards = [
    {
      label: '방문 예정',
      value: summary.expectedCount,
      filterStatus: 'APPROVED',
      color: 'text-[#0071e3]',
      dot: 'bg-[#0071e3]',
    },
    {
      label: '체크인 중',
      value: summary.checkedInCount,
      filterStatus: 'CHECKED_IN',
      color: 'text-emerald-600',
      dot: 'bg-emerald-500',
    },
    {
      label: '체크아웃 완료',
      value: summary.checkedOutCount,
      filterStatus: 'CHECKED_OUT',
      color: 'text-slate-700',
      dot: 'bg-slate-400',
    },
    {
      label: '미방문 (No-Show)',
      value: summary.noShowCount,
      filterStatus: 'NO_SHOW',
      color: 'text-orange-600',
      dot: 'bg-orange-500',
    },
  ];

  return (
    <div className="flex h-full w-full overflow-hidden bg-white">
      {/* 좌측 목록 패널 */}
      <section className="flex h-full w-full md:w-[340px] lg:w-[360px] xl:w-[395px] shrink-0 flex-col border-r border-black/[0.08] bg-white">
        <div className="flex items-start justify-between border-b border-black/[0.06] px-4 pt-3.5 pb-2.5">
          <div>
            <h1 className="text-lg font-bold text-[#1d1d1f] leading-tight">안내데스크</h1>
            <p className="mt-0.5 text-[11px] text-[#86868b]">
              당일 {items.length}건 · 체크인·체크아웃 및 현장 등록
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void openQrModal()}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#0071e3] hover:bg-[#0071e3]/10 transition"
              title="현장 등록 QR"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>QR</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWiVehicleNumber('');
                setWiDevices([]);
                setWiNoDevicesConfirmed(false);
                setWiIdVerified(false);
                setWiDevicesVerified(false);
                setWalkInOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#0071e3] hover:bg-[#0071e3]/10 transition"
              title="현장 방문 등록"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>현장 방문</span>
            </button>
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              disabled={refreshing || loading}
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition disabled:opacity-50"
              aria-label="새로고침"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing || loading ? 'animate-spin text-[#0071e3]' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* 요약 카드 */}
        <div className="grid grid-cols-1 gap-1.5 border-b border-black/[0.06] px-3 py-2.5">
          {statCards.map((card) => {
            const active = status === card.filterStatus;
            return (
              <button
                key={card.label}
                type="button"
                onClick={() => setStatus((prev) => (prev === card.filterStatus ? 'ALL' : card.filterStatus))}
                className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                  active
                    ? 'border-[#0071e3]/40 bg-[#0071e3]/[0.06]'
                    : 'border-black/[0.06] bg-[#f5f5f7]/60 hover:bg-[#f5f5f7]'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-[#1d1d1f]">
                  <span className={`h-2 w-2 rounded-full ${card.dot}`} />
                  <span>{card.label}</span>
                </span>
                <span className={`text-sm font-bold ${card.color}`}>
                  {card.value}
                  <span className="ml-0.5 text-[11px] font-medium text-[#86868b]">건</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* 필터 */}
        <div className="space-y-2 border-b border-black/[0.06] px-3 py-2.5">
          <div className="grid grid-cols-2 gap-2">
            <DatePicker size="sm" value={date} onChange={setDate} placeholder="조회 일자" />
            <SelectDropdown size="sm" fullWidth value={siteId} options={siteOptions} onChange={setSiteId} />
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="QR/예약번호/방문자명 검색"
                className="w-full rounded-lg border border-black/[0.1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
              />
            </div>
            <div className="w-28 shrink-0">
              <SelectDropdown size="sm" fullWidth value={status} options={statusOptions} onChange={setStatus} />
            </div>
          </div>
        </div>

        {toast && (
          <div className="px-3 pt-2 shrink-0">
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                toast.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              {toast.message}
            </div>
          </div>
        )}

        {/* 목록 */}
        <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#86868b]">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-[#0071e3]" />
              <span>불러오는 중...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-[#86868b]">
              <ClipboardList className="mx-auto mb-2 h-7 w-7 text-[#86868b]/50" />
              <p className="font-semibold text-[#1d1d1f]">해당 조건의 방문객이 없습니다</p>
            </div>
          ) : (
            items.map((item) => {
              const badge = VISITOR_STATUS_BADGE[item.status] || {
                label: item.status,
                className: 'border-slate-200 bg-slate-100 text-slate-700',
              };
              const isSelected = selectedId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setMobileDetailOpen(true);
                  }}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    isSelected
                      ? 'border-[#0071e3]/40 bg-[#0071e3]/[0.06]'
                      : 'border-transparent hover:bg-[#f5f5f7]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-[#1d1d1f]">
                      {item.visitorName}
                      {item.visitorCompany ? ` (${item.visitorCompany})` : ''}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-mono text-[10px] text-[#86868b]">
                        {item.plannedStartAt.slice(11, 16)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[#424245]">
                    {item.purpose}
                    {item.passBadgeNumber ? ` · 방문증 ${item.passBadgeNumber}` : ''}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[10px] text-[#86868b]">
                    <Building2 className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {item.siteName} · {item.zoneName || '미지정'} ·{' '}
                      {item.hostName || item.requestedHostName || '-'}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-black/[0.06] bg-[#f5f5f7]/40 px-4 py-2 text-[11px] text-[#6e6e73] shrink-0">
          <span>{items.length > 0 ? `총 ${items.length}건` : '0건'}</span>
          <span className="font-mono">{date}</span>
        </div>
      </section>

      {/* 우측 인라인 상세 & 입·퇴실 패널 (데스크톱) */}
      <section className="hidden md:flex flex-1 flex-col min-w-0 h-full bg-white">
        <VisitorDetailPane
          requestId={selectedId}
          refreshKey={detailRefreshKey}
          hideAddContact
          renderActions={renderReceptionActions}
        />
      </section>

      {/* 모바일 상세 오버레이 */}
      {mobileDetailOpen && selectedId && (
        <div className="fixed inset-0 z-40 bg-white md:hidden">
          <VisitorDetailPane
            requestId={selectedId}
            refreshKey={detailRefreshKey}
            hideAddContact
            onCloseMobile={() => setMobileDetailOpen(false)}
            renderActions={renderReceptionActions}
          />
        </div>
      )}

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
            {qrLoading ? (
              <div className="py-10 text-xs text-[#86868b]">QR 링크를 불러오는 중...</div>
            ) : qrInfo ? (
              <div className="space-y-3">
                <div className="mx-auto flex flex-col items-center justify-center rounded-2xl border border-black/[0.08] bg-[#f5f5f7] p-4 w-fit">
                  <QrCodeImage
                    value={qrInfo.walkInUrl}
                    size={168}
                    alt="현장 방문객 셀프 등록 QR 코드"
                  />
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
                  <button
                    type="button"
                    onClick={() => void handlePrintWalkInQr()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-3.5 py-2 text-xs font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>인쇄</span>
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
                <div className="relative">
                  <input
                    type="text"
                    value={dHostQuery}
                    onChange={(e) => setDHostQuery(e.target.value)}
                    placeholder="담당자 이름 또는 이메일로 검색..."
                    className="w-full rounded-lg border border-black/[0.12] px-3 py-2 pr-8"
                  />
                  {dHostSearching && (
                    <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0071e3]" />
                  )}
                </div>
                {dHostUserId && (
                  <div className="mt-1 text-[11px] font-semibold text-[#0071e3]">
                    선택된 담당자: {dHostLabel || dHostUserId}
                  </div>
                )}
                {dHostQuery.trim().length > 0 && (dHostSearching || dHostResults.length > 0) && (
                  <div className="mt-1.5 max-h-32 overflow-y-auto rounded-lg border border-black/[0.1] divide-y divide-black/[0.06]">
                    {dHostSearching && (
                      <div className="flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] text-[#86868b]">
                        <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                        <span>사내 담당자 조회 중...</span>
                      </div>
                    )}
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
                  체크인 - {checkInTarget.visitorName}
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
                  disabled={submitting || !idVerified || !devicesVerified}
                  className="rounded-lg bg-[#0071e3] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? '처리 중...' : '체크인'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Check-out 모달 */}
      {checkOutTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4"
          onClick={() => !submitting && setCheckOutTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <LogOut className="h-4 w-4 text-[#1d1d1f]" />
                <h3 className="text-sm font-semibold text-[#1d1d1f]">
                  체크아웃 - {checkOutTarget.visitorName}
                </h3>
              </div>
              <button type="button" onClick={() => !submitting && setCheckOutTarget(null)}>
                <X className="h-4 w-4 text-[#86868b]" />
              </button>
            </div>
            <form onSubmit={handleCheckOut} className="p-5 space-y-4 text-xs">
              {checkOutTarget.passBadgeNumber && (
                <div className="rounded-lg border border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] flex items-center justify-between">
                  <span className="font-semibold text-[#1d1d1f]">발급된 임시 방문증 번호</span>
                  <span className="font-mono font-bold text-[#0071e3]">
                    {checkOutTarget.passBadgeNumber}
                  </span>
                </div>
              )}
              {checkOutTarget.devices.length > 0 && (
                <div className="rounded-lg border border-black/[0.08] bg-[#f5f5f7] px-3 py-2 text-[11px] space-y-1">
                  <div className="font-semibold text-[#1d1d1f]">신고된 반입 물품</div>
                  <div className="text-[#424245]">
                    {checkOutTarget.devices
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
                  checked={badgeReturned}
                  onChange={(e) => setBadgeReturned(e.target.checked)}
                />
                <span>방문증 회수 완료</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={stickerIntact}
                  onChange={(e) => setStickerIntact(e.target.checked)}
                />
                <span>보안 스티커 유지 확인 완료</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCheckOutTarget(null)}
                  disabled={submitting}
                  className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 font-medium"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={submitting || !badgeReturned || !stickerIntact}
                  className="rounded-lg bg-[#0071e3] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? '처리 중...' : '체크아웃'}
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
          onClick={() => !submitting && setWalkInOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-black/[0.08] bg-[#f5f5f7] px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0071e3]/12 text-[#0071e3]">
                  <UserPlus className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-[14px] font-semibold text-[#1d1d1f]">
                    현장 방문 (Walk-in) 빠른 등록
                  </h2>
                  <p className="text-[11px] text-[#6e6e73]">
                    사전 예약 없이 방문한 현장 방문객을 즉시 등록하고 체크인 처리합니다.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setWalkInOpen(false)}
                className="rounded-lg p-1 text-[#86868b] hover:bg-black/[0.05] hover:text-[#1d1d1f]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateWalkIn} className="flex flex-1 flex-col overflow-hidden text-xs">
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* 1. 시설 · 접견인 카드 */}
                <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-[#0071e3]" />
                      <span>
                        시설 · 접견인 <span className="text-[#ff3b30]">*</span>
                      </span>
                    </span>
                  </div>
                  <div className="p-3.5 space-y-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        방문 시설 <span className="text-[#ff3b30]">*</span>
                      </label>
                      <VisitorFacilityTreeSelect
                        sites={sites}
                        zones={zones}
                        value={wiZoneId}
                        onChange={(selectedZoneId, selectedSiteId) => {
                          setWiZoneId(selectedZoneId);
                          setWiSiteId(selectedSiteId);
                        }}
                        headerLabel="방문 시설 선택"
                        placeholder="방문 시설을 선택하세요"
                        size="md"
                        fullWidth
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        접견인 검색 및 선택 <span className="text-[#ff3b30]">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          value={wiHostQuery}
                          onChange={(e) => setWiHostQuery(e.target.value)}
                          placeholder="담당자 이름 또는 이메일로 검색..."
                          className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 pr-8 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                        />
                        {wiHostSearching && (
                          <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0071e3]" />
                        )}
                      </div>
                      {wiHostUserId && (
                        <div className="mt-1.5 text-[11px] font-semibold text-[#0071e3]">
                          선택된 담당자: {wiHostLabel || wiHostUserId}
                        </div>
                      )}
                      {wiHostQuery.trim().length > 0 && (wiHostSearching || wiHostResults.length > 0) && (
                        <div className="mt-1.5 max-h-28 overflow-y-auto rounded-xl border border-black/[0.1] bg-white divide-y divide-black/[0.06]">
                          {wiHostSearching && (
                            <div className="flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] text-[#86868b]">
                              <Loader2 className="h-3 w-3 animate-spin text-[#0071e3]" />
                              <span>사내 담당자 조회 중...</span>
                            </div>
                          )}
                          {wiHostResults.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                setWiHostUserId(u.id);
                                setWiHostLabel(`${u.name} (${u.email})`);
                                setWiHostResults([]);
                              }}
                              className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[#f5f5f7]"
                            >
                              <span className="font-semibold text-[#1d1d1f]">{u.name}</span>
                              <span className="text-[11px] text-[#86868b]">{u.email}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. 방문자 정보 카드 */}
                <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                    <span className="flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-[#0071e3]" />
                      <span>
                        방문자 정보 <span className="text-[#ff3b30]">*</span>
                      </span>
                    </span>
                  </div>
                  <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        방문자 이름 <span className="text-[#ff3b30]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={wiName}
                        onChange={(e) => setWiName(e.target.value)}
                        placeholder="홍길동"
                        className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        소속
                      </label>
                      <input
                        type="text"
                        value={wiCompany}
                        onChange={(e) => setWiCompany(e.target.value)}
                        placeholder="(주)파트너사 (선택)"
                        className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        연락처 <span className="text-[#ff3b30]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={wiPhone}
                        onChange={(e) => setWiPhone(e.target.value)}
                        placeholder="010-1234-5678"
                        className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        이메일
                      </label>
                      <input
                        type="email"
                        value={wiEmail}
                        onChange={(e) => setWiEmail(e.target.value)}
                        placeholder="visitor@company.com (선택)"
                        className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. 방문 목적 · 방문증 카드 */}
                <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                    <span className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-[#0071e3]" />
                      <span>
                        방문 목적 · 방문증 <span className="text-[#ff3b30]">*</span>
                      </span>
                    </span>
                  </div>
                  <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        방문 목적 <span className="text-[#ff3b30]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={wiPurpose}
                        onChange={(e) => setWiPurpose(e.target.value)}
                        placeholder="예: 프로젝트 미팅"
                        className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                        방문증 번호
                      </label>
                      <input
                        type="text"
                        value={wiBadge}
                        onChange={(e) => setWiBadge(e.target.value)}
                        placeholder="예: V-101 (선택)"
                        className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>
                    {allowVehicleRegistration && (
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                          차량번호 (선택)
                        </label>
                        <input
                          type="text"
                          value={wiVehicleNumber}
                          onChange={(e) => setWiVehicleNumber(e.target.value)}
                          placeholder="예: 12가3456"
                          className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. 반입 물품 신고 카드 */}
                <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                    <span className="flex items-center gap-1.5">
                      <Laptop className="h-3.5 w-3.5 text-[#0071e3]" />
                      <span>반입 물품 (노트북/저장매체 등)</span>
                      {requireDeviceDeclaration ? (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                          필수
                        </span>
                      ) : (
                        <span className="text-[11px] font-normal text-[#86868b]">선택</span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setWiNoDevicesConfirmed(false);
                        setWiDevices((prev) => [...prev, { name: '', serialNumber: '', quantity: 1 }]);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>물품 추가</span>
                    </button>
                  </div>
                  <div className="p-3.5">
                    {wiDevices.length === 0 ? (
                      <div className="space-y-2">
                        <p className="text-[11px] text-[#86868b]">
                          {requireDeviceDeclaration
                            ? '반입할 노트북·태블릿·저장매체 등을 추가하거나, 반입 물품이 없는 경우 아래 확인란을 체크해 주세요.'
                            : '노트북·저장매체 등 반입 물품이 있는 경우 추가해 주세요.'}
                        </p>
                        {requireDeviceDeclaration && (
                          <label className="flex items-center gap-2 text-xs text-[#1d1d1f] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={wiNoDevicesConfirmed}
                              onChange={(e) => setWiNoDevicesConfirmed(e.target.checked)}
                            />
                            <span>반입 물품이 없습니다 (휴대품 미반입 확인)</span>
                          </label>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {wiDevices.map((d, idx) => (
                          <div key={idx} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={d.name}
                              onChange={(e) =>
                                setWiDevices((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)),
                                )
                              }
                              placeholder="물품명 (예: 노트북)"
                              className="flex-1 rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5"
                            />
                            <input
                              type="text"
                              value={d.serialNumber || ''}
                              onChange={(e) =>
                                setWiDevices((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, serialNumber: e.target.value } : it,
                                  ),
                                )
                              }
                              placeholder="시리얼/자산번호 (선택)"
                              className="sm:w-40 rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5"
                            />
                            <button
                              type="button"
                              onClick={() => setWiDevices((prev) => prev.filter((_, i) => i !== idx))}
                              className="self-end sm:self-auto rounded-lg p-1.5 text-[#86868b] hover:bg-rose-50 hover:text-rose-600"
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

                {/* 5. 체크인 확인 사항 카드 */}
                <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
                    <span className="flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-[#0071e3]" />
                      <span>
                        체크인 확인 <span className="text-[#ff3b30]">*</span>
                      </span>
                    </span>
                  </div>
                  <div className="p-3.5 space-y-2.5">
                    <label className="flex items-center gap-2 text-xs text-[#1d1d1f] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wiIdVerified}
                        onChange={(e) => setWiIdVerified(e.target.checked)}
                      />
                      <span>신분증 본인 확인 완료</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[#1d1d1f] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wiDevicesVerified}
                        onChange={(e) => setWiDevicesVerified(e.target.checked)}
                      />
                      <span>반입 물품 확인 및 보안 스티커 부착 완료</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-black/[0.08] bg-[#f5f5f7] px-5 py-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setWalkInOpen(false)}
                  className="h-8 rounded-lg border border-black/[0.1] bg-white px-3.5 text-xs font-semibold text-[#424245] transition hover:bg-black/[0.03] disabled:opacity-50"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={submitting || !wiIdVerified || !wiDevicesVerified}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0071e3] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0077ed] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{submitting ? '등록 중...' : '등록 및 체크인'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
