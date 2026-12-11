# LEMail 시설·자원 예약(FAC) DB ERD, 상태 머신 및 동시성 제어 설계서

> **연관 프로젝트**: LEMail Desk `FAC` — 시설·자원 예약 (`FAC-1`)  
> **적용 대상**: `apps/api` (Rust / Axum / SQLx / MySQL 8.0), `packages/shared-types`, `apps/web`, `apps/mobile`, `apps/console`  
> **스키마 기준**: `apps/api/src/db/mod.rs` 테이블 정의 규약 준수

---

## 1. 설계 개요 및 기존 스키마 정합성

본 문서는 멀티테넌트 그룹웨어 환경에서 회의실, 공용 차량, 장비 등 사내 시설·자원을 예약·승인·관리하기 위한 데이터베이스 스키마, 상태 머신, 동시성 제어 전략을 정의합니다.

### `apps/api/src/db/mod.rs` 규약 정합성
- **UUID 타입**: 기존 `tenants(id)`, `user(id)` 등 모든 기본키·외래키가 `VARCHAR(36)`으로 정의되어 있으므로, 외래키 타입 불일치를 방지하기 위해 신규 테이블의 `id`, `tenant_id` 및 참조 FK 컬럼도 `VARCHAR(36)`을 사용합니다.
- **문자셋/스토리지 엔진**: `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`를 동일하게 적용합니다.
- **시간 정밀도**: 예약 시작/종료 시각 및 감사 이력의 정밀한 구간 비교와 정렬을 위해 `DATETIME(6)` (UTC 기준 저장)을 사용합니다.
- **멀티테넌트 격리**: 5종 테이블 모두 `tenant_id VARCHAR(36) NOT NULL`을 보유하며 `tenants(id)`에 대한 FK(`ON DELETE CASCADE`)와 테넌트 선행 복합 인덱스를 갖습니다.

---

## 2. ERD (Entity-Relationship Diagram)

```mermaid
erDiagram
    tenants ||--o{ facility_groups : "owns"
    tenants ||--o{ facilities : "owns"
    tenants ||--o{ facility_managers : "owns"
    tenants ||--o{ facility_bookings : "owns"
    tenants ||--o{ facility_booking_histories : "owns"

    facility_groups ||--o{ facilities : "categorizes"
    facilities ||--o{ facility_managers : "managed_by"
    facilities ||--o{ facility_bookings : "reserved_in"
    facility_bookings ||--o{ facility_booking_histories : "audited_by"

    user ||--o{ facility_managers : "assigned_as"
    user ||--o{ facility_bookings : "requests"
    user ||--o{ facility_booking_histories : "acts_on"

    facility_groups {
        varchar id PK
        varchar tenant_id FK
        varchar name
        int sort_order
        boolean is_active
    }

    facilities {
        varchar id PK
        varchar tenant_id FK
        varchar group_id FK
        varchar name
        varchar status
        varchar approval_policy
        int max_advance_days
        int max_duration_minutes
        boolean allow_recurring
    }

    facility_managers {
        varchar id PK
        varchar tenant_id FK
        varchar facility_id FK
        varchar user_id FK
        boolean receive_notifications
    }

    facility_bookings {
        varchar id PK
        varchar tenant_id FK
        varchar facility_id FK
        varchar requester_id FK
        varchar title
        datetime start_at
        datetime end_at
        varchar status
        varchar cancel_reason
        varchar recurrence_group_id
    }

    facility_booking_histories {
        varchar id PK
        varchar tenant_id FK
        varchar booking_id FK
        varchar actor_id FK
        varchar action
        varchar from_status
        varchar to_status
        text reason
    }
```

---

## 3. MySQL DDL 초안 (테이블 5종)

> 아래 DDL은 `apps/api/src/db/mod.rs`의 `ensure_schema()`에 그대로 편입 가능한 형태로 작성되었습니다.

### 3.1 `facility_groups` (시설 그룹 / 카테고리)
회의실, 공용 차량, 촬영 장비 등 시설의 상위 분류를 관리합니다.

```sql
CREATE TABLE IF NOT EXISTS `facility_groups` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `description` TEXT NULL,
  `icon` VARCHAR(64) NOT NULL DEFAULT 'building-2',
  `color` VARCHAR(32) NOT NULL DEFAULT '#0071e3',
  `sort_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_by` VARCHAR(36) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE INDEX `uq_fg_tenant_name` (`tenant_id`, `name`),
  INDEX `idx_fg_tenant_sort` (`tenant_id`, `is_active`, `sort_order`),
  CONSTRAINT `fk_fg_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fg_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.2 `facilities` (시설 / 자원 마스터 및 예약 정책)
개별 시설의 기본 정보, 운영 상태, 예약/승인 정책을 정의합니다.

```sql
CREATE TABLE IF NOT EXISTS `facilities` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `group_id` VARCHAR(36) NULL,
  `name` VARCHAR(120) NOT NULL,
  `code` VARCHAR(60) NULL,
  `location` VARCHAR(255) NULL,
  `capacity` INT UNSIGNED NULL,
  `description` TEXT NULL,
  `amenities_json` TEXT NULL,
  `image_url` VARCHAR(512) NULL,
  `status` ENUM('ACTIVE', 'MAINTENANCE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  `approval_policy` ENUM('INSTANT', 'APPROVAL') NOT NULL DEFAULT 'INSTANT',
  `max_advance_days` INT UNSIGNED NOT NULL DEFAULT 30,
  `max_duration_minutes` INT UNSIGNED NOT NULL DEFAULT 240,
  `allow_recurring` BOOLEAN NOT NULL DEFAULT FALSE,
  `operating_start_time` CHAR(5) NULL,
  `operating_end_time` CHAR(5) NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_by` VARCHAR(36) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE INDEX `uq_fac_tenant_code` (`tenant_id`, `code`),
  INDEX `idx_fac_tenant_group_status` (`tenant_id`, `group_id`, `status`, `sort_order`),
  INDEX `idx_fac_tenant_status` (`tenant_id`, `status`, `sort_order`),
  CONSTRAINT `fk_fac_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fac_group` FOREIGN KEY (`group_id`) REFERENCES `facility_groups`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_fac_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.3 `facility_managers` (시설 담당자 매핑)
시설별로 승인/반려/취소 권한 및 알림 수신 대상인 담당자(사용자)를 지정합니다.

```sql
CREATE TABLE IF NOT EXISTS `facility_managers` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `facility_id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `receive_notifications` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_by` VARCHAR(36) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE INDEX `uq_fm_facility_user` (`tenant_id`, `facility_id`, `user_id`),
  INDEX `idx_fm_tenant_user` (`tenant_id`, `user_id`),
  INDEX `idx_fm_facility` (`facility_id`),
  CONSTRAINT `fk_fm_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fm_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fm_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fm_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.4 `facility_bookings` (시설 예약)
실제 예약 건과 시간 구간, 상태, 취소/반려 사유, 반복 예약 그룹 정보를 저장합니다.

```sql
CREATE TABLE IF NOT EXISTS `facility_bookings` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `facility_id` VARCHAR(36) NOT NULL,
  `requester_id` VARCHAR(36) NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `purpose` TEXT NULL,
  `attendee_count` INT UNSIGNED NULL,
  `start_at` DATETIME(6) NOT NULL,
  `end_at` DATETIME(6) NOT NULL,
  `timezone` VARCHAR(50) NOT NULL DEFAULT 'Asia/Seoul',
  `status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
  `recurrence_group_id` VARCHAR(36) NULL,
  `recurrence_rule` VARCHAR(255) NULL,
  `approved_by` VARCHAR(36) NULL,
  `approved_at` DATETIME(6) NULL,
  `rejected_by` VARCHAR(36) NULL,
  `rejected_at` DATETIME(6) NULL,
  `reject_reason` VARCHAR(500) NULL,
  `cancelled_by` VARCHAR(36) NULL,
  `cancelled_at` DATETIME(6) NULL,
  `cancel_reason` VARCHAR(500) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  INDEX `idx_fb_conflict_check` (`tenant_id`, `facility_id`, `start_at`, `end_at`, `status`),
  INDEX `idx_fb_facility_status_start` (`tenant_id`, `facility_id`, `status`, `start_at`),
  INDEX `idx_fb_requester_range` (`tenant_id`, `requester_id`, `start_at`, `status`),
  INDEX `idx_fb_recurrence` (`tenant_id`, `recurrence_group_id`),
  CONSTRAINT `fk_fb_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fb_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fb_requester` FOREIGN KEY (`requester_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fb_approved_by` FOREIGN KEY (`approved_by`) REFERENCES `user`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_fb_rejected_by` FOREIGN KEY (`rejected_by`) REFERENCES `user`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_fb_cancelled_by` FOREIGN KEY (`cancelled_by`) REFERENCES `user`(`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_fb_time_range` CHECK (`end_at` > `start_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.5 `facility_booking_histories` (예약 상태 변경 이력 / 감사 로그)
예약 생성, 승인, 반려, 취소 등 모든 상태 전이를 불변(Append-Only) 감사 로그로 기록합니다.

```sql
CREATE TABLE IF NOT EXISTS `facility_booking_histories` (
  `id` VARCHAR(36) PRIMARY KEY,
  `tenant_id` VARCHAR(36) NOT NULL,
  `booking_id` VARCHAR(36) NOT NULL,
  `actor_id` VARCHAR(36) NULL,
  `actor_role` ENUM('REQUESTER', 'FACILITY_MANAGER', 'ADMIN', 'SYSTEM') NOT NULL,
  `action` ENUM('CREATED', 'APPROVED', 'REJECTED', 'CANCELLED', 'UPDATED') NOT NULL,
  `from_status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NULL,
  `to_status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL,
  `reason` VARCHAR(500) NULL,
  `metadata_json` TEXT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  INDEX `idx_fbh_booking_time` (`tenant_id`, `booking_id`, `created_at`),
  INDEX `idx_fbh_actor` (`tenant_id`, `actor_id`, `created_at`),
  CONSTRAINT `fk_fbh_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fbh_booking` FOREIGN KEY (`booking_id`) REFERENCES `facility_bookings`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_fbh_actor` FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

---

## 4. 시설 상태 및 예약 정책 명세

### 4.1 시설 상태 (`facilities.status`)

| 상태 코드 | 의미 | 사용자 목록 노출 | 신규 예약 생성 | 기존 예약(`PENDING`/`APPROVED`) 처리 |
|---|---|---|---|---|
| `ACTIVE` | 정상 운영 | 노출 | 허용 | 정상 진행 |
| `MAINTENANCE` | 점검·수리 중 | 노출 (점검 배지 표시) | **차단** (`409 Conflict` / `400 Bad Request`) | 관리자/담당자가 필요 시 일괄 취소(`cancel_reason` 명시) 및 알림 |
| `INACTIVE` | 비활성 / 폐쇄 | **비노출** (관리자 콘솔만 노출) | **차단** | 기존 이력 조회용으로 데이터 보존 |

### 4.2 예약 정책 (`facilities` 정책 컬럼)

| 컬럼명 | 타입 / 기본값 | 정책 규칙 및 검증 로직 |
|---|---|---|
| `approval_policy` | `ENUM('INSTANT', 'APPROVAL')` / `'INSTANT'` | - `INSTANT`: 충돌 검사 통과 시 즉시 `APPROVED` 상태로 생성<br>- `APPROVAL`: 생성 시 `PENDING` 상태로 저장되며, 시설 담당자 또는 관리자 승인 후 `APPROVED`로 전이 |
| `max_advance_days` | `INT UNSIGNED` / `30` | 예약 시작일(`start_at`)이 현재 시각 기준 `NOW() + max_advance_days`일을 초과하면 거부 (`0`이면 당일 예약만 허용) |
| `max_duration_minutes` | `INT UNSIGNED` / `240` | 단일 예약 길이 `(end_at - start_at)`가 `max_duration_minutes`를 초과하면 거부 (`0`이면 시간 길이 제한 없음) |
| `allow_recurring` | `BOOLEAN` / `FALSE` | `FALSE`인 시설에 `recurrence_rule`이 포함된 반복 예약 요청 시 `400 Bad Request` 거부. `TRUE`인 경우 최대 생성 회차(예: `max_advance_days` 범위 내) 내 모든 회차의 구간 겹침을 원자적으로 검사 후 `recurrence_group_id`로 묶어 생성 |

---

## 5. 예약 상태 머신 (State Machine) 및 전이 규칙

### 5.1 상태 다이어그램

```mermaid
stateDiagram-v2
    [*] --> APPROVED : 예약 생성 (approval_policy = INSTANT)
    [*] --> PENDING : 예약 생성 (approval_policy = APPROVAL)

    PENDING --> APPROVED : 승인 (담당자 / 관리자)\n[시간 충돌 재검증 필수]
    PENDING --> REJECTED : 반려 (담당자 / 관리자)\n[reject_reason 권장]
    PENDING --> CANCELLED : 취소 (신청자 / 담당자 / 관리자)\n[cancel_reason 필수]

    APPROVED --> CANCELLED : 취소 (신청자 / 담당자 / 관리자)\n[cancel_reason 필수]

    REJECTED --> [*]
    CANCELLED --> [*]
```

### 5.2 역할별 허용 전이표 (Transition Matrix)

역할 정의:
- **신청자 (`REQUESTER`)**: 해당 예약의 `requester_id == current_user.id`인 일반 사용자
- **시설 담당자 (`FACILITY_MANAGER`)**: `facility_managers` 테이블에 해당 `facility_id`와 `user_id`로 등록된 사용자
- **관리자 (`ADMIN`)**: 테넌트/시스템 관리자 (`SYSTEM_ADMIN` 또는 테넌트 시설 관리 권한자)

| 현재 상태 | 목표 상태 | 신청자 (`REQUESTER`) | 시설 담당자 (`FACILITY_MANAGER`) | 관리자 (`ADMIN`) | 전이 시 필수 검증 및 부수 효과 |
|---|---|---|---|---|---|
| `(신규)` | `APPROVED` | 허용 (`INSTANT` 시설) | 허용 (`INSTANT` 시설) | 허용 (`INSTANT` 시설) | 시설 `ACTIVE`, 정책 검증, 시간 충돌 없음, `facility_booking_histories`에 `CREATED` 기록 |
| `(신규)` | `PENDING` | 허용 (`APPROVAL` 시설) | 허용 (`APPROVAL` 시설) | 허용 (`APPROVAL` 시설) | 시설 `ACTIVE`, 정책 검증, `facility_booking_histories`에 `CREATED` 기록 |
| `PENDING` | `APPROVED` | **불가** (`403`) | **허용** | **허용** | **승인 시점 동일 시설 시간 충돌 재검증 필수**, `approved_by`/`approved_at` 기록, 이력 `APPROVED` 추가 |
| `PENDING` | `REJECTED` | **불가** (`403`) | **허용** | **허용** | `rejected_by`/`rejected_at`/`reject_reason` 기록, 이력 `REJECTED` 추가 |
| `PENDING` | `CANCELLED` | **허용** | **허용** | **허용** | **`cancel_reason` 필수**, `cancelled_by`/`cancelled_at`/`cancel_reason` 기록, 이력 `CANCELLED` 추가 |
| `APPROVED` | `CANCELLED` | **허용** (단, `start_at > NOW()` 원칙; 시작 후 취소는 담당자/관리자만) | **허용** | **허용** | **`cancel_reason` 필수**, `cancelled_by`/`cancelled_at`/`cancel_reason` 기록, 이력 `CANCELLED` 추가 |
| `REJECTED` | `*` | **불가** (`409`) | **불가** (`409`) | **불가** (`409`) | 종단 상태(Terminal State) — 상태 변경 불가 |
| `CANCELLED` | `*` | **불가** (`409`) | **불가** (`409`) | **불가** (`409`) | 종단 상태(Terminal State) — 상태 변경 불가 |

### 5.3 `cancelReason` (`cancel_reason`) 필수 제약
- **API 요청 DTO 레벨**: `POST /api/facilities/bookings/:id/cancel` 등 취소 요청 시 `cancelReason: string` 필드는 필수이며, `trim().length`가 `1..500` 범위를 만족해야 합니다. 공백만 있거나 누락된 경우 `400 Bad Request`를 반환합니다.
- **서비스/트랜잭션 레벨**: `status`를 `CANCELLED`로 변경하는 모든 코드 경로(사용자 취소, 관리자 직권 취소, 시설 점검에 따른 일괄 취소)는 `cancel_reason`, `cancelled_by`, `cancelled_at`을 함께 채우고 `facility_booking_histories.reason`에도 동일 사유를 기록합니다.
- **반려 사유**: `REJECTED` 전이 시에도 `reject_reason`을 동일한 `VARCHAR(500)` 제약으로 받아 이력 추적성을 보장합니다.

---

## 6. 동시성 제어 전략 (중복 예약 원천 차단)

### 6.1 부모 행 비관적 락(`FOR UPDATE`) 채택 배경
동일한 시설의 빈 시간대에 두 사용자가 동시에 예약을 요청할 때:
- `facility_bookings` 테이블에 `SELECT ... FOR UPDATE`만 수행하면 **아직 행이 존재하지 않는 빈 시간대**에 대해서는 잠글 레코드가 없어 두 트랜잭션이 모두 충돌 없음으로 통과하는 **Phantom Read / Double-Booking**이 발생하거나, MySQL InnoDB의 Gap Lock으로 인해 다수 요청 시 교착상태(Deadlock) 위험이 커집니다.
- 따라서 본 설계에서는 **부모 테이블 `facilities`의 해당 시설 행에 배타적 락(`FOR UPDATE`)을 획득**하여, **동일 `facility_id`에 대한 예약 생성 및 승인 트랜잭션만 직렬화(Serialize)**합니다. 다른 시설(`facility_id`가 다른 요청)과는 락 경합이 전혀 발생하지 않습니다.

### 6.2 구간 겹침(Interval Overlap) 검사 규약
모든 예약 시간은 **반개구간 `[start_at, end_at)`**으로 취급합니다.  
즉, 기존 예약이 `10:00 ~ 11:00`일 때 `11:00 ~ 12:00` 연속 예약은 허용되어야 합니다.

- **겹침 조건**:
  ```sql
  start_at < :req_end AND end_at > :req_start
  ```
- **점유 상태(`status`) 기준**:
  - **확정 점유(`status = 'APPROVED'`)**: 다른 예약과 절대 겹칠 수 없습니다.
  - **대기 예약(`status = 'PENDING'`) 정책**:
    - *권장 기본안 (엄격 충돌 차단)*: `status IN ('APPROVED', 'PENDING')`를 모두 점유 상태로 간주하여 동일 시간대에 중복 `PENDING` 신청 자체를 차단합니다(허수 대기열 방지 및 UX 명확성).
    - *대안 (경합 신청 허용)*: `PENDING` 간 중복 신청을 허용하려면 생성 시에는 `status = 'APPROVED'`만 검사하고, **`PENDING -> APPROVED` 승인 전이 트랜잭션에서 반드시 동일한 `facilities ... FOR UPDATE` + `status = 'APPROVED'` 충돌 재검증**을 수행합니다. (단, 어느 정책을 택하든 승인 시점 재검증은 방어적 심층 검증으로 항상 유지합니다.)

### 6.3 예약 생성 / 승인 트랜잭션 SQL 및 의사코드

```rust
// 의사코드: apps/api 시설 예약 생성 트랜잭션 (SQLx + MySQL)
let mut tx = pool.begin().await?;

// 1. 부모 시설 행 비관적 락 획득 (동일 시설에 대한 생성/승인 직렬화)
let facility = sqlx::query_as::<_, FacilityLockRow>(
    r#"
    SELECT id, status, approval_policy, max_advance_days, max_duration_minutes, allow_recurring
    FROM facilities
    WHERE id = ? AND tenant_id = ?
    FOR UPDATE
    "#
)
.bind(&facility_id)
.bind(&tenant_id)
.fetch_optional(&mut *tx)
.await?
.ok_or(AppError::NotFound("시설을 찾을 수 없습니다."))?;

// 2. 시설 상태 및 정책 검증
if facility.status != "ACTIVE" {
    return Err(AppError::Conflict("현재 예약 가능한 상태의 시설이 아닙니다."));
}
// validate_advance_days(req.start_at, facility.max_advance_days)?;
// validate_duration(req.start_at, req.end_at, facility.max_duration_minutes)?;
// validate_recurring(req.recurrence_rule, facility.allow_recurring)?;

// 3. 구간 겹침(Interval Overlap) 검사 — 복합 인덱스 idx_fb_conflict_check 활용
for slot in &requested_slots {
    let conflict_count: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(1)
        FROM facility_bookings
        WHERE tenant_id = ?
          AND facility_id = ?
          AND status IN ('APPROVED', 'PENDING')
          AND start_at < ?
          AND end_at > ?
        LIMIT 1
        "#
    )
    .bind(&tenant_id)
    .bind(&facility_id)
    .bind(slot.end_at)
    .bind(slot.start_at)
    .fetch_one(&mut *tx)
    .await?;

    if conflict_count > 0 {
        return Err(AppError::Conflict("선택한 시간대에 이미 예약이 존재합니다."));
    }
}

// 4. 초기 상태 결정 및 예약/이력 INSERT
let initial_status = match facility.approval_policy.as_str() {
    "INSTANT" => "APPROVED",
    _ => "PENDING",
};
// INSERT INTO facility_bookings (...) VALUES (...);
// INSERT INTO facility_booking_histories (..., action='CREATED', from_status=NULL, to_status=initial_status) VALUES (...);

tx.commit().await?;
```

### 6.4 데드락 방지 및 성능 고려사항
1. **일관된 락 획득 순서(Lock Ordering)**: 향후 여러 시설을 동시에 묶어 예약하는 확장 요구가 생기더라도 반드시 `facility_id` 오름차순으로 정렬한 뒤 `FOR UPDATE`를 획득하여 순환 대기를 원천 차단합니다.
2. **인덱스 커버리지**: `facility_bookings`의 `idx_fb_conflict_check (tenant_id, facility_id, start_at, end_at, status)` 복합 인덱스를 통해 특정 시설의 시간 범위 조회를 빠르게 처리합니다.
3. **짧은 트랜잭션 유지**: 알림 발송(메일/푸시/웹소켓) 등 외부 I/O는 반드시 `tx.commit().await?` 완료 이후 비동기로 수행하여 락 점유 시간을 수 밀리초 이내로 유지합니다.
