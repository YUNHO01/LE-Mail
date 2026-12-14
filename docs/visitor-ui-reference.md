# LEMail 방문관리 서비스 UI 레퍼런스 및 토큰 가이드 (`VIS-1`)

> **핵심 원칙**: 방문관리 서비스(`apps/console` & `apps/desk`)의 모든 화면은 새로운 디자인 시스템을 임의로 생성하지 않고, 기존 Console·Desk에서 사용 중인 레이아웃, CSS 토큰, 공통 컴포넌트, 도메인 패턴을 100% 그대로 재사용합니다.

---

## 1. 디자인 토큰 (CSS Variables & Tailwind 규격)

| 항목 | Console (`apps/console/src/app/globals.css`) | Desk (`apps/desk/src/app/globals.css`) | 용도 |
|---|---|---|---|
| 배경색 (`--background`) | `#f5f5f7` | `#f5f5f7` | 앱 전체 배경, 모달 헤더 배경 |
| 기본 텍스트 (`--foreground`) | `#1d1d1f` | `#1d1d1f` | 제목, 본문, 활성 텍스트 |
| 보조 텍스트 | `#6e6e73`, `#86868b` | `#6e6e73`, `#86868b` | 부제목, 비활성 아이콘, 캡션 |
| 브랜드 포인트 (`--icloud-blue`) | `#0071e3` (hover: `#0077ed`) | `#0071e3` | 주요 CTA 버튼, 활성 메뉴, 포커스 링 |
| 보더 / 구분선 | `border-black/[0.08]`, `border-black/[0.06]` | `border-black/[0.08]`, `border-black/[0.06]` | 카드, 사이드바, 헤더, 모달 경계선 |
| 폰트 패밀리 | `-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` | 동일 | 전사 공통 산세리프 시스템 폰트 |
| 카드 라운드 | `rounded-xl` / `rounded-2xl` | `rounded-xl` / `rounded-2xl` | 컨테이너 카드(`rounded-xl`), 모달(`rounded-2xl`) |

### Console 전용 유틸리티 클래스 (`apps/console/src/app/globals.css`)
- **버튼**: `.btn`, `.btn-lg`, `.btn-sm`, `.btn-xs` + `.btn-primary` (`#0071e3`), `.btn-secondary` (`#ffffff`, `#cbd5e1` border), `.btn-danger` (`#ef4444`), `.btn-success` (`#10b981`)
- **입력 폼**: `.form-input`, `.form-textarea`, `.form-select` (`border: 1px solid #cbd5e1`, `border-radius: 0.5rem`, `font-size: 0.875rem`)

---

## 2. 레이아웃 및 네비게이션 레퍼런스

| 앱 | 참조 파일 경로 | 방문관리 적용 규칙 |
|---|---|---|
| **Console 레이아웃** | `apps/console/src/components/layout/ConsoleLayout.tsx`<br>`apps/console/src/components/layout/ConsoleSidebar.tsx`<br>`apps/console/src/components/layout/ConsoleHeader.tsx` | `AdminUser` 인증 가드 유지, `<main>` 스크롤 영역 내 `PageHeader` + 카드/탭 배치 |
| **Console 메뉴 설정** | `apps/console/src/config/navigation.ts` | `CONSOLE_NAV_GROUPS`의 `collaboration` 그룹(`boards`, `facilities` 하단)에 `/visitors` (`방문관리`, `UserCheck` 아이콘) 추가 |
| **Desk 레이아웃** | `apps/desk/src/components/layout/DeskLayout.tsx`<br>`apps/desk/src/components/layout/DeskHeader.tsx` | `isFullBleed`에 `pathname?.startsWith('/visitor')` 추가. 외부 방문객 토큰 URL(`/visitor/pass/*`)은 `/login`과 동일하게 비로그인 렌더링 허용 |
| **Desk 사이드바** | `apps/desk/src/components/layout/DeskSidebar.tsx` | 기존 4번 `방문관리` 그룹(`/visitor`) 확장: `방문 일정`(`/visitor`), `승인 대기`(`/visitor/approvals` + 대기 배지), `안내데스크`(`/visitor/reception`, 리셉션 권한자 노출) |

---

## 3. 공통 UI 컴포넌트 매핑표

### A. Console (`apps/console/src/components/common/`)

| UI 요소 | 참조 파일 경로 | Props / 스타일 규격 |
|---|---|---|
| 페이지 헤더 | `apps/console/src/components/common/PageHeader.tsx` | `title` (`text-2xl font-bold text-[#1d1d1f]`), `subtitle` (`text-sm text-[#6e6e73]`), `icon`, `badge`, `action` |
| 모달 | `apps/console/src/components/common/ConsoleModal.tsx` | `open`, `onClose`, `title`, `subtitle`, `icon`, `iconBgClassName`, `footer`, `maxWidthClass` (`rounded-2xl`, `bg-[#f5f5f7]` 헤더, ESC 닫기) |
| 검색 입력 | `apps/console/src/components/common/SearchInput.tsx` | 출입 대장/블랙리스트 키워드 검색 바 |
| 드롭다운 | `apps/console/src/components/common/SelectDropdown.tsx` | 상태, 사업장, 승인 정책, 보유 기간 선택 |
| 날짜 선택 | `apps/console/src/components/common/DatePicker.tsx` | 출입 대장 기간 필터 (`시작일` / `종료일`) |
| 토글 스위치 | `apps/console/src/components/common/ToggleSwitch.tsx` | 사업장/구역 사용 여부, 차량/반입물품 신고 필수 여부, 약관 활성화 |
| 테이블 유틸리티 | `apps/console/src/components/common/TableUtilityButtons.tsx` | 새로고침, 엑셀/CSV 내보내기 버튼 영역 |
| 엑셀 내보내기 | `apps/console/src/lib/excel.ts` | `exportTableToExcel({ filename, sheetName, headers, rows })` (`exceljs` 기반) |

### B. Desk (`apps/desk/src/components/common/` & `booking/`)

| UI 요소 | 참조 파일 경로 | 적용 대상 |
|---|---|---|
| 드롭다운 / 날짜 / 토글 | `apps/desk/src/components/common/SelectDropdown.tsx`<br>`apps/desk/src/components/common/DatePicker.tsx`<br>`apps/desk/src/components/common/ToggleSwitch.tsx` | 방문 초청 폼, 리셉션 필터, 일정 선택 |
| 에디터 | `apps/desk/src/components/common/QuillEditor.tsx` | 필요 시 방문 안내/메모 입력 |
| 상세 드로어 패턴 | `apps/desk/src/components/booking/BookingDetailDrawer.tsx` | `VisitorDetailDrawer` (우측 슬라이드 드로어, 상태 배지, 감사 이력 타임라인) |
| 사유 필수 모달 패턴 | `apps/desk/src/components/booking/CancelReasonModal.tsx` | `VisitorCancelReasonModal` (`reject` / `cancel` 모드, 사유 미입력 제출 차단) |
| 승인 대기 큐 패턴 | `apps/desk/src/components/booking/ApprovalQueueTab.tsx` | `VisitorApprovalQueueTab` (페이지네이션 `PAGE_SIZE = 15`, 원클릭 승인/반려) |
| 내 목록 / 생성 모달 | `apps/desk/src/components/booking/MyBookingsTab.tsx`<br>`apps/desk/src/components/booking/BookingCreateModal.tsx` | `MyVisitorsTab`, `VisitorInviteModal` |

---

## 4. 상태 배지 컬러 매핑 규약

`BookingDetailDrawer.tsx` 및 `facilities/page.tsx`의 배지 스타일(`border-{color}-200 bg-{color}-50 text-{color}-700`)을 그대로 따릅니다.

| 상태 (`VisitorStatus`) | 표시 라벨 | Tailwind 클래스 |
|---|---|---|
| `REQUESTED` | 승인 대기 | `border-amber-200 bg-amber-50 text-amber-800` |
| `APPROVED` | 방문 확정 | `border-emerald-200 bg-emerald-50 text-emerald-700` |
| `CHECKED_IN` | 입실 중 | `border-sky-200 bg-sky-50 text-sky-700` |
| `CHECKED_OUT` | 퇴실 완료 | `border-slate-200 bg-slate-100 text-slate-700` |
| `REJECTED` | 반려 | `border-rose-200 bg-rose-50 text-rose-700` |
| `CANCELLED` | 취소됨 | `border-slate-200 bg-slate-100 text-slate-600` |
| `NO_SHOW` | 미방문 | `border-orange-200 bg-orange-50 text-orange-700` |

---

## 5. 신규 임의 스타일 생성 금지 체크리스트

- [ ] Console 모든 화면은 `PageHeader`, `ConsoleModal`, `SelectDropdown`, `SearchInput`, `DatePicker`, `ToggleSwitch`를 import하여 사용했는가?
- [ ] Desk 모든 화면은 `#f5f5f7` / `#1d1d1f` / `#0071e3` 및 `border-black/[0.08]` 토큰을 사용했는가?
- [ ] 토스트 배너는 `booking/page.tsx`와 동일한 `{ type: 'success' | 'error'; message: string }` 패턴을 사용했는가?
- [ ] 반려/취소 시 `CancelReasonModal` 패턴처럼 사유 미입력 상태를 프론트엔드에서도 1차 차단하는가?
- [ ] 외부 링크(`/visitor/pass/[token]`)는 `login/page.tsx`와 동일한 중앙 카드 레이아웃(`bg-[#f5f5f7]`, `bg-white rounded-2xl border border-black/[0.08]`)을 사용하는가?
