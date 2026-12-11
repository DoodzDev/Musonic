//! Slows down password guessing: after too many failed sign-ins from one address for one
//! account, further attempts are refused for a while (even with the right password). An address
//! that tries many accounts is refused too, for every account.
//!
//! What counts is how many *different* wrong secrets were tried: an app that keeps retrying a
//! password changed since (it does so on its own, every few seconds) is not guessing, and must
//! not lock its user out once they type the new one.

use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::Mutex,
    time::{Duration, Instant},
};

/// Different wrong secrets for one account from one address.
const MAX_FAILURES: u32 = 10;
/// Different wrong (account, secret) pairs from one address, all accounts together.
const MAX_PER_ADDRESS: u32 = 30;
const WINDOW: Duration = Duration::from_secs(15 * 60);
/// Entries kept at most; past it the oldest go first.
const MAX_ENTRIES: usize = 10_000;

/// Wrong secrets tried (short fingerprints, never the secrets), since when.
type Failures = (HashSet<[u8; 8]>, Instant);

#[derive(Default)]
struct Table {
    map: HashMap<String, Failures>,
    /// Keys in the order their entry started, to drop the oldest without walking the map.
    order: VecDeque<(String, Instant)>,
}

#[derive(Default)]
pub struct AuthLimiter {
    failures: Mutex<Table>,
}

fn fingerprint(secret: &str) -> [u8; 8] {
    let hash = blake3::hash(secret.as_bytes());
    let mut out = [0; 8];
    out.copy_from_slice(&hash.as_bytes()[..8]);
    out
}

/// The account part of an address-wide entry (shown as "every account").
const ANY: &str = "";

fn key(addr: &str, username: &str) -> String {
    // Names are short; a key of megabytes would only fill the table (AUD-020 S4).
    let name: String = username.chars().take(128).collect();
    format!("{addr}\u{1f}{}", name.to_lowercase())
}

impl Table {
    /// Tried secrets of `key` still in the window (an expired entry is dropped).
    fn tried(&mut self, key: &str) -> usize {
        match self.map.get(key) {
            Some((tried, since)) if since.elapsed() < WINDOW => tried.len(),
            Some(_) => {
                self.map.remove(key);
                0
            }
            None => 0,
        }
    }

    fn add(&mut self, key: String, what: [u8; 8]) {
        let fresh = !matches!(self.map.get(&key), Some((_, since)) if since.elapsed() < WINDOW);
        if fresh {
            let now = Instant::now();
            self.map.insert(key.clone(), (HashSet::new(), now));
            self.order.push_back((key.clone(), now));
            // Each entry has its latest start in `order`: dropping from the front removes the
            // oldest entries, and skips starts that were replaced since.
            while self.order.len() > MAX_ENTRIES {
                let Some((old, started)) = self.order.pop_front() else {
                    break;
                };
                if self
                    .map
                    .get(&old)
                    .is_some_and(|(_, since)| *since == started)
                {
                    self.map.remove(&old);
                }
            }
        }
        if let Some((tried, _)) = self.map.get_mut(&key) {
            tried.insert(what);
        }
    }
}

impl AuthLimiter {
    fn table(&self) -> std::sync::MutexGuard<'_, Table> {
        self.failures.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// False while this address is locked out for this account, or for every account.
    pub fn allowed(&self, addr: &str, username: &str) -> bool {
        let mut t = self.table();
        t.tried(&key(addr, username)) < MAX_FAILURES as usize
            && t.tried(&key(addr, ANY)) < MAX_PER_ADDRESS as usize
    }

    /// `secret`: what was tried (password or token); the same one again does not count.
    pub fn failed(&self, addr: &str, username: &str, secret: &str) {
        let mut t = self.table();
        t.add(key(addr, username), fingerprint(secret));
        let pair = format!("{}\u{1f}{secret}", username.to_lowercase());
        t.add(key(addr, ANY), fingerprint(&pair));
    }

    /// The right password for this account: its own count starts again (not the address's, or
    /// signing in to one's own account would reset a sweep over the others).
    pub fn succeeded(&self, addr: &str, username: &str) {
        self.table().map.remove(&key(addr, username));
    }

    /// Addresses refused now, for one account or for every account (empty `username`), with
    /// how many different secrets they tried and until when (Unix seconds).
    pub fn blocked(&self) -> Vec<Blocked> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or_default();
        let t = self.table();
        let mut out: Vec<Blocked> = t
            .map
            .iter()
            .filter_map(|(key, (tried, since))| {
                let (addr, username) = key.split_once('\u{1f}')?;
                let max = if username == ANY {
                    MAX_PER_ADDRESS
                } else {
                    MAX_FAILURES
                };
                (since.elapsed() < WINDOW && tried.len() >= max as usize).then(|| Blocked {
                    addr: addr.to_owned(),
                    username: username.to_owned(),
                    tries: tried.len() as u32,
                    until: now + (WINDOW.saturating_sub(since.elapsed())).as_secs() as i64,
                })
            })
            .collect();
        out.sort_by_key(|b| std::cmp::Reverse(b.until));
        out
    }

    /// Lets this address try this account again (an empty `username`: every account).
    pub fn unblock(&self, addr: &str, username: &str) -> bool {
        self.table().map.remove(&key(addr, username)).is_some()
    }
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Blocked {
    pub addr: String,
    /// The account tried (lower case); empty when the address is refused for every account.
    pub username: String,
    pub tries: u32,
    #[ts(type = "number")]
    pub until: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locks_out_after_too_many_failures() {
        let l = AuthLimiter::default();
        for i in 0..MAX_FAILURES {
            assert!(l.allowed("1.2.3.4", "Doodz"));
            l.failed("1.2.3.4", "Doodz", &format!("guess {i}"));
        }
        assert!(!l.allowed("1.2.3.4", "doodz"), "same account, any case");
        assert!(l.allowed("5.6.7.8", "doodz"), "other address");
        assert!(l.allowed("1.2.3.4", "other"), "other account");
        let b = l.blocked();
        assert_eq!(
            (b.len(), b[0].addr.as_str(), b[0].username.as_str()),
            (1, "1.2.3.4", "doodz")
        );
        assert!(l.unblock("1.2.3.4", "DOODZ"));
        assert!(l.allowed("1.2.3.4", "doodz"));
        assert!(l.blocked().is_empty());
    }

    #[test]
    fn the_same_old_password_retried_does_not_lock_out() {
        let l = AuthLimiter::default();
        for _ in 0..100 {
            l.failed("1.2.3.4", "Doodz", "old password");
        }
        assert!(
            l.allowed("1.2.3.4", "Doodz"),
            "an app retrying is not guessing"
        );
    }

    #[test]
    fn an_address_trying_many_accounts_is_locked_for_all() {
        let l = AuthLimiter::default();
        for i in 0..MAX_PER_ADDRESS {
            assert!(l.allowed("1.2.3.4", &format!("user{i}")));
            l.failed("1.2.3.4", &format!("user{i}"), "password1");
        }
        assert!(!l.allowed("1.2.3.4", "someone-else"), "every account");
        assert!(!l.allowed("1.2.3.4", "user0"));
        assert!(l.allowed("5.6.7.8", "user0"), "other address");
        let b = l.blocked();
        assert_eq!(
            (
                b.len(),
                b[0].addr.as_str(),
                b[0].username.as_str(),
                b[0].tries
            ),
            (1, "1.2.3.4", "", MAX_PER_ADDRESS)
        );
        assert!(l.unblock("1.2.3.4", ""));
        assert!(l.allowed("1.2.3.4", "someone-else"));
    }

    #[test]
    fn the_same_wrong_secret_retried_never_locks_the_address() {
        let l = AuthLimiter::default();
        for _ in 0..100 {
            l.failed("1.2.3.4", "Doodz", "old password");
        }
        assert!(l.allowed("1.2.3.4", "another"));
        assert!(l.blocked().is_empty());
    }

    #[test]
    fn signing_in_does_not_reset_the_address_count() {
        let l = AuthLimiter::default();
        for i in 0..MAX_PER_ADDRESS {
            l.failed("1.2.3.4", &format!("user{i}"), "guess");
        }
        l.succeeded("1.2.3.4", "mine");
        assert!(!l.allowed("1.2.3.4", "mine"));
    }

    #[test]
    fn the_table_stays_bounded() {
        let l = AuthLimiter::default();
        for i in 0..(MAX_ENTRIES * 2) {
            l.failed(&format!("10.0.{}.{}", i / 256, i % 256), "doodz", "x");
        }
        let t = l.table();
        assert!(t.map.len() <= MAX_ENTRIES, "{}", t.map.len());
        assert!(t.order.len() <= MAX_ENTRIES);
    }
}
