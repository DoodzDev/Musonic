//! Jam (ADR-035): guests follow what an account plays, on a web page opened by a QR code, and
//! may add songs to its queue. No account, no app, and never any audio: the music only plays on
//! the host's device.
//!
//! One Jam per account, in memory: it ends when its host says so, after [`LASTS`], or when the
//! server restarts. The queue is the one of the device that plays (Musonic Connect): this module
//! holds none, it relays what guests add to that device.

use std::{
    collections::{HashMap, VecDeque},
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

/// A Jam forgotten by its host ends by itself.
const LASTS: Duration = Duration::from_secs(12 * 3600);
/// A guest whose page did not ask for news for this long has left (or its screen is off).
const HERE: Duration = Duration::from_secs(20);
const MAX_GUESTS: usize = 200;
/// Songs a guest may add, and all of them together, per [`WINDOW`].
const ADDS_PER_GUEST: usize = 10;
const ADDS_PER_JAM: usize = 100;
const WINDOW: Duration = Duration::from_secs(10 * 60);
/// Searches of all the guests together: each may ask the online catalog.
const SEARCHES: usize = 60;
const SEARCH_WINDOW: Duration = Duration::from_secs(10);
/// Who added what: enough for a long evening's queue.
const MAX_ADDED: usize = 300;
const LYRICS_KEPT: usize = 4;
const MAX_NAME: usize = 24;

/// An account's Jam, as its own devices see it.
#[derive(Debug, Clone, Serialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Jam {
    /// The last part of the guests' address, `/jam/{code}`: whoever has it is in.
    pub code: String,
    /// Guests may add songs; else they only look.
    pub can_add: bool,
    /// Guests whose page is open now.
    pub guests: Vec<JamGuest>,
}

#[derive(Debug, Clone, Serialize, TS, PartialEq)]
#[ts(export)]
pub struct JamGuest {
    /// None: did not give a name.
    pub name: Option<String>,
    /// Songs added.
    pub added: u32,
}

/// A guest's request.
#[derive(Debug, Default, Deserialize)]
pub struct Who {
    /// Drawn at random by the page, kept by the browser.
    #[serde(default)]
    pub guest: String,
    #[serde(default)]
    pub name: String,
}

/// Why a guest cannot add a song.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Refused {
    /// No such Jam, or it ended.
    Over,
    ViewOnly,
    /// Too many songs for now.
    Slow,
}

/// Things that happened lately, to limit how often they do.
#[derive(Default)]
struct Rate(VecDeque<Instant>);

impl Rate {
    fn full(&mut self, max: usize, window: Duration) -> bool {
        while self.0.front().is_some_and(|t| t.elapsed() > window) {
            self.0.pop_front();
        }
        self.0.len() >= max
    }

    fn add(&mut self) {
        self.0.push_back(Instant::now());
    }
}

struct Guest {
    name: Option<String>,
    seen: Instant,
    added: u32,
    adds: Rate,
}

struct Live {
    user: String,
    can_add: bool,
    since: Instant,
    guests: HashMap<String, Guest>,
    adds: Rate,
    searches: Rate,
    /// Songs added (id) and by whom, latest last.
    added: VecDeque<(String, Option<String>)>,
    /// Lyrics of the last songs (by id), sent by the devices: they are the ones that look for
    /// them. Several: an idle device's must not take the place of the one playing.
    lyrics: VecDeque<(String, Value)>,
}

impl Live {
    fn over(&self) -> bool {
        self.since.elapsed() > LASTS
    }

    fn view(&self, code: &str) -> Jam {
        let mut guests: Vec<_> = self
            .guests
            .values()
            .filter(|g| g.seen.elapsed() < HERE)
            .map(|g| JamGuest {
                name: g.name.clone(),
                added: g.added,
            })
            .collect();
        guests.sort_by(|a, b| b.added.cmp(&a.added).then(a.name.cmp(&b.name)));
        Jam {
            code: code.to_owned(),
            can_add: self.can_add,
            guests,
        }
    }
}

/// What a guest's page needs of its Jam.
pub struct Seen {
    pub user: String,
    pub can_add: bool,
    /// Song id → who added it.
    pub added: HashMap<String, Option<String>>,
    /// The songs whose lyrics can be asked.
    pub lyrics: Vec<String>,
}

/// The Jams going on, by code.
#[derive(Default)]
pub struct Jams(Mutex<HashMap<String, Live>>);

fn clean_name(name: &str) -> Option<String> {
    let name: String = name
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_NAME)
        .collect();
    let name = name.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

impl Jams {
    fn with<T>(&self, f: impl FnOnce(&mut HashMap<String, Live>) -> T) -> T {
        let mut jams = self.0.lock().unwrap_or_else(|e| e.into_inner());
        jams.retain(|_, j| !j.over());
        f(&mut jams)
    }

    /// `user` starts a Jam, or changes what the guests of the one going on may do.
    pub fn start(&self, user: &str, can_add: bool) -> Jam {
        self.with(|jams| {
            if let Some((code, jam)) = jams.iter_mut().find(|(_, j)| j.user == user) {
                jam.can_add = can_add;
                return jam.view(code);
            }
            // 122 random bits: cannot be guessed, and there is nothing else to protect it.
            let code = uuid::Uuid::new_v4().simple().to_string();
            let jam = Live {
                user: user.to_owned(),
                can_add,
                since: Instant::now(),
                guests: HashMap::new(),
                adds: Rate::default(),
                searches: Rate::default(),
                added: VecDeque::new(),
                lyrics: VecDeque::new(),
            };
            let view = jam.view(&code);
            jams.insert(code, jam);
            view
        })
    }

    pub fn of(&self, user: &str) -> Option<Jam> {
        self.with(|jams| {
            jams.iter()
                .find(|(_, j)| j.user == user)
                .map(|(code, j)| j.view(code))
        })
    }

    /// Whether there was one.
    pub fn stop(&self, user: &str) -> bool {
        self.with(|jams| {
            let before = jams.len();
            jams.retain(|_, j| j.user != user);
            jams.len() < before
        })
    }

    pub fn set_lyrics(&self, user: &str, track: String, lyrics: Value) {
        self.with(|jams| {
            if let Some(jam) = jams.values_mut().find(|j| j.user == user) {
                jam.lyrics.retain(|(id, _)| *id != track);
                jam.lyrics.push_back((track, lyrics));
                if jam.lyrics.len() > LYRICS_KEPT {
                    jam.lyrics.pop_front();
                }
            }
        });
    }

    pub fn lyrics(&self, code: &str, track: &str) -> Option<Value> {
        self.with(|jams| {
            let (_, lyrics) = jams.get(code)?.lyrics.iter().find(|(id, _)| id == track)?;
            Some(lyrics.clone())
        })
    }

    /// A guest's page asks for news: it is here. None: no such Jam, or it ended.
    pub fn visit(&self, code: &str, who: &Who) -> Option<Seen> {
        self.with(|jams| {
            let jam = jams.get_mut(code)?;
            jam.meet(who);
            Some(Seen {
                user: jam.user.clone(),
                can_add: jam.can_add,
                added: jam.added.iter().cloned().collect(),
                lyrics: jam.lyrics.iter().map(|(id, _)| id.clone()).collect(),
            })
        })
    }

    /// The host of a Jam whose guests may search now.
    pub fn search(&self, code: &str) -> Result<String, Refused> {
        self.with(|jams| {
            let jam = jams.get_mut(code).ok_or(Refused::Over)?;
            if !jam.can_add {
                return Err(Refused::ViewOnly);
            }
            if jam.searches.full(SEARCHES, SEARCH_WINDOW) {
                return Err(Refused::Slow);
            }
            jam.searches.add();
            Ok(jam.user.clone())
        })
    }

    /// A guest adds a song: counted against its limits. Returns the host and the guest's name.
    pub fn add(
        &self,
        code: &str,
        who: &Who,
        song: &str,
    ) -> Result<(String, Option<String>), Refused> {
        self.with(|jams| {
            let jam = jams.get_mut(code).ok_or(Refused::Over)?;
            if !jam.can_add {
                return Err(Refused::ViewOnly);
            }
            if jam.adds.full(ADDS_PER_JAM, WINDOW) {
                return Err(Refused::Slow);
            }
            let guest = jam.meet(who).ok_or(Refused::Slow)?;
            if guest.adds.full(ADDS_PER_GUEST, WINDOW) {
                return Err(Refused::Slow);
            }
            guest.adds.add();
            guest.added += 1;
            let name = guest.name.clone();
            jam.adds.add();
            jam.added.retain(|(id, _)| id != song);
            jam.added.push_back((song.to_owned(), name.clone()));
            if jam.added.len() > MAX_ADDED {
                jam.added.pop_front();
            }
            Ok((jam.user.clone(), name))
        })
    }
}

impl Live {
    /// The guest, seen now. None: nameless page, or too many guests.
    fn meet(&mut self, who: &Who) -> Option<&mut Guest> {
        if who.guest.is_empty() || who.guest.len() > 64 {
            return None;
        }
        if self.guests.len() >= MAX_GUESTS && !self.guests.contains_key(&who.guest) {
            // The ones gone make room.
            self.guests.retain(|_, g| g.seen.elapsed() < HERE);
            if self.guests.len() >= MAX_GUESTS {
                return None;
            }
        }
        let guest = self.guests.entry(who.guest.clone()).or_insert(Guest {
            name: None,
            seen: Instant::now(),
            added: 0,
            adds: Rate::default(),
        });
        guest.seen = Instant::now();
        guest.name = clean_name(&who.name);
        Some(guest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn who(guest: &str, name: &str) -> Who {
        Who {
            guest: guest.into(),
            name: name.into(),
        }
    }

    #[test]
    fn one_jam_per_account_until_its_host_ends_it() {
        let jams = Jams::default();
        assert!(jams.of("u1").is_none());
        let jam = jams.start("u1", true);
        assert_eq!(jam.code.len(), 32);
        let other = jams.start("u2", true);
        assert_ne!(jam.code, other.code);
        // Asked again: the same one, with what guests may do now.
        let same = jams.start("u1", false);
        assert_eq!((same.code.clone(), same.can_add), (jam.code.clone(), false));
        assert!(jams.stop("u1"));
        assert!(!jams.stop("u1"));
        assert!(jams.visit(&jam.code, &who("g", "")).is_none());
        assert!(jams.of("u2").is_some());
        // The next one has another address: past guests are not in.
        assert_ne!(jams.start("u1", true).code, jam.code);
    }

    #[test]
    fn guests_are_seen_with_a_safe_name() {
        let jams = Jams::default();
        let code = jams.start("u1", true).code;
        jams.visit(&code, &who("g1", " Léa\u{0} ")).unwrap();
        jams.visit(&code, &who("g2", "")).unwrap();
        jams.visit(&code, &who("", "nobody")).unwrap();
        jams.add(&code, &who("g1", &"x".repeat(99)), "s1").unwrap();
        let guests = jams.of("u1").unwrap().guests;
        assert_eq!(guests.len(), 2);
        assert_eq!(
            guests[0].name.as_deref(),
            Some("x".repeat(MAX_NAME).as_str())
        );
        assert_eq!((guests[0].added, guests[1].name.clone()), (1, None));
    }

    #[test]
    fn additions_are_limited_and_signed() {
        let jams = Jams::default();
        let code = jams.start("u1", false).code;
        let lea = who("g1", "Léa");
        assert_eq!(jams.add(&code, &lea, "s"), Err(Refused::ViewOnly));
        assert_eq!(jams.search(&code), Err(Refused::ViewOnly));
        assert_eq!(jams.add("nope", &lea, "s"), Err(Refused::Over));
        jams.start("u1", true);
        for i in 0..ADDS_PER_GUEST {
            let by = jams.add(&code, &lea, &format!("s{i}")).unwrap();
            assert_eq!(by, ("u1".to_owned(), Some("Léa".to_owned())));
        }
        assert_eq!(jams.add(&code, &lea, "more"), Err(Refused::Slow));
        assert!(jams.add(&code, &who("g2", ""), "s1").is_ok());
        let seen = jams.visit(&code, &lea).unwrap();
        assert_eq!(seen.added["s0"].as_deref(), Some("Léa"));
        assert_eq!(seen.added["s1"], None, "the last one who added it");
    }

    #[test]
    fn lyrics_are_those_of_the_last_songs() {
        let jams = Jams::default();
        jams.set_lyrics("u1", "s0".into(), Value::Null); // no Jam: nothing kept
        let code = jams.start("u1", true).code;
        assert!(jams.lyrics(&code, "s0").is_none());
        for i in 0..=LYRICS_KEPT {
            jams.set_lyrics("u1", format!("s{i}"), serde_json::json!({ "n": i }));
        }
        assert!(jams.lyrics(&code, "s0").is_none(), "the oldest made room");
        assert_eq!(jams.lyrics(&code, "s2").unwrap()["n"], 2);
        let seen = jams.visit(&code, &who("g", "")).unwrap();
        assert_eq!(seen.lyrics.len(), LYRICS_KEPT);
    }
}
