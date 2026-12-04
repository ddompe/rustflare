//! `catalog.json` in every recording folder (ADR 0024): the recordings in order with the settings they were taken with, and for each
//! the library dark and flat that calibrate it. The catalog is rebuilt from the files and their notes, so writing it after a recording
//! and refreshing it later (when new darks or flats exist) are the same operation.

use crate::calkey::{differences, CalKey, Kind};
use serde_json::{json, Value};

/// A raw dark or flat in the calibration library.
#[derive(Clone, Debug)]
pub struct LibFile {
    /// Path relative to the storage folder.
    pub rel: String,
    pub kind: Kind,
    pub key: CalKey,
    pub size: u64,
    /// When the note was written (UTC, ISO 8601): of two equal matches the newer wins.
    pub written: String,
}

/// A recording in the folder, as read from its file and note.
#[derive(Clone, Debug)]
pub struct Recording {
    pub file: String,
    pub start_utc: Option<String>,
    pub frames: Option<u32>,
    pub key: Option<CalKey>,
    pub profile: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub file: Option<String>,
    /// `exact`, `nearest` (the fewest differences, named) or `none`.
    pub quality: &'static str,
    pub differs: Vec<&'static str>,
    pub size: Option<u64>,
}

/// The library file of `kind` that fits `want` best: no differences is `exact`; otherwise the fewest differences is `nearest`. Of equals,
/// the closest sensor temperature (darks), then the newest.
pub fn choose(lib: &[LibFile], want: &CalKey, kind: Kind) -> Choice {
    let mut best: Option<(&LibFile, Vec<&'static str>)> = None;
    let rank = |f: &LibFile, d: &Vec<&'static str>| (d.len(), ((f.key.temp_c.unwrap_or(0.0) - want.temp_c.unwrap_or(0.0)).abs() * 10.0) as i64, std::cmp::Reverse(f.written.clone()));
    for f in lib.iter().filter(|f| f.kind == kind) {
        let d = differences(&f.key, want, kind);
        if best.as_ref().map_or(true, |(b, bd)| rank(f, &d) < rank(b, bd)) {
            best = Some((f, d));
        }
    }
    match best {
        None => Choice { file: None, quality: "none", differs: vec![], size: None },
        Some((f, d)) => Choice { file: Some(f.rel.clone()), quality: if d.is_empty() { "exact" } else { "nearest" }, differs: d, size: Some(f.size) },
    }
}

/// `../../calibration/...`: the path to `target` (relative to the storage folder) from the folder `from` (also relative to it).
pub fn relative(from: &str, target: &str) -> String {
    let up = from.split('/').filter(|c| !c.is_empty()).count();
    format!("{}{}", "../".repeat(up), target)
}

fn choice_json(c: &Choice, folder: &str) -> Value {
    match &c.file {
        Some(f) => json!({ "file": relative(folder, f), "match": c.quality, "differs": c.differs, "size": c.size }),
        None => json!({ "file": null, "match": "none", "differs": [], "size": null }),
    }
}

/// The catalog of `folder` (relative to the storage folder), from its recordings and the library.
pub fn build(folder: &str, camera: Option<&str>, camera_tag: Option<&str>, setup: Option<&str>, recordings: &[Recording], lib: &[LibFile]) -> Value {
    let recs: Vec<Value> = recordings
        .iter()
        .enumerate()
        .map(|(i, r)| {
            let (dark, flat) = match &r.key {
                Some(k) => (choice_json(&choose(lib, k, Kind::Dark), folder), choice_json(&choose(lib, k, Kind::Flat), folder)),
                None => (json!({ "file": null, "match": "none", "differs": [], "size": null, "why": "the recording's note has no settings" }), json!({ "file": null, "match": "none", "differs": [], "size": null, "why": "the recording's note has no settings" })),
            };
            json!({
                "file": r.file, "order": i + 1, "start_utc": r.start_utc, "frames": r.frames, "profile": r.profile,
                "settings": r.key, "dark": dark, "flat": flat,
            })
        })
        .collect();
    json!({
        "version": 1,
        "camera": { "tag": camera_tag, "name": camera },
        "setup": setup,
        "recordings": recs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key() -> CalKey {
        CalKey { camera: "ZWO ASI533MC Pro".into(), roi: Some([1248, 1248, 512, 512]), exposure_us: Some(8000.0), gain: Some(100.0), offset: Some(30.0), bit16: Some(true), temp_c: Some(18.0), setup: Some("c11-barlow2x".into()), binning: Some(1) }
    }
    fn lib(rel: &str, kind: Kind, key: CalKey, written: &str) -> LibFile {
        LibFile { rel: rel.into(), kind, key, size: 1000, written: written.into() }
    }

    #[test]
    fn an_exact_dark_wins_and_of_two_the_newer_one() {
        let mut other = key();
        other.offset = Some(10.0);
        let l = vec![
            lib("calibration/533/darks/old.ser", Kind::Dark, key(), "2026-11-20T10:00:00Z"),
            lib("calibration/533/darks/new.ser", Kind::Dark, key(), "2026-11-27T10:00:00Z"),
            lib("calibration/533/darks/off.ser", Kind::Dark, other, "2026-11-28T10:00:00Z"),
        ];
        let c = choose(&l, &key(), Kind::Dark);
        assert_eq!((c.file.as_deref(), c.quality), (Some("calibration/533/darks/new.ser"), "exact"));
    }

    #[test]
    fn without_an_exact_one_the_nearest_says_what_differs_and_without_any_it_is_none() {
        let mut other = key();
        other.offset = Some(10.0);
        let l = vec![lib("calibration/533/darks/off.ser", Kind::Dark, other, "2026-11-28T10:00:00Z")];
        let c = choose(&l, &key(), Kind::Dark);
        assert_eq!((c.quality, c.differs.clone()), ("nearest", vec!["offset"]));
        assert_eq!(choose(&l, &key(), Kind::Flat).quality, "none");
        assert_eq!(choose(&[], &key(), Kind::Dark).file, None);
    }

    #[test]
    fn a_warm_dark_loses_to_a_dark_at_the_right_temperature_when_both_fit() {
        let mut warm = key();
        warm.temp_c = Some(20.5); // within the tolerance
        let l = vec![
            lib("calibration/533/darks/warm.ser", Kind::Dark, warm, "2026-11-28T10:00:00Z"),
            lib("calibration/533/darks/right.ser", Kind::Dark, key(), "2026-11-20T10:00:00Z"),
        ];
        assert_eq!(choose(&l, &key(), Kind::Dark).file.as_deref(), Some("calibration/533/darks/right.ser"));
    }

    #[test]
    fn paths_in_the_catalog_are_relative_to_its_folder() {
        assert_eq!(relative("2026-11-28/saturn_533_c11", "calibration/533/darks/d.ser"), "../../calibration/533/darks/d.ser");
        assert_eq!(relative("", "calibration/x.ser"), "calibration/x.ser");
    }

    #[test]
    fn the_catalog_lists_the_recordings_in_order_with_their_calibration() {
        let l = vec![lib("calibration/533/darks/d.ser", Kind::Dark, key(), "2026-11-27T10:00:00Z"), lib("calibration/533/flats/f.ser", Kind::Flat, key(), "2026-11-27T11:00:00Z")];
        let recs = vec![
            Recording { file: "seq_a.ser".into(), start_utc: Some("2026-11-28T04:12:33Z".into()), frames: Some(900), key: Some(key()), profile: Some("planet".into()) },
            Recording { file: "seq_b.ser".into(), start_utc: None, frames: None, key: None, profile: None },
        ];
        let c = build("2026-11-28/saturn_533_c11", Some("ZWO ASI533MC Pro"), Some("533"), Some("C11 + Barlow 2x"), &recs, &l);
        assert_eq!(c["version"], 1);
        assert_eq!(c["recordings"][0]["order"], 1);
        assert_eq!(c["recordings"][0]["dark"]["file"], "../../calibration/533/darks/d.ser");
        assert_eq!(c["recordings"][0]["dark"]["match"], "exact");
        assert_eq!(c["recordings"][0]["flat"]["match"], "exact");
        assert_eq!(c["recordings"][1]["dark"]["match"], "none");
        assert!(c["recordings"][1]["dark"]["why"].is_string());
    }
}
