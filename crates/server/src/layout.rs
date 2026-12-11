//! Where recordings and calibration frames go, and what the folders and files are called (ADR 0024).
//!
//! `<date>/<target>_<camera tag>_<setup tag>/` holds a day's recordings of one target with one camera on one optical setup;
//! `calibration/<camera tag>/darks|flats/` is a library reused across nights, with the settings in the file name. Tags are short,
//! ASCII, without spaces. Everything here is pure so that it can be tested without a camera.

use crate::calkey::CalKey;
use chrono::{DateTime, TimeZone};
use serde_json::{Map, Value};

/// The date (`2026-12-08`) and the time (`100901`) a new file or folder is named with, in the given zone: LOCAL time, no offset marker,
/// no `Z` (ADR 0031). Names from before that end in `Z` (UTC) and are never renamed. Metadata inside files stays UTC.
pub fn local_stamp<Tz: TimeZone>(now: &DateTime<Tz>) -> (String, String)
where
    Tz::Offset: std::fmt::Display,
{
    (now.format("%Y-%m-%d").to_string(), now.format("%H%M%S").to_string())
}

/// `local_stamp` for the system's timezone now.
pub fn local_stamp_now() -> (String, String) {
    local_stamp(&chrono::Local::now())
}

/// Like `local_stamp_now` with milliseconds in the time (`100901123`), for frame notes where several are saved in a second.
pub fn local_stamp_ms_now() -> (String, String) {
    let n = chrono::Local::now();
    (n.format("%Y-%m-%d").to_string(), n.format("%H%M%S%3f").to_string())
}

/// True when `dir` already holds `file`, or something that starts with it followed by `_` or `.` (its notes, bursts, extensions).
fn taken(dir: &std::path::Path, file: &str) -> bool {
    std::fs::read_dir(dir).map_or(false, |rd| {
        rd.flatten().any(|e| {
            let n = e.file_name();
            let n = n.to_string_lossy();
            n == file || (n.starts_with(file) && matches!(n.as_bytes().get(file.len()), Some(b'_') | Some(b'.')))
        })
    })
}

/// The time to name a file with so that nothing is overwritten: `time` itself, or, when the clock went back an hour (daylight saving
/// ends) and the same second comes round again, `time-2`, `time-3`, ... `file(t)` gives the file name for a candidate time.
pub fn free_time(dir: &std::path::Path, time: &str, file: impl Fn(&str) -> String) -> String {
    let mut t = time.to_string();
    for n in 2..100 {
        if !taken(dir, &file(&t)) { break; }
        t = format!("{time}-{n}");
    }
    t
}

/// ASCII letters and digits, other runs of characters become one `-`, no leading or trailing `-`, at most `max` characters.
pub fn slug(s: &str, max: usize) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in s.chars() {
        if c.is_ascii_alphanumeric() {
            if dash && !out.is_empty() {
                out.push('-');
            }
            dash = false;
            out.push(c);
        } else {
            dash = true;
        }
    }
    out.chars().take(max).collect::<String>().trim_end_matches('-').to_string()
}

/// A camera's short tag from its name: the maker's name is left out (`ZWO ASI533MC Pro` is `ASI533MC-Pro`).
pub fn camera_tag_base(name: &str) -> String {
    // a trailing "(...)" is the serial number some drivers append (`Apollo-M MINI (CAMP52B1611112109000)`): it does not belong in a folder
    // name that is copied between machines and shared
    let mut rest = name.trim();
    if let Some(i) = rest.rfind('(').filter(|i| rest.ends_with(')') && !rest[..*i].trim().is_empty()) { rest = rest[..i].trim_end(); }
    for maker in ["ZWO", "Player One", "PlayerOne", "QHY", "ToupTek", "Touptek", "Altair", "SVBony", "SVBONY"] {
        if rest.len() > maker.len() && rest[..maker.len()].eq_ignore_ascii_case(maker) {
            rest = rest[maker.len()..].trim_start();
            break;
        }
    }
    let t = slug(rest, 24);
    if t.is_empty() { "camera".into() } else { t }
}

/// The tag for `full` in `book` (full name to tag): the stored one, or a new one from `base`, with `-2`, `-3` when another name has it.
/// Returns the tag and whether the book changed.
pub fn assign(book: &mut Map<String, Value>, full: &str, base: &str) -> (String, bool) {
    if let Some(t) = book.get(full).and_then(|v| v.as_str()) {
        return (t.to_string(), false);
    }
    let taken = |t: &str| book.values().any(|v| v.as_str() == Some(t));
    let mut tag = base.to_string();
    let mut n = 2;
    while taken(&tag) {
        tag = format!("{base}-{n}");
        n += 1;
    }
    book.insert(full.to_string(), Value::String(tag.clone()));
    (tag, true)
}

/// `saturn_533MC_c11-barlow2x`: the target, the camera tag and, when an optical setup is named, its tag.
pub fn session_folder(target: &str, camera_tag: &str, setup_tag: Option<&str>) -> String {
    match setup_tag.filter(|s| !s.is_empty()) {
        Some(s) => format!("{target}_{camera_tag}_{s}"),
        None => format!("{target}_{camera_tag}"),
    }
}

/// A filter's tag in a file name: `Ha`, `OIII`, `Slot-3`, no spaces, at most 12 characters; `None` for a name with nothing usable in it.
pub fn filter_tag(name: &str) -> Option<String> {
    Some(slug(name, 12)).filter(|t| !t.is_empty())
}

/// A recording's file stem: `burst_100901_Ha_sun`: the kind, the local time, the filter when one was chosen, and the name typed.
pub fn recording_stem(kind: &str, time: &str, filter: Option<&str>, suffix: &str) -> String {
    match filter.and_then(filter_tag) {
        Some(f) => format!("{kind}_{time}_{f}{suffix}"),
        None => format!("{kind}_{time}{suffix}"),
    }
}

/// `10ms`, `800us`, `1p5s`: an exposure in a file name (no dots).
pub fn exposure_label(us: f64) -> String {
    let trim = |v: f64| format!("{:.1}", v).trim_end_matches('0').trim_end_matches('.').replace('.', "p");
    if us >= 1_000_000.0 {
        format!("{}s", trim(us / 1_000_000.0))
    } else if us >= 1000.0 {
        format!("{}ms", trim(us / 1000.0))
    } else {
        format!("{}us", trim(us))
    }
}

fn region_label(key: &CalKey, sensor: Option<(u32, u32)>) -> String {
    match key.roi {
        Some([_, _, w, h]) if sensor != Some((w, h)) => if w == h { format!("roi{w}") } else { format!("roi{w}x{h}") },
        _ => "full".into(),
    }
}

fn temp_label(t: f64) -> String {
    format!("{}{}C", if t < 0.0 { "m" } else { "p" }, t.abs().round() as i64)
}

/// The name of a master dark: `dark_g100_o30_10ms_16bit_full_m10C_20261128_155306`, the settings that decide whether it fits.
pub fn dark_name(key: &CalKey, sensor: Option<(u32, u32)>, date: &str, time: &str) -> String {
    let mut p = vec!["dark".to_string()];
    if let Some(g) = key.gain { p.push(format!("g{}", g.round() as i64)); }
    if let Some(o) = key.offset { p.push(format!("o{}", o.round() as i64)); }
    if let Some(e) = key.exposure_us { p.push(exposure_label(e)); }
    if let Some(b) = key.bit16 { p.push(if b { "16bit" } else { "8bit" }.into()); }
    p.push(region_label(key, sensor));
    if let Some(t) = key.temp_c { p.push(temp_label(t)); }
    p.push(date.replace('-', ""));
    p.push(time.into());
    p.join("_")
}

/// The name of a master flat: the optical setup instead of the exposure (a flat sets its own), `flat_c11-barlow2x_g100_o30_16bit_full_20261128_155306`.
pub fn flat_name(key: &CalKey, setup_tag: Option<&str>, sensor: Option<(u32, u32)>, date: &str, time: &str) -> String {
    let mut p = vec!["flat".to_string()];
    if let Some(s) = setup_tag.filter(|s| !s.is_empty()) { p.push(s.into()); }
    if let Some(f) = key.filter.as_deref().and_then(filter_tag) { p.push(f); }
    if let Some(g) = key.gain { p.push(format!("g{}", g.round() as i64)); }
    if let Some(o) = key.offset { p.push(format!("o{}", o.round() as i64)); }
    if let Some(b) = key.bit16 { p.push(if b { "16bit" } else { "8bit" }.into()); }
    p.push(region_label(key, sensor));
    p.push(date.replace('-', ""));
    p.push(time.into());
    p.join("_")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key() -> CalKey {
        CalKey { camera: "ZWO ASI533MC Pro".into(), roi: Some([1248, 1248, 512, 512]), exposure_us: Some(10278.0), gain: Some(100.0), offset: Some(30.0), bit16: Some(true), temp_c: Some(-10.2), setup: Some("C11 + Barlow 2x".into()), binning: Some(1), filter: None }
    }

    #[test]
    fn slugs_are_short_ascii_without_spaces() {
        assert_eq!(slug("C11 + Barlow 2x", 24), "C11-Barlow-2x");
        assert_eq!(slug("  Lunt / LS50  ", 24), "Lunt-LS50");
        assert_eq!(slug("Straße é", 24), "Stra-e");
        assert_eq!(slug("a-very-long-name-that-goes-on-and-on", 10), "a-very-lon");
        assert_eq!(slug("---", 10), "");
    }

    #[test]
    fn a_camera_tag_leaves_out_the_maker() {
        assert_eq!(camera_tag_base("ZWO ASI533MC Pro"), "ASI533MC-Pro");
        assert_eq!(camera_tag_base("Player One Apollo-M MINI"), "Apollo-M-MINI");
        assert_eq!(camera_tag_base("Simulator colour"), "Simulator-colour");
        assert_eq!(camera_tag_base("ZWO"), "ZWO");
        // the serial number a driver appends in brackets stays out of the folder name
        assert_eq!(camera_tag_base("Apollo-M MINI (CAMP52B1611112109000)"), "Apollo-M-MINI");
        assert_eq!(camera_tag_base("Player One Apollo-M MINI (CAMP52B1611112109000)"), "Apollo-M-MINI");
        assert_eq!(camera_tag_base("(odd)"), "odd");
        assert_eq!(camera_tag_base(""), "camera");
    }

    #[test]
    fn a_tag_that_is_taken_gets_a_number_and_is_stable() {
        let mut book = Map::new();
        assert_eq!(assign(&mut book, "C11 + Barlow", "C11-Barlow"), ("C11-Barlow".into(), true));
        assert_eq!(assign(&mut book, "C11 Barlow", "C11-Barlow"), ("C11-Barlow-2".into(), true));
        assert_eq!(assign(&mut book, "C11-Barlow!", "C11-Barlow"), ("C11-Barlow-3".into(), true));
        // asked again, each keeps its own
        assert_eq!(assign(&mut book, "C11 Barlow", "C11-Barlow"), ("C11-Barlow-2".into(), false));
        assert_eq!(assign(&mut book, "C11 + Barlow", "C11-Barlow"), ("C11-Barlow".into(), false));
    }

    #[test]
    fn the_session_folder_names_target_camera_and_setup() {
        assert_eq!(session_folder("saturn", "533MC", Some("c11-barlow2x")), "saturn_533MC_c11-barlow2x");
        assert_eq!(session_folder("sun_ha", "Apollo-M-MINI", None), "sun_ha_Apollo-M-MINI");
        assert_eq!(session_folder("moon", "533MC", Some("")), "moon_533MC");
    }

    #[test]
    fn exposures_have_no_dots_in_names() {
        assert_eq!(exposure_label(10278.0), "10p3ms");
        assert_eq!(exposure_label(10000.0), "10ms");
        assert_eq!(exposure_label(800.0), "800us");
        assert_eq!(exposure_label(1_500_000.0), "1p5s");
        assert_eq!(exposure_label(2_000_000.0), "2s");
    }

    #[test]
    fn a_dark_and_a_flat_carry_what_decides_whether_they_fit() {
        assert_eq!(dark_name(&key(), Some((3008, 3008)), "2026-11-28", "155306"), "dark_g100_o30_10p3ms_16bit_roi512_m10C_20261128_155306");
        let mut full = key();
        full.roi = Some([0, 0, 3008, 3008]);
        full.temp_c = Some(18.4);
        full.bit16 = Some(false);
        assert_eq!(dark_name(&full, Some((3008, 3008)), "2026-11-28", "155306"), "dark_g100_o30_10p3ms_8bit_full_p18C_20261128_155306");
        assert_eq!(flat_name(&key(), Some("c11-barlow2x"), Some((3008, 3008)), "2026-11-28", "155306"), "flat_c11-barlow2x_g100_o30_16bit_roi512_20261128_155306");
        assert_eq!(flat_name(&full, None, None, "2026-11-28", "155306"), "flat_g100_o30_8bit_roi3008_20261128_155306");
        // a flat is named for its filter, a dark is not (it is taken in the dark)
        let mut ha = key();
        ha.filter = Some("H alpha".into());
        assert_eq!(flat_name(&ha, Some("c11-barlow2x"), Some((3008, 3008)), "2026-11-28", "155306"), "flat_c11-barlow2x_H-alpha_g100_o30_16bit_roi512_20261128_155306");
        assert_eq!(dark_name(&ha, Some((3008, 3008)), "2026-11-28", "155306"), dark_name(&key(), Some((3008, 3008)), "2026-11-28", "155306"));
    }

    #[test]
    fn a_recording_carries_its_filter_when_one_was_chosen() {
        assert_eq!(recording_stem("burst", "100901", Some("Ha"), "_sun"), "burst_100901_Ha_sun");
        assert_eq!(recording_stem("seq", "100901", Some("Slot 3"), ""), "seq_100901_Slot-3");
        assert_eq!(recording_stem("seq", "100901", None, "_sun"), "seq_100901_sun");
        assert_eq!(recording_stem("seq", "100901", Some("  "), ""), "seq_100901");
        assert_eq!(filter_tag("Ha 7nm / 3.5"), Some("Ha-7nm-3-5".into()));
    }

    #[test]
    fn the_stamp_is_local_time_without_a_marker() {
        use chrono::{TimeZone, Utc};
        let t = Utc.with_ymd_and_hms(2026, 12, 8, 16, 9, 1).unwrap();
        // the owner's Pi: UTC-6, 10:09:01 local, the same calendar day
        assert_eq!(local_stamp(&t.with_timezone(&chrono_tz::America::Costa_Rica)), ("2026-12-08".into(), "100901".into()));
        // an evening session: 02:30 UTC is still the day before in Costa Rica, in one folder with the earlier part of the evening
        let late = Utc.with_ymd_and_hms(2026, 12, 9, 2, 30, 0).unwrap().with_timezone(&chrono_tz::America::Costa_Rica);
        assert_eq!(local_stamp(&late), ("2026-12-08".into(), "203000".into()));
        // UTC itself (a Pi with no timezone set): same digits, still no Z
        assert_eq!(local_stamp(&t), ("2026-12-08".into(), "160901".into()));
    }

    #[test]
    fn the_stamp_across_daylight_saving_changes() {
        use chrono::{TimeZone, Utc};
        let tz = chrono_tz::America::New_York;
        // clock goes forward 2026-03-08 02:00 -> 03:00: 06:59:59 UTC is 01:59:59, 07:00:00 UTC is 03:00:00
        assert_eq!(local_stamp(&Utc.with_ymd_and_hms(2026, 3, 8, 6, 59, 59).unwrap().with_timezone(&tz)).1, "015959");
        assert_eq!(local_stamp(&Utc.with_ymd_and_hms(2026, 3, 8, 7, 0, 0).unwrap().with_timezone(&tz)).1, "030000");
        // clock goes back 2026-11-01 02:00 -> 01:00: the hour 01:xx comes twice, an hour apart (05:30 UTC and 06:30 UTC)
        let a = local_stamp(&Utc.with_ymd_and_hms(2026, 11, 1, 5, 30, 0).unwrap().with_timezone(&tz));
        let b = local_stamp(&Utc.with_ymd_and_hms(2026, 11, 1, 6, 30, 0).unwrap().with_timezone(&tz));
        assert_eq!(a, b);
        assert_eq!(a, ("2026-11-01".into(), "013000".into()));
    }

    #[test]
    fn a_repeated_second_gets_a_suffix_instead_of_overwriting() {
        let dir = std::env::temp_dir().join(format!("rf-free-time-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = |t: &str| format!("burst_{t}_Sun");
        assert_eq!(free_time(&dir, "013000", file), "013000");
        std::fs::write(dir.join("burst_013000_Sun_b001.ser"), b"x").unwrap();
        assert_eq!(free_time(&dir, "013000", file), "013000-2");
        std::fs::write(dir.join("burst_013000-2_Sun.json"), b"x").unwrap();
        assert_eq!(free_time(&dir, "013000", file), "013000-3");
        // another second is free, and an old UTC name does not count as a collision
        std::fs::write(dir.join("burst_013001Z_Sun.ser"), b"x").unwrap();
        assert_eq!(free_time(&dir, "013001", file), "013001");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
