# LEMail 시설·자원 예약(FAC) Console/Desk REST API 명세 및 공유 DTO 계약서

> **연관 프로젝트**: LEMail Desk `FAC` — 시설·자원 예약 (`FAC-2`)  
> **선행 문서**: [facilities-erd-state-machine.md](file:///c:/Work/workspace/lineedge/LEMail/docs/facilities-erd-state-machine.md) (`FAC-1`)  
> **적용 대상**: `apps/api` (Rust / Axum / `utoipa`), `packages/shared-types` (`@lemail/shared-types`), `apps/console`, `apps/web`, `apps/mobile`  
> **범위 안내**: 본 문서는 REST API 및 공유 DTO 계약 설계서입니다. 실제 `packages/shared-types/index.ts` 코드 반영 및 빌드는 `FAC-4` 태스크에서 수행합니다.

---

## 1. 공통 API 규약 및 컨벤션

### 1.1 베이스 경로 및 라우팅 구조
`apps/api`의 `src/routes/mod.rs` 라우터는 `/api` 프리픽스 하위에 마운트됩니다.

| 구분 | 라우트 프리픽스 | 인증 Extractor | 접근 권한 |
|---|---|---|---|
| **Console Admin API** | `/api/admin/facility-groups`, `/api/admin/facilities`, `/api/admin/facility-bookings` | `AdminUser` | `SYSTEM_ADMIN`, `TENANT_ADMIN` (또는 `PLATFORM_ADMIN`) |
| **Desk User/Manager API** | `/api/desk/facility-groups`, `/api/desk/facilities`, `/api/desk/facility-bookings` | `AuthUser` | 테넌트 소속 인증 사용자 (`USER`, 시설 담당자 포함) |

### 1.2 직렬화 및 네이밍 컨벤션
- **JSON 키 포맷**: 모든 Rust DTO 구조체는 `#[serde(rename_all = "camelCase")]`를 적용하여 TypeScript와 동일한 `camelCase` JSON을 입출력합니다.
- **날짜/시간 포맷**:
  - 타임스탬프(`startAt`, `endAt`, `createdAt`, `updatedAt`, `approvedAt`, `rejectedAt`, `cancelledAt`): ISO 8601 UTC 문자열 (`YYYY-MM-DDTHH:mm:ss.sssZ`, Rust `DateTime<Utc>` 직렬화).
  - 운영 시간(`operatingStartTime`, `operatingEndTime`): `HH:mm` 24시간 문자열 (예: `"09:00"`, `"18:00"`).
- **DTO 네이밍**:
  - 응답/모델 DTO: `*Dto` (예: `FacilityGroupDto`, `FacilityDto`, `FacilityBookingDto`)
  - 요청 페이로드: `Create*Request`, `Update*Request`, `Set*Request`, `Cancel*Request`, `Reject*Request` 등 `*Request`
  - 페이징 목록 응답: `*ListResponse` (`{ items, total, page, pageSize }`) — 기존 `BoardPostListResponse` 패턴과 동일
- **OpenAPI (`utoipa`) 태그**:
  - `AdminFacility` (`description = "관리자 시설·자원 및 예약 관리"`)
  - `DeskFacility` (`description = "사용자/담당자 시설·자원 조회 및 예약"`)

### 1.3 공통 페이징 쿼리 및 응답 포맷
- **요청 쿼리**:
  - `page`: `1`부터 시작하는 페이지 번호 (기본값 `1`)
  - `pageSize`: 페이지당 항목 수 (기본값 `20`, 최대 `100`)
- **응답 포맷**:
  ```json
  {
    "items": [],
    "total": 42,
    "page": 1,
    "pageSize": 20
  }
  ```

### 1.4 공통 에러 응답 형식 (`apps/api/src/error.rs`)
`AppError`는 아래와 같이 HTTP 상태 코드와 JSON 본문(`ErrorResponse`)을 반환합니다.

```json
{
  "statusCode": 400,
  "message": "취소 사유(cancelReason)는 필수이며 공백일 수 없습니다.",
  "error": "Bad Request"
}
```

| `AppError` Variant | HTTP Status | `error` 필드 값 |
|---|---|---|
| `AppError::BadRequest(msg)` | `400` | `"Bad Request"` |
| `AppError::Unauthorized(msg)` | `401` | `"Unauthorized"` |
| `AppError::Forbidden(msg)` | `403` | `"Forbidden"` |
| `AppError::NotFound(msg)` | `404` | `"Not Found"` |
| `AppError::Conflict(msg)` | `409` | `"Conflict"` |
| `AppError::Internal(msg)` | `500` | `"Internal Server Error"` |

---

## 2. Console Admin API 명세 (`/api/admin/...`)

모든 Admin 엔드포인트는 `AdminUser` 인증이 필수이며, `admin.tenant_id` 기준으로 테넌트 격리가 강제됩니다.

### 2.1 시설 그룹 관리 (`/api/admin/facility-groups`)

| Method | Path | 설명 | Request Body / Query | Response |
|---|---|---|---|---|
| `GET` | `/api/admin/facility-groups` | 시설 그룹 목록 조회 (`sortOrder` 오름차순) | Query: `includeInactive?: boolean` (기본 `true`) | `200 OK`: `FacilityGroupDto[]` |
| `POST` | `/api/admin/facility-groups` | 시설 그룹 생성 | `CreateFacilityGroupRequest` | `201 Created`: `FacilityGroupDto` |
| `PATCH` | `/api/admin/facility-groups/{id}` | 시설 그룹 수정 | `UpdateFacilityGroupRequest` | `200 OK`: `FacilityGroupDto` |
| `PUT` | `/api/admin/facility-groups/reorder` | 시설 그룹 정렬 순서 일괄 변경 | `ReorderFacilityGroupsRequest` | `204 No Content` |
| `DELETE` | `/api/admin/facility-groups/{id}` | 시설 그룹 삭제 | Path: `id` | `204 No Content` |

- **검증 및 동작 규칙**:
  - `POST` / `PATCH`: `name`은 `trim().length` 기준 `1..100`자 필수. 동일 테넌트 내 중복 이름 시 `409 Conflict`.
  - `DELETE`: 그룹 삭제 시 소속 시설(`facilities.group_id`)은 DB FK `ON DELETE SET NULL`에 의해 미분류(`null`)로 전환됩니다. (단, 향후 정책상 소속 시설 존재 시 차단 필요 시 `409` 전환 가능하나 기본은 `SET NULL` 허용).

---

### 2.2 시설 마스터 및 담당자 관리 (`/api/admin/facilities`)

| Method | Path | 설명 | Request Body / Query | Response |
|---|---|---|---|---|
| `GET` | `/api/admin/facilities` | 시설 목록 조회 (페이징 및 필터) | Query: `AdminFacilityListQuery` (`groupId`, `status`, `approvalPolicy`, `search`, `page`, `pageSize`) | `200 OK`: `FacilityListResponse` |
| `POST` | `/api/admin/facilities` | 시설 등록 (담당자 목록 동시 지정 가능) | `CreateFacilityRequest` | `201 Created`: `FacilityDetailDto` |
| `GET` | `/api/admin/facilities/{id}` | 시설 상세 및 담당자 목록 조회 | Path: `id` | `200 OK`: `FacilityDetailDto` |
| `PATCH` | `/api/admin/facilities/{id}` | 시설 정보·상태·예약 정책 수정 | `UpdateFacilityRequest` | `200 OK`: `FacilityDetailDto` |
| `DELETE` | `/api/admin/facilities/{id}` | 시설 삭제 (활성/미래 예약 없을 때만 허용) | Path: `id` | `204 No Content` |
| `GET` | `/api/admin/facilities/{id}/managers` | 시설 담당자 목록 조회 | Path: `id` | `200 OK`: `FacilityManagerDto[]` |
| `PUT` | `/api/admin/facilities/{id}/managers` | 시설 담당자 일괄 교체 | `SetFacilityManagersRequest` | `200 OK`: `FacilityManagerDto[]` |

- **핵심 검증 규칙**:
  1. **`APPROVAL` 정책 시 담당자 0명 금지 (`400 Bad Request`)**:
     - `POST /api/admin/facilities`: `approvalPolicy == 'APPROVAL'`인데 `managers`가 비어 있거나 미전달된 경우 `400 Bad Request`.
     - `PATCH /api/admin/facilities/{id}`: `approvalPolicy`를 `'APPROVAL'`로 변경할 때 현재 등록된 `facility_managers`가 0명인 경우 `400 Bad Request`.
     - `PUT /api/admin/facilities/{id}/managers`: 해당 시설의 `approval_policy == 'APPROVAL'`인데 `managers` 배열이 비어 있는 경우(`0명`) `400 Bad Request`.
  2. **담당자 사용자 유효성**: 지정된 `userId`가 동일 테넌트의 활성(`ACTIVE`) 사용자가 아니면 `400 Bad Request` 또는 `404 Not Found`.
  3. **코드 중복**: 동일 테넌트 내 `code` 중복 시 `409 Conflict`.
  4. **운영 시간**: `operatingStartTime` / `operatingEndTime` 지정 시 둘 다 `HH:mm` 형식이어야 하며 `operatingStartTime < operatingEndTime`이어야 함 (`400 Bad Request`).
  5. **시설 삭제 제약**: 해당 시설에 `PENDING` 또는 `APPROVED` 상태의 예약이 존재하면 `409 Conflict` 반환 (`INACTIVE` 상태 전환 안내).

---

### 2.3 관리자 예약 통합 조회·직권 취소·이력 조회 (`/api/admin/facility-bookings`)

| Method | Path | 설명 | Request Body / Query | Response |
|---|---|---|---|---|
| `GET` | `/api/admin/facility-bookings` | 테넌트 전체 예약 목록 조회 | Query: `AdminFacilityBookingListQuery` (`facilityId`, `groupId`, `status`, `requesterId`, `startFrom`, `endTo`, `search`, `page`, `pageSize`) | `200 OK`: `FacilityBookingListResponse` |
| `GET` | `/api/admin/facility-bookings/{id}` | 예약 상세 조회 (이력 요약 포함) | Path: `id` | `200 OK`: `FacilityBookingDetailDto` |
| `POST` | `/api/admin/facility-bookings/{id}/approve` | 관리자 권한 예약 승인 (`PENDING -> APPROVED`) | Path: `id`, Body: `ApproveFacilityBookingRequest` (선택) | `200 OK`: `FacilityBookingDto` |
| `POST` | `/api/admin/facility-bookings/{id}/reject` | 관리자 권한 예약 반려 (`PENDING -> REJECTED`) | `RejectFacilityBookingRequest` (`rejectReason` 필수) | `200 OK`: `FacilityBookingDto` |
| `POST` | `/api/admin/facility-bookings/{id}/cancel` | **관리자 직권 취소** (`PENDING`/`APPROVED -> CANCELLED`) | `CancelFacilityBookingRequest` (`cancelReason` 필수) | `200 OK`: `FacilityBookingDto` |
| `GET` | `/api/admin/facility-bookings/{id}/histories` | 예약 상태 변경 감사 이력 조회 | Path: `id` | `200 OK`: `FacilityBookingHistoryDto[]` |

- **직권 취소 및 전이 규칙**:
  - 관리자는 시간 경과 여부와 무관하게 `PENDING` 또는 `APPROVED` 상태의 예약을 직권 취소할 수 있습니다.
  - `cancelReason` 누락·공백 시 `400 Bad Request`.
  - 이미 `REJECTED` 또는 `CANCELLED` 상태인 예약에 대해 승인/반려/취소 요청 시 `409 Conflict`.
  - 모든 상태 변경 시 `facility_booking_histories`에 `actorRole = 'ADMIN'`으로 불변 이력이 추가됩니다.

---

## 3. Desk User / Manager API 명세 (`/api/desk/...`)

모든 Desk 엔드포인트는 `AuthUser` 인증이 필수이며, `user.tenant_id` 기준으로 테넌트 격리가 강제됩니다.

### 3.1 시설 그룹 및 시설 조회 (`/api/desk/facility-groups`, `/api/desk/facilities`)

| Method | Path | 설명 | Request Body / Query | Response |
|---|---|---|---|---|
| `GET` | `/api/desk/facility-groups` | 활성 시설 그룹 목록 조회 (`isActive = true`) | 없음 | `200 OK`: `FacilityGroupDto[]` |
| `GET` | `/api/desk/facilities` | 예약 가능한 시설 목록 조회 (`INACTIVE` 제외) | Query: `DeskFacilityListQuery` (`groupId`, `status`, `search`, `onlyManageable`) | `200 OK`: `FacilityDto[]` |
| `GET` | `/api/desk/facilities/{id}` | 시설 상세 정보 및 내 담당자 여부 조회 | Path: `id` | `200 OK`: `FacilityDetailDto` |

- **노출 정책 (`FAC-1` 정합)**:
  - `ACTIVE`: 정상 노출 및 예약 가능.
  - `MAINTENANCE`: 목록/상세에 노출되나(`status: "MAINTENANCE"`), 신규 예약 신청 시 `400 Bad Request`로 차단.
  - `INACTIVE`: 일반 사용자 목록에서 비노출; 단건 조회 시 `404 Not Found` (단, 과거 내 예약에 연결된 시설명 표시는 예약 DTO 내 `facilityName`으로 보존).

---

### 3.2 타임라인 조회 (`/api/desk/facility-bookings/timeline`)

| Method | Path | 설명 | Query | Response |
|---|---|---|---|---|
| `GET` | `/api/desk/facility-bookings/timeline` | 지정 기간·시설/그룹의 예약 타임라인 조회 | `FacilityTimelineQuery` (`startAt`, `endAt`, `facilityId?`, `groupId?`) | `200 OK`: `FacilityTimelineResponse` |

- **쿼리 및 동작 규칙**:
  - `startAt` < `endAt` 필수 (`startAt >= endAt`이면 `400 Bad Request`).
  - 조회 최대 범위는 31일(초과 시 `400 Bad Request`).
  - `INACTIVE`가 아닌 시설 목록(`ACTIVE`, `MAINTENANCE`)과 해당 구간의 점유 예약(`status IN ('APPROVED', 'PENDING')`, `start_at < endAt AND end_at > startAt`)을 시설별로 묶어 반환합니다.
  - 각 타임라인 슬롯(`FacilityTimelineSlotDto`)에는 `bookingId`, `facilityId`, `title`, `requesterId`, `requesterName`, `startAt`, `endAt`, `status`, `isMine`이 포함됩니다.

---

### 3.3 예약 신청 · 내 예약 목록 · 본인 취소 · 상세/이력 조회 (`/api/desk/facility-bookings`)

| Method | Path | 설명 | Request Body / Query | Response |
|---|---|---|---|---|
| `POST` | `/api/desk/facility-bookings` | 시설 예약 신청 (`INSTANT` -> `APPROVED`, `APPROVAL` -> `PENDING`) | `CreateFacilityBookingRequest` | `201 Created`: `CreateFacilityBookingResponse` |
| `GET` | `/api/desk/facility-bookings/my` | 내 예약 목록 조회 | Query: `MyFacilityBookingListQuery` (`status`, `upcomingOnly`, `startFrom`, `endTo`, `page`, `pageSize`) | `200 OK`: `FacilityBookingListResponse` |
| `GET` | `/api/desk/facility-bookings/{id}` | 예약 상세 조회 | Path: `id` | `200 OK`: `FacilityBookingDetailDto` |
| `GET` | `/api/desk/facility-bookings/{id}/histories` | 예약 상태 변경 이력 조회 | Path: `id` | `200 OK`: `FacilityBookingHistoryDto[]` |
| `POST` | `/api/desk/facility-bookings/{id}/cancel` | 예약 취소 (본인 또는 해당 시설 담당자) | `CancelFacilityBookingRequest` (`cancelReason` 필수) | `200 OK`: `FacilityBookingDto` |

- **상세 규칙**:
  - **예약 신청 (`POST /api/desk/facility-bookings`)**:
    1. `startAt >= endAt` ➔ `400 Bad Request`
    2. `startAt <= NOW()` (과거 시간) ➔ `400 Bad Request`
    3. 시설 상태가 `MAINTENANCE` 또는 `INACTIVE` ➔ `400 Bad Request`
    4. `maxAdvanceDays` 초과 / `maxDurationMinutes` 초과 / `operatingStartTime`~`operatingEndTime` 범위 외 ➔ `400 Bad Request`
    5. `allowRecurring == false`인데 `recurrenceRule`이 전달된 경우 ➔ `400 Bad Request`
    6. 부모 `facilities` 행 `FOR UPDATE` 락 획득 후 구간 겹침(`status IN ('APPROVED', 'PENDING')`) 발견 시 ➔ `409 Conflict`
  - **접근 권한 (`GET /{id}`, `GET /{id}/histories`)**:
    - 신청자 본인(`requesterId == user.id`) 또는 해당 시설의 담당자(`facility_managers`)인 경우만 허용. 그 외 사용자는 `403 Forbidden`.
  - **취소 권한 (`POST /{id}/cancel`)**:
    - `cancelReason` 누락·공백(`trim().length == 0` 또는 `> 500`) ➔ `400 Bad Request`.
    - 신청자 본인: `PENDING` 상태는 언제든 취소 가능. `APPROVED` 상태는 `startAt > NOW()`인 경우만 취소 가능(이미 시작된 예약은 `403 Forbidden`).
    - 시설 담당자: 해당 시설의 `PENDING`/`APPROVED` 예약을 시간 제한 없이 취소 가능 (`actorRole = 'FACILITY_MANAGER'`).
    - 신청자도 담당자도 아닌 경우 ➔ `403 Forbidden`.
    - 이미 `REJECTED`/`CANCELLED` 상태인 경우 ➔ `409 Conflict`.

---

### 3.4 담당자 승인 대기 목록 · 승인 · 반려 (`/api/desk/facility-bookings/...`)

| Method | Path | 설명 | Request Body / Query | Response |
|---|---|---|---|---|
| `GET` | `/api/desk/facility-bookings/pending-approvals` | 내가 담당자인 시설의 `PENDING` 승인 대기 목록 | Query: `PendingApprovalListQuery` (`facilityId`, `page`, `pageSize`) | `200 OK`: `FacilityBookingListResponse` |
| `POST` | `/api/desk/facility-bookings/{id}/approve` | 담당자 예약 승인 (`PENDING -> APPROVED`) | Path: `id`, Body: `ApproveFacilityBookingRequest` (선택) | `200 OK`: `FacilityBookingDto` |
| `POST` | `/api/desk/facility-bookings/{id}/reject` | 담당자 예약 반려 (`PENDING -> REJECTED`) | `RejectFacilityBookingRequest` (`rejectReason` 필수) | `200 OK`: `FacilityBookingDto` |

- **상세 규칙**:
  - **담당자 권한 검증**: 요청자가 해당 예약의 `facility_id`에 대해 `facility_managers`에 등록되어 있지 않으면 `403 Forbidden`.
  - **승인 시 동시성·충돌 재검증 (`POST /{id}/approve`)**:
    1. 시설 상태가 `ACTIVE`가 아니면 `400 Bad Request`.
    2. 예약 상태가 `PENDING`이 아니면 `409 Conflict`.
    3. `facilities` 행 `FOR UPDATE` 락 하에 자기 자신(`id != booking.id`)을 제외한 `status = 'APPROVED'`(또는 정책상 `'PENDING'`) 예약과 시간 겹침 재검사. 충돌 시 `409 Conflict`.
    4. 통과 시 `status = 'APPROVED'`, `approved_by`, `approved_at` 갱신 및 `facility_booking_histories`에 `APPROVED` 기록.
  - **반려 검증 (`POST /{id}/reject`)**:
    - `rejectReason` 누락·공백(`trim().length == 0` 또는 `> 500`) 시 `400 Bad Request`.
    - 예약 상태가 `PENDING`이 아니면 `409 Conflict`.

---

## 4. 에러 코드 계약 (Error Contract Matrix)

모든 에러는 `apps/api/src/error.rs`의 `ErrorResponse` (`{ statusCode, message, error }`) 형식으로 반환됩니다.

| HTTP 상태 | `error` | 발생 시나리오 | 대상 엔드포인트 |
|---|---|---|---|
| **400 Bad Request** | `"Bad Request"` | `cancelReason` 누락, 공백만 입력, 또는 500자 초과 | Admin/Desk 취소 |
| **400 Bad Request** | `"Bad Request"` | `rejectReason` 누락, 공백만 입력, 또는 500자 초과 | Admin/Desk 반려 |
| **400 Bad Request** | `"Bad Request"` | 과거 시간 예약 요청 (`startAt <= NOW()`) | `POST /api/desk/facility-bookings` |
| **400 Bad Request** | `"Bad Request"` | 잘못된 시간 범위 (`startAt >= endAt`) | 예약 생성, 타임라인 조회 |
| **400 Bad Request** | `"Bad Request"` | 점검중(`MAINTENANCE`) 또는 비활성(`INACTIVE`) 시설 예약/승인 요청 | 예약 생성, 예약 승인 |
| **400 Bad Request** | `"Bad Request"` | `approvalPolicy == 'APPROVAL'`인 시설 생성/수정/담당자 교체 시 담당자 0명 | Admin 시설 생성/수정/담당자 설정 |
| **400 Bad Request** | `"Bad Request"` | 최대 사전 예약 기간(`maxAdvanceDays`) 또는 최대 예약 시간(`maxDurationMinutes`) 초과 | `POST /api/desk/facility-bookings` |
| **400 Bad Request** | `"Bad Request"` | 시설 운영 시간(`operatingStartTime`~`operatingEndTime`) 외 요청 | `POST /api/desk/facility-bookings` |
| **400 Bad Request** | `"Bad Request"` | `allowRecurring == false` 시설에 `recurrenceRule` 포함 요청 또는 유효하지 않은 반복 규칙 | `POST /api/desk/facility-bookings` |
| **401 Unauthorized** | `"Unauthorized"` | JWT 토큰 누락, 만료 또는 서명 불일치 | 전체 |
| **403 Forbidden** | `"Forbidden"` | 일반 사용자가 `/api/admin/...` 엔드포인트 호출 | Admin API 전체 |
| **403 Forbidden** | `"Forbidden"` | 시설 담당자가 아닌 사용자가 승인/반려 시도 | Desk 승인/반려 |
| **403 Forbidden** | `"Forbidden"` | 신청자·담당자 외 사용자가 타인의 예약 상세/이력 조회 또는 취소 시도 | Desk 상세/이력/취소 |
| **403 Forbidden** | `"Forbidden"` | 이미 시작된 `APPROVED` 예약을 신청자 본인이 취소 시도 | `POST /api/desk/facility-bookings/{id}/cancel` |
| **404 Not Found** | `"Not Found"` | 존재하지 않거나 타 테넌트 소속인 그룹/시설/예약 ID | 전체 단건/하위 리소스 API |
| **409 Conflict** | `"Conflict"` | 동일 시설의 기존 `APPROVED` 또는 `PENDING` 예약과 시간 구간 중복 (`start_at < req_end AND end_at > req_start`) | 예약 생성, 예약 승인 |
| **409 Conflict** | `"Conflict"` | 종단 상태(`REJECTED`, `CANCELLED`) 또는 부적절한 상태에서 전이 시도 | 승인, 반려, 취소 |
| **409 Conflict** | `"Conflict"` | 동일 테넌트 내 시설 그룹명 또는 시설 코드 중복, 활성 예약이 남은 시설 삭제 시도 | Admin 그룹/시설 생성·수정·삭제 |

---

## 5. `utoipa` Rust Struct ↔ `@lemail/shared-types` 1:1 매핑 정의

### 5.1 매핑 일람표

| 도메인 분류 | Rust (`apps/api`, `utoipa::ToSchema`) | TypeScript (`@lemail/shared-types`) | 용도 |
|---|---|---|---|
| Enum | `FacilityStatus` | `FacilityStatus` | `ACTIVE` \| `MAINTENANCE` \| `INACTIVE` |
| Enum | `FacilityApprovalPolicy` | `FacilityApprovalPolicy` | `INSTANT` \| `APPROVAL` |
| Enum | `FacilityBookingStatus` | `FacilityBookingStatus` | `PENDING` \| `APPROVED` \| `REJECTED` \| `CANCELLED` |
| Enum | `FacilityBookingAction` | `FacilityBookingAction` | `CREATED` \| `APPROVED` \| `REJECTED` \| `CANCELLED` \| `UPDATED` |
| Enum | `FacilityBookingActorRole` | `FacilityBookingActorRole` | `REQUESTER` \| `FACILITY_MANAGER` \| `ADMIN` \| `SYSTEM` |
| Group DTO | `FacilityGroupDto` | `FacilityGroupDto` | 시설 그룹 정보 |
| Group Req | `CreateFacilityGroupRequest` | `CreateFacilityGroupRequest` | 시설 그룹 생성 요청 |
| Group Req | `UpdateFacilityGroupRequest` | `UpdateFacilityGroupRequest` | 시설 그룹 수정 요청 |
| Group Req | `ReorderFacilityGroupsRequest` | `ReorderFacilityGroupsRequest` | 시설 그룹 정렬 요청 |
| Facility DTO | `FacilityManagerDto` | `FacilityManagerDto` | 시설 담당자 정보 |
| Facility DTO | `FacilityManagerInput` | `FacilityManagerInput` | 담당자 지정 입력 (`userId`, `receiveNotifications`) |
| Facility DTO | `FacilityDto` | `FacilityDto` | 시설 목록/기본 정보 |
| Facility DTO | `FacilityDetailDto` | `FacilityDetailDto` | 시설 상세 + 담당자 목록 + `isManager` |
| Facility Res | `FacilityListResponse` | `FacilityListResponse` | 시설 페이징 목록 응답 |
| Facility Req | `CreateFacilityRequest` | `CreateFacilityRequest` | 시설 생성 요청 |
| Facility Req | `UpdateFacilityRequest` | `UpdateFacilityRequest` | 시설 수정 요청 |
| Facility Req | `SetFacilityManagersRequest` | `SetFacilityManagersRequest` | 시설 담당자 일괄 설정 요청 |
| Booking DTO | `FacilityBookingDto` | `FacilityBookingDto` | 예약 기본 정보 |
| Booking DTO | `FacilityBookingHistoryDto` | `FacilityBookingHistoryDto` | 예약 상태 변경 이력 |
| Booking DTO | `FacilityBookingDetailDto` | `FacilityBookingDetailDto` | 예약 상세 + 시설/신청자/이력 |
| Booking Res | `FacilityBookingListResponse` | `FacilityBookingListResponse` | 예약 페이징 목록 응답 |
| Booking Req | `CreateFacilityBookingRequest` | `CreateFacilityBookingRequest` | 예약 신청 요청 |
| Booking Res | `CreateFacilityBookingResponse` | `CreateFacilityBookingResponse` | 예약 생성 결과 (단건/반복 포함) |
| Booking Req | `ApproveFacilityBookingRequest` | `ApproveFacilityBookingRequest` | 예약 승인 요청 (선택 메모) |
| Booking Req | `RejectFacilityBookingRequest` | `RejectFacilityBookingRequest` | 예약 반려 요청 (`rejectReason` 필수) |
| Booking Req | `CancelFacilityBookingRequest` | `CancelFacilityBookingRequest` | 예약 취소 요청 (`cancelReason` 필수) |
| Timeline DTO | `FacilityTimelineSlotDto` | `FacilityTimelineSlotDto` | 타임라인 내 예약 슬롯 |
| Timeline DTO | `FacilityTimelineItemDto` | `FacilityTimelineItemDto` | 시설별 타임라인 행 |
| Timeline Res | `FacilityTimelineResponse` | `FacilityTimelineResponse` | 타임라인 조회 응답 |
| Query Params | `AdminFacilityListQuery`, `DeskFacilityListQuery`, `AdminFacilityBookingListQuery`, `MyFacilityBookingListQuery`, `PendingApprovalListQuery`, `FacilityTimelineQuery` | (동일 이름의 TypeScript Query 인터페이스) | 목록/타임라인 조회 쿼리 |

---

### 5.2 Rust `utoipa` Struct 전체 정의 (`apps/api` 기준)

```rust
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

// ==========================================
// Enums
// ==========================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityStatus {
    Active,
    Maintenance,
    Inactive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityApprovalPolicy {
    Instant,
    Approval,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityBookingStatus {
    Pending,
    Approved,
    Rejected,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityBookingAction {
    Created,
    Approved,
    Rejected,
    Cancelled,
    Updated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityBookingActorRole {
    Requester,
    FacilityManager,
    Admin,
    System,
}

// ==========================================
// Facility Groups
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityGroupDto {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub description: Option<String>,
    pub icon: String,
    pub color: String,
    pub sort_order: i32,
    pub is_active: bool,
    pub facility_count: Option<i64>,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityGroupRequest {
    pub name: String,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFacilityGroupRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReorderFacilityGroupsRequest {
    pub group_ids: Vec<String>,
}

// ==========================================
// Facilities & Managers
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityManagerDto {
    pub id: String,
    pub facility_id: String,
    pub user_id: String,
    pub user_name: String,
    pub user_email: String,
    pub department_name: Option<String>,
    pub receive_notifications: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityManagerInput {
    pub user_id: String,
    pub receive_notifications: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityDto {
    pub id: String,
    pub tenant_id: String,
    pub group_id: Option<String>,
    pub group_name: Option<String>,
    pub name: String,
    pub code: Option<String>,
    pub location: Option<String>,
    pub capacity: Option<u32>,
    pub description: Option<String>,
    pub amenities: Vec<String>,
    pub image_url: Option<String>,
    pub status: FacilityStatus,
    pub approval_policy: FacilityApprovalPolicy,
    pub max_advance_days: u32,
    pub max_duration_minutes: u32,
    pub allow_recurring: bool,
    pub operating_start_time: Option<String>,
    pub operating_end_time: Option<String>,
    pub sort_order: i32,
    pub manager_count: Option<i64>,
    pub is_manager: Option<bool>,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityDetailDto {
    #[serde(flatten)]
    pub facility: FacilityDto,
    pub managers: Vec<FacilityManagerDto>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityListResponse {
    pub items: Vec<FacilityDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityRequest {
    pub group_id: Option<String>,
    pub name: String,
    pub code: Option<String>,
    pub location: Option<String>,
    pub capacity: Option<u32>,
    pub description: Option<String>,
    pub amenities: Option<Vec<String>>,
    pub image_url: Option<String>,
    pub status: Option<FacilityStatus>,
    pub approval_policy: Option<FacilityApprovalPolicy>,
    pub max_advance_days: Option<u32>,
    pub max_duration_minutes: Option<u32>,
    pub allow_recurring: Option<bool>,
    pub operating_start_time: Option<String>,
    pub operating_end_time: Option<String>,
    pub sort_order: Option<i32>,
    pub managers: Option<Vec<FacilityManagerInput>>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFacilityRequest {
    pub group_id: Option<String>,
    pub name: Option<String>,
    pub code: Option<String>,
    pub location: Option<String>,
    pub capacity: Option<u32>,
    pub description: Option<String>,
    pub amenities: Option<Vec<String>>,
    pub image_url: Option<String>,
    pub status: Option<FacilityStatus>,
    pub approval_policy: Option<FacilityApprovalPolicy>,
    pub max_advance_days: Option<u32>,
    pub max_duration_minutes: Option<u32>,
    pub allow_recurring: Option<bool>,
    pub operating_start_time: Option<String>,
    pub operating_end_time: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetFacilityManagersRequest {
    pub managers: Vec<FacilityManagerInput>,
}

// ==========================================
// Bookings & Histories
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingDto {
    pub id: String,
    pub tenant_id: String,
    pub facility_id: String,
    pub facility_name: String,
    pub facility_location: Option<String>,
    pub group_id: Option<String>,
    pub group_name: Option<String>,
    pub requester_id: String,
    pub requester_name: String,
    pub requester_department: Option<String>,
    pub title: String,
    pub purpose: Option<String>,
    pub attendee_count: Option<u32>,
    pub start_at: String,
    pub end_at: String,
    pub timezone: String,
    pub status: FacilityBookingStatus,
    pub recurrence_group_id: Option<String>,
    pub recurrence_rule: Option<String>,
    pub approved_by: Option<String>,
    pub approved_by_name: Option<String>,
    pub approved_at: Option<String>,
    pub rejected_by: Option<String>,
    pub rejected_by_name: Option<String>,
    pub rejected_at: Option<String>,
    pub reject_reason: Option<String>,
    pub cancelled_by: Option<String>,
    pub cancelled_by_name: Option<String>,
    pub cancelled_at: Option<String>,
    pub cancel_reason: Option<String>,
    pub is_mine: Option<bool>,
    pub can_manage: Option<bool>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingHistoryDto {
    pub id: String,
    pub tenant_id: String,
    pub booking_id: String,
    pub actor_id: Option<String>,
    pub actor_name: Option<String>,
    pub actor_role: FacilityBookingActorRole,
    pub action: FacilityBookingAction,
    pub from_status: Option<FacilityBookingStatus>,
    pub to_status: FacilityBookingStatus,
    pub reason: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingDetailDto {
    #[serde(flatten)]
    pub booking: FacilityBookingDto,
    pub histories: Vec<FacilityBookingHistoryDto>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingListResponse {
    pub items: Vec<FacilityBookingDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityBookingRequest {
    pub facility_id: String,
    pub title: String,
    pub purpose: Option<String>,
    pub attendee_count: Option<u32>,
    pub start_at: String,
    pub end_at: String,
    pub timezone: Option<String>,
    pub recurrence_rule: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityBookingResponse {
    pub booking: FacilityBookingDto,
    pub created_count: i64,
    pub recurrence_group_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApproveFacilityBookingRequest {
    pub note: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RejectFacilityBookingRequest {
    pub reject_reason: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CancelFacilityBookingRequest {
    pub cancel_reason: String,
}

// ==========================================
// Timeline
// ==========================================

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineSlotDto {
    pub booking_id: String,
    pub facility_id: String,
    pub title: String,
    pub requester_id: String,
    pub requester_name: String,
    pub start_at: String,
    pub end_at: String,
    pub status: FacilityBookingStatus,
    pub is_mine: bool,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineItemDto {
    pub facility: FacilityDto,
    pub slots: Vec<FacilityTimelineSlotDto>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineResponse {
    pub start_at: String,
    pub end_at: String,
    pub facilities: Vec<FacilityTimelineItemDto>,
}

// ==========================================
// Query Params
// ==========================================

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct AdminFacilityListQuery {
    pub group_id: Option<String>,
    pub status: Option<FacilityStatus>,
    pub approval_policy: Option<FacilityApprovalPolicy>,
    pub search: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct DeskFacilityListQuery {
    pub group_id: Option<String>,
    pub status: Option<FacilityStatus>,
    pub search: Option<String>,
    pub only_manageable: Option<bool>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct AdminFacilityBookingListQuery {
    pub facility_id: Option<String>,
    pub group_id: Option<String>,
    pub status: Option<FacilityBookingStatus>,
    pub requester_id: Option<String>,
    pub start_from: Option<String>,
    pub end_to: Option<String>,
    pub search: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct MyFacilityBookingListQuery {
    pub status: Option<FacilityBookingStatus>,
    pub upcoming_only: Option<bool>,
    pub start_from: Option<String>,
    pub end_to: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct PendingApprovalListQuery {
    pub facility_id: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineQuery {
    pub start_at: String,
    pub end_at: String,
    pub facility_id: Option<String>,
    pub group_id: Option<String>,
}
```

---

### 5.3 TypeScript DTO 인터페이스 전체 정의 (`@lemail/shared-types` 기준)

> `packages/shared-types/index.ts`의 기존 패턴(`as const` + `type` 유니온, `interface`, `camelCase`)을 따릅니다.

```typescript
// ==========================================
// Facility & Resource Booking (FAC) Types
// ==========================================

export const FacilityStatus = {
  ACTIVE: 'ACTIVE',
  MAINTENANCE: 'MAINTENANCE',
  INACTIVE: 'INACTIVE',
} as const;
export type FacilityStatus = (typeof FacilityStatus)[keyof typeof FacilityStatus];

export const FacilityApprovalPolicy = {
  INSTANT: 'INSTANT',
  APPROVAL: 'APPROVAL',
} as const;
export type FacilityApprovalPolicy =
  (typeof FacilityApprovalPolicy)[keyof typeof FacilityApprovalPolicy];

export const FacilityBookingStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;
export type FacilityBookingStatus =
  (typeof FacilityBookingStatus)[keyof typeof FacilityBookingStatus];

export const FacilityBookingAction = {
  CREATED: 'CREATED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
  UPDATED: 'UPDATED',
} as const;
export type FacilityBookingAction =
  (typeof FacilityBookingAction)[keyof typeof FacilityBookingAction];

export const FacilityBookingActorRole = {
  REQUESTER: 'REQUESTER',
  FACILITY_MANAGER: 'FACILITY_MANAGER',
  ADMIN: 'ADMIN',
  SYSTEM: 'SYSTEM',
} as const;
export type FacilityBookingActorRole =
  (typeof FacilityBookingActorRole)[keyof typeof FacilityBookingActorRole];

export interface FacilityGroupDto {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  sortOrder: number;
  isActive: boolean;
  facilityCount?: number | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFacilityGroupRequest {
  name: string;
  description?: string | null;
  icon?: string;
  color?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateFacilityGroupRequest {
  name?: string;
  description?: string | null;
  icon?: string;
  color?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface ReorderFacilityGroupsRequest {
  groupIds: string[];
}

export interface FacilityManagerDto {
  id: string;
  facilityId: string;
  userId: string;
  userName: string;
  userEmail: string;
  departmentName?: string | null;
  receiveNotifications: boolean;
  createdAt: string;
}

export interface FacilityManagerInput {
  userId: string;
  receiveNotifications?: boolean;
}

export interface FacilityDto {
  id: string;
  tenantId: string;
  groupId: string | null;
  groupName?: string | null;
  name: string;
  code: string | null;
  location: string | null;
  capacity: number | null;
  description: string | null;
  amenities: string[];
  imageUrl: string | null;
  status: FacilityStatus;
  approvalPolicy: FacilityApprovalPolicy;
  maxAdvanceDays: number;
  maxDurationMinutes: number;
  allowRecurring: boolean;
  operatingStartTime: string | null;
  operatingEndTime: string | null;
  sortOrder: number;
  managerCount?: number | null;
  isManager?: boolean | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FacilityDetailDto extends FacilityDto {
  managers: FacilityManagerDto[];
}

export interface FacilityListResponse {
  items: FacilityDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateFacilityRequest {
  groupId?: string | null;
  name: string;
  code?: string | null;
  location?: string | null;
  capacity?: number | null;
  description?: string | null;
  amenities?: string[];
  imageUrl?: string | null;
  status?: FacilityStatus;
  approvalPolicy?: FacilityApprovalPolicy;
  maxAdvanceDays?: number;
  maxDurationMinutes?: number;
  allowRecurring?: boolean;
  operatingStartTime?: string | null;
  operatingEndTime?: string | null;
  sortOrder?: number;
  managers?: FacilityManagerInput[];
}

export interface UpdateFacilityRequest {
  groupId?: string | null;
  name?: string;
  code?: string | null;
  location?: string | null;
  capacity?: number | null;
  description?: string | null;
  amenities?: string[];
  imageUrl?: string | null;
  status?: FacilityStatus;
  approvalPolicy?: FacilityApprovalPolicy;
  maxAdvanceDays?: number;
  maxDurationMinutes?: number;
  allowRecurring?: boolean;
  operatingStartTime?: string | null;
  operatingEndTime?: string | null;
  sortOrder?: number;
}

export interface SetFacilityManagersRequest {
  managers: FacilityManagerInput[];
}

export interface FacilityBookingDto {
  id: string;
  tenantId: string;
  facilityId: string;
  facilityName: string;
  facilityLocation?: string | null;
  groupId?: string | null;
  groupName?: string | null;
  requesterId: string;
  requesterName: string;
  requesterDepartment?: string | null;
  title: string;
  purpose: string | null;
  attendeeCount: number | null;
  startAt: string;
  endAt: string;
  timezone: string;
  status: FacilityBookingStatus;
  recurrenceGroupId: string | null;
  recurrenceRule: string | null;
  approvedBy: string | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedByName?: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  cancelledBy: string | null;
  cancelledByName?: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  isMine?: boolean | null;
  canManage?: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface FacilityBookingHistoryDto {
  id: string;
  tenantId: string;
  bookingId: string;
  actorId: string | null;
  actorName?: string | null;
  actorRole: FacilityBookingActorRole;
  action: FacilityBookingAction;
  fromStatus: FacilityBookingStatus | null;
  toStatus: FacilityBookingStatus;
  reason: string | null;
  createdAt: string;
}

export interface FacilityBookingDetailDto extends FacilityBookingDto {
  histories: FacilityBookingHistoryDto[];
}

export interface FacilityBookingListResponse {
  items: FacilityBookingDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateFacilityBookingRequest {
  facilityId: string;
  title: string;
  purpose?: string | null;
  attendeeCount?: number | null;
  startAt: string;
  endAt: string;
  timezone?: string;
  recurrenceRule?: string | null;
}

export interface CreateFacilityBookingResponse {
  booking: FacilityBookingDto;
  createdCount: number;
  recurrenceGroupId: string | null;
}

export interface ApproveFacilityBookingRequest {
  note?: string | null;
}

export interface RejectFacilityBookingRequest {
  rejectReason: string;
}

export interface CancelFacilityBookingRequest {
  cancelReason: string;
}

export interface FacilityTimelineSlotDto {
  bookingId: string;
  facilityId: string;
  title: string;
  requesterId: string;
  requesterName: string;
  startAt: string;
  endAt: string;
  status: FacilityBookingStatus;
  isMine: boolean;
}

export interface FacilityTimelineItemDto {
  facility: FacilityDto;
  slots: FacilityTimelineSlotDto[];
}

export interface FacilityTimelineResponse {
  startAt: string;
  endAt: string;
  facilities: FacilityTimelineItemDto[];
}

export interface AdminFacilityListQuery {
  groupId?: string;
  status?: FacilityStatus;
  approvalPolicy?: FacilityApprovalPolicy;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface DeskFacilityListQuery {
  groupId?: string;
  status?: FacilityStatus;
  search?: string;
  onlyManageable?: boolean;
}

export interface AdminFacilityBookingListQuery {
  facilityId?: string;
  groupId?: string;
  status?: FacilityBookingStatus;
  requesterId?: string;
  startFrom?: string;
  endTo?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface MyFacilityBookingListQuery {
  status?: FacilityBookingStatus;
  upcomingOnly?: boolean;
  startFrom?: string;
  endTo?: string;
  page?: number;
  pageSize?: number;
}

export interface PendingApprovalListQuery {
  facilityId?: string;
  page?: number;
  pageSize?: number;
}

export interface FacilityTimelineQuery {
  startAt: string;
  endAt: string;
  facilityId?: string;
  groupId?: string;
}
```
