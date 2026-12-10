//! Sky-Watcher mounts through their motor controller protocol (the one EQMOD and INDI's EQMod speak): the Wave 100i and 150i, the EQ6-R, HEQ5, AZ-EQ6 and
//! relatives, over a USB serial port. **A beta driver, never tried on a real mount**: written from Sky-Watcher's *Motor Controller Command Set* and tested
//! against a mock port. Equatorial (German equatorial) use only.
//!
//! The motor boards only count steps, so this driver does what a master has to: it turns counts to angles with the counts per revolution, angles to
//! sky positions with a **simple pointing model** (the mount's start position is its home: counterweight down, the telescope at the pole; the model
//! is two offsets, which the app's *Sync* corrects), and speeds to timer presets. It needs the site and the time (the app sends them before a Go to).
//!
//! Things to check first on a real mount (each is one constant or one line here, and `docs/project/hardware-checklist.md` says how):
//! the baud rate (115200 then 9600), which way the RA counts run while the mount tracks (`RA_SIGN`, `TRACK_DIR`), the Dec direction (`DEC_SIGN`), the
//! brake point of a Go to, and the home position's hour angle (`HOME_HA_HOURS`).
//!
//! The protocol: `:` + command letter + channel (`1` RA/azimuth, `2` Dec/altitude) + hexadecimal data, ended by a carriage return; the answer is `=` + data
//! or `!` + an error code, ended by a carriage return. Numbers are little-endian by byte (0x123456 is sent `563412`); positions are offset by 0x800000.

use crate::ioptron::Port;
use rustflare_core::{Axis, Error, LinkInfo, Mount, MountState, ParkState, RadPerSec, Result, SiteTime, SlewSpeed, TrackingRate, SIDEREAL_RATE};
use std::io::{Read, Write};
use std::time::{Duration, Instant};

const BAUDS: [u32; 2] = [115_200, 9_600];
const REPLY_TIMEOUT: Duration = Duration::from_millis(1_500);
/// The hour angle the mount's home position stands for (counterweight down, telescope at the pole: the RA axis is a quarter turn from the meridian).
const HOME_HA_HOURS: f64 = -6.0;
/// +1 when the RA counts grow as the mount tracks (the hour angle grows), -1 when they fall. A guess to be checked.
const RA_SIGN: f64 = 1.0;
/// +1 when the Dec counts grow as the telescope moves away from the pole (the declination falls).
const DEC_SIGN: f64 = 1.0;
/// The direction character of the motion mode that tracks (`0` clockwise, `1` counter-clockwise). A guess to be checked.
const TRACK_DIR: char = '0';
/// Targets lower than this above the horizon are refused (a beta driver does not point a mount at the ground).
const MIN_ALTITUDE_DEG: f64 = 5.0;
const SIDEREAL_DAY_S: f64 = 86_164.090_65;
/// Manual slew speeds offered, as multiples of sidereal. The mount's top speed is not assumed.
const SPEEDS: [f64; 8] = [1.0, 2.0, 8.0, 16.0, 64.0, 128.0, 400.0, 800.0];
/// Go to moves shorter than this many counts run in the low speed Go to mode (INDI's EQMod `lowspeedmargin`).
const LOW_SPEED_MARGIN: u64 = 20_000;
/// The timer presets of a Go to: the fastest the boards take in high speed mode (INDI's `minperiods`, 6 for the Sky-Watcher boards) and INDI's
/// low speed one (`lowperiod`, 18).
const GOTO_PRESET_HIGH: u32 = 6;
const GOTO_PRESET_LOW: u32 = 18;
/// The 24-bit position counter holds half a turn either side of home only when an axis has at most this many counts per revolution.
const MAX_CPR: f64 = 16_777_216.0;
/// Above this multiple of sidereal an axis runs in the controller's high speed mode (several steps per timer tick).
const HIGH_SPEED_FROM: f64 = 128.0;

#[derive(Debug, Clone, Copy, Default)]
struct AxisStatus {
    /// Speed (tracking) mode, not Go to.
    speed_mode: bool,
    ccw: bool,
    fast: bool,
    running: bool,
    blocked: bool,
    initialised: bool,
}

pub struct SkyWatcher<P: Port> {
    port: P,
    device: String,
    /// "Sky-Watcher EQ6" style: the model from the board's version answer.
    model: String,
    /// Counts per revolution of each axis.
    cpr: [f64; 2],
    /// The timer's input clock (counts per second).
    timer_hz: f64,
    /// Steps per timer tick in high speed mode, for each axis.
    ratio: [f64; 2],
    /// The pointing model: the hour angle (hours) and the declination (degrees) at zero counts, corrected by Sync.
    ha0_hours: f64,
    dec0_deg: f64,
    site: Option<(f64, f64)>,
    clock: Option<(f64, Instant)>,
    tracking: bool,
    rate: TrackingRate,
    /// The RA speed asked of the guider, as a multiple of sidereal (0 when none): added to the tracking rate.
    guide_ra: f64,
}

impl SkyWatcher<Box<dyn serialport::SerialPort>> {
    pub fn open(device: &str) -> Result<Self> {
        let mut last = String::new();
        for baud in BAUDS {
            let port = serialport::new(device, baud)
                .data_bits(serialport::DataBits::Eight)
                .flow_control(serialport::FlowControl::None)
                .parity(serialport::Parity::None)
                .stop_bits(serialport::StopBits::One)
                .timeout(REPLY_TIMEOUT)
                .open()
                .map_err(|e| Error::Mount(format!("opening {device}: {e}")))?;
            match SkyWatcher::new(port, device) {
                Ok(m) => return Ok(m),
                Err(e) => last = e.to_string(),
            }
        }
        Err(Error::Mount(format!("{last} (tried {} baud)", BAUDS.iter().map(|b| b.to_string()).collect::<Vec<_>>().join(" and "))))
    }
}

/// Asks a serial port whether a Sky-Watcher motor controller is behind it (read-only: `:e1`, at 115200 and then 9600 baud). Returns the model.
pub fn probe(device: &str) -> Option<String> {
    for baud in BAUDS {
        let mut port = serialport::new(device, baud).timeout(Duration::from_millis(500)).open().ok()?;
        if let Ok(v) = talk(&mut port, 'e', 1, "") {
            if let Some(m) = model_from_version(&v) { return Some(m); }
        }
    }
    None
}

// ----------------------------------------------------------------------------------------------------------------------- the wire

/// One command and its answer. The error answer (`!`) becomes an error with the controller's reason.
fn talk<T: Port>(dev: &mut T, cmd: char, channel: u8, data: &str) -> Result<String> {
    let text = format!(":{cmd}{channel}{data}");
    let started = Instant::now();
    let r = talk_raw(dev, &text);
    match &r {
        Ok(b) => crate::trace::record(&text, Ok(b), started),
        Err(e) => crate::trace::record(&text, Err(&e.to_string()), started),
    }
    r
}

fn talk_raw<T: Port>(dev: &mut T, text: &str) -> Result<String> {
    dev.discard_input();
    dev.write_all(format!("{text}\r").as_bytes()).map_err(|e| Error::Mount(format!("write {text}: {e}")))?;
    let mut buf = Vec::new();
    loop {
        let mut b = [0u8; 1];
        dev.read_exact(&mut b).map_err(|e| Error::Mount(format!("{text}: no reply ({e})")))?;
        match b[0] {
            b'\r' => break,
            b'\n' if buf.is_empty() => {}
            c => buf.push(c),
        }
        if buf.len() > 64 { return Err(Error::Mount("reply too long".into())); }
    }
    let s = String::from_utf8_lossy(&buf).to_string();
    match s.chars().next() {
        Some('=') => Ok(s[1..].to_string()),
        Some('!') => Err(Error::Mount(format!("the motor controller refused {text}: {}", error_reason(&s[1..])))),
        _ => Err(Error::Mount(format!("{text} was answered {s:?}: is this a Sky-Watcher motor controller?"))),
    }
}

fn error_reason(code: &str) -> &'static str {
    match code.trim() {
        "0" | "00" => "unknown command",
        "1" | "01" => "command length error",
        "2" | "02" => "the motor is not stopped",
        "3" | "03" => "invalid character",
        "4" | "04" => "the motor board is not initialised",
        "5" | "05" => "the driver is asleep",
        "7" | "07" => "PEC training is running",
        "8" | "08" => "no valid PEC data",
        _ => "an error it does not explain",
    }
}

/// A 24-bit number as the protocol writes it: low byte first, two hex characters each.
fn enc24(v: u32) -> String { format!("{:02X}{:02X}{:02X}", v & 0xFF, (v >> 8) & 0xFF, (v >> 16) & 0xFF) }

fn dec24(s: &str) -> Option<u32> {
    if s.len() != 6 || !s.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
    let b = |i: usize| u32::from_str_radix(&s[i..i + 2], 16).ok();
    Some(b(0)? | b(2)? << 8 | b(4)? << 16)
}

/// A position: counts from the home, offset by 0x800000 on the wire.
fn enc_pos(counts: i64) -> String { enc24(((counts + 0x80_0000) & 0xFF_FFFF) as u32) }
fn dec_pos(s: &str) -> Option<i64> { dec24(s).map(|v| v as i64 - 0x80_0000) }

fn parse_status(s: &str) -> Option<AxisStatus> {
    let n: Vec<u32> = s.trim().chars().map(|c| c.to_digit(16)).collect::<Option<_>>()?;
    if n.len() != 3 { return None; }
    Some(AxisStatus { speed_mode: n[0] & 1 != 0, ccw: n[0] & 2 != 0, fast: n[0] & 4 != 0, running: n[1] & 1 != 0, blocked: n[1] & 2 != 0, initialised: n[2] & 1 != 0 })
}

/// The board version answer, `AABBCC` read as bytes: the last byte is the mount type (the codes INDI knows).
fn model_from_version(v: &str) -> Option<String> {
    if v.len() != 6 || !v.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
    let code = u8::from_str_radix(&v[4..6], 16).ok()?;
    let name = match code {
        0x00 => "EQ6", 0x01 => "HEQ5", 0x02 => "EQ5", 0x03 => "EQ3", 0x04 => "EQ8", 0x05 => "AZ-EQ6", 0x06 => "AZ-EQ5",
        0x80 => "GT", 0x81 => "MF", 0x82 => "114GT", 0x90 => "Dobsonian", 0xA5 => "AZ-GTi",
        _ => return Some(format!("Sky-Watcher (mount type {code:02X}, board {})", &v[..4])),
    };
    Some(format!("Sky-Watcher {name} (board {})", &v[..4]))
}

// ----------------------------------------------------------------------------------------------------------------------- sky arithmetic

/// Greenwich mean sidereal time, hours, at a Unix time.
fn gmst_hours(unix: f64) -> f64 {
    let d = unix / 86_400.0 + 2_440_587.5 - 2_451_545.0;
    ((280.460_618_37 + 360.985_647_366_29 * d).rem_euclid(360.0)) / 15.0
}

fn wrap_deg(a: f64) -> f64 {
    let x = a.rem_euclid(360.0);
    if x > 180.0 { x - 360.0 } else { x }
}

/// The multiple of sidereal rate for a tracking rate.
fn rate_multiple(r: TrackingRate) -> f64 {
    match r {
        TrackingRate::Sidereal => 1.0,
        TrackingRate::Solar => SIDEREAL_DAY_S / 86_400.0,
        TrackingRate::Lunar => 0.9634,
    }
}

/// Altitude in degrees of a hour angle and declination at a latitude.
fn altitude_deg(lat: f64, ha_hours: f64, dec: f64) -> f64 {
    let (l, d, h) = (lat.to_radians(), dec.to_radians(), (ha_hours * 15.0).to_radians());
    (l.sin() * d.sin() + l.cos() * d.cos() * h.cos()).clamp(-1.0, 1.0).asin().to_degrees()
}

impl<P: Port> SkyWatcher<P> {
    /// Asks the board its version first and fails when nothing answers like a Sky-Watcher motor controller; then the counts per revolution, the timer
    /// clock and the high speed ratio; finishes the board's initialisation if it says it is not done. Moves nothing.
    pub fn new(mut port: P, device: &str) -> Result<Self> {
        let v = talk(&mut port, 'e', 1, "").map_err(|e| Error::Mount(format!("{e}: is this a Sky-Watcher mount's serial port?")))?;
        let model = model_from_version(&v).ok_or_else(|| Error::Mount(format!("a Sky-Watcher board answers :e1 with six hex digits, this answered {v:?}")))?;
        let num = |p: &mut P, c: char, ch: u8| -> Result<f64> {
            let r = talk(p, c, ch, "")?;
            dec24(&r).map(|v| v as f64).ok_or_else(|| Error::Mount(format!(":{c}{ch} answered {r:?}, expected six hex digits")))
        };
        let cpr = [num(&mut port, 'a', 1)?, num(&mut port, 'a', 2)?];
        let timer_hz = num(&mut port, 'b', 1)?;
        let g = |p: &mut P, ch: u8| -> Result<f64> {
            let r = talk(p, 'g', ch, "")?;
            u32::from_str_radix(r.trim(), 16).map(|v| v as f64).map_err(|_| Error::Mount(format!(":g{ch} answered {r:?}")))
        };
        let ratio = [g(&mut port, 1)?.max(1.0), g(&mut port, 2)?.max(1.0)];
        if cpr.iter().any(|c| *c < 1000.0) || timer_hz < 1000.0 {
            return Err(Error::Mount(format!("the board gave counts per revolution {cpr:?} and a timer clock of {timer_hz}: not plausible")));
        }
        // INDI's EQMod moves its Dec reference for axes of more than about 11 million counts per turn, which overflow its own layout; this driver
        // counts from home (+-half a turn), so it works up to 2^24 counts per turn. Beyond that the counter cannot say where the axis is.
        if cpr.iter().any(|c| *c > MAX_CPR) {
            return Err(Error::Mount(format!("the board gave {cpr:?} counts per revolution: more than the 24-bit position counter can hold for half a turn either side of home; this driver cannot point such a mount yet (please report it)")));
        }
        let mut m = SkyWatcher { port, device: device.into(), model, cpr, timer_hz, ratio, ha0_hours: HOME_HA_HOURS, dec0_deg: 90.0, site: None, clock: None, tracking: false, rate: TrackingRate::Sidereal, guide_ra: 0.0 };
        for ch in [1u8, 2] {
            if !m.status(ch)?.initialised { talk(&mut m.port, 'F', ch, "")?; }
        }
        if let Ok(s) = m.state() { m.tracking = s.tracking.unwrap_or(false); }
        Ok(m)
    }

    fn status(&mut self, ch: u8) -> Result<AxisStatus> {
        let r = talk(&mut self.port, 'f', ch, "")?;
        parse_status(&r).ok_or_else(|| Error::Mount(format!(":f{ch} answered {r:?}, expected three hex digits")))
    }

    fn counts(&mut self, ch: u8) -> Result<i64> {
        let r = talk(&mut self.port, 'j', ch, "")?;
        dec_pos(&r).ok_or_else(|| Error::Mount(format!(":j{ch} answered {r:?}, expected six hex digits")))
    }

    fn deg_per_count(&self, ch: u8) -> f64 { 360.0 / self.cpr[ch as usize - 1] }

    /// The unix time now, from the clock the app sent (and the time since).
    fn now_unix(&self) -> Option<f64> { self.clock.map(|(u, at)| u + at.elapsed().as_secs_f64()) }

    fn lst_hours(&self) -> Option<f64> {
        let (_, lon) = self.site?;
        Some((gmst_hours(self.now_unix()?) + lon / 15.0).rem_euclid(24.0))
    }

    /// Stops an axis and waits (up to two seconds) for it to be at rest: the controller wants a full stop before the mode is changed.
    fn stop_axis(&mut self, ch: u8) -> Result<()> {
        if !self.status(ch)?.running { return Ok(()); }
        talk(&mut self.port, 'K', ch, "")?;
        for _ in 0..20 {
            if !self.status(ch)?.running { return Ok(()); }
            std::thread::sleep(Duration::from_millis(100));
        }
        Err(Error::Mount(format!("axis {ch} did not stop within two seconds")))
    }

    /// The T1 preset and whether the axis must run in high speed mode, for a speed in degrees per second.
    fn preset(&self, ch: u8, deg_per_s: f64) -> Result<(u32, bool)> {
        let cps = deg_per_s.abs() * self.cpr[ch as usize - 1] / 360.0;
        if cps < 1e-6 { return Err(Error::Mount("a speed of zero has no timer preset".into())); }
        let fast = deg_per_s.abs() > HIGH_SPEED_FROM * 360.0 / SIDEREAL_DAY_S;
        let raw = self.timer_hz / cps * if fast { self.ratio[ch as usize - 1] } else { 1.0 };
        Ok((raw.round().clamp(2.0, 16_777_215.0) as u32, fast))
    }

    /// Starts an axis in speed mode: `deg_per_s` is signed, positive in the tracking direction of the axis.
    fn run_speed(&mut self, ch: u8, deg_per_s: f64, forward_char: char) -> Result<()> {
        self.stop_axis(ch)?;
        let (preset, fast) = self.preset(ch, deg_per_s)?;
        let dir = if deg_per_s >= 0.0 { forward_char } else if forward_char == '0' { '1' } else { '0' };
        talk(&mut self.port, 'G', ch, &format!("{}{dir}", if fast { '3' } else { '1' }))?;
        talk(&mut self.port, 'I', ch, &enc24(preset))?;
        talk(&mut self.port, 'J', ch, "")?;
        Ok(())
    }

    /// Moves an axis by `steps` counts in Go to mode, the way INDI's EQMod does it (`Skywatcher::SlewTo`): a move of more than
    /// `LOW_SPEED_MARGIN` counts runs in high speed Go to (`:G0`) at the fastest timer preset, a shorter one in low speed Go to (`:G2`) at a slow
    /// preset; the speed preset is always sent (`:I`), as the board otherwise keeps the last one, which after tracking is the sidereal rate; the
    /// brake point is a tenth of the move, at most 3200 counts at high speed and 200 at low speed.
    fn goto_axis(&mut self, ch: u8, steps: i64) -> Result<()> {
        self.stop_axis(ch)?;
        if steps == 0 { return Ok(()); }
        let n = steps.unsigned_abs().min(0xFF_FFFF);
        let high = n > LOW_SPEED_MARGIN;
        let dir = if steps > 0 { '0' } else { '1' };
        let (mode, preset, brake) = if high { ('0', GOTO_PRESET_HIGH, (n / 10).min(3_200)) } else { ('2', GOTO_PRESET_LOW, (n / 10).min(200)) };
        talk(&mut self.port, 'G', ch, &format!("{mode}{dir}"))?;
        talk(&mut self.port, 'I', ch, &enc24(preset))?;
        talk(&mut self.port, 'H', ch, &enc24(n as u32))?;
        talk(&mut self.port, 'M', ch, &enc24(brake as u32))?;
        talk(&mut self.port, 'J', ch, "")?;
        Ok(())
    }

    /// The tracking speed of the RA axis, in degrees per second (the sky rate plus the guide rate).
    fn ra_track_deg_s(&self) -> f64 { (rate_multiple(self.rate) + self.guide_ra) * 360.0 / SIDEREAL_DAY_S }

    /// The sky position the two axes' counts stand for.
    fn sky_position(&self, c1: i64, c2: i64) -> Option<(f64, f64)> {
        let lst = self.lst_hours()?;
        let a1 = RA_SIGN * c1 as f64 * self.deg_per_count(1);
        let a2 = DEC_SIGN * c2 as f64 * self.deg_per_count(2);
        let (mut ha, dec) = (self.ha0_hours + a1 / 15.0, self.dec0_deg - a2.abs());
        // past the pole (the Dec axis turned the other way) the telescope is on the other side of the pier: a half turn of hour angle
        if a2 < 0.0 { ha += 12.0; }
        Some(((lst - ha).rem_euclid(24.0), dec))
    }

    /// The counts that point at a place in the sky, choosing of the two ways to reach it the one that turns the RA axis less from where it is.
    fn counts_for(&self, ra_hours: f64, dec_deg: f64, now: (i64, i64)) -> Option<(i64, i64)> {
        let ha = (self.lst_hours()? - ra_hours).rem_euclid(24.0);
        let theta2 = (self.dec0_deg - dec_deg).clamp(0.0, 180.0);
        let cands = [(ha, theta2), (ha + 12.0, -theta2)];
        let mut best: Option<(f64, i64, i64)> = None;
        for (h, t2) in cands {
            let a1 = wrap_deg((h - self.ha0_hours) * 15.0) * RA_SIGN;
            let c1 = (a1 / self.deg_per_count(1)).round() as i64;
            let c2 = (t2 * DEC_SIGN / self.deg_per_count(2)).round() as i64;
            let turn = (c1 - now.0).abs() as f64 * self.deg_per_count(1);
            if best.map_or(true, |b| turn < b.0) { best = Some((turn, c1, c2)); }
        }
        best.map(|(_, a, b)| (a, b))
    }
}

impl<P: Port> Drop for SkyWatcher<P> {
    fn drop(&mut self) {
        // leaves the motors as they are for tracking, but ends anything else: a Go to is cancelled, a pad move stops
        let _ = self.stop();
    }
}

impl<P: Port> Mount for SkyWatcher<P> {
    fn link(&self) -> Option<LinkInfo> { Some(LinkInfo { kind: "usb", up: true }) }

    fn info(&self) -> String { format!("{} on {} (beta)", self.model, self.device) }

    fn slew_speeds(&self) -> Vec<f64> { SPEEDS.to_vec() }

    fn slewing_speed_supported(&self, speed: RadPerSec) -> bool {
        let m = (speed.0 / SIDEREAL_RATE.0).abs();
        SPEEDS.iter().any(|s| (m / s - 1.0).abs() <= 0.01)
    }

    /// Both axes' status (`:f`) and counts (`:j`): at home when both are at their starting counts, slewing when an axis runs a Go to.
    fn state(&mut self) -> Result<MountState> {
        let (s1, s2) = (self.status(1)?, self.status(2)?);
        let (c1, c2) = (self.counts(1)?, self.counts(2)?);
        let slewing = (s1.running && !s1.speed_mode) || (s2.running && !s2.speed_mode) || (s2.running && s2.fast) || (s1.running && s1.fast);
        self.tracking = s1.running && s1.speed_mode && !s1.fast;
        let at_home = c1.abs() as f64 * self.deg_per_count(1) < 0.1 && c2.abs() as f64 * self.deg_per_count(2) < 0.1;
        Ok(MountState { tracking: Some(self.tracking), slewing: Some(slewing), at_home: Some(at_home), park: Some(ParkState::Unparked), alt_az: Some(false) })
    }

    fn equatorial(&mut self) -> Result<Option<(f64, f64)>> {
        let (c1, c2) = (self.counts(1)?, self.counts(2)?);
        Ok(self.sky_position(c1, c2))
    }

    /// The motor controller has no clock or site: the app's are kept here, and the pointing is worked out from them.
    fn set_site_time(&mut self, st: &SiteTime) -> Result<()> {
        self.site = Some((st.latitude_deg, st.longitude_east_deg));
        self.clock = Some((st.unix_secs as f64, Instant::now()));
        Ok(())
    }

    /// A Go to: both axes, in the mode and direction the distance asks for, to counts worked out from the site and the time. Refused below the horizon.
    fn goto_equatorial(&mut self, ra_hours: f64, dec_deg: f64) -> Result<()> {
        let (lat, _) = self.site.ok_or_else(|| Error::Mount("this mount has no clock or site of its own: send the site and time first (Aim tab)".into()))?;
        let lst = self.lst_hours().ok_or_else(|| Error::Mount("no time yet: send the site and time first".into()))?;
        let alt = altitude_deg(lat, (lst - ra_hours).rem_euclid(24.0), dec_deg);
        if alt < MIN_ALTITUDE_DEG {
            return Err(Error::Mount(format!("the target is at {alt:.0} degrees altitude: this beta driver refuses to point below {MIN_ALTITUDE_DEG:.0}")));
        }
        let now = (self.counts(1)?, self.counts(2)?);
        let (t1, t2) = self.counts_for(ra_hours, dec_deg, now).ok_or_else(|| Error::Mount("no site or time to point from".into()))?;
        for (ch, from, to) in [(1u8, now.0, t1), (2u8, now.1, t2)] {
            self.goto_axis(ch, to - from)?;
        }
        self.tracking = false;
        Ok(())
    }

    /// Makes where the mount points now the given place, by moving the model's two offsets: nothing moves.
    fn sync_equatorial(&mut self, ra_hours: f64, dec_deg: f64) -> Result<()> {
        let lst = self.lst_hours().ok_or_else(|| Error::Mount("no site or time yet: send them first".into()))?;
        let (c1, c2) = (self.counts(1)?, self.counts(2)?);
        let a1 = RA_SIGN * c1 as f64 * self.deg_per_count(1);
        let a2 = DEC_SIGN * c2 as f64 * self.deg_per_count(2);
        let ha = (lst - ra_hours).rem_euclid(24.0);
        // the hour angle the RA axis stands for, undoing the half turn of a telescope that is past the pole
        self.ha0_hours = ha - a1 / 15.0 - if a2 < 0.0 { 12.0 } else { 0.0 };
        self.dec0_deg = dec_deg + a2.abs();
        Ok(())
    }

    fn can_sync(&self) -> bool { true }

    /// Home is the counts the mount started from: a Go to zero on both axes.
    fn go_home(&mut self) -> Result<()> {
        let now = (self.counts(1)?, self.counts(2)?);
        for (ch, from) in [(1u8, now.0), (2u8, now.1)] {
            self.goto_axis(ch, -from)?;
        }
        self.tracking = false;
        Ok(())
    }

    fn set_tracking(&mut self, enabled: bool) -> Result<()> {
        if enabled {
            let v = self.ra_track_deg_s();
            self.run_speed(1, v, TRACK_DIR)?;
        } else {
            self.stop_axis(1)?;
        }
        self.tracking = enabled;
        Ok(())
    }

    /// Takes effect at once when the mount is tracking (a new timer preset), otherwise at the next start.
    fn set_tracking_rate(&mut self, rate: TrackingRate) -> Result<()> {
        self.rate = rate;
        if self.tracking {
            let (preset, fast) = self.preset(1, self.ra_track_deg_s())?;
            if !fast { talk(&mut self.port, 'I', 1, &enc24(preset))?; }
        }
        Ok(())
    }

    /// A guide speed on RA is added to the tracking speed (a new preset while it runs); on Dec the axis runs slowly in the direction asked.
    fn guide(&mut self, a1: RadPerSec, a2: RadPerSec) -> Result<()> {
        if !(a1.is_zero() && a2.is_zero()) && !self.tracking { return Err(Error::Mount("cannot guide when tracking is disabled".into())); }
        self.guide_ra = a1.0 / SIDEREAL_RATE.0;
        if self.tracking {
            let (preset, fast) = self.preset(1, self.ra_track_deg_s())?;
            if !fast { talk(&mut self.port, 'I', 1, &enc24(preset))?; }
        }
        if a2.is_zero() {
            if self.status(2)?.running { talk(&mut self.port, 'K', 2, "")?; }
        } else {
            let v = a2.0 / SIDEREAL_RATE.0 * 360.0 / SIDEREAL_DAY_S;
            self.run_speed(2, v, '0')?;
        }
        Ok(())
    }

    fn slew(&mut self, axis: Axis, speed: SlewSpeed) -> Result<()> {
        let ch = if axis == Axis::Primary { 1u8 } else { 2 };
        if speed.is_zero() {
            self.stop_axis(ch)?;
            // an RA pad move ends back at the tracking speed the mount had
            if ch == 1 && self.tracking { let v = self.ra_track_deg_s(); self.run_speed(1, v, TRACK_DIR)?; }
            return Ok(());
        }
        let mult = match speed { SlewSpeed::Max(_) => *SPEEDS.last().unwrap(), SlewSpeed::Specific(s) => (s.0 / SIDEREAL_RATE.0).abs() };
        if !SPEEDS.iter().any(|s| (mult / s - 1.0).abs() <= 0.01) { return Err(Error::Unsupported("slewing speed".into())); }
        let deg_s = mult * 360.0 / SIDEREAL_DAY_S * if speed.positive() { 1.0 } else { -1.0 };
        // RA positive is west (the tracking direction); Dec positive is north, which is towards the pole of the pointing model
        let forward = if ch == 1 { TRACK_DIR } else { '1' };
        self.run_speed(ch, deg_s, forward)
    }

    /// Stops both axes; a tracking mount is put back to tracking by the caller (the engine does, after its own moves).
    fn stop(&mut self) -> Result<()> {
        for ch in [1u8, 2] {
            if self.status(ch).map(|s| s.running).unwrap_or(false) { let _ = talk(&mut self.port, 'K', ch, ""); }
        }
        self.tracking = false;
        Ok(())
    }

    /// A read-only question by name: `e1` (board version), `a1`, `a2`, `b1`, `g1`, `g2`, `f1`, `f2`, `j1`, `j2`, `D1`: for finding out on a real mount.
    fn query(&mut self, what: &str) -> Result<String> {
        let b = what.as_bytes();
        let ok = b.len() == 2 && matches!(b[0], b'e' | b'a' | b'b' | b'g' | b'f' | b'j' | b'D' | b'h' | b'i' | b'k') && matches!(b[1], b'1' | b'2') && !(b[0] == b'k');
        if !ok { return Err(Error::Invalid(format!("{what} is not one of the questions allowed: e a b g f j D h i, then 1 or 2"))); }
        talk(&mut self.port, b[0] as char, b[1] - b'0', "")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    struct Mock { written: String, replies: VecDeque<u8> }
    impl Port for Mock {}
    impl Read for Mock {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            match self.replies.pop_front() {
                Some(b) => { buf[0] = b; Ok(1) }
                None => Err(std::io::ErrorKind::TimedOut.into()),
            }
        }
    }
    impl Write for Mock {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> { self.written.push_str(&String::from_utf8_lossy(b)); Ok(b.len()) }
        fn flush(&mut self) -> std::io::Result<()> { Ok(()) }
    }

    /// 9024000 counts per revolution (an EQ6-R class figure), a 64 MHz... timer of 1,500,000 counts per second, 32 steps per tick, both axes initialised.
    fn connect_replies() -> String {
        // :e1 :a1 :a2 :b1 :g1 :g2, then :f1 :f2 (initialised, stopped), then :f1 :f2 :j1 :j2 (state read at the end of new)
        let cpr = enc24(9_024_000);
        let tmr = enc24(1_500_000);
        format!("=000700\r={cpr}\r={cpr}\r={tmr}\r=20\r=20\r=101\r=101\r=101\r=101\r={}\r={}\r", enc_pos(0), enc_pos(0))
    }

    fn mount(extra: &str) -> SkyWatcher<Mock> {
        SkyWatcher::new(Mock { written: String::new(), replies: format!("{}{extra}", connect_replies()).bytes().collect() }, "mock").unwrap()
    }

    fn site(m: &mut SkyWatcher<Mock>) {
        // latitude 30 north, longitude 0, a time at which the local sidereal time is known: 2026-11-30 00:00:00 UTC
        m.set_site_time(&SiteTime { latitude_deg: 30.0, longitude_east_deg: 0.0, unix_secs: 1_795_996_800, utc_offset_minutes: 0 }).unwrap();
    }

    #[test]
    fn the_numbers_are_little_endian_and_positions_are_offset() {
        assert_eq!(enc24(0x123456), "563412");
        assert_eq!(dec24("563412"), Some(0x123456));
        assert_eq!(enc_pos(0), "000080");
        assert_eq!(enc_pos(0x12), "120080");
        assert_eq!(dec_pos("341280"), Some(0x1234));
        assert_eq!(dec_pos(&enc_pos(-5000)), Some(-5000));
        assert_eq!(dec24("12"), None);
    }

    #[test]
    fn connecting_asks_the_board_and_changes_nothing() {
        let m = mount("");
        assert!(m.info().starts_with("Sky-Watcher EQ6"), "{}", m.info());
        assert_eq!(m.cpr, [9_024_000.0; 2]);
        assert_eq!(m.ratio, [32.0; 2]);
        assert!(m.port.written.starts_with(":e1\r:a1\r:a2\r:b1\r:g1\r:g2\r:f1\r:f2\r"), "{:?}", m.port.written);
        assert!(!m.port.written.contains(":J") && !m.port.written.contains(":G") && !m.port.written.contains(":K"));
        assert!(!m.tracking);
    }

    #[test]
    fn a_port_that_does_not_answer_or_answers_as_something_else_says_so() {
        let e = SkyWatcher::new(Mock { written: String::new(), replies: VecDeque::new() }, "mock").err().expect("must fail");
        assert!(e.to_string().contains("Sky-Watcher"), "{e}");
        let e = SkyWatcher::new(Mock { written: String::new(), replies: "=ZZ\r".bytes().collect() }, "mock").err().expect("must fail");
        assert!(e.to_string().contains("six hex digits"), "{e}");
        let e = SkyWatcher::new(Mock { written: String::new(), replies: "On-Step#".bytes().collect() }, "mock").err().expect("must fail");
        assert!(e.to_string().contains("Sky-Watcher"), "{e}");
    }

    #[test]
    fn an_error_answer_gives_the_controllers_reason() {
        let mut m = mount("!2\r");
        let e = talk(&mut m.port, 'G', 1, "10").unwrap_err();
        assert!(e.to_string().contains("not stopped"), "{e}");
    }

    #[test]
    fn the_status_digits_are_read_per_axis() {
        let s = parse_status("101").unwrap();
        assert!(s.speed_mode && !s.ccw && !s.fast && !s.running && s.initialised);
        let s = parse_status("771").unwrap();
        assert!(s.speed_mode && s.ccw && s.fast && s.running && s.blocked);
        assert!(parse_status("10").is_none() && parse_status("1x1").is_none());
    }

    #[test]
    fn the_timer_preset_follows_the_documents_formula_and_uses_high_speed_above_128x() {
        let m = mount("");
        // sidereal: counts per second = 9,024,000 / 86164.09 = 104.73; preset = 1,500,000 / 104.73
        let (p, fast) = m.preset(1, 360.0 / SIDEREAL_DAY_S).unwrap();
        assert!(!fast && (p as f64 - 1_500_000.0 / (9_024_000.0 / SIDEREAL_DAY_S)).abs() < 1.0, "{p}");
        // 400x sidereal: faster than the limit, so the preset is multiplied by the high speed ratio
        let (p2, fast2) = m.preset(1, 400.0 * 360.0 / SIDEREAL_DAY_S).unwrap();
        assert!(fast2 && (p2 as f64 - 32.0 * 1_500_000.0 / (400.0 * 9_024_000.0 / SIDEREAL_DAY_S)).abs() < 1.0, "{p2}");
        assert!(m.preset(1, 0.0).is_err());
    }

    #[test]
    fn tracking_stops_the_axis_sets_the_mode_the_preset_and_starts_it() {
        // :f1 (stopped) in stop_axis, then G, I, J
        let mut m = mount("=101\r=\r=\r=\r");
        m.port.written.clear();
        m.set_tracking(true).unwrap();
        let w = m.port.written.clone();
        assert!(w.starts_with(":f1\r:G110\r:I1"), "{w}");
        assert!(w.ends_with(":J1\r"), "{w}");
        assert!(m.tracking);
    }

    #[test]
    fn a_running_axis_is_stopped_and_waited_for_before_the_mode_changes() {
        // running, then (after :K1) stopped
        let mut m = mount("=111\r=\r=101\r=\r=\r=\r");
        m.port.written.clear();
        m.set_tracking(true).unwrap();
        assert!(m.port.written.starts_with(":f1\r:K1\r:f1\r:G110\r"), "{}", m.port.written);
    }

    #[test]
    fn home_is_the_pole_and_the_position_is_worked_out_from_the_site_and_the_time() {
        let mut m = mount(&format!("={}\r={}\r", enc_pos(0), enc_pos(0)));
        site(&mut m);
        let (ra, dec) = m.equatorial().unwrap().unwrap();
        assert!((dec - 90.0).abs() < 1e-9, "{dec}");
        let lst = m.lst_hours().unwrap();
        // home stands for the hour angle -6h: right ascension is the sidereal time plus six hours
        assert!((ra - (lst + 6.0).rem_euclid(24.0)).abs() < 1e-3, "{ra} {lst}");
        // without a site there is no pointing to give
        let mut m = mount(&format!("={}\r={}\r", enc_pos(0), enc_pos(0)));
        assert_eq!(m.equatorial().unwrap(), None);
    }

    #[test]
    fn a_goto_refuses_without_a_site_and_below_the_horizon_and_moves_nothing() {
        let mut m = mount("");
        m.port.written.clear();
        assert!(m.goto_equatorial(1.0, 1.0).unwrap_err().to_string().contains("site and time"));
        site(&mut m);
        let lst = m.lst_hours().unwrap();
        // the opposite side of the sky from the zenith at latitude 30: hour angle 12h, declination -80
        let e = m.goto_equatorial((lst + 12.0).rem_euclid(24.0), -80.0).unwrap_err();
        assert!(e.to_string().contains("below"), "{e}");
        assert_eq!(m.port.written, "");
    }

    #[test]
    fn a_goto_sets_mode_distance_and_brake_on_each_axis_and_starts_them() {
        // positions 0,0 (read), then each axis: status (stopped), and a bare = for each of the five commands
        let mut m = mount(&format!("={}\r={}\r=101\r=\r=\r=\r=\r=\r=101\r=\r=\r=\r=\r=\r", enc_pos(0), enc_pos(0)));
        site(&mut m);
        let lst = m.lst_hours().unwrap();
        // on the meridian at declination 60: the hour angle is 0, so 6 hours from home
        m.port.written.clear();
        m.goto_equatorial(lst, 60.0).unwrap();
        let w = m.port.written.clone();
        // long moves: high speed Go to, forward, at the fastest preset (6), the brake a tenth of the move capped at 3200 (as INDI's EQMod)
        assert!(w.contains(":G100\r:I1060000\r:H1") && w.contains(&format!(":M1{}\r:J1\r", enc24(3_200))), "{w}");
        assert!(w.contains(":G200\r:I2060000\r:H2") && w.contains(":J2\r"), "{w}");
        // the RA axis turns 90 degrees (a quarter of the counts per revolution), the Dec axis 30 degrees
        assert!(w.contains(&format!(":H1{}\r", enc24(2_256_000))), "{w}");
        assert!(w.contains(&format!(":H2{}\r", enc24(752_000))), "{w}");
        assert!(!m.tracking);
    }

    #[test]
    fn a_short_move_runs_in_low_speed_goto_with_a_small_brake() {
        let mut m = mount("=101\r=\r=\r=\r=\r=\r");
        m.port.written.clear();
        m.goto_axis(2, -5_000).unwrap();
        assert_eq!(m.port.written, format!(":f2\r:G221\r:I2120000\r:H2{}\r:M2{}\r:J2\r", enc24(5_000), enc24(200)));
    }

    #[test]
    fn sync_moves_the_models_offsets_and_nothing_else() {
        let mut m = mount(&format!("={}\r={}\r={}\r={}\r", enc_pos(0), enc_pos(0), enc_pos(0), enc_pos(0)));
        site(&mut m);
        let lst = m.lst_hours().unwrap();
        m.port.written.clear();
        // the telescope at home is told it points at the meridian, declination 40
        m.sync_equatorial(lst, 40.0).unwrap();
        assert_eq!(m.port.written, ":j1\r:j2\r");
        let (ra, dec) = m.equatorial().unwrap().unwrap();
        assert!((ra - lst).abs() < 1e-3 && (dec - 40.0).abs() < 1e-6, "{ra} {dec}");
        assert!(m.can_sync());
    }

    #[test]
    fn the_pad_speed_and_direction_and_stop() {
        let mut m = mount("=101\r=\r=\r=\r=111\r=\r=101\r");
        m.port.written.clear();
        m.slew(Axis::Primary, SlewSpeed::Specific(RadPerSec(8.0 * SIDEREAL_RATE.0))).unwrap();
        assert!(m.port.written.starts_with(":f1\r:G110\r:I1") && m.port.written.ends_with(":J1\r"), "{}", m.port.written);
        m.port.written.clear();
        m.slew(Axis::Primary, SlewSpeed::zero()).unwrap();
        assert!(m.port.written.starts_with(":f1\r:K1\r"), "{}", m.port.written);
        assert!(m.slew(Axis::Primary, SlewSpeed::Specific(RadPerSec(3.0 * SIDEREAL_RATE.0))).is_err());
        assert_eq!(m.slew_speeds().len(), 8);
        assert!(m.slewing_speed_supported(RadPerSec(16.0 * SIDEREAL_RATE.0)) && !m.slewing_speed_supported(RadPerSec(3.0 * SIDEREAL_RATE.0)));
    }

    #[test]
    fn only_a_short_list_of_questions_is_allowed() {
        let mut m = mount("=000700\r");
        assert_eq!(m.query("e1").unwrap(), "000700");
        assert!(m.query("J1").is_err());
        assert!(m.query("e3").is_err());
    }

    #[test]
    fn the_sidereal_time_is_right() {
        // 2000-01-01 12:00 UTC: GMST is 18.697374558 hours
        assert!((gmst_hours(946_728_000.0) - 18.697_374_558).abs() < 1e-4);
        assert!(model_from_version("000700").unwrap().contains("EQ6"));
        assert!(model_from_version("0007FE").unwrap().contains("mount type FE"));
        assert!(model_from_version("00").is_none());
    }
}
