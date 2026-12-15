use crate::error::AppError;
use sqlx::{MySqlPool, Row};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VisitorStatus {
    ReceptionPending,
    Requested,
    Approved,
    Rejected,
    Cancelled,
    CheckedIn,
    CheckedOut,
    NoShow,
}

impl VisitorStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::ReceptionPending => "RECEPTION_PENDING",
            Self::Requested => "REQUESTED",
            Self::Approved => "APPROVED",
            Self::Rejected => "REJECTED",
            Self::Cancelled => "CANCELLED",
            Self::CheckedIn => "CHECKED_IN",
            Self::CheckedOut => "CHECKED_OUT",
            Self::NoShow => "NO_SHOW",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_uppercase().as_str() {
            "RECEPTION_PENDING" => Some(Self::ReceptionPending),
            "REQUESTED" => Some(Self::Requested),
            "APPROVED" => Some(Self::Approved),
            "REJECTED" => Some(Self::Rejected),
            "CANCELLED" => Some(Self::Cancelled),
            "CHECKED_IN" => Some(Self::CheckedIn),
            "CHECKED_OUT" => Some(Self::CheckedOut),
            "NO_SHOW" => Some(Self::NoShow),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VisitorApprovalPolicy {
    HostOnly,
    HostAndSecurity,
    SecurityOnly,
    Auto,
}

impl VisitorApprovalPolicy {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::HostOnly => "HOST_ONLY",
            Self::HostAndSecurity => "HOST_AND_SECURITY",
            Self::SecurityOnly => "SECURITY_ONLY",
            Self::Auto => "AUTO",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_uppercase().as_str() {
            "HOST_ONLY" => Some(Self::HostOnly),
            "HOST_AND_SECURITY" => Some(Self::HostAndSecurity),
            "SECURITY_ONLY" => Some(Self::SecurityOnly),
            "AUTO" => Some(Self::Auto),
            _ => None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct EffectiveVisitorPolicy {
    pub approval_policy: VisitorApprovalPolicy,
    pub require_device_declaration: bool,
    pub allow_vehicle_registration: bool,
    pub retention_days: u32,
}

impl Default for EffectiveVisitorPolicy {
    fn default() -> Self {
        Self {
            approval_policy: VisitorApprovalPolicy::Auto,
            require_device_declaration: false,
            allow_vehicle_registration: true,
            retention_days: 180,
        }
    }
}

/// Validates strict state machine transitions for visitor requests.
pub fn validate_transition(from: VisitorStatus, to: VisitorStatus) -> Result<(), AppError> {
    let allowed = matches!(
        (from, to),
        (VisitorStatus::ReceptionPending, VisitorStatus::Requested)
            | (VisitorStatus::ReceptionPending, VisitorStatus::Rejected)
            | (VisitorStatus::ReceptionPending, VisitorStatus::Cancelled)
            | (VisitorStatus::Requested, VisitorStatus::Approved)
            | (VisitorStatus::Requested, VisitorStatus::Rejected)
            | (VisitorStatus::Requested, VisitorStatus::Cancelled)
            | (VisitorStatus::Approved, VisitorStatus::Cancelled)
            | (VisitorStatus::Approved, VisitorStatus::CheckedIn)
            | (VisitorStatus::Approved, VisitorStatus::NoShow)
            | (VisitorStatus::CheckedIn, VisitorStatus::CheckedOut)
    );

    if !allowed {
        return Err(AppError::Conflict(format!(
            "허용되지 않은 방문 상태 전이입니다: {} -> {}",
            from.as_str(),
            to.as_str()
        )));
    }
    Ok(())
}

/// Computes initial status upon invitation creation based on approval policy.
pub fn compute_initial_status(policy: VisitorApprovalPolicy) -> VisitorStatus {
    match policy {
        VisitorApprovalPolicy::Auto => VisitorStatus::Approved,
        VisitorApprovalPolicy::HostOnly
        | VisitorApprovalPolicy::HostAndSecurity
        | VisitorApprovalPolicy::SecurityOnly => VisitorStatus::Requested,
    }
}

/// Computes status after host or security approval step.
pub fn compute_approval_next_status(
    policy: VisitorApprovalPolicy,
    host_approved: bool,
    security_approved: bool,
) -> VisitorStatus {
    match policy {
        VisitorApprovalPolicy::Auto => VisitorStatus::Approved,
        VisitorApprovalPolicy::HostOnly => {
            if host_approved || security_approved {
                VisitorStatus::Approved
            } else {
                VisitorStatus::Requested
            }
        }
        VisitorApprovalPolicy::SecurityOnly | VisitorApprovalPolicy::HostAndSecurity => {
            if security_approved {
                VisitorStatus::Approved
            } else {
                VisitorStatus::Requested
            }
        }
    }
}

/// Resolves tenant-wide common visitor settings (device declaration, vehicle registration, retention days).
pub async fn resolve_global_visitor_settings(
    pool: &MySqlPool,
    tenant_id: &str,
) -> Result<(bool, bool, u32), AppError> {
    let row = sqlx::query(
        "SELECT `require_device_declaration`, `allow_vehicle_registration`, `retention_days`
         FROM `visitor_policies`
         WHERE `tenant_id` = ? AND `is_active` = TRUE
           AND `zone_id` IS NULL
         ORDER BY (`visit_purpose_type` = 'DEFAULT') DESC, `updated_at` DESC
         LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    let Some(row) = row else {
        return Ok((false, true, 180));
    };

    let require_device_declaration: bool = row.try_get("require_device_declaration").unwrap_or(false);
    let allow_vehicle_registration: bool = row.try_get("allow_vehicle_registration").unwrap_or(true);
    let retention_days: u32 = row.try_get("retention_days").unwrap_or(180);
    Ok((require_device_declaration, allow_vehicle_registration, retention_days))
}

/// Resolves the effective policy for a zone and visit purpose type, using tenant-wide common settings.
pub async fn resolve_effective_policy(
    pool: &MySqlPool,
    tenant_id: &str,
    zone_id: &str,
    visit_purpose_type: &str,
) -> Result<EffectiveVisitorPolicy, AppError> {
    let (require_device_declaration, allow_vehicle_registration, retention_days) =
        resolve_global_visitor_settings(pool, tenant_id).await?;

    let row = sqlx::query(
        "SELECT `approval_policy`
         FROM `visitor_policies`
         WHERE `tenant_id` = ? AND `is_active` = TRUE
           AND (`zone_id` = ? OR `zone_id` IS NULL)
           AND (`visit_purpose_type` = ? OR `visit_purpose_type` = 'DEFAULT')
         ORDER BY (`zone_id` IS NOT NULL) DESC, (`visit_purpose_type` <> 'DEFAULT') DESC
         LIMIT 1",
    )
    .bind(tenant_id)
    .bind(zone_id)
    .bind(visit_purpose_type)
    .fetch_optional(pool)
    .await?;

    let approval_policy = row
        .and_then(|r| r.try_get::<String, _>("approval_policy").ok())
        .and_then(|s| VisitorApprovalPolicy::parse(&s))
        .unwrap_or(VisitorApprovalPolicy::Auto);

    Ok(EffectiveVisitorPolicy {
        approval_policy,
        require_device_declaration,
        allow_vehicle_registration,
        retention_days,
    })
}

pub fn mask_email(email: &str) -> String {
    let Some((local, domain)) = email.split_once('@') else {
        return "***".to_string();
    };
    let chars: Vec<char> = local.chars().collect();
    if chars.len() <= 2 {
        format!("{}***@{}", chars.first().copied().unwrap_or('*'), domain)
    } else {
        let prefix: String = chars.iter().take(2).collect();
        format!("{prefix}***@{domain}")
    }
}

pub fn mask_phone(phone: &str) -> String {
    let digits: Vec<char> = phone.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() >= 8 {
        let head: String = digits.iter().take(3).collect();
        let tail: String = digits[digits.len() - 4..].iter().collect();
        format!("{head}-****-{tail}")
    } else {
        "***-****".to_string()
    }
}

pub fn mask_name(name: &str) -> String {
    let chars: Vec<char> = name.chars().collect();
    match chars.len() {
        0 => "*".to_string(),
        1 => "*".to_string(),
        2 => format!("{}*", chars[0]),
        _ => format!("{}*{}", chars[0], chars[chars.len() - 1]),
    }
}

pub fn mask_vehicle_number(plate: &str) -> String {
    let chars: Vec<char> = plate.trim().chars().collect();
    if chars.len() <= 4 {
        return "****".to_string();
    }
    let prefix: String = chars.iter().take(chars.len() - 4).collect();
    format!("{prefix}****")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valid_transitions() {
        assert!(validate_transition(VisitorStatus::Requested, VisitorStatus::Approved).is_ok());
        assert!(validate_transition(VisitorStatus::Requested, VisitorStatus::Rejected).is_ok());
        assert!(validate_transition(VisitorStatus::Requested, VisitorStatus::Cancelled).is_ok());
        assert!(validate_transition(VisitorStatus::Approved, VisitorStatus::CheckedIn).is_ok());
        assert!(validate_transition(VisitorStatus::Approved, VisitorStatus::NoShow).is_ok());
        assert!(validate_transition(VisitorStatus::Approved, VisitorStatus::Cancelled).is_ok());
        assert!(validate_transition(VisitorStatus::CheckedIn, VisitorStatus::CheckedOut).is_ok());
    }

    #[test]
    fn test_invalid_transitions() {
        assert!(validate_transition(VisitorStatus::Requested, VisitorStatus::CheckedIn).is_err());
        assert!(validate_transition(VisitorStatus::Rejected, VisitorStatus::Approved).is_err());
        assert!(validate_transition(VisitorStatus::Cancelled, VisitorStatus::CheckedIn).is_err());
        assert!(validate_transition(VisitorStatus::CheckedOut, VisitorStatus::CheckedIn).is_err());
        assert!(validate_transition(VisitorStatus::NoShow, VisitorStatus::CheckedIn).is_err());
        assert!(validate_transition(VisitorStatus::CheckedIn, VisitorStatus::Cancelled).is_err());
    }

    #[test]
    fn test_approval_policy_resolution() {
        assert_eq!(
            compute_initial_status(VisitorApprovalPolicy::Auto),
            VisitorStatus::Approved
        );
        assert_eq!(
            compute_initial_status(VisitorApprovalPolicy::HostOnly),
            VisitorStatus::Requested
        );
        assert_eq!(
            compute_approval_next_status(VisitorApprovalPolicy::SecurityOnly, false, false),
            VisitorStatus::Requested
        );
        assert_eq!(
            compute_approval_next_status(VisitorApprovalPolicy::SecurityOnly, false, true),
            VisitorStatus::Approved
        );
        assert_eq!(
            compute_approval_next_status(VisitorApprovalPolicy::HostAndSecurity, false, true),
            VisitorStatus::Approved
        );
    }

    #[test]
    fn test_pii_masking() {
        assert_eq!(mask_email("honggildong@example.com"), "ho***@example.com");
        assert_eq!(mask_phone("010-1234-5678"), "010-****-5678");
        assert_eq!(mask_name("홍길동"), "홍*동");
        assert_eq!(mask_vehicle_number("12가3456"), "12가****");
    }
}
