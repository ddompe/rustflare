//! Meridian flip bookkeeping: where things were before the flip, where they should be after, and how the image and the
//! guiding calibration change when the mount (and with it the camera) turns over.
//!
//! After a flip the camera has turned half a revolution about the optical axis, so the image is rotated by 180 degrees:
//! a point at (x, y) in a `w` x `h` frame appears at (w - x, h - y), and moving an axis in the same direction as before
//! now moves the image the opposite way, i.e. both calibration directions are negated.

use crate::Calibration;
use rustflare_core::{Mat2, Vec2};

/// Where a frame position ends up after the image is rotated by 180 degrees.
pub fn flipped_position(p: Vec2, width: f64, height: f64) -> Vec2 {
    Vec2::new(width - p.x, height - p.y)
}

/// The guiding calibration for the flipped image (both axis directions reversed, rates unchanged).
pub fn flipped_calibration(c: &Calibration) -> Option<Calibration> {
    let p = Vec2::new(-c.primary_dir.x, -c.primary_dir.y);
    let s = Vec2::new(-c.secondary_dir.x, -c.secondary_dir.y);
    Some(Calibration { primary_dir: p, secondary_dir: s, img_to_axes: Mat2::from_cols(p, s).invert()?, rate: c.rate })
}

/// Which orientation the image has after the flip, decided from where the Sun actually appears: the mount may or may
/// not have turned over, so the target is whichever of "unchanged" and "rotated" is closer to the observed position.
/// Returns (target, rotated).
pub fn choose_target(before: Vec2, observed: Vec2, width: f64, height: f64) -> (Vec2, bool) {
    let rotated = flipped_position(before, width, height);
    if (observed - rotated).len() < (observed - before).len() { (rotated, true) } else { (before, false) }
}

/// Hour angle of the Sun in hours (-12..12; negative = before the meridian) from its right ascension and the local
/// sidereal time, and the minutes until (negative: since) it crosses the meridian, using the Sun's own day length.
pub fn meridian_timing(ra_hours: f64, lst_hours: f64) -> (f64, f64) {
    let mut ha = (lst_hours - ra_hours).rem_euclid(24.0);
    if ha > 12.0 {
        ha -= 24.0;
    }
    (ha, -ha * 60.0 * 1.002738)
}

/// Hour angle in hours and minutes to the meridian for a body whose hour angle grows by `rate` hours per hour of time (see
/// `bodies::hour_angle_rate`). Negative minutes: it crossed that long ago.
pub fn meridian_timing_at_rate(ra_hours: f64, lst_hours: f64, rate: f64) -> (f64, f64) {
    let (ha, _) = meridian_timing(ra_hours, lst_hours);
    (ha, -ha * 60.0 / rate.max(0.1))
}

/// A pointing, then a pointing after the flip with the aim of landing in the same place.
/// Target of the flip GoTo: where the user pointed, carried along by the Sun's own motion in the meantime.
pub fn carried_target(pointing: (f64, f64), sun_then: (f64, f64), sun_now: (f64, f64)) -> (f64, f64) {
    ((pointing.0 + (sun_now.0 - sun_then.0)).rem_euclid(24.0), (pointing.1 + (sun_now.1 - sun_then.1)).clamp(-90.0, 90.0))
}

/// The biggest pointing offset between the two pier sides that is believed, degrees. A real one is a cone or Dec-zero error of a degree or two;
/// more is a Sun that was found by hand somewhere else, or a mount that was synced in between.
pub const MAX_PIER_OFFSET_DEG: f64 = 5.0;

/// How far the mount points from where it was told to after a flip, as it landed (what the next flip adds to its GoTo): the mount's own
/// coordinates of the Sun centred where it was before, minus the coordinates the GoTo was meant to reach.
#[derive(Copy, Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct PierOffset {
    pub dra_hours: f64,
    pub ddec_deg: f64,
}

/// The offset between where the flip was meant to land (`base`: RA hours, Dec degrees) and where the Sun was found centred (`landed`).
/// `None` when it is absurd (more than [`MAX_PIER_OFFSET_DEG`] on the sky) or not a number.
pub fn learn_offset(base: (f64, f64), landed: (f64, f64)) -> Option<PierOffset> {
    let mut dra = landed.0 - base.0;
    while dra > 12.0 { dra -= 24.0; }
    while dra < -12.0 { dra += 24.0; }
    let ddec = landed.1 - base.1;
    let on_sky = dra * 15.0 * base.1.to_radians().cos();
    if !(dra.is_finite() && ddec.is_finite()) || ddec.abs() > MAX_PIER_OFFSET_DEG || on_sky.abs() > MAX_PIER_OFFSET_DEG {
        return None;
    }
    Some(PierOffset { dra_hours: dra, ddec_deg: ddec })
}

/// The GoTo target with a learned offset added.
pub fn apply_offset(target: (f64, f64), o: PierOffset) -> (f64, f64) {
    ((target.0 + o.dra_hours).rem_euclid(24.0), (target.1 + o.ddec_deg).clamp(-90.0, 90.0))
}

/// Which learned offset a flip uses: the hemisphere (the sign of a cone error reverses with it) and the direction (a flip made past the
/// meridian, the usual one, or one made before it). `pre_hour_angle_h`: the mount's hour angle when the flip starts.
pub fn offset_key(latitude_deg: f64, pre_hour_angle_h: f64) -> String {
    format!("{}_{}", if latitude_deg >= 0.0 { "north" } else { "south" }, if pre_hour_angle_h > 0.0 { "after_meridian" } else { "before_meridian" })
}

/// A mount that is past its meridian when it is sent to the position it was already at turns over: the firmware puts it on the other side.
/// Used when the Sun cannot be seen after the flip (the image cannot say), and nothing in the mount's reply is known to say it.
pub fn expect_turn_over(mount_hour_angle_h: f64) -> bool {
    mount_hour_angle_h > 0.0
}

/// True when `sun` is within `tol_px` of the place `target` in the picture.
pub fn near_target(sun: Vec2, target: Vec2, tol_px: f64) -> bool {
    (sun - target).len() <= tol_px
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pier_offset_is_what_the_goto_missed_and_is_guarded() {
        // the owner's flip: sent to Dec -22 28, the Sun was found at -20 43
        let o = learn_offset((17.0767, -22.4667), (17.0767, -20.725)).unwrap();
        assert!((o.ddec_deg - 1.7417).abs() < 1e-3 && o.dra_hours.abs() < 1e-9);
        let t = apply_offset((17.1, -22.4), o);
        assert!((t.1 + 20.6583).abs() < 1e-3 && (t.0 - 17.1).abs() < 1e-9);
        assert!(learn_offset((17.0, -22.0), (17.0, -10.0)).is_none(), "12 degrees is a Sun found somewhere else");
        assert!(learn_offset((17.0, 0.0), (17.5, 0.0)).is_none(), "7.5 degrees of RA");
        assert!(learn_offset((17.0, 0.0), (f64::NAN, 0.0)).is_none());
        let w = learn_offset((23.99, 10.0), (0.01, 10.0)).unwrap();
        assert!((w.dra_hours - 0.02).abs() < 1e-9, "RA wraps over midnight");
        assert!((apply_offset((23.99, 10.0), w).0 - 0.01).abs() < 1e-9);
    }

    #[test]
    fn offsets_are_kept_per_hemisphere_and_direction_and_a_mount_past_its_meridian_turns_over() {
        assert_ne!(offset_key(45.0, -0.1), offset_key(-33.0, -0.1));
        assert_ne!(offset_key(45.0, -0.1), offset_key(45.0, 0.1));
        assert!(expect_turn_over(0.05) && !expect_turn_over(-0.03), "2.7 minutes short of its meridian the mount did not turn over");
        assert!(near_target(Vec2::new(484.0, 8.0), Vec2::new(540.0, -12.0), 100.0));
        assert!(!near_target(Vec2::new(1358.0, 1485.0), Vec2::new(540.0, -12.0), 100.0));
    }

    use super::*;

    #[test]
    fn the_image_rotates_a_half_turn() {
        let p = flipped_position(Vec2::new(300.0, 200.0), 1000.0, 800.0);
        assert_eq!((p.x, p.y), (700.0, 600.0));
        let back = flipped_position(p, 1000.0, 800.0);
        assert_eq!((back.x, back.y), (300.0, 200.0));
    }

    #[test]
    fn calibration_flips_sign_and_still_inverts() {
        let c = Calibration::from_motion(Vec2::new(10.0, 1.0), Vec2::new(-1.0, 10.0), 4.0, 0.5).unwrap();
        let f = flipped_calibration(&c).unwrap();
        assert!((f.primary_dir.x + c.primary_dir.x).abs() < 1e-12 && (f.secondary_dir.y + c.secondary_dir.y).abs() < 1e-12);
        // a pixel offset needs the opposite axis command after the flip
        let off = Vec2::new(30.0, -20.0);
        let (a, b) = (c.guiding_direction(off).unwrap(), f.guiding_direction(off).unwrap());
        assert!((a.x + b.x).abs() < 1e-9 && (a.y + b.y).abs() < 1e-9);
        assert_eq!(f.rate, c.rate);
    }

    #[test]
    fn the_target_follows_what_the_image_actually_did() {
        let before = Vec2::new(300.0, 200.0);
        let (t, rot) = choose_target(before, Vec2::new(690.0, 610.0), 1000.0, 800.0);
        assert!(rot && (t.x, t.y) == (700.0, 600.0));
        let (t, rot) = choose_target(before, Vec2::new(310.0, 190.0), 1000.0, 800.0);
        assert!(!rot && (t.x, t.y) == (300.0, 200.0), "the mount did not turn over: keep the old position");
    }

    #[test]
    fn meridian_timing_signs() {
        assert!((meridian_timing(10.0, 9.5).0 + 0.5).abs() < 1e-9, "Sun still east: negative hour angle");
        let (ha, mins) = meridian_timing(10.0, 10.25);
        assert!(ha > 0.0 && mins < 0.0, "past the meridian");
        assert!((meridian_timing(23.9, 0.1).0 - 0.2).abs() < 1e-9, "wraps over midnight");
    }

    #[test]
    fn the_moon_reaches_the_meridian_later_than_the_hour_angle_alone_says() {
        let (ha, mins) = meridian_timing_at_rate(10.0, 9.0, 0.966);
        assert!((ha + 1.0).abs() < 1e-9);
        assert!((mins - 60.0 / 0.966).abs() < 1e-9, "{mins}");
        assert!(mins > 62.0, "later than the 60 minutes of a body that keeps pace with the clock");
    }

    #[test]
    fn carried_target_moves_with_the_sun() {
        let t = carried_target((15.80, -19.90), (15.800, -19.900), (15.8005, -19.8995));
        assert!((t.0 - 15.8005).abs() < 1e-9 && (t.1 + 19.8995).abs() < 1e-9);
        assert!((carried_target((23.99, 0.0), (23.99, 0.0), (0.01, 0.0)).0 - 0.0).abs() < 0.03, "wraps");
    }
}
