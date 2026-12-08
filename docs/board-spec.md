# LEMail 사내 게시판(Board) 기획 및 정책 명세서

> **연관 프로젝트**: LEMail Desk `BRD` — 사내 게시판 (`BRD-1`)  
> **적용 대상**: `apps/api` (Rust/Axum/SQLx), `apps/desk` (`/board`), `apps/console` (`/boards`), `packages/shared-types`

---

## 1. 서비스 개요 및 목표

LEMail 사내 게시판은 멀티테넌트 그룹웨어 환경에서 전사 공지, 부서별 업무 공유, 질의응답(Q&A), 익명 소통을 지원하는 협업 게시판 서비스입니다.

- **사용자 진입점 (`apps/desk`)**: 기존 업무 데스크(`apps/desk`, 포트 9500)의 `DeskSidebar` 내 `게시판` 메뉴(`/board`)에 통합되며, 로그인한 사용자가 접근 권한을 가진 게시판만 동적으로 노출됩니다.
- **관리자 진입점 (`apps/console`)**: 관리자 콘솔(`apps/console`, 포트 9100)의 `게시판 관리` 메뉴(`/boards`)에서 게시판 생성·수정·정렬·보관, **전사/부서/사용자 단위 접근 권한 설정**, 신고·블라인드 처리 및 스토리지 현황을 관리합니다.
- **멀티테넌트 격리**: 모든 게시판·권한·게시글·댓글·첨부·읽음 기록은 `tenant_id` 단위로 완전히 격리됩니다.

---

## 2. 게시판 유형 (`board_type`) 및 기본 정책

| 유형 코드 | 유형명 | 주요 용도 | 기본 옵션 |
|---|---|---|---|
| `notice` | 공지 게시판 | 전사/부서 공식 공지, 필독 안내 | 상단 고정 허용, 필독(`is_must_read`) 허용, 기본 쓰기 권한은 관리자/지정 작성자 위주 |
| `general` | 일반/부서 게시판 | 팀·부서 업무 공유, 자료실, 사내 자유 게시판 | 댓글/반응/첨부 허용, 말머리 분류 지원 |
| `qna` | Q&A 게시판 | 사내 문의, IT/총무 헬프데스크, 업무 질의응답 | 말머리(예: `미답변`/`답변완료` 또는 카테고리), 댓글·대댓글 기반 응답 |
| `anonymous` | 익명 게시판 | 건의함, 고충 제보, 자유로운 익명 소통 | `allow_anonymous = true` 기본 활성화, 작성자 실명 마스킹 정책 적용 |

### 공통 게시판 속성
- `name`: 게시판 이름 (테넌트 내 필수, 1~100자)
- `slug`: URL 식별용 슬러그 (선택, 영소문자/숫자/하이픈)
- `description`: 게시판 설명
- `icon`, `color`: 사이드바 및 헤더 표시용 아이콘/테마 색상
- `prefixes_json`: 말머리 목록 (예: `["공지", "인사", "IT", "총무"]`)
- 기능 토글: `allow_comments`, `allow_reactions`, `allow_attachments`, `allow_anonymous`, `require_read_receipt`(필독 기능 허용 여부)
- `sort_order`: 사이드바 및 관리자 목록 정렬 순서
- `is_archived`: 보관(비활성화) 여부 — 보관 시 일반 사용자 사이드바·목록에서 숨김 처리되며 기존 데이터는 보존

---

## 3. 접근 권한 모델 (전사 / 부서 / 사용자)

### 3.1 권한 주체 (`subject_type`)
관리자는 각 게시판에 0개 이상의 권한 규칙(`board_permissions`)을 조합하여 부여할 수 있습니다.

| `subject_type` | `subject_id` | 추가 옵션 | 설명 |
|---|---|---|---|
| `tenant` | `NULL` | - | 해당 테넌트 소속 모든 활성(`is_active = TRUE`, `employment_status != 'RESIGNED'`) 사용자에게 적용 |
| `department` | `department.id` | `include_sub_departments` (`BOOLEAN`, 기본 `true`) | 지정 부서 소속 사용자에게 적용. `include_sub_departments = true`인 경우 `department.parent_id` / `department.path` 계층을 따라 모든 하위 부서 소속 사용자에게도 상속 적용 |
| `user` | `user.id` | - | 특정 개별 사용자에게 직접 권한 부여 |

### 3.2 권한 레벨 (`permission_level`)

| 레벨 | 순위 | 허용 동작 |
|---|---:|---|
| `none` (미부여) | 0 | 게시판 목록 미노출, 직접 URL/API 접근 시 `403 Forbidden` |
| `read` | 1 | 게시판 목록/게시글/첨부파일 조회·다운로드, 댓글·대댓글 작성(게시판 허용 시), 반응(좋아요)·북마크·필독 확인, 신고 접수 |
| `write` | 2 | `read`의 모든 권한 + 게시글 작성, 임시저장, 첨부파일/인라인 이미지 업로드, **본인 게시글 수정·삭제** |
| `manage` | 3 | `write`의 모든 권한 + 공지 상단 고정(`is_pinned`), 필독 공지 지정(`is_must_read`), 필독 미열람자 현황 조회, 타인 게시글/댓글 숨김(블라인드)·삭제, 말머리/게시판 운영 관리 |

### 3.3 권한 합산 및 판정 규칙 (`resolve_board_permission`)
1. **테넌트 격리 선행 검증**: 요청 사용자의 `tenant_id`와 게시판의 `tenant_id`가 불일치하면 무조건 `403 Forbidden`.
2. **관리자 전역 권한**: `user.role`이 `SYSTEM_ADMIN`, `TENANT_ADMIN`, `PLATFORM_ADMIN`인 경우 자사 테넌트 내 모든 게시판에 자동으로 `manage` 권한을 부여합니다.
3. **복수 규칙 매칭 시 상위 권한 우선 (Additive Max Rule)**:
   - 사용자의 유효 권한 = `max(전사 규칙, 본인 소속 부서 및 include_sub_departments=true인 상위 부서 규칙들, 본인 개별 사용자 규칙)`
   - 우선순위: `manage (3) > write (2) > read (1) > none (0)`
   - 예: 전사에 `read`, 개발본부(`include_sub_departments=true`)에 `write`, 특정 팀장에게 `manage`를 부여한 경우 → 개발본부 하위 프론트엔드팀원은 `write`, 해당 팀장은 `manage`, 타 부서원은 `read`를 가집니다.
4. **미매칭 기본 거부 (Default Deny)**: 어떤 규칙에도 해당하지 않으면 접근 불가(`none`, `403 Forbidden`)이며 `GET /api/boards` 응답 목록에서도 제외됩니다.

---

## 4. 핵심 기능 정책

### 4.1 읽음 카운트(`view_count`) 및 읽음 처리(1인 1회 유일성 보장)
> **핵심 요구사항**: 사용자 1명이 동일한 게시물을 여러 번 열람하더라도 **읽음 카운트(`view_count`)와 읽음 처리(`board_post_reads`)는 최초 1회만 증가·기록**되어야 합니다.

- **DB 제약**: `board_post_reads` 테이블에 `UNIQUE KEY uq_board_post_reads (post_id, user_id)`를 설정합니다.
- **원자적 처리 규칙**:
  1. 인증된 사용자가 게시글 상세(`GET /api/boards/:boardId/posts/:postId`)를 열람하면, `INSERT IGNORE INTO board_post_reads (id, tenant_id, post_id, user_id, read_at)`를 실행합니다.
  2. `rows_affected() == 1` (해당 사용자의 최초 열람)인 경우에만 `UPDATE board_posts SET view_count = view_count + 1 WHERE id = ?`를 실행합니다.
  3. 이미 열람 기록이 있는 사용자가 동일 게시물을 재열람(새로고침, 재방문 등)하는 경우 `rows_affected() == 0`이므로 `view_count`는 증가하지 않으며, 최초 `read_at`은 변경하지 않습니다. (필요 시 `last_read_at`만 선택 갱신 가능)
- **임시저장(`is_draft = true`) 제외**: 임시저장 게시글 조회 시에는 읽음 기록 및 조회수를 증가시키지 않습니다.

### 4.2 상단 고정 공지 및 필독(읽음 확인)
- **상단 고정(`is_pinned`)**:
  - `manage` 권한자(또는 공지 게시판 쓰기 권한자 중 정책 허용 시)만 설정/해제할 수 있습니다.
  - 게시판 목록 조회 시 `is_pinned DESC, published_at DESC` 순으로 최상단에 고정 노출됩니다.
- **필독 공지(`is_must_read`)**:
  - 필독으로 지정된 게시글은 `apps/desk` `/board` 홈 상단 미확인 필독 영역에 강조 표시됩니다.
  - 사용자가 게시글 상세에서 **"읽음 확인(필독 확인)"** 버튼을 클릭하면 `board_post_reads.acknowledged_at`에 확인 시각이 기록됩니다(1인 1회 멱등 처리).
  - 게시글 작성자 및 `manage` 권한자는 확인자 목록과 미확인 대상 인원 현황을 조회할 수 있습니다.

### 4.3 말머리(카테고리 태그) 및 임시저장
- **말머리(`prefix`)**: 게시판 설정(`prefixes_json`)에 등록된 말머리 중 1개를 선택하여 분류 및 필터링에 활용합니다.
- **임시저장(`is_draft`)**:
  - 작성 중인 게시글을 임시저장할 수 있으며, 본인에게만 `/drafts` 목록으로 노출됩니다.
  - 발행(게시) 전환 시 `is_draft = false`, `published_at = CURRENT_TIMESTAMP`로 전환됩니다.

### 4.4 익명 게시판 작성자 마스킹 및 감사 정책
- 게시판의 `allow_anonymous = true`일 때 게시글/댓글에 `is_anonymous = true`를 선택할 수 있습니다.
- **일반 사용자 API 응답**: `authorId`는 `null`로 마스킹하고 `authorName = "익명"`, `authorDepartment = null`, `authorEmail = null`로 반환하며, 본인 글 수정/삭제 UI 판별을 위해 `isMine: boolean`만 제공합니다.
- **DB 저장 및 감사/신고 추적**: `board_posts.author_id` 및 `board_comments.author_id`에는 실제 `user.id`를 저장하여 본인 수정/삭제 검증 및 법적·사내 규정 위반 신고 시 `SYSTEM_ADMIN` 감사 대응이 가능하도록 유지합니다. (일반 관리자 화면에서도 불필요한 실명 노출은 최소화하고 신고 감사 로그에서만 제한적으로 확인)

### 4.5 댓글·대댓글, 반응, 북마크
- **댓글/대댓글**: 최대 2단계 계층(`parent_id`가 `NULL`인 루트 댓글 + 1단계 대댓글)을 지원합니다.
  - 대댓글이 존재하는 부모 댓글이 삭제되면 레코드를 물리 삭제하지 않고 `deleted_at`을 설정하여 UI에 `"삭제된 댓글입니다."`로 표시하고 하위 대댓글의 문맥을 보존합니다.
- **반응(좋아요/이모지)**: `(post_id, user_id, emoji)` 유니크 키 기반 토글 방식으로 동작하며 `board_posts.reaction_count`를 동기화합니다.
- **북마크**: 사용자별 관심 게시글을 저장하고 `/board` 홈의 북마크 탭에서 모아볼 수 있습니다.

### 4.6 신고 및 블라인드(숨김) 정책
- `read` 이상 권한자는 부적절한 게시글 또는 댓글을 사유와 함께 신고(`board_reports`)할 수 있습니다. (동일 대상 중복 신고 방지)
- 관리자(`SYSTEM_ADMIN` / `TENANT_ADMIN`)는 `apps/console` `/boards`의 **신고·숨김 관리** 탭에서 신고 내역을 검토하고 **블라인드(숨김)**, **숨김 해제**, **기각**을 처리합니다.
- 블라인드 처리(`is_blinded = true`)된 게시글/댓글은 일반 사용자에게 본문 대신 `"관리자에 의해 숨김 처리된 게시물입니다."` 안내 문구로 대체 표시됩니다.

### 4.7 첨부파일 보안 및 테넌트 통합 스토리지 규약
LEMail 플랫폼의 **테넌트 통합 스토리지 용량 관리 규약**을 준수합니다.

- **서비스 코드**: `service_code = "board"` (`tenant_service_storage` 및 `tenant_usage_counters.storage_used_bytes` 동시 관리)
- **업로드 전 차단 (필수)**:
  - 파일(일반 첨부 및 에디터 인라인 이미지) 저장 직전 반드시 `entitlement::check_storage_quota(&state, &tenant_id, add_bytes)`를 호출합니다.
  - 테넌트 통합 한도 초과 시 디스크 저장 없이 **`403 Forbidden`**으로 차단하고 명확한 용량 초과 메시지를 반환합니다.
- **사용량 증감 반영 (필수)**:
  - 파일 저장 확정 시 `entitlement::adjust_service_storage_usage(&state, &tenant_id, "board", +size_bytes, +1)` 호출
  - 첨부파일 개별 삭제 또는 게시글 영구 삭제 시 물리 파일 삭제와 함께 `adjust_service_storage_usage(&state, &tenant_id, "board", -size_bytes, -count)` 호출
- **보안 정책**:
  - 단일 파일 기본 최대 크기: 25MB (게시글당 최대 10개 첨부, 추후 테넌트 설정 확장 가능)
  - 위험 실행 확장자 차단: `.exe`, `.bat`, `.cmd`, `.sh`, `.ps1`, `.msi`, `.dll`, `.scr`, `.vbs`, `.js`
  - 파일명 Path Traversal 제거 및 UUID 기반 물리 파일명 저장 (`<storage_root>/board/<tenant_id>/<board_id>/<uuid>`)
  - 첨부파일 다운로드 시 해당 게시판의 `read` 이상 권한을 매 요청마다 재검증
  - 게시글 HTML 본문은 저장 전 XSS Sanitization 적용 (`<script>`, `<iframe>`, `on*` 이벤트 핸들러, `javascript:` URI 제거)

---

## 5. 사용자 및 관리자 시나리오

### 5.1 사용자 시나리오 (`apps/desk` `/board`)
1. **사이드바 탐색**: `DeskSidebar`의 `게시판` 메뉴를 펼치면 `전체 최신글(/board)`과 내가 `read` 이상 권한을 가진 게시판 목록이 표시됩니다.
2. **필독 공지 확인**: `/board` 홈 상단에 미확인 필독 공지가 노출되며, 클릭하여 열람 후 `필독 확인` 버튼을 눌러 확인 완료 처리합니다. (동일 글을 여러 번 열람해도 조회수는 1회만 증가)
3. **게시글 작성 및 첨부**: `write` 이상 권한이 있는 게시판에서 `글쓰기` 버튼으로 이동하여 `QuillEditor`로 본문 작성, 인라인 이미지·첨부파일 업로드, 말머리/임시저장/익명 옵션을 설정해 발행합니다.
4. **소통 및 검색**: 말머리·키워드·기간으로 게시글을 검색하고, 댓글/대댓글, 좋아요 반응, 북마크, 부적절 게시물 신고를 수행합니다.

### 5.2 관리자 시나리오 (`apps/console` `/boards`)
1. **게시판 생성·구성**: `ConsoleSidebar` → `게시판 관리`에서 새 게시판을 생성하고 유형(`notice`/`general`/`qna`/`anonymous`), 말머리, 기능 옵션(댓글/반응/첨부/익명/필독) 및 정렬 순서를 설정합니다.
2. **권한 관리 (전사/부서/사용자)**:
   - 전사 기본 권한(`없음`/`읽기`/`쓰기`)을 설정합니다.
   - 조직도(`DepartmentTreePanel`)에서 특정 부서를 선택하고 `하위 부서 포함` 여부와 권한(`read`/`write`/`manage`)을 부여합니다.
   - 개별 사용자를 검색하여 특정 작성자 또는 게시판 관리자(`manage`) 권한을 부여합니다.
3. **운영 및 모니터링**:
   - 접수된 신고 목록을 검토하여 블라인드(숨김) 처리하거나 복구합니다.
   - 스토리지 관리 화면에서 `board`(사내 게시판) 서비스의 용량 사용량과 파일 수를 확인합니다.

---

## 6. 후속 태스크 연계 기준
- **`BRD-2` (DB 스키마)**: 본 문서의 `board_post_reads(post_id, user_id)` 유니크 제약, `board_permissions(subject_type, subject_id, include_sub_departments, permission_level)` 구조, `tenant_id` 인덱스를 `apps/api/src/db/mod.rs` 멱등 DDL로 구현합니다.
- **`BRD-3` (공유 타입/OpenAPI)**: 본 문서의 Enum/DTO 및 `entitlement` `"board"` 피처 계약을 `packages/shared-types`와 `apps/api`에 반영합니다.
- **`BRD-4` (UX/UI 설계)**: 본 문서의 `apps/desk` 사용자 시나리오와 `apps/console` 관리자 시나리오를 화면 와이어프레임과 컴포넌트 명세로 구체화합니다.
