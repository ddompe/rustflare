//! Master dark and flat frames, applied to every frame before it is judged or stacked. A library entry is read from its saved master
//! (`<stem>_master.fits`, 32-bit float: ADR 0033) when there is one, and otherwise built here from the raw recording (SER), as older
//! libraries and a library that keeps its frames have them. The recorder's 16-bit PNG pictures are previews and are never read.

use crate::ser::Ser;
use std::path::Path;
use std::sync::{Arc, OnceLock};

#[derive(Default, Clone)]
pub struct Calibration {
    pub width: usize,
    pub height: usize,
    pub dark: Option<Arc<Vec<f32>>>,
    /// Flat normalised to a mean of 1 (never below 0.1, so dust and dead pixels cannot blow the image up).
    pub flat: Option<Arc<Vec<f32>>>,
    /// 1 / flat, so calibrating a frame is a multiplication.
    pub inv_flat: Option<Arc<Vec<f32>>>,
    /// The flat had a dark taken off before it was normalised (a flat dark: taken at the flat's own exposure).
    pub flat_dark_applied: bool,
    /// 1 / flat for a mosaic (each of the four photosite positions of the 2x2 block normalised to its own mean), made the first time a
    /// colour recording needs it and shared by every clone (the recorder's catalog keeps one calibration for a whole folder of bursts).
    #[doc(hidden)]
    pub cfa_inv: Arc<OnceLock<Arc<Vec<f32>>>>,
    /// `inv_flat` is the mosaic one: `apply` multiplies by it (and `flat` is only there to say a flat is applied).
    #[doc(hidden)]
    pub inv_only: bool,
}

/// The mean image of a library entry: its saved master when there is one (`path` is the master FITS, or the raw recording whose master
/// sits beside it, or a raw recording that was deleted), otherwise the mean of the raw frames.
fn mean_of(path: &Path) -> Result<(usize, usize, Vec<f32>), String> {
    let is_master = path.extension().map_or(false, |e| e.eq_ignore_ascii_case("fits"));
    let master = if is_master { Some(path.to_path_buf()) } else { Some(crate::master::master_path(&crate::master::stem_of(path))).filter(|m| m.exists()) };
    if let Some(m) = master {
        match crate::master::read(&m) {
            Ok(m) if m.width * m.height > 0 => return Ok((m.width, m.height, m.data)),
            Ok(_) => {}
            Err(e) if is_master || !path.exists() => return Err(e),
            Err(_) => {} // a master that cannot be read: the frames are still there
        }
    }
    mean_of_ser(path)
}

/// The mean of all the frames of a raw SER recording, in float (no rounding, no intermediate file format).
pub fn mean_of_ser(path: &Path) -> Result<(usize, usize, Vec<f32>), String> {
    let ser = Ser::open(path).map_err(|e| e.to_string())?;
    let (w, h, n) = (ser.width, ser.height, ser.frames());
    if n == 0 {
        return Err(format!("{}: no frames", path.display()));
    }
    let mut sum = vec![0f64; w * h];
    for i in 0..n {
        for (s, v) in sum.iter_mut().zip(ser.read_frame(i).map_err(|e| e.to_string())?) {
            *s += v as f64;
        }
    }
    Ok((w, h, sum.into_iter().map(|v| (v / n as f64) as f32).collect()))
}

/// A flat normalised to a mean of 1 has no pixel below about 0.5 in a real optical train (vignetting, dust shadows). A pixel under
/// `FLAT_BAD_BELOW` is a defect of the flat, not of the light path: a hot pixel whose dark current was taken off twice, a dead one, or a
/// flat dark taken warmer than the flat. Dividing the light by it multiplies that pixel by 4 to 10 and one such pixel (419141 in a stack
/// whose disc is 46000, 2026-12-09) makes every tool that stretches to the maximum show the whole picture several times darker. The
/// pixel takes the median of its eight neighbours' flat instead, which keeps a dust speck's correction about right.
pub const FLAT_BAD_BELOW: f32 = 0.3;

pub fn repair_flat(w: usize, h: usize, f: &mut [f32]) {
    let bad: Vec<usize> = (0..f.len()).filter(|&i| !(f[i] >= FLAT_BAD_BELOW)).collect();
    if bad.is_empty() {
        return;
    }
    let src = f.to_vec();
    for i in &bad {
        let (x, y) = (i % w, i / w);
        let mut n: Vec<f32> = Vec::with_capacity(8);
        for dy in -1i64..=1 {
            for dx in -1i64..=1 {
                if (dx, dy) == (0, 0) {
                    continue;
                }
                let (xx, yy) = (x as i64 + dx, y as i64 + dy);
                if xx >= 0 && yy >= 0 && (xx as usize) < w && (yy as usize) < h {
                    let v = src[yy as usize * w + xx as usize];
                    if v >= FLAT_BAD_BELOW {
                        n.push(v);
                    }
                }
            }
        }
        n.sort_by(|a, b| a.total_cmp(b));
        f[*i] = if n.is_empty() { 1.0 } else { n[n.len() / 2] };
    }
}

impl Calibration {
    /// A flat from raw frames with the given master dark taken off first.
    pub fn load_with_dark(flat: &Path, dark: Arc<Vec<f32>>) -> Result<Calibration, String> {
        let (w, h, mut f) = mean_of(flat)?;
        if dark.len() != w * h {
            return Err("the dark and the flat differ in size".into());
        }
        for (v, d) in f.iter_mut().zip(dark.iter()) {
            *v = (*v - d).max(0.0);
        }
        let mean = f.iter().map(|&v| v as f64).sum::<f64>() / f.len() as f64;
        if mean <= 0.0 {
            return Err("the flat is black".into());
        }
        for v in &mut f {
            *v = (*v as f64 / mean) as f32;
        }
        repair_flat(w, h, &mut f);
        let inv_flat = Some(Arc::new(f.iter().map(|v| 1.0 / v).collect()));
        Ok(Calibration { width: w, height: h, dark: None, flat: Some(Arc::new(f)), inv_flat, flat_dark_applied: true, ..Default::default() })
    }

    /// `dark` and `flat` are raw recordings (SER) of dark frames (cap on) and of a flat field. The flat has the dark taken off
    /// (when a dark is given) before it is normalised to a mean of 1.
    pub fn load(dark: Option<&Path>, flat: Option<&Path>) -> Result<Calibration, String> {
        let mut c = Calibration::default();
        if let Some(p) = dark {
            let (w, h, d) = mean_of(p)?;
            (c.width, c.height, c.dark) = (w, h, Some(Arc::new(d)));
        }
        if let Some(p) = flat {
            let (w, h, mut f) = mean_of(p)?;
            if let Some(d) = &c.dark {
                if (c.width, c.height) != (w, h) {
                    return Err("the dark and the flat differ in size".into());
                }
                for (v, d) in f.iter_mut().zip(d.iter()) {
                    *v = (*v - d).max(0.0);
                }
                c.flat_dark_applied = true;
            }
            (c.width, c.height) = (w, h);
            let mean = f.iter().map(|&v| v as f64).sum::<f64>() / f.len() as f64;
            if mean <= 0.0 {
                return Err("the flat is black".into());
            }
            for v in &mut f {
                *v = (*v as f64 / mean) as f32;
            }
            repair_flat(w, h, &mut f);
            c.inv_flat = Some(Arc::new(f.iter().map(|v| 1.0 / v).collect()));
            c.flat = Some(Arc::new(f));
        }
        Ok(c)
    }

    /// The calibration for a colour (mosaic) recording. The dark is the same (it is a mosaic of the same pattern, subtracted pixel by pixel
    /// in the Bayer domain, before anything is debayered); the flat is divided out of the mosaic with each of the four photosite
    /// positions normalised to its own mean, so a flat never shifts the balance of red, green and blue. A mono calibration is
    /// returned as it is.
    pub fn for_mosaic(&self) -> Calibration {
        let mut c = self.clone();
        if let Some(flat) = self.flat.as_ref().filter(|f| f.len() == self.width * self.height && self.width % 2 == 0 && self.height % 2 == 0) {
            let inv = self.cfa_inv.get_or_init(|| Arc::new(crate::colour::cfa_inverse_flat(flat, self.width, self.height)));
            c.inv_flat = Some(inv.clone());
            c.inv_only = true;
        }
        c
    }

    /// Calibrate and bin a raw frame by `n` in one pass; for n = 2 (what ranking and alignment use) it is a vectorised kernel that
    /// never builds the full-size float frame.
    pub fn bin_calibrated(&self, raw: &[u16], w: usize, h: usize, n: usize) -> crate::image::Img {
        if n == 2 && w % 2 == 0 && h % 2 == 0 {
            let mut img = crate::image::Img::new(w / 2, h / 2);
            crate::simd::bin2_calibrated(raw, self.dark.as_ref().map(|d| &d[..]), self.inv_flat.as_ref().map(|f| &f[..]), w, h, &mut img.d);
            return img;
        }
        crate::image::bin(&self.apply(raw), w, h, n)
    }

    /// A raw frame to calibrated floats: (raw - dark) / flat.
    pub fn apply(&self, raw: &[u16]) -> Vec<f32> {
        let mut out: Vec<f32> = raw.iter().map(|&v| v as f32).collect();
        if let Some(d) = &self.dark {
            for (o, d) in out.iter_mut().zip(d.iter()) {
                *o = (*o - d).max(0.0);
            }
        }
        if self.inv_only {
            if let Some(f) = &self.inv_flat {
                for (o, f) in out.iter_mut().zip(f.iter()) {
                    *o *= f;
                }
            }
        } else if let Some(f) = &self.flat {
            for (o, f) in out.iter_mut().zip(f.iter()) {
                *o /= f;
            }
        }
        out
    }
}


/// What a recording was taken with, from the sidecar JSON next to it (`name.json`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Settings {
    pub exposure_us: Option<f64>,
    pub gain: Option<f64>,
}

impl Settings {
    pub fn from_sidecar(recording: &Path) -> Settings {
        let Ok(text) = std::fs::read_to_string(crate::master::note_path(recording)) else { return Settings::default() };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { return Settings::default() };
        let num = |a: &str, b: &str| v.get(a).and_then(|c| c.get(b)).and_then(|x| x.as_f64());
        Settings { exposure_us: num("controls", "exposure_us").or_else(|| num("details", "exposure_us")), gain: num("controls", "gain").or_else(|| num("details", "gain")) }
    }
}

/// Several master darks (one per exposure) and a flat, to pick the calibration that fits a recording.
#[derive(Default)]
pub struct CalSet {
    darks: Vec<(Settings, Arc<Vec<f32>>)>,
    pub flat: Option<Calibration>,
}

impl CalSet {
    /// `darks` are raw dark recordings (each with its sidecar for the exposure and gain), `flat` a raw flat recording.
    pub fn load(darks: &[std::path::PathBuf], flat: Option<&Path>) -> Result<CalSet, String> {
        let mut set = CalSet::default();
        for d in darks {
            let c = Calibration::load(Some(d), None)?;
            set.darks.push((Settings::from_sidecar(d), c.dark.unwrap()));
        }
        if let Some(f) = flat {
            let fs = Settings::from_sidecar(f);
            let dark_for_flat = set.darks.iter().find(|(s, _)| matches(*s, fs)).map(|(_, d)| d.clone());
            set.flat = Some(match dark_for_flat {
                Some(d) => Calibration::load_with_dark(f, d)?,
                None => Calibration::load(None, Some(f))?,
            });
        }
        Ok(set)
    }

    /// The calibration for a recording with these settings: the flat, and the dark taken at the same exposure and gain if there is one.
    /// The second value says what was left out and why.
    pub fn for_settings(&self, s: Settings) -> (Calibration, Vec<String>) {
        let mut c = self.flat.clone().unwrap_or_default();
        let mut notes = Vec::new();
        if !self.darks.is_empty() {
            match self.darks.iter().find(|(d, _)| matches(*d, s)) {
                Some((_, d)) => c.dark = Some(d.clone()),
                None => notes.push(format!("no dark matches {:?} us at gain {:?}: not applied", s.exposure_us.map(|e| e.round()), s.gain)),
            }
        }
        (c, notes)
    }
}

/// The same exposure (within 3 %) and gain, when both are known.
fn matches(dark: Settings, rec: Settings) -> bool {
    let near = |a: Option<f64>, b: Option<f64>, tol: f64| match (a, b) { (Some(a), Some(b)) => (a - b).abs() <= tol * a.abs().max(b.abs()).max(1e-9), _ => true };
    near(dark.exposure_us, rec.exposure_us, 0.03) && near(dark.gain, rec.gain, 0.0)
}

// ----------------------------------------------------------------------------------------------- the recorder's catalog

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

type DarkCache = Mutex<HashMap<PathBuf, Arc<Vec<f32>>>>;
type FlatCache = Mutex<HashMap<(PathBuf, Option<PathBuf>), Calibration>>;

fn dark_cache() -> &'static DarkCache {
    static C: OnceLock<DarkCache> = OnceLock::new();
    C.get_or_init(Default::default)
}
fn flat_cache() -> &'static FlatCache {
    static C: OnceLock<FlatCache> = OnceLock::new();
    C.get_or_init(Default::default)
}

/// What the recorder's `catalog.json` says about one recording: the library dark and flat that fit it exactly (paths), and one line for
/// each thing that was left out and why. A `nearest` match (something differs) is never applied: it is named in the notes.
#[derive(Debug, PartialEq)]
pub struct CatalogChoice {
    pub dark: Option<PathBuf>,
    pub flat: Option<PathBuf>,
    /// The dark taken at the flat's own exposure (a flat dark), taken off the flat before it is normalised.
    pub flat_dark: Option<PathBuf>,
    pub notes: Vec<String>,
}

/// Reads the entry of `recording_name` from a parsed catalog; `dir` is the catalog's folder (the paths in it are relative to it).
pub fn choice_from_catalog(catalog: &serde_json::Value, dir: &Path, recording_name: &str) -> Option<CatalogChoice> {
    let rec = catalog.get("recordings")?.as_array()?.iter().find(|r| r.get("file").and_then(|f| f.as_str()) == Some(recording_name))?;
    Some(choice_from_record(rec, dir, "catalog.json"))
}

/// The dark and flat named by one record (`{"dark": {"file","match","differs"}, "flat": {...}}`: a catalog entry, or what the recorder sends
/// with a burst handed over in memory); `dir` is what its paths are relative to, `from` names the source in the notes.
pub fn choice_from_record(rec: &serde_json::Value, dir: &Path, from: &str) -> CatalogChoice {
    let mut out = CatalogChoice { dark: None, flat: None, flat_dark: None, notes: Vec::new() };
    for kind in ["dark", "flat", "flat_dark"] {
        let e = &rec[kind];
        if kind == "flat_dark" && e.is_null() {
            continue; // a catalog from before flat darks
        }
        let file = e.get("file").and_then(|f| f.as_str());
        let how = e.get("match").and_then(|m| m.as_str()).unwrap_or("none");
        let label = file.map(|f| f.rsplit('/').next().unwrap_or(f).to_string()).unwrap_or_default();
        let path = match (file, how) {
            (Some(f), "exact") => {
                // a raw recording that was deleted after its master was saved is read from the master
                let p = crate::master::resolve(&dir.join(f)).unwrap_or_else(|| dir.join(f));
                if p.exists() {
                    out.notes.push(format!("{kind}: {label} (exact match, from {from})"));
                    Some(p)
                } else {
                    out.notes.push(format!("{kind}: {label} is named in {from} but is not there: not applied"));
                    None
                }
            }
            (Some(f), "temperature") if kind == "dark" => {
                // right exposure, gain and offset, taken at another sensor temperature: applied, and said in the note
                let p = dir.join(f);
                if p.exists() {
                    out.notes.push(format!("{kind}: {label} (differs in temperature only: applied, from {from})"));
                    Some(p)
                } else {
                    out.notes.push(format!("{kind}: {label} is named in {from} but is not there: not applied"));
                    None
                }
            }
            (Some(_), "nearest") => {
                let differs = e.get("differs").and_then(|d| d.as_array()).map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", ")).unwrap_or_default();
                out.notes.push(format!("{kind}: {label} is only a nearest match (differs: {differs}): not applied"));
                None
            }
            _ if kind == "flat_dark" => {
                out.notes.push("flat_dark: none (the flat carries its own dark current)".to_string());
                None
            }
            _ => {
                out.notes.push(format!("{kind}: none in the library fits these settings: not applied"));
                None
            }
        };
        match kind { "dark" => out.dark = path, "flat" => out.flat = path, _ => out.flat_dark = path }
    }
    out
}

impl CalSet {
    /// The calibration a catalog chose for a recording with `settings`: the exact dark and flat of the library, each read once and kept
    /// (a folder of bursts names the same files for every one of them). The dark applies to this recording whatever its exposure and gain
    /// say: the catalog already compared everything that matters.
    pub fn from_catalog(choice: &CatalogChoice, settings: Settings) -> Result<CalSet, String> {
        let mut set = CalSet::default();
        if let Some(d) = &choice.dark {
            let cached = dark_cache().lock().unwrap().get(d).cloned();
            let arc = match cached {
                Some(a) => a,
                None => {
                    let a = Calibration::load(Some(d), None)?.dark.ok_or("the dark has no frames")?;
                    dark_cache().lock().unwrap().insert(d.clone(), a.clone());
                    a
                }
            };
            set.darks.push((settings, arc));
        }
        if let Some(f) = &choice.flat {
            // the flat dark of this flat, when the catalog names one; the cache is keyed by both files
            let key = (f.clone(), choice.flat_dark.clone());
            let cached = flat_cache().lock().unwrap().get(&key).cloned();
            set.flat = Some(match cached {
                Some(c) => c,
                None => {
                    let c = match &choice.flat_dark {
                        Some(fd) => {
                            let dark = Calibration::load(Some(fd), None)?.dark.ok_or("the flat dark has no frames")?;
                            Calibration::load_with_dark(f, dark)?
                        }
                        None => Calibration::load(None, Some(f))?,
                    };
                    flat_cache().lock().unwrap().insert(key, c.clone());
                    c
                }
            });
        }
        Ok(set)
    }
}

/// The catalog choice for `src` from the `catalog.json` in its folder, when there is one that lists it.
pub fn catalog_choice(src: &Path) -> Option<CatalogChoice> {
    let dir = src.parent()?;
    let text = std::fs::read_to_string(dir.join("catalog.json")).ok()?;
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    choice_from_catalog(&v, dir, &src.file_name()?.to_string_lossy())
}

#[cfg(test)]
mod record_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_burst_handed_over_in_memory_gets_the_dark_and_flat_the_recorder_names() {
        let dir = std::env::temp_dir().join(format!("rf-calrec-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("calibration/cam/darks")).unwrap();
        std::fs::write(dir.join("calibration/cam/darks/d.ser"), b"x").unwrap();
        let rec = json!({
            "dark": { "file": "calibration/cam/darks/d.ser", "match": "exact", "differs": [] },
            "flat": { "file": "calibration/cam/flats/f.ser", "match": "nearest", "differs": ["gain"] },
        });
        let c = choice_from_record(&rec, &dir, "the recorder");
        assert_eq!(c.dark, Some(dir.join("calibration/cam/darks/d.ser")));
        assert_eq!(c.flat, None, "a nearest match is never applied");
        assert!(c.notes.iter().any(|n| n.contains("d.ser (exact match, from the recorder)")), "{:?}", c.notes);
        assert!(c.notes.iter().any(|n| n.contains("only a nearest match (differs: gain)")), "{:?}", c.notes);
        // a dark that differs only in temperature is applied and says so; a flat with that match word is not
        let warm = choice_from_record(&json!({ "dark": { "file": "calibration/cam/darks/d.ser", "match": "temperature", "differs": ["temperature"] }, "flat": { "file": "calibration/cam/flats/f.ser", "match": "temperature" } }), &dir, "the recorder");
        assert_eq!(warm.dark, Some(dir.join("calibration/cam/darks/d.ser")));
        assert_eq!(warm.flat, None);
        assert!(warm.notes.iter().any(|n| n.contains("differs in temperature only: applied")), "{:?}", warm.notes);
        // named but gone, and nothing in the library: each says so
        let gone = choice_from_record(&json!({ "dark": { "file": "calibration/cam/darks/gone.ser", "match": "exact" }, "flat": { "file": null, "match": "none" } }), &dir, "the recorder");
        assert_eq!((gone.dark, gone.flat), (None, None));
        assert!(gone.notes.iter().any(|n| n.contains("is named in the recorder but is not there")), "{:?}", gone.notes);
        assert!(gone.notes.iter().any(|n| n.contains("none in the library fits")), "{:?}", gone.notes);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_flat_dark_of_a_record_is_applied_only_when_exact_and_an_older_catalog_without_one_is_fine() {
        let dir = std::env::temp_dir().join(format!("rf-calrec-fd-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("calibration/cam/darks")).unwrap();
        std::fs::write(dir.join("calibration/cam/darks/fd.ser"), b"x").unwrap();
        let none = json!({ "file": null, "match": "none" });
        let exact = choice_from_record(&json!({ "dark": none, "flat": none, "flat_dark": { "file": "calibration/cam/darks/fd.ser", "match": "exact", "differs": [] } }), &dir, "the recorder");
        assert_eq!(exact.flat_dark, Some(dir.join("calibration/cam/darks/fd.ser")));
        let near = choice_from_record(&json!({ "dark": none, "flat": none, "flat_dark": { "file": "calibration/cam/darks/fd.ser", "match": "nearest", "differs": ["exposure"] } }), &dir, "the recorder");
        assert_eq!(near.flat_dark, None);
        assert!(near.notes.iter().any(|n| n.contains("flat_dark") && n.contains("nearest")), "{:?}", near.notes);
        let old = choice_from_record(&json!({ "dark": none, "flat": none }), &dir, "catalog.json");
        assert_eq!(old.flat_dark, None);
        assert!(!old.notes.iter().any(|n| n.contains("flat_dark")), "{:?}", old.notes);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod flat_repair_tests {
    use super::*;

    #[test]
    fn a_defective_flat_pixel_takes_its_neighbours_not_a_tenfold_gain() {
        let (w, h) = (8, 6);
        let mut f = vec![1.0f32; w * h];
        f[3 * w + 4] = 0.0; // a pixel whose flat is nothing (a hot pixel taken off twice)
        f[3 * w + 5] = 0.05;
        f[0] = 0.28; // a corner pixel just under the limit
        // a real dust shadow and the vignetting stay as they are
        f[w + 2] = 0.6;
        f[5 * w + 7] = 0.5;
        repair_flat(w, h, &mut f);
        assert!(f[3 * w + 4] > 0.9 && f[3 * w + 5] > 0.9, "{} {}", f[3 * w + 4], f[3 * w + 5]);
        assert!(f[0] > 0.9);
        assert_eq!((f[w + 2], f[5 * w + 7]), (0.6, 0.5));
        // a light pixel of 40000 is no longer multiplied to hundreds of thousands
        assert!(40000.0 / f[3 * w + 4] < 45000.0);
    }

    #[test]
    fn a_flat_with_nothing_bad_is_left_alone_and_a_wholly_bad_neighbourhood_is_not_amplified() {
        let mut f = vec![0.8f32, 1.0, 1.2, 0.9];
        let g = f.clone();
        repair_flat(2, 2, &mut f);
        assert_eq!(f, g);
        let mut z = vec![0.0f32; 4];
        repair_flat(2, 2, &mut z);
        assert!(z.iter().all(|&v| v == 1.0), "{z:?}");
    }
}
