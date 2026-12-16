'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Globe, Loader2, Plus, Save, Search, Trash2, User as UserIcon, ShieldCheck } from 'lucide-react';
import type {
  BoardPermissionDto,
  BoardPermissionLevel,
  BoardPermissionRuleInput,
  DepartmentDto,
} from '@lemail/shared-types';
import { adminBoardsApi, type DepartmentTreeNodeDto } from '@/lib/api';
import { DepartmentTreeSelect } from '@/components/common/DepartmentTreeSelect';
import { SelectDropdown } from '@/components/common/SelectDropdown';

export interface SimpleUserItem {
  id: string;
  name: string;
  email: string;
  departmentName?: string | null;
}

interface BoardPermissionPanelProps {
  boardId: string;
  initialPermissions: BoardPermissionDto[];
  departments: DepartmentDto[];
  departmentTree: DepartmentTreeNodeDto[];
  users: SimpleUserItem[];
  loadingUsers?: boolean;
  onSaved: (updated: BoardPermissionDto[]) => void;
}

interface EditableRule {
  key: string;
  subjectType: 'department' | 'user';
  subjectId: string;
  subjectLabel: string;
  includeSubDepartments: boolean;
  permissionLevel: BoardPermissionLevel;
}

const LEVEL_OPTIONS: { value: BoardPermissionLevel; label: string }[] = [
  { value: 'read', label: '읽기 (조회/댓글)' },
  { value: 'write', label: '쓰기 (작성/본인수정)' },
  { value: 'manage', label: '관리 (공지/숨김/삭제)' },
];

export const BoardPermissionPanel: React.FC<BoardPermissionPanelProps> = ({
  boardId,
  initialPermissions,
  departments,
  departmentTree,
  users,
  loadingUsers = false,
  onSaved,
}) => {
  const [tenantLevel, setTenantLevel] = useState<'none' | BoardPermissionLevel>('none');
  const [deptRules, setDeptRules] = useState<EditableRule[]>([]);
  const [userRules, setUserRules] = useState<EditableRule[]>([]);

  const [selectedDeptId, setSelectedDeptId] = useState('');
  const [selectedDeptSub, setSelectedDeptSub] = useState(true);
  const [selectedDeptLevel, setSelectedDeptLevel] = useState<BoardPermissionLevel>('write');

  const [userQuery, setUserQuery] = useState('');
  const [selectedUserLevel, setSelectedUserLevel] = useState<BoardPermissionLevel>('manage');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const deptMap = useMemo(() => {
    const map = new Map<string, DepartmentDto>();
    departments.forEach((d) => map.set(d.id, d));
    return map;
  }, [departments]);

  const userMap = useMemo(() => {
    const map = new Map<string, SimpleUserItem>();
    users.forEach((u) => map.set(u.id, u));
    return map;
  }, [users]);

  useEffect(() => {
    const tenantRule = initialPermissions.find((p) => p.subjectType === 'tenant');
    setTenantLevel(tenantRule ? tenantRule.permissionLevel : 'none');

    setDeptRules(
      initialPermissions
        .filter((p) => p.subjectType === 'department' && p.subjectId)
        .map((p) => ({
          key: `dept:${p.subjectId}`,
          subjectType: 'department',
          subjectId: p.subjectId!,
          subjectLabel: p.subjectName || deptMap.get(p.subjectId!)?.name || p.subjectId!,
          includeSubDepartments: p.includeSubDepartments,
          permissionLevel: p.permissionLevel,
        })),
    );

    setUserRules(
      initialPermissions
        .filter((p) => p.subjectType === 'user' && p.subjectId)
        .map((p) => {
          const u = userMap.get(p.subjectId!);
          return {
            key: `user:${p.subjectId}`,
            subjectType: 'user',
            subjectId: p.subjectId!,
            subjectLabel: p.subjectName || (u ? `${u.name} (${u.email})` : p.subjectId!),
            includeSubDepartments: false,
            permissionLevel: p.permissionLevel,
          };
        }),
    );
    setMessage(null);
  }, [boardId, initialPermissions, deptMap, userMap]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return [];
    const existingIds = new Set(userRules.map((r) => r.subjectId));
    return users
      .filter(
        (u) =>
          !existingIds.has(u.id) &&
          (u.name.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            (u.departmentName || '').toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [userQuery, users, userRules]);

  const handleAddDeptRule = () => {
    if (!selectedDeptId) return;
    if (deptRules.some((r) => r.subjectId === selectedDeptId)) return;
    const dept = deptMap.get(selectedDeptId);
    setDeptRules((prev) => [
      ...prev,
      {
        key: `dept:${selectedDeptId}`,
        subjectType: 'department',
        subjectId: selectedDeptId,
        subjectLabel: dept?.name || selectedDeptId,
        includeSubDepartments: selectedDeptSub,
        permissionLevel: selectedDeptLevel,
      },
    ]);
    setSelectedDeptId('');
  };

  const handleAddUserRule = (u: SimpleUserItem) => {
    if (userRules.some((r) => r.subjectId === u.id)) return;
    setUserRules((prev) => [
      ...prev,
      {
        key: `user:${u.id}`,
        subjectType: 'user',
        subjectId: u.id,
        subjectLabel: `${u.name} (${u.email})`,
        includeSubDepartments: false,
        permissionLevel: selectedUserLevel,
      },
    ]);
    setUserQuery('');
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const payload: BoardPermissionRuleInput[] = [];
      if (tenantLevel !== 'none') {
        payload.push({
          subjectType: 'tenant',
          subjectId: null,
          includeSubDepartments: false,
          permissionLevel: tenantLevel,
        });
      }
      deptRules.forEach((r) => {
        payload.push({
          subjectType: 'department',
          subjectId: r.subjectId,
          includeSubDepartments: r.includeSubDepartments,
          permissionLevel: r.permissionLevel,
        });
      });
      userRules.forEach((r) => {
        payload.push({
          subjectType: 'user',
          subjectId: r.subjectId,
          includeSubDepartments: false,
          permissionLevel: r.permissionLevel,
        });
      });

      const updated = await adminBoardsApi.setPermissions(boardId, payload);
      onSaved(updated);
      setMessage({ type: 'ok', text: '접근 권한이 저장되었습니다.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '권한 저장에 실패했습니다.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-2.5 rounded-xl border border-[#0071e3]/20 bg-[#007aff]/[0.05] px-3.5 py-2.5 text-xs text-[#1d1d1f]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0071e3]" />
        <p className="leading-relaxed">
          복수 규칙이 매칭되는 경우 <strong>가장 높은 권한(관리 &gt; 쓰기 &gt; 읽기)</strong>이
          자동 우선 적용됩니다. 시스템 관리자는 모든 게시판의 관리 권한을 기본 보유합니다.
        </p>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
            message.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* 1. 전사 기본 권한 */}
      <section className="rounded-xl border border-black/[0.08] bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <Globe className="h-4 w-4 text-[#0071e3]" />
          <h3 className="text-sm font-semibold text-[#1d1d1f]">전사 기본 권한 (전체 사용자)</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { value: 'none', label: '접근 불가 (지정 대상만)' },
              { value: 'read', label: '전사 읽기' },
              { value: 'write', label: '전사 쓰기' },
              { value: 'manage', label: '전사 관리' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTenantLevel(opt.value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                tenantLevel === opt.value
                  ? 'border-[#0071e3] bg-[#007aff]/12 text-[#0071e3] font-semibold'
                  : 'border-black/[0.1] bg-white text-[#424245] hover:bg-black/[0.03]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* 2. 부서별 권한 */}
      <section className="rounded-xl border border-black/[0.08] bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <Building2 className="h-4 w-4 text-[#0071e3]" />
          <h3 className="text-sm font-semibold text-[#1d1d1f]">부서별 권한</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[220px] flex-1">
            <DepartmentTreeSelect
              tree={departmentTree}
              value={selectedDeptId}
              onChange={setSelectedDeptId}
              headerLabel="부서 선택"
              placeholder="부서를 선택하세요..."
              size="md"
              fullWidth
              allowAllOption={false}
            />
          </div>

          <label className="inline-flex h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-black/[0.1] bg-white px-3 text-xs text-[#424245] shadow-xs hover:bg-black/[0.02]">
            <input
              type="checkbox"
              checked={selectedDeptSub}
              onChange={(e) => setSelectedDeptSub(e.target.checked)}
              className="rounded border-slate-300 text-[#0071e3] accent-[#0071e3]"
            />
            하위 부서 포함
          </label>

          <SelectDropdown
            size="md"
            value={selectedDeptLevel}
            onChange={(v) => setSelectedDeptLevel(v as BoardPermissionLevel)}
            options={LEVEL_OPTIONS}
            className="w-44"
            fullWidth
          />

          <button
            type="button"
            disabled={!selectedDeptId}
            onClick={handleAddDeptRule}
            className="inline-flex h-[38px] items-center gap-1 rounded-lg bg-[#1d1d1f] px-3.5 text-xs font-semibold text-white hover:bg-black/80 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            추가
          </button>
        </div>

        <div className="mt-3 space-y-2">
          {deptRules.length === 0 ? (
            <p className="py-2 text-xs text-[#86868b]">지정된 부서 권한이 없습니다.</p>
          ) : (
            deptRules.map((rule) => (
              <div
                key={rule.key}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/[0.06] bg-[#f5f5f7]/60 px-3 py-2"
              >
                <div className="flex items-center gap-2 text-xs font-medium text-[#1d1d1f]">
                  <Building2 className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>{rule.subjectLabel}</span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[#424245]">
                    <input
                      type="checkbox"
                      checked={rule.includeSubDepartments}
                      onChange={(e) =>
                        setDeptRules((prev) =>
                          prev.map((r) =>
                            r.key === rule.key
                              ? { ...r, includeSubDepartments: e.target.checked }
                              : r,
                          ),
                        )
                      }
                    />
                    하위 포함
                  </label>
                  <SelectDropdown
                    size="sm"
                    align="right"
                    value={rule.permissionLevel}
                    onChange={(v) =>
                      setDeptRules((prev) =>
                        prev.map((r) =>
                          r.key === rule.key
                            ? { ...r, permissionLevel: v as BoardPermissionLevel }
                            : r,
                        ),
                      )
                    }
                    options={LEVEL_OPTIONS}
                  />
                  <button
                    type="button"
                    onClick={() => setDeptRules((prev) => prev.filter((r) => r.key !== rule.key))}
                    className="rounded p-1 text-[#86868b] hover:bg-rose-50 hover:text-rose-600"
                    title="제거"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 3. 개별 사용자 권한 */}
      <section className="rounded-xl border border-black/[0.08] bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <UserIcon className="h-4 w-4 text-[#0071e3]" />
          <h3 className="text-sm font-semibold text-[#1d1d1f]">개별 사용자 권한</h3>
        </div>

        <div className="relative flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#86868b]" />
            <input
              type="text"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="사용자 이름, 이메일 또는 부서명으로 검색..."
              className="w-full rounded-xl border border-black/[0.12] py-2 pl-8 pr-8 text-xs focus:border-[#0071e3] focus:outline-none"
            />
            {loadingUsers && (
              <Loader2 className="absolute right-3 top-2.5 h-3.5 w-3.5 animate-spin text-[#0071e3]" />
            )}
            {userQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-xl border border-black/[0.1] bg-white py-1 shadow-lg">
                {loadingUsers ? (
                  <div className="flex items-center justify-center gap-1.5 px-3 py-3 text-xs text-[#86868b]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
                    <span>사용자 조회 중...</span>
                  </div>
                ) : filteredUsers.length === 0 ? (
                  <div className="px-3 py-3 text-center text-xs text-[#86868b]">
                    일치하는 사용자가 없습니다.
                  </div>
                ) : (
                  filteredUsers.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => handleAddUserRule(u)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#007aff]/[0.06]"
                    >
                      <div>
                        <div className="font-semibold text-[#1d1d1f]">{u.name}</div>
                        <div className="text-[11px] text-[#86868b]">
                          {u.email}
                          {u.departmentName ? ` · ${u.departmentName}` : ''}
                        </div>
                      </div>
                      <span className="rounded-md bg-[#0071e3]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0071e3]">
                        추가
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <SelectDropdown
            size="md"
            align="right"
            value={selectedUserLevel}
            onChange={(v) => setSelectedUserLevel(v as BoardPermissionLevel)}
            options={LEVEL_OPTIONS}
            className="w-44"
            fullWidth
          />
        </div>

        <div className="mt-3 space-y-2">
          {userRules.length === 0 ? (
            <p className="py-2 text-xs text-[#86868b]">지정된 개별 사용자 권한이 없습니다.</p>
          ) : (
            userRules.map((rule) => (
              <div
                key={rule.key}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/[0.06] bg-[#f5f5f7]/60 px-3 py-2"
              >
                <div className="flex items-center gap-2 text-xs font-medium text-[#1d1d1f]">
                  <UserIcon className="h-3.5 w-3.5 text-[#6e6e73]" />
                  <span>{rule.subjectLabel}</span>
                </div>
                <div className="flex items-center gap-2">
                  <SelectDropdown
                    size="sm"
                    align="right"
                    value={rule.permissionLevel}
                    onChange={(v) =>
                      setUserRules((prev) =>
                        prev.map((r) =>
                          r.key === rule.key
                            ? { ...r, permissionLevel: v as BoardPermissionLevel }
                            : r,
                        ),
                      )
                    }
                    options={LEVEL_OPTIONS}
                  />
                  <button
                    type="button"
                    onClick={() => setUserRules((prev) => prev.filter((r) => r.key !== rule.key))}
                    className="rounded p-1 text-[#86868b] hover:bg-rose-50 hover:text-rose-600"
                    title="제거"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? '저장 중...' : '권한 저장'}
        </button>
      </div>
    </div>
  );
};
