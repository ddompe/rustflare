//! Whether an eclipse of the Sun is possible, from the ephemeris: the Sun and the Moon's separation as the observer sees it, and how much of the
//! Sun the Moon would cover if the ephemeris were exact.
//!
//! The Moon comes from Meeus' chapter 47 series (`lunar`, about 10 arcseconds) and the Sun from chapter 25 (a few arcseconds to 20), the Moon seen
//! from the observer's place. Against NASA's published greatest eclipse of 2024 April 8 the separation was 20 arcseconds and the closest approach
//! 45 seconds from the published time: good for a gate, a depth and contact times to about a minute, not for the picture's own job of drawing the edge.

use crate::bodies::{self, Body};
use crate::solar;

/// How far the Sun to Moon separation may be wrong (degrees): measured against NASA's greatest eclipse of 2024 it was 0.006 degree (20 arcseconds); this
/// leaves much more, because a site typed in 100 km off or a clock two minutes out each move it by about 0.015 degree, and a false "no eclipse"
/// warning in a real one is worse than a loose gate.
pub const EPHEMERIS_ERROR_DEG: f64 = 0.1;

#[derive(Copy, Clone, Debug, PartialEq)]
pub struct Forecast {
    /// The Sun to Moon separation seen from the observer (degrees).
    pub separation_deg: f64,
    pub sun_radius_deg: f64,
    pub moon_radius_deg: f64,
    /// The fraction of the Sun's diameter the Moon covers (0 when apart), as the ephemeris has it.
    pub magnitude: f64,
    /// The fraction of the Sun's disc the Moon covers, as the ephemeris has it.
    pub obscuration: f64,
    /// An eclipse can be going on: the discs touch or are within the ephemeris' error of touching.
    pub possible: bool,
}

/// Day of the year (1 = January 1) of a Unix time, UTC.
pub fn day_of_year(unix_secs: f64) -> u32 {
    let z = (unix_secs / 86400.0).floor() as i64 + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // days since March 1
    let y = yoe + era * 400 + if doy >= 306 { 1 } else { 0 };
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let jan_feb = if leap { 60 } else { 59 };
    (if doy >= 306 { doy - 306 + 1 } else { doy + jan_feb + 1 }) as u32
}

/// The fraction of a disc of radius `rs` covered by a disc of radius `rm` whose centre is `d` away (all in one unit).
pub fn overlap_fraction(d: f64, rs: f64, rm: f64) -> f64 {
    if d >= rs + rm { return 0.0; }
    if d <= (rm - rs).abs() { return if rm >= rs { 1.0 } else { (rm * rm) / (rs * rs) }; }
    let a = rs * rs * ((d * d + rs * rs - rm * rm) / (2.0 * d * rs)).clamp(-1.0, 1.0).acos();
    let b = rm * rm * ((d * d + rm * rm - rs * rs) / (2.0 * d * rm)).clamp(-1.0, 1.0).acos();
    let c = 0.5 * ((-d + rs + rm) * (d + rs - rm) * (d - rs + rm) * (d + rs + rm)).max(0.0).sqrt();
    ((a + b - c) / (std::f64::consts::PI * rs * rs)).clamp(0.0, 1.0)
}

/// The forecast for an observer at `latitude_deg`, `longitude_east_deg` at `unix_secs`.
pub fn forecast(unix_secs: f64, latitude_deg: f64, longitude_east_deg: f64) -> Forecast {
    let (sra, sdec) = solar::sun_equatorial(unix_secs);
    let (mra, mdec) = bodies::equatorial(Body::Moon, unix_secs, latitude_deg, longitude_east_deg);
    let (a1, d1, a2, d2) = ((sra * 15.0).to_radians(), sdec.to_radians(), (mra * 15.0).to_radians(), mdec.to_radians());
    let cos = d1.sin() * d2.sin() + d1.cos() * d2.cos() * (a1 - a2).cos();
    let sep = cos.clamp(-1.0, 1.0).acos().to_degrees();
    let rs = solar::angular_radius_arcsec(day_of_year(unix_secs)) / 3600.0;
    let rm = bodies::moon_radius_arcsec_topocentric(unix_secs, latitude_deg, longitude_east_deg) / 3600.0;
    Forecast {
        separation_deg: sep,
        sun_radius_deg: rs,
        moon_radius_deg: rm,
        magnitude: ((rs + rm - sep) / (2.0 * rs)).max(0.0),
        obscuration: overlap_fraction(sep, rs, rm),
        possible: sep < rs + rm + EPHEMERIS_ERROR_DEG,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Unix seconds of a UTC date and time.
    fn unix(y: i64, m: i64, d: i64, h: f64) -> f64 {
        let (y2, m2) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
        let era = y2.div_euclid(400);
        let yoe = y2.rem_euclid(400);
        let doy = (153 * m2 + 2) / 5 + d - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        ((era * 146097 + doe - 719468) as f64) * 86400.0 + h * 3600.0
    }

    #[test]
    fn the_day_of_the_year_is_right_across_a_leap_year() {
        assert_eq!(day_of_year(unix(2027, 1, 1, 12.0)), 1);
        assert_eq!(day_of_year(unix(2027, 2, 28, 0.0)), 59);
        assert_eq!(day_of_year(unix(2027, 3, 1, 0.0)), 60);
        assert_eq!(day_of_year(unix(2028, 3, 1, 0.0)), 61);
        assert_eq!(day_of_year(unix(2027, 8, 2, 10.0)), 214);
        assert_eq!(day_of_year(unix(2026, 12, 31, 23.0)), 365);
        assert_eq!(day_of_year(unix(2028, 12, 31, 23.0)), 366);
    }

    #[test]
    fn two_discs_cover_each_other_by_the_lens_between_them() {
        assert_eq!(overlap_fraction(10.0, 1.0, 1.0), 0.0);
        assert_eq!(overlap_fraction(0.0, 1.0, 1.1), 1.0);
        assert!((overlap_fraction(0.0, 1.0, 0.5) - 0.25).abs() < 1e-9);
        // two equal discs a radius apart overlap by 39.1 percent of one
        assert!((overlap_fraction(1.0, 1.0, 1.0) - 0.3910).abs() < 1e-3);
    }

    /// NASA/Espenak's circumstances of the total eclipse of 2024 April 8: greatest eclipse at 18:17:20.2 UTC at 25.290 N 104.148 W (the Sun 69.8 degrees
    /// up), where the Moon's disc is centred on the Sun's (gamma 0.3431), the diameter ratio ("magnitude") 1.0566.
    #[test]
    fn the_precise_series_finds_the_greatest_eclipse_of_2024_where_and_when_nasa_says() {
        let t0 = unix(2024, 4, 8, 18.0) + 17.0 * 60.0 + 20.2;
        let (lat, lon) = (25.290, -104.148);
        let f = forecast(t0, lat, lon);
        eprintln!("at greatest eclipse: separation {:.4} deg, sun {:.4}, moon {:.4}, ratio {:.4}", f.separation_deg, f.sun_radius_deg, f.moon_radius_deg, f.moon_radius_deg / f.sun_radius_deg);
        // the discs are concentric to within the Sun's own fraction of a percent: 0.01 degree is 36 arcseconds
        assert!(f.separation_deg < 0.01, "{f:?}");
        let ratio = f.moon_radius_deg / f.sun_radius_deg;
        assert!((ratio - 1.0566).abs() < 0.003, "diameter ratio {ratio}");
        // and the closest approach there is within a minute of the published time. The Moon moves 0.5 degree an hour against the Sun, so a minute is
        // about 25 arcseconds of along-track error: the truncated series' honest accuracy (seconds would need the full lunar theory and VSOP87 for the Sun)
        let mut best = (f64::MAX, 0.0);
        for k in -300..=300 {
            let t = t0 + k as f64;
            let d = forecast(t, lat, lon).separation_deg;
            if d < best.0 { best = (d, k as f64); }
        }
        eprintln!("closest approach {:.4} deg at {:+} s from the published time", best.0, best.1);
        assert!(best.1.abs() <= 60.0, "closest approach {:+} s from NASA's time", best.1);
    }

    #[test]
    fn the_ephemeris_says_an_eclipse_is_possible_at_the_great_american_eclipse_and_not_at_a_full_moon() {
        // 2024-04-08 totality crossed Texas about 18:40 UTC; a few degrees of error in the series are fine for a gate
        let f = forecast(unix(2024, 4, 8, 18.7), 32.8, -96.8);
        assert!(f.possible && f.separation_deg < 0.8, "{f:?}");
        assert!(f.obscuration > 0.5, "{f:?}");
        // a full Moon (2024-04-24) is on the other side of the sky
        let f = forecast(unix(2024, 4, 24, 23.8), 32.8, -96.8);
        assert!(!f.possible && f.separation_deg > 150.0, "{f:?}");
        // and an ordinary new Moon a month later passes a few degrees from the Sun
        let f = forecast(unix(2024, 5, 8, 3.0), 32.8, -96.8);
        assert!(!f.possible, "{f:?}");
    }
}
