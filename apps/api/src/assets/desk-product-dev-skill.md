---
name: desk-product-dev
description: >-
  End-to-end product development workflow using LEMail Desk MCP tools.
  Use when planning a new product (research, architecture, design, development, QA)
  to automatically register a Desk project, 6-stage lanes, task kinds, cycles, modules,
  labels, and tasks — or when checking the Desk trigger lane ('구현대기') to sequentially
  implement, verify, and report reviewed tasks in Antigravity IDE or Antigravity CLI.
---

# LEMail Desk 제품 개발 자동화 워크플로우 (`desk-product-dev`)

이 스킬은 **LEMail Desk** 칸반 보드를 중앙 작업 관리 허브로 사용하여, Antigravity IDE 또는 Antigravity CLI(`agy`)에서 **제품 기획·설계 자동 등록(Mode 1)**부터 **검토 완료 업무의 순차 자동 구현(Mode 2)**까지 일관되게 수행하는 표준 절차입니다.

---

## 사전 조건

1. `lemail` MCP 서버(`@lineedge/lemail-mcp-server` stdio 또는 LEMail 내장 HTTP/SSE `/api/mcp/sse`)가 연결되어 있어야 합니다.
2. `mcp:read` 및 `mcp:write` 권한이 부여된 API 키 또는 계정이 설정되어 있어야 합니다.
3. **담당자(`assigneeIds`) 지정 규약**:
   - 업무 등록 시 담당자(`assigneeIds`)에는 **프로젝트를 생성한 사용자(`project.ownerId`)**가 반드시 포함되어야 합니다.
   - `desk_bootstrap_project`의 `tasks[]` 스키마에는 `assigneeIds`가 포함되지 않으므로, 일괄 생성 직후 응답의 `project.ownerId`(또는 `get_my_profile`로 조회한 현재 사용자 ID)를 확인하여 생성된 각 `tasks[].id`에 대해 `desk_update_task(taskId, assigneeIds=[ownerId, ...])`로 담당자를 후속 배정합니다.
   - 이후 기존 프로젝트에 `desk_create_task`로 업무를 추가 등록할 때도 `desk_get_project_context(projectId)` 등으로 확인한 프로젝트 생성자(`project.ownerId`)를 `assigneeIds`에 반드시 포함해 전달합니다. (다른 멤버를 함께 배정하는 경우에도 프로젝트 생성자 ID를 배열에 포함합니다.)
4. **산출물 첨부파일(`attachments`) 규약**:
   - `자료수집`, `아키텍처`, `디자인` 등 문서/설계 산출물이 생성되는 업무의 경우, 로컬 파일만 남기지 말고 `desk_upload_task_attachment(taskId, fileName="<KEY-N>_<안전한_제목>.md", contentText=...)` (로컬 stdio MCP인 경우 `filePath`도 가능)를 호출해 해당 Desk 업무의 첨부파일로 직접 업로드합니다.

---

## 표준 6단계 레인 및 메타데이터 규약

### 표준 레인 (Desk `status` 매핑 포함)

| 순서 | 기본 레인명 | Desk `status` | 역할 |
|---:|---|---|---|
| 0 | `백로그(검토대기)` | `backlog` | 에이전트가 등록한 기획·설계·개발·QA 업무 대기 (사용자 검토 영역) |
| 1 | `구현대기` | `todo` | **실행 트리거 레인** — 사용자가 검토 완료 후 이 레인으로 이동하면 에이전트가 순차 구현 |
| 2 | `구현중` | `doing` | 에이전트가 현재 선점하여 구현 중인 업무 (동시성 가드: 기본 1건씩 처리) |
| 3 | `리뷰/QA` | `doing` | 에이전트가 구현 및 빌드·테스트 검증 완료 후 자동 이동 (사용자 최종 리뷰) |
| 4 | `완료` | `done` | 사용자 최종 승인 및 머지/릴리즈 완료 |
| 5 | `보류(이슈)` | `backlog` | 구현 실패, 선행 요구사항 불명확, 외부 차단 등으로 에이전트가 중단한 업무 |

### 표준 업무유형 (`taskKinds`)

- `research` / `자료수집` (`#0ea5e9`) — 시장/기술 조사, 요구사항 정리, 레퍼런스 분석
- `architecture` / `아키텍처` (`#8b5cf6`) — 시스템 구조, DB 스키마, API 명세, 인프라 설계
- `design` / `디자인` (`#ec4899`) — UX 플로우, 와이어프레임, 디자인 토큰, UI 컴포넌트 설계
- `development` / `개발` (`#0071e3`, 기본값) — 백엔드/프론트엔드/인프라 기능 구현
- `qa` / `QA` (`#10b981`) — 단위/통합/E2E 테스트, 보안·성능 점검, 릴리즈 검증
- `bug` / `버그` (`#dc2626`) — 결함 수정 및 회귀 검증

### 표준 업무 본문(`notes`) HTML 템플릿 (Quill 웹편집기 호환)

LEMail Desk의 업무 본문은 `QuillEditor`(HTML 웹편집기)로 렌더링되므로, 모든 자동 등록 업무의 `notes`는 순수 마크다운이 아닌 **Quill 호환 구조화 HTML**로 작성합니다.

```html
<h3>목표</h3>
<ul>
  <li>이 업무가 달성해야 하는 핵심 결과물 1~3줄 요약</li>
</ul>
<h3>선행업무 (Depends-On)</h3>
<ul>
  <li>없음 (또는 <code>PROJ-1</code>, <code>PROJ-2</code> 형식의 태스크 키 목록)</li>
</ul>
<h3>대상 파일 / 영역</h3>
<ul>
  <li>생성 또는 수정 예상 경로 (예: <code>src/api/auth.ts</code>, <code>src/pages/login.tsx</code>)</li>
</ul>
<h3>상세 요구사항</h3>
<ul>
  <li>구체적인 기능, 데이터 모델, 예외 처리, UI/UX 요구사항</li>
</ul>
<h3>인수 조건 (Acceptance Criteria)</h3>
<ul>
  <li>☐ 검증 가능한 완료 조건 1</li>
  <li>☐ 검증 가능한 완료 조건 2</li>
</ul>
<h3>검증 방법</h3>
<ul>
  <li>실행할 빌드/린트/테스트 명령어 또는 수동 확인 절차</li>
</ul>
```

---

## 워크스페이스 매핑 파일 (`.agent/desk-project-<projectKey>.json`)

프로젝트 부트스트랩 완료 시 대상 제품 워크스페이스 루트에 `.agent/desk-project-<projectKey>.json`(예: `.agent/desk-project-PROD.json`)을 저장합니다.

```json
{
  "projectId": "<desk-project-uuid>",
  "projectKey": "PROD",
  "projectName": "제품명",
  "lanes": {
    "backlog": "<백로그(검토대기) laneId>",
    "ready": "<구현대기 laneId>",
    "inProgress": "<구현중 laneId>",
    "review": "<리뷰/QA laneId>",
    "done": "<완료 laneId>",
    "blocked": "<보류(이슈) laneId>"
  },
  "execution": {
    "autoCommit": false,
    "commitPrefix": "feat",
    "maxRetries": 2,
    "stopOnFailure": false
  }
}
```

---

## Mode 1: 제품 기획·설계 및 Desk 자동 등록

사용자가 새 제품이나 대규모 기능 개발을 기획·등록해 달라고 요청할 때 다음 순서를 따릅니다.

1. **자료 수집 및 요구사항 분석**
   - 사용자 프롬프트, 기존 코드베이스, 참고 문서/웹 자료를 수집하여 제품 목표, 핵심 사용자 시나리오, 기술 스택, 비기능 요구사항을 정리합니다.
   - **기존 앱 UI/컴포넌트 사전 분석 필수**: 프론트엔드 UI가 포함된 경우 반드시 대상 앱(Console/Desk/Web 등)의 기존 동급 화면 레이아웃(예: Desk `booking`·`board`의 좌측 목록 + 우측 상세 2-Pane 구조, Console `users`·`leave`의 단일 카드 + `TableUtilityButtons` 1단 툴바 + 2단 검색·필터 바 + `pageSize = 10` 하단 페이지네이션 규격)과 공통 UI 컴포넌트(`SearchInput`, `SelectDropdown`, `DatePicker`, `DepartmentTreePanel`, `ToggleSwitch`, `QuillEditor`, `ConsoleModal` 등)를 직접 탐색해, 블루프린트와 각 태스크의 `대상 파일 / 영역`에 **참조할 기존 파일 경로**를 명시합니다.
   - **참조 화면 전체 렌더 구조 완독 원칙**: UI 태스크 설계 전, 대상 앱 내 동급 기준 화면의 `return (...)`(또는 템플릿) 전체를 끝까지 읽어 사이드바 메뉴 규격·상단 헤더·패널 배치·상세 카드 그룹핑 구조를 대조한 뒤 설계에 반영합니다.
   - **루트 레이아웃/셸 경로 분기 확인 필수화**: 새 페이지 라우트를 추가하는 경우 앱 루트 레이아웃/셸의 경로별 여백·Full-bleed 분기(`pathname.startsWith(...)` 등)에 신규 경로가 포함되어야 하는지 사전 점검해 대상 파일 및 요구사항에 명시합니다.
   - **API 권한·역할 범위 일치 검증**: 사용자용 화면과 관리자용 화면을 구분해, 연동할 API가 일반 사용자(본인 허용 포함)용인지 관리자 전용인지 태스크 설계 단계에서 먼저 검증합니다.
2. **블루프린트(설계 계획서) 작성 및 사용자 승인**
   - 바로 Desk에 등록하지 않고, 먼저 아래 항목이 담긴 구조화된 블루프린트를 사용자에게 제시하고 승인을 받습니다.
     - 프로젝트명, 프로젝트 키(영문 대문자 1~5자), 개요
     - 6단계 레인 구성
     - 업무유형(`자료수집`, `아키텍처`, `디자인`, `개발`, `QA`, `버그`)
     - 사이클(예: `Cycle 1 - 기반/설계`, `Cycle 2 - 핵심 MVP`, `Cycle 3 - 고도화/QA`) 및 시작·종료일
     - 모듈(도메인/컴포넌트 단위, 예: `인증/권한`, `핵심 API`, `웹 UI`, `QA/배포`)
     - 라벨(예: `frontend`, `backend`, `db`, `design`, `security`, `p0-mvp`)
     - 전체 업무 목록 (제목, 유형, 우선순위, 사이클, 모듈, 라벨, 담당자(프로젝트 생성자 포함), 선행업무 `Depends-On`, 인수조건 요약)
3. **Desk 일괄 부트스트랩 및 담당자 배정 실행**
   - 사용자가 승인하면 MCP 도구 `desk_bootstrap_project`를 **1회 호출**하여 프로젝트·레인·업무유형·사이클·모듈·라벨·업무를 일괄 생성합니다.
   - 모든 업무는 기본적으로 `백로그(검토대기)` 레인에 배치하며, 구현 순서대로 `sortOrder`를 부여합니다.
   - **담당자 후속 배정 (필수)**: `desk_bootstrap_project`의 `tasks[]`에는 `assigneeIds` 필드가 없으므로, 생성 응답의 `project.ownerId`(미포함 시 `get_my_profile`로 조회한 프로젝트 생성자 ID)를 확인한 뒤 생성된 모든 `tasks[].id`에 대해 `desk_update_task(taskId, assigneeIds=[ownerId, ...])`를 호출해 프로젝트를 생성한 사용자가 담당자에 포함되도록 배정합니다.
   - (기존 프로젝트에 `desk_create_task`로 개별 업무를 추가 등록할 때도 `assigneeIds`에 프로젝트 생성자 `project.ownerId`가 반드시 포함되도록 지정합니다.)
4. **워크스페이스 매핑 파일 저장 및 안내**
   - `desk_bootstrap_project` 응답으로 받은 `project.id`, `project.projectKey`, 각 `lanes` ID를 이용해 대상 워크스페이스에 `.agent/desk-project-<projectKey>.json`을 생성합니다.
   - 사용자에게 등록된 요약(프로젝트 키, 생성된 업무 수, 사이클/모듈 수)을 보고하고, **"LEMail Desk에서 업무를 검토한 뒤 구현할 항목을 `구현대기` 레인으로 옮겨 주세요."**라고 안내합니다.

---

## Mode 2: `구현대기` 레인 업무 순차 자동 구현

사용자가 "Desk 구현대기 업무 진행해줘"라고 지시하거나, `/schedule` 또는 Antigravity CLI 폴링으로 트리거될 때 실행합니다.

### 1단계: 컨텍스트 로드 및 동시성 가드
1. 워크스페이스에서 `.agent/desk-project-<projectKey>.json`을 읽습니다. 파일이 없으면 기존 `.agent/desk-project.json` 또는 `desk_list_projects` + `desk_get_project_context`로 프로젝트를 찾아 매핑을 확인합니다.
2. **`구현중` 레인 선점 확인(중복 실행 방지)**:
   - `desk_list_tasks(projectId, laneId=lanes.inProgress, compact=true)`를 조회합니다.
   - 이미 `구현중` 레인에 업무가 남아 있다면, 이전 실행이 진행 중이거나 비정상 중단된 상태입니다.
     - 주기적 폴링(`/schedule` 등) 실행 중이라면 중복 충돌 방지를 위해 즉시 종료합니다.
     - 사용자의 수동 대화형 실행이라면 해당 업무를 이어서 재개할지 확인합니다.
3. **전체 업무 상태 맵 로드**:
   - `desk_list_tasks(projectId, compact=true, limit=200)`로 프로젝트의 전체 활성 업무를 경량 조회해 `PROJ-N` → `laneId` / `status` 매핑 테이블을 만듭니다 (`Depends-On` 검증 및 대용량 응답 방지용).

### 2단계: 실행 대상 선별 및 정렬
1. `laneId === lanes.ready` (`구현대기`)인 업무만 필터링합니다. 대상이 없으면 "구현대기 레인에 처리할 업무가 없습니다."를 보고하고 종료합니다.
2. 정렬 기준: `sortOrder` 오름차순(칸반 위→아래), 동률 시 `priority` (`urgent` > `high` > `medium` > `low`), 그다음 `taskNumber` 오름차순.
3. **선행업무(`task_relations` 우선 / `Depends-On` 보조) 충족 검사**:
   - **최우선(DB 관계)**: `desk_list_tasks` 응답의 `hasOpenBlockers` / `openBlockerCount`를 1차로 확인하고, 상세 조회(`desk_get_task_detail`)의 `relations.blockedBy` 및 `relations.hasOpenBlockers`를 반드시 검증합니다.
   - `relations.unavailable === true` 또는 `relationsUnavailable === true`로 조회 실패가 반환된 경우, **미차단으로 간주하지 말고** 해당 업무를 건너뛰거나 오류 원인을 보고합니다.
   - **충족 기준**: 백엔드/MCP 기준과 동일하게, 미보관 선행 `blocks` 업무가 `완료`(`status === "done"`) 상태여야 충족으로 인정합니다(`리뷰/QA` 단계는 미완료 블로커로 간주). `desk_move_task_lane` 및 `desk_update_task`도 미완료 블로커가 남아 있으면 `doing`/`review`/`done` 이동을 차단합니다(의도적 강제 우회 시에만 `ignoreBlockers: true` 사용).
   - **보조(하위 호환)**: DB `task_relations`가 등록되지 않은 레거시 업무에 한해, `notes`의 `선행업무 (Depends-On)` 섹션에서 `KEY-숫자` 패턴을 파싱해 `done` 여부를 보조 점검합니다.
   - 선행업무가 미충족이면 해당 업무는 이번 순회에서 건너뛰고(skip), 실행 가능한 다음 독립 업무를 선택합니다. (실행 가능한 업무가 하나도 남지 않으면 미충족 사유를 요약 보고하고 종료)

### 3단계: 단건 구현·검증·기록 루프
선택한 업무 1건에 대해 아래 절차를 수행한 뒤, 2단계로 돌아가 남은 `구현대기` 업무를 연속 처리합니다.

1. **선점 및 시작 기록**:
   - `desk_get_task_detail(taskId, projectId)`를 호출해 최신 본문, **사용자 댓글(`comments`)**, 첨부파일을 모두 읽습니다 (`projectId`는 선택값).
   - `[Antigravity]` 접두어가 없는 사용자 댓글(추가 요구사항·보완 지시·제약 조건)이 있으면 본문과 함께 최우선 구현 요구사항으로 반영합니다.
   - `desk_move_task_lane` 또는 `desk_update_task(taskId, laneId=lanes.inProgress)`로 `구현중` 레인으로 이동하며, **이동 응답에 포함된 최신 `notes`를 다시 확인**하여 사용자가 직전에 추가·수정한 지시사항이 누락되지 않도록 합니다.
   - `desk_add_task_comment(taskId, "🤖 [Antigravity] 구현을 시작합니다.")`를 남깁니다.
2. **구현 및 검증**:
   - 업무 본문(`상세 요구사항`, `인수 조건`)과 **댓글에 추가된 사용자 지시사항**을 빠짐없이 반영하여 코드를 작성·수정합니다.
   - **산출물 문서 첨부 (해당 시)**: 조사 보고서, 아키텍처/API 명세, 설계 문서 등 별도 문서 산출물이 생성된 경우 `desk_upload_task_attachment(taskId, fileName="<KEY-N>_<안전한_제목>.md", contentText=...)` (또는 로컬 파일 `filePath`)로 해당 업무의 첨부파일에 직접 업로드합니다.
   - **UI 일관성 및 백엔드 표준 준수**:
     - **참조 화면 전체 렌더 구조 완독**: UI 태스크 구현 전, 태스크에 명시된 참조 화면(또는 동일 앱 내 동급 기준 화면)의 `return (...)`(또는 템플릿) 전체를 끝까지 읽어 사이드바 메뉴 규격·상단 헤더·패널 배치·상세 카드 그룹핑 구조를 대조한 뒤, 임의의 새 스타일을 만들지 않고 기존 레이아웃·여백·색상 토큰·공통 컴포넌트를 그대로 재사용해 100% 일관되게 구현합니다.
     - **루트 레이아웃/셸 경로 분기 확인**: 새 페이지 라우트를 추가할 때 앱 루트 레이아웃/셸의 경로별 여백·Full-bleed 분기(`pathname.startsWith(...)` 등)에 신규 경로가 포함되어야 하는지 반드시 사전 점검합니다.
     - **API 권한·역할 범위 일치 검증**: 사용자용 화면과 관리자용 화면을 구분해, 연동할 API가 일반 사용자(본인 허용 포함)용인지 관리자 전용인지 구현 및 검증 과정에서 확인합니다.
     - `apps/api`(Rust/Axum/SQLx + MySQL)에서 `SUM()` 집계 쿼리 결과를 `i64`로 디코딩할 때는 MySQL `DECIMAL` 타입 불일치를 방지하기 위해 반드시 `CAST(COALESCE(SUM(...), 0) AS SIGNED)`를 사용합니다.
   - `## 검증 방법` 및 프로젝트 표준 빌드/린트/테스트 명령을 실행하여 통과 여부를 확인합니다. 모노레포 변경 시 공유 타입(`yarn --cwd packages/shared-types build`) → API(`cargo check --manifest-path apps/api/Cargo.toml`) → 프론트엔드(`yarn --cwd apps/console build` 등) 순서로 검증하며, **동일 대상 파일을 수정하는 연속 태스크가 `구현대기`에 함께 등록된 경우 순차 구현 후 최종 빌드·타입검사를 통합 실행**할 수 있습니다.
   - 실패 시 최대 `execution.maxRetries`(기본 2회)까지 원인을 수정하고 재검증합니다.
3. **성공 처리**:
   - 업무 `notes`의 `인수 조건 (Acceptance Criteria)` 섹션에서 검증이 완료된 항목의 미체크(`☐` 또는 `[ ]`)를 체크(`☑` 또는 `[x]`)로 갱신한 뒤 `desk_update_task(taskId, notes=..., laneId=lanes.review)`를 호출해 `리뷰/QA` 레인으로 이동합니다.
   - `.agent/desk-project-<projectKey>.json`의 `execution.autoCommit === true`인 경우에만 `git add` 및 `git commit -m "<commitPrefix>(<projectKey>-<taskNumber>): <title>"`을 수행합니다 (`false`이면 커밋하지 않고 워킹 트리에 유지).
   - `desk_add_task_comment`로 가독성 좋은 일반 텍스트 완료 리포트를 등록합니다 (댓글은 순수 텍스트로 렌더링되므로 `**`, `` ` `` 같은 마크다운 기호를 사용하지 않습니다):
     ```text
     ✅ [Antigravity] 구현 및 검증 완료

     [변경 파일]
     • path/a.ts
     • path/b.ts

     [구현 요약]
     • 핵심 변경 내용 요약

     [검증 결과]
     • 실행한 빌드/테스트 명령 및 통과 여부

     [Git 커밋]
     • 미커밋 - 워킹트리 유지 (autoCommit 활성화 시 커밋 해시)
     ```
   - 완료 리포트 등록 후 `desk_update_task(taskId, laneId=lanes.review, notes=...)`로 `리뷰/QA` 레인 이동과 인수 조건 체크박스 갱신이 모두 반영되었는지 확인합니다.
4. **실패 / 차단 처리**:
   - 재시도 후에도 검증에 실패하거나 요구사항 모호·외부 의존성 누락으로 진행 불가 시:
   - `desk_add_task_comment`로 실패 원인, 오류 로그 요약, 필요한 사용자 조치 사항을 기록합니다.
   - `desk_update_task(taskId, laneId=lanes.blocked)`로 `보류(이슈)` 레인으로 이동합니다.
   - `execution.stopOnFailure === true`이면 루프를 중단하고, 기본값(`false`)이면 이 업무에 의존하지 않는 **다음 독립 업무**를 계속 진행합니다.

### 4단계: 최종 요약 보고
루프 종료 시 처리 결과(성공 건수 → `리뷰/QA`, 실패 건수 → `보류`, 선행 미충족 보류 건수)를 간결하게 요약해 사용자에게 보고합니다.

---

## Mode 3: 주기적 폴링 운영 (Antigravity `/schedule` 또는 CLI)

사용자가 자동 감시 실행을 원할 때 안내·사용하는 패턴입니다.

- **Antigravity IDE 내 주기 실행**: `/schedule` 명령으로 주기(예: 10분마다)를 설정하고 프롬프트에 *"desk-product-dev 스킬의 Mode 2 절차에 따라 현재 워크스페이스의 Desk 구현대기 레인을 확인하고 순차 구현해 줘."*를 지정합니다.
- **Antigravity CLI (`agy`) 반복 실행**: OS 스케줄러(Task Scheduler / cron)에서 대상 프로젝트 경로로 이동해 `agy` CLI에 동일 프롬프트를 전달하여 무인 폴링 워커로 운영할 수 있습니다.
- 동시성 가드(`구현중` 레인 확인) 덕분에 이전 실행이 진행 중이면 다음 주기는 안전하게 건너뜁니다.
