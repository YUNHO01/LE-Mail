'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  FolderTree,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { FormCategoryDto, FormDto, FormStatus } from '@lemail/shared-types';
import { formsApi } from '@/lib/api';
import {
  PageHeader,
  SearchInput,
  SelectDropdown,
  TableUtilityButtons,
  ToggleSwitch,
} from '@/components/common';
import type { SelectDropdownOption } from '@/components/common/SelectDropdown';
import { ConsoleModal } from '@/components/common/ConsoleModal';

const PAGE_SIZE = 10;

const STATUS_META: Record<FormStatus, { label: string; className: string }> = {
  DRAFT: {
    label: '작성중',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  PUBLISHED: {
    label: '발행됨',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  ARCHIVED: {
    label: '보관됨',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

function formatDate(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export default function ConsoleFormsPage() {
  const router = useRouter();

  // Categories (좌측 패널)
  const [categories, setCategories] = useState<FormCategoryDto[]>([]);
  const [catLoading, setCatLoading] = useState(true);
  const [showInactiveCats, setShowInactiveCats] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');

  // Forms (우측 패널)
  const [forms, setForms] = useState<FormDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Create form modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createCode, setCreateCode] = useState('');
  const [createName, setCreateName] = useState('');
  const [createCategoryId, setCreateCategoryId] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Category create/edit modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<FormCategoryDto | null>(null);
  const [catNameInput, setCatNameInput] = useState('');
  const [catSortInput, setCatSortInput] = useState(0);
  const [catActiveInput, setCatActiveInput] = useState(true);
  const [catSaving, setCatSaving] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadCategories = useCallback(async () => {
    setCatLoading(true);
    try {
      const list = await formsApi.listCategories();
      setCategories(list);
    } catch {
      // ignore
    } finally {
      setCatLoading(false);
    }
  }, []);

  const loadForms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await formsApi.listForms({
        categoryId: selectedCategoryId || undefined,
        status: (statusFilter as FormStatus) || undefined,
        search: debouncedSearch || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      setForms(res.items);
      setTotal(res.total);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '양식 목록을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [selectedCategoryId, statusFilter, debouncedSearch, page]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    void loadForms();
  }, [loadForms]);

  const visibleCategories = useMemo(
    () => (showInactiveCats ? categories : categories.filter((c) => c.isActive)),
    [categories, showInactiveCats],
  );

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId],
  );

  const statusOptions = useMemo<SelectDropdownOption[]>(
    () => [
      { value: '', label: '전체 상태' },
      { value: 'DRAFT', label: '작성중' },
      { value: 'PUBLISHED', label: '발행됨' },
      { value: 'ARCHIVED', label: '보관됨' },
    ],
    [],
  );

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const allSelectedOnPage =
    forms.length > 0 && forms.every((f) => selectedIds.includes(f.id));

  const toggleSelectAll = () => {
    if (allSelectedOnPage) {
      setSelectedIds([]);
    } else {
      setSelectedIds(forms.map((f) => f.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleCopyTable = async () => {
    const header = ['양식명', '코드', '분류', '상태', '버전', '수정일'].join('\t');
    const rows = forms.map((f) =>
      [
        f.name,
        f.code,
        f.categoryName || '-',
        STATUS_META[f.status]?.label || f.status,
        `v${f.currentVersion}`,
        formatDate(f.updatedAt),
      ].join('\t'),
    );
    try {
      await navigator.clipboard.writeText([header, ...rows].join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCreateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = createCode.trim().toUpperCase();
    const name = createName.trim();
    if (!code || !name) {
      setCreateError('양식 코드와 양식명을 모두 입력해 주세요.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await formsApi.createForm({
        code,
        name,
        categoryId: createCategoryId || null,
        description: createDesc.trim() || null,
      });
      setCreateOpen(false);
      setCreateCode('');
      setCreateName('');
      setCreateDesc('');
      router.push(`/forms/${created.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '양식 생성에 실패했습니다.');
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicate = async (form: FormDto) => {
    try {
      await formsApi.duplicateForm(form.id);
      void loadForms();
    } catch (err) {
      alert(err instanceof Error ? err.message : '양식 복제에 실패했습니다.');
    }
  };

  const handleToggleArchive = async (form: FormDto) => {
    const nextStatus: FormStatus = form.status === 'ARCHIVED' ? 'DRAFT' : 'ARCHIVED';
    try {
      await formsApi.updateForm(form.id, { status: nextStatus });
      void loadForms();
    } catch (err) {
      alert(err instanceof Error ? err.message : '상태 변경에 실패했습니다.');
    }
  };

  const handleDeleteForm = async (form: FormDto) => {
    if (!confirm(`"${form.name}" 양식을 삭제하시겠습니까? 발행 이력도 함께 삭제됩니다.`)) {
      return;
    }
    try {
      await formsApi.deleteForm(form.id);
      void loadForms();
    } catch (err) {
      alert(err instanceof Error ? err.message : '양식 삭제에 실패했습니다.');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!confirm(`선택한 ${selectedIds.length}개 양식을 삭제하시겠습니까?`)) return;
    try {
      await Promise.all(selectedIds.map((id) => formsApi.deleteForm(id)));
      void loadForms();
    } catch (err) {
      alert(err instanceof Error ? err.message : '일괄 삭제 중 오류가 발생했습니다.');
    }
  };

  // Left Category actions
  const openCreateCategoryModal = () => {
    setEditingCat(null);
    setCatNameInput('');
    setCatSortInput(categories.length * 10);
    setCatActiveInput(true);
    setCatError(null);
    setCatModalOpen(true);
  };

  const openEditCategoryModal = (cat: FormCategoryDto) => {
    setEditingCat(cat);
    setCatNameInput(cat.name);
    setCatSortInput(cat.sortOrder);
    setCatActiveInput(cat.isActive);
    setCatError(null);
    setCatModalOpen(true);
  };

  const handleSaveCategoryModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = catNameInput.trim();
    if (!name) {
      setCatError('분류명을 입력해 주세요.');
      return;
    }
    setCatSaving(true);
    setCatError(null);
    try {
      if (editingCat) {
        await formsApi.updateCategory(editingCat.id, {
          name,
          sortOrder: Number(catSortInput) || 0,
          isActive: catActiveInput,
        });
      } else {
        await formsApi.createCategory({
          name,
          sortOrder: Number(catSortInput) || 0,
          isActive: catActiveInput,
        });
      }
      setCatModalOpen(false);
      await Promise.all([loadCategories(), loadForms()]);
    } catch (err) {
      setCatError(err instanceof Error ? err.message : '분류 저장에 실패했습니다.');
    } finally {
      setCatSaving(false);
    }
  };

  const handleMoveCategoryOrder = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= visibleCategories.length) return;
    const current = visibleCategories[index];
    const target = visibleCategories[targetIdx];
    try {
      await Promise.all([
        formsApi.updateCategory(current.id, { sortOrder: target.sortOrder }),
        formsApi.updateCategory(target.id, {
          sortOrder:
            current.sortOrder === target.sortOrder
              ? target.sortOrder + (delta > 0 ? -1 : 1)
              : current.sortOrder,
        }),
      ]);
      await loadCategories();
    } catch {
      // ignore
    }
  };

  const handleDeleteCategory = async (cat: FormCategoryDto) => {
    if (!confirm(`"${cat.name}" 분류를 삭제하시겠습니까? 연결된 양식은 미분류로 전환됩니다.`)) {
      return;
    }
    try {
      await formsApi.deleteCategory(cat.id);
      if (selectedCategoryId === cat.id) {
        setSelectedCategoryId('');
        setPage(1);
      }
      await Promise.all([loadCategories(), loadForms()]);
    } catch (err) {
      alert(err instanceof Error ? err.message : '분류 삭제에 실패했습니다.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="양식 관리"
        icon={<FileText className="h-6 w-6 text-[#0071e3]" />}
        subtitle="좌측에서 양식 분류를 선택하고 우측에서 문서 양식을 생성·편집·발행합니다."
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openCreateCategoryModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 transition"
            >
              <FolderTree className="h-4 w-4 text-slate-500" />
              분류 추가
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateCategoryId(selectedCategoryId);
                setCreateError(null);
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0062c4] transition"
            >
              <Plus className="h-4 w-4" />
              새 양식 생성
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-10 items-stretch">
        {/* 좌측 양식 분류 목록 (게시판 관리 lg:col-span-3 규격) */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[620px]">
          {/* 1단 헤더 (h-12) */}
          <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <FolderTree className="h-4 w-4 text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900 truncate">양식 분류</span>
              <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
                {visibleCategories.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={openCreateCategoryModal}
                title="분류 추가"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 transition"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void loadCategories()}
                disabled={catLoading}
                title="분류 목록 새로고침"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/60 hover:text-slate-800 transition"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${catLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* 2단 필터 바 (h-11) */}
          <div className="h-11 px-3 border-b border-slate-100 bg-white flex items-center justify-between gap-2 text-[11px] shrink-0">
            <span className="text-slate-500 font-medium">분류 선택</span>
            <ToggleSwitch
              checked={showInactiveCats}
              onChange={setShowInactiveCats}
              label="비활성 포함"
              showStatusText={false}
              size="sm"
              color="indigo"
            />
          </div>

          {/* 목록 본문 */}
          <div className="flex-1 overflow-y-auto max-h-[580px] divide-y divide-slate-100">
            {/* 전체 보기 */}
            <div
              onClick={() => {
                setSelectedCategoryId('');
                setPage(1);
              }}
              className={`flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 transition ${
                selectedCategoryId === ''
                  ? 'bg-sky-50/80 border-l-2 border-l-sky-600'
                  : 'hover:bg-slate-50 border-l-2 border-l-transparent'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0071e3]" />
                <span
                  className={`truncate text-xs ${
                    selectedCategoryId === ''
                      ? 'font-bold text-slate-900'
                      : 'font-medium text-slate-800'
                  }`}
                >
                  전체 양식
                </span>
              </div>
            </div>

            {catLoading ? (
              <div className="p-8 text-center text-xs text-slate-400">
                분류 목록을 불러오는 중...
              </div>
            ) : visibleCategories.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <p>등록된 분류가 없습니다.</p>
                <button
                  type="button"
                  onClick={openCreateCategoryModal}
                  className="mt-2 text-xs font-semibold text-[#0071e3] hover:underline"
                >
                  + 첫 분류 추가하기
                </button>
              </div>
            ) : (
              visibleCategories.map((cat, idx) => {
                const active = cat.id === selectedCategoryId;
                return (
                  <div
                    key={cat.id}
                    onClick={() => {
                      setSelectedCategoryId(cat.id);
                      setPage(1);
                    }}
                    className={`group flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 transition ${
                      active
                        ? 'bg-sky-50/80 border-l-2 border-l-sky-600'
                        : 'hover:bg-slate-50 border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          cat.isActive ? 'bg-sky-500' : 'bg-slate-300'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-xs ${
                              active ? 'font-bold text-slate-900' : 'font-medium text-slate-800'
                            }`}
                          >
                            {cat.name}
                          </span>
                          {!cat.isActive && (
                            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                              비활성
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400 font-mono">
                          정렬 #{cat.sortOrder}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                        active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMoveCategoryOrder(idx, -1)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none"
                        title="위로 이동"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === visibleCategories.length - 1}
                        onClick={() => void handleMoveCategoryOrder(idx, 1)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none"
                        title="아래로 이동"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCategoryModal(cat)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                        title="수정"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCategory(cat)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="삭제"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 우측 양식 목록 (조직 관리 사용자 목록 lg:col-span-7 규격) */}
        <div className="lg:col-span-7 min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[620px]">
          {/* 1단 카드 헤더 (h-12) */}
          <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0 print:hidden">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="h-4 w-4 text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900">양식 목록</span>
              <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
                {total}
              </span>
              {selectedCategory && (
                <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 border border-sky-200 truncate">
                  <span className="truncate">{selectedCategory.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategoryId('');
                      setPage(1);
                    }}
                    className="text-sky-500 hover:text-sky-800"
                    title="분류 필터 해제"
                  >
                    ✕
                  </button>
                </span>
              )}
            </div>

            <TableUtilityButtons
              onCopy={handleCopyTable}
              onPrint={() => window.print()}
              copied={copied}
              disabled={forms.length === 0}
              extraActions={
                <button
                  type="button"
                  onClick={() => void loadForms()}
                  title="새로고침"
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-slate-800 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              }
            />
          </div>

          {/* 2단 필터/검색 바 (h-11) */}
          <div className="h-11 px-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-white shrink-0 print:hidden">
            <div className="flex items-center gap-2">
              <SelectDropdown
                options={statusOptions}
                value={statusFilter}
                onChange={(val) => {
                  setStatusFilter(val);
                  setPage(1);
                }}
                headerLabel="상태 필터"
                size="sm"
                menuWidthClass="w-32"
              />

              <div className="w-56">
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  placeholder="양식명 또는 코드 검색..."
                  size="sm"
                />
              </div>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-sky-700">
                  {selectedIds.length}건 선택
                </span>
                <button
                  type="button"
                  onClick={() => void handleBulkDelete()}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 transition"
                >
                  <Trash2 className="h-3 w-3" />
                  선택 삭제
                </button>
              </div>
            )}
          </div>

          {/* 테이블 본문 */}
          <div className="flex-1 overflow-x-auto">
            {error ? (
              <div className="px-6 py-12 text-center text-xs text-red-600">{error}</div>
            ) : loading ? (
              <div className="px-6 py-16 text-center text-xs text-slate-400">
                양식 목록을 불러오는 중입니다...
              </div>
            ) : forms.length === 0 ? (
              <div className="px-6 py-16 text-center space-y-2.5">
                <FileText className="h-9 w-9 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-700">등록된 양식이 없습니다.</p>
                <p className="text-[11px] text-slate-400">
                  우측 상단의 &quot;새 양식 생성&quot; 버튼을 눌러 양식을 추가해 보세요.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 pl-4 pr-2 w-9">
                      <input
                        type="checkbox"
                        checked={allSelectedOnPage}
                        onChange={toggleSelectAll}
                        className="rounded border-slate-300"
                      />
                    </th>
                    <th className="py-2.5 px-3">양식명</th>
                    <th className="py-2.5 px-3">코드</th>
                    <th className="py-2.5 px-3">분류</th>
                    <th className="py-2.5 px-3">상태</th>
                    <th className="py-2.5 px-3">버전</th>
                    <th className="py-2.5 px-3">수정일</th>
                    <th className="py-2.5 pr-4 pl-2 text-right">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {forms.map((form) => {
                    const st = STATUS_META[form.status] || STATUS_META.DRAFT;
                    const checked = selectedIds.includes(form.id);
                    return (
                      <tr
                        key={form.id}
                        className={`transition-colors ${
                          checked ? 'bg-sky-50/50' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(form.id)}
                            className="rounded border-slate-300"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => router.push(`/forms/${form.id}`)}
                            className="text-left group"
                          >
                            <div className="font-semibold text-slate-900 group-hover:text-[#0071e3] transition-colors">
                              {form.name}
                            </div>
                            {form.description && (
                              <div className="text-[11px] text-slate-400 truncate max-w-[220px] mt-0.5">
                                {form.description}
                              </div>
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600">
                          {form.code}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-700">
                          {form.categoryName || <span className="text-slate-400">미분류</span>}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${st.className}`}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] font-medium text-slate-700">
                          v{form.currentVersion}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-500">
                          {formatDate(form.updatedAt)}
                        </td>
                        <td className="py-3 pr-4 pl-2">
                          <div className="flex items-center justify-end gap-0.5">
                            <button
                              type="button"
                              onClick={() => router.push(`/forms/${form.id}`)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#0071e3] hover:bg-sky-50 transition"
                              title="양식 빌더 열기"
                            >
                              <Pencil className="h-3 w-3" />
                              편집
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDuplicate(form)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                              title="복제"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleArchive(form)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                              title={form.status === 'ARCHIVED' ? '작성중으로 복원' : '보관'}
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteForm(form)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                              title="삭제"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* 하단 페이지네이션 */}
          <div className="flex items-center justify-between px-4 py-2.5 border-t border-slate-200 bg-slate-50/50 text-xs text-slate-500 shrink-0">
            <span>
              {page} / {totalPages} 페이지 (총 {total}건)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                이전
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
              >
                다음
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 신규 양식 생성 모달 */}
      <ConsoleModal
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="새 양식 만들기"
        subtitle="기본 정보를 입력하면 양식 빌더 화면으로 이동합니다."
        icon={<FileText className="h-4 w-4" />}
        closeDisabled={creating}
        footer={
          <>
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-black/[0.1] bg-white px-4 py-2 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] transition"
            >
              취소
            </button>
            <button
              type="submit"
              form="create-form-modal"
              disabled={creating}
              className="rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50 transition"
            >
              {creating ? '생성 중...' : '생성 후 편집'}
            </button>
          </>
        }
      >
        <form id="create-form-modal" onSubmit={handleCreateForm} className="p-6 space-y-4">
          {createError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {createError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">양식 분류</label>
            <SelectDropdown
              options={[
                { value: '', label: '미분류' },
                ...categories.map((c) => ({ value: c.id, label: c.name })),
              ]}
              value={createCategoryId}
              onChange={setCreateCategoryId}
              fullWidth
              size="md"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">
              양식 코드 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={createCode}
              onChange={(e) => setCreateCode(e.target.value.toUpperCase())}
              placeholder="예: INTERNAL_APPROVAL"
              className="w-full rounded-xl border border-black/[0.1] px-3.5 py-2 text-xs font-mono focus:border-[#0071e3] focus:outline-none"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">
              양식명 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="예: 내부결재 기안서"
              className="w-full rounded-xl border border-black/[0.1] px-3.5 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">설명</label>
            <textarea
              value={createDesc}
              onChange={(e) => setCreateDesc(e.target.value)}
              rows={3}
              placeholder="양식 용도 또는 안내 문구"
              className="w-full rounded-xl border border-black/[0.1] px-3.5 py-2 text-xs focus:border-[#0071e3] focus:outline-none resize-none"
            />
          </div>
        </form>
      </ConsoleModal>

      {/* 양식 분류 추가/수정 모달 */}
      <ConsoleModal
        open={catModalOpen}
        onClose={() => !catSaving && setCatModalOpen(false)}
        title={editingCat ? '양식 분류 수정' : '양식 분류 추가'}
        subtitle="좌측 분류 목록에 표시될 카테고리 정보를 입력합니다."
        icon={<FolderTree className="h-4 w-4" />}
        closeDisabled={catSaving}
        footer={
          <>
            <button
              type="button"
              disabled={catSaving}
              onClick={() => setCatModalOpen(false)}
              className="rounded-xl border border-black/[0.1] bg-white px-4 py-2 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] transition"
            >
              취소
            </button>
            <button
              type="submit"
              form="category-edit-modal"
              disabled={catSaving}
              className="rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50 transition"
            >
              {catSaving ? '저장 중...' : '저장'}
            </button>
          </>
        }
      >
        <form id="category-edit-modal" onSubmit={handleSaveCategoryModal} className="p-6 space-y-4">
          {catError && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {catError}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">
              분류명 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={catNameInput}
              onChange={(e) => setCatNameInput(e.target.value)}
              placeholder="예: 일반결재, 인사/근태"
              className="w-full rounded-xl border border-black/[0.1] px-3.5 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1d1d1f] mb-1.5">정렬순서</label>
            <input
              type="number"
              value={catSortInput}
              onChange={(e) => setCatSortInput(Number(e.target.value))}
              className="w-full rounded-xl border border-black/[0.1] px-3.5 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-black/[0.08] px-3.5 py-2.5">
            <span className="text-xs font-semibold text-[#1d1d1f]">활성 상태</span>
            <ToggleSwitch checked={catActiveInput} onChange={setCatActiveInput} size="sm" />
          </div>
        </form>
      </ConsoleModal>
    </div>
  );
}
