//! A period (a month, a year, all time) and its bounds in a time zone.

use std::fmt;

use jiff::{ToSpan, civil::Date, tz::TimeZone};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Period {
    Month { year: i16, month: i8 },
    Year(i16),
    All,
}

impl Period {
    /// `2026-12`, `2026` or `all`.
    pub fn parse(text: &str) -> Option<Self> {
        // A period ending past the last day jiff knows (9999) is refused, not read as all time.
        Self::read(text).filter(|p| *p == Self::All || p.days().is_some())
    }

    fn read(text: &str) -> Option<Self> {
        if text == "all" {
            return Some(Self::All);
        }
        let year = |y: &str| -> Option<i16> {
            (y.len() == 4 && y.bytes().all(|b| b.is_ascii_digit()))
                .then(|| y.parse().ok())
                .flatten()
                .filter(|y| *y >= 1970)
        };
        match text.split_once('-') {
            None => year(text).map(Self::Year),
            Some((y, m)) => {
                let month: i8 = (m.len() == 2 && m.bytes().all(|b| b.is_ascii_digit()))
                    .then(|| m.parse().ok())
                    .flatten()?;
                (1..=12)
                    .contains(&month)
                    .then_some(())
                    .and(year(y))
                    .map(|year| Self::Month { year, month })
            }
        }
    }

    /// First day and the day after the last one; `None` for all time.
    pub(crate) fn days(&self) -> Option<(Date, Date)> {
        let (first, length) = match *self {
            Self::Month { year, month } => (Date::new(year, month, 1).ok()?, 1.month()),
            Self::Year(year) => (Date::new(year, 1, 1).ok()?, 1.year()),
            Self::All => return None,
        };
        Some((first, first.checked_add(length).ok()?))
    }

    /// The month or year just before; `None` for all time and before 1970.
    pub fn previous(&self) -> Option<Self> {
        match *self {
            Self::Month { year, month: 1 } => (year > 1970).then(|| Self::Month {
                year: year - 1,
                month: 12,
            }),
            Self::Month { year, month } => Some(Self::Month {
                year,
                month: month - 1,
            }),
            Self::Year(year) => (year > 1970).then(|| Self::Year(year - 1)),
            Self::All => None,
        }
    }
}

impl fmt::Display for Period {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Month { year, month } => write!(f, "{year:04}-{month:02}"),
            Self::Year(year) => write!(f, "{year:04}"),
            Self::All => f.write_str("all"),
        }
    }
}

/// The zone named by the device, or UTC when it names none this server knows; with its name.
pub fn zone(name: Option<&str>) -> (TimeZone, String) {
    match name
        .filter(|n| !n.is_empty())
        .and_then(|n| TimeZone::get(n).ok().map(|tz| (tz, n)))
    {
        Some((tz, n)) => (tz, n.to_owned()),
        None => (TimeZone::UTC, "UTC".to_owned()),
    }
}

/// Seconds since 1970 (UTC); `to` excluded.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bounds {
    pub from: i64,
    pub to: i64,
    /// The period is not over yet: `to` is now.
    pub so_far: bool,
}

fn start_of(day: Date, tz: &TimeZone) -> i64 {
    day.to_zoned_datetime(tz.clone())
        .map(|z| z.timestamp().as_second())
        .unwrap_or_default()
}

pub fn bounds(period: &Period, tz: &TimeZone, now: i64) -> Bounds {
    let Some((first, after)) = period.days() else {
        return Bounds {
            from: 0,
            to: now,
            so_far: false,
        };
    };
    let (from, end) = (start_of(first, tz), start_of(after, tz));
    Bounds {
        from,
        to: end.min(now).max(from),
        so_far: now < end,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paris() -> TimeZone {
        zone(Some("Europe/Paris")).0
    }

    fn at(s: &str) -> i64 {
        s.parse::<jiff::Timestamp>().unwrap().as_second()
    }

    #[test]
    fn periods_are_read_from_their_text() {
        assert_eq!(
            Period::parse("2026-12"),
            Some(Period::Month {
                year: 2026,
                month: 12
            })
        );
        assert_eq!(Period::parse("2026"), Some(Period::Year(2026)));
        assert_eq!(Period::parse("all"), Some(Period::All));
        // 9999 and 9999-12 end past the last day jiff knows: refused, not read as all time.
        for bad in [
            "2026-13",
            "2026-0",
            "26",
            "",
            "2026-12-01",
            "abcd",
            "9999",
            "9999-12",
        ] {
            assert_eq!(Period::parse(bad), None, "{bad}");
        }
        assert_eq!(
            Period::Month {
                year: 2026,
                month: 3
            }
            .to_string(),
            "2026-03"
        );
    }

    #[test]
    fn month_bounds_follow_the_local_zone() {
        let p = Period::parse("2026-12").unwrap();
        let b = bounds(&p, &paris(), at("2027-02-01T00:00:00Z"));
        assert_eq!(b.from, at("2026-11-30T23:00:00Z"));
        assert_eq!(b.to, at("2026-12-31T23:00:00Z"));
        assert!(!b.so_far);
    }

    #[test]
    fn invalid_zone_falls_back_to_utc() {
        assert_eq!(zone(Some("Mars/Olympus")).1, "UTC");
        assert_eq!(zone(None).1, "UTC");
        assert_eq!(zone(Some("Europe/Paris")).1, "Europe/Paris");
    }

    #[test]
    fn year_so_far_until_the_end() {
        let y = Period::Year(2026);
        let b = bounds(&y, &paris(), at("2026-12-19T12:00:00Z"));
        assert!(b.so_far);
        assert_eq!(b.to, at("2026-12-19T12:00:00Z"));
        let b = bounds(&y, &paris(), at("2026-12-31T23:00:00Z"));
        assert!(!b.so_far, "midnight in Paris ends the year");
    }

    #[test]
    fn all_time_starts_at_the_beginning() {
        let b = bounds(&Period::All, &paris(), 1000);
        assert_eq!((b.from, b.to, b.so_far), (0, 1000, false));
    }
}
