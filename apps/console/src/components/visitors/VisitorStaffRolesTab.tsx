'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Search, ShieldCheck, Trash2, UserCheck, X } from 'lucide-react';
import {
  VisitorStaffRoleType,
  type VisitorSiteDto,
  type VisitorStaffRoleDto,
} from '@lemail/shared-types';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { fetchApi } from '@/lib/api';
import { adminVisitorsApi } from '@/lib/visitorApi';

interface ConsoleUserItem {
  id: string;
  name: string;
  email: string;
  departmentName?: string | null;
  isActive?: boolean;
}

interface VisitorStaffRolesTabProps {
  sites: VisitorSiteDto[];
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
}

const ROLE_OPTIONS: SelectDropdownOption<string>[] = [
  { value: VisitorStaffRoleType.SECURITY_APPROVER, label: '보안 승인자 (SECURITY_APPROVER)' },
  { value: VisitorStaffRoleType.RECEPTIONIST, label: '안내데스크 (RECEPTIONIST)' },
];

const ROLE_BADGE: Record<string, { label: string; className: string }> = {
  SECURITY_APPROVER: {
    label: '보안 승인자',
    className: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  RECEPTIONIST: {
    label: '안내데스크',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
  },
};

export const VisitorStaffRolesTab: React.FC<VisitorStaffRolesTabProps> = ({ sites, onBanner }) => {
  const [items, setItems] = useState<VisitorStaffRoleDto[]>([]);
  const [users, setUsers] = useState<ConsoleUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [roleType, setRoleType] = useState<string>(VisitorStaffRoleType.RECEPTIONIST);
  const [siteId, setSiteId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminVisitorsApi.listStaffRoles();
      setItems(list);
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '담당자 권한 목록 조회 실패',
      });
    } finally {
      setLoading(false);
    }
  }, [onBanner]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (!modalOpen || users.length > 0) return;
    let cancelled = false;
    setUsersLoading(true);
    fetchApi<
      | ConsoleUserItem[]
      | { items?: ConsoleUserItem[]; data?: ConsoleUserItem[]; users?: ConsoleUserItem[] }
    >('/users?limit=500')
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res)
          ? res
          : Array.isArray(res?.items)
            ? res.items
            : Array.isArray(res?.data)
              ? res.data
              : Array.isArray(res?.users)
                ? res.users
                : [];
        setUsers(list);
      })
      .catch(() => {
        if (!cancelled) setUsers([]);
      })
      .finally(() => {
        if (!cancelled) setUsersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [modalOpen, users.length]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (roleFilter !== 'ALL' && item.roleType !== roleFilter) return false;
      if (!q) return true;
      return (
        item.userName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        (item.siteName || '').toLowerCase().includes(q)
      );
    });
  }, [items, roleFilter, search]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return [];
    return users
      .filter((u) => u.isActive !== false)
      .filter(
        (u) =>
          (u.name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.departmentName || '').toLowerCase().includes(q),
      )
      .slice(0, 15);
  }, [users, userSearch]);

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId],
  );

  const siteOptions = useMemo<SelectDropdownOption<string>[]>(
    () => [
      { value: '', label: '전체 그룹' },
      ...sites.map((s) => ({ value: s.id, label: s.name })),
    ],
    [sites],
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) {
      onBanner({ type: 'err', text: '권한을 부여할 사용자를 선택해 주세요.' });
      return;
    }
    setSaving(true);
    try {
      await adminVisitorsApi.createStaffRole({
        userId: selectedUserId,
        roleType,
        siteId: siteId || null,
      });
      setModalOpen(false);
      setSelectedUserId('');
      setUserSearch('');
      setSiteId('');
      onBanner({ type: 'ok', text: '방문관리 담당자 권한이 등록되었습니다.' });
      await loadList();
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '담당자 권한 등록 실패',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: VisitorStaffRoleDto) => {
    if (!window.confirm(`'${item.userName}'님의 담당자 권한을 삭제하시겠습니까?`)) return;
    try {
      await adminVisitorsApi.deleteStaffRole(item.id);
      onBanner({ type: 'ok', text: '담당자 권한이 삭제되었습니다.' });
      await loadList();
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '담당자 권한 삭제 실패',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="이름, 이메일, 그룹 검색"
              className="h-8 w-52 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-[#0071e3] focus:outline-none"
            />
          </div>
          <SelectDropdown
            size="sm"
            value={roleFilter}
            onChange={setRoleFilter}
            options={[
              { value: 'ALL', label: '전체 역할' },
              { value: VisitorStaffRoleType.SECURITY_APPROVER, label: '보안 승인자' },
              { value: VisitorStaffRoleType.RECEPTIONIST, label: '안내데스크' },
            ]}
          />
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0071e3] px-3 text-xs font-semibold text-white hover:bg-[#0077ed] transition"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>담당자 등록</span>
        </button>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
            <tr>
              <th className="px-4 py-2.5">담당자</th>
              <th className="px-4 py-2.5">역할</th>
              <th className="px-4 py-2.5">적용 그룹</th>
              <th className="px-4 py-2.5">등록일</th>
              <th className="px-4 py-2.5 text-right">관리</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  불러오는 중...
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  등록된 방문관리 담당자 권한이 없습니다.
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => {
                const badge = ROLE_BADGE[item.roleType] || {
                  label: item.roleType,
                  className: 'border-slate-200 bg-slate-100 text-slate-700',
                };
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{item.userName}</div>
                      <div className="text-[11px] text-slate-500">{item.userEmail}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                      >
                        {item.roleType === 'SECURITY_APPROVER' ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : (
                          <UserCheck className="h-3 w-3" />
                        )}
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {item.siteName || '전체 그룹'}
                    </td>
                    <td className="px-4 py-3 text-slate-500 tabular-nums">
                      {item.createdAt ? item.createdAt.slice(0, 10) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>삭제</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Create Modal */}
      <ConsoleModal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title="방문관리 담당자 권한 등록"
        subtitle="보안 승인자 또는 안내데스크(리셉션) 담당자 권한을 부여합니다."
        icon={<UserCheck className="h-4 w-4" />}
        maxWidthClass="max-w-lg"
        closeDisabled={saving}
        closeOnBackdrop={false}
        footer={
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] disabled:opacity-50 transition"
            >
              취소
            </button>
            <button
              type="submit"
              form="staff-role-form"
              disabled={saving || !selectedUserId}
              className="rounded-lg bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed] shadow-xs transition active:scale-[0.98] disabled:opacity-60"
            >
              {saving ? '등록 중...' : '권한 등록'}
            </button>
          </>
        }
      >
        <form id="staff-role-form" onSubmit={handleCreate} className="p-6 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#1d1d1f]">
              사용자 선택 <span className="text-[#ff3b30]">*</span>
            </label>
            {selectedUser ? (
              <div className="flex items-center justify-between rounded-xl border border-[#0071e3]/25 bg-sky-50/70 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-[#1d1d1f] truncate">{selectedUser.name}</div>
                  <div className="text-[11px] text-[#6e6e73] truncate">
                    {selectedUser.email}
                    {selectedUser.departmentName ? ` · ${selectedUser.departmentName}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserId('');
                    setUserSearch('');
                    setUserDropdownOpen(false);
                  }}
                  className="ml-2 rounded-lg p-1 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
                  aria-label="선택 해제"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#86868b]" />
                <input
                  type="text"
                  value={userSearch}
                  onFocus={() => {
                    if (userSearch.trim().length > 0) {
                      setUserDropdownOpen(true);
                    }
                  }}
                  onChange={(e) => {
                    const next = e.target.value;
                    setUserSearch(next);
                    setUserDropdownOpen(next.trim().length > 0);
                  }}
                  placeholder="이름, 이메일, 부서를 입력해 검색..."
                  className="w-full rounded-lg border border-black/[0.12] bg-white pl-8 pr-8 py-1.5 text-[13px] text-[#1d1d1f] placeholder-[#86868b] focus:border-[#0071e3] focus:ring-2 focus:ring-[#0071e3]/20 focus:outline-none transition"
                />
                {usersLoading && (
                  <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#0071e3]" />
                )}
                {userDropdownOpen && userSearch.trim().length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-40 overflow-y-auto rounded-xl border border-black/[0.1] bg-white shadow-lg divide-y divide-black/[0.05]">
                    {usersLoading ? (
                      <div className="flex items-center justify-center gap-1.5 px-3 py-4 text-xs text-[#86868b]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
                        <span>사용자 조회 중...</span>
                      </div>
                    ) : filteredUsers.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-[#86868b]">
                        일치하는 사용자가 없습니다.
                      </div>
                    ) : (
                      filteredUsers.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setSelectedUserId(u.id);
                            setUserSearch(u.name);
                            setUserDropdownOpen(false);
                          }}
                          className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs hover:bg-sky-50/70 transition"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#1d1d1f] truncate">{u.name}</div>
                            <div className="text-[11px] text-[#86868b] truncate">
                              {u.email}
                              {u.departmentName ? ` · ${u.departmentName}` : ''}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-black/[0.08] divide-y divide-black/[0.05] text-[13px]">
            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">
                역할 <span className="text-[#ff3b30]">*</span>
              </label>
              <div className="flex-1 min-w-0">
                <SelectDropdown
                  size="sm"
                  fullWidth
                  value={roleType}
                  onChange={setRoleType}
                  options={ROLE_OPTIONS}
                />
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-center gap-3">
              <label className="text-[#86868b] text-xs w-24 shrink-0">적용 그룹</label>
              <div className="flex-1 min-w-0">
                <SelectDropdown
                  size="sm"
                  fullWidth
                  value={siteId}
                  onChange={setSiteId}
                  options={siteOptions}
                />
              </div>
            </div>
          </div>
        </form>
      </ConsoleModal>
    </div>
  );
};
