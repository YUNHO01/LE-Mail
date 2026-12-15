'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Laptop,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  PublicWalkInSiteInfoDto,
  VisitorCompanionItem,
  VisitorDeviceItem,
} from '@lemail/shared-types';
import { visitorApi } from '../../../../lib/visitorApi';

export default function PublicWalkInRegisterPage() {
  const params = useParams<{ token: string }>();
  const siteToken = params?.token || '';

  const [siteInfo, setSiteInfo] = useState<PublicWalkInSiteInfoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [visitorName, setVisitorName] = useState('');
  const [visitorCompany, setVisitorCompany] = useState('');
  const [visitorPosition, setVisitorPosition] = useState('');
  const [visitorEmail, setVisitorEmail] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [requestedHostName, setRequestedHostName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [companionCount, setCompanionCount] = useState(0);
  const [companions, setCompanions] = useState<VisitorCompanionItem[]>([]);
  const [devices, setDevices] = useState<VisitorDeviceItem[]>([]);
  const [noDevicesConfirmed, setNoDevicesConfirmed] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [agreedMap, setAgreedMap] = useState<Record<string, boolean>>({});
  const [signatureName, setSignatureName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState<{ reservationCode: string } | null>(null);

  const loadSite = useCallback(async () => {
    if (!siteToken) return;
    setLoading(true);
    setError(null);
    try {
      const info = await visitorApi.getPublicWalkInSite(siteToken);
      setSiteInfo(info);
    } catch (err) {
      setError(err instanceof Error ? err.message : '유효하지 않은 현장 방문 등록 QR입니다.');
    } finally {
      setLoading(false);
    }
  }, [siteToken]);

  useEffect(() => {
    void loadSite();
  }, [loadSite]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteInfo) return;
    if (
      !visitorName.trim() ||
      !visitorEmail.trim() ||
      !visitorPhone.trim() ||
      !requestedHostName.trim() ||
      !purpose.trim()
    ) {
      setError('이름, 이메일, 연락처, 만날 담당자, 방문 목적은 필수입니다.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const validCompanions = companions.filter((c) => c.name.trim());
      const validDevices = devices
        .map((d) => ({
          name: d.name.trim(),
          serialNumber: d.serialNumber?.trim() || undefined,
          quantity: d.quantity || 1,
        }))
        .filter((d) => d.name.length > 0);
      if (siteInfo.requireDeviceDeclaration && validDevices.length === 0 && !noDevicesConfirmed) {
        setError('반입 물품을 1개 이상 추가하거나 "반입 물품이 없습니다"를 체크해 주세요.');
        setSubmitting(false);
        return;
      }
      const res = await visitorApi.submitPublicWalkIn(siteToken, {
        visitorName: visitorName.trim(),
        visitorCompany: visitorCompany.trim() || null,
        visitorPosition: visitorPosition.trim() || null,
        visitorEmail: visitorEmail.trim(),
        visitorPhone: visitorPhone.trim(),
        requestedHostName: requestedHostName.trim(),
        purpose: purpose.trim(),
        companionCount: Math.max(companionCount, validCompanions.length),
        companions: validCompanions,
        vehicleNumber: siteInfo.allowVehicleRegistration ? vehicleNumber.trim() || null : undefined,
        devices: validDevices,
        noDevices: validDevices.length === 0 ? noDevicesConfirmed : false,
        consents: siteInfo.activeTerms.map((t) => ({
          termId: t.id,
          agreed: Boolean(agreedMap[t.id]),
          signatureName: signatureName.trim() || visitorName.trim(),
        })),
      });
      setCompleted({ reservationCode: res.reservationCode });
    } catch (err) {
      setError(err instanceof Error ? err.message : '방문 등록 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f7] text-xs text-[#86868b] gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
        <span>방문 등록 페이지를 불러오는 중입니다...</span>
      </div>
    );
  }

  if (error && !siteInfo) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f7] p-4">
        <div className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 text-center shadow-lg space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-base font-bold text-[#1d1d1f]">방문 등록 링크 오류</h1>
          <p className="text-xs text-[#6e6e73]">{error}</p>
        </div>
      </div>
    );
  }

  if (!siteInfo) return null;

  if (completed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f7] p-4">
        <div className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 text-center shadow-lg space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <p className="font-mono text-xs font-semibold text-[#0071e3]">
              접수번호 {completed.reservationCode}
            </p>
            <h1 className="text-lg font-bold text-[#1d1d1f]">현장 방문 등록이 완료되었습니다</h1>
            <p className="text-xs text-[#6e6e73] leading-relaxed">
              안내데스크에서 등록 정보를 확인하고 담당자에게 승인 요청을 전달합니다.
              잠시 로비에서 대기해 주세요.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f5f7] py-8 px-4">
      <div className="mx-auto max-w-xl space-y-5">
        <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-2">
          <h1 className="text-xl font-bold text-[#1d1d1f]">현장 방문 등록</h1>
          <p className="text-xs text-[#6e6e73]">
            방문자 정보와 만날 담당자, 방문 목적을 입력해 주세요.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-6 shadow-sm space-y-4 text-xs"
        >
          {/* 1. 방문자 기본 정보 */}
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
                  이름 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={visitorName}
                  onChange={(e) => setVisitorName(e.target.value)}
                  placeholder="홍길동"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                  소속 회사/기관
                </label>
                <input
                  type="text"
                  value={visitorCompany}
                  onChange={(e) => setVisitorCompany(e.target.value)}
                  placeholder="(주)파트너사"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">직책</label>
                <input
                  type="text"
                  value={visitorPosition}
                  onChange={(e) => setVisitorPosition(e.target.value)}
                  placeholder="팀장 / 매니저"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                  이메일 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={visitorEmail}
                  onChange={(e) => setVisitorEmail(e.target.value)}
                  placeholder="visitor@company.com"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                  연락처 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="tel"
                  required
                  value={visitorPhone}
                  onChange={(e) => setVisitorPhone(e.target.value)}
                  placeholder="010-1234-5678"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* 2. 방문 정보 */}
          <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
              <span className="flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>
                  방문 정보 <span className="text-[#ff3b30]">*</span>
                </span>
              </span>
            </div>
            <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                  만날 담당자 (성명/부서) <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={requestedHostName}
                  onChange={(e) => setRequestedHostName(e.target.value)}
                  placeholder="예: 김철수 매니저 / 개발팀"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                  방문 목적 <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="예: 프로젝트 협의 미팅"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
              {siteInfo.allowVehicleRegistration && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                    차량번호 (선택)
                  </label>
                  <input
                    type="text"
                    value={vehicleNumber}
                    onChange={(e) => setVehicleNumber(e.target.value)}
                    placeholder="12가3456"
                    className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          {/* 3. 동반 방문객 */}
          <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
              <span className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>동반 방문객</span>
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-normal text-[#6e6e73]">동반자 수</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={companionCount}
                  onChange={(e) => setCompanionCount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-14 rounded-lg border border-black/[0.12] bg-white px-2 py-1 text-center text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCompanions((prev) => [...prev, { name: '', company: '', position: '' }]);
                    if (companionCount < companions.length + 1) {
                      setCompanionCount(companions.length + 1);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
                >
                  <Plus className="h-3 w-3" />
                  <span>동반자 상세 추가</span>
                </button>
              </div>
            </div>
            <div className="p-3.5">
              {companions.length === 0 ? (
                <p className="text-[11px] text-[#86868b]">
                  동반 방문객이 있는 경우 인원 수를 입력하거나 상세 정보를 추가해 주세요.
                </p>
              ) : (
                <div className="space-y-2">
                  {companions.map((c, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                      <input
                        type="text"
                        value={c.name}
                        onChange={(e) => {
                          const next = [...companions];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setCompanions(next);
                        }}
                        placeholder="동반자 이름 *"
                        className="rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        value={c.company || ''}
                        onChange={(e) => {
                          const next = [...companions];
                          next[idx] = { ...next[idx], company: e.target.value };
                          setCompanions(next);
                        }}
                        placeholder="소속 (선택)"
                        className="rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        value={c.position || ''}
                        onChange={(e) => {
                          const next = [...companions];
                          next[idx] = { ...next[idx], position: e.target.value };
                          setCompanions(next);
                        }}
                        placeholder="직책 (선택)"
                        className="rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => setCompanions((prev) => prev.filter((_, i) => i !== idx))}
                        className="justify-self-end rounded-lg p-1.5 text-[#86868b] hover:bg-rose-50 hover:text-rose-600"
                        aria-label="동반자 삭제"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 4. 반입 물품 신고 */}
          <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
              <span className="flex items-center gap-1.5">
                <Laptop className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>반입 물품 (노트북/저장매체 등)</span>
                {siteInfo.requireDeviceDeclaration ? (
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
                  setNoDevicesConfirmed(false);
                  setDevices((prev) => [...prev, { name: '', serialNumber: '', quantity: 1 }]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1d1d1f] hover:bg-black/[0.03]"
              >
                <Plus className="h-3 w-3" />
                <span>물품 추가</span>
              </button>
            </div>
            <div className="p-3.5">
              {devices.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#86868b]">
                    {siteInfo.requireDeviceDeclaration
                      ? '반입할 노트북·태블릿·저장매체 등을 추가하거나, 반입 물품이 없는 경우 아래 확인란을 체크해 주세요.'
                      : '노트북·저장매체 등 반입 물품이 있는 경우 추가해 주세요.'}
                  </p>
                  {siteInfo.requireDeviceDeclaration && (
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
                        onChange={(e) =>
                          setDevices((prev) => prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)))
                        }
                        placeholder="물품명 (예: 노트북)"
                        className="flex-1 rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        value={d.serialNumber || ''}
                        onChange={(e) =>
                          setDevices((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, serialNumber: e.target.value } : it)),
                          )
                        }
                        placeholder="시리얼/자산번호 (선택)"
                        className="sm:w-40 rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5"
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
          </div>

          {/* 5. 약관 동의 및 전자 서명 */}
          <div className="rounded-2xl border border-black/[0.08] bg-[#f5f5f7]/60 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-black/[0.06] bg-white/80 text-xs font-semibold text-[#1d1d1f]">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>
                  약관 동의 및 전자 서명 <span className="text-[#ff3b30]">*</span>
                </span>
              </span>
            </div>
            <div className="p-3.5 space-y-3">
              {siteInfo.activeTerms.map((term) => (
                <div
                  key={term.id}
                  className="rounded-xl border border-black/[0.06] bg-white p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1d1d1f]">
                      {term.title} (v{term.version})
                    </span>
                    <span className="text-[10px] font-semibold text-[#0071e3]">
                      {term.isRequired ? '필수' : '선택'}
                    </span>
                  </div>
                  <div
                    className="max-h-24 overflow-y-auto rounded-lg border border-black/[0.06] bg-[#f5f5f7]/50 p-2.5 text-[11px] text-[#424245]"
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
                    <span>위 내용을 확인하고 동의합니다.</span>
                  </label>
                </div>
              ))}

              <div>
                <label className="block text-[11px] font-medium text-[#6e6e73] mb-1">
                  전자 서명 (성명) <span className="text-[#ff3b30]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={signatureName}
                  onChange={(e) => setSignatureName(e.target.value)}
                  placeholder="성명을 입력하세요"
                  className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-xs text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#0071e3] py-2.5 text-xs font-semibold text-white hover:bg-[#0077ed] disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>등록 중...</span>
              </>
            ) : (
              <>
                <UserCheck className="h-4 w-4" />
                <span>방문 요청 등록</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
