'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Image as ImageIcon,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  FacilityApprovalPolicy,
  FacilityStatus,
  type CreateFacilityGroupRequest,
  type DepartmentDto,
  type FacilityDetailDto,
  type FacilityDto,
  type FacilityGroupDto,
  type FacilityManagerInput,
  type UpdateFacilityGroupRequest,
  type UpdateFacilityRequest,
} from '@lemail/shared-types';
import { fetchApi, orgApi, type DepartmentTreeNodeDto } from '@/lib/api';
import { adminFacilitiesApi, adminFacilityGroupsApi } from '@/lib/facilityApi';
import { PageHeader } from '@/components/common/PageHeader';
import { ColorPickerPopover } from '@/components/common/ColorPickerPopover';
import { ConsoleModal } from '@/components/common/ConsoleModal';
import { SelectDropdown, type SelectDropdownOption } from '@/components/common/SelectDropdown';
import { ToggleSwitch } from '@/components/common/ToggleSwitch';
import {
  FACILITY_GROUP_ICON_OPTIONS,
  FacilityGroupModal,
  renderFacilityGroupIcon,
} from '@/components/facilities/FacilityGroupModal';
import { FacilityFormModal } from '@/components/facilities/FacilityFormModal';
import { BookingsManagementTab } from '@/components/facilities/BookingsManagementTab';
import {
  FacilityManagerPicker,
  type FacilityUserItem,
  type SelectedFacilityManager,
} from '@/components/facilities/FacilityManagerPicker';

type Selection =
  | { type: 'group'; id: string }
  | { type: 'facility'; id: string }
  | null;

type GroupDetailTab = 'settings' | 'facilities' | 'bookings';
type FacilityDetailTab = 'settings' | 'managers' | 'bookings';

const STATUS_BADGE: Record<FacilityStatus, { label: string; className: string }> = {
  ACTIVE: {
    label: '운영중',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  MAINTENANCE: {
    label: '점검중',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
  },
  INACTIVE: {
    label: '비활성',
    className: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

const QUICK_STATUS_OPTIONS: SelectDropdownOption<FacilityStatus>[] = [
  { value: FacilityStatus.ACTIVE, label: '운영중' },
  { value: FacilityStatus.MAINTENANCE, label: '점검중' },
  { value: FacilityStatus.INACTIVE, label: '비활성' },
];

const FACILITY_STATUS_OPTIONS: SelectDropdownOption<FacilityStatus>[] = [
  { value: FacilityStatus.ACTIVE, label: '운영중 (ACTIVE)' },
  { value: FacilityStatus.MAINTENANCE, label: '점검중 (MAINTENANCE)' },
  { value: FacilityStatus.INACTIVE, label: '비활성 (INACTIVE)' },
];

const TIME_OPTIONS: SelectDropdownOption<string>[] = (() => {
  const opts: SelectDropdownOption<string>[] = [{ value: '', label: '미설정 (24시간)' }];
  for (let h = 0; h < 24; h++) {
    for (const m of [0, 30]) {
      const hh = String(h).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const val = `${hh}:${mm}`;
      opts.push({ value: val, label: val });
    }
  }
  return opts;
})();

export default function ConsoleFacilitiesPage() {
  // 마스터 데이터
  const [groups, setGroups] = useState<FacilityGroupDto[]>([]);
  const [facilities, setFacilities] = useState<FacilityDto[]>([]);
  const [departments, setDepartments] = useState<DepartmentDto[]>([]);
  const [departmentTree, setDepartmentTree] = useState<DepartmentTreeNodeDto[]>([]);
  const [users, setUsers] = useState<FacilityUserItem[]>([]);

  // 좌측 트리 상태
  const [includeInactive, setIncludeInactive] = useState(true);
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set());
  const [selection, setSelection] = useState<Selection>(null);
  const [loading, setLoading] = useState(true);

  // 우측 탭 및 배너 상태
  const [groupTab, setGroupTab] = useState<GroupDetailTab>('settings');
  const [facilityTab, setFacilityTab] = useState<FacilityDetailTab>('settings');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [bookingsRefreshKey, setBookingsRefreshKey] = useState(0);

  // 선택된 그룹 인라인 편집 상태
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [editGroupIcon, setEditGroupIcon] = useState('Building2');
  const [editGroupColor, setEditGroupColor] = useState('#0071e3');
  const [editGroupActive, setEditGroupActive] = useState(true);
  const [editGroupAllowVisitor, setEditGroupAllowVisitor] = useState(false);
  const [savingGroup, setSavingGroup] = useState(false);

  // 선택된 시설 상세 및 인라인 편집 상태
  const [selectedFacilityDetail, setSelectedFacilityDetail] = useState<FacilityDetailDto | null>(null);
  const [loadingFacilityDetail, setLoadingFacilityDetail] = useState(false);
  const [editFacilityGroupId, setEditFacilityGroupId] = useState('');
  const [editFacilityName, setEditFacilityName] = useState('');
  const [editFacilityCode, setEditFacilityCode] = useState('');
  const [editFacilityLocation, setEditFacilityLocation] = useState('');
  const [editFacilityCapacity, setEditFacilityCapacity] = useState('');
  const [editFacilityStatus, setEditFacilityStatus] = useState<FacilityStatus>(FacilityStatus.ACTIVE);
  const [editFacilityPolicy, setEditFacilityPolicy] = useState<FacilityApprovalPolicy>(
    FacilityApprovalPolicy.INSTANT,
  );
  const [editFacilityStartTime, setEditFacilityStartTime] = useState('');
  const [editFacilityEndTime, setEditFacilityEndTime] = useState('');
  const [editFacilityMaxDays, setEditFacilityMaxDays] = useState('30');
  const [editFacilityMaxDuration, setEditFacilityMaxDuration] = useState('240');
  const [editFacilityAllowRecurring, setEditFacilityAllowRecurring] = useState(true);
  const [editFacilityAmenities, setEditFacilityAmenities] = useState<string[]>([]);
  const [amenityInput, setAmenityInput] = useState('');
  const [editFacilityImageUrl, setEditFacilityImageUrl] = useState('');
  const [editFacilityImageBroken, setEditFacilityImageBroken] = useState(false);
  const [editFacilityDesc, setEditFacilityDesc] = useState('');
  const [editFacilityManagers, setEditFacilityManagers] = useState<SelectedFacilityManager[]>([]);
  const [savingFacility, setSavingFacility] = useState(false);
  const [savingManagers, setSavingManagers] = useState(false);
  const [facilityManagerError, setFacilityManagerError] = useState<string | null>(null);

  // 모달 상태
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [facilityModalOpen, setFacilityModalOpen] = useState(false);
  const [facilityModalDefaultGroupId, setFacilityModalDefaultGroupId] = useState('');
  const [editingFacilityModal, setEditingFacilityModal] = useState<FacilityDetailDto | null>(null);
  const [loadingModalDetailId, setLoadingModalDetailId] = useState<string | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<FacilityGroupDto | null>(null);
  const [deletingGroupBusy, setDeletingGroupBusy] = useState(false);
  const [deletingFacility, setDeletingFacility] = useState<FacilityDto | null>(null);
  const [deletingFacilityBusy, setDeletingFacilityBusy] = useState(false);

  const loadMasterData = useCallback(async () => {
    setLoading(true);
    try {
      const [groupList, facilityRes] = await Promise.all([
        adminFacilityGroupsApi.list(true),
        adminFacilitiesApi.list({ page: 1, pageSize: 500 }),
      ]);
      setGroups(groupList);
      setFacilities(facilityRes.items);
      setExpandedGroupIds((prev) => {
        if (prev.size > 0) return prev;
        return new Set(groupList.map((g) => g.id));
      });
      setSelection((prev) => {
        if (prev?.type === 'group' && groupList.some((g) => g.id === prev.id)) return prev;
        if (prev?.type === 'facility' && facilityRes.items.some((f) => f.id === prev.id)) return prev;
        if (groupList[0]) return { type: 'group', id: groupList[0].id };
        if (facilityRes.items[0]) return { type: 'facility', id: facilityRes.items[0].id };
        return null;
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '시설 및 그룹 목록을 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOrgAndUsers = useCallback(async () => {
    const [deptList, deptTreeList, userResp] = await Promise.all([
      orgApi.getDepartments().catch(() => [] as DepartmentDto[]),
      orgApi.getDepartmentTree().catch(() => [] as DepartmentTreeNodeDto[]),
      fetchApi<
        | {
            items?: Array<Record<string, unknown>>;
            data?: Array<Record<string, unknown>>;
            users?: Array<Record<string, unknown>>;
          }
        | Array<Record<string, unknown>>
      >('/users?limit=500').catch(() => []),
    ]);

    setDepartments(deptList);
    setDepartmentTree(deptTreeList);

    const rawUsers = Array.isArray(userResp)
      ? userResp
      : Array.isArray(userResp.items)
        ? userResp.items
        : Array.isArray(userResp.data)
          ? userResp.data
          : Array.isArray(userResp.users)
            ? userResp.users
            : [];

    setUsers(
      rawUsers
        .filter((u) => typeof u.id === 'string' && typeof u.name === 'string')
        .map((u) => ({
          id: String(u.id),
          name: String(u.name),
          email: String(u.email || ''),
          departmentId:
            typeof u.departmentId === 'string'
              ? u.departmentId
              : (u.department as { id?: string } | undefined)?.id || null,
          departmentName:
            typeof u.departmentName === 'string'
              ? u.departmentName
              : (u.department as { name?: string } | undefined)?.name || null,
        })),
    );
  }, []);

  useEffect(() => {
    void loadMasterData();
  }, [loadMasterData]);

  useEffect(() => {
    void loadOrgAndUsers();
  }, [loadOrgAndUsers]);

  // 파생 목록
  const visibleGroups = useMemo(
    () => (includeInactive ? groups : groups.filter((g) => g.isActive)),
    [groups, includeInactive],
  );

  const visibleFacilities = useMemo(
    () =>
      includeInactive
        ? facilities
        : facilities.filter((f) => f.status !== FacilityStatus.INACTIVE),
    [facilities, includeInactive],
  );

  const groupMap = useMemo(() => {
    const map = new Map<string, FacilityGroupDto>();
    groups.forEach((g) => map.set(g.id, g));
    return map;
  }, [groups]);

  const facilitiesByGroup = useMemo(() => {
    const map = new Map<string, FacilityDto[]>();
    visibleFacilities.forEach((f) => {
      if (f.groupId && groupMap.has(f.groupId)) {
        const list = map.get(f.groupId) || [];
        list.push(f);
        map.set(f.groupId, list);
      }
    });
    return map;
  }, [visibleFacilities, groupMap]);

  const ungroupedFacilities = useMemo(
    () => visibleFacilities.filter((f) => !f.groupId || !groupMap.has(f.groupId)),
    [visibleFacilities, groupMap],
  );

  const selectedGroup = useMemo(() => {
    if (selection?.type !== 'group') return null;
    return groups.find((g) => g.id === selection.id) || null;
  }, [selection, groups]);

  const selectedFacility = useMemo(() => {
    if (selection?.type !== 'facility') return null;
    return facilities.find((f) => f.id === selection.id) || null;
  }, [selection, facilities]);

  const selectedGroupFacilities = useMemo(() => {
    if (!selectedGroup) return [];
    return facilities.filter((f) => f.groupId === selectedGroup.id);
  }, [selectedGroup, facilities]);

  // 선택된 그룹 변경 시 인라인 폼 동기화
  useEffect(() => {
    if (!selectedGroup) return;
    setEditGroupName(selectedGroup.name);
    setEditGroupDesc(selectedGroup.description || '');
    setEditGroupIcon(selectedGroup.icon || 'Building2');
    setEditGroupColor(selectedGroup.color || '#0071e3');
    setEditGroupActive(selectedGroup.isActive);
    setEditGroupAllowVisitor(Boolean(selectedGroup.allowVisitorManagement));
    setBanner(null);
  }, [selectedGroup]);

  // 선택된 시설 변경 시 상세 조회 및 인라인 폼 동기화
  const syncFacilityFormFromDetail = useCallback((detail: FacilityDetailDto) => {
    setEditFacilityGroupId(detail.groupId || '');
    setEditFacilityName(detail.name);
    setEditFacilityCode(detail.code || '');
    setEditFacilityLocation(detail.location || '');
    setEditFacilityCapacity(
      detail.capacity !== null && detail.capacity !== undefined ? String(detail.capacity) : '',
    );
    setEditFacilityStatus(detail.status);
    setEditFacilityPolicy(detail.approvalPolicy);
    setEditFacilityStartTime(detail.operatingStartTime || '');
    setEditFacilityEndTime(detail.operatingEndTime || '');
    setEditFacilityMaxDays(String(detail.maxAdvanceDays ?? 30));
    setEditFacilityMaxDuration(String(detail.maxDurationMinutes ?? 240));
    setEditFacilityAllowRecurring(detail.allowRecurring);
    setEditFacilityAmenities(detail.amenities || []);
    setAmenityInput('');
    setEditFacilityImageUrl(detail.imageUrl || '');
    setEditFacilityImageBroken(false);
    setEditFacilityDesc(detail.description || '');
    setEditFacilityManagers(
      (detail.managers || []).map((m) => ({
        userId: m.userId,
        userName: m.userName,
        userEmail: m.userEmail,
        departmentName: m.departmentName ?? null,
        receiveNotifications: m.receiveNotifications,
      })),
    );
    setFacilityManagerError(null);
  }, []);

  useEffect(() => {
    if (selection?.type !== 'facility') {
      setSelectedFacilityDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingFacilityDetail(true);
    setBanner(null);
    adminFacilitiesApi
      .get(selection.id)
      .then((detail) => {
        if (cancelled) return;
        setSelectedFacilityDetail(detail);
        syncFacilityFormFromDetail(detail);
      })
      .catch((err) => {
        if (cancelled) return;
        setBanner({
          type: 'err',
          text: err instanceof Error ? err.message : '시설 상세 정보를 불러오지 못했습니다.',
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingFacilityDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selection, syncFacilityFormFromDetail]);

  const facilityGroupOptions = useMemo<SelectDropdownOption<string>[]>(
    () => [
      { value: '', label: '미분류 (그룹 없음)' },
      ...groups.map((g) => ({
        value: g.id,
        label: g.isActive ? g.name : `${g.name} (비활성)`,
      })),
    ],
    [groups],
  );

  // 트리 펼치기/접기
  const allExpanded = useMemo(
    () => visibleGroups.length > 0 && visibleGroups.every((g) => expandedGroupIds.has(g.id)),
    [visibleGroups, expandedGroupIds],
  );

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedGroupIds(new Set());
    } else {
      setExpandedGroupIds(new Set(visibleGroups.map((g) => g.id)));
    }
  };

  const toggleGroupExpand = (groupId: string) => {
    setExpandedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  // 그룹 생성 (모달)
  const handleCreateGroup = async (
    dto: CreateFacilityGroupRequest | UpdateFacilityGroupRequest,
  ) => {
    const created = await adminFacilityGroupsApi.create(dto as CreateFacilityGroupRequest);
    setBanner({ type: 'ok', text: `시설 그룹 "${created.name}"이(가) 등록되었습니다.` });
    await loadMasterData();
    setExpandedGroupIds((prev) => new Set(prev).add(created.id));
    setSelection({ type: 'group', id: created.id });
    setGroupTab('settings');
  };

  // 그룹 인라인 기본 설정 저장
  const handleSaveGroupInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const trimmedName = editGroupName.trim();
    if (!trimmedName) {
      setBanner({ type: 'err', text: '그룹 이름을 입력해 주세요.' });
      return;
    }
    setSavingGroup(true);
    setBanner(null);
    try {
      const updated = await adminFacilityGroupsApi.update(selectedGroup.id, {
        name: trimmedName,
        description: editGroupDesc.trim() || null,
        icon: editGroupIcon,
        color: editGroupColor,
        isActive: editGroupActive,
        allowVisitorManagement: editGroupAllowVisitor,
      });
      setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      setBanner({ type: 'ok', text: `그룹 "${updated.name}" 기본 설정이 저장되었습니다.` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '그룹 설정 저장에 실패했습니다.',
      });
    } finally {
      setSavingGroup(false);
    }
  };

  // 그룹 활성 토글 (헤더 버튼)
  const handleToggleGroupActive = async (group: FacilityGroupDto, isActive: boolean) => {
    try {
      const updated = await adminFacilityGroupsApi.update(group.id, { isActive });
      setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      setBanner({
        type: 'ok',
        text: `"${group.name}" 그룹이 ${isActive ? '활성화' : '비활성화'}되었습니다.`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '그룹 상태 변경에 실패했습니다.',
      });
    }
  };

  // 그룹 상하 순서 이동
  const handleMoveGroup = async (visibleIdx: number, delta: -1 | 1) => {
    const targetVisibleIdx = visibleIdx + delta;
    if (targetVisibleIdx < 0 || targetVisibleIdx >= visibleGroups.length) return;

    const currentGroup = visibleGroups[visibleIdx];
    const targetGroup = visibleGroups[targetVisibleIdx];

    const fullIdxA = groups.findIndex((g) => g.id === currentGroup.id);
    const fullIdxB = groups.findIndex((g) => g.id === targetGroup.id);
    if (fullIdxA < 0 || fullIdxB < 0) return;

    const next = [...groups];
    const [moved] = next.splice(fullIdxA, 1);
    next.splice(fullIdxB, 0, moved);
    setGroups(next);

    try {
      await adminFacilityGroupsApi.reorder({ groupIds: next.map((g) => g.id) });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '그룹 정렬 순서 변경에 실패했습니다.',
      });
      await loadMasterData();
    }
  };

  // 그룹 삭제 확인
  const handleConfirmDeleteGroup = async () => {
    if (!deletingGroup) return;
    setDeletingGroupBusy(true);
    try {
      await adminFacilityGroupsApi.delete(deletingGroup.id);
      setBanner({
        type: 'ok',
        text: `"${deletingGroup.name}" 그룹이 삭제되었으며 소속 시설은 미분류로 전환되었습니다.`,
      });
      const deletedId = deletingGroup.id;
      setDeletingGroup(null);
      if (selection?.type === 'group' && selection.id === deletedId) {
        setSelection(null);
      }
      await loadMasterData();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '시설 그룹 삭제에 실패했습니다.',
      });
    } finally {
      setDeletingGroupBusy(false);
    }
  };

  // 시설 등록 모달 열기
  const openCreateFacilityModal = (defaultGroupId = '') => {
    setEditingFacilityModal(null);
    setFacilityModalDefaultGroupId(defaultGroupId);
    setFacilityModalOpen(true);
  };

  // 시설 수정 모달 열기 (소속 시설 목록 테이블에서)
  const handleOpenEditFacilityModal = async (facility: FacilityDto) => {
    setLoadingModalDetailId(facility.id);
    setBanner(null);
    try {
      const detail = await adminFacilitiesApi.get(facility.id);
      setEditingFacilityModal(detail);
      setFacilityModalDefaultGroupId(detail.groupId || '');
      setFacilityModalOpen(true);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '시설 상세 정보를 불러오지 못했습니다.',
      });
    } finally {
      setLoadingModalDetailId(null);
    }
  };

  // 시설 빠른 상태 전환 (소속 시설 목록 테이블에서)
  const handleQuickStatusChange = async (facility: FacilityDto, nextStatus: FacilityStatus) => {
    if (facility.status === nextStatus) return;
    try {
      await adminFacilitiesApi.update(facility.id, { status: nextStatus });
      setFacilities((prev) =>
        prev.map((f) => (f.id === facility.id ? { ...f, status: nextStatus } : f)),
      );
      setBanner({
        type: 'ok',
        text: `"${facility.name}" 상태가 ${STATUS_BADGE[nextStatus].label}(으)로 변경되었습니다.`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '시설 상태 변경에 실패했습니다.',
      });
    }
  };

  // 시설 인라인 기본·정책 설정 저장
  const handleSaveFacilityInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFacilityDetail) return;

    const trimmedName = editFacilityName.trim();
    if (!trimmedName) {
      setBanner({ type: 'err', text: '시설명을 입력해 주세요.' });
      return;
    }

    if (
      (editFacilityStartTime && !editFacilityEndTime) ||
      (!editFacilityStartTime && editFacilityEndTime)
    ) {
      setBanner({
        type: 'err',
        text: '운영 시작 시간과 종료 시간을 모두 선택하거나 모두 비워 주세요.',
      });
      return;
    }

    if (
      editFacilityStartTime &&
      editFacilityEndTime &&
      editFacilityStartTime >= editFacilityEndTime
    ) {
      setBanner({ type: 'err', text: '운영 종료 시간은 시작 시간보다 늦어야 합니다.' });
      return;
    }

    const parsedCapacity = editFacilityCapacity.trim() ? Number(editFacilityCapacity) : null;
    if (parsedCapacity !== null && (!Number.isInteger(parsedCapacity) || parsedCapacity < 1)) {
      setBanner({ type: 'err', text: '수용 인원은 1 이상의 정수로 입력해 주세요.' });
      return;
    }

    const parsedAdvanceDays = Number(editFacilityMaxDays);
    if (Number.isNaN(parsedAdvanceDays) || parsedAdvanceDays < 0) {
      setBanner({ type: 'err', text: '최대 예약 가능 일수는 0 이상의 숫자로 입력해 주세요.' });
      return;
    }

    const parsedMaxDuration = Number(editFacilityMaxDuration);
    if (Number.isNaN(parsedMaxDuration) || parsedMaxDuration < 0) {
      setBanner({ type: 'err', text: '1회 최대 예약 시간(분)은 0 이상의 숫자로 입력해 주세요.' });
      return;
    }

    if (
      editFacilityPolicy === FacilityApprovalPolicy.APPROVAL &&
      editFacilityManagers.length === 0
    ) {
      setBanner({
        type: 'err',
        text: '승인 필요(APPROVAL) 정책을 사용하려면 담당자 관리 탭에서 최소 1명 이상의 담당자를 먼저 지정해 주세요.',
      });
      return;
    }

    const payload: UpdateFacilityRequest = {
      groupId: editFacilityGroupId || null,
      name: trimmedName,
      code: editFacilityCode.trim() || null,
      location: editFacilityLocation.trim() || null,
      capacity: parsedCapacity,
      description: editFacilityDesc.trim() || null,
      amenities: editFacilityAmenities,
      imageUrl: editFacilityImageUrl.trim() || null,
      status: editFacilityStatus,
      approvalPolicy: editFacilityPolicy,
      maxAdvanceDays: parsedAdvanceDays,
      maxDurationMinutes: parsedMaxDuration,
      allowRecurring: editFacilityAllowRecurring,
      operatingStartTime: editFacilityStartTime || null,
      operatingEndTime: editFacilityEndTime || null,
    };

    setSavingFacility(true);
    setBanner(null);
    try {
      const updated = await adminFacilitiesApi.update(selectedFacilityDetail.id, payload);
      setSelectedFacilityDetail((prev) =>
        prev ? { ...updated, managers: prev.managers } : updated,
      );
      setFacilities((prev) =>
        prev.map((f) =>
          f.id === updated.id ? { ...f, ...updated, managerCount: editFacilityManagers.length } : f,
        ),
      );
      if (updated.groupId) {
        setExpandedGroupIds((prev) => new Set(prev).add(updated.groupId as string));
      }
      setBanner({ type: 'ok', text: `시설 "${updated.name}" 기본·정책 설정이 저장되었습니다.` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '시설 설정 저장에 실패했습니다.',
      });
    } finally {
      setSavingFacility(false);
    }
  };

  // 시설 인라인 담당자 저장
  const handleSaveFacilityManagers = async () => {
    if (!selectedFacilityDetail) return;

    if (
      editFacilityPolicy === FacilityApprovalPolicy.APPROVAL &&
      editFacilityManagers.length === 0
    ) {
      const msg =
        '승인 필요(APPROVAL) 정책이 설정된 시설은 담당자를 0명으로 저장할 수 없습니다. 최소 1명 이상 지정해 주세요.';
      setFacilityManagerError(msg);
      setBanner({ type: 'err', text: msg });
      return;
    }

    const managerInputs: FacilityManagerInput[] = editFacilityManagers.map((m) => ({
      userId: m.userId,
      receiveNotifications: m.receiveNotifications,
    }));

    setSavingManagers(true);
    setFacilityManagerError(null);
    setBanner(null);
    try {
      const updatedManagers = await adminFacilitiesApi.setManagers(selectedFacilityDetail.id, {
        managers: managerInputs,
      });
      setSelectedFacilityDetail((prev) =>
        prev ? { ...prev, managers: updatedManagers } : prev,
      );
      setFacilities((prev) =>
        prev.map((f) =>
          f.id === selectedFacilityDetail.id ? { ...f, managerCount: updatedManagers.length } : f,
        ),
      );
      setBanner({
        type: 'ok',
        text: `"${selectedFacilityDetail.name}" 담당자(${updatedManagers.length}명)가 저장되었습니다.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '담당자 저장에 실패했습니다.';
      setFacilityManagerError(msg);
      setBanner({ type: 'err', text: msg });
    } finally {
      setSavingManagers(false);
    }
  };

  // 시설 삭제 확인
  const handleConfirmDeleteFacility = async () => {
    if (!deletingFacility) return;
    setDeletingFacilityBusy(true);
    try {
      await adminFacilitiesApi.delete(deletingFacility.id);
      setBanner({ type: 'ok', text: `"${deletingFacility.name}" 시설이 삭제되었습니다.` });
      const deletedId = deletingFacility.id;
      setDeletingFacility(null);
      if (selection?.type === 'facility' && selection.id === deletedId) {
        setSelection(null);
      }
      await loadMasterData();
    } catch (err) {
      setBanner({
        type: 'err',
        text:
          err instanceof Error
            ? `${err.message} (활성/예정 예약이 있는 시설은 삭제 대신 '비활성' 상태로 전환해 주세요.)`
            : '시설 삭제에 실패했습니다.',
      });
      setDeletingFacility(null);
    } finally {
      setDeletingFacilityBusy(false);
    }
  };

  const handleAddAmenity = () => {
    const trimmed = amenityInput.trim();
    if (!trimmed) return;
    if (!editFacilityAmenities.includes(trimmed)) {
      setEditFacilityAmenities((prev) => [...prev, trimmed]);
    }
    setAmenityInput('');
  };

  const renderFacilityTreeRow = (facility: FacilityDto, indentClass = 'pl-7 pr-3') => {
    const active = selection?.type === 'facility' && selection.id === facility.id;
    const statusBadge = STATUS_BADGE[facility.status];
    const isApproval = facility.approvalPolicy === FacilityApprovalPolicy.APPROVAL;
    return (
      <div
        key={facility.id}
        onClick={() => {
          setSelection({ type: 'facility', id: facility.id });
          setFacilityTab('settings');
        }}
        className={`group flex cursor-pointer items-center justify-between gap-2 ${indentClass} py-2 transition ${
          active
            ? 'bg-sky-50/80 border-l-2 border-l-sky-600'
            : 'hover:bg-slate-50 border-l-2 border-l-transparent'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className={`truncate text-xs ${
                active ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
              }`}
            >
              {facility.name}
            </span>
          </div>
          {facility.code && (
            <div className="mt-0.5 truncate text-[10px] font-mono text-slate-400">
              {facility.code}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${statusBadge.className}`}
          >
            {statusBadge.label}
          </span>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              isApproval
                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                : 'bg-sky-50 text-sky-700 border border-sky-200'
            }`}
          >
            {isApproval ? '승인' : '즉시'}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="시설예약 관리"
        icon={<Building2 className="h-6 w-6 text-[#0071e3]" />}
        subtitle="사내 회의실·공용차량·장비 그룹, 승인 정책, 담당자 및 전체 예약을 관리합니다."
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setGroupModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition"
            >
              <Plus className="h-4 w-4 text-[#0071e3]" />
              새 그룹 생성
            </button>
            <button
              type="button"
              onClick={() =>
                openCreateFacilityModal(selection?.type === 'group' ? selection.id : '')
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0062c4] transition"
            >
              <Plus className="h-4 w-4" />
              시설 등록
            </button>
          </div>
        }
      />

      {/* 3:7 Master-Detail 분할 구조 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-10 items-stretch">
        {/* 좌측 패널 (30%): 시설 그룹 & 하위 시설 계층 목록 */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[640px]">
          {/* 1단 헤더 (h-12 규격) */}
          <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="h-4 w-4 text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-slate-900 truncate">시설·그룹 목록</span>
              <span
                title={`그룹 ${visibleGroups.length}개 · 시설 ${visibleFacilities.length}개`}
                className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono"
              >
                {visibleFacilities.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                void loadMasterData();
                setBookingsRefreshKey((k) => k + 1);
              }}
              disabled={loading}
              title="목록 새로고침"
              className="btn btn-sm btn-secondary p-1.5 text-slate-500 hover:text-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* 2단 필터 바 (h-11 규격) */}
          <div className="h-11 px-3 border-b border-slate-100 bg-white flex items-center justify-between gap-2 text-[11px] shrink-0">
            <button
              type="button"
              onClick={handleToggleExpandAll}
              disabled={visibleGroups.length === 0}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 transition"
            >
              {allExpanded ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5 text-slate-500" />
                  전체 접기
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5 text-slate-500" />
                  전체 펼치기
                </>
              )}
            </button>
            <div className="flex items-center text-slate-600">
              <ToggleSwitch
                checked={includeInactive}
                onChange={setIncludeInactive}
                label="비활성 포함"
                showStatusText={false}
                size="sm"
                color="indigo"
              />
            </div>
          </div>

          {/* 계층형 트리 본문 */}
          <div className="flex-1 overflow-y-auto max-h-[620px]">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400">
                시설 및 그룹 목록을 불러오는 중...
              </div>
            ) : visibleGroups.length === 0 && ungroupedFacilities.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <p>등록된 시설 그룹 또는 시설이 없습니다.</p>
                <button
                  type="button"
                  onClick={() => setGroupModalOpen(true)}
                  className="mt-2 text-xs font-semibold text-[#0071e3] hover:underline"
                >
                  + 첫 시설 그룹 만들기
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {visibleGroups.map((group, idx) => {
                  const isGroupSelected =
                    selection?.type === 'group' && selection.id === group.id;
                  const isExpanded = expandedGroupIds.has(group.id);
                  const childFacilities = facilitiesByGroup.get(group.id) || [];

                  return (
                    <div key={group.id}>
                      {/* 상위: 시설 그룹 행 */}
                      <div
                        onClick={() => {
                          setSelection({ type: 'group', id: group.id });
                          setGroupTab('settings');
                        }}
                        className={`group flex cursor-pointer items-center justify-between gap-1.5 px-2.5 py-2.5 transition ${
                          isGroupSelected
                            ? 'bg-sky-50/80 border-l-2 border-l-sky-600'
                            : 'hover:bg-slate-50 border-l-2 border-l-transparent'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleGroupExpand(group.id);
                            }}
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 shrink-0"
                            title={isExpanded ? '접기' : '펼치기'}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: group.color || '#0071e3' }}
                          />
                          <span
                            className={`truncate text-xs ${
                              isGroupSelected
                                ? 'font-bold text-slate-900'
                                : group.isActive
                                  ? 'font-semibold text-slate-800'
                                  : 'font-medium text-slate-400'
                            }`}
                          >
                            {group.name}
                          </span>
                          <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 font-mono">
                            {childFacilities.length}
                          </span>
                          {group.allowVisitorManagement && (
                            <span className="shrink-0 rounded border border-emerald-200 bg-emerald-50 px-1 py-0.5 text-[10px] font-medium text-emerald-700">
                              방문관리
                            </span>
                          )}
                          {!group.isActive && (
                            <span className="shrink-0 rounded border border-slate-200 bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-500">
                              비활성
                            </span>
                          )}
                        </div>

                        <div
                          className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                            isGroupSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openCreateFacilityModal(group.id)}
                            className="rounded p-1 text-slate-400 hover:bg-sky-100 hover:text-[#0071e3]"
                            title="이 그룹에 시설 추가"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void handleMoveGroup(idx, -1)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none"
                            title="위로 이동"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === visibleGroups.length - 1}
                            onClick={() => void handleMoveGroup(idx, 1)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none"
                            title="아래로 이동"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* 하위: 소속 시설 목록 */}
                      {isExpanded && childFacilities.length > 0 && (
                        <div className="divide-y divide-slate-100/80 border-t border-slate-100 bg-slate-50/30">
                          {childFacilities.map((facility) =>
                            renderFacilityTreeRow(facility, 'pl-7 pr-3'),
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* 미분류 시설 */}
                {ungroupedFacilities.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between bg-slate-50/80 px-3.5 py-2 text-[11px] font-semibold text-slate-500">
                      <span>미분류 시설</span>
                      <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">
                        {ungroupedFacilities.length}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {ungroupedFacilities.map((facility) =>
                        renderFacilityTreeRow(facility, 'pl-5 pr-3'),
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 우측 패널 (70%): 선택 컨텍스트 상세 */}
        <div className="lg:col-span-7 min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col min-h-[640px]">
          {selection?.type === 'group' && selectedGroup ? (
            <>
              {/* 그룹 헤더 (h-12 규격) */}
              <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: selectedGroup.color || '#0071e3' }}
                  />
                  <span className="text-slate-600 shrink-0">
                    {renderFacilityGroupIcon(selectedGroup.icon, 'h-4 w-4')}
                  </span>
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {selectedGroup.name}
                  </span>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      selectedGroup.isActive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-100 text-slate-600'
                    }`}
                  >
                    {selectedGroup.isActive ? '활성' : '비활성'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void handleToggleGroupActive(selectedGroup, !selectedGroup.isActive)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                  >
                    {selectedGroup.isActive ? '비활성화' : '활성화'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingGroup(selectedGroup)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    삭제
                  </button>
                </div>
              </div>

              {/* 그룹 밑줄 탭 바 (h-11 규격) */}
              <div className="h-11 px-4 border-b border-slate-100 bg-white flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setGroupTab('settings')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    groupTab === 'settings'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  기본 설정
                </button>
                <button
                  type="button"
                  onClick={() => setGroupTab('facilities')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    groupTab === 'facilities'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  소속 시설 목록 ({selectedGroupFacilities.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGroupTab('bookings')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    groupTab === 'bookings'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  예약 현황
                </button>
              </div>

              {/* 그룹 탭 본문 */}
              <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col">
                {banner && (
                  <div
                    className={`mb-4 flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-medium ${
                      banner.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    <span>{banner.text}</span>
                    <button
                      type="button"
                      onClick={() => setBanner(null)}
                      className="ml-2 text-current opacity-70 hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {groupTab === 'settings' && (
                  <form onSubmit={handleSaveGroupInline} className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                          그룹명 <span className="text-[#ff3b30]">*</span>
                        </label>
                        <input
                          type="text"
                          value={editGroupName}
                          onChange={(e) => setEditGroupName(e.target.value)}
                          required
                          maxLength={100}
                          placeholder="예: 본사 회의실, 공용 차량"
                          className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                          아이콘
                        </label>
                        <SelectDropdown
                          size="md"
                          fullWidth
                          value={editGroupIcon}
                          onChange={setEditGroupIcon}
                          options={FACILITY_GROUP_ICON_OPTIONS}
                          headerLabel="그룹 아이콘 선택"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                        설명
                      </label>
                      <input
                        type="text"
                        value={editGroupDesc}
                        onChange={(e) => setEditGroupDesc(e.target.value)}
                        maxLength={255}
                        placeholder="그룹 용도나 위치 안내를 입력하세요."
                        className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-3.5">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[#1d1d1f]">
                          테마 색상
                        </label>
                        <div className="flex items-center gap-2.5">
                          <ColorPickerPopover
                            value={editGroupColor}
                            onChange={setEditGroupColor}
                            disabled={savingGroup}
                          />
                          <span className="font-mono text-xs text-[#6e6e73]">{editGroupColor}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 sm:justify-end">
                        <ToggleSwitch
                          size="sm"
                          checked={editGroupActive}
                          onChange={setEditGroupActive}
                          label="그룹 사용 여부"
                          showStatusText={false}
                        />
                        <ToggleSwitch
                          size="sm"
                          color="indigo"
                          checked={editGroupAllowVisitor}
                          onChange={setEditGroupAllowVisitor}
                          label="방문관리 사용 여부"
                          showStatusText={false}
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        disabled={savingGroup}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingGroup ? '저장 중...' : '기본 설정 저장'}
                      </button>
                    </div>
                  </form>
                )}

                {groupTab === 'facilities' && (
                  <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white">
                    <div className="px-4 py-3 border-b border-slate-200 bg-white rounded-t-xl flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        {selectedGroup.name} 소속 시설 ({selectedGroupFacilities.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => openCreateFacilityModal(selectedGroup.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0071e3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] transition"
                      >
                        <Plus className="h-3.5 w-3.5" />이 그룹에 시설 등록
                      </button>
                    </div>

                    <div className="flex-1 overflow-x-auto min-h-[240px]">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200/80 bg-slate-50 text-slate-600 font-medium select-none">
                            <th className="px-4 py-3 whitespace-nowrap">시설명 / 코드</th>
                            <th className="px-4 py-3 whitespace-nowrap">위치 · 수용인원</th>
                            <th className="px-4 py-3 whitespace-nowrap">운영시간</th>
                            <th className="px-4 py-3 whitespace-nowrap">승인정책</th>
                            <th className="px-4 py-3 whitespace-nowrap">상태</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">관리</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {selectedGroupFacilities.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-12 text-center text-slate-400">
                                이 그룹에 등록된 시설이 없습니다.
                              </td>
                            </tr>
                          ) : (
                            selectedGroupFacilities.map((f) => {
                              const isApproval =
                                f.approvalPolicy === FacilityApprovalPolicy.APPROVAL;
                              return (
                                <tr
                                  key={f.id}
                                  className="hover:bg-slate-50/80 transition-colors duration-100"
                                >
                                  <td className="px-4 py-2.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelection({ type: 'facility', id: f.id });
                                        setFacilityTab('settings');
                                      }}
                                      className="font-semibold text-slate-900 hover:text-[#0071e3] text-left"
                                    >
                                      {f.name}
                                    </button>
                                    {f.code && (
                                      <div className="text-[11px] font-mono text-slate-400">
                                        {f.code}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 text-slate-600">
                                    <div className="flex items-center gap-1">
                                      <MapPin className="h-3 w-3 text-slate-400 shrink-0" />
                                      <span>{f.location || '-'}</span>
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {f.capacity ? `정원 ${f.capacity}명` : '정원 미지정'}
                                    </div>
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                                    {f.operatingStartTime && f.operatingEndTime
                                      ? `${f.operatingStartTime} ~ ${f.operatingEndTime}`
                                      : '24시간'}
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                        isApproval
                                          ? 'border-amber-200 bg-amber-50 text-amber-700'
                                          : 'border-sky-200 bg-sky-50 text-sky-700'
                                      }`}
                                    >
                                      {isApproval ? (
                                        <ShieldCheck className="h-3 w-3" />
                                      ) : (
                                        <CheckCircle2 className="h-3 w-3" />
                                      )}
                                      {isApproval ? '승인 필요' : '즉시 확정'}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">
                                    <SelectDropdown
                                      size="sm"
                                      value={f.status}
                                      onChange={(nextStatus) =>
                                        void handleQuickStatusChange(f, nextStatus)
                                      }
                                      options={QUICK_STATUS_OPTIONS}
                                    />
                                  </td>
                                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={loadingModalDetailId === f.id}
                                        onClick={() => void handleOpenEditFacilityModal(f)}
                                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-[#0071e3] disabled:opacity-40"
                                        title="시설 수정 모달"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeletingFacility(f)}
                                        className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                                        title="시설 삭제"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-auto shrink-0 px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        총{' '}
                        <span className="font-semibold text-slate-800">
                          {selectedGroupFacilities.length}
                        </span>
                        개 시설
                      </span>
                    </div>
                  </div>
                )}

                {groupTab === 'bookings' && (
                  <BookingsManagementTab
                    groups={groups}
                    defaultGroupId={selectedGroup.id}
                    refreshTrigger={bookingsRefreshKey}
                    onBanner={setBanner}
                  />
                )}
              </div>
            </>
          ) : selection?.type === 'facility' && selectedFacility ? (
            <>
              {/* 시설 헤더 (h-12 규격) */}
              <div className="h-12 px-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Building2 className="h-4 w-4 text-sky-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {selectedFacility.name}
                  </span>
                  <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                    {(selectedFacility.groupId && groupMap.get(selectedFacility.groupId)?.name) ||
                      selectedFacility.groupName ||
                      '미분류'}
                  </span>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                      STATUS_BADGE[selectedFacility.status].className
                    }`}
                  >
                    {STATUS_BADGE[selectedFacility.status].label}
                  </span>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                      selectedFacility.approvalPolicy === FacilityApprovalPolicy.APPROVAL
                        ? 'border-amber-200 bg-amber-50 text-amber-700'
                        : 'border-sky-200 bg-sky-50 text-sky-700'
                    }`}
                  >
                    {selectedFacility.approvalPolicy === FacilityApprovalPolicy.APPROVAL
                      ? '승인 필요'
                      : '즉시 확정'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDeletingFacility(selectedFacility)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    삭제
                  </button>
                </div>
              </div>

              {/* 시설 밑줄 탭 바 (h-11 규격) */}
              <div className="h-11 px-4 border-b border-slate-100 bg-white flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setFacilityTab('settings')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    facilityTab === 'settings'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  기본·정책 설정
                </button>
                <button
                  type="button"
                  onClick={() => setFacilityTab('managers')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    facilityTab === 'managers'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  담당자 관리 ({editFacilityManagers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFacilityTab('bookings')}
                  className={`inline-flex h-full items-center gap-1.5 border-b-2 px-3 text-xs font-semibold transition ${
                    facilityTab === 'bookings'
                      ? 'border-sky-600 text-sky-700'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  예약 현황
                </button>
              </div>

              {/* 시설 탭 본문 */}
              <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col">
                {banner && (
                  <div
                    className={`mb-4 flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-medium ${
                      banner.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    <span>{banner.text}</span>
                    <button
                      type="button"
                      onClick={() => setBanner(null)}
                      className="ml-2 text-current opacity-70 hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {loadingFacilityDetail ? (
                  <div className="py-16 text-center text-xs text-slate-400">
                    시설 상세 정보를 불러오는 중...
                  </div>
                ) : (
                  <>
                    {facilityTab === 'settings' && (
                      <form onSubmit={handleSaveFacilityInline} className="space-y-4">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              시설명 <span className="text-[#ff3b30]">*</span>
                            </label>
                            <input
                              type="text"
                              value={editFacilityName}
                              onChange={(e) => setEditFacilityName(e.target.value)}
                              required
                              maxLength={100}
                              placeholder="예: 대회의실 A (10층)"
                              className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              소속 그룹
                            </label>
                            <SelectDropdown
                              size="md"
                              fullWidth
                              value={editFacilityGroupId}
                              onChange={setEditFacilityGroupId}
                              options={facilityGroupOptions}
                              headerLabel="시설 그룹 선택"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              시설 코드
                            </label>
                            <input
                              type="text"
                              value={editFacilityCode}
                              onChange={(e) => setEditFacilityCode(e.target.value)}
                              maxLength={50}
                              placeholder="예: MR-10A"
                              className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs font-mono focus:border-[#0071e3] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              위치
                            </label>
                            <input
                              type="text"
                              value={editFacilityLocation}
                              onChange={(e) => setEditFacilityLocation(e.target.value)}
                              maxLength={150}
                              placeholder="예: 본관 10층 동측"
                              className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              수용 인원 (명)
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={editFacilityCapacity}
                              onChange={(e) => setEditFacilityCapacity(e.target.value)}
                              placeholder="미지정"
                              className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              운영 상태
                            </label>
                            <SelectDropdown
                              size="md"
                              fullWidth
                              value={editFacilityStatus}
                              onChange={(v) => setEditFacilityStatus(v as FacilityStatus)}
                              options={FACILITY_STATUS_OPTIONS}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              예약 승인 방식
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setEditFacilityPolicy(FacilityApprovalPolicy.INSTANT)}
                                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                                  editFacilityPolicy === FacilityApprovalPolicy.INSTANT
                                    ? 'border-[#0071e3] bg-[#0071e3]/10 text-[#0071e3]'
                                    : 'border-black/[0.12] text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                즉시 확정
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditFacilityPolicy(FacilityApprovalPolicy.APPROVAL)}
                                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                                  editFacilityPolicy === FacilityApprovalPolicy.APPROVAL
                                    ? 'border-amber-500 bg-amber-50 text-amber-700'
                                    : 'border-black/[0.12] text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                승인 필요
                              </button>
                            </div>
                          </div>
                        </div>

                        {editFacilityPolicy === FacilityApprovalPolicy.APPROVAL &&
                          editFacilityManagers.length === 0 && (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                              <div className="flex items-center gap-2">
                                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                                <span>
                                  승인 필요 정책을 저장하려면 최소 1명 이상의 담당자가 지정되어
                                  있어야 합니다.
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setFacilityTab('managers')}
                                className="shrink-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                              >
                                담당자 지정
                              </button>
                            </div>
                          )}

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              운영 시작 시간
                            </label>
                            <SelectDropdown
                              size="md"
                              fullWidth
                              value={editFacilityStartTime}
                              onChange={setEditFacilityStartTime}
                              options={TIME_OPTIONS}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              운영 종료 시간
                            </label>
                            <SelectDropdown
                              size="md"
                              fullWidth
                              value={editFacilityEndTime}
                              onChange={setEditFacilityEndTime}
                              options={TIME_OPTIONS}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 rounded-xl border border-black/[0.08] bg-[#f5f5f7]/60 p-3.5">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              최대 예약 가능 일수 (일)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={editFacilityMaxDays}
                              onChange={(e) => setEditFacilityMaxDays(e.target.value)}
                              className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                              1회 최대 예약 시간 (분)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={editFacilityMaxDuration}
                              onChange={(e) => setEditFacilityMaxDuration(e.target.value)}
                              className="w-full rounded-lg border border-black/[0.12] bg-white px-2.5 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                            />
                          </div>
                          <div className="flex items-end pb-1">
                            <ToggleSwitch
                              size="sm"
                              checked={editFacilityAllowRecurring}
                              onChange={setEditFacilityAllowRecurring}
                              label="반복 예약 허용"
                              showStatusText={false}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                            편의시설 태그
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={amenityInput}
                              onChange={(e) => setAmenityInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddAmenity();
                                }
                              }}
                              placeholder="예: 빔프로젝터, 화상회의, 화이트보드 (Enter로 추가)"
                              className="flex-1 rounded-xl border border-black/[0.12] px-3 py-1.5 text-xs focus:border-[#0071e3] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={handleAddAmenity}
                              className="rounded-xl border border-black/[0.12] px-3 py-1.5 text-xs font-medium hover:bg-black/[0.04]"
                            >
                              추가
                            </button>
                          </div>
                          {editFacilityAmenities.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {editFacilityAmenities.map((item) => (
                                <span
                                  key={item}
                                  className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[11px] font-medium"
                                >
                                  {item}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditFacilityAmenities((prev) =>
                                        prev.filter((a) => a !== item),
                                      )
                                    }
                                    className="text-[#86868b] hover:text-rose-600"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                            대표 이미지 URL
                          </label>
                          <div className="flex items-center gap-3">
                            <input
                              type="text"
                              value={editFacilityImageUrl}
                              onChange={(e) => {
                                setEditFacilityImageUrl(e.target.value);
                                setEditFacilityImageBroken(false);
                              }}
                              placeholder="https://..."
                              className="flex-1 rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                            />
                            {editFacilityImageUrl.trim() && !editFacilityImageBroken ? (
                              <img
                                src={editFacilityImageUrl.trim()}
                                alt="시설 미리보기"
                                onError={() => setEditFacilityImageBroken(true)}
                                className="h-9 w-14 rounded-lg border border-slate-200 object-cover shrink-0"
                              />
                            ) : (
                              <div className="flex h-9 w-14 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-300 shrink-0">
                                <ImageIcon className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1d1d1f]">
                            안내사항 / 설명
                          </label>
                          <textarea
                            rows={3}
                            value={editFacilityDesc}
                            onChange={(e) => setEditFacilityDesc(e.target.value)}
                            placeholder="시설 이용 수칙이나 안내사항을 입력하세요."
                            className="w-full rounded-xl border border-black/[0.12] px-3 py-2 text-xs focus:border-[#0071e3] focus:outline-none"
                          />
                        </div>

                        <div className="flex justify-end pt-2">
                          <button
                            type="submit"
                            disabled={savingFacility}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                          >
                            <Save className="h-3.5 w-3.5" />
                            {savingFacility ? '저장 중...' : '설정 저장'}
                          </button>
                        </div>
                      </form>
                    )}

                    {facilityTab === 'managers' && (
                      <div className="space-y-4">
                        <FacilityManagerPicker
                          departments={departments}
                          departmentTree={departmentTree}
                          users={users}
                          value={editFacilityManagers}
                          onChange={(next) => {
                            setEditFacilityManagers(next);
                            if (next.length > 0) setFacilityManagerError(null);
                          }}
                          approvalPolicy={editFacilityPolicy}
                          error={facilityManagerError}
                        />
                        <div className="flex justify-end pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            disabled={savingManagers}
                            onClick={() => void handleSaveFacilityManagers()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50"
                          >
                            <Save className="h-3.5 w-3.5" />
                            {savingManagers ? '저장 중...' : '담당자 저장'}
                          </button>
                        </div>
                      </div>
                    )}

                    {facilityTab === 'bookings' && (
                      <BookingsManagementTab
                        groups={groups}
                        defaultGroupId={selectedFacility.groupId || undefined}
                        defaultFacilityId={selectedFacility.id}
                        refreshTrigger={bookingsRefreshKey}
                        onBanner={setBanner}
                      />
                    )}
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-10 text-xs text-slate-400">
              좌측에서 시설 그룹 또는 시설을 선택하거나 새로 등록해 주세요.
            </div>
          )}
        </div>
      </div>

      {/* 새 그룹 생성 모달 */}
      <FacilityGroupModal
        open={groupModalOpen}
        group={null}
        onClose={() => setGroupModalOpen(false)}
        onSubmit={handleCreateGroup}
      />

      {/* 시설 등록/수정 모달 */}
      <FacilityFormModal
        open={facilityModalOpen}
        facility={editingFacilityModal}
        groups={groups}
        departments={departments}
        departmentTree={departmentTree}
        users={users}
        defaultGroupId={facilityModalDefaultGroupId}
        onClose={() => {
          setFacilityModalOpen(false);
          setEditingFacilityModal(null);
        }}
        onSaved={(saved, isNew) => {
          setBanner({
            type: 'ok',
            text: isNew
              ? `시설 "${saved.name}"이(가) 등록되었습니다.`
              : `시설 "${saved.name}" 정보 및 정책이 저장되었습니다.`,
          });
          if (saved.groupId) {
            setExpandedGroupIds((prev) => new Set(prev).add(saved.groupId as string));
          }
          if (isNew) {
            setSelection({ type: 'facility', id: saved.id });
            setFacilityTab('settings');
          }
          void loadMasterData();
        }}
      />

      {/* 그룹 삭제 확인 모달 */}
      <ConsoleModal
        open={Boolean(deletingGroup)}
        onClose={() => setDeletingGroup(null)}
        closeDisabled={deletingGroupBusy}
        maxWidthClass="max-w-md"
        icon={<AlertTriangle className="h-4 w-4" />}
        iconBgClassName="bg-rose-50 text-rose-600"
        title="시설 그룹 삭제"
        subtitle={deletingGroup?.name}
        footer={
          <>
            <button
              type="button"
              disabled={deletingGroupBusy}
              onClick={() => setDeletingGroup(null)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05]"
            >
              취소
            </button>
            <button
              type="button"
              disabled={deletingGroupBusy}
              onClick={() => void handleConfirmDeleteGroup()}
              className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {deletingGroupBusy ? '삭제 중...' : '그룹 삭제'}
            </button>
          </>
        }
      >
        <div className="p-6 text-xs text-[#424245] leading-relaxed">
          그룹을 삭제하면 소속된 시설들은 삭제되지 않고 <strong>&apos;미분류&apos;</strong> 상태로
          전환됩니다. 계속하시겠습니까?
        </div>
      </ConsoleModal>

      {/* 시설 삭제 확인 모달 */}
      <ConsoleModal
        open={Boolean(deletingFacility)}
        onClose={() => setDeletingFacility(null)}
        closeDisabled={deletingFacilityBusy}
        maxWidthClass="max-w-md"
        icon={<AlertTriangle className="h-4 w-4" />}
        iconBgClassName="bg-rose-50 text-rose-600"
        title="시설 삭제"
        subtitle={deletingFacility?.name}
        footer={
          <>
            <button
              type="button"
              disabled={deletingFacilityBusy}
              onClick={() => setDeletingFacility(null)}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-[#6e6e73] hover:bg-black/[0.05]"
            >
              취소
            </button>
            <button
              type="button"
              disabled={deletingFacilityBusy}
              onClick={() => void handleConfirmDeleteFacility()}
              className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {deletingFacilityBusy ? '삭제 중...' : '시설 삭제'}
            </button>
          </>
        }
      >
        <div className="p-6 text-xs text-[#424245] leading-relaxed">
          <strong>{deletingFacility?.name}</strong> 시설을 삭제하시겠습니까? 승인 대기 또는 확정된
          예약이 있는 경우 삭제가 차단되며, 운영 중단을 원하시면 상태를 &apos;비활성&apos;으로
          변경해 주세요.
        </div>
      </ConsoleModal>
    </div>
  );
}
