//! Plate solving: where does the picture say the telescope points? The program is astrometry.net's `solve-field` (BSD licensed, in Debian and
//! Ubuntu as the package `astrometry.net`), with index files that `solverdata.rs` downloads. This module writes a frame as FITS, runs
//! `solve-field` with the mount's position as the hint, and reads the answer. The solver works in J2000; the mount and the ephemerides in the
//! equinox of date, so the precession lives here too.
//!
//! Nothing here touches the mount or the camera: the engine decides when to solve and what to do with the answer.

use rustflare_core::{Frame, PixelFormat};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// What a solve gives back: the centre of the picture, in J2000.
#[derive(Clone, Debug, PartialEq)]
pub struct Solution {
    pub ra_j2000_hours: f64,
    pub dec_j2000_deg: f64,
    /// Arcseconds per pixel of the solved image, the solver's own measurement.
    pub scale_arcsec_px: Option<f64>,
    /// The image's twist: degrees east of north that "up" points.
    pub rotation_deg: Option<f64>,
    /// How many stars the solver found in the picture.
    pub stars: Option<u32>,
    /// The index file that solved it (names the scale).
    pub index: Option<String>,
    /// The solver's own world coordinate system for the picture it was given (its pixels), when it wrote one.
    pub wcs: Option<Wcs>,
}

/// A tangent-plane WCS as the solver writes it: reference sky position (degrees, J2000), reference pixel (FITS numbering), CD matrix (degrees per
/// pixel) and the size of the picture it belongs to.
#[derive(Clone, Debug, PartialEq)]
pub struct Wcs {
    pub crval: (f64, f64),
    pub crpix: (f64, f64),
    pub cd: [f64; 4],
    pub width: f64,
    pub height: f64,
}

/// Reads the cards of the `.wcs` file the solver writes (a FITS header: 80-character cards).
pub fn parse_wcs(bytes: &[u8]) -> Option<Wcs> {
    let text = String::from_utf8_lossy(bytes);
    let mut v = std::collections::HashMap::new();
    for card in text.as_bytes().chunks(80) {
        let c = String::from_utf8_lossy(card);
        if c.starts_with("END") { break; }
        if c.len() > 10 && &c[8..10] == "= " {
            let val = c[10..].split('/').next().unwrap_or("").trim().to_string();
            if let Ok(n) = val.parse::<f64>() { v.insert(c[..8].trim().to_string(), n); }
        }
    }
    let g = |k: &str| v.get(k).copied();
    Some(Wcs { crval: (g("CRVAL1")?, g("CRVAL2")?), crpix: (g("CRPIX1")?, g("CRPIX2")?), cd: [g("CD1_1")?, g("CD1_2")?, g("CD2_1")?, g("CD2_2")?], width: g("IMAGEW")?, height: g("IMAGEH")? })
}

/// The `solve-field` program on this computer.
pub fn find_solver(configured: Option<&str>) -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = Vec::new();
    if let Some(p) = configured.filter(|p| !p.is_empty()) { c.push(PathBuf::from(p)); }
    for d in std::env::var("PATH").unwrap_or_default().split(':').filter(|d| !d.is_empty()) { c.push(Path::new(d).join("solve-field")); }
    for p in ["/usr/bin/solve-field", "/usr/local/astrometry/bin/solve-field", "/usr/local/bin/solve-field"] { c.push(PathBuf::from(p)); }
    c.into_iter().find(|p| p.is_file())
}

// ---- precession (IAU 1976, Meeus chapter 21) ----

fn julian_centuries_from_j2000(unix_secs: f64) -> f64 {
    ((unix_secs / 86400.0 + 2440587.5) - 2451545.0) / 36525.0
}

fn precession_matrix(t: f64) -> [[f64; 3]; 3] {
    let a = std::f64::consts::PI / (180.0 * 3600.0);
    let zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t * t * t) * a;
    let z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t * t * t) * a;
    let theta = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t * t * t) * a;
    let (cz, sz, cx, sx, ct, st) = (z.cos(), z.sin(), zeta.cos(), zeta.sin(), theta.cos(), theta.sin());
    [
        [cx * ct * cz - sx * sz, -sx * ct * cz - cx * sz, -st * cz],
        [cx * ct * sz + sx * cz, -sx * ct * sz + cx * cz, -st * sz],
        [cx * st, -sx * st, ct],
    ]
}

fn to_vec(ra_h: f64, dec: f64) -> [f64; 3] {
    let (a, d) = ((ra_h * 15.0).to_radians(), dec.to_radians());
    [d.cos() * a.cos(), d.cos() * a.sin(), d.sin()]
}

fn from_vec(v: [f64; 3]) -> (f64, f64) {
    let ra = v[1].atan2(v[0]).to_degrees().rem_euclid(360.0) / 15.0;
    (ra, v[2].clamp(-1.0, 1.0).asin().to_degrees())
}

/// J2000 coordinates (RA hours, Dec degrees) to the equinox of date at `unix_secs`.
pub fn j2000_to_date(ra_h: f64, dec: f64, unix_secs: f64) -> (f64, f64) {
    let m = precession_matrix(julian_centuries_from_j2000(unix_secs));
    let v = to_vec(ra_h, dec);
    from_vec([0, 1, 2].map(|i| m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]))
}

/// The equinox of date at `unix_secs` back to J2000.
pub fn date_to_j2000(ra_h: f64, dec: f64, unix_secs: f64) -> (f64, f64) {
    let m = precession_matrix(julian_centuries_from_j2000(unix_secs));
    let v = to_vec(ra_h, dec);
    from_vec([0, 1, 2].map(|i| m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]))
}

// ---- the picture ----

/// What the solver is given: a one-shot-colour mosaic is added up in 2x2 blocks (a monochrome picture of half the size, with the colours
/// averaged out: stars are the same in every colour and four pixels together are four times the signal); a monochrome frame goes as it is.
pub fn mono_for_solving(f: &Frame) -> Frame {
    if f.bayer.is_none() || f.width < 2 || f.height < 2 {
        return Frame { width: f.width, height: f.height, format: f.format, data: f.data.clone(), captured_at: f.captured_at, bayer: None };
    }
    let (w, h) = ((f.width / 2) as usize, (f.height / 2) as usize);
    let (full, bpp, fw) = (f.format.full_scale() as u32, f.format.bytes_per_pixel(), f.width as usize);
    let px = |x: usize, y: usize| -> u32 { let i = (y * fw + x) * bpp; if bpp == 2 { u16::from_le_bytes([f.data[i], f.data[i + 1]]) as u32 } else { f.data[i] as u32 } };
    let mut out = Vec::with_capacity(w * h * 2);
    for y in 0..h {
        for x in 0..w {
            // the sum of four, scaled back to the full range of a 16-bit picture
            let sum = px(2 * x, 2 * y) + px(2 * x + 1, 2 * y) + px(2 * x, 2 * y + 1) + px(2 * x + 1, 2 * y + 1);
            let v = (sum as f64 / (4.0 * full as f64) * 65535.0).round().clamp(0.0, 65535.0) as u16;
            out.extend_from_slice(&v.to_le_bytes());
        }
    }
    Frame { width: w as u32, height: h as u32, format: PixelFormat::Mono16, data: out, captured_at: f.captured_at, bayer: None }
}

// ---- the answer ----

fn after<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    text.lines().find_map(|l| l.trim().strip_prefix(key))
}

/// Reads what `solve-field` prints: `Field center: (RA,Dec) = (190.000219, 10.000075) deg.`, `Field rotation angle: up is -179.93 degrees E of N`,
/// `simplexy: found 18 sources.`, `Field 1: solved with index index-4204-27.fits.`
pub fn parse_output(text: &str) -> Result<Solution, String> {
    let centre = after(text, "Field center: (RA,Dec) = (");
    let Some(centre) = centre else {
        let found = after(text, "simplexy: found ").and_then(|t| t.split_whitespace().next()).and_then(|n| n.parse::<u32>().ok());
        return Err(match found {
            Some(n) if n < 6 => format!("only {n} stars were found in the picture: lengthen the exposure, raise the gain or point at a richer part of the sky"),
            Some(n) => format!("the {n} stars found did not match the star catalogue: check the focal length (the scale), the mount's position and that the index files for this field size are installed"),
            None => "the solver found no stars in the picture".into(),
        });
    };
    let mut it = centre.split(')').next().unwrap_or("").split(',').map(|v| v.trim().parse::<f64>());
    let (Some(Ok(ra)), Some(Ok(dec))) = (it.next(), it.next()) else { return Err("the solver's answer could not be read".into()) };
    let rotation = after(text, "Field rotation angle: up is ").and_then(|t| t.split_whitespace().next()).and_then(|n| n.parse::<f64>().ok());
    let stars = after(text, "simplexy: found ").and_then(|t| t.split_whitespace().next()).and_then(|n| n.parse::<u32>().ok());
    let index = after(text, "Field 1: solved with index ").map(|t| t.trim_end_matches('.').to_string());
    let scale = text.lines().find_map(|l| l.split("pixel scale ").nth(1)).and_then(|t| t.split_whitespace().next()).and_then(|n| n.parse::<f64>().ok());
    Ok(Solution { ra_j2000_hours: ra / 15.0, dec_j2000_deg: dec, scale_arcsec_px: scale, rotation_deg: rotation, stars, index, wcs: None })
}

/// What to give the solver besides the picture.
#[derive(Clone, Debug)]
pub struct Request {
    /// Where the mount says it points, J2000 (RA hours, Dec degrees): the search starts here.
    pub hint: Option<(f64, f64)>,
    /// The scale of the picture handed to the solver (arcseconds per pixel, after any binning of the colour mosaic): the search is limited to 12 percent either way.
    pub scale_arcsec_px: Option<f64>,
    /// How far from the hint to look, degrees.
    pub radius_deg: f64,
    pub timeout: Duration,
    /// The solver's configuration file (the folders of index files); None: the system's.
    pub config: Option<PathBuf>,
}

/// What the simulators answer: the sky position (equinox of date) the "telescope" really points at, or None for "the mount's own reading".
static SIM_SKY: Mutex<Option<(f64, f64)>> = Mutex::new(None);

/// For tests and the simulated camera: where the picture says the telescope points (RA hours, Dec degrees, equinox of date). None: where the mount
/// says (a perfect model).
pub fn set_sim_sky(position: Option<(f64, f64)>) {
    *SIM_SKY.lock().unwrap_or_else(|e| e.into_inner()) = position;
}

/// The scale (arcseconds per pixel of the full picture) the simulated solve answers: None, the optical setup's own. For tests and the demo.
static SIM_SCALE: Mutex<Option<f64>> = Mutex::new(None);
pub fn set_sim_scale(scale: Option<f64>) { *SIM_SCALE.lock().unwrap_or_else(|e| e.into_inner()) = scale; }
pub fn sim_scale() -> Option<f64> { *SIM_SCALE.lock().unwrap_or_else(|e| e.into_inner()) }

/// How long the simulated solve takes (milliseconds), so a test can press Cancel while it runs. Zero: it answers at once.
static SIM_DELAY_MS: Mutex<u64> = Mutex::new(0);
pub fn set_sim_delay_ms(ms: u64) { *SIM_DELAY_MS.lock().unwrap_or_else(|e| e.into_inner()) = ms; }
pub fn sim_delay() -> Duration { Duration::from_millis(*SIM_DELAY_MS.lock().unwrap_or_else(|e| e.into_inner())) }

/// The error a solve ends with when `cancel` was set: the engine shows it as "cancelled", not as a failure.
pub const CANCELLED: &str = "cancelled";

/// Waits `delay` (the simulated solve) and says whether `cancel` was set meanwhile.
pub fn sim_wait(delay: Duration, cancel: &AtomicBool) -> bool {
    let start = Instant::now();
    while start.elapsed() < delay {
        if cancel.load(Ordering::Relaxed) { return true; }
        std::thread::sleep(Duration::from_millis(50));
    }
    cancel.load(Ordering::Relaxed)
}

pub fn sim_sky() -> Option<(f64, f64)> {
    *SIM_SKY.lock().unwrap_or_else(|e| e.into_inner())
}

fn clean_outputs(workdir: &Path) {
    for ext in ["axy", "solved", "wcs", "match", "rdls", "corr"] { let _ = std::fs::remove_file(workdir.join(format!("solve.{ext}"))); }
}

fn clean_workdir(workdir: &Path) {
    clean_outputs(workdir);
    for ext in ["fits", "xyls"] { let _ = std::fs::remove_file(workdir.join(format!("solve.{ext}"))); }
}

/// Stops the solver and what it started (`solve-field` runs `astrometry-engine` and others): it leads a process group of its own.
fn kill_solver(child: &mut std::process::Child) {
    #[cfg(unix)]
    // SAFETY: killpg only sends a signal to the group the child leads (made by `process_group(0)` when it was started)
    unsafe { libc::killpg(child.id() as i32, libc::SIGKILL); }
    let _ = child.kill();
    let _ = child.wait();
}

/// How long the first try, on the stars found here (see `starfind.rs`), may take before the solver is left to find its own: a good list solves in
/// a few seconds, and a bad one should not use up the time of the second try.
const OWN_STARS_LIMIT: Duration = Duration::from_secs(30);
/// Fewer stars than this and the solver is better left to find its own.
const OWN_STARS_MIN: usize = 6;

/// Runs `solve-field` on `frame`. Blocks for up to `req.timeout`: call it from a thread of its own. `workdir` is a folder for the small files it writes.
/// Setting `cancel` stops the solver within a fraction of a second, removes its files and answers `Err(CANCELLED)`.
///
/// At a long focal length (stars much wider than a hot pixel) it first gives the solver a list of the stars found here, without the narrow
/// sources that `image2xy` takes for stars (hot pixels, fixed bright spots, noise); only if that does not solve does the solver look at the picture itself.
pub fn solve(solver: &Path, frame: &Frame, req: &Request, workdir: &Path, cancel: &AtomicBool) -> Result<Solution, String> {
    std::fs::create_dir_all(workdir).map_err(|e| format!("cannot write the picture for the solver: {e}"))?;
    let mono = mono_for_solving(frame);
    let fits = workdir.join("solve.fits");
    clean_workdir(workdir);
    rustflare_capture::fits::write_fits(&fits, &mono, &rustflare_capture::fits::FitsMeta::default()).map_err(|e| format!("cannot write the picture for the solver: {e}"))?;
    let started = Instant::now();
    if let Some(stars) = crate::starfind::find_stars(&mono, OWN_STARS_MIN) {
        let xyls = workdir.join("solve.xyls");
        if std::fs::write(&xyls, crate::starfind::xyls_bytes(&stars, mono.width, mono.height)).is_ok() {
            let limit = OWN_STARS_LIMIT.min(req.timeout / 4);
            match run_solver(solver, &xyls, limit, req, workdir, cancel) {
                Ok(sol) => return Ok(sol),
                Err(e) if e == CANCELLED => return Err(e),
                Err(_) => clean_outputs(workdir),
            }
        }
    }
    run_solver(solver, &fits, req.timeout.saturating_sub(started.elapsed()).max(Duration::from_secs(5).min(req.timeout)), req, workdir, cancel)
}

/// One run of `solve-field` on `input` (a picture or a list of stars), for at most `limit`.
fn run_solver(solver: &Path, input: &Path, limit: Duration, req: &Request, workdir: &Path, cancel: &AtomicBool) -> Result<Solution, String> {
    let mut cmd = Command::new(solver);
    cmd.args(["--no-plots", "--overwrite", "-N", "none", "--new-fits", "none", "--corr", "none", "--match", "none", "--rdls", "none", "--index-xyls", "none"])
        .arg("--cpulimit").arg(format!("{}", limit.as_secs().saturating_sub(2).max(5)))
        .arg("-D").arg(workdir);
    if let Some(c) = &req.config { cmd.arg("--config").arg(c); }
    if let Some(sc) = req.scale_arcsec_px.filter(|s| *s > 0.0) {
        cmd.args(["--scale-units", "arcsecperpix"]).arg("--scale-low").arg(format!("{:.4}", sc * 0.88)).arg("--scale-high").arg(format!("{:.4}", sc * 1.12));
    }
    if let Some((ra, dec)) = req.hint {
        cmd.arg("--ra").arg(format!("{:.5}", ra * 15.0)).arg("--dec").arg(format!("{dec:.5}")).arg("--radius").arg(format!("{:.1}", req.radius_deg.clamp(0.2, 30.0)));
    }
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    cmd.arg(input).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("cannot run the solver {}: {e}", solver.display()))?;
    // read the output on threads of their own so a full pipe cannot stop the solver
    let mut out = child.stdout.take();
    let mut err = child.stderr.take();
    let t_out = std::thread::spawn(move || { let mut s = String::new(); if let Some(o) = out.as_mut() { let _ = std::io::Read::read_to_string(o, &mut s); } s });
    let t_err = std::thread::spawn(move || { let mut s = String::new(); if let Some(o) = err.as_mut() { let _ = std::io::Read::read_to_string(o, &mut s); } s });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if cancel.load(Ordering::Relaxed) => {
                kill_solver(&mut child);
                clean_workdir(workdir);
                return Err(CANCELLED.into());
            }
            Ok(None) if started.elapsed() > limit => {
                kill_solver(&mut child);
                return Err(format!("the solver gave no answer in {} seconds (check the mount's position and the focal length)", limit.as_secs()));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(format!("the solver did not finish: {e}")),
        }
    }
    let (o, e) = (t_out.join().unwrap_or_default(), t_err.join().unwrap_or_default());
    let wcs = std::fs::read(workdir.join("solve.wcs")).ok().and_then(|b| parse_wcs(&b));
    parse_output(&o).map(|mut sol| { sol.wcs = wcs; sol }).map_err(|m| if o.is_empty() && !e.trim().is_empty() { format!("the solver failed: {}", e.trim().lines().last().unwrap_or("")) } else { m })
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_solvers_wcs_file_is_read() {
        let card = |k: &str, v: &str| format!("{k:<8}= {v:>20} / x{:<46}", "");
        let hdr = [card("CRVAL1", "123.456"), card("CRVAL2", "-12.5"), card("CRPIX1", "500.5"), card("CRPIX2", "400.5"), card("CD1_1", "-1.0E-04"), card("CD1_2", "2.0E-06"), card("CD2_1", "2.5E-06"), card("CD2_2", "1.0E-04"), card("IMAGEW", "1000"), card("IMAGEH", "800"), format!("{:<80}", "END")].concat();
        let w = super::parse_wcs(hdr.as_bytes()).expect("parsed");
        assert_eq!(w.crval, (123.456, -12.5));
        assert_eq!((w.crpix, w.width, w.height), ((500.5, 400.5), 1000.0, 800.0));
        assert_eq!(w.cd, [-1.0e-4, 2.0e-6, 2.5e-6, 1.0e-4]);
        assert!(super::parse_wcs(b"SIMPLE  =                    T").is_none());
    }

    use super::*;

    const OUT: &str = "Extracting sources...\nsimplexy: found 18 sources.\nSolving...\nField 1: solved with index index-4204-27.fits.\nField: x.fits\nField center: (RA,Dec) = (190.000219, 10.000075) deg.\nField size: 12.0149 x 12.0031 arcminutes\nField rotation angle: up is -179.93 degrees E of N\n  RA,Dec = (190,10.0002), pixel scale 0.553995 arcsec/pix.\n";

    #[test]
    fn precession_goes_there_and_back_and_has_the_right_size() {
        // 2026-12-03: about 26.9 years after J2000. The general rates: 46.1 arcsec/yr in right ascension on the equator (m + n sin a tan d), 20.04 arcsec/yr in declination (n cos a)
        let unix = 1_796_300_000.0;
        let (ra, dec) = j2000_to_date(10.139528, 11.967222, unix);
        let t = julian_centuries_from_j2000(unix);
        let a = (10.139528f64 * 15.0).to_radians();
        let d = 11.967222f64.to_radians();
        let dra_arcsec = (3.07496 + 1.33621 * a.sin() * d.tan()) * 15.0 * t * 100.0;
        let ddec_arcsec = 20.0431 * a.cos() * t * 100.0;
        assert!((((ra - 10.139528) * 15.0 * 3600.0) - dra_arcsec).abs() < 5.0, "{ra}");
        assert!((((dec - 11.967222) * 3600.0) - ddec_arcsec).abs() < 5.0, "{dec}");
        let (r2, d2) = date_to_j2000(ra, dec, unix);
        assert!((r2 - 10.139528).abs() < 1e-9 && (d2 - 11.967222).abs() < 1e-9);
        // the whole difference is about 22 arcminutes today, the number that matters for a mount that reads the wrong epoch
        let sep = rustflare_tracking::solar::angular_separation_deg(10.139528, 11.967222, ra, dec) * 60.0;
        assert!((20.0..24.0).contains(&sep), "{sep}");
    }

    #[test]
    fn the_solvers_output_is_read() {
        let s = parse_output(OUT).unwrap();
        assert!((s.ra_j2000_hours - 190.000219 / 15.0).abs() < 1e-9 && (s.dec_j2000_deg - 10.000075).abs() < 1e-9);
        assert_eq!((s.stars, s.rotation_deg, s.scale_arcsec_px), (Some(18), Some(-179.93), Some(0.553995)));
        assert_eq!(s.index.as_deref(), Some("index-4204-27.fits"));
        assert!(parse_output("simplexy: found 3 sources.\nDid not solve").unwrap_err().contains("only 3 stars"));
        assert!(parse_output("simplexy: found 40 sources.\nDid not solve").unwrap_err().contains("did not match"));
        assert!(parse_output("").unwrap_err().contains("no stars"));
    }

    #[test]
    fn a_colour_mosaic_is_added_up_in_blocks() {
        let mut f = Frame::new(4, 2, PixelFormat::Mono16, [100u16, 200, 300, 400, 100, 200, 300, 400].iter().flat_map(|v| v.to_le_bytes()).collect());
        f.bayer = Some(rustflare_core::BayerPattern::Rggb);
        let m = mono_for_solving(&f);
        assert_eq!((m.width, m.height, m.bayer), (2, 1, None));
        let v: Vec<u16> = m.data.chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        assert_eq!(v, vec![150, 350]);
        let mono = Frame::new(2, 1, PixelFormat::Mono8, vec![1, 2]);
        assert_eq!(mono_for_solving(&mono).data, vec![1, 2]);
    }

    #[test]
    fn a_solver_that_answers_is_run_with_the_hint_and_one_that_hangs_is_stopped() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("rustflare-solve-run-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // a stand-in for solve-field: prints the answer, and records the command line it was given
        let script = dir.join("solve-field");
        let card = |k: &str, v: &str| format!("{k:<8}= {v:>20} / x{:<46}", "");
        let wcs = [card("CRVAL1", "190.0"), card("CRVAL2", "10.0"), card("CRPIX1", "2.5"), card("CRPIX2", "2.5"), card("CD1_1", "-1.0E-04"), card("CD1_2", "0.0"), card("CD2_1", "0.0"), card("CD2_2", "1.0E-04"), card("IMAGEW", "4"), card("IMAGEH", "4"), format!("{:<80}", "END")].concat();
        std::fs::write(&script, format!("#!/bin/sh\necho \"$@\" > \"{0}/args\"\nprintf '%s' '{1}' > \"{0}/work/solve.wcs\"\ncat <<'X'\n{2}X\n", dir.display(), wcs, OUT)).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let frame = Frame::new(4, 4, PixelFormat::Mono16, vec![0; 32]);
        let work = dir.join("work");
        let req = Request { hint: Some((12.6667, 10.0)), scale_arcsec_px: Some(0.554), radius_deg: 3.0, timeout: Duration::from_secs(10), config: Some(dir.join("cfg")) };
        let s = solve(&script, &frame, &req, &work, &AtomicBool::new(false)).unwrap();
        assert_eq!(s.stars, Some(18));
        assert_eq!(s.wcs.as_ref().map(|w| (w.crval, w.cd[0])), Some(((190.0, 10.0), -1.0e-4)), "the solver's WCS file is picked up");
        let args = std::fs::read_to_string(dir.join("args")).unwrap();
        assert!(args.contains("--scale-low 0.4875") && args.contains("--scale-high 0.6205") && args.contains("--ra 190.00050") && args.contains("--dec 10.00000") && args.contains("--radius 3.0") && args.contains("--config") && args.contains("--no-plots"), "{args}");
        // one that never answers
        std::fs::write(&script, "#!/bin/sh\nsleep 30\n").unwrap();
        let e = solve(&script, &frame, &Request { timeout: Duration::from_millis(600), ..req.clone() }, &work, &AtomicBool::new(false)).unwrap_err();
        assert!(e.contains("no answer"), "{e}");
        // Cancel: the solver is killed (with what it started), its files are removed, and the answer is "cancelled"
        std::fs::write(&script, format!("#!/bin/sh\n(sleep 30; echo x > \"{0}/orphan\") &\nsleep 30\n", dir.display())).unwrap();
        let cancel = std::sync::Arc::new(AtomicBool::new(false));
        let c2 = cancel.clone();
        std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(500)); c2.store(true, Ordering::Relaxed); });
        let t = Instant::now();
        let e = solve(&script, &frame, &Request { timeout: Duration::from_secs(20), ..req.clone() }, &work, &cancel).unwrap_err();
        assert_eq!(e, CANCELLED);
        assert!(t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());
        assert!(!work.join("solve.fits").exists(), "the picture written for the solver is removed");
        // one that finds too few stars
        std::fs::write(&script, "#!/bin/sh\necho 'simplexy: found 2 sources.'\n").unwrap();
        let e = solve(&script, &frame, &Request { timeout: Duration::from_secs(10), ..req }, &work, &AtomicBool::new(false)).unwrap_err();
        assert!(e.contains("only 2 stars"), "{e}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn at_a_long_focal_length_the_solver_gets_the_stars_found_here_first() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("rustflare-solve-xyls-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("solve-field");
        let work = dir.join("work");
        // a stand-in that logs the file it is given as its last argument, and answers only when `ANSWER_FOR` says so
        let make = |answers_for: &str| {
            std::fs::write(&script, format!("#!/bin/sh\nfor a; do last=\"$a\"; done\necho \"$last\" >> \"{0}/calls\"\ncase \"$last\" in *.{1}) cat <<'X'\n{2}X\n;; *) echo 'Did not solve';; esac\n", dir.display(), answers_for, OUT)).unwrap();
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
            let _ = std::fs::remove_file(dir.join("calls"));
        };
        let stars = [(100.0, 120.0, 3000.0), (300.5, 80.0, 1500.0), (220.0, 260.0, 400.0), (60.0, 250.0, 300.0), (340.0, 300.0, 250.0), (180.0, 40.0, 220.0), (350.0, 180.0, 200.0), (120.0, 330.0, 180.0)];
        let frame = crate::starfind::test_sky(&stars, &[(150, 150), (250, 200)], 400, 380);
        let req = Request { hint: Some((12.6667, 10.0)), scale_arcsec_px: Some(0.239), radius_deg: 5.0, timeout: Duration::from_secs(20), config: None };
        // the list of stars solves: one run, on the list
        make("xyls");
        assert_eq!(solve(&script, &frame, &req, &work, &AtomicBool::new(false)).unwrap().stars, Some(18));
        let calls = std::fs::read_to_string(dir.join("calls")).unwrap();
        assert_eq!(calls.lines().count(), 1, "{calls}");
        assert!(calls.trim().ends_with("solve.xyls"), "{calls}");
        // it does not: the solver then looks at the picture itself
        make("fits");
        assert_eq!(solve(&script, &frame, &req, &work, &AtomicBool::new(false)).unwrap().stars, Some(18));
        let calls = std::fs::read_to_string(dir.join("calls")).unwrap();
        let l: Vec<&str> = calls.lines().collect();
        assert!(l.len() == 2 && l[0].ends_with("solve.xyls") && l[1].ends_with("solve.fits"), "{calls}");
        // a picture with no wide stars (a short focal length): straight to the picture, as before
        make("fits");
        let blank = Frame::new(100, 100, PixelFormat::Mono16, vec![0; 20000]);
        solve(&script, &blank, &req, &work, &AtomicBool::new(false)).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("calls")).unwrap().lines().count(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
