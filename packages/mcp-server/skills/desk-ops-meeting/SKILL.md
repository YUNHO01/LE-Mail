---
name: desk-ops-meeting
description: >-
  End-to-end meeting minutes & transcript analysis and action-item follow-up automation
  using LEMail Desk & Mail MCP tools. Use when extracting decisions, action items, and
  open issues from meeting notes/transcripts to append a dated cycle and tasks to a
  persistent Desk board, when processing the '후속대기' trigger lane to group tasks by
  assignee and save follow-up email drafts via create_draft (or outputs/ fallback), or
  when running scheduled overdue scans and pre-meeting open-item reports.
---

# LEMail Desk 회의록 분석 및 미완료 팔로업 자동화 (`desk-ops-meeting`)

이 스킬은 **LEMail Desk**와 **LEMail 메일(Draft)**을 결합하여, **회의록·녹취록 분석 및 액션아이템 누적 등록(Mode 1)**부터 **`후속대기` 레인의 담당자별 통합 팔로업 메일 초안 작성(Mode 2)**, **주기적 지연 감시 및 차기 회의 안건 리포트(Mode 3)**까지 일관되게 수행하는 표준 절차입니다.

---

## 핵심 아키텍처 원칙 및 MCP 제약사항

1. **누적 추가(Append) 구조**:
   - 매 회의마다 새 Desk 프로젝트를 생성하지 않습니다.
   - 워크스페이스 루트에 `.agent/desk-project-<projectKey>.json`(예: `.agent/desk-project-MTG.json`)이 없을 때만 **최초 1회** `desk_bootstrap_project`로 회의 관리 보드를 생성합니다.
   - 이미 보드가 존재하면 기존 `projectId`에 `desk_create_cycle`로 **회의 일자별 사이클**을 추가하고, `desk_create_task`로 액션아이템을 누적 등록합니다.
2. **LEMail 임시보관함(`create_draft`) 우선 연동 및 첨부파일 폴백**:
   - `lemail` MCP 서버에 `create_draft(to, cc, bcc, subject, bodyHtml, bodyText, draftId)` 도구가 제공되므로, 팔로업 메일 초안은 **LEMail 임시보관함에 직접 저장**하는 것을 기본 경로로 사용합니다.
   - 단, 담당자 이메일이 확인되지 않거나(`담당자미정` 등) `create_draft` 호출이 실패/미지원인 경우, **로컬/서버 파일만 남기지 말고** `desk_upload_task_attachment(taskId, fileName="followup_<YYYY-MM-DD>_<담당자>.md", contentText=...)`를 호출해 해당 Desk 업무의 첨부파일로 직접 업로드합니다. (로컬 stdio MCP 워크스페이스에 `outputs/` 파일을 저장한 경우에도 동일하게 `filePath` 또는 `contentText`로 첨부 업로드 필수)
   - `send_mail` 등 실제 외부 발송은 사용자가 `발송검토` 레인 및 임시보관함에서 직접 확인·실행하며, 에이전트가 임의로 발송하지 않습니다.
3. **공통 규약 유지**:
   - `notes` 본문은 **QuillEditor 호환 HTML**, `desk_add_task_comment` 댓글은 **순수 텍스트**(`**`, `` ` `` 같은 마크다운 기호 금지), `처리중` 레인 선점을 통한 **동시성 가드**를 기존 `desk-ops-project` / `desk-product-dev` 스킬과 동일하게 유지합니다.
4. **담당자(`assigneeIds`) 지정 규약**:
   - `desk_bootstrap_project`의 `tasks[]`에는 `assigneeIds`가 없으므로 최초 부트스트랩 직후에는 `desk_update_task(taskId, assigneeIds=[...])`로 후속 배정하고, 누적 등록 시에는 `desk_create_task(..., assigneeIds=[...])`에 직접 전달할 수 있습니다.
   - 백엔드 정책상 해당 프로젝트의 소유자(`owner`) 또는 멤버(`member`)로 등록된 사용자만 `assigneeIds`에 지정할 수 있으므로, 멤버 미등록으로 배정이 실패할 경우 `담당자미정` 라벨을 유지하고 Desk 웹 UI에서 프로젝트 멤버 추가 후 배정하도록 안내합니다.

---

## 실제 LEMail Desk UI 필드 매핑 규칙

| Desk UI 필드 | 회의·팔로업 도메인 매핑 | MCP 파라미터 / API 필드 |
|---|---|---|
| **제목** | 실행 가능한 액션아이템 단위 제목 | `title` |
| **상태(레인)** | 6단계 회의 팔로업 흐름 (`추출/검토` ~ `완료`, `이관/보류`) | `laneId` / `laneName` (`status`: `backlog` \| `todo` \| `doing` \| `done`) |
| **유형** | 회의 도메인 표준 5종 (`실행과제`, `의사결정`, `확인/조사`, `공유/전달`, `이슈/블로커`) | `kind` |
| **모듈(에픽)** | 회의체 또는 핵심 주제 (예: `주간업무회의`, `제품기획회의`, `고객사 미팅`) | `moduleId` / `moduleName` |
| **사이클** | 회의 일자 및 회차 (예: `2026-12-11 주간업무회의`) | `cycleId` / `cycleName` (`startDate`, `endDate`) |
| **담당자** | 회의록에서 추출된 실행 담당자 (`list_company_users` / `search_contacts`로 UUID·이메일 조회, 불명확 시 라벨 `담당자미정` 부착) | `assigneeIds` |
| **마감일** | 언급된 기한 ("다음 주 수요일", "이번 달 말" 등 상대 표현은 **회의 일자 기준 `YYYY-MM-DD` 절대 날짜**로 자동 변환) | `dueDate` (`YYYY-MM-DD`) |
| **우선순위** | `긴급` / `높음` / `보통` / `낮음` | `priority` (`urgent` \| `high` \| `medium` \| `low`) |
| **라벨** | `담당자미정`, `대외비`, `경영진보고`, `차기회의이관` 등 | `labelIds` / `labelNames` |
| **내용** | QuillEditor 호환 구조화 HTML (4개 필수 섹션) | `notes` |
| **댓글 / 변경 이력** | 팔로업 초안 작성 시작·완료(Draft ID/저장 경로)·보류 리포트 (순수 텍스트) | `desk_add_task_comment` (`content`) |

---

## 표준 6단계 레인 및 메타데이터 규약

### 표준 레인 (Desk `status` 매핑 포함)

> **주의**: 최초 `desk_bootstrap_project` 호출 시 `lanes`를 생략하면 개발용 기본 레인(`구현대기` 등)이 생성되므로, 반드시 아래 6단계 `lanes` 배열을 명시해 호출합니다.

| 순서 | 기본 레인명 | Desk `status` | 역할 |
|---:|---|---|---|
| 0 | `추출/검토` | `backlog` | 회의록에서 자동 추출된 액션아이템 (사용자 검토 및 담당자·마감일 보정) |
| 1 | `후속대기` | `todo` | **실행 트리거 레인** — 마감 임박·지연 또는 팔로업이 필요한 건을 이동하면 에이전트가 독촉·확인 메일 초안 작성 |
| 2 | `처리중` | `doing` | 에이전트가 선점하여 팔로업 초안을 작성 중인 상태 (동시성 가드) |
| 3 | `발송검토` | `doing` | 에이전트가 팔로업 메일 초안 작성 완료 후 이동 (사용자 최종 확인 및 발송) |
| 4 | `완료` | `done` | 액션아이템 이행 완료 |
| 5 | `이관/보류` | `backlog` | 차기 회의로 이관되거나 보류된 안건 |

### 표준 업무유형 (`taskKinds`)

최초 `desk_bootstrap_project` 호출 시 아래 `taskKinds` 배열을 함께 전달합니다.

- `action` / `실행과제` (`#0071e3`, `isDefault: true`) — 담당자가 수행해야 할 구체적 액션아이템
- `decision` / `의사결정` (`#8b5cf6`) — 추가 검토 후 확정·결재가 필요한 사항
- `confirm` / `확인/조사` (`#0ea5e9`) — 자료 확인, 유관부서/외부 문의 후 회신 건
- `share` / `공유/전달` (`#10b981`) — 회의 결과 안내, 공지, 자료 배포
- `risk` / `이슈/블로커` (`#dc2626`) — 회의 중 도출된 리스크 및 지연 요인

### QuillEditor 호환 `내용(notes)` HTML 템플릿

이미 UI 필드로 존재하는 `마감일`, `담당자`, `우선순위`, `사이클`은 본문에 중복 기재하지 않고, 아래 4개 섹션으로 구조화된 HTML을 작성합니다.

```html
<h3>액션아이템 요약</h3>
<ul>
  <li>무엇을 왜 해야 하는지 1~2줄 요약</li>
</ul>
<h3>회의 배경 및 발화 근거</h3>
<ul>
  <li>원문 회의록/녹취록에서 추출한 핵심 문맥 또는 발화 내용 발췌</li>
</ul>
<h3>완료 기준 (Checklist)</h3>
<ul>
  <li>☐ 검증 가능한 완료 조건 1</li>
  <li>☐ 검증 가능한 완료 조건 2</li>
</ul>
<h3>관련 안건 / 선행조건</h3>
<ul>
  <li>없음 (또는 <code>MTG-1</code> 형식의 선행 업무 키)</li>
</ul>
```

---

## 워크스페이스 매핑 파일 (`.agent/desk-project-<projectKey>.json`)

최초 부트스트랩 완료 시 워크스페이스 루트에 `.agent/desk-project-<projectKey>.json`(예: `.agent/desk-project-MTG.json`)을 저장합니다. 이후 회의 등록 및 팔로업 실행 시 이 파일을 읽어 기존 보드에 누적합니다.

```json
{
  "projectId": "<desk-project-uuid>",
  "projectKey": "MTG",
  "projectName": "회의 액션아이템 관리",
  "lanes": {
    "backlog": "<추출/검토 laneId>",
    "ready": "<후속대기 laneId>",
    "inProgress": "<처리중 laneId>",
    "review": "<발송검토 laneId>",
    "done": "<완료 laneId>",
    "blocked": "<이관/보류 laneId>"
  },
  "execution": {
    "outputDir": "outputs",
    "maxRetries": 2,
    "stopOnFailure": false
  }
}
```

---

## Mode 1: 회의록·녹취록 분석 및 액션아이템 일괄 등록

사용자가 회의록, 녹취록, 또는 회의 메일 본문을 제공하며 분석 및 등록을 요청할 때 다음 순서를 따릅니다.

1. **원문 파싱 및 3단 분리 추출**
   - 입력 자료(텍스트, 마크다운, 또는 `search_mails` / `get_mail_detail`로 조회한 메일 본문)에서 아래 3가지를 분리 추출합니다.
     1. **핵심 결정사항 (Decision)**: 회의에서 확정된 사항 (요약 문서 기록 및 필요 시 `공유/전달` 태스크화)
     2. **담당자별 액션아이템 (Action Item)**: 실행 주체, 과제, 기한이 있는 항목
     3. **미결/이관 안건 (Open Issue)**: 결정되지 못해 차기 회의로 넘기거나 추가 논의가 필요한 항목
   - **상대 날짜 절대 변환**: "내일", "다음 주 수요일", "이번 달 말" 등 상대 표현은 **회의 일자 기준 `YYYY-MM-DD`** 절대 날짜로 변환합니다. 기한 언급이 없으면 미지정 또는 회의체 기본 주기를 제안합니다.
   - **담당자 조회**: `list_company_users` 또는 `search_contacts`로 담당자 이름·이메일에 매칭되는 사내 `userId`를 확인합니다. 담당자가 불명확하면 라벨에 `담당자미정`을 추가합니다.

2. **추출 결과 표 제시 및 사용자 승인**
   - Desk에 바로 등록하지 않고, 먼저 아래 항목을 표 형태로 사용자에게 제시하고 승인을 받습니다.
     - 회의체(`모듈`), 회의 일자/회차(`사이클`), 핵심 결정사항 요약, 미결/이관 안건
     - 추출된 액션아이템 표: **제목 | 유형 | 담당자 | 마감일(`YYYY-MM-DD`) | 우선순위 | 발화 근거**

3. **기존 보드 확인 및 누적 등록 (최초 1회 부트스트랩 / 이후 Append)**
   - **Case A: `.agent/desk-project-<projectKey>.json`이 없는 경우 (최초 실행)**
     - `desk_list_projects`로 동일 목적 보드가 이미 있는지 확인한 뒤, 없으면 `desk_bootstrap_project`를 1회 호출해 프로젝트(예: `MTG`), 표준 6단계 레인, 표준 5종 업무유형, 기본 라벨(`담당자미정`, `차기회의이관`, `대외비` 등), 첫 `모듈`(회의체), 첫 `사이클`(회의 일자), 추출된 태스크(`추출/검토` 레인)를 일괄 생성합니다.
     - 생성 직후 담당자가 매핑된 태스크에 대해 `desk_update_task(taskId, assigneeIds=[...])`를 호출하고, `.agent/desk-project-<projectKey>.json`을 저장합니다.
   - **Case B: `.agent/desk-project-<projectKey>.json`이 이미 존재하는 경우 (누적 추가)**
     - `desk_get_project_context(projectId)`로 현재 `modules`, `labels`, `cycles`, `lanes`를 조회합니다.
     - 해당 회의체 이름의 `모듈`이 없으면 `desk_create_module(projectId, name)`으로 추가하고, 필요한 라벨(예: `담당자미정`)이 없으면 `desk_create_label(projectId, name, color)`로 추가합니다.
     - `desk_create_cycle(projectId, name="<YYYY-MM-DD> <회의명>", startDate="<회의일자>", endDate="<차기회의 또는 마감기준일>")`로 이번 회의 사이클을 추가합니다.
     - 각 액션아이템마다 `desk_create_task(projectId, title, laneId=lanes.backlog, kind, priority, dueDate, cycleId, moduleId, labelIds, assigneeIds, notes)`를 호출하여 `추출/검토` 레인에 누적 등록합니다. (미결/이관 안건 중 트래킹이 필요한 항목은 `이관/보류` 레인 `lanes.blocked`에 등록할 수 있습니다.)

4. **회의 요약 산출물 첨부 및 안내**
   - 회의 개요, 핵심 결정사항, 미결/이관 안건, 등록된 Desk 태스크 키(`MTG-N`) 목록을 정리한 회의 요약(`YYYY-MM-DD_<안전한_회의명>_요약.md`)을 작성합니다.
   - 등록된 대표/공유 태스크가 있는 경우 `desk_upload_task_attachment(taskId, fileName="<YYYY-MM-DD>_<안전한_회의명>_요약.md", contentText=...)`로 Desk 업무 첨부파일로 직접 업로드합니다. (로컬 워크스페이스에 `outputs/<projectKey>/...`로 저장한 경우에도 첨부 업로드를 함께 수행하며, 원격 MCP/웹 채팅 환경에서는 로컬 디스크에 파일을 생성하지 않고 첨부 업로드 및 대화 요약으로 제공합니다.)
   - **"LEMail Desk `추출/검토` 레인에서 담당자와 마감일을 최종 확인하신 뒤, 팔로업 독촉·확인 메일 작성이 필요한 건을 `후속대기` 레인으로 옮겨 주세요."**라고 안내합니다.

---

## Mode 2: `후속대기` 레인 팔로업·독촉 메일 초안 자동 작성

사용자가 "회의 팔로업 메일 초안 써줘"라고 지시하거나, `/schedule` 또는 `agy` CLI로 트리거될 때 실행합니다.

### 1단계: 컨텍스트 로드 및 동시성 가드
1. `.agent/desk-project-<projectKey>.json`을 읽습니다 (없으면 기존 `.agent/desk-project.json` 또는 `desk_list_projects` + `desk_get_project_context`로 확인).
2. **`처리중` 레인 선점 확인**:
   - `desk_list_tasks(projectId, laneId=lanes.inProgress)`를 조회합니다.
   - 이미 `처리중` 레인에 업무가 남아 있다면 주기적 폴링 시 즉시 종료하고, 수동 대화형 실행 시 이어서 처리할지 사용자에게 확인합니다.

### 2단계: 대상 선별·정렬 및 담당자별 그룹핑
1. `desk_list_tasks(projectId, laneId=lanes.ready)`로 `후속대기` 업무를 조회합니다. 대상이 없으면 "후속대기 레인에 처리할 업무가 없습니다."를 보고하고 종료합니다.
2. **우선순위 정렬**:
   - ① `마감일(dueDate)` 지연(오늘 이전 과거 날짜, 지연 일수가 큰 순) → ② 마감 임박 순 (`dueDate` 미지정 건은 후순위) → ③ `priority` (`urgent` > `high` > `medium` > `low`) → ④ `taskNumber` 오름차순.
3. **담당자별 그룹핑 (스팸 방지)**:
   - 동일 `담당자`에게 `후속대기` 업무가 여러 건 배정된 경우, 건별로 메일을 만들지 않고 **담당자 1명당 1통의 통합 팔로업 메일 초안**으로 묶어 처리합니다.
   - 담당자가 미지정(`assigneeIds` 비어 있음 또는 `담당자미정` 라벨)인 업무는 별도 그룹(`미지정`)으로 분리하여 파일 폴백 저장 또는 `이관/보류` 처리 대상으로 분류합니다.

### 3단계: 담당자 그룹별 초안 작성·저장·상태 이동 루프
각 담당자 그룹에 대해 아래 절차를 수행합니다.

1. **선점 및 상세 확인**:
   - 그룹 내 각 태스크에 대해 `desk_get_task_detail(projectId, taskId)`로 `notes`, `comments`, `assignees` 정보를 확인합니다.
   - 그룹 내 모든 태스크를 `desk_move_task_lane(taskId, laneId=lanes.inProgress)`로 `처리중` 레인에 이동하고, `desk_add_task_comment(taskId, "🤖 [Antigravity] 팔로업 메일 초안 작성을 시작합니다.")`를 등록합니다.
2. **톤 조절 및 통합 본문 구성**:
   - 오늘 날짜와 각 업무의 `dueDate`를 비교해 **지연 일수(`D+N` 지연)** 또는 **잔여 일수(`D-N`)**를 계산합니다.
   - **마감 전(`D-N` / `D-Day`)**: 일정 리마인드 및 사전 이슈 여부 확인 톤으로 작성합니다.
   - **마감 초과(`D+N` 지연) / 긴급(`urgent`)**: 현재 진행 현황, 지연 사유, 변경된 예상 완료일 회신을 정중히 요청하는 톤으로 작성합니다.
   - 통합 메일 본문에는 각 액션아이템의 `[태스크 키] 제목`, `회의 일자/회의체`, `마감일(D+N / D-N)`, `핵심 요청사항`을 한눈에 보기 쉽게 정리합니다.
3. **LEMail 임시보관함 저장 (`create_draft`) 및 첨부파일 폴백 분기**:
   - **담당자 이메일 확인 시**: `list_company_users` / `search_contacts`로 확인된 수신자 이메일을 `to`에 넣어 `create_draft(to=[email], subject=..., bodyHtml=..., bodyText=...)`를 호출합니다.
   - **담당자 이메일 미확인 또는 `create_draft` 호출 실패 시**: `desk_upload_task_attachment(taskId, fileName="followup_<YYYY-MM-DD>_<안전한_담당자명>.md", contentText=...)`를 호출해 그룹 내 업무(또는 대표 업무)의 Desk 첨부파일로 직접 업로드합니다. (로컬 워크스페이스 `outputs/<projectKey>/followup_...md`에 저장한 경우에도 `filePath` 또는 `contentText`로 반드시 첨부 업로드합니다.)
4. **완료 리포트 등록 및 `발송검토` 이동**:
   - 그룹 내 각 태스크에 `desk_add_task_comment`로 순수 텍스트 완료 리포트를 등록합니다 (마크다운 기호 `**`, `` ` `` 사용 금지):
     ```text
     ✅ [Antigravity] 팔로업 메일 초안 작성 완료

     [수신자]
     • 홍길동 (hong@company.com)

     [메일 제목]
     • [팔로업] 주간업무회의 액션아이템 진행 현황 확인 요청 (총 2건)

     [저장 위치]
     • LEMail 임시보관함 Draft ID: <draftId> (또는 Desk 첨부파일: followup_2026-12-11_홍길동.md)

     [포함된 안건]
     • MTG-3: 견적서 수령 및 비교표 공유 (마감일 2026-12-09, D+2 지연)
     • MTG-5: 협력사 일정 회신 확인 (마감일 2026-12-12, D-1)
     ```
   - `desk_move_task_lane(taskId, laneId=lanes.review)`로 `발송검토` 레인으로 이동합니다.
   - 만약 필수 정보(안건 맥락 등)가 심각하게 누락되어 초안 작성이 불가능한 건은 `desk_add_task_comment`로 사유를 남기고 `desk_move_task_lane(taskId, laneId=lanes.blocked)`로 `이관/보류` 이동합니다.

### 4단계: 최종 요약 보고
루프 종료 후 생성된 통합 메일 초안 수(담당자별 Draft ID 또는 `outputs/` 경로), 처리된 태스크 키 목록, `이관/보류` 건을 요약 보고합니다.

---

## Mode 3: 주기적 미완료 감시 및 차기 회의 안건 리포트

정기적인 회의 팔로업 및 회의 준비 자동화를 원할 때 `/schedule` 또는 `agy` CLI로 운영하는 패턴입니다.

1. **일일 미완료·지연 감시 (`/schedule` 매일 오전 9시 권장)**
   - 프롬프트 예시: *"desk-ops-meeting 스킬의 Mode 2 절차에 따라 `후속대기` 레인을 처리하고, 전체 프로젝트에서 완료되지 않은(`status !== 'done'`) 업무 중 마감일 D-1 임박 건 및 지연(`dueDate < 오늘`) 건을 스캔해 요약 보고해 줘."*
2. **차기 회의 직전 "미완료 안건 리포트" 자동 생성**
   - `desk_list_tasks(projectId)`에서 `status !== "done"`인 태스크 중 **지연 건**, **`이관/보류` 레인 건**, **`추출/검토`·`후속대기` 잔여 건**을 필터링합니다.
   - 직전 회의 사이클 기준으로 미완료 안건 리포트를 작성하여 대화 응답으로 요약 보고하며, 관련 회의 태스크가 지정된 경우 `desk_upload_task_attachment(taskId, fileName="pre_meeting_<YYYY-MM-DD>_미완료안건_리포트.md", contentText=...)`로 첨부 업로드합니다. (로컬 워크스페이스 환경에서는 필요 시 `outputs/<projectKey>/pre_meeting_<YYYY-MM-DD>_미완료안건_리포트.md`에도 함께 저장할 수 있습니다.)
