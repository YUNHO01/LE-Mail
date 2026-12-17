# Gemini Connected Apps (Custom Apps) 연동 가이드

LEMail은 기존 원격 SSE(`/api/mcp/sse`, `/api/mcp/messages`) 및 로컬 Stdio(`@lineedge/lemail-mcp-server`) 외에도 **Google Gemini Custom Apps**가 요구하는 **Streamable HTTP + OAuth 2.1 (PKCE + DCR)** 표준을 지원합니다.

## 1. 사전 요건
- LEMail API 서버(`apps/api`)가 외부에서 접근 가능한 **공개 HTTPS 도메인** 뒤에서 동작해야 합니다 (예: `https://mail.example.com`).
- 리버스 프록시(Nginx / Caddy 등)에서 아래 경로가 `apps/api`(기본 포트 `9200`)로 전달되어야 합니다:
  - `/.well-known/oauth-protected-resource`
  - `/.well-known/oauth-authorization-server`
  - `/api/mcp` (`POST`, `GET`, `DELETE`)
  - `/api/oauth/*`
- 웹/모바일 프론트엔드(`apps/web` 또는 `apps/mobile`)에서 `/oauth/consent` 경로가 접근 가능해야 합니다 (`FRONTEND_URL` 환경 변수 기준).

## 2. Gemini 앱에 LEMail 연결하기
> **권장**: 모바일/데스크톱 Gemini 앱에서 직접 연결 시 외부 브라우저와 앱 간 OAuth 콜백 전환이 끊길 수 있으므로, **웹 브라우저([gemini.google.com](https://gemini.google.com))에서 먼저 연결**하는 것을 추천합니다. 브라우저에서 한 번 연결하면 동일 Google 계정의 Gemini 앱에도 자동 동기화됩니다.

1. 웹 브라우저로 [gemini.google.com](https://gemini.google.com) 접속 → **설정(Settings) > 연결된 앱(Connected Apps)** 이동
2. **맞춤 앱 추가(Add a custom app)** 선택
3. MCP 서버 URL에 아래 주소 입력:
   ```text
   https://<YOUR_LEMAIL_DOMAIN>/api/mcp
   ```
4. Gemini가 `/.well-known/oauth-protected-resource` 및 `/.well-known/oauth-authorization-server`를 조회하고 Dynamic Client Registration(`/api/oauth/register`)을 통해 클라이언트를 자동 등록합니다.
5. 브라우저 팝업으로 열리는 LEMail **OAuth 권한 동의 화면(`/oauth/consent`)**에서 로그인 후 `mcp:read` / `mcp:write` 권한을 승인합니다.
6. 연결 완료 후 Gemini 채팅창에서 `@LEMail` 등으로 메일·일정·주소록·업무 데스크 도구를 호출할 수 있습니다.

## 3. 연결 관리 및 해제
- 사용자는 LEMail **설정 > MCP / API Key** 탭의 **연결된 AI 에이전트 / OAuth 앱** 섹션에서 언제든지 연결을 해제할 수 있습니다.
- 연결 해제 시 해당 클라이언트의 Refresh Token 및 발급된 OAuth Access Token은 즉시 무효화됩니다.
