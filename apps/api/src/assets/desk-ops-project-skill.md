---
name: desk-ops-project
description: >-
  End-to-end non-engineering operations & project workflow (planning, events, TF,
  marketing/PR, business support) using LEMail Desk MCP tools. Use when breaking down
  a WBS and registering a Desk project, 6-stage lanes, task kinds, cycles, modules,
  labels, and tasks — or when checking the Desk trigger lane ('초안대기') to sequentially
  draft deliverables, save outputs, and report reviewed tasks in Antigravity IDE or CLI.
---

# LEMail Desk 일반 기업·비개발 프로젝트 자동화 워크플로우 (`desk-ops-project`)

이 스킬은 **LEMail Desk** 칸반 보드를 비개발 조직·TF(사업기획, 행사/프로모션, 경영지원, 대외협력 등)의 중앙 업무 허브로 사용하여, **WBS 기획 및 일괄 등록(Mode 1)**부터 **`초안대기` 업무의 순차 문서·산출물 작성(Mode 2)** 및 **지연/이슈 모니터링(Mode 3)**까지 일관되게 수행하는 표준 절차입니다.

---

## 사전 조건 및 MCP 제약사항

1. `lemail` MCP 서버(`@lineedge/lemail-mcp-server` stdio 또는 LEMail 내장 HTTP/SSE `/api/mcp/sse`)가 연결되어 있어야 합니다.
2. `mcp:read` 및 `mcp:write` 권한이 부여된 API 키 또는 계정이 설정되어 있어야 합니다.
3. **담당자(`assigneeIds`) 지정 규약**:
   - `desk_bootstrap_project`의 `tasks[]` 스키마에는 `assigneeIds`가 포함되지 않으므로, 일괄 생성 직후 `desk_update_task(taskId, assigneeIds=[...])`로 후속 배정합니다.
   - 백엔드 정책상 해당 프로젝트의 소유자(`owner`) 또는 멤버(`member`)로 등록된 사용자만 `assigneeIds`에 지정할 수 있습니다. (생성 직후에는 호출자 본인만 멤버이며, 다른 임직원은 Desk 웹 UI에서 프로젝트 멤버로 먼저 초대한 뒤 배정하거나 UI에서 직접 지정합니다.)
4. **첨부파일(`attachments`) 규약**:
   - `desk_get_task_detail`로 기존 첨부파일 목록(메타데이터)을 조회할 수 있으며, `desk_upload_task_attachment`로 텍스트 원문(`contentText`), Base64 데이터(`contentBase64`), 또는(로컬 stdio MCP 환경의 경우) 로컬 파일(`filePath`)을 업무 첨부파일로 직접 업로드할 수 있습니다. (단, 기존 첨부파일의 바이너리 다운로드는 지원되지 않으므로 참고 파일 내용은 본문/댓글 요약 또는 로컬 경로를 활용합니다.)

---

## 실제 LEMail Desk UI 필드 매핑 규칙

| Desk UI 필드 | 비개발 도메인 매핑 | MCP 파라미터 / API 필드 |
|---|---|---|
| **제목** | 업무·산출물 단위 제목 | `title` |
| **상태(레인)** | 6단계 비개발 업무 흐름 (`기획/접수` ~ `완료`, `보류`) | `laneId` / `laneName` (`status`: `backlog` \| `todo` \| `doing` \| `done`) |
| **유형** | 비개발 표준 6종 (`기획`, `문서작성`, `자료조사`, `협업/조율`, `현장/실행`, `이슈/리스크`) | `kind` |
| **모듈(에픽)** | 담당 부서 또는 핵심 업무영역(Workstream, 예: `홍보/PR`, `대관/운영`, `예산/계약`) | `moduleId` / `moduleName` |
| **우선순위** | `긴급` / `높음` / `보통` / `낮음` | `priority` (`urgent` \| `high` \| `medium` \| `low`) |
| **마감일** | 목표 완료일 (과거 날짜 시 UI에서 지연 업무로 자동 표시) | `dueDate` (`YYYY-MM-DD`) |
| **사이클** | 프로젝트 마일스톤 또는 주차·월별 추진 단계 (예: `1주차 - 기획확정`) | `cycleId` / `cycleName` (`startDate`, `endDate`) |
| **라벨** | 다중 태그 (예: `대외비`, `품의필요`, `외주`, `경영진보고`) | `labelIds` / `labelNames` |
| **담당자** | 실무 담당자 다중 지정 (사내 임직원 조회 후 UUID 매핑) | `assigneeIds` (`list_company_users` / `search_contacts` 조회) |
| **내용** | QuillEditor 호환 구조화 HTML (제목, 목록, 인용구, 링크, 표 지원) | `notes` |
| **첨부파일** | 참고 문서 메타데이터 조회 및 산출물 파일 업로드 | `desk_get_task_detail` (`attachments`), `desk_upload_task_attachment` |
| **댓글 / 변경 이력** | 에이전트 시작·완료·보류 리포트 및 지시사항 (순수 텍스트) | `desk_add_task_comment` (`content`) |

---

## 표준 6단계 레인 및 메타데이터 규약

### 표준 레인 (Desk `status` 매핑 포함)

> **주의**: `desk_bootstrap_project` 호출 시 `lanes`를 생략하면 개발용 기본 레인(`구현대기` 등)이 생성되므로, 반드시 아래 6단계 `lanes` 배열을 명시해 호출합니다.

| 순서 | 기본 레인명 | Desk `status` | 역할 |
|---:|---|---|---|
| 0 | `기획/접수` | `backlog` | 에이전트가 WBS 분해 후 등록한 업무 대기 (담당자 검토 영역) |
| 1 | `초안대기` | `todo` | **실행 트리거 레인** — 사용자가 이동하면 에이전트가 문서 초안·리포트·체크리스트 작성 수행 |
| 2 | `작성중` | `doing` | 에이전트가 선점하여 처리 중인 업무 (동시성 가드: 기본 1건씩 처리) |
| 3 | `검토/결재` | `doing` | 에이전트가 산출물 작성 완료 후 자동 이동 (담당자·결재자 최종 확인) |
| 4 | `완료` | `done` | 최종 승인 및 실행 완료 |
| 5 | `보류(이슈)` | `backlog` | 필수 자료 누락, 선행 의사결정 지연, 외부 차단 등으로 중단된 업무 |

### 표준 업무유형 (`taskKinds`)

`desk_bootstrap_project` 호출 시 아래 `taskKinds` 배열을 함께 전달합니다.

- `planning` / `기획` (`#8b5cf6`) — 사업/행사 기획, WBS 수립, 일정 계획
- `document` / `문서작성` (`#0071e3`, `isDefault: true`) — 기안서, 보고서, 제안서, 안내문, 회의록 작성
- `research` / `자료조사` (`#0ea5e9`) — 벤치마킹, 견적 비교, 규정/사례 조사
- `coordination` / `협업/조율` (`#f59e0b`) — 유관 부서 협의, 외부 업체 커뮤니케이션, 일정 조율
- `execution` / `현장/실행` (`#10b981`) — 오프라인 운영, 발주, 배포, 실제 실행
- `issue` / `이슈/리스크` (`#dc2626`) — 일정 지연, 예산 초과, 돌발 변수 대응

### QuillEditor 호환 `내용(notes)` HTML 템플릿

이미 UI 필드로 존재하는 `마감일`, `담당자`, `우선순위`, `사이클`은 본문에 중복 기재하지 않고, 아래 5개 섹션에 집중하여 QuillEditor 호환 HTML(`<h3>`, `<ul>`, `<li>`, `<blockquote>`, `<a>`, `<table>` 등)로 작성합니다.

```html
<h3>목표 및 산출물</h3>
<ul>
  <li>기대하는 최종 결과물 형태 및 핵심 목적 (예: 임원 보고용 기안서 1부, 업체 견적 비교표 등)</li>
</ul>
<h3>선행업무 (Depends-On)</h3>
<ul>
  <li>없음 (또는 <code>OPS-1</code>, <code>OPS-2</code> 형식의 선행 업무 키 목록)</li>
</ul>
<h3>상세 수행 내용</h3>
<ul>
  <li>구체적인 요구사항, 포함해야 할 핵심 항목, 참고 링크/배경 설명</li>
</ul>
<h3>완료 기준 (Checklist)</h3>
<ul>
  <li>☐ 확인 가능한 완료 기준 1</li>
  <li>☐ 확인 가능한 완료 기준 2</li>
</ul>
<h3>참고 및 유의사항</h3>
<ul>
  <li>예산 제약, 사내 규정, 대외비 여부, Desk 첨부파일 확인 사항 등</li>
</ul>
```

---

## 워크스페이스 매핑 파일 (`.agent/desk-project-<projectKey>.json`)

프로젝트 부트스트랩 완료 시 대상 워크스페이스 루트에 `.agent/desk-project-<projectKey>.json`(예: `.agent/desk-project-OPS.json`)을 저장합니다.

```json
{
  "projectId": "<desk-project-uuid>",
  "projectKey": "OPS",
  "projectName": "프로젝트명",
  "lanes": {
    "backlog": "<기획/접수 laneId>",
    "ready": "<초안대기 laneId>",
    "inProgress": "<작성중 laneId>",
    "review": "<검토/결재 laneId>",
    "done": "<완료 laneId>",
    "blocked": "<보류(이슈) laneId>"
  },
  "execution": {
    "outputDir": "outputs",
    "maxRetries": 2,
    "stopOnFailure": false
  }
}
```

---

## Mode 1: WBS 기획 및 Desk 일괄 등록

사용자가 행사, TF, 프로모션, 경영지원 등 비개발 프로젝트의 기획·WBS 등록을 요청할 때 다음 순서를 따릅니다.

1. **현황 파악 및 담당자 조회**
   - 프로젝트 목표, 전체 추진 일정, 예산/규정 제약, 참여 부서 및 담당자를 파악합니다.
   - 담당자 이름이나 이메일이 언급된 경우 `list_company_users` 또는 `search_contacts`로 사내 사용자 ID(`userId`)를 미리 확인합니다.
2. **WBS 블루프린트 작성 및 사용자 승인**
   - 바로 Desk에 등록하지 않고 먼저 아래 항목이 담긴 블루프린트를 사용자에게 제시하고 승인을 받습니다.
     - 프로젝트명, 프로젝트 키(영문 대문자 1~5자, 예: `EVT`, `TF26`, `HR`), 개요
     - 표준 6단계 레인 및 업무유형(`기획`, `문서작성`, `자료조사`, `협업/조율`, `현장/실행`, `이슈/리스크`)
     - 사이클(마일스톤 또는 주차·월별 단계, `startDate`/`endDate` 포함)
     - 모듈(부서 또는 핵심 Workstream)
     - 라벨(예: `품의필요`, `외주`, `대외비`, `경영진보고`)
     - 전체 WBS 업무 목록: 제목, 유형, 우선순위, **현실적인 `마감일(dueDate)`**, 사이클, 모듈, 라벨, (지정된 경우) 담당자, 선행업무(`Depends-On`), 기대 산출물 요약
3. **Desk 일괄 부트스트랩 및 담당자 후속 매핑**
   - 사용자가 승인하면 `desk_bootstrap_project`를 **1회 호출**하여 프로젝트·6단계 레인·6종 업무유형·사이클·모듈·라벨·업무를 일괄 생성합니다. 모든 업무는 기본적으로 `기획/접수` 레인에 등록합니다.
   - 담당자가 지정된 업무는 생성 응답의 `tasks[].id`에 대해 `desk_update_task(taskId, assigneeIds=[...])`를 호출해 배정합니다. (단, 아직 프로젝트 멤버로 초대되지 않은 사용자는 배정 시 오류가 발생할 수 있으므로, 실패 시 Desk 웹 UI에서 프로젝트 멤버 추가 후 배정하도록 안내합니다.)
4. **매핑 파일 저장 및 안내**
   - `.agent/desk-project-<projectKey>.json`을 저장하고 생성 요약(프로젝트 키, 업무 수, 사이클/모듈 수, 지연 방지용 마감일 분포)을 보고합니다.
   - **"LEMail Desk에서 업무를 검토·보완하신 뒤, AI 초안 작성이 필요한 항목을 `초안대기` 레인으로 옮겨 주세요."**라고 안내합니다.

---

## Mode 2: `초안대기` 레인 업무 순차 자동 처리

사용자가 "Desk 초안대기 업무 처리해줘"라고 지시하거나, `/schedule` 또는 Antigravity CLI 폴링으로 트리거될 때 실행합니다.

### 1단계: 컨텍스트 로드 및 동시성 가드
1. 워크스페이스에서 `.agent/desk-project-<projectKey>.json`을 읽습니다. 파일이 없으면 기존 `.agent/desk-project.json` 또는 `desk_list_projects` + `desk_get_project_context(projectId)`로 프로젝트와 레인 ID를 확인합니다.
2. **`작성중` 레인 선점 확인(중복 실행 방지)**:
   - `desk_list_tasks(projectId, laneId=lanes.inProgress)`를 조회합니다.
   - 이미 `작성중` 레인에 업무가 남아 있다면 주기적 폴링 시 즉시 종료하고, 수동 대화형 실행 시 이어서 처리할지 확인합니다.
3. **전체 업무 상태 맵 로드**:
   - `desk_list_tasks(projectId)`로 전체 활성 업무를 조회해 `KEY-N` → `laneId` / `status` 매핑 테이블을 구성합니다 (`Depends-On` 검증용).

### 2단계: 실행 대상 선별 및 정렬
1. `laneId === lanes.ready` (`초안대기`)인 업무만 필터링합니다. 대상이 없으면 "초안대기 레인에 처리할 업무가 없습니다."를 보고하고 종료합니다.
2. **정렬 우선순위** (클라이언트 측 정렬):
   - ① `마감일(dueDate)` 지연(오늘 이전 과거 날짜) 및 임박 순 (`dueDate` 미지정 업무는 후순위)
   - ② `sortOrder` 오름차순 (칸반 위→아래)
   - ③ `priority` (`urgent` > `high` > `medium` > `low`)
   - ④ `taskNumber` 오름차순
3. **선행업무(`Depends-On`) 충족 검사**:
   - 본문(`notes`)의 `선행업무 (Depends-On)` 섹션에서 `KEY-숫자` 패턴을 파싱합니다.
   - 모든 선행업무가 `검토/결재`(`lanes.review`) 또는 `완료`(`lanes.done`) 레인에 있어야 실행 가능합니다.
   - 미충족 시 해당 업무는 건너뛰고 실행 가능한 다음 업무를 선택합니다.

### 3단계: 단건 초안 작성·저장·리포트 루프
선택한 업무 1건에 대해 아래 절차를 수행한 뒤, 2단계로 돌아가 남은 `초안대기` 업무를 연속 처리합니다.

1. **선점 및 자료 확인**:
   - `desk_get_task_detail(projectId, taskId)`로 `task` 본문, `comments`(추가 지시사항), `attachments`(첨부파일 메타데이터)를 모두 확인합니다.
   - `desk_move_task_lane(taskId, laneId=lanes.inProgress)`로 `작성중` 레인으로 이동합니다.
   - `desk_add_task_comment(taskId, "🤖 [Antigravity] 초안 작성을 시작합니다.")`를 등록합니다.
2. **산출물 작성 및 Desk 첨부파일 직접 업로드 (필수)**:
   - 코드 구현이나 Git 커밋 대신 업무 유형(`기획`, `문서작성`, `자료조사`, `협업/조율` 등)과 요구사항에 맞는 **실무 산출물**(기안서, 요약 보고서, 이메일/공지 초안, 업체 비교표, 운영 체크리스트 등)을 작성합니다.
   - 작성한 산출물은 **반드시 `desk_upload_task_attachment`를 호출해 해당 Desk 업무의 첨부파일로 직접 업로드**해야 합니다.
     - **원격 HTTP/SSE MCP·웹 채팅 환경(권장 기본 방식)**: 로컬/서버 디스크에 파일을 생성하지 말고 `desk_upload_task_attachment(taskId, fileName="<KEY-N>_<안전한_제목>.md", contentText=<작성한 마크다운 전문>)` 형태로 바로 업로드합니다. (예: `fileName="OPS-3_행사장_대관_비교표.md"`)
     - **로컬 stdio MCP 워크스페이스 환경**: 필요 시 워크스페이스 내 `outputs/<projectKey>/<KEY-N>_<안전한_제목>.md`에 저장한 뒤 `desk_upload_task_attachment(taskId, filePath=...)` 또는 `contentText=...`를 호출해 업로드를 완료합니다. (로컬 파일만 생성하고 업로드를 생략하면 안 됩니다.)
   - 필요 시 `lemail` 메일/캘린더 도구(`create_draft`, `create_event` 등)와 연계할 수 있으나, 외부 발송(`send_mail`) 등 대외 액션은 반드시 사용자 확인 후 수행합니다.
3. **완료 리포트 등록 및 `검토/결재` 이동**:
   - `desk_add_task_comment`로 순수 텍스트 완료 리포트를 등록합니다 (댓글은 순수 텍스트로 렌더링되므로 `**`, `` ` `` 같은 마크다운 기호를 사용하지 않습니다):
     ```text
     ✅ [Antigravity] 산출물 초안 작성 완료

     [산출물 첨부]
     • OPS-3_행사장_대관_비교표.md (Desk 첨부파일 업로드 완료)

     [핵심 요약]
     • 작성된 문서/비교표/초안의 핵심 내용 2~3줄 요약

     [담당자 확인 요청 사항]
     • 예산 범위 및 최종 선택안 확정 필요
     ```
   - `desk_move_task_lane(taskId, laneId=lanes.review)`로 `검토/결재` 레인으로 이동합니다.
4. **보류 / 차단 처리**:
   - 필수 참고 자료 누락(예: 첨부파일 내용 확인 불가), 선행 의사결정 미확정, 요구사항 모호 등으로 작성 불가 시:
   - `desk_add_task_comment`로 부족한 자료 및 담당자 조치 필요 사항을 순수 텍스트로 기록합니다.
   - `desk_move_task_lane(taskId, laneId=lanes.blocked)`로 `보류(이슈)` 레인으로 이동합니다.
   - `execution.stopOnFailure === true`이면 루프를 중단하고, 기본값(`false`)이면 다음 독립 업무를 계속 진행합니다.

### 4단계: 최종 요약 보고
루프 종료 시 처리 결과(완료 건수 → `검토/결재`, 보류 건수 → `보류(이슈)`, 선행 미충족 건수) 및 생성된 `outputs/` 파일 목록을 간결하게 요약 보고합니다.

---

## Mode 3: 주기적 폴링 및 지연/현황 알림

사용자가 정기적인 업무 점검 및 초안 자동화를 원할 때 안내·사용하는 패턴입니다.

- **Antigravity IDE 내 주기 실행**: `/schedule` 명령으로 주기(예: 평일 오전 9시 또는 30분마다)를 설정하고 아래 프롬프트를 지정합니다.
  - *"desk-ops-project 스킬의 Mode 2 절차에 따라 Desk 초안대기 레인을 처리하고, 전체 업무 중 마감일(`dueDate`)이 지났거나 임박한 지연 업무 및 `보류(이슈)` 건을 함께 요약 보고해 줘."*
- **지연·이슈 리포트 기준**:
  - `desk_list_tasks(projectId)` 결과에서 `status !== "done"`이면서 `dueDate < 오늘(YYYY-MM-DD)`인 항목을 **지연 업무**로 분류하고, `보류(이슈)` 레인 업무와 함께 우선 조치가 필요한 항목으로 보고합니다.
