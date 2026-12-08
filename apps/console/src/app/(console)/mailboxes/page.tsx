'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { fetchApi } from '@/lib/api';
import { MailboxDto, DomainDto } from '@lemail/shared-types';
import { PageHeader, SearchInput, TableUtilityButtons, SelectDropdown } from '@/components/common';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { exportTableToExcel } from '@/lib/excel';
import {
  Mail,
  Plus,
  Search,
  Trash2,
  Check,
  X,
  RefreshCw,
  Copy,
  FileSpreadsheet,
  Printer,
  ChevronLeft,
  ChevronRight,
  Globe,
  CheckCircle2,
  XCircle,
  Inbox,
  AlertCircle,
} from 'lucide-react';

export default function MailboxesPage() {
  const [mailboxes, setMailboxes] = useState<MailboxDto[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [loading, setLoading] = useState(true);

  // Selection & Pagination
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // 모달 상태
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [availableDomains, setAvailableDomains] = useState<DomainDto[]>([]);
  const [newLocalPart, setNewLocalPart] = useState('');
  const [selectedDomain, setSelectedDomain] = useState('');
  const [creating, setCreating] = useState(false);

  const loadMailboxes = async () => {
    try {
      setLoading(true);
      const res = await fetchApi<{ items: MailboxDto[]; total: number }>(
        `/mailboxes?search=${encodeURIComponent(search)}&limit=100`,
      );
      setMailboxes(res.items || []);
      setTotal(res.total || 0);
      setSelectedIds([]);
      setPage(1);
    } catch (err: any) {
      alert(err.message || '사서함 목록 조회 실패');
    } finally {
      setLoading(false);
    }
  };

  const loadAvailableDomains = async () => {
    try {
      const domains = await fetchApi<DomainDto[]>('/domains/active');
      setAvailableDomains(domains || []);
      if (domains && domains.length > 0) {
        const defaultDom = domains.find((d) => d.isDefault) || domains[0];
        setSelectedDomain(defaultDom.name);
      }
    } catch (err) {
      console.error('Failed to load active domains', err);
    }
  };

  useEffect(() => {
    loadMailboxes();
  }, [search]);

  const openCreateModal = () => {
    loadAvailableDomains();
    setNewLocalPart('');
    setIsModalOpen(true);
  };

  // 필터링 적용
  const filteredMailboxes = useMemo(() => {
    if (statusFilter === 'all') return mailboxes;
    if (statusFilter === 'active') return mailboxes.filter((m) => m.isActive);
    if (statusFilter === 'disabled') return mailboxes.filter((m) => !m.isActive);
    return mailboxes;
  }, [mailboxes, statusFilter]);

  // 페이징 계산
  const totalPages = Math.max(1, Math.ceil(filteredMailboxes.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedMailboxes = filteredMailboxes.slice(startIndex, startIndex + pageSize);

  const displayStart = filteredMailboxes.length === 0 ? 0 : startIndex + 1;
  const displayEnd = Math.min(startIndex + pageSize, filteredMailboxes.length);

  // 선택 핸들러
  const allCurrentSelected =
    paginatedMailboxes.length > 0 &&
    paginatedMailboxes.every((m) => selectedIds.includes(m.id));

  const handleSelectAll = () => {
    if (allCurrentSelected) {
      setSelectedIds((prev) =>
        prev.filter((id) => !paginatedMailboxes.some((m) => m.id === id))
      );
    } else {
      const toAdd = paginatedMailboxes.map((m) => m.id);
      setSelectedIds((prev) => Array.from(new Set([...prev, ...toAdd])));
    }
  };

  const handleToggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // 클립보드 복사
  const handleCopy = async () => {
    const targets =
      selectedIds.length > 0
        ? filteredMailboxes.filter((m) => selectedIds.includes(m.id))
        : paginatedMailboxes;

    if (targets.length === 0) return;

    const header = ['등록일자', '이메일 주소', '도메인', '상태'].join('\t');
    const rows = targets.map((m) => {
      const created = new Date(m.createdAt).toISOString().slice(0, 10);
      const status = m.isActive ? 'Active (수신 허용)' : 'Disabled (차단)';
      return [created, m.email, m.domain, status].join('\t');
    });

    const text = [header, ...rows].join('\n');
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // 엑셀 내보내기 (.xlsx) (해당 페이지 목록 또는 선택된 항목)
  const handleExcelExport = () => {
    const targets =
      selectedIds.length > 0
        ? filteredMailboxes.filter((m) => selectedIds.includes(m.id))
        : paginatedMailboxes;

    if (targets.length === 0) {
      alert('내보낼 사서함 데이터가 없습니다.');
      return;
    }

    const headers = ['등록일자', '이메일 주소', '도메인', '상태'];
    const rows = targets.map((m) => {
      const created = new Date(m.createdAt).toISOString().slice(0, 10);
      const status = m.isActive ? 'Active (수신 허용)' : 'Disabled (차단)';
      return [created, m.email, m.domain, status];
    });

    const today = new Date().toISOString().slice(0, 10);
    exportTableToExcel({
      filename: `LEMail_Mailboxes_${today}.xlsx`,
      sheetName: '사서함목록',
      headers,
      rows,
    });
  };

  // 인쇄
  const handlePrint = () => {
    window.print();
  };

  const handleToggleActive = async (mailbox: MailboxDto) => {
    try {
      await fetchApi(`/mailboxes/${mailbox.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !mailbox.isActive }),
      });
      loadMailboxes();
    } catch (err: any) {
      alert(err.message || '상태 변경 실패');
    }
  };

  const handleDelete = async (id: string, email: string) => {
    if (!confirm(`사서함 '${email}'을 정말 삭제하시겠습니까?`)) return;
    try {
      await fetchApi(`/mailboxes/${id}`, { method: 'DELETE' });
      loadMailboxes();
    } catch (err: any) {
      alert(err.message || '삭제 실패');
    }
  };

  const handleBulkDelete = async () => {
    if (!confirm(`선택한 ${selectedIds.length}개의 사서함을 삭제하시겠습니까?`)) return;
    try {
      await Promise.all(
        selectedIds.map((id) => fetchApi(`/mailboxes/${id}`, { method: 'DELETE' }))
      );
      loadMailboxes();
    } catch (err: any) {
      alert(err.message || '일괄 삭제 중 오류가 발생했습니다.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const local = newLocalPart.trim();
    if (!local) {
      alert('사서함 계정 아이디를 입력해 주세요.');
      return;
    }
    if (!selectedDomain) {
      alert('도메인을 선택해 주세요.');
      return;
    }

    const fullEmail = `${local}@${selectedDomain}`.toLowerCase();

    try {
      setCreating(true);
      await fetchApi('/mailboxes', {
        method: 'POST',
        body: JSON.stringify({
          email: fullEmail,
          domain: selectedDomain,
        }),
      });
      setIsModalOpen(false);
      setNewLocalPart('');
      loadMailboxes();
    } catch (err: any) {
      alert(err.message || '사서함 생성 실패');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <PageHeader
        title="사서함 관리"
        icon={<Mail className="h-6 w-6 text-sky-600" />}
        subtitle="등록된 도메인의 사용자 사서함을 등록하고 인바운드 수신 상태를 관리합니다."
        action={
          <button
            onClick={openCreateModal}
            className="btn btn-sm btn-primary inline-flex items-center gap-1.5 text-xs font-semibold print:hidden"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>신규 사서함 등록</span>
          </button>
        }
      />

      {/* Main Table Container */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden transition printable-area">
        {/* 인쇄 전용 헤더 (인쇄 시 상단에만 노출) */}
        <div className="hidden print:block p-4 border-b-2 border-slate-800">
          <h2 className="text-base font-bold text-slate-900">[LEMail] 사서함 관리 목록</h2>
          <div className="text-xs text-slate-600 mt-1">
            출력일시: {new Date().toLocaleString('ko-KR')} | 목록 {paginatedMailboxes.length}건
          </div>
        </div>

        {/* 1단 카드 헤더 (h-12) */}
        <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="h-4 w-4 text-sky-600 shrink-0" />
            <span className="text-xs font-bold text-slate-900">사서함 목록</span>
            <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
              {mailboxes.length}
            </span>
          </div>
          <TableUtilityButtons
            onCopy={handleCopy}
            onExcel={handleExcelExport}
            onPrint={handlePrint}
            copied={copied}
            extraActions={
              <button
                type="button"
                onClick={loadMailboxes}
                title="새로고침"
                className="btn btn-sm btn-secondary p-1.5 text-slate-500 hover:text-slate-800"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            }
          />
        </div>

        {/* 2단 필터/검색 바 (h-11) */}
        <div className="h-11 px-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-white print-toolbar print:hidden">
          <div className="flex items-center gap-2">
            <SelectDropdown
              options={[
                { value: 'all', label: '모든 상태' },
                { value: 'active', label: 'Active (수신 허용)' },
                { value: 'disabled', label: 'Disabled (차단)' },
              ]}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as any)}
              headerLabel="사서함 상태 필터"
              size="sm"
              menuWidthClass="w-48"
            />

            <div className="w-60">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="이메일 또는 도메인 검색..."
                size="sm"
              />
            </div>
          </div>

          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-lg border border-sky-200">
                {selectedIds.length}개 선택
              </span>
              <button
                type="button"
                onClick={handleBulkDelete}
                className="btn btn-sm btn-secondary text-[11px] font-medium text-rose-600 hover:text-rose-700 border-rose-200 hover:border-rose-300 bg-rose-50/50"
              >
                선택 삭제
              </button>
            </div>
          )}
        </div>

        {/* 데이터 테이블 */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            {/* 테이블 헤더 */}
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                <th className="w-10 px-4 py-3 text-center print:hidden">
                  <input
                    type="checkbox"
                    checked={allCurrentSelected}
                    onChange={handleSelectAll}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                    title="전체 선택"
                  />
                </th>
                <th className="w-28 px-4 py-3 whitespace-nowrap">등록일자</th>
                <th className="px-4 py-3 whitespace-nowrap">사서함 계정 정보</th>
                <th className="w-48 px-4 py-3 whitespace-nowrap">소속 도메인</th>
                <th className="w-40 px-4 py-3 text-center whitespace-nowrap">수신 상태</th>
                <th className="w-20 px-4 py-3 text-right whitespace-nowrap print:hidden">관리</th>
              </tr>
            </thead>

            {/* 테이블 본문 */}
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-400">
                    <div className="flex items-center justify-center gap-2">
                      <RefreshCw className="h-5 w-5 animate-spin text-sky-600" />
                      <span className="font-medium">사서함 목록을 불러오는 중...</span>
                    </div>
                  </td>
                </tr>
              ) : paginatedMailboxes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center">
                      <Inbox className="h-10 w-10 text-slate-300 mb-2 stroke-1" />
                      <p className="font-semibold text-slate-600 text-sm">등록된 사서함이 없습니다.</p>
                      <p className="text-xs text-slate-400 mt-1">상단의 '신규 사서함 등록' 버튼을 눌러 추가하세요.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedMailboxes.map((mb) => {
                  const isSelected = selectedIds.includes(mb.id);
                  const createdDate = new Date(mb.createdAt).toISOString().slice(0, 10);
                  const userLocal = mb.email.split('@')[0] || mb.email;

                  return (
                    <tr
                      key={mb.id}
                      className={`transition-colors duration-100 hover:bg-slate-50/80 ${
                        isSelected ? 'bg-sky-50/40' : 'bg-white'
                      }`}
                    >
                      {/* 선택 체크박스 */}
                      <td
                        className="px-4 py-3.5 text-center print:hidden"
                        onClick={(e) => handleToggleSelect(mb.id, e)}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                        />
                      </td>

                      {/* 등록일자 */}
                      <td className="px-4 py-3.5 whitespace-nowrap text-slate-600 font-mono">
                        {createdDate}
                      </td>

                      {/* 사서함 계정 정보 (아이콘 + 이메일) */}
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                            <Mail className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate max-w-sm">
                              {mb.email}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              계정명: {userLocal}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 소속 도메인 */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-slate-600">
                          <Globe className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-mono text-xs">{mb.domain}</span>
                        </div>
                      </td>

                      {/* 수신 상태 (토글 버튼) */}
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(mb)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                            mb.isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                          }`}
                          title="상태 클릭 시 활성/비활성 토글"
                        >
                          {mb.isActive ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              <span>Active (수신 허용)</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3.5 w-3.5 text-slate-400" />
                              <span>Disabled (차단)</span>
                            </>
                          )}
                        </button>
                      </td>

                      {/* 관리 액션 */}
                      <td className="px-4 py-3.5 text-right whitespace-nowrap print:hidden">
                        <button
                          type="button"
                          onClick={() => handleDelete(mb.id, mb.email)}
                          className="p-1 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                          title="사서함 삭제"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 하단 페이징 및 카운트 바 */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-500 print:hidden">
          <div>
            총 <span className="font-semibold text-slate-800">{filteredMailboxes.length}</span>건 중{' '}
            <span className="font-semibold text-slate-800">
              {displayStart} - {displayEnd}
            </span>
            건 표시
          </div>

          {paginatedMailboxes.length > 0 && (
            <div className="flex items-center gap-1 self-end sm:self-auto">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition"
                title="이전 페이지"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>

              {Array.from({ length: totalPages }).map((_, i) => {
                const p = i + 1;
                const isActive = p === currentPage;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPage(p)}
                    className={`h-7 w-7 rounded-lg text-xs font-semibold transition ${
                      isActive
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}

              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition"
                title="다음 페이지"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Modal: 신규 사서함 등록 */}
      <ConsoleModal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        closeDisabled={creating}
        maxWidthClass="max-w-lg"
        icon={<Mail className="h-4 w-4" />}
        title="신규 사서함 등록"
        subtitle="등록된 사서함은 즉시 인메모리/Redis 캐시에 동기화되어 메일 수신이 허용됩니다."
        footer={
          availableDomains.length > 0 ? (
            <>
              <button
                type="button"
                disabled={creating}
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
              >
                취소
              </button>
              <button
                type="submit"
                form="console-mailbox-create-form"
                disabled={creating}
                className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-50"
              >
                {creating ? '등록 중...' : '등록하기'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
            >
              닫기
            </button>
          )
        }
      >
        <div className="p-6">
          {availableDomains.length === 0 ? (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800 space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <AlertCircle className="h-4 w-4 text-amber-600" />
                <span>등록된 활성 도메인이 없습니다</span>
              </div>
              <p>
                사서함을 생성하려면 먼저 메일 서비스 도메인이 등록되어 있어야 합니다.
              </p>
              <div className="pt-2">
                <Link
                  href="/domains"
                  onClick={() => setIsModalOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-700 transition"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>도메인 관리로 이동하여 등록하기</span>
                </Link>
              </div>
            </div>
          ) : (
            <form id="console-mailbox-create-form" onSubmit={handleCreate}>
              <div className="rounded-2xl bg-white border border-black/[0.08]">
                <div className="px-4 py-2.5 bg-black/[0.02] border-b border-black/[0.06] rounded-t-2xl text-[11px] font-semibold text-[#6e6e73]">
                  사서함 정보
                </div>
                <div className="divide-y divide-black/[0.05] text-[13px]">
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-20 shrink-0">
                      아이디 <span className="text-[#ff3b30]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="계정 아이디 (예: john)"
                      value={newLocalPart}
                      onChange={(e) => setNewLocalPart(e.target.value)}
                      className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 font-mono text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                    />
                  </div>
                  <div className="px-4 py-2.5 flex items-center gap-3">
                    <label className="text-[#86868b] text-xs w-20 shrink-0">도메인</label>
                    <div className="flex-1 min-w-0">
                      <SelectDropdown
                        options={availableDomains.map((dom) => ({
                          value: dom.name,
                          label: `${dom.name}${dom.isDefault ? ' (기본)' : ''}`,
                        }))}
                        value={selectedDomain}
                        onChange={setSelectedDomain}
                        size="sm"
                        fullWidth
                      />
                    </div>
                  </div>
                  {newLocalPart && selectedDomain && (
                    <div className="px-4 py-2.5 flex items-center gap-3 bg-[#f5f5f7]/50 rounded-b-2xl">
                      <span className="text-[#86868b] text-xs w-20 shrink-0">완성 주소</span>
                      <span className="font-mono text-xs font-semibold text-[#0071e3]">
                        {newLocalPart.trim().toLowerCase()}@{selectedDomain}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>
      </ConsoleModal>
    </div>
  );
}
