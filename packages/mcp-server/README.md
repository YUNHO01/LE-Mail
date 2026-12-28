# @lineedge/lemail-mcp-server

LEMail(메일·주소록·캘린더·업무 데스크 Desk)을 Antigravity IDE, Antigravity CLI, Claude Desktop, Cursor 등 AI 클라이언트와 연동하기 위한 Model Context Protocol (MCP) Stdio 서버입니다.

> **참고 (원격 Gemini Custom Apps 연동)**: 브라우저/모바일 Gemini 앱에서 직접 연결하려면 Stdio 서버 대신 LEMail API 서버의 Streamable HTTP 엔드포인트(`https://<도메인>/api/mcp`)와 OAuth 2.1 연동을 사용하세요. 자세한 내용은 [gemini-mcp-connection-guide.md](../../docs/gemini-mcp-connection-guide.md)를 참고하세요.

## 환경 변수
- `LEMAIL_API_URL`: LEMail API 주소 (기본값: `http://[IP_ADDRESS:PORT or HOST.DOMAIN]/api`)
- `LEMAIL_API_KEY`: 웹메일 **환경설정 > MCP 연동**에서 발급받은 개인 API Key (`lem_...`)

## MCP 클라이언트 설정 예시 (`mcp_config.json` / `claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "lemail": {
      "command": "npx",
      "args": [
        "-y",
        "@lineedge/lemail-mcp-server@latest"
      ],
      "env": {
        "LEMAIL_API_URL": "http://[IP_ADDRESS:PORT or HOST.DOMAIN]/api",
        "LEMAIL_API_KEY": "lem_발급받은_API_KEY"
      }
    }
  }
}
```

## Antigravity / Antigravity CLI Desk 스킬 설치 (`desk-product-dev`, `desk-ops-project`, `desk-ops-meeting`, `desk-rfp-proposal`)

이 패키지에는 LEMail Desk를 이용한 **제품 개발 자동화(`desk-product-dev`)**, **비개발 일반 업무·기획·행사·TF 자동화(`desk-ops-project`)**, **회의록 분석·팔로업(`desk-ops-meeting`)**, **RFP 제안 준비 및 수주 후 프로젝트 전환(`desk-rfp-proposal`)** 표준 절차(`SKILL.md`)가 내장되어 있습니다.

```bash
# 1) 글로벌 설치 (권장: ~/.gemini/config/skills/<skill>/SKILL.md — 모든 프로젝트에서 자동 인식)
npx @lineedge/lemail-mcp-server install-skill

# 2) 현재 워크스페이스에 설치 (.agent/skills/<skill>/SKILL.md — Git 팀 공유용)
npx @lineedge/lemail-mcp-server install-skill --workspace

# 3) 특정 스킬만 설치 또는 원문 출력 (--skill desk-product-dev | desk-ops-project | desk-ops-meeting | desk-rfp-proposal)
npx @lineedge/lemail-mcp-server install-skill --skill desk-rfp-proposal
npx @lineedge/lemail-mcp-server install-skill --print --skill desk-rfp-proposal
```

> 스킬 파일을 별도 설치하지 않은 환경에서도 MCP 리소스(`lemail://desk/workflow-skill`, `lemail://desk/ops-workflow-skill`, `lemail://desk/meeting-workflow-skill`, `lemail://desk/rfp-workflow-skill`) 또는 프롬프트(`desk_product_dev_workflow`, `desk_ops_project_workflow`, `desk_ops_meeting_workflow`, `desk_rfp_proposal_workflow`)를 통해 동일한 워크플로우 지침을 불러올 수 있습니다.

## 주요 Desk MCP 도구
- **조회 (`mcp:read`)**: `desk_list_projects`, `desk_get_project_context`, `desk_list_tasks`, `desk_get_task_detail`
- **생성/수정 (`mcp:write`)**: `desk_bootstrap_project`(프로젝트·6단계 레인·업무유형·사이클·모듈·라벨·업무 일괄 생성), `desk_create_task`, `desk_update_task`, `desk_move_task_lane`, `desk_archive_task`, `desk_upload_task_attachment`, `desk_add_task_comment`, `desk_create_lane`, `desk_create_task_kind`, `desk_create_cycle`, `desk_create_module`, `desk_create_label`

## 주요 Drive MCP 도구
- **조회 (`mcp:read`)**: `drive_list_items`(폴더·검색·확장자 필터), `drive_list_recent`, `drive_list_shared_with_me`, `drive_get_quota`, `drive_download_file`(`outputPath` 로컬 저장 또는 인라인 텍스트/Base64 반환), `drive_list_shares`, `drive_list_public_links`
- **생성/수정 (`mcp:write`)**: `drive_create_folder`, `drive_upload_file`(`filePath`, `contentText`, `contentBase64` 지원), `drive_rename_item`, `drive_move_item`, `drive_copy_item`, `drive_trash_item`, `drive_restore_item`, `drive_upsert_share`, `drive_delete_share`, `drive_create_public_link`(`shareUrl: "/s/{token}"` 및 `fullShareUrl` 반환), `drive_delete_public_link`

## Web Push 알림 전송 MCP 도구 (`mcp:write`)
- `send_web_push`: 동일 테넌트 내 한 명 이상의 사용자(`userIds`, `emails`, `names`, `recipients`)를 지정해 Web Push 알림(`title`, `body`/`message`, 선택 `url`, `icon`, `badge`, `tag`)을 전송합니다. 중복 지정된 사용자는 자동으로 1회만 발송됩니다.
