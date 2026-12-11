# LEMail 시설·자원 예약(FAC) Console 관리 화면 및 Desk 타임라인·승인 UX/UI 설계서

> **연관 프로젝트**: LEMail Desk `FAC` — 시설·자원 예약 (`FAC-3`)  
> **선행 문서**:  
> - [facilities-erd-state-machine.md](file:///c:/Work/workspace/lineedge/LEMail/docs/facilities-erd-state-machine.md) (`FAC-1`: ERD, 상태 머신, 동시성 제어)  
> - [facilities-api-spec.md](file:///c:/Work/workspace/lineedge/LEMail/docs/facilities-api-spec.md) (`FAC-2`: Console/Desk REST API 및 공유 DTO 계약)  
> **적용 대상**: `apps/console` (`/facilities`), `apps/desk` (`/booking`)  
> **범위 안내**: 본 문서는 `FAC-5`(Console 구현) 및 `FAC-6`(Desk 구현)의 기준이 되는 화면 구조, 컴포넌트 재사용 매핑, 상태별 인터랙션 및 검증 UX 설계서입니다.

---

## 1. 디자인 토큰 및 레이아웃 시스템 정합성

Console(`apps/console`)과 Desk(`apps/desk`)는 동일한 Apple-inspired 라이트 표면 토큰과 Tailwind 유틸리티 규약을 공유합니다. 신규 시설·자원 예약 화면도 아래 기존 토큰을 그대로 준수합니다.

| 토큰 용도 | 실제 클래스 / 값 | 비고 |
|---|---|---|
| **페이지/사이드바 배경** | `bg-[#f5f5f7]` | `DeskLayout`, `ConsoleSidebar`, `ConsoleModal` 헤더/푸터 |
| **카드/테이블/모달 본문** | `bg-white` | `border border-black/[0.08]` 조합 |
| **기본 텍스트 / 보조 텍스트** | `text-[#1d1d1f]` / `text-[#424245]` / `text-[#6e6e73]` / `text-[#86868b]` | 제목 → 본문 → 부제목 → 메타/라벨 계층 |
| **Primary Accent** | `#0071e3` (`bg-[#0071e3]`, `text-[#0071e3]`, `focus:ring-[#0071e3]`) | 주요 CTA, 포커스 링, `ToggleSwitch` 활성 트랙 |
| **Active Navigation Pill** | `bg-[#007aff]/12 text-[#0071e3] font-semibold` | `ConsoleSidebar`, `DeskSidebar` 활성 메뉴 |
| **경계선 (Border)** | `border-black/[0.08]` (기본), `border-black/[0.06]` (구분선) | 카드, 테이블 행, 인풋, 드롭다운 |
| **모서리 반경 (Radius)** | `rounded-2xl` (모달/대형 카드), `rounded-xl` (패널/아이콘 박스), `rounded-lg` (인풋/버튼/드롭다운) | 기존 `ConsoleModal`, `SearchInput` 기준 |
| **모달 백드롭** | `fixed inset-0 z-50 bg-black/25 backdrop-blur-[2px] p-4` | `ConsoleModal` 표준 규격 |

---

## 2. Console / Desk 별 재사용 공통 컴포넌트 매핑표

기존 공통 컴포넌트를 최대한 재사용하여 UI 일관성과 개발 속도를 확보합니다.

### 2.1 Console (`apps/console`) 재사용 매핑

| UI 요소 | 재사용 대상 컴포넌트 | 파일 경로 | 주요 Props 및 FAC 적용 방식 |
|---|---|---|---|
| **사이드바 메뉴** | `ConsoleSidebar` + `CONSOLE_NAV_GROUPS` | [ConsoleSidebar.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/layout/ConsoleSidebar.tsx)<br>[navigation.ts](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/config/navigation.ts) | `collaboration`('협업') 그룹의 `items`에 `{ href: '/facilities', label: '시설·자원 관리', icon: Building2 }` 추가 |
| **페이지 상단 헤더** | `PageHeader` | [PageHeader.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/PageHeader.tsx) | `title="시설·자원 관리"`, `icon`, `subtitle`, `badge`(전체 시설 수 등), `action`(현재 탭별 `+ 그룹 등록` / `+ 시설 등록` / `새로고침`) |
| **모달 프레임** | `ConsoleModal` | [ConsoleModal.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/ConsoleModal.tsx) | `open`, `onClose`, `title`, `subtitle`, `icon`, `iconBgClassName`, `footer`, `maxWidthClass`(`max-w-lg` / `max-w-2xl`), `closeDisabled` — 그룹 CRUD, 시설 CRUD, 직권 취소/반려 사유 모달에 공통 적용 |
| **선택 드롭다운** | `SelectDropdown` | [SelectDropdown.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/SelectDropdown.tsx) | `options`, `value`, `onChange`, `headerLabel`, `placeholder`, `size="sm" \| "md"`, `fullWidth` — 그룹 필터, 상태(`FacilityStatus`), 승인 정책(`FacilityApprovalPolicy`), 예약 상태(`FacilityBookingStatus`), 운영시간(`HH:mm`) 선택 |
| **토글 스위치** | `ToggleSwitch` | [ToggleSwitch.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/ToggleSwitch.tsx) | `checked`, `onChange`, `label`, `showStatusText`, `size`, `color="sky" \| "amber"` — 그룹 `isActive`, 시설 `allowRecurring`, 담당자 `receiveNotifications` 토글 |
| **검색 입력창** | `SearchInput` | [SearchInput.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/SearchInput.tsx) | `value`, `onChange`, `placeholder`, `size="sm" \| "md"`, `onClear` — 시설명/코드 검색, 예약 검색, 담당자 사용자 검색 |
| **테이블 유틸 버튼** | `TableUtilityButtons` | [TableUtilityButtons.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/TableUtilityButtons.tsx) | `onCopy`, `onExcel`, `onPrint`, `copied`, `disabled` — 시설 목록 및 전체 예약 현황 테이블 우측 상단 내보내기 |
| **색상 선택 팝오버** | `ColorPickerPopover` | [ColorPickerPopover.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/ColorPickerPopover.tsx) | `value`, `onChange`, `disabled` — 시설 그룹 등록/수정 모달의 `color` 필드 선택 |
| **조직도/담당자 선택 패턴** | `DepartmentTreeSelect` + `BoardPermissionPanel` 패턴 | [DepartmentTreeSelect.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/DepartmentTreeSelect.tsx)<br>[BoardPermissionPanel.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/boards/BoardPermissionPanel.tsx) | `tree: DepartmentTreeNodeDto[]`, `users: SimpleUserItem[]` 기반 부서 필터 + 사용자 실시간 검색(`filteredUsers.slice(0, 8)`) + 선택 목록 관리 패턴을 `FacilityManagerPicker`로 재구성 |

### 2.2 Desk (`apps/desk`) 재사용 매핑

| UI 요소 | 재사용 대상 컴포넌트 | 파일 경로 | 주요 Props 및 FAC 적용 방식 |
|---|---|---|---|
| **레이아웃 & 사이드바** | `DeskLayout` + `DeskSidebar` | [DeskLayout.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/desk/src/components/layout/DeskLayout.tsx)<br>[DeskSidebar.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/desk/src/components/layout/DeskSidebar.tsx) | `DeskSidebar`에 이미 `시설예약` → `/booking` 메뉴가 존재함. 타임라인 가로 공간 확보를 위해 `DeskLayout`의 `isFullBleed` 조건에 `pathname?.startsWith('/booking')` 추가 |
| **선택 드롭다운** | `SelectDropdown` | [SelectDropdown.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/desk/src/components/common/SelectDropdown.tsx) | `options`, `value`, `onChange`, `placeholder`, `size`, `fullWidth`, `disabled` — 시설 선택, 시작/종료 시각 선택, 상태 필터, 담당 시설 필터 |
| **토글 스위치** | `ToggleSwitch` | [ToggleSwitch.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/desk/src/components/common/ToggleSwitch.tsx) | `checked`, `onChange`, `label`, `size`, `color="primary"` — 반복 예약 활성화(`allowRecurring`), 내 예약 `upcomingOnly` 필터 |
| **날짜 선택기** | `DatePicker` | [DatePicker.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/desk/src/components/common/DatePicker.tsx) | `value`, `onChange`, `minDate`, `maxDate`, `size="sm"`, `allowClear` — 타임라인 기준일 이동, 예약 신청일 선택, 내 예약 기간 필터 |
| **모달 프레임 (Desk 공용)** | Console `ConsoleModal` 패턴 차용 (`DeskModal`) | [ConsoleModal.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/console/src/components/common/ConsoleModal.tsx) (패턴 참고) | Desk 내 예약 신청 모달, 승인/반려/취소 사유 모달에 동일한 헤더(`#f5f5f7`), Esc 닫기, 푸터 규격 적용 |
| **첨부/이미지 패턴 (향후 확장)** | `AttachmentUploader` | [AttachmentUploader.tsx](file:///c:/Work/workspace/lineedge/LEMail/apps/desk/src/components/board/AttachmentUploader.tsx) | 현재 `FAC-1`/`FAC-2` 스펙상 예약 신청에는 첨부파일이 없고 시설 마스터에 `imageUrl`만 존재함. 향후 시설 안내 이미지 업로드 UI 확장 시 `fileToBase64` 및 드래그&드롭/용량 검증 UX 패턴 재사용 |

---

## 3. Console `/facilities` 화면 설계

### 3.1 전체 레이아웃 및 탭 구성

`apps/console/src/app/(console)/facilities/page.tsx`는 상단 `PageHeader`, 3단 탭 네비게이션, 탭별 컨텐츠 영역으로 구성됩니다.

```text
+-----------------------------------------------------------------------------------+
| [Building2] 시설·자원 관리                                  [새로고침] [+ 시설 등록] |
| 사내 회의실·공용차량·장비 그룹, 승인 정책, 담당자 및 전체 예약을 관리합니다.             |
+-----------------------------------------------------------------------------------+
| [ 시설 그룹 관리 ]   [ 시설 관리 (12) ]   [ 전체 예약 현황 (대기 3) ]                  |
+-----------------------------------------------------------------------------------+
|                                                                                   |
|  (선택된 탭의 필터 바 + 테이블 / 카드 컨텐츠)                                          |
|                                                                                   |
+-----------------------------------------------------------------------------------+
```

- **탭 1 (`groups`)**: 시설 그룹 관리 — `GET /api/admin/facility-groups`
- **탭 2 (`facilities`)**: 시설 관리 — `GET /api/admin/facilities` (기본 활성 탭 또는 URL 쿼리 `?tab=facilities` 연동)
- **탭 3 (`bookings`)**: 전체 예약 현황 — `GET /api/admin/facility-bookings` (헤더 배지에 `PENDING` 대기 건수 표시 권장)

---

### 3.2 탭 1: 시설 그룹 관리 (`groups`)

- **상단 바**: 우측 `+ 그룹 등록` 버튼 (`bg-[#0071e3] text-white`), `includeInactive` 토글(`ToggleSwitch`, 기본 `true`)
- **목록 테이블 컬럼**:
  1. **정렬 (`sortOrder`)**: 위/아래 화살표 버튼 (`ArrowUp` / `ArrowDown`)으로 순서 변경 후 `PUT /api/admin/facility-groups/reorder` 즉시 호출
  2. **그룹명 & 색상/아이콘**: `color` 원형 도트 + 아이콘 + `name` + `description` 요약
  3. **소속 시설 수**: `facilityCount` 배지 (클릭 시 `facilities` 탭으로 해당 `groupId` 필터링하여 이동)
  4. **활성 상태 (`isActive`)**: 인라인 `ToggleSwitch` (`PATCH /api/admin/facility-groups/{id}`)
  5. **관리 액션**: 수정(`Pencil`), 삭제(`Trash2`)
- **그룹 등록/수정 모달 (`ConsoleModal`, `maxWidthClass="max-w-lg"`)**:
  - 필드: `name` (필수, 1~100자), `description` (선택), `icon` (프리셋 아이콘 셀렉터), `color` (`ColorPickerPopover`), `isActive` (`ToggleSwitch`)
  - 에러 처리: 동일 테넌트 내 중복 이름 시 `409 Conflict` 메시지를 모달 상단 인라인 배너로 표시
- **삭제 확인 모달**:
  - 안내 문구: *"그룹을 삭제하면 소속된 시설들은 삭제되지 않고 '미분류' 상태로 전환됩니다. 계속하시겠습니까?"* (`ON DELETE SET NULL` 정책 반영)

---

### 3.3 탭 2: 시설 관리 (`facilities`)

- **필터 및 유틸리티 바**:
  - 좌측: 그룹 필터(`SelectDropdown`, 전체 + `facilityGroups`), 상태 필터(`SelectDropdown`: 전체 / `ACTIVE` 운영중 / `MAINTENANCE` 점검중 / `INACTIVE` 비활성), 승인 정책 필터(`SelectDropdown`: 전체 / `INSTANT` 즉시확정 / `APPROVAL` 승인필요), `SearchInput` (`"시설명, 코드, 위치 검색..."`)
  - 우측: `TableUtilityButtons` (`onCopy`, `onExcel`, `onPrint`)
- **목록 테이블 컬럼**:
  1. **시설 정보**: 썸네일(`imageUrl` 없으면 그룹 색상 아이콘 박스), `name`, `code`(모노스페이스 배지), `location`
  2. **그룹**: 소속 그룹명 칩 (미분류 시 `미분류`)
  3. **수용/운영시간**: `{capacity}명`, `{operatingStartTime}~{operatingEndTime}` (미설정 시 `24시간`)
  4. **상태 (`status`)**:
     - `ACTIVE`: 에메랄드 배지 (`운영중`)
     - `MAINTENANCE`: 앰버 배지 (`점검중`)
     - `INACTIVE`: 슬레이트 배지 (`비활성`)
  5. **승인 정책 (`approvalPolicy`)**:
     - `INSTANT`: 스카이 배지 (`즉시 확정`)
     - `APPROVAL`: 인디고 배지 (`승인 필요`) + `담당자 {managerCount}명` (0명 이상 보장)
  6. **관리 액션**: 수정(`ConsoleModal` 오픈), 빠른 상태 전환 드롭다운/버튼, 삭제(`DELETE /api/admin/facilities/{id}` — 활성/미래 예약 존재 시 `409 Conflict` 안내 토스트 + `INACTIVE` 전환 유도)

#### 시설 등록·수정 모달 (`ConsoleModal`, `maxWidthClass="max-w-2xl"`)
모달 본문을 3개 섹션으로 구분하여 스크롤 가독성을 확보합니다.

1. **기본 정보 섹션**:
   - `groupId` (`SelectDropdown`), `name` (필수), `code` (선택, 영문/숫자 코드), `location`, `capacity` (숫자), `status` (`SelectDropdown`: `ACTIVE` / `MAINTENANCE` / `INACTIVE`), `amenities` (태그 칩 입력 예: `프로젝터`, `화이트보드`, `화상회의`), `imageUrl`, `description`
2. **예약 및 승인 정책 섹션**:
   - `approvalPolicy` 세그먼트 카드 2종 선택:
     - `INSTANT` (즉시 확정): *"충돌이 없으면 신청 즉시 예약이 확정됩니다."*
     - `APPROVAL` (담당자 승인): *"신청 시 '승인 대기' 상태가 되며, 지정된 담당자 또는 관리자의 승인이 필요합니다."*
   - `maxAdvanceDays` (일 단위 숫자, 기본 `30`, `0`이면 당일만)
   - `maxDurationMinutes` (분 단위 숫자, 기본 `240`, `0`이면 무제한)
   - `operatingStartTime` / `operatingEndTime` (`SelectDropdown` 30분 단위 `00:00`~`23:30` 또는 비움, 둘 다 입력 시 `start < end` 검증)
   - `allowRecurring` (`ToggleSwitch` — *"정기 회의 등 반복 예약 신청 허용"*)
3. **담당자 지정 섹션 (`FacilityManagerPicker`) — `APPROVAL` 선택 시 필수 강조**:
   - **UI 패턴 (`BoardPermissionPanel` + `DepartmentTreeSelect` 재사용)**:
     - 상단 컨트롤 바: `DepartmentTreeSelect` (`allowAllOption={true}`, 선택한 부서 소속 사용자만 필터링) + `SearchInput` (`"이름, 이메일, 부서명으로 담당자 검색..."`)
     - 검색어 입력 또는 부서 선택 시 하단 후보 드롭다운(최대 8건) 노출 → `+ 추가` 클릭 시 선택된 담당자 목록에 즉시 추가
     - 선택된 담당자 리스트: 각 행에 사용자명, 이메일, 부서명, **알림 수신 토글(`ToggleSwitch`, `receiveNotifications`)**, 제거 버튼(`Trash2`) 배치
   - **`APPROVAL` 1명 이상 필수 검증 UX**:
     - `approvalPolicy === 'APPROVAL'`이고 `managers.length === 0`인 경우:
       1. 담당자 섹션 상단에 **필수 경고 배너** (`bg-amber-50 border border-amber-200 text-amber-800`) 고정 노출: *"승인 필요(APPROVAL) 정책을 사용하려면 최소 1명 이상의 시설 담당자를 지정해야 합니다."*
       2. 모달 푸터의 `[저장]` 버튼 클릭 시 클라이언트 선검증으로 API 호출을 막고, 담당자 검색 입력창으로 포커스 및 스크롤 이동 (`errors.managers` 표시)
       3. 수정 모드에서 기존 `INSTANT` 시설을 `APPROVAL`로 변경할 때도 동일하게 1명 이상 여부를 검사하며, 저장 시 `PATCH /api/admin/facilities/{id}`와 `PUT /api/admin/facilities/{id}/managers` 순서를 고려해 **담당자 저장이 먼저 성공하거나(`POST` 시 동시 전달, `PATCH` 시 담당자 먼저 `PUT` 후 정책 `PATCH`)** API `400 Bad Request`가 발생하지 않도록 호출 순서를 제어합니다.

---

### 3.4 탭 3: 전체 예약 현황 (`bookings`)

- **필터 바**:
  - 시설 그룹(`SelectDropdown`), 시설(`SelectDropdown`), 예약 상태(`SelectDropdown`: 전체 / `PENDING` / `APPROVED` / `REJECTED` / `CANCELLED`), 기간(`DatePicker` 시작일~종료일), 검색(`SearchInput`: 제목, 신청자명), `TableUtilityButtons`
- **예약 목록 테이블 컬럼**:
  1. **예약 일시**: `YYYY-MM-DD HH:mm ~ HH:mm` (반복 예약 시 `Repeat` 아이콘 배지)
  2. **시설 / 그룹**: 시설명 + 위치
  3. **예약 제목 / 신청자**: `title`, `requesterName` (`requesterDepartment`)
  4. **상태 배지**:
     - `APPROVED`: `bg-emerald-50 text-emerald-700 border-emerald-200` (`확정`)
     - `PENDING`: `bg-amber-50 text-amber-700 border-amber-200` (`승인 대기`)
     - `REJECTED`: `bg-rose-50 text-rose-700 border-rose-200` (`반려`)
     - `CANCELLED`: `bg-slate-100 text-slate-600 border-slate-200` (`취소됨`)
  5. **관리자 액션**:
     - `PENDING` 상태: `[승인]` / `[반려]` / `[직권 취소]`
     - `APPROVED` 상태: `[직권 취소]` (시간 경과 여부와 무관하게 가능)
     - 공통: `[상세/이력]` (클릭 시 우측 Drawer 또는 `ConsoleModal`로 `FacilityBookingDetailDto` 및 `histories` 감사 로그 표시)
- **관리자 직권 취소 모달 (`ConsoleModal`, `maxWidthClass="max-w-lg"`)**:
  - 헤더 아이콘: `AlertTriangle` (`bg-rose-50 text-rose-600`)
  - 대상 요약 박스: 시설명, 예약 제목, 신청자, 예약 일시
  - 경고 안내: *"관리자 직권 취소는 시작 시간이 지난 예약에도 즉시 적용되며, 감사 이력(`ADMIN`)과 신청자 알림에 사유가 기록됩니다."*
  - `cancelReason` Textarea: **필수 입력 (`1..500`자, 공백만 입력 불가)**, 실시간 글자 수 카운터 (`0 / 500`), 미입력/공백 시 `[직권 취소 확정]` 버튼 비활성 또는 인라인 에러 표시 → `POST /api/admin/facility-bookings/{id}/cancel`
- **관리자 반려 모달**: 동일한 구조로 `rejectReason` (`1..500`자 필수) 입력 후 `POST /api/admin/facility-bookings/{id}/reject` 호출.

---

## 4. Desk `/booking` 화면 설계

### 4.1 상단 헤더 및 탭 네비게이션

`apps/desk/src/app/booking/page.tsx`는 `DeskLayout` 내부 풀-블리드(`flex-1 relative min-h-0 overflow-hidden flex flex-col bg-white`)로 동작하여 타임라인의 가로/세로 공간을 최대한 확보합니다.

```text
+-----------------------------------------------------------------------------------+
| [CalendarCheck2] 회의실·시설 예약                                                  |
| [ 예약 현황 & 신청 ]   [ 내 예약 (2) ]   [ 승인 대기 목록 (3) ★담당자 ]               |
+-----------------------------------------------------------------------------------+
| (좌측: 시설 그룹 트리/필터, w-64) | (우측: 일간/주간 리소스 타임라인 & 툴바)           |
+-----------------------------------------------------------------------------------+
```

- **탭 구성**:
  1. `timeline` (**예약 현황 & 신청**): 기본 탭
  2. `my-bookings` (**내 예약**): 내 예약 목록 및 상세/이력/본인 취소
  3. `pending-approvals` (**승인 대기 목록**): `GET /api/desk/facilities?onlyManageable=true` 결과가 1건 이상인 시설 담당자에게만 노출 (대기 건수 배지 표시)

---

### 4.2 탭 1: 예약 현황 & 신청 (`timeline`)

#### A. 좌측 시설 그룹 트리 & 필터 패널 (`w-64 shrink-0 border-r border-black/[0.08] bg-[#f5f5f7]/60`)
- **모바일 대응**: `< lg` 뷰포트에서는 상단 `[그룹/시설 필터]` 버튼으로 슬라이드 Drawer 또는 접이식 패널로 전환
- **구성 요소**:
  1. **시설 검색**: `SearchInput` 스타일의 컴팩트 검색창 (`"시설명, 위치 검색..."`)
  2. **예약 가능 시설만 보기**: `ToggleSwitch` (`size="sm"`, `status === 'ACTIVE'`만 필터링, 기본 `false`로 `MAINTENANCE`도 상태 확인 가능)
  3. **그룹 트리 목록**:
     - `전체 시설 ({total})`
     - 각 `FacilityGroupDto` 항목: 그룹 색상 도트 + 그룹명 + 소속 시설 수. 클릭 시 해당 그룹의 `groupId`로 타임라인 API(`GET /api/desk/facility-bookings/timeline`) 필터링 및 우측 타임라인 즉시 갱신.
     - 그룹 확장 시 하위 시설 빠른 점프 목록 표시 (클릭 시 특정 `facilityId` 하이라이트 또는 스크롤 이동)

#### B. 우측 일간/주간 리소스 타임라인
- **타임라인 상단 툴바**:
  - 좌측: `<` `[오늘]` `>` 날짜 이동 버튼 + `DatePicker` (`value={selectedDate}`)
  - 중앙: **뷰 전환 세그먼트**: `[ 일간 (Day) ]` | `[ 주간 (Week) ]`
  - 우측: **상태 범례 (Legend)** + `[+ 예약 신청]` 수동 버튼
- **타임라인 그리드 구조**:
  - **좌측 고정 리소스 열 (`w-48 ~ w-56`, `sticky left-0 bg-white z-10`)**:
    - 시설명(`name`), 위치/수용인원(`location` · `{capacity}명`), 정책 배지(`즉시확정` / `승인필요`), `MAINTENANCE` 상태 시 `점검중` 앰버/슬레이트 배지
    - 시설명 클릭 시 시설 상세 정보 팝오버/모달 (`amenities`, `description`, `operatingStartTime~operatingEndTime`, `maxAdvanceDays`, `maxDurationMinutes`, `managers`)
  - **일간(Day) 뷰 시간축**: `08:00 ~ 21:00` (시설별 운영 시간에 따라 조정, 30분 단위 슬롯 26칸, 현재 시각 빨간 세로선 인디케이터 표시)
  - **주간(Week) 뷰 시간축**: 선택 주의 월~일(7일) 열. 각 일자 셀 내부에 해당 일자의 예약 슬롯 블록(`HH:mm~HH:mm 제목`)을 시간순 스택으로 표시하며, 빈 영역 클릭 시 해당 날짜 + 시설로 예약 신청 모달 오픈.

#### C. 4가지 상태별 시각 규격 및 인터랙션

| 상태 | 대상 | 배경 / 테두리 / 배지 스타일 | 인터랙션 |
|---|---|---|---|
| **가능 (Available)** | `facility.status === 'ACTIVE'` & 미점유 & 운영시간 내 & 현재시각 이후 | `bg-white hover:bg-[#0071e3]/[0.06] cursor-pointer` (과거 시간/운영시간 외는 `bg-[#f5f5f7] cursor-not-allowed`) | **단일 클릭**: 해당 30분/1시간 블록으로 예약 모달 오픈<br>**드래그 선택**: `mousedown` → `mousemove`로 연속 슬롯 선택 시 파란 반투명 프리뷰(`bg-[#0071e3]/20 border border-[#0071e3]`)와 선택 시간 범위 툴팁(`10:00 ~ 12:00 (2시간)`) 표시 후 `mouseup` 시 예약 모달 오픈 |
| **확정 (`APPROVED`)** | `slot.status === 'APPROVED'` | 기본: `bg-[#0071e3]/12 border-l-3 border-[#0071e3] text-[#1d1d1f]`<br>내 예약(`isMine`): `bg-[#0071e3] text-white shadow-xs` + `내 예약` 배지 | 클릭 시 예약 요약/상세 Drawer 오픈 (타인 예약은 제목·신청자·시간만 조회, 본인/담당자는 취소 가능) |
| **대기 (`PENDING`)** | `slot.status === 'PENDING'` | `bg-amber-50 border border-dashed border-amber-400 text-amber-900` + `승인대기` 배지 | 클릭 시 상세 Drawer 오픈 (본인은 취소, 담당자는 즉시 승인/반려/취소 가능) |
| **점검중 (`MAINTENANCE`)** | `facility.status === 'MAINTENANCE'` | 행 전체: `bg-slate-100/80 text-[#86868b] cursor-not-allowed` + 행 헤더 `점검중` 배지 | 클릭·드래그 완전 차단. 호버 시 툴팁 `"점검 중인 시설은 예약할 수 없습니다."` 표시 |

#### D. 빈 시간대 클릭/드래그 → 예약 신청 모달 플로우
1. **프리필(Pre-fill)**: 타임라인에서 선택한 `facilityId`, `date`, `startTime`, `endTime`이 모달에 자동 채워집니다.
2. **시설 정책 요약 배너**: 모달 상단에 선택한 시설의 정책(`INSTANT` 즉시 확정 vs `APPROVAL` 담당자 승인 후 확정), 운영 시간, 최대 사전 예약일(`maxAdvanceDays`), 최대 이용 시간(`maxDurationMinutes`)을 표시합니다.
3. **입력 필드**:
   - 시설(`SelectDropdown`, 변경 가능)
   - 날짜(`DatePicker`, `minDate=today`, `maxDate=today + maxAdvanceDays`)
   - 시작 시각 / 종료 시각 (`SelectDropdown` 30분 단위, `endTime > startTime` 및 `maxDurationMinutes` 실시간 검증)
   - 예약 제목 (`title`, 필수, 최대 200자)
   - 사용 목적 (`purpose`, 선택), 참석 인원 (`attendeeCount`, `capacity` 초과 시 안내 경고)
   - 반복 예약 (`allowRecurring === true`인 시설에서만 `ToggleSwitch` 활성화 및 반복 규칙 선택 UI 노출; `false`면 비노출 또는 비활성 안내)
4. **제출 및 충돌 처리**:
   - `POST /api/desk/facility-bookings` 호출
   - 성공(`201 Created`): `INSTANT`는 *"예약이 즉시 확정되었습니다."* 토스트, `APPROVAL`은 *"예약 신청이 접수되었습니다. 담당자 승인 후 확정됩니다."* 토스트 후 타임라인 재조회
   - 실패(`409 Conflict`): 모달 내 에러 배너(*"선택한 시간대에 방금 다른 예약이 등록되었습니다. 다른 시간대를 선택해 주세요."*) 표시 및 백그라운드 타임라인 자동 갱신

---

### 4.3 탭 2: 내 예약 (`my-bookings`) & 상세/이력 Drawer

- **상단 필터 바**:
  - 상태 필터(`SelectDropdown`: 전체 / `PENDING` / `APPROVED` / `REJECTED` / `CANCELLED`)
  - 다가오는 예약만 보기(`ToggleSwitch`: `upcomingOnly`, 기본 `true`)
  - 기간 필터(`DatePicker`: `startFrom` ~ `endTo`)
- **목록 표시**:
  - 카드 또는 테이블 행: 상태 배지, 예약 일시, 시설명/위치, 예약 제목, 반복 예약 여부, 반려/취소 사유(존재 시 인라인 요약)
  - 우측 액션: `[상세/이력]`, `[예약 취소]`
- **예약 상세 & 이력 Drawer (우측 슬라이드 패널)**:
  - `GET /api/desk/facility-bookings/{id}` + `GET /api/desk/facility-bookings/{id}/histories` 연동
  - **상세 정보 영역**: 시설 정보, 일시, 제목, 목적, 참석 인원, 현재 상태 배지, 승인자/반려자/취소자 및 사유(`rejectReason` / `cancelReason`)
  - **감사 이력 타임라인 (`histories`)**: `CREATED` → `APPROVED` / `REJECTED` / `CANCELLED` 순으로 행위자(`actorName`), 역할(`REQUESTER` / `FACILITY_MANAGER` / `ADMIN`), 시각, 사유(`reason`)를 세로 타임라인으로 표시
- **본인 취소 UX 및 제약**:
  - 취소 가능 조건: `status === 'PENDING'` 또는 (`status === 'APPROVED'` && `startAt > NOW()`)
  - 이미 시작된 `APPROVED` 예약: `[예약 취소]` 버튼 비활성화(`disabled`) + 툴팁(*"이미 시작된 확정 예약은 시설 담당자 또는 관리자만 취소할 수 있습니다."*)
  - 취소 클릭 시 **취소 사유 모달** 오픈 → `cancelReason` (`1..500`자 필수, 공백 불가) 입력 후 `POST /api/desk/facility-bookings/{id}/cancel` 호출

---

### 4.4 탭 3: 담당자 전용 '승인 대기 목록' (`pending-approvals`)

- **노출 조건**: 사용자가 1개 이상 시설의 담당자(`facility_managers`)인 경우에만 탭 표시
- **필터 바**: 담당 시설 필터(`SelectDropdown`: 전체 담당 시설 + `onlyManageable=true` 시설 목록)
- **목록 (`GET /api/desk/facility-bookings/pending-approvals`)**:
  - 각 대기 건에 대해 시설명, 예약 일시, 신청자(이름/부서), 예약 제목, 사용 목적, 참석 인원, 신청 시각 표시
  - 행 클릭 시 **예약 상세 & 이력 Drawer** 오픈
  - 빠른 액션 버튼:
    1. **`[승인]` → 승인 확인 모달**:
       - 대상 예약 요약 + 선택 메모(`ApproveFacilityBookingRequest.note`) 입력
       - `[승인 확정]` 클릭 시 `POST /api/desk/facility-bookings/{id}/approve` 호출
       - **동시성 충돌 처리**: 승인 시점 재검증에서 `409 Conflict` 반환 시 모달 내 경고 배너(*"해당 시간대에 이미 확정된 다른 예약과 시간이 겹쳐 승인할 수 없습니다."*) 표시 및 목록 새로고침 유도
    2. **`[반려]` → 반려 사유 모달**:
       - `rejectReason` Textarea (**1~500자 필수, 공백만 입력 불가**), 글자 수 카운터
       - `[반려 확정]` 클릭 시 `POST /api/desk/facility-bookings/{id}/reject` 호출
    3. **`[취소]` (상세 Drawer 내)**: 담당자 권한으로 `PENDING`/`APPROVED` 예약 취소 시에도 동일하게 `cancelReason` 필수 모달 호출

---

## 5. 상태·검증·에러 처리 UX 매트릭스

| 시나리오 | 클라이언트 사전 검증 UX | 서버 응답 (`FAC-2`) | 사용자 피드백 UX |
|---|---|---|---|
| `APPROVAL` 시설인데 담당자 0명 | 모달 내 경고 배너 + 저장 시 포커스 이동 | `400 Bad Request` | *"승인 필요 정책은 최소 1명의 담당자가 필요합니다."* |
| `cancelReason` / `rejectReason` 미입력·공백 | 모달 확인 버튼 비활성 또는 인라인 에러 | `400 Bad Request` | *"사유를 1자 이상 500자 이내로 입력해 주세요."* |
| `MAINTENANCE` 시설 예약 시도 | 타임라인 슬롯 클릭/드래그 차단 + 배지 | `400 Bad Request` | *"점검 중인 시설은 예약할 수 없습니다."* |
| 과거 시간 / 정책(`maxAdvanceDays`, `maxDurationMinutes`, 운영시간) 초과 | `DatePicker` `minDate`/`maxDate` 제한 + 시간 선택 시 실시간 인라인 경고 | `400 Bad Request` | 서버 `message`를 모달 상단 에러 배너로 표시 |
| 동시 예약 / 승인 시 시간 중복 | 타임라인 최신 상태 표시 | `409 Conflict` | *"선택한 시간대에 이미 예약이 존재합니다."* + 타임라인/목록 자동 재조회 |
| 이미 시작된 `APPROVED` 예약 본인 취소 시도 | 버튼 비활성화 + 사유 툴팁 | `403 Forbidden` | *"이미 시작된 예약은 담당자 또는 관리자만 취소할 수 있습니다."* |
| 타인 예약 상세 조회 / 비담당자 승인 시도 | UI 비노출(본인/담당자만 액션 노출) | `403 Forbidden` | 접근 권한 없음 토스트 및 목록 복귀 |
