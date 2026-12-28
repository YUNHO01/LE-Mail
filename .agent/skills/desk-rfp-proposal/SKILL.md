---
name: desk-rfp-proposal
description: >-
  End-to-end RFP analysis, bid/proposal preparation, and post-award PM & delivery
  handover workflow using LEMail Desk MCP tools. Use when analyzing an RFP (제안요청서)
  to extract schedule, evaluation criteria, Fit-Gap matrix, and requirements (RTM),
  registering and drafting proposal deliverables on a Desk board, or transitioning a
  won proposal into post-award PM milestones and `desk-product-dev` implementation tasks.
---

# LEMail Desk RFP 제안 준비 및 수주 후 프로젝트 전환 통합 워크플로우 (`desk-rfp-proposal`)

이 스킬은 **LEMail Desk**를 중심으로 하나의 제안요청서(RFP)를 **수주 전 제안 준비(Pre-Award)**부터 **수주 확정 후 프로젝트 수행·개발 이관(Post-Award Handover)**까지 단절 없이 관리하는 통합 표준 절차입니다.

- **핵심 가치**: 제안 시 추출·분류한 요구사항 목록(RTM)과 Fit-Gap 결과를 버리지 않고, 수주 후 **PM/문서/보안/검수 트랙**과 **제품 커스터마이징·연동 개발 트랙(`desk-product-dev` 연계)**으로 그대로 승계합니다.

---

## 사전 조건 및 MCP 규약

1. `lemail` MCP 서버(`@lineedge/lemail-mcp-server` stdio 또는 LEMail 내장 HTTP/SSE `/api/mcp/sse`)가 연결되어 있어야 합니다.
2. `mcp:read` 및 `mcp:write` 권한이 부여된 API 키 또는 계정이 설정되어 있어야 합니다.
3. **담당자(`assigneeIds`) 지정 규약**:
   - `desk_bootstrap_project`의 `tasks[]` 스키마에는 `assigneeIds`가 포함되지 않으므로, 일괄 생성 직후 응답의 `project.ownerId`(또는 `get_my_profile`로 조회한 생성자 ID)를 포함해 `desk_update_task(taskId, assigneeIds=[ownerId, ...])`로 후속 배정합니다.
   - 기존 프로젝트에 `desk_create_task`로 추가 등록할 때도 프로젝트 소유자/멤버만 배정 가능하므로, `list_company_users` / `search_contacts`로 확인한 사내 ID 중 프로젝트 멤버를 지정합니다.
4. **산출물 첨부파일(`attachments`) 규약**:
   - 제안서 섹션 초안, 요구사항 조견표(O/X), Fit-Gap 매트릭스, 사업수행계획서 초안 등 작성된 산출물은 로컬 파일만 남기지 말고 반드시 `desk_upload_task_attachment(taskId, fileName="<KEY-N>_<안전한_제목>.md", contentText=...)`로 해당 Desk 업무에 직접 업로드합니다.
5. **본문(`notes`) 및 댓글(`content`) 포맷 규약**:
   - `notes`: `QuillEditor` 호환 구조화 HTML (`<h3>`, `<ul>`, `<li>`, `<blockquote>`, `<code>`, `<table>`) 사용.
   - `desk_add_task_comment`: 순수 텍스트로 렌더링되므로 `**`, `` ` `` 같은 마크다운 기호 사용 금지.

---

## 실제 LEMail Desk UI 필드 매핑 규칙

| Desk UI 필드 | RFP 제안·수주 통합 매핑 | MCP 파라미터 / API 필드 |
|---|---|---|
| **제목** | `[요구사항ID/목차] 산출물 또는 수행 단위` | `title` |
| **상태(레인)** | 6단계 통합 흐름 (`분석/접수` ~ `완료`, `보류(이슈)`) | `laneId` / `laneName` |
| **유형** | RFP 통합 6종 (`RFP분석`, `제안작성`, `입찰/계약`, `사업관리`, `구축/연동`, `이슈/리스크`) | `kind` / `kindName` |
| **모듈(에픽)** | 제안/사업 영역 (예: `입찰/행정`, `요구사항/아키텍처`, `제안서작성`, `보안/컴플라이언스`, `PM/검수`) | `moduleId` / `moduleName` |
| **사이클** | 추진 단계 (`제안-분석/전략`, `제안-집필/제출`, `수주-착수/설계`, `수주-구축/테스트`, `수주-검수/안정화`) | `cycleId` / `cycleName` |
| **우선순위** | 과락/배점/마감 임박도 기준 (`urgent` \| `high` \| `medium` \| `low`) | `priority` |
| **마감일** | 입찰 마감·발표일·계약 후 4주·검수 2주 전 등 역산 절대 날짜 (`YYYY-MM-DD`) | `dueDate` |
| **라벨** | `과락주의`, `필수요건`, `커스터마이징`, `외부도입(OEM)`, `보안특약`, `개발이관대상` 등 | `labelIds` / `labelNames` |
| **선후행 관계** | DB 관계 (`blockedByTaskIds` / `blocksTaskIds`) + 본문 `Depends-On` 병행 | `task_relations` |

---

## 표준 6단계 레인 및 업무유형 규약

### 표준 레인 (Desk `status` 매핑 포함)

> **주의**: `desk_bootstrap_project` 호출 시 `lanes`를 생략하면 개발용 기본 레인(`구현대기` 등)이 생성되므로, 반드시 아래 6단계 `lanes` 배열을 명시해 호출합니다.

| 순서 | 기본 레인명 | Desk `status` | 역할 |
|---:|---|---|---|
| 0 | `분석/접수` | `backlog` | RFP에서 추출한 요구사항·제안항목·수주과제 대기 (담당자 검토 및 Fit-Gap 확정) |
| 1 | `초안/실행대기` | `todo` | **실행 트리거 레인** — 사용자가 이동하면 에이전트가 분석표·제안서·PM 산출물 초안 작성 |
| 2 | `진행중` | `doing` | 에이전트가 선점하여 처리 중인 업무 (동시성 가드: 기본 1건씩 처리) |
| 3 | `검토/승인` | `review` | 에이전트가 산출물 첨부 후 이동 (제안 PM/현업 최종 검토) |
| 4 | `완료` | `done` | 검토·제출·이행 완료 |
| 5 | `보류(이슈)` | `blocked` | 필수 자료 누락, 기술 검토 미확정, 라이선스/정책 확인 필요 등으로 보류 |

*(호환 참고: 구버전 Desk 환경에서 `review`/`blocked` status가 제한될 경우 각각 `doing`/`backlog`로 매핑합니다.)*

### 표준 업무유형 (`taskKinds`)

- `rfp_analysis` / `RFP분석` (`#0ea5e9`) — 요구사항 추출, 평가기준/과락 분석, Fit-Gap 판정
- `proposal` / `제안작성` (`#8b5cf6`, `isDefault: true`) — 제안서 목차별 집필, 조견표, 평가항목 매핑표, 발표자료
- `bid_admin` / `입찰/계약` (`#f59e0b`) — 입찰참가신청서, 보증보험, 실적증명, 가격입찰, 계약 구비서류
- `pm_delivery` / `사업관리` (`#10b981`) — 사업수행계획서, 보안특약/서약서, 검수계획서, 매뉴얼/교육, 완료보고서
- `dev_handover` / `구축/연동` (`#0071e3`) — 커스터마이징·외부연동 개발 (`desk-product-dev` 연계 대상)
- `risk_issue` / `이슈/리스크` (`#dc2626`) — 필수요건 미충족, 과락 위험, 지체상금/일정 리스크 대응

### QuillEditor 호환 `내용(notes)` HTML 템플릿

```html
<h3>목표 및 산출물</h3>
<ul>
  <li>작성할 문서 또는 수행 결과물 (예: 제안서 4장 시스템 구성 방안 초안, 최소구비요건 O/X 조견표 등)</li>
</ul>
<h3>관련 RFP 근거 (요구사항 ID / 평가항목)</h3>
<ul>
  <li>요구사항 ID: <code>FUR-011-02</code>, <code>COR-002-01</code> (또는 평가부문: 프로젝트 전략 - 수행방안)</li>
</ul>
<h3>선행업무 (Depends-On)</h3>
<ul>
  <li>없음 (또는 <code>RFP-1</code>, <code>RFP-2</code>)</li>
</ul>
<h3>상세 수행 내용 및 Fit-Gap 메모</h3>
<ul>
  <li>핵심 요구사항, 제약조건, 자사 제품 기본지원/커스터마이징/OEM 구분 등</li>
</ul>
<h3>완료 기준 (Checklist)</h3>
<ul>
  <li>☐ 필수 요구사항 누락 없이 반영</li>
  <li>☐ 모호한 표현("~할 수도 있다") 제거 및 근거자료 명시</li>
</ul>
```

---

## 워크스페이스 매핑 및 RTM 데이터 (`.agent/desk-project-<projectKey>.json`)

프로젝트 부트스트랩 시 워크스페이스 루트에 `.agent/desk-project-<projectKey>.json`을 저장하며, **수주 전환 시 재사용할 RTM 요약 정보**를 함께 관리합니다(또는 대표 분석 태스크에 `RTM_<projectKey>.json` 첨부).

```json
{
  "projectId": "<desk-project-uuid>",
  "projectKey": "RFP26",
  "projectName": "사업명",
  "phase": "pre-award",
  "lanes": {
    "backlog": "<분석/접수 laneId>",
    "ready": "<초안/실행대기 laneId>",
    "inProgress": "<진행중 laneId>",
    "review": "<검토/승인 laneId>",
    "done": "<완료 laneId>",
    "blocked": "<보류(이슈) laneId>"
  },
  "rfpMeta": {
    "client": "발주기관명",
    "submissionDeadline": "YYYY-MM-DD",
    "completionDeadline": "YYYY-MM-DD",
    "evaluationSplit": "기술 90 / 가격 10"
  },
  "execution": {
    "outputDir": "outputs",
    "maxRetries": 2,
    "stopOnFailure": false
  }
}
```

---

## Mode 1: RFP 정밀 분석 및 제안 준비 보드 등록 (Pre-Award)

사용자가 제안요청서(PDF/문서/텍스트)를 제공하며 분석 및 제안 준비 등록을 요청할 때 실행합니다.

1. **RFP 5대 핵심 영역 파싱**
   - **① 사업 개요 및 주요 계약조건**: 사업명, 발주기관, 완료기한, 지체상금률, 계약/하자보증, 무상 보수기간, 라이선스 조건.
   - **② 추진 일정 및 제출서류**: 제안서 접수 마감, 평가/발표 일정, 입찰보증금, 필수 서식(신청서, 실적증명, 가격입찰서 등).
   - **③ 업체 선정 및 평가 기준**: 기술/가격 배점 비율, 과락 기준(항목별 최소 점수, 총점 기준), 평가항목별 가중치 및 평가기준.
   - **④ 제안서 양식 목차**: 발주처 지정 제안서 목차, 조견표(O/X), 평가항목 관련 페이지 매핑표 요구 여부.
   - **⑤ 상세 요구사항 목록 및 Fit-Gap 초벌 판정**:
     - 모든 요구사항 ID(`ECR`, `FUR`, `TER`, `PMR`, `QUR`, `OMR`, `SER`/`SEC`, `COR`, `TSR` 등)를 추출.
     - 각 항목을 `기본지원` / `커스터마이징` / `외부도입(OEM)` / `문서·정책대응`으로 분류하고, 수주 후 트랙(`pm_doc` vs `dev_impl`)을 태깅.

2. **제안 준비 블루프린트 제시 및 사용자 승인**
   - Desk에 바로 등록하지 않고, 먼저 아래 내용을 사용자에게 요약 보고하고 승인을 받습니다.
     - RFP 핵심 요약 (마감일, 과락 조건, 주요 리스크, 외부 솔루션 도입 필요 항목)
     - 제안 준비 사이클(예: `C1. RFP 분석·전략`, `C2. 제안서 집필·조견표`, `C3. 입찰서류·발표준비`)
     - 모듈 및 WBS 태스크 목록 (제출마감일 역산 `dueDate` 포함)

3. **Desk 일괄 부트스트랩 및 RTM 첨부**
   - 승인 후 `desk_bootstrap_project` 1회 호출 + `desk_update_task`로 담당자 배정 + `.agent/desk-project-<projectKey>.json` 저장.
   - 추출한 전체 요구사항 Fit-Gap/RTM 마스터 문서(`RTM_<projectKey>_원본분석.md` 및/또는 `.json`)를 `RFP분석` 대표 태스크에 `desk_upload_task_attachment`로 업로드.
   - **"LEMail Desk `분석/접수` 레인에서 Fit-Gap 결과를 검토하신 뒤, 초안 작성이 필요한 항목을 `초안/실행대기` 레인으로 옮겨 주세요."**라고 안내.

---

## Mode 2: `초안/실행대기` 레인 순차 자동 처리 (제안서·조견표·PM 산출물 작성)

1. **컨텍스트 로드 및 동시성 가드**: `진행중`(`lanes.inProgress`) 레인에 선점된 업무가 있으면 폴링 시 즉시 종료.
2. **정렬 및 선행조건 확인**: `dueDate` 임박/지연 → `sortOrder` → `priority` 순으로 정렬하고, `task_relations`(`hasOpenBlockers`) 및 본문 `Depends-On` 충족 여부 확인.
3. **단건 초안 작성 및 업로드**:
   - `desk_get_task_detail`로 본문·댓글·첨부파일 확인 후 `진행중` 이동 및 시작 댓글 기록.
   - 업무 성격에 맞는 실무 산출물 작성:
     - `제안작성`: 발주처 제안서 양식과 평가기준을 반영한 섹션별 초안, **주요계약조건/최소구비요건 O/X 조견표**, **평가항목 매핑표**
     - `입찰/계약`: 제출서류·보증보험·날인/밀봉 체크리스트
     - `사업관리`: 사업수행계획서 초안, 보안관리계획서, 검수시험계획서, 교육계획서 등
   - `desk_upload_task_attachment`로 산출물 업로드 후 순수 텍스트 완료 리포트 댓글 등록 + `검토/승인` 레인 이동.
4. **보류 처리**: 필수 의사결정(가격, 투입인력 명단, 외부 견적 등) 미확정 시 사유를 댓글로 남기고 `보류(이슈)` 이동.

---

## Mode 3: 수주 확정 시 프로젝트 전환 핸드오버 (Post-Award Handover)

사용자가 **"수주 확정되었으니 프로젝트 관리 보드로 전환해 줘"**라고 요청할 때 실행합니다.

1. **기존 제안 데이터 및 RTM 로드**
   - `.agent/desk-project-<projectKey>.json` 및 Desk에 첨부된 RTM 분석 결과를 조회합니다.
2. **이중 트랙 전환 계획 제시 및 사용자 승인**
   - **트랙 A (PM·문서·보안·검수·교육 — 본 보드 또는 신규 PM 보드)**:
     - 계약일 및 최종 완료기한(`completionDeadline`) 기준으로 수주 후 사이클(`착수/계획`, `설계/구축`, `테스트/검수`, `안정화/이관`)을 생성.
     - 계약 후 4주 내 사업수행계획서(`PMR`), 보안서약서/특약(`SER`/`별첨2`), 검수 2주 전 검수계획서(`TER`), 종료 2주 전 완료보고서(`QUR`), 사용자 매뉴얼/교육(`TSR`) 등 필수 이행 태스크를 마감일 역산하여 등록.
   - **트랙 B (커스터마이징·연동 개발 — `desk-product-dev` 연계)**:
     - RTM 중 `커스터마이징` / `외부연동`으로 분류된 요구사항(`FUR-xxx`, `ECR-xxx`, `SEC-xxx`)을 선별.
     - 대상 제품 개발 Desk 프로젝트(예: `LEMail` 개발 보드)에 `desk_create_task`로 개발 태스크를 생성하거나, 본 보드에 `구축/연동` 유형으로 등록하고 **`[요구사항 ID]`를 보존해 양방향 추적성(RTM)을 유지**.
3. **전환 실행 및 `.agent/desk-project-<projectKey>.json` 갱신**
   - 승인 후 `desk_create_cycle` / `desk_create_task`로 일괄 등록하고, `phase`를 `"post-award"`로 업데이트합니다.

---

## Mode 4: 주기적 일정·리스크 모니터링 (`/schedule` / CLI)

- **제안 기간**: 접수 마감일·발표일 기준 D-7/D-3/D-1 지연 업무 및 `보류(이슈)` 스캔, 필수 제출서류 누락 점검.
- **수주 후**: 계약 후 4주/검수 2주 전/종료 2주 전 등 계약 조건 마일스톤 지연(`dueDate < 오늘` & `status !== 'done'`) 및 지체상금 리스크 요인 요약 보고.
