use chrono::{Datelike, NaiveDate};
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeaveDurationResult {
    pub calculated_minutes: i32,
    pub work_days_count: i32,
    pub excluded_holiday_dates: Vec<String>,
}

/// 주어진 기간(start_date..=end_date)에 대해 근무요일 및 활성 공휴일을 반영하여
/// 실제 차감될 시간(분)과 근무일수, 제외된 공휴일 목록을 계산합니다.
pub fn calculate_leave_duration(
    start_date: NaiveDate,
    end_date: NaiveDate,
    work_days: &[i32],
    daily_work_minutes: i32,
    unit_type: &str,
    default_minutes: i32,
    exclude_holidays: bool,
    holiday_dates: &HashSet<String>,
    override_minutes: Option<i32>,
) -> LeaveDurationResult {
    if end_date < start_date {
        return LeaveDurationResult {
            calculated_minutes: 0,
            work_days_count: 0,
            excluded_holiday_dates: Vec::new(),
        };
    }

    let work_day_set: HashSet<u32> = work_days
        .iter()
        .filter(|&&d| (1..=7).contains(&d))
        .map(|&d| d as u32)
        .collect();

    let mut work_days_count = 0i32;
    let mut excluded_holiday_dates = Vec::new();
    let mut cur = start_date;

    while cur <= end_date {
        let iso = cur.format("%Y-%m-%d").to_string();
        let weekday_num = cur.weekday().number_from_monday(); // 1=Mon..7=Sun

        if exclude_holidays {
            if holiday_dates.contains(&iso) {
                excluded_holiday_dates.push(iso);
            } else if work_day_set.contains(&weekday_num) {
                work_days_count += 1;
            }
        } else {
            work_days_count += 1;
        }

        match cur.succ_opt() {
            Some(next) => cur = next,
            None => break,
        }
    }

    let calculated_minutes = if let Some(ov) = override_minutes {
        if work_days_count == 0 && exclude_holidays {
            0
        } else {
            ov.max(0)
        }
    } else if work_days_count == 0 {
        0
    } else {
        match unit_type {
            "HALF_DAY" | "HOURLY" => {
                if start_date == end_date {
                    default_minutes.max(0)
                } else {
                    work_days_count * default_minutes.max(0)
                }
            }
            _ => {
                let per_day = if default_minutes > 0 {
                    default_minutes
                } else {
                    daily_work_minutes.max(1)
                };
                work_days_count * per_day
            }
        }
    };

    LeaveDurationResult {
        calculated_minutes,
        work_days_count,
        excluded_holiday_dates,
    }
}

/// 회계연도 기산일(MM-DD)과 대상 연도(leave_year)로 기간(period_start..=period_end)을 계산합니다.
pub fn compute_fiscal_period(leave_year: i32, fiscal_start_mmdd: &str) -> (NaiveDate, NaiveDate) {
    let (m, d) = fiscal_start_mmdd
        .split_once('-')
        .and_then(|(ms, ds)| Some((ms.parse::<u32>().ok()?, ds.parse::<u32>().ok()?)))
        .unwrap_or((1, 1));

    let start = NaiveDate::from_ymd_opt(leave_year, m, d)
        .unwrap_or_else(|| NaiveDate::from_ymd_opt(leave_year, 1, 1).unwrap());

    let next_year_start = NaiveDate::from_ymd_opt(leave_year + 1, m, d).unwrap_or_else(|| {
        // 02-29 등 윤년 예외 처리
        NaiveDate::from_ymd_opt(leave_year + 1, m, d.saturating_sub(1).max(1))
            .unwrap_or_else(|| NaiveDate::from_ymd_opt(leave_year + 1, 1, 1).unwrap())
    });

    let end = next_year_start.pred_opt().unwrap_or(start);
    (start, end)
}

/// 기준일(date)이 속한 회계연도(leave_year)를 기산일(MM-DD) 기준으로 계산합니다.
pub fn compute_fiscal_year_for_date(date: NaiveDate, fiscal_start_mmdd: &str) -> i32 {
    let (m, d) = fiscal_start_mmdd
        .split_once('-')
        .and_then(|(ms, ds)| Some((ms.parse::<u32>().ok()?, ds.parse::<u32>().ok()?)))
        .unwrap_or((1, 1));

    if (date.month(), date.day()) >= (m, d) {
        date.year()
    } else {
        date.year() - 1
    }
}

/// 해당 연월의 마지막 일자를 반환합니다.
fn last_day_of_month(year: i32, month: u32) -> u32 {
    let next_month_first = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1).unwrap()
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1).unwrap()
    };
    next_month_first.pred_opt().unwrap().day()
}

/// 기준일에 지정한 개월 수를 더하되, 말일 초과 시 해당 월의 말일로 보정합니다.
pub fn add_months_clamped(date: NaiveDate, months: u32) -> NaiveDate {
    let total_months = (date.year() as i64) * 12 + (date.month0() as i64) + (months as i64);
    let target_year = (total_months / 12) as i32;
    let target_month = (total_months % 12) as u32 + 1;
    let max_day = last_day_of_month(target_year, target_month);
    let target_day = date.day().min(max_day);
    NaiveDate::from_ymd_opt(target_year, target_month, target_day).unwrap()
}

/// 입사일(hire_date) 기준 1년 미만 사원이 target_date에 몇 회차(1..=11) 월차 부여 대상인지 반환합니다.
pub fn under_one_year_month_seq_on_date(hire_date: NaiveDate, target_date: NaiveDate) -> Option<i32> {
    if target_date <= hire_date {
        return None;
    }
    for seq in 1..=11 {
        if add_months_clamped(hire_date, seq as u32) == target_date {
            return Some(seq);
        }
    }
    None
}

/// 입사일(hire_date)과 회계연도 기간을 기준으로 기본 연차(base_minutes)와 1년 미만 월차(monthly_minutes)를 산정합니다.
pub fn compute_annual_grant_minutes(
    hire_date: Option<NaiveDate>,
    period_start: NaiveDate,
    period_end: NaiveDate,
    daily_work_minutes: i32,
    prorate_under_one_year: bool,
) -> (i32, i32) {
    let unit = daily_work_minutes.max(1);
    let Some(hd) = hire_date else {
        return (15 * unit, 0);
    };

    if hd > period_end {
        return (0, 0);
    }

    if hd >= period_start {
        if !prorate_under_one_year {
            return (0, 0);
        }
        let months = ((period_end.year() - hd.year()) * 12
            + (period_end.month() as i32 - hd.month() as i32))
            .clamp(0, 11);
        return (0, months * unit);
    }

    // 입사 후 만 1년 이상 여부 확인 (period_start 기준)
    let mut completed_years = period_start.year() - hd.year();
    if (period_start.month(), period_start.day()) < (hd.month(), hd.day()) {
        completed_years -= 1;
    }

    if completed_years >= 1 {
        let bonus_days = (completed_years - 1) / 2;
        let total_days = (15 + bonus_days).min(25);
        (total_days * unit, 0)
    } else if prorate_under_one_year {
        let worked_days = (period_start - hd).num_days().max(0) as f64;
        let prorated = ((worked_days / 365.0) * 15.0).ceil() as i32;
        let days = prorated.clamp(1, 15);
        (days * unit, 0)
    } else {
        (15 * unit, 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_full_day_excludes_weekends_and_holidays() {
        // 2026-12-24 (Thu) ~ 2026-12-28 (Mon), 12-25 is Christmas (Fri)
        let start = NaiveDate::from_ymd_opt(2026, 12, 24).unwrap();
        let end = NaiveDate::from_ymd_opt(2026, 12, 28).unwrap();
        let mut holidays = HashSet::new();
        holidays.insert("2026-12-25".to_string());

        let res = calculate_leave_duration(
            start,
            end,
            &[1, 2, 3, 4, 5],
            480,
            "FULL_DAY",
            480,
            true,
            &holidays,
            None,
        );

        // Thu(24) + Mon(28) = 2 work days -> 960 min
        assert_eq!(res.work_days_count, 2);
        assert_eq!(res.calculated_minutes, 960);
        assert_eq!(res.excluded_holiday_dates, vec!["2026-12-25".to_string()]);
    }

    #[test]
    fn test_half_day_on_workday_and_holiday() {
        let mut holidays = HashSet::new();
        holidays.insert("2026-12-25".to_string());

        // Workday Thu 12-24
        let res_ok = calculate_leave_duration(
            NaiveDate::from_ymd_opt(2026, 12, 24).unwrap(),
            NaiveDate::from_ymd_opt(2026, 12, 24).unwrap(),
            &[1, 2, 3, 4, 5],
            480,
            "HALF_DAY",
            240,
            true,
            &holidays,
            None,
        );
        assert_eq!(res_ok.work_days_count, 1);
        assert_eq!(res_ok.calculated_minutes, 240);

        // Holiday Fri 12-25
        let res_hol = calculate_leave_duration(
            NaiveDate::from_ymd_opt(2026, 12, 25).unwrap(),
            NaiveDate::from_ymd_opt(2026, 12, 25).unwrap(),
            &[1, 2, 3, 4, 5],
            480,
            "HALF_DAY",
            240,
            true,
            &holidays,
            None,
        );
        assert_eq!(res_hol.work_days_count, 0);
        assert_eq!(res_hol.calculated_minutes, 0);
    }

    #[test]
    fn test_unpaid_calendar_days_include_weekends_when_not_excluding() {
        let start = NaiveDate::from_ymd_opt(2026, 12, 25).unwrap();
        let end = NaiveDate::from_ymd_opt(2026, 12, 27).unwrap();
        let holidays = HashSet::new();

        let res = calculate_leave_duration(
            start,
            end,
            &[1, 2, 3, 4, 5],
            480,
            "FULL_DAY",
            480,
            false,
            &holidays,
            None,
        );
        assert_eq!(res.work_days_count, 3);
        assert_eq!(res.calculated_minutes, 1440);
    }

    #[test]
    fn test_compute_fiscal_period_and_annual_grants() {
        let (s, e) = compute_fiscal_period(2026, "01-01");
        assert_eq!(s, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap());
        assert_eq!(e, NaiveDate::from_ymd_opt(2026, 12, 31).unwrap());

        let (s2, e2) = compute_fiscal_period(2026, "04-01");
        assert_eq!(s2, NaiveDate::from_ymd_opt(2026, 4, 1).unwrap());
        assert_eq!(e2, NaiveDate::from_ymd_opt(2027, 3, 31).unwrap());

        // 3년 근속자 -> 16일 (7680분)
        let (base3, mon3) = compute_annual_grant_minutes(
            Some(NaiveDate::from_ymd_opt(2022, 6, 1).unwrap()),
            s,
            e,
            480,
            true,
        );
        assert_eq!(base3, 16 * 480);
        assert_eq!(mon3, 0);

        // 당해 연도 7월 입사자 -> 월차 5일
        let (base_new, mon_new) = compute_annual_grant_minutes(
            Some(NaiveDate::from_ymd_opt(2026, 7, 1).unwrap()),
            s,
            e,
            480,
            true,
        );
        assert_eq!(base_new, 0);
        assert_eq!(mon_new, 5 * 480);

        // 전년도 7월 입사자 (1년 미만 비례연차)
        let (base_pro, mon_pro) = compute_annual_grant_minutes(
            Some(NaiveDate::from_ymd_opt(2025, 7, 1).unwrap()),
            s,
            e,
            480,
            true,
        );
        assert!(base_pro >= 7 * 480 && base_pro <= 9 * 480);
        assert_eq!(mon_pro, 0);

        // 25년 이상 장기 근속자 -> 최대 25일 상한
        let (base_max, mon_max) = compute_annual_grant_minutes(
            Some(NaiveDate::from_ymd_opt(1998, 1, 1).unwrap()),
            s,
            e,
            480,
            true,
        );
        assert_eq!(base_max, 25 * 480);
        assert_eq!(mon_max, 0);

        // 미래 입사자 -> 0분
        let (base_fut, mon_fut) = compute_annual_grant_minutes(
            Some(NaiveDate::from_ymd_opt(2027, 2, 1).unwrap()),
            s,
            e,
            480,
            true,
        );
        assert_eq!(base_fut, 0);
        assert_eq!(mon_fut, 0);

        // 윤년 기산일(02-29) 처리
        let (leap_s, leap_e) = compute_fiscal_period(2024, "02-29");
        assert_eq!(leap_s, NaiveDate::from_ymd_opt(2024, 2, 29).unwrap());
        assert_eq!(leap_e, NaiveDate::from_ymd_opt(2025, 2, 27).unwrap());
    }

    #[test]
    fn test_under_one_year_monthly_clamping_and_fiscal_year() {
        let hire = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        // 1개월차: 2월 말일 보정 (2026-02-28)
        assert_eq!(
            under_one_year_month_seq_on_date(hire, NaiveDate::from_ymd_opt(2026, 2, 28).unwrap()),
            Some(1)
        );
        // 3개월차: 4월 말일 보정 (2026-04-30)
        assert_eq!(
            under_one_year_month_seq_on_date(hire, NaiveDate::from_ymd_opt(2026, 4, 30).unwrap()),
            Some(3)
        );
        // 11개월차: 2026-12-31
        assert_eq!(
            under_one_year_month_seq_on_date(hire, NaiveDate::from_ymd_opt(2026, 12, 31).unwrap()),
            Some(11)
        );
        // 만 1년(12개월차)은 월차 대상 아님
        assert_eq!(
            under_one_year_month_seq_on_date(hire, NaiveDate::from_ymd_opt(2027, 1, 31).unwrap()),
            None
        );

        // 윤년 말일 보정 (2024-01-31 -> 2024-02-29)
        let leap_hire = NaiveDate::from_ymd_opt(2024, 1, 31).unwrap();
        assert_eq!(
            under_one_year_month_seq_on_date(leap_hire, NaiveDate::from_ymd_opt(2024, 2, 29).unwrap()),
            Some(1)
        );

        // 회계연도 귀속 연도 계산 (04-01 기산)
        assert_eq!(
            compute_fiscal_year_for_date(NaiveDate::from_ymd_opt(2026, 3, 31).unwrap(), "04-01"),
            2025
        );
        assert_eq!(
            compute_fiscal_year_for_date(NaiveDate::from_ymd_opt(2026, 4, 1).unwrap(), "04-01"),
            2026
        );
    }
}
