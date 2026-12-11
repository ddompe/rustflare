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
    /// A flat: the exposure it was really taken at (the note's `details.exposure_us`). `key.exposure_us` of a flat is the imaging
    /// exposure that was restored after it, which is not what a flat dark must match.
    pub flat_exposure_us: Option<f64>,
    /// A dark taken for one flat (a flat dark): that flat's `.ser`, relative to the storage folder.
    pub flat_for: Option<String>,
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

/// The library file of `kind` that fits `want` best: no differences is `exact`; a dark that differs only in temperature is `temperature`
/// (applied); otherwise the fewest differences is `nearest` (not applied). Of equals,
/// the closest sensor temperature (darks), then the newest. A flat ignores the temperature (it does not depend on the sensor's
/// temperature): of the flats that fit, the newest wins.
pub fn choose(lib: &[LibFile], want: &CalKey, kind: Kind) -> Choice {
    let mut best: Option<(&LibFile, Vec<&'static str>)> = None;
    let rank = |f: &LibFile, d: &Vec<&'static str>| {
        let dt = if kind == Kind::Flat { 0 } else { ((f.key.temp_c.unwrap_or(0.0) - want.temp_c.unwrap_or(0.0)).abs() * 10.0) as i64 };
        // exposure, gain, offset, region and bit depth rank before the temperature: a dark that differs only in temperature beats one that
        // differs in anything else
        let hard = d.iter().filter(|x| **x != "temperature").count();
        (hard, d.len() - hard, dt, std::cmp::Reverse(f.written.clone()))
    };
    for f in lib.iter().filter(|f| f.kind == kind) {
        let d = differences(&f.key, want, kind);
        if best.as_ref().map_or(true, |(b, bd)| rank(f, &d) < rank(b, bd)) {
            best = Some((f, d));
        }
    }
    match best {
        None => Choice { file: None, quality: "none", differs: vec![], size: None },
        Some((f, d)) => {
            // a dark that differs ONLY in temperature is still applied (quality `temperature`): the sensor warms up during a session and
            // a dark a few degrees off is far better than none
            let quality = if d.is_empty() { "exact" } else if kind == Kind::Dark && d == ["temperature"] { "temperature" } else { "nearest" };
            Choice { file: Some(f.rel.clone()), quality, differs: d, size: Some(f.size) }
        }
    }
}

/// How far a flat dark's exposure may be from the flat's.
pub const FLAT_DARK_EXPOSURE_TOLERANCE: f64 = 0.03;

fn no_choice() -> Choice {
    Choice { file: None, quality: "none", differs: vec![], size: None }
}

/// The dark that belongs to `flat` (a library flat): taken at the flat's own exposure (within 3 percent; NOT the imaging exposure its key
/// carries), the same gain and offset, the nearest temperature, of equals the newest. A dark made for this very flat (`flat_for`) beats
/// one that only matches by settings. `exact` or `nearest` (differences named) or `none`.
pub fn choose_flat_dark(lib: &[LibFile], flat: &LibFile) -> Choice {
    let Some(used) = flat.flat_exposure_us else { return no_choice() };
    let mut want = flat.key.clone();
    want.exposure_us = Some(used);
    let mut best: Option<(&LibFile, Vec<&'static str>)> = None;
    let rank = |f: &LibFile, d: &Vec<&'static str>| {
        (d.len(), f.flat_for.as_deref() != Some(flat.rel.as_str()), ((f.key.temp_c.unwrap_or(0.0) - want.temp_c.unwrap_or(0.0)).abs() * 10.0) as i64, std::cmp::Reverse(f.written.clone()))
    };
    for f in lib.iter().filter(|f| f.kind == Kind::Dark && f.key.camera == flat.key.camera) {
        let mut d = differences(&f.key, &want, Kind::Dark);
        if let (Some(a), Some(b)) = (f.key.exposure_us, want.exposure_us) {
            if (a - b).abs() <= FLAT_DARK_EXPOSURE_TOLERANCE * a.abs().max(b.abs()) {
                d.retain(|x| *x != "exposure");
            }
        }
        if best.as_ref().map_or(true, |(b, bd)| rank(f, &d) < rank(b, bd)) {
            best = Some((f, d));
        }
    }
    match best {
        None => no_choice(),
        Some((f, d)) => Choice { file: Some(f.rel.clone()), quality: if d.is_empty() { "exact" } else { "nearest" }, differs: d, size: Some(f.size) },
    }
}

/// The flat dark for the library flat a `choose` picked: only an exact flat (the one that is applied) gets one.
pub fn flat_dark_of(lib: &[LibFile], flat: &Choice) -> Choice {
    match (&flat.file, flat.quality) {
        (Some(rel), "exact") => lib.iter().find(|f| &f.rel == rel).map_or_else(no_choice, |f| choose_flat_dark(lib, f)),
        _ => no_choice(),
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
            let (dark, flat, flat_dark) = match &r.key {
                Some(k) => {
                    let fc = choose(lib, k, Kind::Flat);
                    (choice_json(&choose(lib, k, Kind::Dark), folder), choice_json(&fc, folder), choice_json(&flat_dark_of(lib, &fc), folder))
                }
                None => {
                    let nothing = || json!({ "file": null, "match": "none", "differs": [], "size": null, "why": "the recording's note has no settings" });
                    (nothing(), nothing(), nothing())
                }
            };
            json!({
                "file": r.file, "order": i + 1, "start_utc": r.start_utc, "frames": r.frames, "profile": r.profile,
                "settings": r.key, "dark": dark, "flat": flat, "flat_dark": flat_dark,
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
        CalKey { camera: "ZWO ASI533MC Pro".into(), roi: Some([1248, 1248, 512, 512]), exposure_us: Some(8000.0), gain: Some(100.0), offset: Some(30.0), bit16: Some(true), temp_c: Some(18.0), setup: Some("c11-barlow2x".into()), binning: Some(1), filter: None }
    }
    fn lib(rel: &str, kind: Kind, key: CalKey, written: &str) -> LibFile {
        LibFile { rel: rel.into(), kind, key, size: 1000, written: written.into(), flat_exposure_us: None, flat_for: None }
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
    fn a_dark_with_only_the_temperature_off_beats_one_with_the_wrong_exposure_and_is_applied() {
        let mut taken = key();
        taken.temp_c = Some(33.4); // the sensor has since warmed past the tolerance
        let mut yesterday = key();
        yesterday.exposure_us = Some(6767.0);
        yesterday.temp_c = Some(36.5);
        let mut want = key();
        want.temp_c = Some(37.0);
        let l = vec![
            lib("calibration/533/darks/yesterday.ser", Kind::Dark, yesterday, "2026-12-08T15:00:00Z"),
            lib("calibration/533/darks/today.ser", Kind::Dark, taken, "2026-12-09T14:00:00Z"),
        ];
        let c = choose(&l, &want, Kind::Dark);
        assert_eq!(c.file.as_deref(), Some("calibration/533/darks/today.ser"));
        assert_eq!((c.quality, c.differs.clone()), ("temperature", vec!["temperature"]));
    }

    #[test]
    fn a_newer_flat_wins_even_when_an_older_one_is_nearer_in_temperature_but_darks_keep_the_temperature_rule() {
        let mut yesterday = key();
        yesterday.temp_c = Some(35.2);
        let mut today = key();
        today.temp_c = Some(31.7);
        let mut want = key();
        want.temp_c = Some(35.7);
        let l = vec![
            lib("calibration/533/flats/yesterday.ser", Kind::Flat, yesterday.clone(), "2026-12-08T16:00:00Z"),
            lib("calibration/533/flats/today.ser", Kind::Flat, today.clone(), "2026-12-09T16:00:00Z"),
        ];
        assert_eq!(choose(&l, &want, Kind::Flat).file.as_deref(), Some("calibration/533/flats/today.ser"));
        let l = vec![
            lib("calibration/533/darks/yesterday.ser", Kind::Dark, yesterday, "2026-12-08T16:00:00Z"),
            lib("calibration/533/darks/today.ser", Kind::Dark, today, "2026-12-09T16:00:00Z"),
        ];
        assert_eq!(choose(&l, &want, Kind::Dark).file.as_deref(), Some("calibration/533/darks/yesterday.ser"));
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

    fn flat_lib(rel: &str, used_us: f64, written: &str) -> LibFile {
        // the flat's key carries the RESTORED imaging exposure (8000 us); the flat itself was taken at `used_us`
        LibFile { flat_exposure_us: Some(used_us), ..lib(rel, Kind::Flat, key(), written) }
    }
    fn dark_at(rel: &str, exposure_us: f64, written: &str) -> LibFile {
        let mut k = key();
        k.exposure_us = Some(exposure_us);
        lib(rel, Kind::Dark, k, written)
    }

    #[test]
    fn a_flat_dark_matches_the_flats_own_exposure_and_not_the_restored_imaging_exposure() {
        let flat = flat_lib("calibration/533/flats/f.ser", 3_694_429.0, "2026-12-08T16:00:00Z");
        // only an imaging dark (8000 us, the exposure the flat's key carries): not a flat dark
        let l = vec![flat.clone(), dark_at("calibration/533/darks/img.ser", 8000.0, "2026-12-08T15:00:00Z")];
        let c = choose_flat_dark(&l, &flat);
        assert_eq!((c.quality, c.differs.clone()), ("nearest", vec!["exposure"]), "the imaging dark is not applied to the flat");
        // a dark at the flat's exposure, 2 percent off: exact
        let mut l = l;
        l.push(dark_at("calibration/533/darks/fd.ser", 3_694_429.0 * 1.02, "2026-12-08T16:10:00Z"));
        let c = choose_flat_dark(&l, &flat);
        assert_eq!((c.file.as_deref(), c.quality), (Some("calibration/533/darks/fd.ser"), "exact"));
        // 5 percent off is outside the tolerance
        let l = vec![flat.clone(), dark_at("calibration/533/darks/far.ser", 3_694_429.0 * 1.05, "2026-12-08T16:10:00Z")];
        assert_eq!(choose_flat_dark(&l, &flat).quality, "nearest");
        // a flat whose note has no real exposure has no flat dark
        let unknown = LibFile { flat_exposure_us: None, ..flat.clone() };
        assert_eq!(choose_flat_dark(&[unknown.clone(), dark_at("calibration/533/darks/fd.ser", 3_694_429.0, "x")], &unknown).quality, "none");
        assert_eq!(choose_flat_dark(&[flat.clone()], &flat).quality, "none");
    }

    #[test]
    fn the_flat_dark_needs_the_same_gain_and_offset_and_prefers_the_linked_one_then_the_nearest_temperature_then_the_newest() {
        let flat = flat_lib("calibration/533/flats/f.ser", 3_694_429.0, "2026-12-08T16:00:00Z");
        let mut other_offset = dark_at("calibration/533/darks/off.ser", 3_694_429.0, "2026-12-08T17:00:00Z");
        other_offset.key.offset = Some(12.0);
        assert_eq!(choose_flat_dark(&[flat.clone(), other_offset], &flat).differs, vec!["offset"]);
        let old = dark_at("calibration/533/darks/old.ser", 3_694_429.0, "2026-12-01T10:00:00Z");
        let new = dark_at("calibration/533/darks/new.ser", 3_694_429.0, "2026-12-07T10:00:00Z");
        assert_eq!(choose_flat_dark(&[flat.clone(), old.clone(), new.clone()], &flat).file.as_deref(), Some("calibration/533/darks/new.ser"));
        let mut warm = new.clone();
        warm.key.temp_c = Some(20.5); // newer but warmer, still within the tolerance
        assert_eq!(choose_flat_dark(&[flat.clone(), warm.clone(), old.clone()], &flat).file.as_deref(), Some("calibration/533/darks/old.ser"), "nearest temperature before newest");
        let linked = LibFile { flat_for: Some(flat.rel.clone()), ..old };
        assert_eq!(choose_flat_dark(&[flat.clone(), new, linked.clone()], &flat).file, Some(linked.rel.clone()));
        assert_eq!(choose_flat_dark(&[flat.clone(), warm, linked.clone()], &flat).file, Some(linked.rel), "the dark made for this flat wins");
    }

    #[test]
    fn a_flat_dark_is_also_an_ordinary_dark_when_its_settings_match_and_the_catalog_names_it_beside_the_flat() {
        let flat = flat_lib("calibration/533/flats/f.ser", 8000.0, "2026-12-08T16:00:00Z"); // a flat that happened to be taken at the imaging exposure
        let fd = LibFile { flat_for: Some(flat.rel.clone()), ..dark_at("calibration/533/darks/fd.ser", 8000.0, "2026-12-08T16:10:00Z") };
        let l = vec![flat, fd];
        assert_eq!(choose(&l, &key(), Kind::Dark).file.as_deref(), Some("calibration/533/darks/fd.ser"));
        let recs = vec![Recording { file: "seq.ser".into(), start_utc: None, frames: None, key: Some(key()), profile: None }];
        let c = build("2026-12-08/sun_533", None, None, None, &recs, &l);
        assert_eq!(c["recordings"][0]["flat_dark"]["file"], "../../calibration/533/darks/fd.ser");
        assert_eq!(c["recordings"][0]["flat_dark"]["match"], "exact");
        // no flat in the library: no flat dark
        let c = build("2026-12-08/sun_533", None, None, None, &recs, &l[1..]);
        assert_eq!(c["recordings"][0]["flat_dark"]["match"], "none");
    }
}
