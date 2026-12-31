use sqlx::mysql::MySqlPoolOptions;
use sqlx::{MySqlPool, Row};
use std::time::Duration;

pub const DEFAULT_TENANT_ID: &str = "00000000-0000-0000-0000-000000000001";
#[allow(dead_code)]
pub const PLATFORM_TENANT_ID: &str = "PLATFORM";

const SCHEMA_STATEMENTS: &[&str] = &[
    r#"CREATE TABLE IF NOT EXISTS `tenants` (
    `id` VARCHAR(36) PRIMARY KEY,
    `slug` VARCHAR(64) NOT NULL UNIQUE,
    `name` VARCHAR(120) NOT NULL,
    `status` ENUM('ACTIVE', 'SUSPENDED', 'PENDING', 'DELETED') NOT NULL DEFAULT 'ACTIVE',
    `deployment_mode` ENUM('ONPREM', 'SAAS') NOT NULL DEFAULT 'ONPREM',
    `owner_user_id` VARCHAR(36) NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `share_org_info` TINYINT(1) NULL DEFAULT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_tenants_status` (`status`),
    INDEX `idx_tenants_sort` (`sort_order`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `tenant_org_sharing` (
    `source_tenant_id` VARCHAR(36) NOT NULL,
    `target_tenant_id` VARCHAR(36) NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`source_tenant_id`, `target_tenant_id`),
    INDEX `idx_tos_target` (`target_tenant_id`),
    CONSTRAINT `fk_tos_source` FOREIGN KEY (`source_tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_tos_target` FOREIGN KEY (`target_tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `plans` (
    `id` VARCHAR(36) PRIMARY KEY,
    `code` VARCHAR(50) NOT NULL UNIQUE,
    `name` VARCHAR(100) NOT NULL,
    `max_users` INT NULL,
    `storage_limit_total_bytes` BIGINT NULL,
    `storage_limit_per_user_bytes` BIGINT NULL,
    `mcp_monthly_limit` INT NOT NULL DEFAULT 100,
    `features_json` JSON NOT NULL,
    `is_public` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `tenant_subscriptions` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `plan_id` VARCHAR(36) NOT NULL,
    `status` ENUM('ACTIVE', 'TRIAL', 'PAST_DUE', 'CANCELED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE',
    `billing_cycle` ENUM('FREE', 'MONTHLY', 'ANNUAL', 'CUSTOM') NOT NULL DEFAULT 'FREE',
    `seat_count` INT NOT NULL DEFAULT 10,
    `storage_override_mode` ENUM('INHERIT', 'TOTAL', 'PER_USER', 'UNLIMITED') NOT NULL DEFAULT 'INHERIT',
    `storage_override_bytes` BIGINT NULL,
    `started_at` DATETIME NULL,
    `expires_at` DATETIME NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_ts_tenant` (`tenant_id`),
    INDEX `idx_ts_plan` (`plan_id`),
    CONSTRAINT `fk_ts_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_ts_plan` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `tenant_usage_counters` (
    `tenant_id` VARCHAR(36) PRIMARY KEY,
    `active_user_count` INT NOT NULL DEFAULT 0,
    `storage_used_bytes` BIGINT NOT NULL DEFAULT 0,
    `mcp_month_key` VARCHAR(7) NOT NULL DEFAULT '2026-01',
    `mcp_call_count` INT NOT NULL DEFAULT 0,
    `last_reconciled_at` DATETIME NULL,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_tuc_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `tenant_service_storage` (
    `tenant_id` VARCHAR(36) NOT NULL,
    `service_code` VARCHAR(32) NOT NULL,
    `used_bytes` BIGINT NOT NULL DEFAULT 0,
    `file_count` BIGINT NOT NULL DEFAULT 0,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`tenant_id`, `service_code`),
    CONSTRAINT `fk_tss_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `domain` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    `name` VARCHAR(255) NOT NULL UNIQUE,
    `is_active` BOOLEAN DEFAULT TRUE,
    `is_default` BOOLEAN DEFAULT FALSE,
    `description` VARCHAR(255) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_domain_name` (`name`),
    INDEX `idx_domain_tenant` (`tenant_id`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `mailbox` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    `email` VARCHAR(255) NOT NULL UNIQUE,
    `domain` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN DEFAULT TRUE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_mailbox_tenant` (`tenant_id`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `department` (
    `id` VARCHAR(36) PRIMARY KEY,
    `code` VARCHAR(64) NULL,
    `ams_dept_id` VARCHAR(100) NULL,
    `parent_id` VARCHAR(36) NULL,
    `name` VARCHAR(100) NOT NULL,
    `depth` INT NOT NULL DEFAULT 0,
    `path` VARCHAR(500) NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `manager_employee_id` VARCHAR(50) NULL,
    `source` ENUM('LOCAL', 'AMS') NOT NULL DEFAULT 'LOCAL',
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `is_root` BOOLEAN NOT NULL DEFAULT FALSE,
    `last_synced_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_dept_code` (`code`),
    UNIQUE INDEX `uq_dept_ams_id` (`ams_dept_id`),
    INDEX `idx_dept_parent` (`parent_id`, `sort_order`),
    INDEX `idx_dept_active` (`is_active`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `org_ranks` (
    `id` VARCHAR(36) PRIMARY KEY,
    `level` INT NOT NULL DEFAULT 1,
    `name` VARCHAR(100) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_org_ranks_code` (`code`),
    INDEX `idx_org_ranks_level` (`level`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `org_titles` (
    `id` VARCHAR(36) PRIMARY KEY,
    `sort_order` INT NOT NULL DEFAULT 1,
    `name` VARCHAR(100) NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_org_titles_sort` (`sort_order`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `org_sync_log` (
    `id` VARCHAR(36) PRIMARY KEY,
    `sync_type` ENUM('FULL', 'INCREMENTAL', 'WEBHOOK') NOT NULL DEFAULT 'FULL',
    `status` ENUM('RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED') NOT NULL DEFAULT 'RUNNING',
    `total_count` INT NOT NULL DEFAULT 0,
    `created_count` INT NOT NULL DEFAULT 0,
    `updated_count` INT NOT NULL DEFAULT 0,
    `deactivated_count` INT NOT NULL DEFAULT 0,
    `skipped_count` INT NOT NULL DEFAULT 0,
    `error_summary` TEXT NULL,
    `started_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `finished_at` TIMESTAMP NULL,
    INDEX `idx_org_sync_started` (`started_at`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `user` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    `email` VARCHAR(255) NOT NULL UNIQUE,
    `password_hash` VARCHAR(255) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `role` ENUM('PLATFORM_ADMIN', 'TENANT_ADMIN', 'SYSTEM_ADMIN', 'USER') NOT NULL DEFAULT 'USER',
    `is_active` BOOLEAN DEFAULT TRUE,
    `mailbox_quota_mb` INT NOT NULL DEFAULT 512,
    `drive_quota_bytes` BIGINT NULL,
    `drive_used_bytes` BIGINT NOT NULL DEFAULT 0,
    `preferred_language` VARCHAR(20) NOT NULL DEFAULT 'ko',
    `timezone` VARCHAR(50) NOT NULL DEFAULT 'Asia/Seoul',
    `employee_id` VARCHAR(50) NULL,
    `ams_user_id` VARCHAR(100) NULL,
    `department_id` VARCHAR(36) NULL,
    `position` VARCHAR(100) NULL,
    `job_title` VARCHAR(100) NULL,
    `phone` VARCHAR(50) NULL,
    `mobile` VARCHAR(50) NULL,
    `sync_source` ENUM('LOCAL', 'AMS') NOT NULL DEFAULT 'LOCAL',
    `employment_status` ENUM('ACTIVE', 'ON_LEAVE', 'RESIGNED') NOT NULL DEFAULT 'ACTIVE',
    `resigned_at` TIMESTAMP NULL,
    `last_synced_at` TIMESTAMP NULL,
    `last_login_at` TIMESTAMP NULL,
    `use_signature` BOOLEAN NOT NULL DEFAULT FALSE,
    `signature_html` MEDIUMTEXT NULL,
    `push_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `push_preview_enabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `calendar_notify_channel` VARCHAR(20) NOT NULL DEFAULT 'BOTH',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_user_email` (`email`),
    INDEX `idx_user_role` (`role`),
    UNIQUE INDEX `uq_user_employee_id` (`employee_id`),
    UNIQUE INDEX `uq_user_ams_user_id` (`ams_user_id`),
    INDEX `idx_user_dept` (`department_id`, `is_active`),
    INDEX `idx_user_emp_status` (`employment_status`, `is_active`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `mail_message` (
    `id` VARCHAR(36) PRIMARY KEY,
    `direction` ENUM('INBOUND', 'OUTBOUND') NOT NULL,
    `message_id` VARCHAR(255) NULL,
    `sender` VARCHAR(255) NOT NULL,
    `subject` VARCHAR(500) NULL,
    `raw_file_path` VARCHAR(500) NOT NULL,
    `spf_result` ENUM('PASS', 'FAIL', 'SOFTFAIL', 'NEUTRAL', 'NONE') DEFAULT 'NONE',
    `dkim_result` ENUM('PASS', 'FAIL', 'NONE') DEFAULT 'NONE',
    `dmarc_result` ENUM('PASS', 'FAIL', 'NONE') DEFAULT 'NONE',
    `status` ENUM('QUEUED', 'PROCESSED', 'FAILED') DEFAULT 'QUEUED',
    `failure_reason` TEXT NULL,
    `is_secure` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_important` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_sender` (`sender`),
    INDEX `idx_created_at` (`created_at`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `mail_recipient` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `message_id` VARCHAR(36) NOT NULL,
    `type` ENUM('TO', 'CC', 'BCC') NOT NULL,
    `address` VARCHAR(255) NOT NULL,
    CONSTRAINT `fk_recipient_message` FOREIGN KEY (`message_id`) REFERENCES `mail_message`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `mail_attachment` (
    `id` VARCHAR(36) PRIMARY KEY,
    `message_id` VARCHAR(36) NOT NULL,
    `filename` VARCHAR(255) NOT NULL,
    `content_type` VARCHAR(100) NOT NULL,
    `size_bytes` BIGINT NOT NULL,
    `storage_path` VARCHAR(500) NOT NULL,
    CONSTRAINT `fk_attachment_message` FOREIGN KEY (`message_id`) REFERENCES `mail_message`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `mail_folder` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) NULL,
    `name` VARCHAR(100) NOT NULL,
    `type` ENUM('INBOX', 'SENT', 'DRAFTS', 'SPAM', 'TRASH', 'CUSTOM') NOT NULL DEFAULT 'CUSTOM',
    `sort_order` INT NOT NULL DEFAULT 0,
    `is_system` BOOLEAN NOT NULL DEFAULT FALSE,
    `uidvalidity` INT UNSIGNED NOT NULL DEFAULT 1,
    `uidnext` INT UNSIGNED NOT NULL DEFAULT 1,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_folder_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_folder_parent` FOREIGN KEY (`parent_id`) REFERENCES `mail_folder`(`id`) ON DELETE CASCADE,
    INDEX `idx_folder_user_parent` (`user_id`, `parent_id`),
    INDEX `idx_folder_user_type` (`user_id`, `type`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `user_mail` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `folder_id` VARCHAR(36) NOT NULL,
    `message_id` VARCHAR(36) NOT NULL,
    `uid` INT UNSIGNED NOT NULL DEFAULT 1,
    `is_read` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_seen` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_starred` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_answered` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_forwarded` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_draft` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT `fk_user_mail_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_user_mail_folder` FOREIGN KEY (`folder_id`) REFERENCES `mail_folder`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_user_mail_message` FOREIGN KEY (`message_id`) REFERENCES `mail_message`(`id`) ON DELETE CASCADE,
    INDEX `idx_user_folder_created` (`user_id`, `folder_id`, `created_at` DESC),
    INDEX `idx_user_message` (`user_id`, `message_id`),
    UNIQUE INDEX `idx_folder_uid` (`folder_id`, `uid`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `system_settings` (
    `id` VARCHAR(36) PRIMARY KEY,
    `category` ENUM('SERVER', 'SMTP_INBOUND', 'SMTP_OUTBOUND', 'AUTH', 'INFRA', 'AI', 'STORAGE') NOT NULL DEFAULT 'SERVER',
    `key` VARCHAR(100) NOT NULL UNIQUE,
    `value` TEXT NULL,
    `value_type` ENUM('string', 'number', 'boolean', 'json') NOT NULL DEFAULT 'string',
    `is_encrypted` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_secret` BOOLEAN NOT NULL DEFAULT FALSE,
    `restart_required` ENUM('NONE', 'SOFT', 'HARD') NOT NULL DEFAULT 'NONE',
    `target_module` ENUM('NONE', 'SMTP_INGESTION', 'HARAKA', 'API_SERVER', 'IMAP') NOT NULL DEFAULT 'NONE',
    `description` VARCHAR(255) NULL,
    `updated_by` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_settings_category` (`category`),
    INDEX `idx_settings_key` (`key`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `user_ai_settings` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL UNIQUE,
    `is_enabled` BOOLEAN NOT NULL DEFAULT FALSE,
    `provider` ENUM('OPENAI', 'GEMINI', 'ANTHROPIC', 'CUSTOM') NOT NULL DEFAULT 'OPENAI',
    `model` VARCHAR(100) NOT NULL DEFAULT 'gpt-4o-mini',
    `api_key_encrypted` TEXT NULL,
    `custom_base_url` VARCHAR(500) NULL,
    `response_tone` ENUM('PROFESSIONAL', 'FRIENDLY', 'CONCISE') NOT NULL DEFAULT 'PROFESSIONAL',
    `preferred_language` VARCHAR(20) NOT NULL DEFAULT 'ko',
    `auto_summarize_on_read` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_user_ai_user_id` (`user_id`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `user_mail_ai_summaries` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `message_id` VARCHAR(36) NOT NULL,
    `preferred_language` VARCHAR(20) NOT NULL DEFAULT 'ko',
    `content_hash` VARCHAR(64) NOT NULL,
    `provider` VARCHAR(30) NOT NULL DEFAULT 'OPENAI',
    `model` VARCHAR(100) NOT NULL DEFAULT 'gpt-4o-mini',
    `summary` TEXT NOT NULL,
    `action_items_json` TEXT NULL,
    `key_dates_json` TEXT NULL,
    `structured_data_json` TEXT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_user_mail_ai_summary` (`user_id`, `message_id`),
    CONSTRAINT `fk_user_mail_ai_summary_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_user_mail_ai_summary_message` FOREIGN KEY (`message_id`) REFERENCES `mail_message` (`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `system_licenses` (
    `id` VARCHAR(36) PRIMARY KEY,
    `license_id` VARCHAR(64) NOT NULL UNIQUE,
    `product` VARCHAR(50) NOT NULL DEFAULT 'LEMail',
    `organization_name` VARCHAR(100) NOT NULL,
    `max_users` INT NOT NULL DEFAULT 200,
    `register_expires_at` DATETIME NULL,
    `expires_at` DATETIME NULL,
    `is_unlimited` BOOLEAN NOT NULL DEFAULT FALSE,
    `issued_at` DATETIME NOT NULL,
    `file_hash` VARCHAR(64) NOT NULL,
    `license_raw` TEXT NOT NULL,
    `signature` TEXT NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_license_id` (`license_id`),
    INDEX `idx_license_is_active` (`is_active`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `mail_backup` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `folder_id` VARCHAR(36) NULL,
    `folder_name` VARCHAR(100) NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
    `total_count` INT NOT NULL DEFAULT 0,
    `file_size_bytes` BIGINT NOT NULL DEFAULT 0,
    `file_path` VARCHAR(500) NULL,
    `download_token` VARCHAR(128) NOT NULL UNIQUE,
    `error_message` TEXT NULL,
    `expires_at` TIMESTAMP NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_backup_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    INDEX `idx_backup_user_created` (`user_id`, `created_at`),
    INDEX `idx_backup_token` (`download_token`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `contact_group` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `color` VARCHAR(20) DEFAULT '#0284c7',
    `sort_order` INT DEFAULT 0,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_cg_user` (`user_id`),
    CONSTRAINT `fk_cg_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `contact` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `group_id` VARCHAR(36) NULL,
    `name` TEXT NOT NULL,
    `email` TEXT NULL,
    `phone` VARCHAR(512) NULL,
    `company` VARCHAR(100) NULL,
    `department` VARCHAR(100) NULL,
    `position` VARCHAR(100) NULL,
    `company_phone` VARCHAR(512) NULL,
    `company_fax` VARCHAR(50) NULL,
    `mobile_country_code` VARCHAR(10) NULL DEFAULT '+82',
    `birthday` VARCHAR(512) NULL,
    `postal_code` VARCHAR(20) NULL,
    `address` TEXT NULL,
    `address_detail` VARCHAR(255) NULL,
    `website_url` VARCHAR(255) NULL,
    `memo` TEXT NULL,
    `is_starred` BOOLEAN DEFAULT FALSE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_c_user` (`user_id`),
    INDEX `idx_c_group` (`group_id`),
    CONSTRAINT `fk_c_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_c_group` FOREIGN KEY (`group_id`) REFERENCES `contact_group`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `calendar` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `color` VARCHAR(20) NOT NULL DEFAULT '#0284c7',
    `type` ENUM('PERSONAL', 'SHARED', 'HOLIDAY') NOT NULL DEFAULT 'PERSONAL',
    `is_default` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_visible` BOOLEAN NOT NULL DEFAULT TRUE,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_calendar_user` (`user_id`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `calendar_event` (
    `id` VARCHAR(36) PRIMARY KEY,
    `calendar_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `description` TEXT NULL,
    `location` VARCHAR(255) NULL,
    `start_at` DATETIME NOT NULL,
    `end_at` DATETIME NOT NULL,
    `is_all_day` BOOLEAN NOT NULL DEFAULT FALSE,
    `timezone` VARCHAR(50) NOT NULL DEFAULT 'Asia/Seoul',
    `rrule` VARCHAR(255) NULL,
    `recurrence_end_at` DATETIME NULL,
    `reminder_minutes_before` INT NULL,
    `reminder_channel` VARCHAR(20) NOT NULL DEFAULT 'BOTH',
    `reminder_sent_at` DATETIME NULL,
    `source_mail_id` VARCHAR(36) NULL,
    `facility_id` VARCHAR(36) NULL,
    `facility_booking_id` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_ce_calendar` (`calendar_id`),
    INDEX `idx_ce_user_range` (`user_id`, `start_at`, `end_at`),
    CONSTRAINT `fk_ce_calendar` FOREIGN KEY (`calendar_id`) REFERENCES `calendar`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `calendar_event_attendee` (
    `id` VARCHAR(36) PRIMARY KEY,
    `event_id` VARCHAR(36) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `name` VARCHAR(100) NULL,
    `rsvp_status` ENUM('PENDING', 'ACCEPTED', 'DECLINED', 'TENTATIVE') NOT NULL DEFAULT 'PENDING',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_cea_event` (`event_id`),
    CONSTRAINT `fk_cea_event` FOREIGN KEY (`event_id`) REFERENCES `calendar_event`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `system_holiday` (
    `id` VARCHAR(36) PRIMARY KEY,
    `holiday_date` VARCHAR(10) NOT NULL,
    `year` INT NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `is_substitute` BOOLEAN NOT NULL DEFAULT FALSE,
    `source` ENUM('SEED', 'KASI_API', 'ICS_IMPORT', 'ADMIN_MANUAL') NOT NULL DEFAULT 'SEED',
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_sh_year` (`year`),
    UNIQUE INDEX `idx_sh_date_name` (`holiday_date`, `name`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `user_passkey` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `credential_id` VARCHAR(512) NOT NULL,
    `public_key_pem` TEXT NOT NULL,
    `algorithm` INT NOT NULL DEFAULT -7,
    `counter` INT UNSIGNED NOT NULL DEFAULT 0,
    `transports` VARCHAR(255) NULL,
    `device_name` VARCHAR(120) NOT NULL DEFAULT '모바일 기기',
    `last_used_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_up_user` (`user_id`),
    UNIQUE INDEX `uq_up_credential_id` (`credential_id`),
    CONSTRAINT `fk_up_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `integration_api_key` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` VARCHAR(500) NULL,
    `key_prefix` VARCHAR(24) NOT NULL,
    `key_hash` VARCHAR(64) NOT NULL,
    `scopes` JSON NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `expires_at` TIMESTAMP NULL,
    `last_used_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_iak_user` (`user_id`, `is_active`),
    UNIQUE INDEX `uq_iak_key_hash` (`key_hash`),
    CONSTRAINT `fk_iak_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `oauth_clients` (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `oauth_authorization_codes` (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `oauth_refresh_tokens` (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `push_subscription` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `endpoint` TEXT NOT NULL,
    `endpoint_hash` VARCHAR(64) NOT NULL,
    `p256dh` VARCHAR(255) NOT NULL,
    `auth` VARCHAR(255) NOT NULL,
    `user_agent` VARCHAR(255) NULL,
    `device_label` VARCHAR(120) NULL,
    `last_used_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_ps_user` (`user_id`),
    UNIQUE INDEX `uq_ps_endpoint_hash` (`endpoint_hash`),
    CONSTRAINT `fk_ps_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `api_error_logs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `request_id` VARCHAR(36) NOT NULL,
    `method` VARCHAR(16) NOT NULL,
    `route_pattern` VARCHAR(255) NOT NULL,
    `request_path` VARCHAR(512) NOT NULL,
    `status_code` SMALLINT UNSIGNED NOT NULL,
    `error_type` VARCHAR(100) NOT NULL,
    `error_message` TEXT NOT NULL,
    `latency_ms` INT UNSIGNED NOT NULL DEFAULT 0,
    `client_ip` VARCHAR(64) NULL,
    `user_agent` VARCHAR(255) NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_ael_created_at` (`created_at`),
    INDEX `idx_ael_status_created` (`status_code`, `created_at`),
    INDEX `idx_ael_route_created` (`route_pattern`, `created_at`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_projects` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `project_key` VARCHAR(10) NOT NULL,
    `notes` MEDIUMTEXT NULL,
    `visibility` ENUM('private', 'department', 'tenant') NOT NULL DEFAULT 'private',
    `department_id` VARCHAR(36) NULL,
    `owner_id` VARCHAR(36) NOT NULL,
    `next_number` INT NOT NULL DEFAULT 1,
    `icon` VARCHAR(64) NOT NULL DEFAULT 'folder',
    `color` VARCHAR(32) NOT NULL DEFAULT 'indigo',
    `theme_colors` JSON NULL,
    `theme_mode` ENUM('auto', 'light', 'dark') NOT NULL DEFAULT 'auto',
    `theme_intensity` INT NOT NULL DEFAULT 50,
    `theme_grain` INT NOT NULL DEFAULT 0,
    `archived` BOOLEAN NOT NULL DEFAULT FALSE,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_desk_project_key` (`tenant_id`, `project_key`),
    INDEX `idx_dp_tenant_vis` (`tenant_id`, `visibility`, `archived`),
    CONSTRAINT `fk_dp_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dp_owner` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_project_members` (
    `id` VARCHAR(36) PRIMARY KEY,
    `project_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `role` ENUM('owner', 'member', 'viewer') NOT NULL DEFAULT 'member',
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_dpm_project_user` (`project_id`, `user_id`),
    INDEX `idx_dpm_user` (`user_id`),
    CONSTRAINT `fk_dpm_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dpm_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_project_user_prefs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `project_id` VARCHAR(36) NOT NULL,
    `is_favorite` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_hidden` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_dpup_user_project` (`user_id`, `project_id`),
    INDEX `idx_dpup_project` (`project_id`),
    CONSTRAINT `fk_dpup_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dpup_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dpup_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_lanes` (
    `id` VARCHAR(36) PRIMARY KEY,
    `project_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `status` ENUM('backlog', 'todo', 'doing', 'review', 'blocked', 'done') NOT NULL DEFAULT 'todo',
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_dl_project` (`project_id`, `sort_order`),
    CONSTRAINT `fk_dl_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_modules` (
    `id` VARCHAR(36) PRIMARY KEY,
    `project_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_dm_project` (`project_id`, `sort_order`),
    CONSTRAINT `fk_dm_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_cycles` (
    `id` VARCHAR(36) PRIMARY KEY,
    `project_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_dc_project` (`project_id`, `sort_order`),
    CONSTRAINT `fk_dc_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_labels` (
    `id` VARCHAR(36) PRIMARY KEY,
    `project_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `color` VARCHAR(32) NOT NULL DEFAULT 'blue',
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_dlab_project` (`project_id`, `sort_order`),
    CONSTRAINT `fk_dlab_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_tasks` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `project_id` VARCHAR(36) NOT NULL,
    `lane_id` VARCHAR(36) NOT NULL,
    `task_number` INT NOT NULL,
    `title` VARCHAR(500) NOT NULL,
    `notes` MEDIUMTEXT NULL,
    `status` ENUM('backlog', 'todo', 'doing', 'review', 'blocked', 'done') NOT NULL DEFAULT 'backlog',
    `priority` ENUM('none', 'low', 'medium', 'high', 'urgent') NOT NULL DEFAULT 'none',
    `kind` VARCHAR(64) NOT NULL DEFAULT 'task',
    `due_date` DATE NULL,
    `module_id` VARCHAR(36) NULL,
    `cycle_id` VARCHAR(36) NULL,
    `source_mail_id` VARCHAR(36) NULL,
    `created_by` VARCHAR(36) NOT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    `completed_at` TIMESTAMP NULL,
    `archived_at` TIMESTAMP NULL,
    UNIQUE INDEX `uq_dt_project_number` (`project_id`, `task_number`),
    INDEX `idx_dt_project_lane` (`project_id`, `lane_id`, `archived_at`, `sort_order`),
    INDEX `idx_dt_tenant_due` (`tenant_id`, `due_date`, `archived_at`),
    CONSTRAINT `fk_dt_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dt_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dt_lane` FOREIGN KEY (`lane_id`) REFERENCES `desk_lanes`(`id`) ON DELETE RESTRICT,
    CONSTRAINT `fk_dt_module` FOREIGN KEY (`module_id`) REFERENCES `desk_modules`(`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_dt_cycle` FOREIGN KEY (`cycle_id`) REFERENCES `desk_cycles`(`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_dt_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_task_labels` (
    `task_id` VARCHAR(36) NOT NULL,
    `label_id` VARCHAR(36) NOT NULL,
    PRIMARY KEY (`task_id`, `label_id`),
    CONSTRAINT `fk_dtl_task` FOREIGN KEY (`task_id`) REFERENCES `desk_tasks`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dtl_label` FOREIGN KEY (`label_id`) REFERENCES `desk_labels`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_task_assignees` (
    `task_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `assigned_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`task_id`, `user_id`),
    INDEX `idx_dta_user` (`user_id`),
    CONSTRAINT `fk_dta_task` FOREIGN KEY (`task_id`) REFERENCES `desk_tasks`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dta_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_task_comments` (
    `id` VARCHAR(36) PRIMARY KEY,
    `task_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `content` TEXT NOT NULL,
    `mentions` JSON NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_dtc_task` (`task_id`, `created_at`),
    CONSTRAINT `fk_dtc_task` FOREIGN KEY (`task_id`) REFERENCES `desk_tasks`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dtc_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_task_attachments` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `task_id` VARCHAR(36) NOT NULL,
    `uploaded_by` VARCHAR(36) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `content_type` VARCHAR(120) NOT NULL,
    `file_size` BIGINT UNSIGNED NOT NULL DEFAULT 0,
    `storage_path` VARCHAR(512) NOT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_dtatt_task` (`task_id`),
    CONSTRAINT `fk_dtatt_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dtatt_task` FOREIGN KEY (`task_id`) REFERENCES `desk_tasks`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dtatt_user` FOREIGN KEY (`uploaded_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_task_changes` (
    `id` VARCHAR(36) PRIMARY KEY,
    `task_id` VARCHAR(36) NOT NULL,
    `actor_user_id` VARCHAR(36) NOT NULL,
    `field` VARCHAR(64) NOT NULL,
    `old_value` TEXT NULL,
    `new_value` TEXT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_dtch_task` (`task_id`, `created_at`),
    CONSTRAINT `fk_dtch_task` FOREIGN KEY (`task_id`) REFERENCES `desk_tasks`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dtch_actor` FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_pins` (
    `id` VARCHAR(36) PRIMARY KEY,
    `user_id` VARCHAR(36) NOT NULL,
    `project_id` VARCHAR(36) NOT NULL,
    `kind` ENUM('task', 'cycle', 'module') NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    UNIQUE INDEX `uq_dpin_user_item` (`user_id`, `kind`, `item_id`),
    INDEX `idx_dpin_user_project` (`user_id`, `project_id`),
    CONSTRAINT `fk_dpin_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dpin_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `desk_task_kinds` (
    `id` VARCHAR(36) PRIMARY KEY,
    `project_id` VARCHAR(36) NOT NULL,
    `code` VARCHAR(64) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `color` VARCHAR(32) NOT NULL DEFAULT '#64748b',
    `is_default` BOOLEAN NOT NULL DEFAULT FALSE,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_dtk_project_code` (`project_id`, `code`),
    INDEX `idx_dtk_project` (`project_id`, `sort_order`),
    CONSTRAINT `fk_dtk_project` FOREIGN KEY (`project_id`) REFERENCES `desk_projects`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `task_relations` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `source_task_id` VARCHAR(36) NOT NULL,
    `target_task_id` VARCHAR(36) NOT NULL,
    `relation_type` ENUM('blocks', 'relates_to') NOT NULL DEFAULT 'blocks',
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_tr_edge` (`tenant_id`, `source_task_id`, `target_task_id`, `relation_type`),
    INDEX `idx_tr_source` (`source_task_id`),
    INDEX `idx_tr_target` (`target_task_id`),
    CONSTRAINT `fk_tr_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_tr_source` FOREIGN KEY (`source_task_id`) REFERENCES `desk_tasks`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_tr_target` FOREIGN KEY (`target_task_id`) REFERENCES `desk_tasks`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    // ── 사내 게시판 (LEMail Board) ──
    r#"CREATE TABLE IF NOT EXISTS `boards` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `slug` VARCHAR(80) NULL,
    `description` TEXT NULL,
    `board_type` ENUM('notice', 'general', 'qna', 'anonymous') NOT NULL DEFAULT 'general',
    `icon` VARCHAR(64) NOT NULL DEFAULT 'clipboard-list',
    `color` VARCHAR(32) NOT NULL DEFAULT '#0071e3',
    `allow_comments` BOOLEAN NOT NULL DEFAULT TRUE,
    `allow_reactions` BOOLEAN NOT NULL DEFAULT TRUE,
    `allow_attachments` BOOLEAN NOT NULL DEFAULT TRUE,
    `max_attachment_size_mb` INT NOT NULL DEFAULT 25,
    `allow_anonymous` BOOLEAN NOT NULL DEFAULT FALSE,
    `require_read_receipt` BOOLEAN NOT NULL DEFAULT FALSE,
    `allow_pin` BOOLEAN NOT NULL DEFAULT FALSE,
    `prefixes_json` TEXT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `is_archived` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_by` VARCHAR(36) NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_boards_tenant_slug` (`tenant_id`, `slug`),
    INDEX `idx_boards_tenant_sort` (`tenant_id`, `is_archived`, `sort_order`),
    CONSTRAINT `fk_boards_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_boards_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_permissions` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `board_id` VARCHAR(36) NOT NULL,
    `subject_type` ENUM('tenant', 'department', 'user') NOT NULL,
    `subject_id` VARCHAR(36) NULL,
    `include_sub_departments` BOOLEAN NOT NULL DEFAULT TRUE,
    `permission_level` ENUM('read', 'write', 'manage') NOT NULL DEFAULT 'read',
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_bp_board` (`board_id`, `subject_type`),
    INDEX `idx_bp_tenant_subject` (`tenant_id`, `subject_type`, `subject_id`),
    CONSTRAINT `fk_bp_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bp_board` FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_posts` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `board_id` VARCHAR(36) NOT NULL,
    `author_id` VARCHAR(36) NOT NULL,
    `is_anonymous` BOOLEAN NOT NULL DEFAULT FALSE,
    `prefix` VARCHAR(60) NULL,
    `title` VARCHAR(255) NOT NULL,
    `content_html` MEDIUMTEXT NOT NULL,
    `content_text` MEDIUMTEXT NULL,
    `is_pinned` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_must_read` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_draft` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_blinded` BOOLEAN NOT NULL DEFAULT FALSE,
    `blind_reason` TEXT NULL,
    `view_count` INT UNSIGNED NOT NULL DEFAULT 0,
    `comment_count` INT UNSIGNED NOT NULL DEFAULT 0,
    `reaction_count` INT UNSIGNED NOT NULL DEFAULT 0,
    `published_at` TIMESTAMP NULL,
    `deleted_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_bpost_board_list` (`tenant_id`, `board_id`, `is_draft`, `deleted_at`, `is_pinned`, `published_at`),
    INDEX `idx_bpost_tenant_feed` (`tenant_id`, `is_draft`, `deleted_at`, `published_at`),
    INDEX `idx_bpost_author` (`tenant_id`, `author_id`, `is_draft`, `deleted_at`),
    INDEX `idx_bpost_must_read` (`tenant_id`, `is_must_read`, `is_draft`, `deleted_at`),
    CONSTRAINT `fk_bpost_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bpost_board` FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bpost_author` FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_comments` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) NULL,
    `author_id` VARCHAR(36) NOT NULL,
    `is_anonymous` BOOLEAN NOT NULL DEFAULT FALSE,
    `content` TEXT NOT NULL,
    `is_blinded` BOOLEAN NOT NULL DEFAULT FALSE,
    `blind_reason` TEXT NULL,
    `deleted_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_bcmt_post` (`post_id`, `created_at`),
    INDEX `idx_bcmt_parent` (`parent_id`),
    INDEX `idx_bcmt_tenant` (`tenant_id`, `post_id`),
    CONSTRAINT `fk_bcmt_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bcmt_post` FOREIGN KEY (`post_id`) REFERENCES `board_posts`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bcmt_parent` FOREIGN KEY (`parent_id`) REFERENCES `board_comments`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bcmt_author` FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_attachments` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `board_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NULL,
    `uploader_id` VARCHAR(36) NULL,
    `filename` VARCHAR(255) NOT NULL,
    `content_type` VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
    `size_bytes` BIGINT NOT NULL DEFAULT 0,
    `storage_path` VARCHAR(512) NOT NULL,
    `is_inline` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_batt_post` (`post_id`),
    INDEX `idx_batt_tenant_board` (`tenant_id`, `board_id`),
    CONSTRAINT `fk_batt_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_batt_board` FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_batt_post` FOREIGN KEY (`post_id`) REFERENCES `board_posts`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_batt_uploader` FOREIGN KEY (`uploader_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_reactions` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `emoji` VARCHAR(32) NOT NULL DEFAULT 'like',
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_breact_post_user_emoji` (`post_id`, `user_id`, `emoji`),
    INDEX `idx_breact_tenant_post` (`tenant_id`, `post_id`),
    CONSTRAINT `fk_breact_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_breact_post` FOREIGN KEY (`post_id`) REFERENCES `board_posts`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_breact_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_post_reads` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `read_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `last_read_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `acknowledged_at` TIMESTAMP NULL,
    UNIQUE INDEX `uq_bread_post_user` (`post_id`, `user_id`),
    INDEX `idx_bread_tenant_user` (`tenant_id`, `user_id`, `post_id`),
    INDEX `idx_bread_post_ack` (`post_id`, `acknowledged_at`),
    CONSTRAINT `fk_bread_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bread_post` FOREIGN KEY (`post_id`) REFERENCES `board_posts`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bread_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_bookmarks` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX `uq_bbmk_user_post` (`user_id`, `post_id`),
    INDEX `idx_bbmk_tenant_user` (`tenant_id`, `user_id`, `created_at`),
    CONSTRAINT `fk_bbmk_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bbmk_post` FOREIGN KEY (`post_id`) REFERENCES `board_posts`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_bbmk_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `board_reports` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `board_id` VARCHAR(36) NOT NULL,
    `post_id` VARCHAR(36) NOT NULL,
    `comment_id` VARCHAR(36) NULL,
    `reporter_id` VARCHAR(36) NOT NULL,
    `reason` VARCHAR(100) NOT NULL,
    `detail` TEXT NULL,
    `status` ENUM('pending', 'blinded', 'dismissed', 'restored') NOT NULL DEFAULT 'pending',
    `resolved_by` VARCHAR(36) NULL,
    `resolved_note` TEXT NULL,
    `resolved_at` TIMESTAMP NULL,
    `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_brep_tenant_status` (`tenant_id`, `status`, `created_at`),
    INDEX `idx_brep_post` (`post_id`),
    INDEX `idx_brep_reporter` (`reporter_id`, `post_id`, `comment_id`),
    CONSTRAINT `fk_brep_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_brep_board` FOREIGN KEY (`board_id`) REFERENCES `boards`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_brep_post` FOREIGN KEY (`post_id`) REFERENCES `board_posts`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_brep_comment` FOREIGN KEY (`comment_id`) REFERENCES `board_comments`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_brep_reporter` FOREIGN KEY (`reporter_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_brep_resolver` FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    // =========================================================================
    // 시설·자원 예약 (FAC) 테이블
    // =========================================================================
    r#"CREATE TABLE IF NOT EXISTS `facility_groups` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `description` TEXT NULL,
    `icon` VARCHAR(64) NOT NULL DEFAULT 'building-2',
    `color` VARCHAR(32) NOT NULL DEFAULT '#0071e3',
    `sort_order` INT NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `allow_visitor_management` BOOLEAN NOT NULL DEFAULT FALSE,
    `created_by` VARCHAR(36) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_fg_tenant_name` (`tenant_id`, `name`),
    INDEX `idx_fg_tenant_sort` (`tenant_id`, `is_active`, `sort_order`),
    CONSTRAINT `fk_fg_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fg_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `facilities` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `group_id` VARCHAR(36) NULL,
    `name` VARCHAR(120) NOT NULL,
    `code` VARCHAR(60) NULL,
    `location` VARCHAR(255) NULL,
    `capacity` INT UNSIGNED NULL,
    `description` TEXT NULL,
    `amenities_json` TEXT NULL,
    `image_url` VARCHAR(512) NULL,
    `status` ENUM('ACTIVE', 'MAINTENANCE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `approval_policy` ENUM('INSTANT', 'APPROVAL') NOT NULL DEFAULT 'INSTANT',
    `max_advance_days` INT UNSIGNED NOT NULL DEFAULT 30,
    `max_duration_minutes` INT UNSIGNED NOT NULL DEFAULT 240,
    `allow_recurring` BOOLEAN NOT NULL DEFAULT FALSE,
    `operating_start_time` CHAR(5) NULL,
    `operating_end_time` CHAR(5) NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_by` VARCHAR(36) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_fac_tenant_code` (`tenant_id`, `code`),
    INDEX `idx_fac_tenant_group_status` (`tenant_id`, `group_id`, `status`, `sort_order`),
    INDEX `idx_fac_tenant_status` (`tenant_id`, `status`, `sort_order`),
    CONSTRAINT `fk_fac_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fac_group` FOREIGN KEY (`group_id`) REFERENCES `facility_groups`(`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_fac_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `facility_managers` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `facility_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `receive_notifications` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_by` VARCHAR(36) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_fm_facility_user` (`tenant_id`, `facility_id`, `user_id`),
    INDEX `idx_fm_tenant_user` (`tenant_id`, `user_id`),
    INDEX `idx_fm_facility` (`facility_id`),
    CONSTRAINT `fk_fm_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fm_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fm_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fm_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `facility_bookings` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `facility_id` VARCHAR(36) NOT NULL,
    `requester_id` VARCHAR(36) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `purpose` TEXT NULL,
    `attendee_count` INT UNSIGNED NULL,
    `start_at` DATETIME(6) NOT NULL,
    `end_at` DATETIME(6) NOT NULL,
    `timezone` VARCHAR(50) NOT NULL DEFAULT 'Asia/Seoul',
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `recurrence_group_id` VARCHAR(36) NULL,
    `recurrence_rule` VARCHAR(255) NULL,
    `calendar_event_id` VARCHAR(36) NULL,
    `approved_by` VARCHAR(36) NULL,
    `approved_at` DATETIME(6) NULL,
    `rejected_by` VARCHAR(36) NULL,
    `rejected_at` DATETIME(6) NULL,
    `reject_reason` VARCHAR(500) NULL,
    `cancelled_by` VARCHAR(36) NULL,
    `cancelled_at` DATETIME(6) NULL,
    `cancel_reason` VARCHAR(500) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    INDEX `idx_fb_conflict_check` (`tenant_id`, `facility_id`, `start_at`, `end_at`, `status`),
    INDEX `idx_fb_facility_status_start` (`tenant_id`, `facility_id`, `status`, `start_at`),
    INDEX `idx_fb_requester_range` (`tenant_id`, `requester_id`, `start_at`, `status`),
    INDEX `idx_fb_recurrence` (`tenant_id`, `recurrence_group_id`),
    CONSTRAINT `fk_fb_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fb_facility` FOREIGN KEY (`facility_id`) REFERENCES `facilities`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fb_requester` FOREIGN KEY (`requester_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fb_approved_by` FOREIGN KEY (`approved_by`) REFERENCES `user`(`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_fb_rejected_by` FOREIGN KEY (`rejected_by`) REFERENCES `user`(`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_fb_cancelled_by` FOREIGN KEY (`cancelled_by`) REFERENCES `user`(`id`) ON DELETE SET NULL,
    CONSTRAINT `chk_fb_time_range` CHECK (`end_at` > `start_at`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `facility_booking_histories` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `booking_id` VARCHAR(36) NOT NULL,
    `actor_id` VARCHAR(36) NULL,
    `actor_role` ENUM('REQUESTER', 'FACILITY_MANAGER', 'ADMIN', 'SYSTEM') NOT NULL,
    `action` ENUM('CREATED', 'APPROVED', 'REJECTED', 'CANCELLED', 'UPDATED') NOT NULL,
    `from_status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NULL,
    `to_status` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL,
    `reason` VARCHAR(500) NULL,
    `metadata_json` TEXT NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX `idx_fbh_booking_time` (`tenant_id`, `booking_id`, `created_at`),
    INDEX `idx_fbh_actor` (`tenant_id`, `actor_id`, `created_at`),
    CONSTRAINT `fk_fbh_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fbh_booking` FOREIGN KEY (`booking_id`) REFERENCES `facility_bookings`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_fbh_actor` FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    // =========================================================================
    // 방문관리 서비스 (VIS) 테이블
    // =========================================================================
    r#"CREATE TABLE IF NOT EXISTS `visitor_sites` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `code` VARCHAR(60) NULL,
    `address` VARCHAR(255) NULL,
    `description` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_by` VARCHAR(36) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_vs_tenant_code` (`tenant_id`, `code`),
    INDEX `idx_vs_tenant_active` (`tenant_id`, `is_active`, `sort_order`),
    CONSTRAINT `fk_vs_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vs_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_zones` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `site_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `code` VARCHAR(60) NULL,
    `security_level` ENUM('GENERAL', 'RESTRICTED', 'HIGH_SECURITY') NOT NULL DEFAULT 'GENERAL',
    `description` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `sort_order` INT NOT NULL DEFAULT 0,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_vz_site_code` (`tenant_id`, `site_id`, `code`),
    INDEX `idx_vz_site_active` (`tenant_id`, `site_id`, `is_active`, `sort_order`),
    CONSTRAINT `fk_vz_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vz_site` FOREIGN KEY (`site_id`) REFERENCES `visitor_sites`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_policies` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `zone_id` VARCHAR(36) NULL,
    `visit_purpose_type` VARCHAR(60) NOT NULL DEFAULT 'DEFAULT',
    `approval_policy` ENUM('HOST_ONLY', 'HOST_AND_SECURITY', 'SECURITY_ONLY', 'AUTO') NOT NULL DEFAULT 'AUTO',
    `require_device_declaration` BOOLEAN NOT NULL DEFAULT FALSE,
    `allow_vehicle_registration` BOOLEAN NOT NULL DEFAULT TRUE,
    `retention_days` INT UNSIGNED NOT NULL DEFAULT 180,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_vp_tenant_zone_type` (`tenant_id`, `zone_id`, `visit_purpose_type`),
    CONSTRAINT `fk_vp_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vp_zone` FOREIGN KEY (`zone_id`) REFERENCES `facilities`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_terms` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `term_type` ENUM('PRIVACY', 'NDA') NOT NULL,
    `version` VARCHAR(32) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `content_html` MEDIUMTEXT NOT NULL,
    `is_required` BOOLEAN NOT NULL DEFAULT TRUE,
    `is_active` BOOLEAN NOT NULL DEFAULT FALSE,
    `published_at` DATETIME(6) NULL,
    `created_by` VARCHAR(36) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_vt_tenant_type_ver` (`tenant_id`, `term_type`, `version`),
    INDEX `idx_vt_tenant_active` (`tenant_id`, `term_type`, `is_active`),
    CONSTRAINT `fk_vt_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vt_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_requests` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `site_id` VARCHAR(36) NOT NULL,
    `zone_id` VARCHAR(36) NULL,
    `host_user_id` VARCHAR(36) NULL,
    `requested_host_name` VARCHAR(120) NULL,
    `created_by` VARCHAR(36) NULL,
    `reservation_code` VARCHAR(32) NOT NULL,
    `visit_type` ENUM('INVITED', 'WALK_IN') NOT NULL DEFAULT 'INVITED',
    `status` ENUM('RECEPTION_PENDING', 'REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'CHECKED_IN', 'CHECKED_OUT', 'NO_SHOW') NOT NULL DEFAULT 'REQUESTED',
    `approval_policy_snapshot` ENUM('HOST_ONLY', 'HOST_AND_SECURITY', 'SECURITY_ONLY', 'AUTO') NOT NULL DEFAULT 'AUTO',
    `host_approved_by` VARCHAR(36) NULL,
    `host_approved_at` DATETIME(6) NULL,
    `security_approved_by` VARCHAR(36) NULL,
    `security_approved_at` DATETIME(6) NULL,
    `visitor_name` VARCHAR(120) NOT NULL,
    `visitor_company` VARCHAR(120) NULL,
    `visitor_position` VARCHAR(120) NULL,
    `visitor_email` VARCHAR(255) NOT NULL,
    `visitor_phone` VARCHAR(64) NOT NULL,
    `purpose` VARCHAR(500) NOT NULL,
    `visit_title` VARCHAR(200) NULL,
    `memo` TEXT NULL,
    `companion_count` INT NOT NULL DEFAULT 0,
    `companions_json` TEXT NULL,
    `vehicle_number` VARCHAR(32) NULL,
    `devices_json` TEXT NULL,
    `planned_start_at` DATETIME(6) NOT NULL,
    `planned_end_at` DATETIME(6) NOT NULL,
    `qr_token_id` VARCHAR(64) NULL,
    `calendar_event_id` VARCHAR(36) NULL,
    `facility_booking_id` VARCHAR(36) NULL,
    `pass_badge_number` VARCHAR(64) NULL,
    `id_verified` BOOLEAN NOT NULL DEFAULT FALSE,
    `devices_verified` BOOLEAN NOT NULL DEFAULT FALSE,
    `checked_in_at` DATETIME(6) NULL,
    `checked_in_by` VARCHAR(36) NULL,
    `checked_out_at` DATETIME(6) NULL,
    `checked_out_by` VARCHAR(36) NULL,
    `terminated_reason` VARCHAR(500) NULL,
    `pii_masked_at` DATETIME(6) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_vr_code` (`tenant_id`, `reservation_code`),
    INDEX `idx_vr_status_date` (`tenant_id`, `status`, `planned_start_at`),
    INDEX `idx_vr_host` (`tenant_id`, `host_user_id`, `planned_start_at`),
    INDEX `idx_vr_pii_purge` (`tenant_id`, `status`, `pii_masked_at`, `planned_end_at`),
    CONSTRAINT `fk_vr_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vr_site` FOREIGN KEY (`site_id`) REFERENCES `facility_groups`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vr_zone` FOREIGN KEY (`zone_id`) REFERENCES `facilities`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vr_host` FOREIGN KEY (`host_user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_consents` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `request_id` VARCHAR(36) NOT NULL,
    `term_id` VARCHAR(36) NOT NULL,
    `term_type` ENUM('PRIVACY', 'NDA') NOT NULL,
    `term_version` VARCHAR(32) NOT NULL,
    `agreed` BOOLEAN NOT NULL DEFAULT TRUE,
    `signature_name` VARCHAR(120) NULL,
    `ip_address` VARCHAR(64) NULL,
    `agreed_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_vc_req_term` (`request_id`, `term_id`),
    CONSTRAINT `fk_vc_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vc_request` FOREIGN KEY (`request_id`) REFERENCES `visitor_requests`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vc_term` FOREIGN KEY (`term_id`) REFERENCES `visitor_terms`(`id`) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_audit_logs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `request_id` VARCHAR(36) NOT NULL,
    `actor_id` VARCHAR(36) NULL,
    `actor_role` ENUM('HOST', 'SECURITY', 'RECEPTION', 'ADMIN', 'VISITOR', 'SYSTEM') NOT NULL,
    `action` VARCHAR(64) NOT NULL,
    `from_status` VARCHAR(32) NULL,
    `to_status` VARCHAR(32) NULL,
    `reason` VARCHAR(500) NULL,
    `metadata_json` TEXT NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX `idx_val_request_time` (`tenant_id`, `request_id`, `created_at`),
    INDEX `idx_val_actor` (`tenant_id`, `actor_id`, `created_at`),
    CONSTRAINT `fk_val_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_val_request` FOREIGN KEY (`request_id`) REFERENCES `visitor_requests`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_val_actor` FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_blacklist` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `visitor_name` VARCHAR(120) NOT NULL,
    `visitor_email` VARCHAR(255) NULL,
    `visitor_phone` VARCHAR(64) NULL,
    `reason` VARCHAR(500) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_by` VARCHAR(36) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    INDEX `idx_vbl_tenant_active` (`tenant_id`, `is_active`),
    INDEX `idx_vbl_email` (`tenant_id`, `visitor_email`),
    CONSTRAINT `fk_vbl_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vbl_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `visitor_staff_roles` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `role_type` ENUM('SECURITY_APPROVER', 'RECEPTIONIST') NOT NULL,
    `site_id` VARCHAR(36) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_vsr_unique` (`tenant_id`, `user_id`, `role_type`, `site_id`),
    INDEX `idx_vsr_tenant_user` (`tenant_id`, `user_id`),
    CONSTRAINT `fk_vsr_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vsr_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vsr_site` FOREIGN KEY (`site_id`) REFERENCES `facility_groups`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `drive_items` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `owner_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) NULL,
    `scope` VARCHAR(32) NOT NULL DEFAULT 'MY',
    `item_type` ENUM('FOLDER', 'FILE') NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `storage_key` VARCHAR(512) NULL,
    `size_bytes` BIGINT NOT NULL DEFAULT 0,
    `mime_type` VARCHAR(255) NULL,
    `checksum_sha256` VARCHAR(64) NULL,
    `is_starred` BOOLEAN NOT NULL DEFAULT FALSE,
    `trashed_at` DATETIME(6) NULL,
    `trashed_by` VARCHAR(36) NULL,
    `created_by` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    INDEX `idx_di_tenant_parent` (`tenant_id`, `owner_id`, `parent_id`, `trashed_at`),
    INDEX `idx_di_tenant_scope` (`tenant_id`, `scope`, `parent_id`, `trashed_at`),
    INDEX `idx_di_starred` (`tenant_id`, `owner_id`, `is_starred`),
    INDEX `idx_di_trashed` (`tenant_id`, `trashed_at`),
    CONSTRAINT `fk_di_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_di_owner` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_di_parent` FOREIGN KEY (`parent_id`) REFERENCES `drive_items`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `drive_shares` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `target_type` ENUM('USER', 'DEPARTMENT') NOT NULL,
    `target_id` VARCHAR(36) NOT NULL,
    `permission` ENUM('VIEW', 'EDIT', 'MANAGE') NOT NULL DEFAULT 'VIEW',
    `shared_by` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_ds_item_target` (`item_id`, `target_type`, `target_id`),
    INDEX `idx_ds_tenant_target` (`tenant_id`, `target_type`, `target_id`),
    CONSTRAINT `fk_ds_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_ds_item` FOREIGN KEY (`item_id`) REFERENCES `drive_items`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_ds_shared_by` FOREIGN KEY (`shared_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `drive_public_links` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `item_id` VARCHAR(36) NOT NULL,
    `token` VARCHAR(128) NOT NULL,
    `password_hash` VARCHAR(255) NULL,
    `expires_at` DATETIME(6) NULL,
    `max_downloads` INT NULL,
    `download_count` INT NOT NULL DEFAULT 0,
    `allow_download` BOOLEAN NOT NULL DEFAULT TRUE,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_by` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX `uq_dpl_token` (`token`),
    INDEX `idx_dpl_item` (`tenant_id`, `item_id`, `is_active`),
    CONSTRAINT `fk_dpl_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dpl_item` FOREIGN KEY (`item_id`) REFERENCES `drive_items`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dpl_creator` FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `drive_upload_sessions` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `parent_id` VARCHAR(36) NULL,
    `scope` VARCHAR(32) NOT NULL DEFAULT 'MY',
    `file_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(255) NULL,
    `total_size` BIGINT NOT NULL,
    `chunk_size` BIGINT NOT NULL,
    `total_chunks` INT NOT NULL,
    `uploaded_chunks_json` TEXT NULL,
    `storage_key` VARCHAR(512) NULL,
    `temp_dir` VARCHAR(512) NULL,
    `status` ENUM('INIT', 'UPLOADING', 'COMPLETED', 'ABORTED', 'EXPIRED') NOT NULL DEFAULT 'INIT',
    `expires_at` DATETIME(6) NOT NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    INDEX `idx_dus_tenant_user` (`tenant_id`, `user_id`, `status`),
    INDEX `idx_dus_expires` (`expires_at`),
    CONSTRAINT `fk_dus_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_dus_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `company_settings` (
    `tenant_id` VARCHAR(36) PRIMARY KEY,
    `company_name` VARCHAR(200) NOT NULL DEFAULT '',
    `company_name_en` VARCHAR(200) NULL,
    `business_number` VARCHAR(40) NULL,
    `representative_name` VARCHAR(100) NULL,
    `contact_phone` VARCHAR(40) NULL,
    `contact_email` VARCHAR(160) NULL,
    `postal_code` VARCHAR(20) NULL,
    `address` VARCHAR(500) NULL,
    `detail_address` VARCHAR(255) NULL,
    `fiscal_start_mmdd` CHAR(5) NOT NULL DEFAULT '01-01',
    `default_leave_basis` ENUM('FISCAL_YEAR', 'HIRE_DATE') NOT NULL DEFAULT 'FISCAL_YEAR',
    `work_days_json` JSON NOT NULL,
    `daily_work_minutes` INT NOT NULL DEFAULT 480,
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Seoul',
    `updated_by` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_cs_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `company_settings_audit_logs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `actor_user_id` VARCHAR(36) NOT NULL,
    `changed_fields_json` JSON NOT NULL,
    `note` VARCHAR(500) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_csal_tenant_created` (`tenant_id`, `created_at`),
    CONSTRAINT `fk_csal_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_policies` (
    `tenant_id` VARCHAR(36) PRIMARY KEY,
    `carry_over_enabled` BOOLEAN NOT NULL DEFAULT FALSE,
    `carry_over_max_minutes` INT NOT NULL DEFAULT 0,
    `prorate_under_one_year` BOOLEAN NOT NULL DEFAULT TRUE,
    `comp_default_expiry_months` INT NULL DEFAULT 3,
    `comp_cancel_expired_policy` ENUM('RESTORE_EXPIRED', 'EXTEND_GRACE_DAYS') NOT NULL DEFAULT 'RESTORE_EXPIRED',
    `comp_cancel_grace_days` INT NOT NULL DEFAULT 7,
    `updated_by` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_lp_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_types` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `pay_type` ENUM('PAID', 'UNPAID') NOT NULL DEFAULT 'PAID',
    `deduct_pool` ENUM('ANNUAL', 'COMPENSATORY', 'NONE') NOT NULL DEFAULT 'ANNUAL',
    `unit_type` ENUM('FULL_DAY', 'HALF_DAY', 'HOURLY') NOT NULL DEFAULT 'FULL_DAY',
    `default_minutes` INT NOT NULL DEFAULT 480,
    `exclude_holidays` BOOLEAN NOT NULL DEFAULT TRUE,
    `is_system` BOOLEAN NOT NULL DEFAULT FALSE,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `sort_order` INT NOT NULL DEFAULT 0,
    `description` VARCHAR(255) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uk_leave_types_tenant_code` (`tenant_id`, `code`),
    INDEX `idx_leave_types_tenant_active` (`tenant_id`, `is_active`, `sort_order`),
    CONSTRAINT `fk_lt_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_annual_grants` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `leave_year` INT NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `base_minutes` INT NOT NULL DEFAULT 0,
    `monthly_minutes` INT NOT NULL DEFAULT 0,
    `carry_over_minutes` INT NOT NULL DEFAULT 0,
    `granted_minutes` INT NOT NULL DEFAULT 0,
    `generation_mode` ENUM('AUTO_FISCAL', 'MANUAL_BULK') NOT NULL DEFAULT 'AUTO_FISCAL',
    `created_by` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uk_lag_tenant_user_year` (`tenant_id`, `user_id`, `leave_year`),
    INDEX `idx_lag_tenant_year` (`tenant_id`, `leave_year`),
    CONSTRAINT `fk_lag_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lag_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_annual_grant_logs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `grant_id` VARCHAR(36) NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `leave_year` INT NOT NULL,
    `source` VARCHAR(32) NOT NULL DEFAULT 'MANUAL_GENERATE',
    `action` VARCHAR(32) NOT NULL DEFAULT 'CREATED',
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `base_minutes` INT NOT NULL DEFAULT 0,
    `monthly_minutes` INT NOT NULL DEFAULT 0,
    `carry_over_minutes` INT NOT NULL DEFAULT 0,
    `granted_minutes` INT NOT NULL DEFAULT 0,
    `actor_user_id` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_lagl_tenant_user_year` (`tenant_id`, `user_id`, `leave_year`, `created_at`),
    CONSTRAINT `fk_lagl_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lagl_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_monthly_grant_logs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `month_seq` INT NOT NULL,
    `grant_date` DATE NOT NULL,
    `leave_year` INT NOT NULL,
    `granted_minutes` INT NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uk_lmgl_tenant_user_seq` (`tenant_id`, `user_id`, `month_seq`),
    INDEX `idx_lmgl_tenant_date` (`tenant_id`, `grant_date`),
    CONSTRAINT `fk_lmgl_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lmgl_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `tenant_batch_configs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `batch_code` VARCHAR(64) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `run_hour` TINYINT NOT NULL DEFAULT 0,
    `run_minute` TINYINT NOT NULL DEFAULT 10,
    `last_run_date` DATE NULL,
    `last_run_at` TIMESTAMP NULL,
    `updated_by` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uk_tbc_tenant_code` (`tenant_id`, `batch_code`),
    CONSTRAINT `fk_tbc_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `tenant_batch_logs` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `batch_code` VARCHAR(64) NOT NULL,
    `trigger_type` ENUM('AUTO', 'MANUAL') NOT NULL DEFAULT 'AUTO',
    `status` ENUM('SUCCESS', 'FAILED', 'SKIPPED') NOT NULL DEFAULT 'SUCCESS',
    `target_year` INT NULL,
    `target_count` INT NOT NULL DEFAULT 0,
    `granted_count` INT NOT NULL DEFAULT 0,
    `skipped_count` INT NOT NULL DEFAULT 0,
    `summary_json` JSON NULL,
    `error_message` VARCHAR(1000) NULL,
    `triggered_by` VARCHAR(36) NULL,
    `started_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `finished_at` TIMESTAMP NULL,
    INDEX `idx_tbl_tenant_code_started` (`tenant_id`, `batch_code`, `started_at`),
    CONSTRAINT `fk_tbl_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_adjustments` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `leave_year` INT NOT NULL,
    `delta_minutes` INT NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `actor_user_id` VARCHAR(36) NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_la_tenant_user_year` (`tenant_id`, `user_id`, `leave_year`),
    CONSTRAINT `fk_la_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_la_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_comp_grants` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `work_type` ENUM('OVERTIME', 'HOLIDAY_WORK', 'NIGHT_WORK', 'OTHER') NOT NULL DEFAULT 'OVERTIME',
    `work_date` DATE NOT NULL,
    `worked_minutes` INT NOT NULL,
    `multiplier` DECIMAL(4,2) NOT NULL DEFAULT 1.50,
    `granted_minutes` INT NOT NULL,
    `remaining_minutes` INT NOT NULL,
    `reserved_minutes` INT NOT NULL DEFAULT 0,
    `expires_at` DATE NULL,
    `reason` VARCHAR(255) NOT NULL,
    `created_by` VARCHAR(36) NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_lcg_fifo` (`tenant_id`, `user_id`, `expires_at`, `created_at`),
    CONSTRAINT `fk_lcg_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lcg_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_usages` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `user_id` VARCHAR(36) NOT NULL,
    `leave_type_id` VARCHAR(36) NOT NULL,
    `leave_year` INT NOT NULL,
    `pay_type` ENUM('PAID', 'UNPAID') NOT NULL,
    `deduct_pool` ENUM('ANNUAL', 'COMPENSATORY', 'NONE') NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `minutes` INT NOT NULL,
    `status` ENUM('RESERVED', 'CONFIRMED', 'CANCELLED') NOT NULL DEFAULT 'CONFIRMED',
    `source_type` ENUM('ADMIN_MANUAL', 'APPROVAL', 'EXTERNAL') NOT NULL DEFAULT 'ADMIN_MANUAL',
    `external_ref_id` VARCHAR(128) NULL,
    `reason` VARCHAR(500) NULL,
    `created_by` VARCHAR(36) NOT NULL,
    `confirmed_at` DATETIME NULL,
    `cancelled_by` VARCHAR(36) NULL,
    `cancelled_at` DATETIME NULL,
    `cancel_reason` VARCHAR(255) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uk_lu_external_ref` (`tenant_id`, `source_type`, `external_ref_id`),
    INDEX `idx_lu_user_dates` (`tenant_id`, `user_id`, `start_date`, `end_date`),
    INDEX `idx_lu_year_status` (`tenant_id`, `leave_year`, `status`),
    INDEX `idx_lu_agg_pool` (`tenant_id`, `leave_year`, `status`, `deduct_pool`, `user_id`),
    INDEX `idx_lu_agg_pay` (`tenant_id`, `leave_year`, `status`, `pay_type`, `user_id`),
    CONSTRAINT `fk_lu_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lu_user` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lu_type` FOREIGN KEY (`leave_type_id`) REFERENCES `leave_types`(`id`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `leave_usage_allocations` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `usage_id` VARCHAR(36) NOT NULL,
    `comp_grant_id` VARCHAR(36) NOT NULL,
    `allocated_minutes` INT NOT NULL,
    `status` ENUM('RESERVED', 'CONFIRMED', 'RELEASED') NOT NULL DEFAULT 'CONFIRMED',
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_lua_usage` (`usage_id`),
    INDEX `idx_lua_grant` (`comp_grant_id`),
    CONSTRAINT `fk_lua_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lua_usage` FOREIGN KEY (`usage_id`) REFERENCES `leave_usages`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_lua_grant` FOREIGN KEY (`comp_grant_id`) REFERENCES `leave_comp_grants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `form_categories` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    `parent_id` VARCHAR(36) NULL,
    `name` VARCHAR(100) NOT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_fc_tenant_sort` (`tenant_id`, `sort_order`),
    CONSTRAINT `fk_fc_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `forms` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
    `category_id` VARCHAR(36) NULL,
    `code` VARCHAR(64) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` VARCHAR(500) NULL,
    `status` ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
    `current_version` INT NOT NULL DEFAULT 1,
    `layout_config_json` JSON NOT NULL,
    `elements_json` JSON NOT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
    `created_by` VARCHAR(36) NOT NULL,
    `updated_by` VARCHAR(36) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_forms_tenant_code` (`tenant_id`, `code`),
    INDEX `idx_forms_tenant_status` (`tenant_id`, `status`, `sort_order`),
    CONSTRAINT `fk_forms_tenant` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_forms_category` FOREIGN KEY (`category_id`) REFERENCES `form_categories`(`id`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `form_revisions` (
    `id` VARCHAR(36) PRIMARY KEY,
    `tenant_id` VARCHAR(36) NOT NULL,
    `form_id` VARCHAR(36) NOT NULL,
    `version` INT NOT NULL,
    `layout_config_json` JSON NOT NULL,
    `elements_json` JSON NOT NULL,
    `published_by` VARCHAR(36) NOT NULL,
    `published_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_fr_form_ver` (`form_id`, `version`),
    INDEX `idx_fr_tenant` (`tenant_id`),
    CONSTRAINT `fk_fr_form` FOREIGN KEY (`form_id`) REFERENCES `forms`(`id`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
];

const IDEMPOTENT_ALTER_STATEMENTS: &[&str] = &[
    "ALTER TABLE `facility_groups` ADD COLUMN `allow_visitor_management` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_active`;",
    "ALTER TABLE `visitor_requests` ADD COLUMN `calendar_event_id` VARCHAR(36) NULL AFTER `qr_token_id`;",
    // leave_usages aggregation indexes
    "ALTER TABLE `leave_usages` ADD INDEX `idx_lu_agg_pool` (`tenant_id`, `leave_year`, `status`, `deduct_pool`, `user_id`);",
    "ALTER TABLE `leave_usages` ADD INDEX `idx_lu_agg_pay` (`tenant_id`, `leave_year`, `status`, `pay_type`, `user_id`);",
    "ALTER TABLE `visitor_requests` ADD COLUMN `facility_booking_id` VARCHAR(36) NULL AFTER `calendar_event_id`;",
    "ALTER TABLE `visitor_requests` ADD COLUMN `visit_title` VARCHAR(200) NULL AFTER `purpose`;",
    "ALTER TABLE `visitor_requests` ADD COLUMN `memo` TEXT NULL AFTER `visit_title`;",
    "ALTER TABLE `visitor_requests` MODIFY COLUMN `zone_id` VARCHAR(36) NULL;",
    "ALTER TABLE `visitor_requests` MODIFY COLUMN `host_user_id` VARCHAR(36) NULL;",
    "ALTER TABLE `visitor_requests` MODIFY COLUMN `status` ENUM('RECEPTION_PENDING', 'REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'CHECKED_IN', 'CHECKED_OUT', 'NO_SHOW') NOT NULL DEFAULT 'REQUESTED';",
    "ALTER TABLE `visitor_requests` ADD COLUMN `visitor_position` VARCHAR(120) NULL AFTER `visitor_company`;",
    "ALTER TABLE `visitor_requests` ADD COLUMN `companion_count` INT NOT NULL DEFAULT 0 AFTER `visit_title`;",
    "ALTER TABLE `visitor_requests` ADD COLUMN `companions_json` TEXT NULL AFTER `companion_count`;",
    "ALTER TABLE `visitor_requests` ADD COLUMN `requested_host_name` VARCHAR(120) NULL AFTER `host_user_id`;",
    "ALTER TABLE `facility_bookings` ADD COLUMN `calendar_event_id` VARCHAR(36) NULL AFTER `recurrence_rule`;",
    "ALTER TABLE `calendar_event` ADD COLUMN `facility_id` VARCHAR(36) NULL AFTER `source_mail_id`;",
    "ALTER TABLE `calendar_event` ADD COLUMN `facility_booking_id` VARCHAR(36) NULL AFTER `facility_id`;",
    // user table
    "ALTER TABLE `user` ADD COLUMN `mailbox_quota_mb` INT NOT NULL DEFAULT 512 AFTER `is_active`;",
    "ALTER TABLE `user` ADD COLUMN `drive_quota_bytes` BIGINT NULL AFTER `mailbox_quota_mb`;",
    "ALTER TABLE `user` ADD COLUMN `drive_used_bytes` BIGINT NOT NULL DEFAULT 0 AFTER `drive_quota_bytes`;",
    "ALTER TABLE `user` ADD COLUMN `preferred_language` VARCHAR(20) NOT NULL DEFAULT 'ko' AFTER `mailbox_quota_mb`;",
    "ALTER TABLE `user` ADD COLUMN `timezone` VARCHAR(50) NOT NULL DEFAULT 'Asia/Seoul' AFTER `preferred_language`;",
    "ALTER TABLE `user` ADD COLUMN `employee_id` VARCHAR(50) NULL AFTER `timezone`;",
    "ALTER TABLE `user` ADD COLUMN `ams_user_id` VARCHAR(100) NULL AFTER `employee_id`;",
    "ALTER TABLE `user` ADD COLUMN `department_id` VARCHAR(36) NULL AFTER `ams_user_id`;",
    "ALTER TABLE `user` ADD COLUMN `position` VARCHAR(100) NULL AFTER `department_id`;",
    "ALTER TABLE `user` ADD COLUMN `job_title` VARCHAR(100) NULL AFTER `position`;",
    "ALTER TABLE `user` ADD COLUMN `phone` VARCHAR(50) NULL AFTER `job_title`;",
    "ALTER TABLE `user` ADD COLUMN `mobile` VARCHAR(50) NULL AFTER `phone`;",
    "ALTER TABLE `user` ADD COLUMN `sync_source` ENUM('LOCAL', 'AMS') NOT NULL DEFAULT 'LOCAL' AFTER `mobile`;",
    "ALTER TABLE `user` ADD COLUMN `employment_status` ENUM('ACTIVE', 'ON_LEAVE', 'RESIGNED') NOT NULL DEFAULT 'ACTIVE' AFTER `sync_source`;",
    "ALTER TABLE `user` ADD COLUMN `hire_date` DATE NULL AFTER `employment_status`;",
    "ALTER TABLE `user` ADD COLUMN `resigned_at` TIMESTAMP NULL AFTER `employment_status`;",
    "ALTER TABLE `user` ADD COLUMN `last_synced_at` TIMESTAMP NULL AFTER `resigned_at`;",
    "ALTER TABLE `user` ADD COLUMN `use_signature` BOOLEAN NOT NULL DEFAULT FALSE AFTER `last_login_at`;",
    "ALTER TABLE `user` ADD COLUMN `signature_html` MEDIUMTEXT NULL AFTER `use_signature`;",
    "ALTER TABLE `user` ADD COLUMN `push_enabled` BOOLEAN NOT NULL DEFAULT TRUE AFTER `signature_html`;",
    "ALTER TABLE `user` ADD COLUMN `push_preview_enabled` BOOLEAN NOT NULL DEFAULT TRUE AFTER `push_enabled`;",
    "ALTER TABLE `user` ADD COLUMN `calendar_notify_channel` VARCHAR(20) NOT NULL DEFAULT 'BOTH' AFTER `push_preview_enabled`;",
    // department
    "ALTER TABLE `department` ADD COLUMN `is_root` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_active`;",
    // boards
    "ALTER TABLE `boards` ADD COLUMN `max_attachment_size_mb` INT NOT NULL DEFAULT 25 AFTER `allow_attachments`;",
    "ALTER TABLE `boards` ADD COLUMN `allow_pin` BOOLEAN NOT NULL DEFAULT FALSE AFTER `require_read_receipt`;",
    // user indexes
    "ALTER TABLE `user` ADD UNIQUE INDEX `uq_user_ams_user_id` (`ams_user_id`);",
    "ALTER TABLE `user` ADD INDEX `idx_user_dept` (`department_id`, `is_active`);",
    "ALTER TABLE `user` ADD INDEX `idx_user_emp_status` (`employment_status`, `is_active`);",
    // mail_message
    "ALTER TABLE `mail_message` ADD COLUMN `failure_reason` TEXT NULL AFTER `status`;",
    "ALTER TABLE `mail_message` ADD COLUMN `is_secure` BOOLEAN NOT NULL DEFAULT FALSE AFTER `failure_reason`;",
    "ALTER TABLE `mail_message` ADD COLUMN `is_important` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_secure`;",
    // mail_folder
    "ALTER TABLE `mail_folder` ADD COLUMN `uidvalidity` INT UNSIGNED NOT NULL DEFAULT 1 AFTER `is_system`;",
    "ALTER TABLE `mail_folder` ADD COLUMN `uidnext` INT UNSIGNED NOT NULL DEFAULT 1 AFTER `uidvalidity`;",
    // user_mail
    "ALTER TABLE `user_mail` ADD COLUMN `uid` INT UNSIGNED NOT NULL DEFAULT 1 AFTER `message_id`;",
    "ALTER TABLE `user_mail` ADD COLUMN `is_seen` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_read`;",
    "ALTER TABLE `user_mail` ADD COLUMN `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_starred`;",
    "ALTER TABLE `user_mail` ADD COLUMN `is_answered` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_deleted`;",
    "ALTER TABLE `user_mail` ADD COLUMN `is_forwarded` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_answered`;",
    "ALTER TABLE `user_mail` ADD COLUMN `is_draft` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_forwarded`;",
    "ALTER TABLE `user_mail` ADD UNIQUE INDEX `idx_folder_uid` (`folder_id`, `uid`);",
    // contact
    "ALTER TABLE `contact` MODIFY COLUMN `email` VARCHAR(255) NULL;",
    "ALTER TABLE `contact` ADD COLUMN `company_phone` VARCHAR(50) NULL AFTER `position`;",
    "ALTER TABLE `contact` ADD COLUMN `company_fax` VARCHAR(50) NULL AFTER `company_phone`;",
    "ALTER TABLE `contact` ADD COLUMN `mobile_country_code` VARCHAR(10) NULL DEFAULT '+82' AFTER `company_fax`;",
    "ALTER TABLE `contact` ADD COLUMN `birthday` VARCHAR(20) NULL AFTER `phone`;",
    "ALTER TABLE `contact` ADD COLUMN `postal_code` VARCHAR(20) NULL AFTER `birthday`;",
    "ALTER TABLE `contact` ADD COLUMN `address` VARCHAR(255) NULL AFTER `postal_code`;",
    "ALTER TABLE `contact` ADD COLUMN `address_detail` VARCHAR(255) NULL AFTER `address`;",
    "ALTER TABLE `contact` ADD COLUMN `website_url` VARCHAR(255) NULL AFTER `address_detail`;",
    "ALTER TABLE `contact` DROP COLUMN `is_public`;",
    // calendar_event
    "ALTER TABLE `calendar_event` ADD COLUMN `rrule` VARCHAR(255) NULL AFTER `timezone`;",
    "ALTER TABLE `calendar_event` ADD COLUMN `recurrence_end_at` DATETIME NULL AFTER `rrule`;",
    "ALTER TABLE `calendar_event` ADD COLUMN `reminder_minutes_before` INT NULL AFTER `recurrence_end_at`;",
    "ALTER TABLE `calendar_event` ADD COLUMN `reminder_channel` VARCHAR(20) NOT NULL DEFAULT 'BOTH' AFTER `reminder_minutes_before`;",
    "ALTER TABLE `calendar_event` ADD COLUMN `reminder_sent_at` DATETIME NULL AFTER `reminder_channel`;",
    // system_settings & user_ai_settings
    "ALTER TABLE `system_settings` MODIFY COLUMN `category` ENUM('SERVER', 'SMTP_INBOUND', 'SMTP_OUTBOUND', 'AUTH', 'INFRA', 'AI', 'STORAGE') NOT NULL DEFAULT 'SERVER';",
    "ALTER TABLE `user_ai_settings` ADD COLUMN `auto_summarize_on_read` BOOLEAN NOT NULL DEFAULT FALSE AFTER `preferred_language`;",
    // Multi-tenant Phase 1: role expansion & tenant_id on all tenant-scoped tables
    "ALTER TABLE `user` MODIFY COLUMN `role` ENUM('PLATFORM_ADMIN', 'TENANT_ADMIN', 'SYSTEM_ADMIN', 'USER') NOT NULL DEFAULT 'USER';",
    "ALTER TABLE `domain` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `domain` ADD INDEX `idx_domain_tenant` (`tenant_id`);",
    "ALTER TABLE `mailbox` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `mailbox` ADD INDEX `idx_mailbox_tenant` (`tenant_id`);",
    "ALTER TABLE `department` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `department` ADD INDEX `idx_dept_tenant` (`tenant_id`);",
    "ALTER TABLE `org_ranks` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `org_ranks` ADD INDEX `idx_org_ranks_tenant` (`tenant_id`);",
    "ALTER TABLE `org_titles` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `org_titles` ADD INDEX `idx_org_titles_tenant` (`tenant_id`);",
    "ALTER TABLE `org_sync_log` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `org_sync_log` ADD INDEX `idx_org_sync_tenant` (`tenant_id`);",
    "ALTER TABLE `user` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `user` ADD INDEX `idx_user_tenant` (`tenant_id`, `is_active`);",
    "ALTER TABLE `mail_message` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `mail_message` ADD INDEX `idx_mail_msg_tenant` (`tenant_id`, `created_at`);",
    "ALTER TABLE `mail_recipient` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `mail_recipient` ADD INDEX `idx_mail_rcpt_tenant` (`tenant_id`);",
    "ALTER TABLE `mail_attachment` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `mail_attachment` ADD INDEX `idx_mail_att_tenant` (`tenant_id`);",
    "ALTER TABLE `mail_folder` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `mail_folder` ADD INDEX `idx_mail_folder_tenant` (`tenant_id`, `user_id`);",
    "ALTER TABLE `user_mail` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `user_mail` ADD INDEX `idx_user_mail_tenant` (`tenant_id`, `user_id`, `folder_id`);",
    "ALTER TABLE `system_settings` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `system_settings` ADD INDEX `idx_settings_tenant` (`tenant_id`);",
    "ALTER TABLE `user_ai_settings` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `user_ai_settings` ADD INDEX `idx_user_ai_tenant` (`tenant_id`);",
    "ALTER TABLE `user_mail_ai_summaries` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `user_mail_ai_summaries` ADD INDEX `idx_user_ai_sum_tenant` (`tenant_id`);",
    "ALTER TABLE `user_mail_ai_summaries` ADD COLUMN `structured_data_json` TEXT NULL AFTER `key_dates_json`;",
    "ALTER TABLE `mail_backup` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `mail_backup` ADD INDEX `idx_backup_tenant` (`tenant_id`);",
    "ALTER TABLE `contact_group` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `contact_group` ADD INDEX `idx_cg_tenant` (`tenant_id`);",
    "ALTER TABLE `contact` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `contact` ADD INDEX `idx_c_tenant` (`tenant_id`);",
    "ALTER TABLE `contact` DROP INDEX `idx_c_user_email`;",
    "ALTER TABLE `contact` DROP INDEX `idx_c_user_name`;",
    "ALTER TABLE `contact` MODIFY COLUMN `name` TEXT NOT NULL;",
    "ALTER TABLE `contact` MODIFY COLUMN `email` TEXT NULL;",
    "ALTER TABLE `contact` MODIFY COLUMN `phone` VARCHAR(512) NULL;",
    "ALTER TABLE `contact` MODIFY COLUMN `company_phone` VARCHAR(512) NULL;",
    "ALTER TABLE `contact` MODIFY COLUMN `birthday` VARCHAR(512) NULL;",
    "ALTER TABLE `contact` MODIFY COLUMN `address` TEXT NULL;",
    "ALTER TABLE `calendar` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `calendar` ADD INDEX `idx_cal_tenant` (`tenant_id`);",
    "ALTER TABLE `calendar_event` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `calendar_event` ADD INDEX `idx_ce_tenant` (`tenant_id`);",
    "ALTER TABLE `calendar_event_attendee` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `calendar_event_attendee` ADD INDEX `idx_cea_tenant` (`tenant_id`);",
    "ALTER TABLE `system_holiday` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `system_holiday` ADD INDEX `idx_sh_tenant` (`tenant_id`, `year`);",
    "ALTER TABLE `user_passkey` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `user_passkey` ADD INDEX `idx_up_tenant` (`tenant_id`);",
    "ALTER TABLE `integration_api_key` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `integration_api_key` ADD INDEX `idx_iak_tenant` (`tenant_id`);",
    "ALTER TABLE `push_subscription` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `push_subscription` ADD INDEX `idx_ps_tenant` (`tenant_id`);",
    "ALTER TABLE `spam_rules` ADD COLUMN `tenant_id` VARCHAR(36) NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' AFTER `id`;",
    "ALTER TABLE `spam_rules` ADD INDEX `idx_sr_tenant` (`tenant_id`);",
    "ALTER TABLE `tenant_subscriptions` ADD COLUMN `storage_override_mode` ENUM('INHERIT', 'TOTAL', 'PER_USER', 'UNLIMITED') NOT NULL DEFAULT 'INHERIT' AFTER `seat_count`;",
    "ALTER TABLE `tenant_subscriptions` ADD COLUMN `storage_override_bytes` BIGINT NULL AFTER `storage_override_mode`;",
    "ALTER TABLE `tenant_usage_counters` ADD COLUMN `last_reconciled_at` DATETIME NULL AFTER `mcp_call_count`;",
    "ALTER TABLE `tenants` ADD COLUMN `share_org_info` TINYINT(1) NULL DEFAULT NULL AFTER `owner_user_id`;",
    "ALTER TABLE `tenants` ADD COLUMN `sort_order` INT NOT NULL DEFAULT 0 AFTER `owner_user_id`;",
    "ALTER TABLE `desk_tasks` MODIFY COLUMN `kind` VARCHAR(64) NOT NULL DEFAULT 'task';",
    "ALTER TABLE `desk_lanes` MODIFY COLUMN `status` ENUM('backlog', 'todo', 'doing', 'review', 'blocked', 'done') NOT NULL DEFAULT 'todo';",
    "ALTER TABLE `desk_tasks` MODIFY COLUMN `status` ENUM('backlog', 'todo', 'doing', 'review', 'blocked', 'done') NOT NULL DEFAULT 'backlog';",
    "ALTER TABLE `desk_lanes` ADD COLUMN `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;",
    "ALTER TABLE `desk_modules` ADD COLUMN `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;",
    "ALTER TABLE `desk_cycles` ADD COLUMN `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;",
    "ALTER TABLE `desk_labels` ADD COLUMN `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;",
    "ALTER TABLE `desk_task_kinds` ADD COLUMN `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;",
    "ALTER TABLE `visitor_policies` MODIFY COLUMN `approval_policy` ENUM('HOST_ONLY', 'HOST_AND_SECURITY', 'SECURITY_ONLY', 'AUTO') NOT NULL DEFAULT 'AUTO';",
    "ALTER TABLE `visitor_requests` MODIFY COLUMN `approval_policy_snapshot` ENUM('HOST_ONLY', 'HOST_AND_SECURITY', 'SECURITY_ONLY', 'AUTO') NOT NULL DEFAULT 'AUTO';",
    "ALTER TABLE `company_settings` ADD COLUMN `postal_code` VARCHAR(20) NULL AFTER `contact_email`;",
    "ALTER TABLE `company_settings` ADD COLUMN `detail_address` VARCHAR(255) NULL AFTER `address`;",
];

pub async fn create_pool(url: &str, max_connections: u32) -> Result<MySqlPool, sqlx::Error> {
    MySqlPoolOptions::new()
        .max_connections(max_connections)
        .acquire_timeout(Duration::from_secs(10))
        .connect(url)
        .await
}

fn is_ignorable_ddl_error(err: &sqlx::Error) -> bool {
    if let sqlx::Error::Database(db_err) = err {
        if let Some(code) = db_err.code() {
            // 1060: Duplicate column name, 1061: Duplicate key name, 1091: Can't DROP; check exists
            return matches!(code.as_ref(), "1060" | "1061" | "1091" | "42S21" | "42000");
        }
    }
    false
}

pub async fn sync_schema(pool: &MySqlPool) -> Result<(), sqlx::Error> {
    for stmt in SCHEMA_STATEMENTS {
        sqlx::query(stmt).execute(pool).await?;
    }

    for stmt in IDEMPOTENT_ALTER_STATEMENTS {
        if let Err(err) = sqlx::query(stmt).execute(pool).await {
            if !is_ignorable_ddl_error(&err) {
                tracing::warn!("Schema migration note for `{}`: {}", stmt, err);
            }
        }
    }

    // Normalize empty employee_id strings to NULL
    if let Err(err) =
        sqlx::query("UPDATE `user` SET `employee_id` = NULL WHERE `employee_id` = '';")
            .execute(pool)
            .await
    {
        tracing::warn!("Failed to normalize empty employee_id: {}", err);
    }

    // Ensure uq_user_employee_id if no duplicates exist
    if let Ok(existing) =
        sqlx::query("SHOW INDEX FROM `user` WHERE Key_name = 'uq_user_employee_id';")
            .fetch_all(pool)
            .await
    {
        if existing.is_empty() {
            let dups = sqlx::query(
                "SELECT `employee_id`, COUNT(*) AS cnt FROM `user` WHERE `employee_id` IS NOT NULL GROUP BY `employee_id` HAVING cnt > 1 LIMIT 5;",
            )
            .fetch_all(pool)
            .await
            .unwrap_or_default();

            if dups.is_empty() {
                let _ = sqlx::query("ALTER TABLE `user` DROP INDEX `idx_user_employee_id`;")
                    .execute(pool)
                    .await;
                if let Err(err) =
                    sqlx::query("ALTER TABLE `user` ADD UNIQUE INDEX `uq_user_employee_id` (`employee_id`);")
                        .execute(pool)
                        .await
                {
                    if !is_ignorable_ddl_error(&err) {
                        tracing::warn!("Index migration note for uq_user_employee_id: {}", err);
                    }
                }
            } else {
                let dup_ids: Vec<String> = dups
                    .iter()
                    .filter_map(|r| r.try_get::<String, _>("employee_id").ok())
                    .collect();
                tracing::warn!(
                    "[OrgSchema] Duplicate user.employee_id values detected ({}). Skipping uq_user_employee_id.",
                    dup_ids.join(", ")
                );
            }
        }
    }

    // Update uidvalidity with timestamp if it's 1
    let _ = sqlx::query(
        "UPDATE `mail_folder` SET `uidvalidity` = UNIX_TIMESTAMP() WHERE `uidvalidity` <= 1;",
    )
    .execute(pool)
    .await;

    // Clean up malformed user_ai_settings rows
    let _ = sqlx::query("DELETE FROM `user_ai_settings` WHERE `user_id` = '[object Object]';")
        .execute(pool)
        .await;

    // Clean up deprecated AMS sync settings from system_settings (both ams.* and AMS_*)
    let _ = sqlx::query(
        "DELETE FROM `system_settings` WHERE LOWER(`key`) LIKE 'ams.%' OR LOWER(`key`) LIKE 'ams\\_%';",
    )
    .execute(pool)
    .await;

    // Seed default tenant & baseline plans (idempotent)
    seed_tenant_baseline(pool).await;

    // Migrate single-tenant unique indexes to composite (tenant_id, ...) indexes
    migrate_tenant_composite_indexes(pool).await;

    // Migrate visitor_sites/visitor_zones FKs to facility_groups/facilities
    migrate_visitor_facility_fk(pool).await;

    // Backfill desk metadata sort_order where all records in a project are 0
    backfill_desk_sort_orders(pool).await;

    // Backfill desk_lanes/desk_tasks blocked & review statuses (idempotent)
    backfill_desk_blocked_review_statuses(pool).await;

    tracing::info!("Database schema synchronization completed.");
    Ok(())
}

async fn backfill_desk_blocked_review_statuses(pool: &MySqlPool) {
    let _ = sqlx::query(
        "UPDATE `desk_lanes`
         SET `status` = 'review'
         WHERE `status` = 'doing'
           AND (
             LOWER(REPLACE(`name`, ' ', '')) IN ('리뷰/qa', 'review', 'qa', '리뷰', '검수')
             OR LOWER(`name`) LIKE '%리뷰/qa%'
             OR LOWER(`name`) LIKE '%review%'
           )",
    )
    .execute(pool)
    .await;

    let _ = sqlx::query(
        "UPDATE `desk_lanes`
         SET `status` = 'blocked'
         WHERE `status` = 'backlog'
           AND (
             `name` LIKE '%보류%'
             OR LOWER(`name`) LIKE '%blocked%'
             OR LOWER(`name`) LIKE '%이슈%'
           )",
    )
    .execute(pool)
    .await;

    let _ = sqlx::query(
        "UPDATE `desk_tasks` t
         INNER JOIN `desk_lanes` l ON l.id = t.lane_id
         SET t.status = l.status
         WHERE l.status IN ('blocked', 'review')
           AND t.status <> l.status",
    )
    .execute(pool)
    .await;
}

async fn backfill_desk_sort_orders(pool: &MySqlPool) {
    let specs: &[(&str, &str)] = &[
        ("desk_cycles", "ORDER BY `start_date` ASC, `created_at` ASC, `id` ASC"),
        ("desk_modules", "ORDER BY `created_at` ASC, `id` ASC"),
        ("desk_labels", "ORDER BY `created_at` ASC, `id` ASC"),
        ("desk_lanes", "ORDER BY `created_at` ASC, `id` ASC"),
        ("desk_task_kinds", "ORDER BY `created_at` ASC, `id` ASC"),
    ];

    for (table, order_clause) in specs {
        let find_projects_sql = format!(
            "SELECT `project_id` FROM `{table}` GROUP BY `project_id` HAVING COUNT(*) > 1 AND MAX(`sort_order`) = 0 AND MIN(`sort_order`) = 0"
        );
        let project_ids: Vec<String> = sqlx::query_scalar(&find_projects_sql)
            .fetch_all(pool)
            .await
            .unwrap_or_default();

        for pid in project_ids {
            let select_ids_sql = format!(
                "SELECT `id` FROM `{table}` WHERE `project_id` = ? {order_clause}"
            );
            let ids: Vec<String> = sqlx::query_scalar(&select_ids_sql)
                .bind(&pid)
                .fetch_all(pool)
                .await
                .unwrap_or_default();

            if ids.is_empty() {
                continue;
            }

            let update_sql = format!("UPDATE `{table}` SET `sort_order` = ? WHERE `id` = ?");
            for (idx, id) in ids.iter().enumerate() {
                let _ = sqlx::query(&update_sql)
                    .bind(idx as i32)
                    .bind(id)
                    .execute(pool)
                    .await;
            }
            tracing::info!(
                "[DeskSchema] Backfilled sort_order for {} ({} rows) in project {}",
                table,
                ids.len(),
                pid
            );
        }
    }
}

async fn seed_tenant_baseline(pool: &MySqlPool) {
    let _ = sqlx::query(
        "INSERT IGNORE INTO `tenants` (`id`, `slug`, `name`, `status`, `deployment_mode`) VALUES (?, 'default', 'Default Organization', 'ACTIVE', 'ONPREM')",
    )
    .bind(DEFAULT_TENANT_ID)
    .execute(pool)
    .await;

    let _ = sqlx::query(
        "INSERT IGNORE INTO `tenant_usage_counters` (`tenant_id`, `active_user_count`, `storage_used_bytes`, `mcp_month_key`, `mcp_call_count`) VALUES (?, 0, 0, DATE_FORMAT(NOW(), '%Y-%m'), 0)",
    )
    .bind(DEFAULT_TENANT_ID)
    .execute(pool)
    .await;

    let plans = [
        (
            "00000000-0000-0000-0000-000000000101",
            "FREE",
            "Free",
            Some(10_i32),
            Some(10_i64 * 1024 * 1024 * 1024),
            None::<i64>,
            100_i32,
            r#"{"dashboard":true,"mail":true,"calendar":true,"contacts":true,"drive":true,"kanban":false,"meeting_notes":false,"leave":false,"approval":false,"docs":false}"#,
            true,
        ),
        (
            "00000000-0000-0000-0000-000000000102",
            "STANDARD_30G",
            "30GB 요금제",
            None::<i32>,
            None::<i64>,
            Some(30_i64 * 1024 * 1024 * 1024),
            1000_i32,
            r#"{"dashboard":true,"mail":true,"calendar":true,"contacts":true,"drive":true,"kanban":true,"meeting_notes":true,"leave":true,"approval":true,"docs":true}"#,
            true,
        ),
        (
            "00000000-0000-0000-0000-000000000103",
            "ENTERPRISE_1T",
            "1TB 요금제",
            None::<i32>,
            None::<i64>,
            Some(1024_i64 * 1024 * 1024 * 1024),
            10000_i32,
            r#"{"dashboard":true,"mail":true,"calendar":true,"contacts":true,"drive":true,"kanban":true,"meeting_notes":true,"leave":true,"approval":true,"docs":true}"#,
            true,
        ),
        (
            "00000000-0000-0000-0000-000000000104",
            "PARTNER",
            "파트너 요금제",
            None::<i32>,
            None::<i64>,
            None::<i64>,
            10000_i32,
            r#"{"dashboard":true,"mail":true,"calendar":true,"contacts":true,"drive":true,"kanban":true,"meeting_notes":true,"leave":true,"approval":true,"docs":true}"#,
            false,
        ),
    ];

    for (id, code, name, max_users, total_bytes, per_user_bytes, mcp_limit, features, is_public) in plans {
        let _ = sqlx::query(
            "INSERT IGNORE INTO `plans` (`id`, `code`, `name`, `max_users`, `storage_limit_total_bytes`, `storage_limit_per_user_bytes`, `mcp_monthly_limit`, `features_json`, `is_public`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(code)
        .bind(name)
        .bind(max_users)
        .bind(total_bytes)
        .bind(per_user_bytes)
        .bind(mcp_limit)
        .bind(features)
        .bind(is_public)
        .execute(pool)
        .await;
    }

    let _ = sqlx::query(
        "INSERT IGNORE INTO `tenant_subscriptions` (`id`, `tenant_id`, `plan_id`, `status`, `billing_cycle`, `seat_count`, `started_at`) VALUES ('00000000-0000-0000-0000-000000000201', ?, '00000000-0000-0000-0000-000000000103', 'ACTIVE', 'CUSTOM', 200, NOW())",
    )
    .bind(DEFAULT_TENANT_ID)
    .execute(pool)
    .await;

    let storage_seeds: [(&str, &str, &str, &str, bool, bool, &str); 8] = [
        ("00000000-0000-0000-0000-000000000311", "STORAGE_BACKEND", "local", "string", false, false, "스토리지 백엔드 (local: 로컬 디스크, s3: AWS S3 또는 호환 스토리지)"),
        ("00000000-0000-0000-0000-000000000312", "STORAGE_BASE_PATH", "./archive", "string", false, false, "로컬 스토리지 기본 루트 경로"),
        ("00000000-0000-0000-0000-000000000313", "S3_ENDPOINT", "", "string", false, false, "커스텀 S3 엔드포인트 (AWS S3는 비워둠, MinIO/R2는 URL 입력)"),
        ("00000000-0000-0000-0000-000000000314", "S3_REGION", "ap-northeast-2", "string", false, false, "S3 리전 (예: ap-northeast-2)"),
        ("00000000-0000-0000-0000-000000000315", "S3_BUCKET", "", "string", false, false, "S3 버킷 이름"),
        ("00000000-0000-0000-0000-000000000316", "S3_ACCESS_KEY_ID", "", "string", true, false, "S3 Access Key ID (AES-256-GCM 암호화)"),
        ("00000000-0000-0000-0000-000000000317", "S3_SECRET_ACCESS_KEY", "", "string", true, true, "S3 Secret Access Key (AES-256-GCM 암호화)"),
        ("00000000-0000-0000-0000-000000000318", "S3_FORCE_PATH_STYLE", "false", "boolean", false, false, "S3 Path-Style 접근 강제 (MinIO 등 호환 스토리지용 true)"),
    ];
    for (id, key, val, vtype, is_enc, is_sec, desc) in storage_seeds {
        let _ = sqlx::query(
            "INSERT IGNORE INTO `system_settings` (`id`, `tenant_id`, `category`, `key`, `value`, `value_type`, `is_encrypted`, `is_secret`, `restart_required`, `target_module`, `description`)
             VALUES (?, ?, 'STORAGE', ?, ?, ?, ?, ?, 'NONE', 'NONE', ?)",
        )
        .bind(id)
        .bind(DEFAULT_TENANT_ID)
        .bind(key)
        .bind(val)
        .bind(vtype)
        .bind(is_enc)
        .bind(is_sec)
        .bind(desc)
        .execute(pool)
        .await;
    }

    // Default company_settings & leave_policies for default tenant
    let _ = sqlx::query(
        "INSERT IGNORE INTO `company_settings` (`tenant_id`, `company_name`, `fiscal_start_mmdd`, `default_leave_basis`, `work_days_json`, `daily_work_minutes`, `timezone`)
         VALUES (?, '', '01-01', 'FISCAL_YEAR', '[1,2,3,4,5]', 480, 'Asia/Seoul')",
    )
    .bind(DEFAULT_TENANT_ID)
    .execute(pool)
    .await;

    let _ = sqlx::query(
        "INSERT IGNORE INTO `leave_policies` (`tenant_id`, `carry_over_enabled`, `carry_over_max_minutes`, `prorate_under_one_year`, `comp_default_expiry_months`, `comp_cancel_expired_policy`, `comp_cancel_grace_days`)
         VALUES (?, FALSE, 0, TRUE, 3, 'RESTORE_EXPIRED', 7)",
    )
    .bind(DEFAULT_TENANT_ID)
    .execute(pool)
    .await;

    // Default system leave_types seeds
    let leave_type_seeds: [(&str, &str, &str, &str, &str, &str, i32, bool, i32, &str); 14] = [
        ("00000000-0000-0000-0000-000000000601", "ANNUAL", "연차", "PAID", "ANNUAL", "FULL_DAY", 480, true, 1, "기본 유급 연차"),
        ("00000000-0000-0000-0000-000000000602", "HALF_AM", "오전 반차", "PAID", "ANNUAL", "HALF_DAY", 240, true, 2, "오전 유급 반차 (4시간)"),
        ("00000000-0000-0000-0000-000000000603", "HALF_PM", "오후 반차", "PAID", "ANNUAL", "HALF_DAY", 240, true, 3, "오후 유급 반차 (4시간)"),
        ("00000000-0000-0000-0000-000000000604", "COMP_FULL", "대체휴가(종일)", "PAID", "COMPENSATORY", "FULL_DAY", 480, true, 4, "보상휴가 종일 사용"),
        ("00000000-0000-0000-0000-000000000605", "COMP_HALF", "대체휴가(반차)", "PAID", "COMPENSATORY", "HALF_DAY", 240, true, 5, "보상휴가 반차 사용"),
        ("00000000-0000-0000-0000-000000000606", "SICK", "병가", "PAID", "NONE", "FULL_DAY", 480, true, 6, "유급 병가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000607", "OFFICIAL", "공가", "PAID", "NONE", "FULL_DAY", 480, true, 7, "예비군/민방위 등 공가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000608", "UNPAID", "무급휴가", "UNPAID", "NONE", "FULL_DAY", 480, false, 8, "무급 휴가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000609", "ILLNESS", "발병휴가", "PAID", "NONE", "FULL_DAY", 480, true, 9, "질병 발병으로 인한 유급 휴가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000610", "HOSPITALIZATION", "입원휴가", "PAID", "NONE", "FULL_DAY", 480, true, 10, "입원 치료를 위한 유급 휴가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000611", "PRENATAL_AM", "태아검진휴가 오전반차", "PAID", "NONE", "HALF_DAY", 240, true, 11, "임산부 태아검진 오전 반차 유급 휴가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000612", "PRENATAL_PM", "태아검진휴가 오후반차", "PAID", "NONE", "HALF_DAY", 240, true, 12, "임산부 태아검진 오후 반차 유급 휴가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000613", "HOME_LEAVE", "일시귀국휴가", "PAID", "NONE", "FULL_DAY", 480, true, 13, "해외 근무자 일시 귀국 유급 휴가 (연차 미차감)"),
        ("00000000-0000-0000-0000-000000000614", "FERTILITY", "난임치료휴가", "PAID", "NONE", "FULL_DAY", 480, true, 14, "난임치료를 위한 유급 휴가 (연차 미차감)"),
    ];
    for (id, code, name, pay_type, deduct_pool, unit_type, def_min, excl_hol, sort_ord, desc) in leave_type_seeds {
        let _ = sqlx::query(
            "INSERT IGNORE INTO `leave_types` (`id`, `tenant_id`, `code`, `name`, `pay_type`, `deduct_pool`, `unit_type`, `default_minutes`, `exclude_holidays`, `is_system`, `is_active`, `sort_order`, `description`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, TRUE, ?, ?)",
        )
        .bind(id)
        .bind(DEFAULT_TENANT_ID)
        .bind(code)
        .bind(name)
        .bind(pay_type)
        .bind(deduct_pool)
        .bind(unit_type)
        .bind(def_min)
        .bind(excl_hol)
        .bind(sort_ord)
        .bind(desc)
        .execute(pool)
        .await;
    }
}

async fn migrate_tenant_composite_indexes(pool: &MySqlPool) {
    let composite_migrations = [
        ("department", "uq_dept_code", "uq_dept_tenant_code", "(`tenant_id`, `code`)"),
        ("org_ranks", "uq_org_ranks_code", "uq_org_ranks_tenant_code", "(`tenant_id`, `code`)"),
        ("system_settings", "key", "uq_settings_tenant_key", "(`tenant_id`, `key`)"),
        ("system_holiday", "idx_sh_date_name", "uq_sh_tenant_date_name", "(`tenant_id`, `holiday_date`, `name`)"),
    ];

    for (table, old_idx, new_idx, cols) in composite_migrations {
        let new_exists = sqlx::query(&format!("SHOW INDEX FROM `{table}` WHERE Key_name = '{new_idx}';"))
            .fetch_all(pool)
            .await
            .map(|r| !r.is_empty())
            .unwrap_or(false);

        if !new_exists {
            let _ = sqlx::query(&format!("ALTER TABLE `{table}` DROP INDEX `{old_idx}`;"))
                .execute(pool)
                .await;
            if let Err(err) = sqlx::query(&format!(
                "ALTER TABLE `{table}` ADD UNIQUE INDEX `{new_idx}` {cols};"
            ))
            .execute(pool)
            .await
            {
                if !is_ignorable_ddl_error(&err) {
                    tracing::warn!("Composite index migration note for `{table}.{new_idx}`: {err}");
                }
            }
        }
    }
}

/// 기존 평문 저장된 HOLIDAY_KASI_API_KEY 설정을 암호화 및 비밀(is_secret) 처리합니다.
pub async fn migrate_holiday_api_key_secret(
    pool: &MySqlPool,
    crypto: &crate::crypto::CryptoService,
) {
    let rows = match sqlx::query(
        "SELECT `id`, `value`, `is_encrypted`, `is_secret`
         FROM `system_settings`
         WHERE `key` = 'HOLIDAY_KASI_API_KEY'",
    )
    .fetch_all(pool)
    .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("HOLIDAY_KASI_API_KEY secret migration query failed: {e}");
            return;
        }
    };

    for row in rows {
        let id: String = row.try_get("id").unwrap_or_default();
        let val: Option<String> = row.try_get("value").ok().flatten();
        let is_encrypted: bool = row.try_get("is_encrypted").unwrap_or(false);
        let is_secret: bool = row.try_get("is_secret").unwrap_or(false);

        let new_val = match &val {
            Some(v) if !v.trim().is_empty() && !crypto.is_encrypted(v.trim()) => {
                match crypto.encrypt(v.trim()) {
                    Ok(enc) => Some(enc),
                    Err(e) => {
                        tracing::warn!("HOLIDAY_KASI_API_KEY encrypt migration failed ({id}): {e}");
                        continue;
                    }
                }
            }
            other => other.clone(),
        };

        if !is_encrypted || !is_secret || new_val != val {
            let _ = sqlx::query(
                "UPDATE `system_settings`
                 SET `value` = ?, `is_encrypted` = TRUE, `is_secret` = TRUE
                 WHERE `id` = ?",
            )
            .bind(new_val)
            .bind(&id)
            .execute(pool)
            .await;
        }
    }
}

/// 기존 평문 저장된 주소록 개인정보(name, email, phone, company_phone, birthday, address)를 AES-256-GCM으로 일괄 암호화합니다.
pub async fn migrate_contact_pii_encryption(
    pool: &MySqlPool,
    crypto: &crate::crypto::CryptoService,
) {
    let rows = match sqlx::query(
        "SELECT `id`, `name`, `email`, `phone`, `company_phone`, `birthday`, `address`
         FROM `contact`",
    )
    .fetch_all(pool)
    .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("Contact PII encryption migration query failed: {e}");
            return;
        }
    };

    let encrypt_opt = |opt: Option<String>| -> (Option<String>, bool) {
        match opt {
            Some(v) => {
                let trimmed = v.trim();
                if trimmed.is_empty() || crypto.is_encrypted(trimmed) {
                    (Some(v), false)
                } else {
                    match crypto.encrypt(trimmed) {
                        Ok(enc) => (Some(enc), true),
                        Err(e) => {
                            tracing::warn!("Contact PII encrypt failed: {e}");
                            (Some(v), false)
                        }
                    }
                }
            }
            None => (None, false),
        }
    };

    let mut migrated = 0usize;
    for row in rows {
        let id: String = row.try_get("id").unwrap_or_default();
        let name: String = row.try_get("name").unwrap_or_default();
        let email: Option<String> = row.try_get("email").ok().flatten();
        let phone: Option<String> = row.try_get("phone").ok().flatten();
        let company_phone: Option<String> = row.try_get("company_phone").ok().flatten();
        let birthday: Option<String> = row.try_get("birthday").ok().flatten();
        let address: Option<String> = row.try_get("address").ok().flatten();

        let (new_name_opt, c_name) = encrypt_opt(Some(name));
        let (new_email, c_email) = encrypt_opt(email);
        let (new_phone, c_phone) = encrypt_opt(phone);
        let (new_cphone, c_cphone) = encrypt_opt(company_phone);
        let (new_bday, c_bday) = encrypt_opt(birthday);
        let (new_addr, c_addr) = encrypt_opt(address);

        if c_name || c_email || c_phone || c_cphone || c_bday || c_addr {
            let new_name = new_name_opt.unwrap_or_default();
            if sqlx::query(
                "UPDATE `contact`
                 SET `name` = ?, `email` = ?, `phone` = ?, `company_phone` = ?, `birthday` = ?, `address` = ?
                 WHERE `id` = ?",
            )
            .bind(&new_name)
            .bind(&new_email)
            .bind(&new_phone)
            .bind(&new_cphone)
            .bind(&new_bday)
            .bind(&new_addr)
            .bind(&id)
            .execute(pool)
            .await
            .is_ok()
            {
                migrated += 1;
            }
        }
    }

    if migrated > 0 {
        tracing::info!("Encrypted PII columns for {migrated} existing contact(s)");
    }
}

/// 기존 visitor_sites/visitor_zones 외래키를 facility_groups/facilities로 이관합니다.
async fn migrate_visitor_facility_fk(pool: &MySqlPool) {
    let migrations = [
        ("visitor_policies", "fk_vp_zone", "zone_id", "facilities"),
        ("visitor_requests", "fk_vr_site", "site_id", "facility_groups"),
        ("visitor_requests", "fk_vr_zone", "zone_id", "facilities"),
        ("visitor_staff_roles", "fk_vsr_site", "site_id", "facility_groups"),
    ];

    let mut migrated_data = false;
    for (table, fk_name, col_name, target_table) in migrations {
        let ref_table: Option<String> = sqlx::query_scalar(
            "SELECT `REFERENCED_TABLE_NAME`
             FROM `information_schema`.`KEY_COLUMN_USAGE`
             WHERE `TABLE_SCHEMA` = DATABASE()
               AND `TABLE_NAME` = ?
               AND `CONSTRAINT_NAME` = ?
             LIMIT 1",
        )
        .bind(table)
        .bind(fk_name)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();

        if let Some(ref_tbl) = ref_table {
            if ref_tbl != target_table {
                if !migrated_data {
                    let _ = sqlx::query(
                        "INSERT IGNORE INTO `facility_groups` (`id`, `tenant_id`, `name`, `description`, `sort_order`, `is_active`, `allow_visitor_management`, `created_by`, `created_at`, `updated_at`)
                         SELECT `id`, `tenant_id`, `name`, `description`, `sort_order`, `is_active`, TRUE, `created_by`, `created_at`, `updated_at`
                         FROM `visitor_sites`",
                    )
                    .execute(pool)
                    .await;
                    let _ = sqlx::query(
                        "INSERT IGNORE INTO `facilities` (`id`, `tenant_id`, `group_id`, `name`, `code`, `description`, `status`, `sort_order`, `created_at`, `updated_at`)
                         SELECT `id`, `tenant_id`, `site_id`, `name`, `code`, `description`, IF(`is_active`, 'ACTIVE', 'INACTIVE'), `sort_order`, `created_at`, `updated_at`
                         FROM `visitor_zones`",
                    )
                    .execute(pool)
                    .await;
                    migrated_data = true;
                }

                let _ = sqlx::query(&format!("ALTER TABLE `{table}` DROP FOREIGN KEY `{fk_name}`"))
                    .execute(pool)
                    .await;
                if let Err(err) = sqlx::query(&format!(
                    "ALTER TABLE `{table}` ADD CONSTRAINT `{fk_name}` FOREIGN KEY (`{col_name}`) REFERENCES `{target_table}`(`id`) ON DELETE CASCADE"
                ))
                .execute(pool)
                .await
                {
                    tracing::warn!("Visitor FK migration note for `{table}.{fk_name}`: {err}");
                }
            }
        }
    }
}
