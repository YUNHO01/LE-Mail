'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  FileCheck2,
  Laptop,
  Loader2,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { PublicVisitorPassDto, VisitorDeviceItem } from '@lemail/shared-types';
import { visitorApi } from '../../../../lib/visitorApi';
import { QrCodeImage } from '../../../../components/common/QrCodeImage';
import { VISITOR_STATUS_BADGE } from '../../../../components/visitor/VisitorDetailDrawer';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalVisitRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso.slice(0, 16).replace('T', ' ')} ~ ${endIso.slice(11, 16)}`;
  }
  const sDate = `${s.getFullYear()}-${pad2(s.getMonth() + 1)}-${pad2(s.getDate())}`;
  const sTime = `${pad2(s.getHours())}:${pad2(s.getMinutes())}`;
  const eTime = `${pad2(e.getHours())}:${pad2(e.getMinutes())}`;
  return `${sDate} ${sTime} ~ ${eTime}`;
}

export default function PublicVisitorPassPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || '';

  const [data, setData] = useState<PublicVisitorPassDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [visitorName, setVisitorName] = useState('');
  const [visitorCompany, setVisitorCompany] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [devices, setDevices] = useState<VisitorDeviceItem[]>([]);
  const [noDevicesConfirmed, setNoDevicesConfirmed] = useState(false);
  const [agreedMap, setAgreedMap] = useState<Record<string, boolean>>({});
  const [signatureName, setSignatureName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);

  const loadPass = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await visitorApi.getPublicPass(token);
      setData(res);
      setVisitorName(res.visitorName);
      setVisitorCompany(res.visitorCompany || '');
      setVehicleNumber(res.vehicleNumber || '');
      setDevices(res.devices || []);
      const initialAgreed: Record<string, boolean> = {};
      res.consents.forEach((c) => {
        if (c.agreed) initialAgreed[c.termId] = true;
      });
      setAgreedMap(initialAgreed);
      setSignatureName(res.consents[0]?.signatureName || res.visitorName);
    } catch (err) {
      setError(err instanceof Error ? err.message : '유효하지 않거나 만료된 방문 패스입니다.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPass();
  }, [loadPass]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const validDevices = devices
      .map((d) => ({
        name: d.name.trim(),
        serialNumber: d.serialNumber?.trim() || undefined,
        quantity: d.quantity || 1,
      }))
      .filter((d) => d.name.length > 0);
    if (data.requireDeviceDeclaration && validDevices.length === 0 && !noDevicesConfirmed) {
      setError('반입 물품을 1개 이상 추가하거나 "반입 물품이 없습니다"를 체크해 주세요.');
      return;
    }
    setSubmitting(true);
    setSubmitMsg(null);
    setError(null);
    try {
      const res = await visitorApi.submitPublicPass(token, {
        visitorName: visitorName.trim() || undefined,
        visitorCompany: visitorCompany.trim() || null,
        vehicleNumber: data.allowVehicleRegistration ? vehicleNumber.trim() || null : undefined,
        devices: validDevices,
        noDevices: validDevices.length === 0 ? noDevicesConfirmed : false,
        consents: data.activeTerms.map((t) => ({
          termId: t.id,
          agreed: Boolean(agreedMap[t.id]),
          signatureName: signatureName.trim() || visitorName.trim(),
        })),
      });
      setData(res);
      setSubmitMsg('사전 등록 및 약관·보안서약서 동의가 완료되었습니다.');
    } catch (err) {
      setError(err instanceof Error ? err.message : '등록 처리 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f7] text-xs text-[#86868b] gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
        <span>방문 패스를 확인하는 중입니다...</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f7] p-4">
        <div className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 text-center shadow-lg space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-base font-bold text-[#1d1d1f]">방문 패스를 확인할 수 없습니다</h1>
          <p className="text-xs text-[#6e6e73]">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const badge = VISITOR_STATUS_BADGE[data.status] || {
    label: data.status,
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  };

  return (
    <div className="min-h-screen bg-[#f5f5f7] py-8 px-4">
      <div className="mx-auto max-w-xl space-y-5">
        {/* 헤더 카드 */}
        <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-[#0071e3]">
              {data.reservationCode}
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}>
              {badge.label}
            </span>
          </div>
          <h1 className="text-xl font-bold text-[#1d1d1f]">방문객 사전 등록 및 출입 패스</h1>
          <div className="space-y-1.5 text-xs text-[#424245]">
            <div className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 text-[#0071e3]" />
              <span>
                {data.siteName} · {data.zoneName} (접견인: {data.hostName})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="h-3.5 w-3.5 text-[#0071e3]" />
              <span>{formatLocalVisitRange(data.plannedStartAt, data.plannedEndAt)}</span>
            </div>
          </div>
        </div>

        {/* QR 패스 영역 (승인 + 필수 동의 완료 시) */}
        {data.qrPayload ? (
          <div className="rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm space-y-3">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <QrCode className="h-4 w-4" />
              <span>체크인 QR 패스 발급 완료</span>
            </div>
            <div className="mx-auto flex flex-col items-center justify-center rounded-xl border border-black/[0.08] bg-[#f5f5f7] p-3.5 w-fit">
              <QrCodeImage
                value={data.qrPayload}
                size={160}
                alt={`방문 체크인 QR 패스 (${data.reservationCode})`}
              />
              <span className="mt-2 font-mono text-[10px] text-[#6e6e73] break-all">
                {data.reservationCode}
              </span>
            </div>
            <p className="text-[11px] text-[#6e6e73]">
              방문 당일 안내데스크에서 위 예약번호 또는 QR 코드를 제시해 주세요.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            방문 승인 및 아래 필수 약관·보안서약서 동의 완료 후 체크인 QR 패스가 활성화됩니다.
          </div>
        )}

        {submitMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{submitMsg}</span>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* 사전 등록 및 약관 동의 폼 */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 border-b border-black/[0.06] pb-2.5">
            <FileCheck2 className="h-4 w-4 text-[#0071e3]" />
            <h2 className="text-sm font-bold text-[#1d1d1f]">방문자 정보 및 약관 동의</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">방문자명</label>
              <input
                type="text"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">소속</label>
              <input
                type="text"
                value={visitorCompany}
                onChange={(e) => setVisitorCompany(e.target.value)}
                className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] text-[#6e6e73]">
            <div>등록 이메일: {data.visitorEmailMasked}</div>
            <div>등록 연락처: {data.visitorPhoneMasked}</div>
          </div>

          {data.allowVehicleRegistration && (
            <div>
              <label className="block font-semibold mb-1">차량번호 (선택)</label>
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="12가3456"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
              />
            </div>
          )}

          {/* 반입 물품 신고 */}
          <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[#1d1d1f]">
                <Laptop className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>반입 물품 (노트북/저장매체 등)</span>
                {data.requireDeviceDeclaration ? (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                    필수
                  </span>
                ) : (
                  <span className="text-[10px] font-normal text-[#86868b]">(선택)</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setNoDevicesConfirmed(false);
                  setDevices((prev) => [...prev, { name: '', serialNumber: '', quantity: 1 }]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
              >
                <Plus className="h-3 w-3" />
                <span>물품 추가</span>
              </button>
            </div>
            {devices.length === 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] text-[#86868b]">
                  {data.requireDeviceDeclaration
                    ? '반입할 노트북·태블릿·저장매체 등을 추가하거나, 반입 물품이 없는 경우 아래 확인란을 체크해 주세요.'
                    : '노트북·저장매체 등 반입 물품이 있는 경우 추가해 주세요.'}
                </p>
                {data.requireDeviceDeclaration && (
                  <label className="flex items-center gap-2 text-xs text-[#1d1d1f] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={noDevicesConfirmed}
                      onChange={(e) => setNoDevicesConfirmed(e.target.checked)}
                    />
                    <span>반입 물품이 없습니다 (휴대품 미반입 확인)</span>
                  </label>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {devices.map((d, idx) => (
                  <div key={idx} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={d.name}
                      onChange={(e) => {
                        const next = [...devices];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setDevices(next);
                      }}
                      placeholder="품명 (예: 노트북)"
                      className="flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs"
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
                      className="flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setDevices((prev) => prev.filter((_, i) => i !== idx))}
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

          {/* 약관 / NDA 목록 */}
          <div className="space-y-3 pt-2">
            {data.activeTerms.map((term) => (
              <div key={term.id} className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/50 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#1d1d1f] flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#0071e3]" />
                    {term.title} (v{term.version})
                  </span>
                  <span className="text-[10px] font-semibold text-[#0071e3]">
                    {term.isRequired ? '필수' : '선택'}
                  </span>
                </div>
                <div
                  className="max-h-28 overflow-y-auto rounded-lg border border-black/[0.06] bg-white p-2.5 text-[11px] text-[#424245]"
                  dangerouslySetInnerHTML={{ __html: term.contentHtml }}
                />
                <label className="flex items-center gap-2 font-medium text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(agreedMap[term.id])}
                    onChange={(e) =>
                      setAgreedMap((prev) => ({ ...prev, [term.id]: e.target.checked }))
                    }
                  />
                  <span>위 내용(수집 목적·항목·보유기간·동의 거부 권리)을 확인하고 동의합니다.</span>
                </label>
              </div>
            ))}
          </div>

          <div>
            <label className="block font-semibold mb-1">전자 서명 (성명) *</label>
            <input
              type="text"
              value={signatureName}
              onChange={(e) => setSignatureName(e.target.value)}
              placeholder="성명을 입력하세요"
              required
              className="w-full rounded-lg border border-black/[0.12] px-3 py-1.5"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#0071e3] py-2.5 text-xs font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50"
          >
            {submitting ? '저장 중...' : '사전 등록 및 동의 제출'}
          </button>
        </form>
      </div>
    </div>
  );
}
