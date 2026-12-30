---
name: html-user-manual
description: >-
  Generate or update structured, self-contained HTML user manuals from application
  screens, frontend source code, or UI screenshots, and register the output under
  docs/manuals/. Use whenever the user asks to create, update, or standardize an
  HTML user manual or screen guide for webmail, console, mobile, or other services.
---

# HTML 사용자 매뉴얼 생성 스킬 (`html-user-manual`)

이 스킬은 실제 화면 구현(프론트엔드 소스, 컴포넌트, 모달, 스크린샷)을 분석하여
일관된 디자인과 구조의 **단일 HTML 사용자 매뉴얼**을 생성하고,
산출물을 **`docs/manuals/`** 디렉터리에 등록하는 표준 워크플로우입니다.

---

## 1. 출력 경로 및 파일 명명 규칙

- **저장 위치**: 모든 생성·수정된 매뉴얼 HTML은 반드시 `docs/manuals/` 아래에 저장합니다.
  - 예: `docs/manuals/webmail-user-manual.html`
  - 예: `docs/manuals/console-user-manual.html`
  - 예: `docs/manuals/mobile-user-manual.html`
- **이미지 자산 위치**: 실제 스크린샷을 연결할 경우 `docs/manuals/images/<서비스명>/` 또는 `docs/manuals/images/` 경로를 사용하고, HTML 내에서는 상대 경로(`./images/...`)로 참조합니다.

---

## 2. 템플릿 및 디자인 규격

- 기본 골격과 스타일(상단 고정 바, 좌측 검색·스크롤 연동 목차, `.section-card`, `.wireframe`, `.screenshot-slot`, `.callout`, `@media print`)은 [manual-template.html](./resources/manual-template.html)을 기준으로 작성합니다.
- **스타일 주의사항**:
  - `.callout`(`.tip`, `.note`, `.warn`)은 좌측 강조선(`border-left`)을 사용하지 않고 전체 테두리(`border: 1px solid`)와 배경 틴트 조합을 유지합니다.
  - 외부 CDN/폰트/라이브러리에 의존하지 않는 **단일 HTML 파일**(로컬 `file://` 열기 및 인쇄 호환)로 구성합니다.

---

## 3. 작성 원칙 (필수 준수)

1. **경로 및 내부 식별자 노출 금지**
   - 매뉴얼 본문, 제목 배지, 표에 URL 경로(`/mail/*`, `/login` 등), 앱/폴더 경로(`apps/web` 등), 내부 컴포넌트명(`UserSidebar` 등)을 표기하지 않습니다.
   - 일반 사용자 관점의 **메뉴명, 화면명, 버튼명, 탭명**만 사용합니다.
2. **실제 코드 기반 정확성**
   - 대상 화면의 페이지·컴포넌트·모달 소스를 먼저 확인하여 실제 UI 라벨, 지원 파일 형식, 입력 제약(예: 비밀번호 최소 자릿수, 최대 동시 열기 개수), 연동 동작(예: 보안 메일 PDF/ZIP 변환, 시설 예약 연동 등)을 빠짐없이 정확하게 기술합니다.
3. **설명별 이미지 영역(`.screenshot-slot`) 필수 포함**
   - 각 주요 화면 및 기능 섹션마다 `<figure class="screenshot-slot">` 영역을 배치합니다.
   - 아직 캡처 이미지가 없는 경우 주석 처리된 `<img>` 태그(`<!-- <img src="./images/..." alt="..." /> -->`)와 안내 플레이스홀더, `<figcaption>`을 함께 제공합니다.
4. **목차(TOC) 및 섹션 ID 동기화**
   - 좌측 `#tocList`의 링크(`href="#..."`)와 본문 `<section id="...">`, `<h3 id="...">`가 1:1로 일치하도록 유지하여 검색 필터와 `IntersectionObserver` 활성 표시가 정상 동작하게 합니다.

---

## 4. 생성 및 검증 절차

1. 대상 서비스의 화면/라우트 및 주요 컴포넌트·모달을 탐색해 기능 목록과 실제 사용자 흐름을 정리합니다.
2. [manual-template.html](./resources/manual-template.html)의 구조를 바탕으로 `docs/manuals/<대상>-user-manual.html`을 작성합니다.
3. 작성 완료 후 아래 항목을 점검합니다.
   - `docs/manuals/` 경로에 파일이 정상 생성되었는지 확인
   - 본문에 URL 경로(`/...`), `apps/...`, 내부 컴포넌트명이 남아 있지 않은지 확인
   - 모든 섹션에 `.screenshot-slot` 이미지 영역과 `<figcaption>`이 포함되어 있는지 확인
   - 목차 앵커(`#id`)와 본문 ID가 모두 일치하는지 확인
