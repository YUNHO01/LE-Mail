# LEMail 방문관리 서비스 DB 스키마(ERD) · 상태 머신 · 보안 설계 (`VIS-2`)

## 1. 엔티티 관계 요약 (ERD)

```
tenants (1) ──< visitor_sites (1) ──< visitor_zones (1) ──< visitor_policies
   │                                                              │
   ├──< visitor_terms (약관/NDA 버전)                             │
   ├──< visitor_blacklist (방문 제한자)                           │
   ├──< visitor_staff_roles (리셉션/보안 담당자 권한)             │
   └──< visitor_requests ──< visitor_consents (약관/NDA 동의)
              │
              └──< visitor_audit_logs (상태 변경 및 감사 이력)
```

모든 테이블은 `apps/api/src/db/mod.rs`의 `facility_*` 규약(`VARCHAR(36)` PK, `tenant_id`, `DATETIME(6)`, `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)을 따릅니다.

---

## 2. MySQL DDL 명세

### 2.1 `visitor_sites` (사업장 / 지점)
- `id` `VARCHAR(36) PRIMARY KEY`
- `tenant_id` `VARCHAR(36) NOT NULL` (FK -> `tenants.id` CASCADE)
- `name` `VARCHAR(120) NOT NULL`, `code` `VARCHAR(60) NULL`, `address` `VARCHAR(255) NULL`
- `description` `TEXT NULL`, `is_active` `BOOLEAN NOT NULL DEFAULT TRUE`, `sort_order` `INT NOT NULL DEFAULT 0`
- `created_by` `VARCHAR(36) NULL`, `created_at` `DATETIME(6)`, `updated_at` `DATETIME(6)`
- Indexes: `uq_vs_tenant_code (tenant_id, code)`, `idx_vs_tenant_active (tenant_id, is_active, sort_order)`

### 2.2 `visitor_zones` (출입구역)
- `id` `VARCHAR(36) PRIMARY KEY`
- `tenant_id` `VARCHAR(36) NOT NULL`, `site_id` `VARCHAR(36) NOT NULL` (FK -> `visitor_sites.id` CASCADE)
- `name` `VARCHAR(120) NOT NULL`, `code` `VARCHAR(60) NULL`, `security_level` `ENUM('GENERAL', 'RESTRICTED', 'HIGH_SECURITY') NOT NULL DEFAULT 'GENERAL'`
- `description` `TEXT NULL`, `is_active` `BOOLEAN NOT NULL DEFAULT TRUE`, `sort_order` `INT NOT NULL DEFAULT 0`
- `created_at`, `updated_at` `DATETIME(6)`
- Indexes: `uq_vz_site_code (tenant_id, site_id, code)`, `idx_vz_site_active (tenant_id, site_id, is_active, sort_order)`

### 2.3 `visitor_policies` (방문 정책 및 보관기간)
- `id` `VARCHAR(36) PRIMARY KEY`
- `tenant_id` `VARCHAR(36) NOT NULL`, `zone_id` `VARCHAR(36) NULL` (NULL이면 테넌트 기본 정책, FK -> `visitor_zones.id` CASCADE)
- `visit_purpose_type` `VARCHAR(60) NOT NULL DEFAULT 'DEFAULT'`
- `approval_policy` `ENUM('HOST_ONLY', 'HOST_AND_SECURITY', 'AUTO') NOT NULL DEFAULT 'HOST_ONLY'`
- `require_device_declaration` `BOOLEAN NOT NULL DEFAULT FALSE` (반입물품 신고 필수)
- `allow_vehicle_registration` `BOOLEAN NOT NULL DEFAULT TRUE` (차량 등록 허용)
- `retention_days` `INT UNSIGNED NOT NULL DEFAULT 180` (90 / 180 / 365 등)
- `is_active` `BOOLEAN NOT NULL DEFAULT TRUE`
- `created_at`, `updated_at` `DATETIME(6)`
- Indexes: `uq_vp_tenant_zone_type (tenant_id, zone_id, visit_purpose_type)`

### 2.4 `visitor_terms` (약관 및 보안서약서 버전 관리)
- `id` `VARCHAR(36) PRIMARY KEY`
- `tenant_id` `VARCHAR(36) NOT NULL`
- `term_type` `ENUM('PRIVACY', 'NDA') NOT NULL`
- `version` `VARCHAR(32) NOT NULL`, `title` `VARCHAR(200) NOT NULL`, `content_html` `MEDIUMTEXT NOT NULL`
- `is_required` `BOOLEAN NOT NULL DEFAULT TRUE`, `is_active` `BOOLEAN NOT NULL DEFAULT FALSE`
- `published_at` `DATETIME(6) NULL`, `created_by` `VARCHAR(36) NULL`, `created_at`, `updated_at` `DATETIME(6)`
- Indexes: `uq_vt_tenant_type_ver (tenant_id, term_type, version)`, `idx_vt_tenant_active (tenant_id, term_type, is_active)`

### 2.5 `visitor_requests` (방문 예약 · 입출입 메인)
- `id` `VARCHAR(36) PRIMARY KEY`
- `tenant_id` `VARCHAR(36) NOT NULL`, `site_id` `VARCHAR(36) NOT NULL`, `zone_id` `VARCHAR(36) NOT NULL`
- `host_user_id` `VARCHAR(36) NOT NULL` (접견인), `created_by` `VARCHAR(36) NULL`
- `reservation_code` `VARCHAR(32) NOT NULL` (예: `VIS-20261214-ABCD`)
- `visit_type` `ENUM('INVITED', 'WALK_IN') NOT NULL DEFAULT 'INVITED'`
- `status` `ENUM('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'CHECKED_IN', 'CHECKED_OUT', 'NO_SHOW') NOT NULL DEFAULT 'REQUESTED'`
- `approval_policy_snapshot` `ENUM('HOST_ONLY', 'HOST_AND_SECURITY', 'AUTO') NOT NULL`
- `host_approved_by` `VARCHAR(36) NULL`, `host_approved_at` `DATETIME(6) NULL`
- `security_approved_by` `VARCHAR(36) NULL`, `security_approved_at` `DATETIME(6) NULL`
- `visitor_name` `VARCHAR(120) NOT NULL`, `visitor_company` `VARCHAR(120) NULL`
- `visitor_email` `VARCHAR(255) NOT NULL`, `visitor_phone` `VARCHAR(64) NOT NULL`
- `purpose` `VARCHAR(500) NOT NULL`, `vehicle_number` `VARCHAR(32) NULL`, `devices_json` `TEXT NULL`
- `planned_start_at` `DATETIME(6) NOT NULL`, `planned_end_at` `DATETIME(6) NOT NULL`
- `qr_token_id` `VARCHAR(64) NULL`, `pass_badge_number` `VARCHAR(64) NULL` (임시 방문증 번호)
- `id_verified` `BOOLEAN NOT NULL DEFAULT FALSE`, `devices_verified` `BOOLEAN NOT NULL DEFAULT FALSE`
- `checked_in_at` `DATETIME(6) NULL`, `checked_in_by` `VARCHAR(36) NULL`
- `checked_out_at` `DATETIME(6) NULL`, `checked_out_by` `VARCHAR(36) NULL`
- `terminated_reason` `VARCHAR(500) NULL` (반려/취소 사유)
- `pii_masked_at` `DATETIME(6) NULL` (자동 파기/마스킹 일시)
- `created_at`, `updated_at` `DATETIME(6)`
- Indexes: `uq_vr_code (tenant_id, reservation_code)`, `idx_vr_status_date (tenant_id, status, planned_start_at)`, `idx_vr_host (tenant_id, host_user_id, planned_start_at)`, `idx_vr_pii_purge (tenant_id, status, pii_masked_at, planned_end_at)`

### 2.6 `visitor_consents` (약관/NDA 동의 기록)
- `id` `VARCHAR(36) PRIMARY KEY`
- `tenant_id` `VARCHAR(36) NOT NULL`, `request_id` `VARCHAR(36) NOT NULL` (FK -> `visitor_requests.id` CASCADE)
- `term_id` `VARCHAR(36) NOT NULL` (FK -> `visitor_terms.id`), `term_type` `ENUM('PRIVACY', 'NDA') NOT NULL`, `term_version` `VARCHAR(32) NOT NULL`
- `agreed` `BOOLEAN NOT NULL DEFAULT TRUE`, `signature_name` `VARCHAR(120) NULL`, `ip_address` `VARCHAR(64) NULL`
- `agreed_at` `DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)`

### 2.7 `visitor_audit_logs` (감사 이력)
- `id` `VARCHAR(36) PRIMARY KEY`
- `tenant_id` `VARCHAR(36) NOT NULL`, `request_id` `VARCHAR(36) NOT NULL` (FK -> `visitor_requests.id` CASCADE)
- `actor_id` `VARCHAR(36) NULL`, `actor_role` `ENUM('HOST', 'SECURITY', 'RECEPTION', 'ADMIN', 'VISITOR', 'SYSTEM') NOT NULL`
- `action` `VARCHAR(64) NOT NULL` (`CREATED`, `HOST_APPROVED`, `SECURITY_APPROVED`, `REJECTED`, `CANCELLED`, `CHECKED_IN`, `CHECKED_OUT`, `NO_SHOW`, `PII_MASKED`, `CONSENT_SIGNED`)
- `from_status` `VARCHAR(32) NULL`, `to_status` `VARCHAR(32) NULL`, `reason` `VARCHAR(500) NULL`, `metadata_json` `TEXT NULL`
- `created_at` `DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)`

### 2.8 `visitor_blacklist` & `visitor_staff_roles`
- `visitor_blacklist`: `id`, `tenant_id`, `visitor_name`, `visitor_email`, `visitor_phone`, `reason`, `is_active`, `created_by`, `created_at`, `updated_at`
- `visitor_staff_roles`: `id`, `tenant_id`, `user_id`, `role_type` (`ENUM('SECURITY_APPROVER', 'RECEPTIONIST')`), `site_id` (`NULL`이면 전 사업장), `created_at`

---

## 3. 상태 머신 전이 매트릭스

| 현재 상태 | 허용 전이 대상 | 실행 조건 / 권한 | 위반 시 HTTP 상태 |
|---|---|---|---|
| `(신규)` | `REQUESTED` 또는 `APPROVED`(`AUTO` 시) | 임직원 초청 또는 현장 Walk-in | `400` / `403` (블랙리스트) |
| `REQUESTED` | `APPROVED` | `HOST_ONLY`: 접견인 또는 관리자 / `HOST_AND_SECURITY`: 1차 접견인 + 2차 보안담당자 모두 승인 시 `APPROVED` 전이 | `403` / `409` |
| `REQUESTED` | `REJECTED` | 접견인, 보안담당자, 관리자 (**`reason` 필수**) | `400` (사유 누락) |
| `REQUESTED` | `CANCELLED` | 접견인(본인), 관리자 (**`reason` 필수**) | `400` / `403` |
| `APPROVED` | `CANCELLED` | 접견인(본인), 관리자 (**`reason` 필수**) | `400` / `403` |
| `APPROVED` | `CHECKED_IN` | `VisitorReceptionUser` 또는 관리자 (방문증/신분증 확인) | `403` / `409` |
| `APPROVED` | `NO_SHOW` | 리셉션 또는 스케줄러 (예약 종료시간 경과 미입실) | `409` |
| `CHECKED_IN` | `CHECKED_OUT` | `VisitorReceptionUser` 또는 관리자 | `403` / `409` |
| `REJECTED`, `CANCELLED`, `CHECKED_OUT`, `NO_SHOW` | `(전이 불가)` | 종료 상태 (Terminal State) | `409 Conflict` |

---

## 4. 경량 서명 토큰 및 PII 보호 규격

1. **외부 방문객 경량 토큰 (`/api/public/visitors/pass/:token`)**:
   - `jsonwebtoken` HS256 (시크릿: `state.config.auth.jwt_secret` + `"visitor-pass-v1"` 도메인 분리)
   - 클레임: `{ jti: qr_token_id, rid: request_id, tid: tenant_id, purpose: "visitor_pass", exp: planned_end_at + 24h }`
   - 검증 실패·만료·`CANCELLED`/`REJECTED` 상태 시 `401 Unauthorized` 또는 `410 Gone` 반환.
2. **개인정보 마스킹 및 자동 파기**:
   - 일반 조회/목록에서 연락처(`010-****-5678`), 이메일(`ho***@example.com`) 마스킹 옵션 제공 (리셉션 체크인·관리자 상세는 원문 조회 가능).
   - `scheduler.rs` 일간 배치: `status IN ('CHECKED_OUT', 'REJECTED', 'CANCELLED', 'NO_SHOW')` AND `pii_masked_at IS NULL` AND `planned_end_at < DATE_SUB(NOW(), INTERVAL retention_days DAY)` 건에 대해 `visitor_name` 일부 마스킹, `visitor_email`/`visitor_phone`/`vehicle_number` 파기(`***`) 후 `pii_masked_at = NOW()` 및 `visitor_audit_logs` 기록.
