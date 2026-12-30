use redis::aio::ConnectionManager;
use sqlx::pool::PoolConnection;
use sqlx::{MySql, MySqlPool};
use std::sync::OnceLock;
use std::time::Duration;
use uuid::Uuid;

static INSTANCE_ID: OnceLock<String> = OnceLock::new();

/// Returns a stable identifier for the current API process/container.
pub fn instance_id() -> &'static str {
    INSTANCE_ID.get_or_init(|| {
        let host = std::env::var("HOSTNAME")
            .or_else(|_| std::env::var("COMPUTERNAME"))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "api".to_string());
        let short_id = Uuid::new_v4().to_string();
        let suffix = &short_id[..8];
        format!("{host}-{suffix}")
    })
}

fn build_lock_token() -> String {
    format!("{}:{}", instance_id(), Uuid::new_v4())
}

fn normalize_redis_key(lock_key: &str) -> String {
    format!("lemail:lock:{}", lock_key.trim())
}

fn normalize_mysql_lock_name(lock_key: &str) -> String {
    // MySQL GET_LOCK name max length is 64 chars
    let full = format!("lemail:{lock_key}");
    if full.len() <= 64 {
        full
    } else {
        full.chars().take(64).collect()
    }
}

enum LockBackend {
    Redis(ConnectionManager),
    MySql(PoolConnection<MySql>),
}

/// Distributed lock guard held by a single container/process.
pub struct DistributedLockGuard {
    key: String,
    token: String,
    backend: LockBackend,
}

impl DistributedLockGuard {
    /// Attempts to acquire a distributed lock without blocking.
    /// Uses Redis `SET NX PX` when available, and falls back to MySQL `GET_LOCK(..., 0)`.
    pub async fn try_acquire(
        db: &MySqlPool,
        redis: &Option<ConnectionManager>,
        lock_key: &str,
        ttl: Duration,
    ) -> Option<Self> {
        let token = build_lock_token();
        let ttl_ms = ttl.as_millis().max(1) as u64;

        if let Some(mut conn) = redis.clone() {
            let redis_key = normalize_redis_key(lock_key);
            match redis::cmd("SET")
                .arg(&redis_key)
                .arg(&token)
                .arg("NX")
                .arg("PX")
                .arg(ttl_ms)
                .query_async::<Option<String>>(&mut conn)
                .await
            {
                Ok(Some(reply)) if reply == "OK" => {
                    tracing::debug!(
                        lock_key = %redis_key,
                        owner = %instance_id(),
                        "Acquired Redis distributed lock"
                    );
                    return Some(Self {
                        key: redis_key,
                        token,
                        backend: LockBackend::Redis(conn),
                    });
                }
                Ok(_) => {
                    return None;
                }
                Err(e) => {
                    tracing::debug!(
                        lock_key = %redis_key,
                        "Redis lock acquire error (falling back to MySQL): {}",
                        e
                    );
                }
            }
        }

        let mysql_name = normalize_mysql_lock_name(lock_key);
        let Ok(mut conn) = db.acquire().await else {
            return None;
        };
        let acquired: Option<i64> = sqlx::query_scalar("SELECT GET_LOCK(?, 0)")
            .bind(&mysql_name)
            .fetch_one(&mut *conn)
            .await
            .ok()
            .flatten();

        if acquired == Some(1) {
            tracing::debug!(
                lock_key = %mysql_name,
                owner = %instance_id(),
                "Acquired MySQL distributed lock"
            );
            Some(Self {
                key: mysql_name,
                token,
                backend: LockBackend::MySql(conn),
            })
        } else {
            None
        }
    }

    /// Safely releases the lock only if still owned by this token (Redis) or session (MySQL).
    pub async fn release(mut self) {
        match &mut self.backend {
            LockBackend::Redis(conn) => {
                const UNLOCK_LUA: &str = r#"
                    if redis.call("get", KEYS[1]) == ARGV[1] then
                        return redis.call("del", KEYS[1])
                    else
                        return 0
                    end
                "#;
                let res: Result<i32, _> = redis::cmd("EVAL")
                    .arg(UNLOCK_LUA)
                    .arg(1)
                    .arg(&self.key)
                    .arg(&self.token)
                    .query_async(conn)
                    .await;
                if let Err(e) = res {
                    tracing::debug!(lock_key = %self.key, "Redis lock release error: {}", e);
                }
            }
            LockBackend::MySql(conn) => {
                let res: Result<Option<i64>, _> = sqlx::query_scalar("SELECT RELEASE_LOCK(?)")
                    .bind(&self.key)
                    .fetch_one(&mut **conn)
                    .await;
                if let Err(e) = res {
                    tracing::debug!(lock_key = %self.key, "MySQL lock release error: {}", e);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_instance_id_stable_and_non_empty() {
        let a = instance_id();
        let b = instance_id();
        assert!(!a.is_empty());
        assert_eq!(a, b);
    }

    #[test]
    fn test_lock_tokens_are_unique() {
        let t1 = build_lock_token();
        let t2 = build_lock_token();
        assert_ne!(t1, t2);
        assert!(t1.starts_with(instance_id()));
    }

    #[test]
    fn test_normalize_mysql_lock_name_max_length() {
        let long_key = "a".repeat(100);
        let normalized = normalize_mysql_lock_name(&long_key);
        assert_eq!(normalized.chars().count(), 64);
    }
}
