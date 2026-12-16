'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, Bell, Loader2, Plus, Trash2, User as UserIcon } from 'lucide-react';
import type { DepartmentDto, FacilityApprovalPolicy } from '@lemail/shared-types';
import type { DepartmentTreeNodeDto } from '@/lib/api';
import { SearchInput } from '@/components/common/SearchInput';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';

export interface FacilityUserItem {
  id: string;
  name: string;
  email: string;
  departmentId?: string | null;
  departmentName?: string | null;
}

export interface SelectedFacilityManager {
  userId: string;
  userName: string;
  userEmail: string;
  departmentName?: string | null;
  receiveNotifications: boolean;
}

interface FacilityManagerPickerProps {
  departments?: DepartmentDto[];
  departmentTree?: DepartmentTreeNodeDto[];
  users: FacilityUserItem[];
  loadingUsers?: boolean;
  value: SelectedFacilityManager[];
  onChange: (next: SelectedFacilityManager[]) => void;
  approvalPolicy: FacilityApprovalPolicy;
  error?: string | null;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

export const FacilityManagerPicker: React.FC<FacilityManagerPickerProps> = ({
  users,
  loadingUsers = false,
  value,
  onChange,
  approvalPolicy,
  error,
  containerRef,
}) => {
  const [userQuery, setUserQuery] = useState('');

  const selectedIds = useMemo(() => new Set(value.map((m) => m.userId)), [value]);

  const candidateUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return [];

    return users
      .filter((u) => {
        if (selectedIds.has(u.id)) return false;

        return (
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.departmentName || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [users, selectedIds, userQuery]);

  const handleAddManager = (u: FacilityUserItem) => {
    if (selectedIds.has(u.id)) return;
    onChange([
      ...value,
      {
        userId: u.id,
        userName: u.name,
        userEmail: u.email,
        departmentName: u.departmentName || null,
        receiveNotifications: true,
      },
    ]);
    setUserQuery('');
  };

  const handleToggleNotification = (userId: string, receiveNotifications: boolean) => {
    onChange(
      value.map((m) => (m.userId === userId ? { ...m, receiveNotifications } : m)),
    );
  };

  const handleRemoveManager = (userId: string) => {
    onChange(value.filter((m) => m.userId !== userId));
  };

  const needsManagerWarning = approvalPolicy === 'APPROVAL' && value.length === 0;

  return (
    <div ref={containerRef} className="space-y-3">
      {needsManagerWarning && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <strong>승인 필요(APPROVAL)</strong> 정책을 사용하려면 최소 1명 이상의 시설 담당자를
            지정해야 합니다.
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#ff3b30]/20 bg-[#ff3b30]/10 px-3.5 py-2 text-xs font-medium text-[#ff3b30]">
          {error}
        </div>
      )}

      {/* 사용자 검색 바 */}
      <div>
        <SearchInput
          size="sm"
          value={userQuery}
          onChange={setUserQuery}
          placeholder="이름, 이메일, 부서명으로 담당자 검색..."
        />
      </div>

      {/* 후보 사용자 드롭다운 목록 (최대 8건) */}
      {userQuery.trim().length > 0 && (
        <div className="rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-2">
          {loadingUsers ? (
            <div className="flex items-center justify-center gap-1.5 px-2 py-2 text-xs text-[#86868b]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071e3]" />
              <span>담당자 조회 중...</span>
            </div>
          ) : candidateUsers.length === 0 ? (
            <div className="px-2 py-2 text-center text-xs text-[#86868b]">
              조건에 일치하는 추가 가능한 사용자가 없습니다.
            </div>
          ) : (
            <div className="max-h-44 overflow-y-auto divide-y divide-black/[0.05]">
              {candidateUsers.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-white rounded-lg transition"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0071e3]/10 text-[#0071e3]">
                      <UserIcon className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[#1d1d1f]">
                        {u.name}
                        {u.departmentName && (
                          <span className="ml-1.5 text-[11px] font-normal text-[#86868b]">
                            · {u.departmentName}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-[#86868b]">{u.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddManager(u)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#0071e3]/30 bg-[#0071e3]/10 px-2.5 py-1 text-[11px] font-medium text-[#0071e3] hover:bg-[#0071e3] hover:text-white transition"
                  >
                    <Plus className="h-3 w-3" />
                    추가
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 선택된 담당자 목록 */}
      <div className="rounded-xl border border-black/[0.08] bg-white overflow-hidden">
        <div className="flex items-center justify-between px-3.5 py-2 bg-black/[0.02] border-b border-black/[0.06]">
          <span className="text-[11px] font-semibold text-[#6e6e73]">
            지정된 담당자 ({value.length}명)
          </span>
          <span className="text-[11px] text-[#86868b]">
            승인 요청 알림 수신 여부를 개별 설정할 수 있습니다.
          </span>
        </div>

        {value.length === 0 ? (
          <div className="px-4 py-5 text-center text-xs text-[#86868b]">
            지정된 시설 담당자가 없습니다. 위에서 이름, 이메일 또는 부서명으로 담당자를 검색해 추가하세요.
          </div>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {value.map((m) => (
              <div
                key={m.userId}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0071e3]/12 text-[#0071e3]">
                    <UserIcon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[#1d1d1f]">
                      {m.userName}
                      {m.departmentName && (
                        <span className="ml-1.5 rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#6e6e73]">
                          {m.departmentName}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-[#86868b]">{m.userEmail}</div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 ml-auto">
                  <div className="flex items-center gap-1.5">
                    <Bell className="h-3.5 w-3.5 text-[#86868b]" />
                    <ToggleSwitch
                      size="sm"
                      color="sky"
                      checked={m.receiveNotifications}
                      onChange={(checked) => handleToggleNotification(m.userId, checked)}
                      label={<span className="text-[11px] text-[#6e6e73]">알림 수신</span>}
                      showStatusText={false}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveManager(m.userId)}
                    className="rounded-lg p-1.5 text-[#86868b] hover:bg-rose-50 hover:text-rose-600 transition"
                    title="담당자 제거"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
