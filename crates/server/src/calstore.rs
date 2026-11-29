//! The guiding calibration, kept across a restart and a reconnect (#99).
//!
//! It says which way each mount axis moves the picture and how fast, so it holds for as long as the camera sits the same way on the same
//! telescope and the same mount: the camera, the effective focal length, the pixel size, the binning and the mount's model. It is saved
//! whenever a calibration finishes and loaded when a camera and a mount are connected and none is in use. It cannot know that the camera
//! was turned in its holder, so the notice that says it was restored also says to calibrate again after that.

use rustflare_tracking::guiding::Calibration;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

const KEY: &str = "guiding_calibration";
/// A calibration older than this is not offered again (the set-up has been taken apart and put together many times by then).
const MAX_AGE_S: i64 = 30 * 24 * 3600;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Context {
    pub camera: String,
    /// Effective focal length in mm, to the millimetre; None when the optics are not set.
    pub focal_mm: Option<f64>,
    pub pixel_um: Option<f64>,
    pub binning: u32,
    /// The mount's model without the port it is on (the port changes when the adapter is plugged in again).
    pub mount: String,
}

impl Context {
    pub fn new(camera: &str, focal_mm: Option<f64>, pixel_um: Option<f64>, binning: u32, mount_info: &str) -> Context {
        Context {
            camera: camera.to_string(),
            focal_mm: focal_mm.map(|f| f.round()),
            pixel_um: pixel_um.map(|p| (p * 100.0).round() / 100.0),
            binning: binning.max(1),
            mount: mount_model(mount_info),
        }
    }
}

/// "iOptron HAE69C on /dev/serial/by-id/usb-..." gives "iOptron HAE69C".
pub fn mount_model(info: &str) -> String {
    info.split(" on ").next().unwrap_or(info).trim().to_string()
}

pub fn save(file: &Path, ctx: &Context, cal: &Calibration, now_unix: i64) -> Result<(), String> {
    crate::config::set(file, KEY, json!({ "context": ctx, "calibration": cal, "at": now_unix }))
}

/// The saved calibration when it was made for this camera, optics and mount and is not too old: (calibration, when it was made).
pub fn load(file: &Path, ctx: &Context, now_unix: i64) -> Option<(Calibration, i64)> {
    let v = crate::config::read(file).remove(KEY)?;
    let saved: Context = serde_json::from_value(v.get("context")?.clone()).ok()?;
    let cal: Calibration = serde_json::from_value(v.get("calibration")?.clone()).ok()?;
    let at = v.get("at").and_then(Value::as_i64)?;
    (saved == *ctx && (0..=MAX_AGE_S).contains(&(now_unix - at))).then_some((cal, at))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rustflare_core::{Mat2, Vec2};

    fn cal() -> Calibration {
        let (p, s) = (Vec2::new(-0.78, 0.63), Vec2::new(0.65, 0.76));
        Calibration { primary_dir: p, secondary_dir: s, img_to_axes: Mat2::from_cols(p, s).invert().unwrap(), rate: [54.0, 56.7] }
    }
    fn file(name: &str) -> std::path::PathBuf {
        let f = std::env::temp_dir().join(format!("rustflare-calstore-{name}-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&f);
        f
    }

    #[test]
    fn the_calibration_comes_back_for_the_same_camera_optics_and_mount() {
        let f = file("same");
        let ctx = Context::new("ZWO ASI533MC Pro", Some(2800.4), Some(3.76), 1, "iOptron HAE69C on /dev/serial/by-id/usb-A-port0");
        save(&f, &ctx, &cal(), 1_000_000).unwrap();
        // the adapter came back as another port, the focal length is entered a little differently
        let again = Context::new("ZWO ASI533MC Pro", Some(2799.8), Some(3.76), 1, "iOptron HAE69C on /dev/serial/by-id/usb-B-port0");
        let (c, at) = load(&f, &again, 1_000_100).expect("the same set-up");
        assert_eq!((c, at), (cal(), 1_000_000));
    }

    #[test]
    fn another_camera_telescope_binning_or_mount_gets_none() {
        let f = file("other");
        let ctx = Context::new("ZWO ASI533MC Pro", Some(2800.0), Some(3.76), 1, "iOptron HAE69C on /dev/ttyUSB0");
        save(&f, &ctx, &cal(), 1_000_000).unwrap();
        for other in [
            Context::new("Player One Apollo-M MINI", Some(2800.0), Some(3.76), 1, "iOptron HAE69C on /dev/ttyUSB0"),
            Context::new("ZWO ASI533MC Pro", Some(1400.0), Some(3.76), 1, "iOptron HAE69C on /dev/ttyUSB0"),
            Context::new("ZWO ASI533MC Pro", Some(2800.0), Some(3.76), 2, "iOptron HAE69C on /dev/ttyUSB0"),
            Context::new("ZWO ASI533MC Pro", Some(2800.0), Some(3.76), 1, "ZWO AM3 on /dev/ttyUSB0"),
            Context::new("ZWO ASI533MC Pro", None, None, 1, "iOptron HAE69C on /dev/ttyUSB0"),
        ] {
            assert!(load(&f, &other, 1_000_100).is_none(), "{other:?}");
        }
    }

    #[test]
    fn an_old_calibration_is_not_offered_and_nothing_saved_gives_none() {
        let f = file("old");
        let ctx = Context::new("cam", Some(1000.0), Some(3.0), 1, "mount");
        assert!(load(&f, &ctx, 0).is_none());
        save(&f, &ctx, &cal(), 1_000).unwrap();
        assert!(load(&f, &ctx, 1_000 + 31 * 24 * 3600).is_none());
        assert!(load(&f, &ctx, 1_000 + 3600).is_some());
        assert!(load(&f, &ctx, 500).is_none(), "a clock that went backwards is not trusted");
    }
}
