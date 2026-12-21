//! Personalised avatar of an account (ADR-039, issue #22): one or two letters, or a motif, on
//! one of six colours. The exact shades and pictograms live in the clients (`@musonic/core`);
//! the server only checks the names, so an older client simply keeps showing the initial.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The colours an avatar can take, by name.
pub const COLORS: [&str; 6] = ["orange", "blue", "green", "pink", "yellow", "grey"];
/// The pictograms of a `motif` avatar.
pub const MOTIFS: [&str; 5] = ["note", "vinyl", "headphones", "wave", "hat"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Avatar {
    /// `letter` (the letters) or `motif` (a pictogram).
    pub kind: String,
    /// One or two letters or digits, upper case; kept with a motif too, as its fallback.
    pub letter: String,
    /// One of [`COLORS`].
    pub color: String,
    /// One of [`MOTIFS`], with `kind = motif` only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub motif: Option<String>,
}

impl Avatar {
    /// The avatar as stored: letters trimmed and upper-cased, every value checked.
    pub fn checked(mut self) -> Result<Self, String> {
        self.letter = self.letter.trim().to_uppercase();
        let count = self.letter.chars().count();
        if !(1..=2).contains(&count) || !self.letter.chars().all(char::is_alphanumeric) {
            return Err("letter: one or two letters or digits".into());
        }
        if !COLORS.contains(&self.color.as_str()) {
            return Err(format!("color: one of {}", COLORS.join(", ")));
        }
        match self.kind.as_str() {
            "letter" => self.motif = None,
            "motif" => match &self.motif {
                Some(m) if MOTIFS.contains(&m.as_str()) => {}
                _ => return Err(format!("motif: one of {}", MOTIFS.join(", "))),
            },
            _ => return Err("kind: letter or motif".into()),
        }
        Ok(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn avatar(kind: &str, letter: &str, color: &str, motif: Option<&str>) -> Avatar {
        Avatar {
            kind: kind.into(),
            letter: letter.into(),
            color: color.into(),
            motif: motif.map(Into::into),
        }
    }

    #[test]
    fn letters_are_trimmed_and_upper_cased() {
        let a = avatar("letter", " dz ", "blue", Some("note"))
            .checked()
            .unwrap();
        assert_eq!((a.letter.as_str(), a.motif), ("DZ", None));
        assert_eq!(
            avatar("letter", "é", "grey", None)
                .checked()
                .unwrap()
                .letter,
            "É"
        );
    }

    #[test]
    fn refuses_what_the_clients_cannot_draw() {
        for bad in [
            avatar("letter", "", "orange", None),
            avatar("letter", "ABC", "orange", None),
            avatar("letter", "D!", "orange", None),
            avatar("letter", "D", "purple", None),
            avatar("motif", "D", "orange", None),
            avatar("motif", "D", "orange", Some("guitar")),
            avatar("photo", "D", "orange", None),
        ] {
            assert!(bad.clone().checked().is_err(), "{bad:?}");
        }
        assert!(avatar("motif", "D", "pink", Some("hat")).checked().is_ok());
    }
}
