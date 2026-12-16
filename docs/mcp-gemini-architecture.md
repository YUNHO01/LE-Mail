# LEMail MCP Streamable HTTP & OAuth 2.1 (Gemini Agent 연동) 설계 명세

본 문서는 기존 LEMail MCP(`GET /api/mcp/sse`, `POST /api/mcp/messages`, `@lineedge/lemail-mcp-server` Stdio) 하위 호환성을 유지하면서 Google Gemini Custom Apps (Connected Apps) 연동을 공식 지원하기 위한 아키텍처, DB 스키마, API, 토큰/스코프 정책을 정의합니다.

---

## 1. 전송 계층 공존 구조 (Transport Coexistence)

| 구분 | 엔드포인트 / 방식 | 대상 클라이언트 | 비고 |
|---|---|---|---|
| **Streamable HTTP (신규)** | `POST /api/mcp`, `GET /api/mcp`, `DELETE /api/mcp` | Gemini Custom Apps, 최신 MCP 클라이언트 | 단일 엔드포인트, `Mcp-Session-Id` 헤더, `notifications/*` -> `202 Accepted` |
| **Legacy SSE (유지)** | `GET /api/mcp/sse`, `POST /api/mcp/messages` | 기존 SSE MCP 클라이언트 | 하위 호환성 100% 유지 |
| **Stdio Proxy (유지)** | `packages/mcp-server` (`@lineedge/lemail-mcp-server`) | Antigravity IDE, Claude Desktop, CLI | REST API 호출 방식 유지 |
| **Health Check** | `GET /api/mcp/health` | 모니터링/진단 | `endpoints.streamableHttp: "/api/mcp"` 필드 추가 |

### Streamable HTTP 프로토콜 규칙
- `initialize` 요청 시 클라이언트의 `protocolVersion`을 협상하되, 기본 응답 버전은 `2025-03-26` (또는 `2024-11-05` 하위 호환)으로 반환합니다.
- `notifications/*` (예: `notifications/initialized`) 또는 `id`가 없는 JSON-RPC Notification 요청에 대해서는 본문 없이 `202 Accepted`를 반환합니다.
- `POST /api/mcp` 응답 헤더에 `Mcp-Session-Id`를 포함하며, `DELETE /api/mcp`는 세션을 정상 종료(`200 OK` 또는 `204 No Content`)합니다.
- `GET /api/mcp`는 서버 푸시(SSE) 또는 `405 Method Not Allowed` / Keep-Alive SSE 스트림을 지원합니다.

---

## 2. OAuth 2.1 DB 스키마 (`apps/api/src/db/mod.rs`)

기존 `integration_api_key`와 동일한 `VARCHAR(36)` UUID PK 및 `utf8mb4_unicode_ci` 규칙을 따릅니다.

```sql
CREATE TABLE IF NOT EXISTS `oauth_clients` (
  `id` VARCHAR(36) PRIMARY KEY,
  `client_id` VARCHAR(120) NOT NULL UNIQUE,
  `client_secret_hash` VARCHAR(64) NULL,
  `client_name` VARCHAR(200) NOT NULL,
  `redirect_uris` JSON NOT NULL,
  `grant_types` JSON NOT NULL,
  `response_types` JSON NOT NULL,
  `token_endpoint_auth_method` VARCHAR(40) NOT NULL DEFAULT 'none',
  `is_dynamic` BOOLEAN NOT NULL DEFAULT TRUE,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_oauth_clients_cid` (`client_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `oauth_authorization_codes` (
  `code_hash` VARCHAR(64) PRIMARY KEY,
  `client_id` VARCHAR(120) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `tenant_id` VARCHAR(36) NOT NULL,
  `redirect_uri` VARCHAR(500) NOT NULL,
  `scopes` JSON NOT NULL,
  `code_challenge` VARCHAR(128) NOT NULL,
  `code_challenge_method` VARCHAR(16) NOT NULL DEFAULT 'S256',
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_oauth_codes_user` (`user_id`, `expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `oauth_refresh_tokens` (
  `id` VARCHAR(36) PRIMARY KEY,
  `token_hash` VARCHAR(64) NOT NULL UNIQUE,
  `client_id` VARCHAR(120) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `tenant_id` VARCHAR(36) NOT NULL,
  `scopes` JSON NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `revoked_at` DATETIME NULL,
  `last_used_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_oauth_rt_user_client` (`user_id`, `client_id`),
  INDEX `idx_oauth_rt_hash` (`token_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 만료 및 보안 정책
- **Authorization Code**: 유효기간 **5분**, 일회용(`used_at` 기록 후 재사용 시 거부).
- **Access Token (JWT)**: 기존 `jwt_expires_in` 설정을 따르며 `is_mcp: true`, `scopes: Vec<String>`, `client_id: Option<String>` 포함.
- **Refresh Token**: 유효기간 **30일**, 사용 시 토큰 로테이션(기존 토큰 `revoked_at` 처리 + 신규 토큰 발급).
- **Redirect URI 허용 정책**:
  - Gemini 공식 Redirect URI: `https://vertexaisearch.cloud.google.com/oauth-redirect`
  - DCR(`POST /api/oauth/register`) 시 `https://` 스킴 또는 로컬 개발용 `http://localhost` / `http://127.0.0.1`만 허용하며, `javascript:`, `data:`, 와일드카드(`*`)는 차단합니다.

---

## 3. JWT 클레임 확장 및 하위 호환 토큰 전략

### `JwtClaims` 확장 (`apps/api/src/middleware/auth.rs`)
```rust
pub struct JwtClaims {
    pub sub: String,
    #[serde(default = "default_tenant_id")]
    pub tenant_id: String,
    pub email: String,
    pub role: String,
    pub exp: usize,
    #[serde(default)]
    pub is_mcp: bool,
    #[serde(default)]
    pub scopes: Vec<String>,
    #[serde(default)]
    pub client_id: Option<String>,
}
```

### 하위 호환성 규칙
1. **일반 웹 로그인 JWT** (`is_mcp == false`, `scopes.is_empty()`): 기존과 동일하게 전체 권한 허용.
2. **API Key 교환 JWT** (`/api/auth/api-keys/exchange`): `integration_api_key.scopes`를 JWT `scopes`에 그대로 포함해 발급.
3. **OAuth 2.1 Access Token**: 동의 화면에서 사용자가 승인한 `scopes`(`mcp:read`, `mcp:write`)를 포함.
4. **레거시 토큰 호환**: `scopes` 클레임이 비어 있는 기존 발급 `is_mcp: true` 토큰은 마이그레이션 기간 동안 `mcp:read` 기본 허용(단, 명시적으로 `scopes`가 존재하는 경우 엄격 검사).
5. **연결 해지 즉시 반영**: `client_id`가 있는 OAuth 토큰은 해당 `(user_id, client_id)`의 활성 `oauth_refresh_tokens` 존재 여부 또는 해지 여부를 확인해 연결 해제 시 즉시 차단 가능하도록 설계합니다.

---

## 4. `mcp:read` / `mcp:write` 스코프별 도구 매핑표

| 스코프 | 대상 MCP 도구 |
|---|---|
| `mcp:read` | `get_my_profile`, `list_folders`, `list_mails`, `search_mails`, `get_mail_detail`, `search_contacts`, `list_company_users`, `list_calendars`, `list_events`, `desk_list_projects`, `desk_get_project_context`, `desk_list_tasks`, `desk_get_task_detail`, `visitor_list_meta`, `visitor_list_requests`, `visitor_reception_dashboard` |
| `mcp:write` | `mark_mail_read`, `toggle_mail_star`, `move_mail`, `delete_mail`, `report_spam`, `create_draft`, `send_mail`, `create_folder`, `create_contact`, `create_event`, `update_event`, `desk_bootstrap_project`, `desk_create_task`, `desk_update_task`, `desk_move_task_lane`, `desk_archive_task`, `desk_upload_task_attachment`, `desk_add_task_comment`, `desk_update_task_comment`, `desk_delete_task_comment`, `desk_create_lane`, `desk_create_task_kind`, `desk_create_cycle`, `desk_create_module`, `desk_create_label`, `visitor_create_invite`, `visitor_approve_request`, `visitor_reject_request`, `visitor_cancel_request` |

---

## 5. OAuth 2.1 엔드포인트 명세

- `GET /.well-known/oauth-protected-resource` — Protected Resource Metadata (RFC 9728)
- `GET /.well-known/oauth-authorization-server` — Authorization Server Metadata (RFC 8414)
- `POST /api/oauth/register` — Dynamic Client Registration (RFC 7591)
- `GET /api/oauth/authorize` — 인가 요청 검증 후 프론트엔드 `/oauth/consent`로 리다이렉트
- `POST /api/oauth/authorize/approve` — 로그인 사용자의 동의 승인 후 `code` + `state` 생성
- `POST /api/oauth/token` — `authorization_code` (PKCE `S256` 검증) 및 `refresh_token` 처리
- `GET /api/oauth/connections` — 사용자별 연결된 OAuth 앱 목록 조회
- `DELETE /api/oauth/connections/{clientId}` — 연결 해제 및 Refresh Token 일괄 폐기
