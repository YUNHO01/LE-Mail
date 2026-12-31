pub mod admin_drive;
pub mod ai;
pub mod auth;
pub mod backup;
pub mod batch;
pub mod board;
pub mod calendar;
pub mod company;
pub mod contacts;
pub mod desk;
pub mod domain;
pub mod drive;
pub mod facility;
pub mod forms;
pub mod health;
pub mod leave;
pub mod license;
pub mod mail;
pub mod mail_folder;
pub mod mailbox;
pub mod mcp;
pub mod monitoring;
pub mod oauth;
pub mod org;
pub mod platform;
pub mod push;
pub mod settings;
pub mod spam;
pub mod users;
pub mod visitor;
pub mod visitor_admin;
pub mod visitor_public;

use crate::state::AppState;
use axum::routing::{get, post, put};
use axum::Router;
use utoipa::openapi::security::{HttpAuthScheme, HttpBuilder, SecurityScheme};
use utoipa::{Modify, OpenApi};

struct SecurityAddon;

impl Modify for SecurityAddon {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        if let Some(components) = openapi.components.as_mut() {
            components.add_security_scheme(
                "bearerAuth",
                SecurityScheme::Http(
                    HttpBuilder::new()
                        .scheme(HttpAuthScheme::Bearer)
                        .bearer_format("JWT")
                        .build(),
                ),
            );
        }
    }
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "LEMail Server REST API",
        description = "LEMail SMTP 메일 서버 관리자 및 웹메일 사용자용 REST API 명세서 (Rust v2)",
        version = "2.0.0"
    ),
    tags(
        (name = "Health", description = "서버 및 인프라 상태 확인"),
        (name = "License", description = "정품 라이선스 및 공개 브랜드 정보"),
        (name = "Auth", description = "사용자 인증 및 로그인"),
        (name = "Users", description = "사용자 계정 관리"),
        (name = "Domains", description = "도메인 관리"),
        (name = "Platform Settings", description = "플랫폼 전역 시스템 환경설정 (PLATFORM_ADMIN 전용)"),
        (name = "Admin AI Settings", description = "테넌트 AI 지원 및 MCP 정책 설정"),
        (name = "Org", description = "조직도/부서/직급/직책 관리"),
        (name = "CompanyInfo", description = "회사 기본정보 및 회계/근무 기준 관리"),
        (name = "Leave", description = "연차·대체휴가 정책, 휴가 유형 및 현황/사용 관리"),
        (name = "Forms", description = "테넌트 양식 분류 및 양식 빌더 관리"),
        (name = "Mailboxes", description = "사서함 및 도메인 관리"),
        (name = "MailFolders", description = "편지함 트리 관리"),
        (name = "Mails", description = "메일 목록/상세 조회 및 첨부파일/EML 다운로드"),
        (name = "Spam", description = "스팸 규칙 관리"),
        (name = "Quarantine", description = "격리함 관리"),
        (name = "Monitoring", description = "메일 큐 현황 및 시스템 자원 모니터링"),
        (name = "Contacts", description = "주소록 및 그룹 관리"),
        (name = "Calendar", description = "일정 및 캘린더 관리"),
        (name = "Desk", description = "업무 데스크 칸반 보드 및 협업 관리"),
        (name = "Drive", description = "기업용 클라우드 드라이브 및 대용량 분할 업로드"),
        (name = "AdminDrive", description = "관리자 드라이브 사용량 조회 및 사용자별 용량 지정"),
        (name = "Board", description = "사내 게시판 조회·작성·댓글·첨부·읽음 확인"),
        (name = "AdminBoard", description = "관리자 사내 게시판·권한(전사/부서/사용자)·신고 관리"),
        (name = "AdminFacility", description = "관리자 시설·자원 및 예약 관리"),
        (name = "DeskFacility", description = "사용자/담당자 시설·자원 조회 및 예약"),
        (name = "AdminVisitor", description = "관리자 방문관리(사업장·구역·정책·약관·출입대장·블랙리스트)"),
        (name = "DeskVisitor", description = "임직원·안내데스크 방문관리(초청·승인·입퇴실)"),
        (name = "PublicVisitor", description = "외부 방문객 경량 토큰 사전등록·약관동의·QR 확인"),
        (name = "Holidays", description = "시스템 공휴일 관리"),
        (name = "MailBackup", description = "메일 ZIP 백업 및 다운로드"),
        (name = "Push", description = "웹 푸시 알림 구독 및 설정"),
        (name = "AI", description = "AI 메일 요약 및 설정"),
        (name = "MCP", description = "Model Context Protocol SSE 서버"),
        (name = "Platform", description = "SaaS 플랫폼 전체 테넌트·요금제 관리"),
        (name = "Billing", description = "테넌트 구독 및 사용량 조회")
    ),
    modifiers(&SecurityAddon),
    paths(
        health::get_hello,
        health::get_health,
        license::get_public_brand,
        license::get_admin_license_status,
        license::post_register_license,
        license::get_platform_license_status,
        license::post_platform_register_license,
        auth::login,
        auth::admin_login,
        auth::platform_login,
        auth::saas_register,
        auth::logout,
        auth::get_profile,
        auth::exchange_api_key,
        auth::list_api_keys,
        auth::create_api_key,
        auth::toggle_api_key,
        auth::delete_api_key,
        auth::webauthn_register_options,
        auth::webauthn_register_verify,
        auth::webauthn_list_credentials,
        auth::webauthn_delete_credential,
        auth::webauthn_login_options,
        auth::webauthn_login_verify,
        users::list_users,
        users::get_my_storage_usage,
        users::get_my_signature,
        users::update_my_signature,
        users::change_my_password,
        users::get_user,
        users::create_user,
        users::update_user,
        users::bulk_update_mailbox_quota,
        users::delete_user,
        domain::list_domains,
        domain::list_active_domains,
        domain::get_domain,
        domain::create_domain,
        domain::update_domain,
        domain::delete_domain,
        domain::generate_dkim,
        domain::get_dkim,
        domain::health_check_domain,
        settings::get_step_settings,
        settings::save_step_settings,
        settings::get_ai_admin_settings,
        settings::save_ai_admin_settings,
        settings::test_relay,
        settings::test_redis,
        settings::test_storage,
        settings::restart_module,
        settings::get_modules_status,
        settings::reveal_secret,
        org::list_departments,
        org::get_department_tree,
        org::create_department,
        org::update_department,
        org::move_department,
        org::delete_department,
        org::list_ranks,
        org::create_rank,
        org::update_rank,
        org::bulk_delete_ranks,
        org::preset_ranks,
        org::list_titles,
        org::create_title,
        org::update_title,
        org::bulk_delete_titles,
        org::sync_ams,
        org::list_sync_logs,
        org::get_sync_settings,
        org::update_sync_settings,
        org::pull_sync,
        mailbox::get_statistics,
        mailbox::list_mailboxes,
        mailbox::get_mailbox,
        mailbox::create_mailbox,
        mailbox::update_mailbox,
        mailbox::delete_mailbox,
        mail_folder::list_folders,
        mail_folder::create_folder,
        mail_folder::update_folder,
        mail_folder::delete_folder,
        mail::list_mails,
        mail::get_mail,
        mail::download_raw,
        mail::download_attachment,
        mail::send_mail,
        mail::save_draft,
        mail::retry_mail,
        mail::bulk_retry_mail,
        mail::report_spam,
        mail::unreport_spam,
        mail::mark_read,
        mail::mark_starred,
        mail::move_mail,
        mail::delete_mail,
        mail::bulk_delete,
        mail::bulk_move,
        spam::list_spam_rules,
        spam::create_spam_rule,
        spam::delete_spam_rule,
        spam::get_spam_analytics,
        spam::get_spam_config,
        spam::update_spam_config,
        spam::test_clamav_connection,
        spam::list_security_incidents,
        spam::unlock_security_incident,
        spam::parse_dmarc_report,
        spam::get_bayesian_stats,
        spam::spam_report_message,
        spam::spam_unreport_message,
        spam::list_quarantine,
        spam::get_quarantine_stats,
        spam::purge_expired_quarantine,
        spam::get_quarantine_detail,
        spam::release_quarantine,
        spam::drop_quarantine,
        monitoring::get_queue_stats,
        monitoring::get_system_overview,
        monitoring::get_platform_infra_overview,
        monitoring::get_platform_monitoring_traffic,
        monitoring::get_platform_monitoring_usage,
        monitoring::list_platform_monitoring_errors,
        monitoring::get_platform_monitoring_error_detail,
        contacts::list_contacts,
        contacts::list_company_users,
        contacts::search_contacts,
        contacts::check_emails,
        contacts::create_contact,
        contacts::get_contact,
        contacts::update_contact,
        contacts::delete_contact,
        contacts::toggle_star,
        contacts::bulk_delete_contacts,
        contacts::list_groups,
        contacts::create_group,
        contacts::update_group,
        contacts::delete_group,
        contacts::import_contacts,
        contacts::export_contacts,
        calendar::list_calendars,
        calendar::create_calendar,
        calendar::update_calendar,
        calendar::delete_calendar,
        calendar::list_events,
        calendar::create_event,
        calendar::update_event,
        calendar::delete_event,
        calendar::export_ics,
        calendar::import_ics,
        calendar::list_holidays,
        calendar::get_holiday_settings,
        calendar::update_holiday_settings,
        calendar::sync_holidays,
        calendar::import_holidays_ics,
        calendar::create_holiday,
        calendar::update_holiday,
        calendar::delete_holiday,
        company::get_company_info,
        company::update_company_info,
        company::list_company_info_audit_logs,
        leave::get_leave_policy,
        leave::update_leave_policy,
        leave::list_leave_types,
        leave::create_leave_type,
        leave::update_leave_type,
        leave::delete_leave_type,
        forms::list_form_categories,
        forms::create_form_category,
        forms::update_form_category,
        forms::delete_form_category,
        forms::list_forms,
        forms::get_form,
        forms::create_form,
        forms::update_form,
        forms::delete_form,
        forms::duplicate_form,
        forms::publish_form,
        forms::list_form_revisions,
        forms::restore_form_revision,
        leave::list_admin_leave_balances,
        leave::export_admin_leave_balances_csv,
        leave::preview_annual_grants,
        leave::generate_annual_grants,
        leave::create_leave_adjustment,
        leave::list_leave_adjustments,
        leave::create_comp_grant,
        leave::list_comp_grants,
        leave::batch_adjust_leave,
        leave::get_user_grant_history,
        leave::get_my_or_user_grant_history,
        batch::list_batch_configs,
        batch::update_batch_config,
        batch::list_batch_logs,
        batch::run_leave_batch_manual,
        leave::get_user_leave_balance,
        leave::list_leave_usages,
        leave::preview_leave_usage,
        leave::create_leave_usage,
        leave::confirm_leave_usage,
        leave::confirm_leave_usage_by_ref,
        leave::cancel_leave_usage,
        leave::cancel_leave_usage_by_ref,
        backup::list_backups,
        backup::create_backup,
        backup::download_backup,
        push::get_vapid_public_key,
        push::list_subscriptions,
        push::register_subscription,
        push::delete_subscription,
        push::update_push_settings,
        push::send_test_push,
        push::send_push_to_users,
        ai::get_ai_policy,
        ai::get_ai_settings,
        ai::update_ai_settings,
        ai::get_mail_summary,
        ai::summarize_mail,
        ai::test_ai_settings,
        ai::draft_mail_ai,
        ai::draft_board_ai,
        ai::analyze_image_ai,
        ai::parse_contacts_ai,
        ai::parse_calendar_ai,
        ai::parse_desk_task_ai,
        mcp::mcp_health,
        mcp::mcp_streamable_post,
        mcp::mcp_streamable_get,
        mcp::mcp_streamable_delete,
        mcp::mcp_sse,
        mcp::mcp_messages,
        oauth::oauth_protected_resource,
        oauth::oauth_authorization_server,
        oauth::oauth_register_client,
        oauth::oauth_authorize,
        oauth::oauth_authorize_info,
        oauth::oauth_authorize_approve,
        oauth::oauth_token,
        oauth::oauth_list_connections,
        oauth::oauth_revoke_connection,
        mcp::download_mcp_skill,
        platform::get_platform_overview,
        platform::list_tenants,
        platform::create_tenant,
        platform::update_tenant,
        platform::update_tenant_status,
        platform::update_tenant_subscription,
        platform::list_platform_plans,
        platform::update_platform_plan,
        platform::get_my_subscription,
        platform::get_my_storage_breakdown,
        platform::get_platform_tenant_storage,
        platform::reconcile_platform_tenant_storage,
        platform::bulk_update_platform_tenant_mailbox_quota,
        platform::get_tenant_org_sharing,
        platform::update_tenant_org_sharing,
        platform::reorder_tenants,
        platform::list_public_plans,
        desk::get_desk_home,
        desk::search_desk,
        desk::list_projects,
        desk::create_project,
        desk::bootstrap_project,
        desk::get_project,
        desk::update_project,
        desk::update_project_preference,
        desk::delete_project,
        desk::list_members,
        desk::upsert_member,
        desk::delete_member,
        desk::list_lanes,
        desk::create_lane,
        desk::list_tasks,
        desk::list_tasks_paged,
        desk::get_task,
        desk::get_project_metrics,
        desk::get_project_relations,
        desk::get_project_workflow,
        desk::list_task_relations,
        desk::create_task_relation,
        desk::delete_task_relation,
        desk::create_task,
        desk::update_task,
        desk::archive_task,
        desk::restore_task,
        desk::delete_task,
        desk::list_comments,
        desk::create_comment,
        desk::update_comment,
        desk::delete_comment,
        desk::list_history,
        // Board & AdminBoard
        board::admin_list_boards,
        board::admin_create_board,
        board::admin_update_board,
        board::admin_reorder_boards,
        board::admin_delete_board,
        board::admin_get_board_permissions,
        board::admin_set_board_permissions,
        board::list_my_boards,
        board::get_board,
        board::get_board_feed,
        board::list_board_posts,
        board::list_board_drafts,
        board::get_board_post,
        board::create_board_post,
        board::update_board_post,
        board::delete_board_post,
        board::toggle_pin_post,
        board::upload_board_attachment,
        board::upload_board_attachments_from_drive,
        board::download_board_attachment,
        board::delete_board_attachment,
        board::list_board_comments,
        board::create_board_comment,
        board::update_board_comment,
        board::delete_board_comment,
        board::toggle_board_reaction,
        board::toggle_board_bookmark,
        board::list_board_bookmarks,
        board::acknowledge_board_post,
        board::get_board_post_reads,
        board::create_board_report,
        board::admin_list_board_reports,
        board::admin_resolve_board_report,
        board::summarize_board_post_ai,
        // AdminFacility
        facility::admin_list_facility_groups,
        facility::admin_create_facility_group,
        facility::admin_update_facility_group,
        facility::admin_reorder_facility_groups,
        facility::admin_delete_facility_group,
        facility::admin_list_facilities,
        facility::admin_create_facility,
        facility::admin_get_facility,
        facility::admin_update_facility,
        facility::admin_delete_facility,
        facility::admin_list_facility_managers,
        facility::admin_set_facility_managers,
        facility::admin_list_facility_bookings,
        facility::admin_get_facility_booking,
        facility::admin_get_facility_booking_histories,
        facility::admin_approve_facility_booking,
        facility::admin_reject_facility_booking,
        facility::admin_cancel_facility_booking,
        // DeskFacility
        facility::desk_list_facility_groups,
        facility::desk_list_facilities,
        facility::desk_get_facility,
        facility::desk_get_facility_timeline,
        facility::desk_create_facility_booking,
        facility::desk_list_my_facility_bookings,
        facility::desk_list_pending_approvals,
        facility::desk_get_facility_booking,
        facility::desk_get_facility_booking_histories,
        facility::desk_cancel_facility_booking,
        facility::desk_approve_facility_booking,
        facility::desk_reject_facility_booking,
        facility::desk_manager_cancel_facility_booking,
        visitor_admin::admin_list_visitor_sites,
        visitor_admin::admin_list_visitor_zones,
        visitor_admin::admin_list_visitor_policies,
        visitor_admin::admin_upsert_visitor_policy,
        visitor_admin::admin_list_visitor_terms,
        visitor_admin::admin_create_visitor_term,
        visitor_admin::admin_activate_visitor_term,
        visitor_admin::admin_list_visitor_blacklist,
        visitor_admin::admin_create_visitor_blacklist,
        visitor_admin::admin_toggle_visitor_blacklist,
        visitor_admin::admin_delete_visitor_blacklist,
        visitor_admin::admin_list_visitor_staff_roles,
        visitor_admin::admin_create_visitor_staff_role,
        visitor_admin::admin_delete_visitor_staff_role,
        visitor_admin::admin_list_visitor_requests,
        visitor_admin::admin_export_visitor_requests_csv,
        visitor_admin::admin_get_visitor_audit_logs,
        visitor_admin::admin_force_cancel_visitor_request,
        visitor::desk_get_visitor_meta,
        visitor::desk_list_my_visitors,
        visitor::desk_create_visitor_request,
        visitor::desk_get_visitor_request,
        visitor::desk_update_visitor_request,
        visitor::desk_cancel_visitor_request,
        visitor::desk_list_pending_visitor_approvals,
        visitor::desk_approve_visitor_request,
        visitor::desk_reject_visitor_request,
        visitor::reception_dashboard,
        visitor::reception_check_in,
        visitor::reception_check_out,
        visitor::reception_create_walk_in,
        visitor::reception_get_walk_in_qr,
        visitor::reception_dispatch_walk_in,
        visitor_public::public_get_visitor_pass,
        visitor_public::public_submit_visitor_pass,
        visitor_public::public_get_walk_in_site,
        visitor_public::public_submit_walk_in,
        drive::init_chunked_upload,
        drive::upload_chunk_part,
        drive::complete_chunked_upload,
        drive::abort_chunked_upload,
        drive::upload_single_file,
        drive::download_drive_file,
        drive::get_my_drive_quota,
        drive::create_drive_folder,
        drive::list_drive_items,
        drive::list_recent_drive_items,
        drive::rename_drive_item,
        drive::move_drive_item,
        drive::copy_drive_item,
        drive::toggle_drive_item_star,
        drive::trash_drive_item,
        drive::list_drive_trash,
        drive::restore_drive_item,
        drive::permanent_delete_drive_item,
        drive::empty_drive_trash,
        drive::stream_drive_file_content,
        drive::list_drive_item_shares,
        drive::upsert_drive_item_share,
        drive::delete_drive_item_share,
        drive::list_shared_with_me,
        drive::list_drive_public_links,
        drive::create_drive_public_link,
        drive::delete_drive_public_link,
        drive::get_public_drive_link_info,
        drive::download_public_drive_link,
        admin_drive::get_admin_drive_summary,
        admin_drive::list_admin_drive_users,
        admin_drive::update_admin_user_drive_quota,
        admin_drive::bulk_update_admin_user_drive_quota,
        desk::list_modules,
        desk::create_module,
        desk::list_cycles,
        desk::create_cycle,
        desk::list_labels,
        desk::create_label,
        desk::list_pins,
        desk::create_pin,
        desk::delete_pin,
        desk::export_project_json,
        desk::create_task_from_mail,
        desk::list_project_attachments,
        desk::list_attachments,
        desk::register_attachment,
        desk::delete_attachment,
        desk::list_desk_users,
        desk::update_lane,
        desk::delete_lane,
        desk::delete_module,
        desk::delete_cycle,
        desk::delete_label,
        desk::upload_attachment,
        desk::upload_attachments_from_drive,
        desk::download_attachment,
        desk::import_project_json,
        desk::list_task_kinds,
        desk::create_task_kind,
        desk::update_task_kind,
        desk::delete_task_kind,
        settings::get_service_links,
        settings::get_admin_service_links,
        settings::update_admin_service_links,
        settings::get_platform_service_links,
        settings::update_platform_service_links,
    ),
    components(schemas(
        health::HealthResponse,
        crate::error::ErrorResponse,
        crate::services::license::SystemLicenseInfo,
        license::PublicBrandResponse,
        settings::ServiceLinksDto,
        license::RegisterLicenseDto,
        auth::LoginDto,
        auth::SaasRegisterDto,
        auth::ExchangeApiKeyDto,
        auth::UserDto,
        auth::LoginResponseDto,
        auth::LogoutResponse,
        auth::ExchangeApiKeyResponse,
        users::UserItemDto,
        users::PaginatedUsersResponse,
        users::CreateUserDto,
        users::UpdateUserDto,
        users::BulkUpdateMailboxQuotaDto,
        users::StorageUsageDto,
        users::SignatureDto,
        users::ChangePasswordDto,
        forms::FormCategoryDto,
        forms::CreateFormCategoryDto,
        forms::UpdateFormCategoryDto,
        forms::FormDto,
        forms::CreateFormDto,
        forms::UpdateFormDto,
        forms::FormRevisionDto,
        forms::FormListResponseDto,
        domain::DomainDto,
        domain::CreateDomainDto,
        domain::UpdateDomainDto,
        settings::SettingMetadataDto,
        settings::StepSettingsResponseDto,
        settings::UpdateStepSettingsDto,
        org::DepartmentDto,
        org::CreateDepartmentDto,
        org::UpdateDepartmentDto,
        org::MoveDepartmentDto,
        org::OrgRankDto,
        org::OrgTitleDto,
        org::CreateOrgRankDto,
        org::UpdateOrgRankDto,
        org::CreateOrgTitleDto,
        org::UpdateOrgTitleDto,
        org::BulkIdsDto,
        mailbox::MailboxDto,
        mailbox::CreateMailboxDto,
        mailbox::UpdateMailboxDto,
        mail_folder::MailFolderDto,
        mail_folder::CreateMailFolderDto,
        mail_folder::UpdateMailFolderDto,
        mail::MailListItemDto,
        mail::SendMailDto,
        mail::MarkReadDto,
        mail::MarkStarDto,
        mail::MoveMailDto,
        mail::BulkDeleteDto,
        mail::BulkMoveDto,
        spam::SpamRuleDto,
        spam::CreateSpamRuleDto,
        contacts::ContactDto,
        contacts::CompanyUserDto,
        contacts::ContactSearchResultDto,
        contacts::CheckEmailsRequestDto,
        contacts::EmailStatusDto,
        contacts::CheckEmailsResponseDto,
        contacts::CreateContactDto,
        contacts::UpdateContactDto,
        contacts::CreateContactGroupDto,
        calendar::CalendarDto,
        calendar::CreateCalendarDto,
        calendar::CreateEventDto,
        backup::CreateBackupDto,
        push::PushSubscriptionDto,
        push::PushKeysDto,
        push::PushSettingsDto,
        push::SendPushDto,
        ai::UpdateUserAiSettingsDto,
        ai::SummarizeMailDto,
        crate::services::entitlement::TenantEntitlement,
        crate::services::entitlement::ServiceStorageUsageDto,
        crate::services::entitlement::TenantStorageBreakdownDto,
        crate::services::entitlement::TenantStorageReconcileResult,
        platform::PlatformTenantDto,
        platform::PlatformPlanDto,
        platform::CreatePlatformTenantDto,
        platform::UpdatePlatformTenantDto,
        platform::UpdateTenantStatusDto,
        platform::UpdateTenantSubscriptionDto,
        platform::UpdatePlanDto,
        platform::BulkPlatformTenantMailboxQuotaDto,
        platform::TenantOrgSharingTargetDto,
        platform::UpdateTenantOrgSharingDto,
        platform::ReorderTenantsDto,
        desk::DeskProjectDto,
        desk::CreateDeskProjectDto,
        desk::UpdateDeskProjectDto,
        desk::DeskProjectMemberDto,
        desk::UpsertDeskMemberDto,
        desk::DeskLaneDto,
        desk::CreateDeskLaneDto,
        desk::UpdateDeskLaneDto,
        desk::DeskTaskDto,
        desk::CreateDeskTaskAttachmentDto,
        desk::CreateDeskTaskDto,
        desk::UpdateDeskTaskDto,
        desk::DeskTaskCommentDto,
        desk::CreateDeskCommentDto,
        desk::DeskTaskChangeDto,
        desk::DeskHomeResponse,
        desk::DeskSearchResponse,
        desk::DeskModuleDto,
        desk::CreateDeskModuleDto,
        desk::DeskCycleDto,
        desk::CreateDeskCycleDto,
        desk::DeskLabelDto,
        desk::CreateDeskLabelDto,
        desk::DeskPinDto,
        desk::CreateDeskPinDto,
        desk::FromMailTaskDto,
        desk::FromMailInlineImageDto,
        desk::DeskTaskAttachmentDto,
        desk::DeskProjectAttachmentDto,
        desk::RegisterDeskAttachmentDto,
        desk::DeskUserDto,
        desk::UploadDeskAttachmentDto,
        desk::AttachFromDriveDeskDto,
        board::AttachFromDriveBoardDto,
        desk::DeskTaskKindDto,
        desk::BootstrapDeskProjectDto,
        desk::BootstrapDeskTaskKindDto,
        desk::BootstrapDeskTaskItemDto,
        desk::BootstrapDeskProjectResponse,
        desk::CreateDeskTaskKindDto,
        desk::UpdateDeskTaskKindDto,
        desk::DeskProjectWorkflowEdgeDto,
        desk::DeskProjectWorkflowDto,
        facility::FacilityStatus,
        facility::FacilityApprovalPolicy,
        facility::FacilityGroupDto,
        facility::CreateFacilityGroupRequest,
        facility::UpdateFacilityGroupRequest,
        facility::ReorderFacilityGroupsRequest,
        facility::FacilityManagerDto,
        facility::FacilityManagerInput,
        facility::FacilityDto,
        facility::FacilityDetailDto,
        facility::FacilityListResponse,
        facility::CreateFacilityRequest,
        facility::UpdateFacilityRequest,
        facility::SetFacilityManagersRequest,
        facility::FacilityBookingStatus,
        facility::FacilityBookingAction,
        facility::FacilityBookingActorRole,
        facility::FacilityBookingDto,
        facility::FacilityBookingHistoryDto,
        facility::FacilityBookingDetailDto,
        facility::FacilityBookingListResponse,
        facility::ExternalAttendeeInput,
        facility::CreateFacilityBookingRequest,
        facility::CreateFacilityBookingResponse,
        facility::ApproveFacilityBookingRequest,
        facility::RejectFacilityBookingRequest,
        facility::CancelFacilityBookingRequest,
        facility::FacilityTimelineSlotDto,
        facility::FacilityTimelineItemDto,
        facility::FacilityTimelineResponse,
        crate::services::leave_batch::TenantBatchConfigDto,
        crate::services::leave_batch::UpdateTenantBatchConfigDto,
        crate::services::leave_batch::TenantBatchLogDto,
        crate::services::leave_batch::RunLeaveBatchRequestDto,
        crate::services::leave_batch::RunLeaveBatchResponseDto,
        visitor_admin::VisitorSiteDto,
        visitor_admin::VisitorZoneDto,
        visitor_admin::VisitorPolicyDto,
        visitor_admin::UpsertVisitorPolicyRequest,
        visitor_admin::VisitorTermDto,
        visitor_admin::CreateVisitorTermRequest,
        visitor_admin::VisitorBlacklistDto,
        visitor_admin::CreateVisitorBlacklistRequest,
        visitor_admin::ToggleBlacklistRequest,
        visitor_admin::VisitorStaffRoleDto,
        visitor_admin::CreateVisitorStaffRoleRequest,
        visitor_admin::VisitorLedgerItemDto,
        visitor_admin::VisitorLedgerListResponse,
        visitor_admin::VisitorAuditLogDto,
        visitor_admin::VisitorForceCancelRequest,
        visitor::VisitorDeviceItem,
        visitor::VisitorMetaResponse,
        visitor::VisitorRequestDto,
        visitor::VisitorConsentDto,
        visitor::VisitorRequestDetailDto,
        visitor::CreateVisitorInviteRequest,
        visitor::UpdateVisitorInviteRequest,
        visitor::VisitorReasonBody,
        visitor::ReceptionDashboardSummaryDto,
        visitor::ReceptionDashboardResponse,
        visitor::VisitorCheckInBody,
        visitor::WalkInCreateBody,
        visitor_public::PublicVisitorPassDto,
        visitor_public::PublicConsentInput,
        visitor_public::PublicVisitorPreRegisterRequest,
    ))
)]
pub struct ApiDoc;

pub fn api_router() -> Router<AppState> {
    Router::new()
        // Health
        .route("/", get(health::get_hello))
        .route("/health", get(health::get_health))
        // License
        .route("/license/public", get(license::get_public_brand))
        .route("/admin/license/status", get(license::get_admin_license_status))
        .route("/admin/license/register", post(license::post_register_license))
        .route("/platform/license/status", get(license::get_platform_license_status))
        .route("/platform/license/register", post(license::post_platform_register_license))
        // Auth
        .route("/auth/login", post(auth::login))
        .route("/auth/admin/login", post(auth::admin_login))
        .route("/auth/logout", post(auth::logout))
        .route("/auth/profile", get(auth::get_profile))
        .route("/auth/exchange-api-key", post(auth::exchange_api_key))
        .route(
            "/auth/api-keys",
            get(auth::list_api_keys).post(auth::create_api_key),
        )
        .route(
            "/auth/api-keys/{id}/toggle",
            axum::routing::patch(auth::toggle_api_key),
        )
        .route(
            "/auth/api-keys/{id}",
            axum::routing::delete(auth::delete_api_key),
        )
        .route(
            "/auth/webauthn/register/options",
            post(auth::webauthn_register_options),
        )
        .route(
            "/auth/webauthn/register/verify",
            post(auth::webauthn_register_verify),
        )
        .route(
            "/auth/webauthn/credentials",
            get(auth::webauthn_list_credentials),
        )
        .route(
            "/auth/webauthn/credentials/{id}",
            axum::routing::delete(auth::webauthn_delete_credential),
        )
        .route(
            "/auth/webauthn/login/options",
            post(auth::webauthn_login_options),
        )
        .route(
            "/auth/webauthn/login/verify",
            post(auth::webauthn_login_verify),
        )
        // Users
        .route("/users", get(users::list_users).post(users::create_user))
        .route(
            "/users/bulk-quota",
            axum::routing::patch(users::bulk_update_mailbox_quota),
        )
        .route("/users/me/storage-usage", get(users::get_my_storage_usage))
        .route(
            "/users/me/signature",
            get(users::get_my_signature).put(users::update_my_signature),
        )
        .route("/users/me/password", put(users::change_my_password))
        .route(
            "/users/{id}",
            get(users::get_user)
                .patch(users::update_user)
                .delete(users::delete_user),
        )
        // Domains
        .route("/domains", get(domain::list_domains).post(domain::create_domain))
        .route("/domains/active", get(domain::list_active_domains))
        .route(
            "/domains/{id}",
            get(domain::get_domain)
                .patch(domain::update_domain)
                .delete(domain::delete_domain),
        )
        .route("/domains/{id}/generate-dkim", post(domain::generate_dkim))
        .route("/domains/{id}/dkim", get(domain::get_dkim))
        .route("/domains/{id}/health-check", get(domain::health_check_domain))
        // Platform Global Settings (PLATFORM_ADMIN)
        .route(
            "/platform/settings/step/{step}",
            get(settings::get_step_settings).put(settings::save_step_settings),
        )
        .route("/platform/settings/test-relay", post(settings::test_relay))
        .route("/platform/settings/test-redis", post(settings::test_redis))
        .route("/platform/settings/test-storage", post(settings::test_storage))
        .route("/platform/settings/restart-module", post(settings::restart_module))
        .route("/platform/settings/modules-status", get(settings::get_modules_status))
        .route("/platform/settings/reveal-secret", post(settings::reveal_secret))
        // Tenant AI Policy Settings (AdminUser)
        .route(
            "/admin/ai-settings",
            get(settings::get_ai_admin_settings).put(settings::save_ai_admin_settings),
        )
        // Org
        .route(
            "/org/departments",
            get(org::list_departments).post(org::create_department),
        )
        .route("/org/departments/tree", get(org::get_department_tree))
        .route(
            "/org/departments/{id}",
            axum::routing::patch(org::update_department)
                .delete(org::delete_department),
        )
        .route(
            "/org/departments/{id}/move",
            axum::routing::patch(org::move_department),
        )
        .route(
            "/org/ranks",
            get(org::list_ranks).post(org::create_rank),
        )
        .route("/org/ranks/bulk-delete", post(org::bulk_delete_ranks))
        .route("/org/ranks/preset", post(org::preset_ranks))
        .route("/org/ranks/{id}", axum::routing::patch(org::update_rank))
        .route(
            "/org/titles",
            get(org::list_titles).post(org::create_title),
        )
        .route("/org/titles/bulk-delete", post(org::bulk_delete_titles))
        .route("/org/titles/{id}", axum::routing::patch(org::update_title))
        .route("/org/sync/ams", post(org::sync_ams))
        .route("/org/sync/logs", get(org::list_sync_logs))
        .route(
            "/org/sync/settings",
            get(org::get_sync_settings).patch(org::update_sync_settings),
        )
        .route("/org/sync/pull", post(org::pull_sync))
        // Mailboxes
        .route("/mailboxes/statistics", get(mailbox::get_statistics))
        .route(
            "/mailboxes",
            get(mailbox::list_mailboxes).post(mailbox::create_mailbox),
        )
        .route(
            "/mailboxes/{id}",
            get(mailbox::get_mailbox)
                .patch(mailbox::update_mailbox)
                .delete(mailbox::delete_mailbox),
        )
        // Mail Folders
        .route(
            "/mail-folders",
            get(mail_folder::list_folders).post(mail_folder::create_folder),
        )
        .route(
            "/mail-folders/{id}",
            axum::routing::patch(mail_folder::update_folder)
                .delete(mail_folder::delete_folder),
        )
        // Mails
        .route("/mails", get(mail::list_mails))
        .route("/mails/send", post(mail::send_mail))
        .route("/mails/drafts", post(mail::save_draft))
        .route("/mails/bulk-delete", post(mail::bulk_delete))
        .route("/mails/bulk-move", post(mail::bulk_move))
        .route("/mails/bulk-retry", post(mail::bulk_retry_mail))
        .route("/mails/{id}/retry", post(mail::retry_mail))
        .route("/mails/{id}/report-spam", post(mail::report_spam))
        .route("/mails/{id}/unreport-spam", post(mail::unreport_spam))
        .route(
            "/mails/{id}",
            get(mail::get_mail).delete(mail::delete_mail),
        )
        .route("/mails/{id}/raw", get(mail::download_raw))
        .route(
            "/mails/{id}/attachments/{attachment_id}",
            get(mail::download_attachment),
        )
        .route("/mails/{id}/read", axum::routing::patch(mail::mark_read))
        .route("/mails/{id}/star", axum::routing::patch(mail::mark_starred))
        .route("/mails/{id}/move", axum::routing::patch(mail::move_mail))
        // Spam & Quarantine
        .route("/spam/analytics", get(spam::get_spam_analytics))
        .route(
            "/spam/config",
            get(spam::get_spam_config).patch(spam::update_spam_config),
        )
        .route(
            "/spam/clamav/test-connection",
            post(spam::test_clamav_connection),
        )
        .route("/spam/security-incidents", get(spam::list_security_incidents))
        .route(
            "/spam/security-incidents/{user_id}/unlock",
            post(spam::unlock_security_incident),
        )
        .route("/spam/dmarc-reports/parse", post(spam::parse_dmarc_report))
        .route("/spam/bayesian/stats", get(spam::get_bayesian_stats))
        .route(
            "/spam/report/{message_id}",
            post(spam::spam_report_message),
        )
        .route(
            "/spam/unreport/{message_id}",
            post(spam::spam_unreport_message),
        )
        .route(
            "/spam/rules",
            get(spam::list_spam_rules).post(spam::create_spam_rule),
        )
        .route(
            "/spam/rules/{id}",
            axum::routing::delete(spam::delete_spam_rule),
        )
        .route("/admin/quarantine", get(spam::list_quarantine))
        .route("/admin/quarantine/stats", get(spam::get_quarantine_stats))
        .route(
            "/admin/quarantine/purge-expired",
            post(spam::purge_expired_quarantine),
        )
        .route(
            "/admin/quarantine/{id}",
            get(spam::get_quarantine_detail).delete(spam::drop_quarantine),
        )
        .route(
            "/admin/quarantine/{id}/release",
            post(spam::release_quarantine),
        )
        // Monitoring
        .route("/admin/monitoring/queue", get(monitoring::get_queue_stats))
        .route(
            "/admin/monitoring/overview",
            get(monitoring::get_system_overview),
        )
        // Contacts
        .route(
            "/contacts",
            get(contacts::list_contacts).post(contacts::create_contact),
        )
        .route("/contacts/company-users", get(contacts::list_company_users))
        .route("/contacts/search", get(contacts::search_contacts))
        .route("/contacts/check-emails", post(contacts::check_emails))
        .route("/contacts/bulk-delete", post(contacts::bulk_delete_contacts))
        .route("/contacts/import", post(contacts::import_contacts))
        .route("/contacts/export", get(contacts::export_contacts))
        .route(
            "/contacts/groups",
            get(contacts::list_groups).post(contacts::create_group),
        )
        .route(
            "/contacts/groups/{id}",
            axum::routing::patch(contacts::update_group)
                .delete(contacts::delete_group),
        )
        .route(
            "/contacts/{id}",
            get(contacts::get_contact)
                .patch(contacts::update_contact)
                .delete(contacts::delete_contact),
        )
        .route(
            "/contacts/{id}/star",
            axum::routing::patch(contacts::toggle_star),
        )
        // Calendar & Holidays
        .route(
            "/calendar/calendars",
            get(calendar::list_calendars).post(calendar::create_calendar),
        )
        .route(
            "/calendar/calendars/{id}",
            axum::routing::patch(calendar::update_calendar)
                .delete(calendar::delete_calendar),
        )
        .route(
            "/calendar/events",
            get(calendar::list_events).post(calendar::create_event),
        )
        .route(
            "/calendar/events/{id}",
            axum::routing::patch(calendar::update_event)
                .delete(calendar::delete_event),
        )
        .route("/calendar/export-ics", get(calendar::export_ics))
        .route("/calendar/import-ics", post(calendar::import_ics))
        .route(
            "/admin/holidays",
            get(calendar::list_holidays).post(calendar::create_holiday),
        )
        .route(
            "/admin/holidays/settings",
            get(calendar::get_holiday_settings).patch(calendar::update_holiday_settings),
        )
        .route("/service-links", get(settings::get_service_links))
        .route(
            "/admin/settings/links",
            get(settings::get_admin_service_links).patch(settings::update_admin_service_links),
        )
        .route("/admin/holidays/sync", post(calendar::sync_holidays))
        .route(
            "/admin/holidays/import-ics",
            post(calendar::import_holidays_ics),
        )
        .route(
            "/admin/holidays/{id}",
            axum::routing::patch(calendar::update_holiday)
                .delete(calendar::delete_holiday),
        )
        .route(
            "/admin/company-info",
            get(company::get_company_info).put(company::update_company_info),
        )
        .route(
            "/admin/company-info/audit-logs",
            get(company::list_company_info_audit_logs),
        )
        .route(
            "/admin/leave/policy",
            get(leave::get_leave_policy).put(leave::update_leave_policy),
        )
        .route("/leave/types", get(leave::list_leave_types))
        .route("/admin/leave/types", post(leave::create_leave_type))
        .route(
            "/admin/leave/types/{id}",
            axum::routing::patch(leave::update_leave_type).delete(leave::delete_leave_type),
        )
        .route(
            "/admin/form-categories",
            get(forms::list_form_categories).post(forms::create_form_category),
        )
        .route(
            "/admin/form-categories/{id}",
            axum::routing::patch(forms::update_form_category).delete(forms::delete_form_category),
        )
        .route(
            "/admin/forms",
            get(forms::list_forms).post(forms::create_form),
        )
        .route(
            "/admin/forms/{id}",
            get(forms::get_form)
                .patch(forms::update_form)
                .delete(forms::delete_form),
        )
        .route("/admin/forms/{id}/duplicate", post(forms::duplicate_form))
        .route("/admin/forms/{id}/publish", post(forms::publish_form))
        .route("/admin/forms/{id}/revisions", get(forms::list_form_revisions))
        .route(
            "/admin/forms/{id}/revisions/{version}/restore",
            post(forms::restore_form_revision),
        )
        .route("/admin/leave/balances", get(leave::list_admin_leave_balances))
        .route(
            "/admin/leave/balances/export",
            get(leave::export_admin_leave_balances_csv),
        )
        .route(
            "/admin/leave/annual-grants/preview",
            post(leave::preview_annual_grants),
        )
        .route(
            "/admin/leave/annual-grants/generate",
            post(leave::generate_annual_grants),
        )
        .route(
            "/admin/leave/adjustments",
            get(leave::list_leave_adjustments).post(leave::create_leave_adjustment),
        )
        .route(
            "/admin/leave/comp-grants",
            get(leave::list_comp_grants).post(leave::create_comp_grant),
        )
        .route(
            "/admin/leave/batch-adjust",
            post(leave::batch_adjust_leave),
        )
        .route(
            "/admin/leave/users/{userId}/grant-history",
            get(leave::get_user_grant_history),
        )
        .route(
            "/leave/users/{userId}/grant-history",
            get(leave::get_my_or_user_grant_history),
        )
        .route("/admin/batches", get(batch::list_batch_configs))
        .route("/admin/batches/logs", get(batch::list_batch_logs))
        .route("/admin/batches/run", post(batch::run_leave_batch_manual))
        .route("/admin/batches/{code}", put(batch::update_batch_config))
        .route("/leave/users/{userId}/balance", get(leave::get_user_leave_balance))
        .route(
            "/leave/usages",
            get(leave::list_leave_usages).post(leave::create_leave_usage),
        )
        .route("/leave/usages/preview", post(leave::preview_leave_usage))
        .route("/leave/usages/{id}/confirm", post(leave::confirm_leave_usage))
        .route("/leave/usages/{id}/cancel", post(leave::cancel_leave_usage))
        .route(
            "/leave/usages/by-ref/{externalRefId}/confirm",
            post(leave::confirm_leave_usage_by_ref),
        )
        .route(
            "/leave/usages/by-ref/{externalRefId}/cancel",
            post(leave::cancel_leave_usage_by_ref),
        )
        // Mail Backup
        .route(
            "/mail/backup",
            get(backup::list_backups).post(backup::create_backup),
        )
        .route(
            "/mail/backup/download/{token}",
            get(backup::download_backup),
        )
        // Push
        .route("/push/vapid-public-key", get(push::get_vapid_public_key))
        .route(
            "/push/subscriptions",
            get(push::list_subscriptions).post(push::register_subscription),
        )
        .route(
            "/push/subscriptions/{id}",
            axum::routing::delete(push::delete_subscription),
        )
        .route(
            "/push/settings",
            axum::routing::patch(push::update_push_settings),
        )
        .route("/push/test", post(push::send_test_push))
        .route("/push/send", post(push::send_push_to_users))
        // AI
        .route("/ai/policy", get(ai::get_ai_policy))
        .route(
            "/ai/settings",
            get(ai::get_ai_settings).put(ai::update_ai_settings),
        )
        .route("/ai/settings/test", post(ai::test_ai_settings))
        .route("/ai/mail/summarize", post(ai::summarize_mail))
        .route("/ai/mail/summarize/{mail_id}", get(ai::get_mail_summary))
        .route("/ai/mail/draft", post(ai::draft_mail_ai))
        .route("/ai/board/draft", post(ai::draft_board_ai))
        .route("/ai/mail/analyze-image", post(ai::analyze_image_ai))
        .route("/ai/contacts/parse", post(ai::parse_contacts_ai))
        .route("/ai/calendar/parse", post(ai::parse_calendar_ai))
        .route("/ai/desk/parse", post(ai::parse_desk_task_ai))
        // MCP
        .route(
            "/mcp",
            post(mcp::mcp_streamable_post)
                .get(mcp::mcp_streamable_get)
                .delete(mcp::mcp_streamable_delete),
        )
        .route("/mcp/health", get(mcp::mcp_health))
        .route("/mcp/sse", get(mcp::mcp_sse))
        .route("/mcp/messages", post(mcp::mcp_messages))
        .route("/mcp/skills/{skill_name}", get(mcp::download_mcp_skill))
        // OAuth 2.1 (MCP)
        .route("/oauth/register", post(oauth::oauth_register_client))
        .route("/oauth/authorize", get(oauth::oauth_authorize))
        .route("/oauth/authorize/info", get(oauth::oauth_authorize_info))
        .route("/oauth/authorize/approve", post(oauth::oauth_authorize_approve))
        .route("/oauth/token", post(oauth::oauth_token))
        .route("/oauth/connections", get(oauth::oauth_list_connections))
        .route(
            "/oauth/connections/{clientId}",
            axum::routing::delete(oauth::oauth_revoke_connection),
        )
        // Platform & Billing
        .route("/platform/overview", get(platform::get_platform_overview))
        .route(
            "/platform/links",
            get(settings::get_platform_service_links).patch(settings::update_platform_service_links),
        )
        .route("/platform/monitoring/infra", get(monitoring::get_platform_infra_overview))
        .route("/platform/monitoring/traffic", get(monitoring::get_platform_monitoring_traffic))
        .route("/platform/monitoring/usage", get(monitoring::get_platform_monitoring_usage))
        .route("/platform/monitoring/errors", get(monitoring::list_platform_monitoring_errors))
        .route("/platform/monitoring/errors/{id}", get(monitoring::get_platform_monitoring_error_detail))
        .route(
            "/platform/tenants",
            get(platform::list_tenants).post(platform::create_tenant),
        )
        .route(
            "/platform/tenants/reorder",
            axum::routing::put(platform::reorder_tenants),
        )
        .route(
            "/platform/tenants/{id}",
            axum::routing::patch(platform::update_tenant),
        )
        .route(
            "/platform/tenants/{id}/org-sharing",
            get(platform::get_tenant_org_sharing).put(platform::update_tenant_org_sharing),
        )
        .route(
            "/platform/tenants/{id}/status",
            axum::routing::patch(platform::update_tenant_status),
        )
        .route(
            "/platform/tenants/{id}/subscription",
            axum::routing::patch(platform::update_tenant_subscription),
        )
        .route(
            "/platform/tenants/{id}/storage",
            get(platform::get_platform_tenant_storage),
        )
        .route(
            "/platform/tenants/{id}/storage/reconcile",
            post(platform::reconcile_platform_tenant_storage),
        )
        .route(
            "/platform/tenants/{id}/mailbox-quota",
            axum::routing::patch(platform::bulk_update_platform_tenant_mailbox_quota),
        )
        .route("/platform/plans", get(platform::list_platform_plans))
        .route(
            "/platform/plans/{id}",
            axum::routing::patch(platform::update_platform_plan),
        )
        .route("/billing/subscription", get(platform::get_my_subscription))
        .route("/billing/storage", get(platform::get_my_storage_breakdown))
        .route("/billing/plans", get(platform::list_public_plans))
        .route("/auth/platform/login", post(auth::platform_login))
        .route("/auth/saas/register", post(auth::saas_register))
        // Desk (Kanban)
        .route("/desk/home", get(desk::get_desk_home))
        .route("/desk/search", get(desk::search_desk))
        .route("/desk/projects", get(desk::list_projects).post(desk::create_project))
        .route("/desk/projects/bootstrap", post(desk::bootstrap_project))
        .route(
            "/desk/projects/{id}",
            get(desk::get_project)
                .patch(desk::update_project)
                .delete(desk::delete_project),
        )
        .route(
            "/desk/projects/{id}/preference",
            put(desk::update_project_preference),
        )
        .route(
            "/desk/projects/{id}/members",
            get(desk::list_members).post(desk::upsert_member),
        )
        .route(
            "/desk/projects/{id}/members/{user_id}",
            axum::routing::delete(desk::delete_member),
        )
        .route(
            "/desk/projects/{id}/lanes",
            get(desk::list_lanes).post(desk::create_lane),
        )
        .route(
            "/desk/tasks/{id}/relations",
            get(desk::list_task_relations).post(desk::create_task_relation),
        )
        .route(
            "/desk/tasks/{id}/relations/{relation_id}",
            axum::routing::delete(desk::delete_task_relation),
        )
        .route(
            "/desk/projects/{id}/relations",
            get(desk::get_project_relations),
        )
        .route(
            "/desk/projects/{id}/workflow",
            get(desk::get_project_workflow),
        )
        .route(
            "/desk/projects/{id}/metrics",
            get(desk::get_project_metrics),
        )
        .route(
            "/desk/projects/{id}/tasks/paged",
            get(desk::list_tasks_paged),
        )
        .route(
            "/desk/projects/{id}/tasks",
            get(desk::list_tasks).post(desk::create_task),
        )
        .route(
            "/desk/tasks/{task_id}",
            get(desk::get_task)
                .patch(desk::update_task)
                .delete(desk::delete_task),
        )
        .route("/desk/tasks/{task_id}/archive", post(desk::archive_task))
        .route("/desk/tasks/{task_id}/restore", post(desk::restore_task))
        .route(
            "/desk/tasks/{task_id}/comments",
            get(desk::list_comments).post(desk::create_comment),
        )
        .route(
            "/desk/tasks/{task_id}/comments/{comment_id}",
            put(desk::update_comment).delete(desk::delete_comment),
        )
        // Board & AdminBoard
        .route(
            "/admin/boards",
            get(board::admin_list_boards).post(board::admin_create_board),
        )
        .route("/admin/boards/reorder", put(board::admin_reorder_boards))
        .route("/admin/boards/reports", get(board::admin_list_board_reports))
        .route(
            "/admin/boards/reports/{report_id}/resolve",
            post(board::admin_resolve_board_report),
        )
        .route(
            "/admin/boards/{id}",
            put(board::admin_update_board).delete(board::admin_delete_board),
        )
        .route(
            "/admin/boards/{id}/permissions",
            get(board::admin_get_board_permissions).put(board::admin_set_board_permissions),
        )
        .route("/boards", get(board::list_my_boards))
        .route("/boards/feed", get(board::get_board_feed))
        .route("/boards/bookmarks", get(board::list_board_bookmarks))
        .route("/boards/{id}", get(board::get_board))
        .route(
            "/boards/{board_id}/posts",
            get(board::list_board_posts).post(board::create_board_post),
        )
        .route("/boards/{board_id}/drafts", get(board::list_board_drafts))
        .route(
            "/boards/{board_id}/posts/{post_id}",
            get(board::get_board_post)
                .put(board::update_board_post)
                .delete(board::delete_board_post),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/pin",
            post(board::toggle_pin_post),
        )
        .route(
            "/boards/{board_id}/attachments",
            post(board::upload_board_attachment),
        )
        .route(
            "/boards/{board_id}/attachments/from-drive",
            post(board::upload_board_attachments_from_drive),
        )
        .route(
            "/boards/{board_id}/attachments/{attachment_id}",
            get(board::download_board_attachment).delete(board::delete_board_attachment),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/comments",
            get(board::list_board_comments).post(board::create_board_comment),
        )
        .route(
            "/boards/{board_id}/comments/{comment_id}",
            put(board::update_board_comment).delete(board::delete_board_comment),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/reactions",
            post(board::toggle_board_reaction),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/bookmark",
            post(board::toggle_board_bookmark),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/acknowledge",
            post(board::acknowledge_board_post),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/reads",
            get(board::get_board_post_reads),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/report",
            post(board::create_board_report),
        )
        .route(
            "/boards/{board_id}/posts/{post_id}/ai-summary",
            post(board::summarize_board_post_ai),
        )
        .route("/desk/tasks/{task_id}/history", get(desk::list_history))
        .route(
            "/desk/projects/{id}/modules",
            get(desk::list_modules).post(desk::create_module),
        )
        .route(
            "/desk/projects/{id}/cycles",
            get(desk::list_cycles).post(desk::create_cycle),
        )
        .route(
            "/desk/projects/{id}/labels",
            get(desk::list_labels).post(desk::create_label),
        )
        .route("/desk/pins", get(desk::list_pins).post(desk::create_pin))
        .route("/desk/pins/{pin_id}", axum::routing::delete(desk::delete_pin))
        .route("/desk/projects/{id}/export", get(desk::export_project_json))
        .route("/desk/tasks/from-mail", post(desk::create_task_from_mail))
        .route(
            "/desk/projects/{id}/attachments",
            get(desk::list_project_attachments),
        )
        .route(
            "/desk/tasks/{task_id}/attachments",
            get(desk::list_attachments).post(desk::register_attachment),
        )
        .route(
            "/desk/attachments/{attachment_id}",
            axum::routing::delete(desk::delete_attachment),
        )
        .route("/desk/events", get(desk::desk_events_sse))
        .route("/desk/users", get(desk::list_desk_users))
        .route("/desk/import", post(desk::import_project_json))
        .route(
            "/desk/lanes/{lane_id}",
            axum::routing::patch(desk::update_lane).delete(desk::delete_lane),
        )
        .route(
            "/desk/modules/{module_id}",
            axum::routing::delete(desk::delete_module),
        )
        .route(
            "/desk/cycles/{cycle_id}",
            axum::routing::delete(desk::delete_cycle),
        )
        .route(
            "/desk/labels/{label_id}",
            axum::routing::delete(desk::delete_label),
        )
        .route(
            "/desk/tasks/{task_id}/attachments/upload",
            post(desk::upload_attachment),
        )
        .route(
            "/desk/tasks/{task_id}/attachments/from-drive",
            post(desk::upload_attachments_from_drive),
        )
        .route(
            "/desk/attachments/{attachment_id}/download",
            get(desk::download_attachment),
        )
        .route(
            "/desk/projects/{id}/kinds",
            get(desk::list_task_kinds).post(desk::create_task_kind),
        )
        .route(
            "/desk/kinds/{kind_id}",
            axum::routing::patch(desk::update_task_kind).delete(desk::delete_task_kind),
        )
        // AdminFacility
        .route(
            "/admin/facility-groups",
            get(facility::admin_list_facility_groups).post(facility::admin_create_facility_group),
        )
        .route(
            "/admin/facility-groups/reorder",
            put(facility::admin_reorder_facility_groups),
        )
        .route(
            "/admin/facility-groups/{id}",
            axum::routing::patch(facility::admin_update_facility_group)
                .delete(facility::admin_delete_facility_group),
        )
        .route(
            "/admin/facilities",
            get(facility::admin_list_facilities).post(facility::admin_create_facility),
        )
        .route(
            "/admin/facilities/{id}",
            get(facility::admin_get_facility)
                .patch(facility::admin_update_facility)
                .delete(facility::admin_delete_facility),
        )
        .route(
            "/admin/facilities/{id}/managers",
            get(facility::admin_list_facility_managers)
                .put(facility::admin_set_facility_managers),
        )
        .route(
            "/admin/facility-bookings",
            get(facility::admin_list_facility_bookings),
        )
        .route(
            "/admin/facility-bookings/{id}",
            get(facility::admin_get_facility_booking),
        )
        .route(
            "/admin/facility-bookings/{id}/histories",
            get(facility::admin_get_facility_booking_histories),
        )
        .route(
            "/admin/facility-bookings/{id}/approve",
            post(facility::admin_approve_facility_booking),
        )
        .route(
            "/admin/facility-bookings/{id}/reject",
            post(facility::admin_reject_facility_booking),
        )
        .route(
            "/admin/facility-bookings/{id}/cancel",
            post(facility::admin_cancel_facility_booking),
        )
        // DeskFacility
        .route(
            "/desk/facility-groups",
            get(facility::desk_list_facility_groups),
        )
        .route("/desk/facilities", get(facility::desk_list_facilities))
        .route("/desk/facilities/{id}", get(facility::desk_get_facility))
        .route(
            "/desk/facility-bookings/timeline",
            get(facility::desk_get_facility_timeline),
        )
        .route(
            "/desk/facility-bookings",
            post(facility::desk_create_facility_booking),
        )
        .route(
            "/desk/facility-bookings/my",
            get(facility::desk_list_my_facility_bookings),
        )
        .route(
            "/desk/facility-bookings/pending-approvals",
            get(facility::desk_list_pending_approvals),
        )
        .route(
            "/desk/facility-bookings/{id}",
            get(facility::desk_get_facility_booking),
        )
        .route(
            "/desk/facility-bookings/{id}/histories",
            get(facility::desk_get_facility_booking_histories),
        )
        .route(
            "/desk/facility-bookings/{id}/cancel",
            post(facility::desk_cancel_facility_booking),
        )
        .route(
            "/desk/facility-bookings/{id}/approve",
            post(facility::desk_approve_facility_booking),
        )
        .route(
            "/desk/facility-bookings/{id}/reject",
            post(facility::desk_reject_facility_booking),
        )
        .route(
            "/desk/facility-bookings/{id}/manager-cancel",
            post(facility::desk_manager_cancel_facility_booking),
        )
        .route(
            "/admin/visitors/sites",
            get(visitor_admin::admin_list_visitor_sites),
        )
        .route(
            "/admin/visitors/zones",
            get(visitor_admin::admin_list_visitor_zones),
        )
        .route(
            "/admin/visitors/policies",
            get(visitor_admin::admin_list_visitor_policies)
                .put(visitor_admin::admin_upsert_visitor_policy),
        )
        .route(
            "/admin/visitors/terms",
            get(visitor_admin::admin_list_visitor_terms)
                .post(visitor_admin::admin_create_visitor_term),
        )
        .route(
            "/admin/visitors/terms/{id}/activate",
            post(visitor_admin::admin_activate_visitor_term),
        )
        .route(
            "/admin/visitors/blacklist",
            get(visitor_admin::admin_list_visitor_blacklist)
                .post(visitor_admin::admin_create_visitor_blacklist),
        )
        .route(
            "/admin/visitors/blacklist/{id}",
            axum::routing::patch(visitor_admin::admin_toggle_visitor_blacklist)
                .delete(visitor_admin::admin_delete_visitor_blacklist),
        )
        .route(
            "/admin/visitors/staff-roles",
            get(visitor_admin::admin_list_visitor_staff_roles)
                .post(visitor_admin::admin_create_visitor_staff_role),
        )
        .route(
            "/admin/visitors/staff-roles/{id}",
            axum::routing::delete(visitor_admin::admin_delete_visitor_staff_role),
        )
        .route(
            "/admin/visitors/requests",
            get(visitor_admin::admin_list_visitor_requests),
        )
        .route(
            "/admin/visitors/requests/export.csv",
            get(visitor_admin::admin_export_visitor_requests_csv),
        )
        .route(
            "/admin/visitors/requests/{id}/audit-logs",
            get(visitor_admin::admin_get_visitor_audit_logs),
        )
        .route(
            "/admin/visitors/requests/{id}/cancel",
            post(visitor_admin::admin_force_cancel_visitor_request),
        )
        .route("/desk/visitors/meta", get(visitor::desk_get_visitor_meta))
        .route(
            "/desk/visitors/requests",
            get(visitor::desk_list_my_visitors).post(visitor::desk_create_visitor_request),
        )
        .route(
            "/desk/visitors/requests/{id}",
            get(visitor::desk_get_visitor_request).patch(visitor::desk_update_visitor_request),
        )
        .route(
            "/desk/visitors/requests/{id}/cancel",
            post(visitor::desk_cancel_visitor_request),
        )
        .route(
            "/desk/visitors/approvals",
            get(visitor::desk_list_pending_visitor_approvals),
        )
        .route(
            "/desk/visitors/requests/{id}/approve",
            post(visitor::desk_approve_visitor_request),
        )
        .route(
            "/desk/visitors/requests/{id}/reject",
            post(visitor::desk_reject_visitor_request),
        )
        .route(
            "/desk/visitors/reception/dashboard",
            get(visitor::reception_dashboard),
        )
        .route(
            "/desk/visitors/reception/{id}/check-in",
            post(visitor::reception_check_in),
        )
        .route(
            "/desk/visitors/reception/{id}/check-out",
            post(visitor::reception_check_out),
        )
        .route(
            "/desk/visitors/reception/walk-in",
            post(visitor::reception_create_walk_in),
        )
        .route(
            "/desk/visitors/reception/walk-in-qr/{siteId}",
            get(visitor::reception_get_walk_in_qr),
        )
        .route(
            "/desk/visitors/reception/requests/{id}/dispatch",
            post(visitor::reception_dispatch_walk_in),
        )
        .route(
            "/public/visitors/pass/{token}",
            get(visitor_public::public_get_visitor_pass)
                .post(visitor_public::public_submit_visitor_pass),
        )
        .route(
            "/public/visitors/walk-in/{siteToken}",
            get(visitor_public::public_get_walk_in_site)
                .post(visitor_public::public_submit_walk_in),
        )
        .route("/drive/uploads/init", post(drive::init_chunked_upload))
        .route(
            "/drive/uploads/{sessionId}/parts/{partNumber}",
            put(drive::upload_chunk_part),
        )
        .route(
            "/drive/uploads/{sessionId}/complete",
            post(drive::complete_chunked_upload),
        )
        .route(
            "/drive/uploads/{sessionId}",
            axum::routing::delete(drive::abort_chunked_upload),
        )
        .route("/drive/files/upload", post(drive::upload_single_file))
        .route("/drive/files/{id}/download", get(drive::download_drive_file))
        .route("/drive/quota", get(drive::get_my_drive_quota))
        .route("/drive/folders", post(drive::create_drive_folder))
        .route("/drive/items", get(drive::list_drive_items))
        .route("/drive/items/recent", get(drive::list_recent_drive_items))
        .route(
            "/drive/items/{id}/rename",
            axum::routing::patch(drive::rename_drive_item),
        )
        .route("/drive/items/{id}/move", post(drive::move_drive_item))
        .route("/drive/items/{id}/copy", post(drive::copy_drive_item))
        .route("/drive/items/{id}/star", post(drive::toggle_drive_item_star))
        .route("/drive/items/{id}/trash", post(drive::trash_drive_item))
        .route("/drive/items/{id}/restore", post(drive::restore_drive_item))
        .route(
            "/drive/items/{id}/permanent",
            axum::routing::delete(drive::permanent_delete_drive_item),
        )
        .route(
            "/drive/trash",
            get(drive::list_drive_trash).delete(drive::empty_drive_trash),
        )
        .route("/drive/files/{id}/content", get(drive::stream_drive_file_content))
        .route(
            "/drive/items/{id}/shares",
            get(drive::list_drive_item_shares).post(drive::upsert_drive_item_share),
        )
        .route(
            "/drive/items/{id}/shares/{shareId}",
            axum::routing::delete(drive::delete_drive_item_share),
        )
        .route("/drive/shared-with-me", get(drive::list_shared_with_me))
        .route(
            "/drive/items/{id}/public-links",
            get(drive::list_drive_public_links).post(drive::create_drive_public_link),
        )
        .route(
            "/drive/items/{id}/public-links/{linkId}",
            axum::routing::delete(drive::delete_drive_public_link),
        )
        .route("/public/drive/{token}", get(drive::get_public_drive_link_info))
        .route(
            "/public/drive/{token}/download",
            get(drive::download_public_drive_link),
        )
        .route("/admin/drive/summary", get(admin_drive::get_admin_drive_summary))
        .route("/admin/drive/users", get(admin_drive::list_admin_drive_users))
        .route(
            "/admin/drive/users/{userId}/quota",
            axum::routing::patch(admin_drive::update_admin_user_drive_quota),
        )
        .route(
            "/admin/drive/users/bulk-quota",
            post(admin_drive::bulk_update_admin_user_drive_quota),
        )
}

pub fn well_known_router() -> Router<AppState> {
    Router::new()
        .route(
            "/.well-known/oauth-protected-resource",
            get(oauth::oauth_protected_resource),
        )
        .route(
            "/.well-known/oauth-protected-resource/api/mcp",
            get(oauth::oauth_protected_resource),
        )
        .route(
            "/.well-known/oauth-authorization-server",
            get(oauth::oauth_authorization_server),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_openapi_generation() {
        let doc = ApiDoc::openapi();
        let json = serde_json::to_string(&doc).expect("OpenAPI serialize failed");
        assert!(json.contains("LEMail Server REST API"));
    }
}
