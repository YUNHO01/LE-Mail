'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { PublicWalkInSiteInfoDto, VisitorCompanionItem } from '@lemail/shared-types';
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
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0071e3]">
            <Building2 className="h-4 w-4" />
            <span>{siteInfo.siteName}</span>
          </div>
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
          className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-sm space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">이름 *</label>
              <input
                type="text"
                required
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="홍길동"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">소속 회사/기관</label>
              <input
                type="text"
                value={visitorCompany}
                onChange={(e) => setVisitorCompany(e.target.value)}
                placeholder="(주)파트너사"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">직책</label>
              <input
                type="text"
                value={visitorPosition}
                onChange={(e) => setVisitorPosition(e.target.value)}
                placeholder="팀장 / 매니저"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">이메일 *</label>
              <input
                type="email"
                required
                value={visitorEmail}
                onChange={(e) => setVisitorEmail(e.target.value)}
                placeholder="visitor@company.com"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">연락처 *</label>
              <input
                type="tel"
                required
                value={visitorPhone}
                onChange={(e) => setVisitorPhone(e.target.value)}
                placeholder="010-1234-5678"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">만날 담당자 (성명/부서) *</label>
              <input
                type="text"
                required
                value={requestedHostName}
                onChange={(e) => setRequestedHostName(e.target.value)}
                placeholder="예: 김철수 매니저 / 개발팀"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">방문 목적 *</label>
            <input
              type="text"
              required
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="예: 프로젝트 협의 미팅"
              className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
            />
          </div>

          {/* 동반자 수 및 동반자 정보 */}
          <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[#1d1d1f]">
                <Users className="h-3.5 w-3.5 text-[#0071e3]" />
                <span>동반 방문객</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#6e6e73]">동반자 수</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={companionCount}
                  onChange={(e) => setCompanionCount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-16 rounded-lg border border-black/[0.12] bg-white px-2 py-1 text-center text-xs"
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
            {companions.length > 0 && (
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
                      className="rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5"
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
                      className="rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5"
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
                      className="rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5"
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

          {siteInfo.allowVehicleRegistration && (
            <div>
              <label className="block font-semibold mb-1">차량번호 (선택)</label>
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="12가3456"
                className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
              />
            </div>
          )}

          {/* 약관 / NDA */}
          {siteInfo.activeTerms.length > 0 && (
            <div className="space-y-3 pt-1">
              {siteInfo.activeTerms.map((term) => (
                <div
                  key={term.id}
                  className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/50 p-3.5 space-y-2"
                >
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
                    className="max-h-24 overflow-y-auto rounded-lg border border-black/[0.06] bg-white p-2.5 text-[11px] text-[#424245]"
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
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1">전자 서명 (성명) *</label>
            <input
              type="text"
              required
              value={signatureName}
              onChange={(e) => setSignatureName(e.target.value)}
              placeholder="성명을 입력하세요"
              className="w-full rounded-lg border border-black/[0.12] px-3 py-2"
            />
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
