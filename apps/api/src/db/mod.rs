use sqlx::mysql::MySqlPoolOptions;
use sqlx::{MySqlPool, Row};
use std::time::Duration;

const SCHEMA_STATEMENTS: &[&str] = &[
    r#"CREATE TABLE IF NOT EXISTS `domain` (
    `id` VARCHAR(36) PRIMARY KEY,
    `name` VARCHAR(255) NOT NULL UNIQUE,
    `is_active` BOOLEAN DEFAULT TRUE,
    `is_default` BOOLEAN DEFAULT FALSE,
    `description` VARCHAR(255) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_domain_name` (`name`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"#,
    r#"CREATE TABLE IF NOT EXISTS `mailbox` (
    `id` VARCHAR(36) PRIMARY KEY,
    `email` VARCHAR(255) NOT NULL UNIQUE,
    `domain` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN DEFAULT TRUE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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
    `email` VARCHAR(255) NOT NULL UNIQUE,
    `password_hash` VARCHAR(255) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `role` ENUM('SYSTEM_ADMIN', 'USER') NOT NULL DEFAULT 'USER',
    `is_active` BOOLEAN DEFAULT TRUE,
    `mailbox_quota_mb` INT NOT NULL DEFAULT 512,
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
    `category` ENUM('SERVER', 'SMTP_INBOUND', 'SMTP_OUTBOUND', 'AUTH', 'INFRA', 'AI') NOT NULL DEFAULT 'SERVER',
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
    `name` VARCHAR(100) NOT NULL,
    `email` VARCHAR(255) NULL,
    `phone` VARCHAR(50) NULL,
    `company` VARCHAR(100) NULL,
    `department` VARCHAR(100) NULL,
    `position` VARCHAR(100) NULL,
    `company_phone` VARCHAR(50) NULL,
    `company_fax` VARCHAR(50) NULL,
    `mobile_country_code` VARCHAR(10) NULL DEFAULT '+82',
    `birthday` VARCHAR(20) NULL,
    `postal_code` VARCHAR(20) NULL,
    `address` VARCHAR(255) NULL,
    `address_detail` VARCHAR(255) NULL,
    `website_url` VARCHAR(255) NULL,
    `memo` TEXT NULL,
    `is_starred` BOOLEAN DEFAULT FALSE,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_c_user` (`user_id`),
    INDEX `idx_c_user_email` (`user_id`, `email`),
    INDEX `idx_c_user_name` (`user_id`, `name`),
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
];

const IDEMPOTENT_ALTER_STATEMENTS: &[&str] = &[
    // user table
    "ALTER TABLE `user` ADD COLUMN `mailbox_quota_mb` INT NOT NULL DEFAULT 512 AFTER `is_active`;",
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
    "ALTER TABLE `user` ADD COLUMN `resigned_at` TIMESTAMP NULL AFTER `employment_status`;",
    "ALTER TABLE `user` ADD COLUMN `last_synced_at` TIMESTAMP NULL AFTER `resigned_at`;",
    "ALTER TABLE `user` ADD COLUMN `use_signature` BOOLEAN NOT NULL DEFAULT FALSE AFTER `last_login_at`;",
    "ALTER TABLE `user` ADD COLUMN `signature_html` MEDIUMTEXT NULL AFTER `use_signature`;",
    "ALTER TABLE `user` ADD COLUMN `push_enabled` BOOLEAN NOT NULL DEFAULT TRUE AFTER `signature_html`;",
    "ALTER TABLE `user` ADD COLUMN `push_preview_enabled` BOOLEAN NOT NULL DEFAULT TRUE AFTER `push_enabled`;",
    "ALTER TABLE `user` ADD COLUMN `calendar_notify_channel` VARCHAR(20) NOT NULL DEFAULT 'BOTH' AFTER `push_preview_enabled`;",
    // department
    "ALTER TABLE `department` ADD COLUMN `is_root` BOOLEAN NOT NULL DEFAULT FALSE AFTER `is_active`;",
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
    "ALTER TABLE `system_settings` MODIFY COLUMN `category` ENUM('SERVER', 'SMTP_INBOUND', 'SMTP_OUTBOUND', 'AUTH', 'INFRA', 'AI') NOT NULL DEFAULT 'SERVER';",
    "ALTER TABLE `user_ai_settings` ADD COLUMN `auto_summarize_on_read` BOOLEAN NOT NULL DEFAULT FALSE AFTER `preferred_language`;",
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

    tracing::info!("Database schema synchronization completed.");
    Ok(())
}
