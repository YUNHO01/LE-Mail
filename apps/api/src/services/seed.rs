use crate::config::AppConfig;
use crate::db::DEFAULT_TENANT_ID;
use crate::routes::users::ensure_user_system_folders;
use sqlx::{MySqlPool, Row};

pub async fn run_startup_seed(pool: &MySqlPool, cfg: &AppConfig) {
    let admin_email = cfg.default_admin.email.trim().to_lowercase();
    let domain_name = admin_email
        .split_once('@')
        .map(|(_, d)| d.to_string())
        .unwrap_or_else(|| "lineedge.com".to_string());

    // 1. Ensure default domain exists
    let domain_exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `domain` WHERE `name` = ?")
        .bind(&domain_name)
        .fetch_one(pool)
        .await
        .unwrap_or(0);

    if domain_exists == 0 {
        let dom_id = uuid::Uuid::new_v4().to_string();
        let _ = sqlx::query(
            "INSERT INTO `domain` (`id`, `tenant_id`, `name`, `is_active`, `is_default`, `description`) VALUES (?, ?, ?, TRUE, TRUE, '기본 도메인')",
        )
        .bind(dom_id)
        .bind(DEFAULT_TENANT_ID)
        .bind(&domain_name)
        .execute(pool)
        .await;
        tracing::info!("Seeded default domain: {}", domain_name);
    }

    // 2. Ensure SYSTEM_ADMIN user exists
    let existing_admin = sqlx::query("SELECT `id` FROM `user` WHERE `email` = ? LIMIT 1")
        .bind(&admin_email)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();

    let admin_id = if let Some(row) = existing_admin {
        row.try_get::<String, _>("id").unwrap_or_default()
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        if let Ok(pw_hash) = bcrypt::hash(&cfg.default_admin.password, 10) {
            let _ = sqlx::query(
                "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`)
                 VALUES (?, ?, ?, ?, ?, 'SYSTEM_ADMIN', TRUE, 2048)",
            )
            .bind(&id)
            .bind(DEFAULT_TENANT_ID)
            .bind(&admin_email)
            .bind(pw_hash)
            .bind(&cfg.default_admin.name)
            .execute(pool)
            .await;
            tracing::info!("Seeded default SYSTEM_ADMIN user: {}", admin_email);
        }
        id
    };

    // 3. Ensure admin mailbox exists
    let mb_exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `email` = ?")
        .bind(&admin_email)
        .fetch_one(pool)
        .await
        .unwrap_or(0);
    if mb_exists == 0 {
        let mb_id = uuid::Uuid::new_v4().to_string();
        let _ = sqlx::query(
            "INSERT INTO `mailbox` (`id`, `tenant_id`, `email`, `domain`, `is_active`) VALUES (?, ?, ?, ?, TRUE)",
        )
        .bind(mb_id)
        .bind(DEFAULT_TENANT_ID)
        .bind(&admin_email)
        .bind(&domain_name)
        .execute(pool)
        .await;
    }

    // 4. Ensure admin system mail folders exist
    if !admin_id.is_empty() {
        let _ = ensure_user_system_folders(pool, &admin_id).await;
    }

    // 5. Ensure PLATFORM_ADMIN user exists
    let platform_email = cfg.default_platform_admin.email.trim().to_lowercase();
    let existing_platform = sqlx::query("SELECT `id` FROM `user` WHERE `email` = ? LIMIT 1")
        .bind(&platform_email)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();

    if existing_platform.is_none() {
        let pid = uuid::Uuid::new_v4().to_string();
        if let Ok(pw_hash) = bcrypt::hash(&cfg.default_platform_admin.password, 10) {
            let _ = sqlx::query(
                "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`)
                 VALUES (?, ?, ?, ?, ?, 'PLATFORM_ADMIN', TRUE, 2048)",
            )
            .bind(&pid)
            .bind(DEFAULT_TENANT_ID)
            .bind(&platform_email)
            .bind(pw_hash)
            .bind(&cfg.default_platform_admin.name)
            .execute(pool)
            .await;
            tracing::info!("Seeded default PLATFORM_ADMIN user: {}", platform_email);
        }
    }
}
