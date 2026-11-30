//! The Gemini Astro focuser (geminiastro.cc, "Automatic Astro Focuser Pro", sold as the Gemini EAF) over its USB serial port (a CH340/CH341).
//!
//! **Never tried on a real focuser.** Written from the MyFocuserPro2 protocol, which INDI's `indi_myfocuserpro2_focus` driver (indilib/indi,
//! `drivers/focuser/myfocuserpro2.cpp`) speaks and whose driver list names the Gemini EAF as a MyFocuserPro2 device; the vendor's firmware (read as
//! data, not run) builds its answers with the same `letter, number, #` patterns. The Gemini firmware may differ from the stock one: the probe
//! (`scripts/probe-gemini-eaf.py`) and the first connection tell. Mock-port tested.
//!
//! The protocol: every command is `:NN#` or `:NN<number>#`, an answer is a letter and a number and `#`. No answer is given to a move (`:05<position>#`), a halt
//! (`:27#`) or a setting. `:00#` position (`P<n>#`), `:01#` moving (`I0#` or `I1#`), `:03#` firmware (`F<n>#`), `:06#` temperature (`Z<degrees>#`), `:08#` the
//! maximum position (`M<n>#`), `:13#` reversed (`R0#` or `R1#`), `:78#` backlash in steps (`6<n>#`), `:83#` a temperature probe is fitted (`c1#`).

use rustflare_core::{Error, Focuser, FocuserDriver, FocuserInfo, FocuserSettings, FocuserState, Result};
use std::io::{Read, Write};
use std::time::Duration;

const BAUDS: [u32; 2] = [115_200, 9_600];
const TIMEOUT: Duration = Duration::from_millis(1_500);
/// The longest position the `:07<position>#` command can set (six digits).
const HARDWARE_MAX: u32 = 999_999;

/// A serial line. `discard` throws away what arrived without being asked for (a late answer must not be read as the answer to the next question).
pub trait Line: Read + Write + Send {
    fn discard(&mut self) {}
}

impl Line for Box<dyn serialport::SerialPort> {
    fn discard(&mut self) {
        let _ = self.clear(serialport::ClearBuffer::Input);
    }
}

/// Sends a command; with `reply` reads up to the closing `#` and returns the text before it.
fn talk<L: Line>(port: &mut L, cmd: &str, reply: bool) -> Result<String> {
    port.discard();
    port.write_all(cmd.as_bytes()).map_err(|e| Error::Focuser(format!("write {cmd}: {e}")))?;
    if !reply {
        return Ok(String::new());
    }
    let mut buf = Vec::new();
    loop {
        let mut b = [0u8; 1];
        port.read_exact(&mut b).map_err(|e| Error::Focuser(format!("{cmd}: no answer ({e})")))?;
        if b[0] == b'#' {
            break;
        }
        buf.push(b[0]);
        if buf.len() > 64 {
            return Err(Error::Focuser("answer too long".into()));
        }
    }
    Ok(String::from_utf8_lossy(&buf).trim().to_string())
}

/// The number after the letter an answer starts with (`P1234` with `P` gives 1234).
fn after(answer: &str, letter: char) -> Option<f64> {
    answer.strip_prefix(letter)?.trim().parse::<f64>().ok()
}

pub struct Gemini<L: Line> {
    port: L,
    firmware: u32,
    probe: bool,
    path: String,
}

impl<L: Line> Gemini<L> {
    /// Asks `:03#` first: a focuser answers `F<firmware>#`. Nothing moves.
    pub fn new(mut port: L, path: &str) -> Result<Self> {
        let a = talk(&mut port, ":03#", true).map_err(|e| Error::Focuser(format!("{e}: is this the Gemini focuser's serial port?")))?;
        let firmware = after(&a, 'F').ok_or_else(|| Error::Focuser(format!("a MyFocuserPro2 style focuser answers :03# with F and its firmware, this answered {a:?}")))? as u32;
        let probe = talk(&mut port, ":83#", true).ok().and_then(|a| after(&a, 'c')).is_some_and(|v| v >= 1.0);
        Ok(Gemini { port, firmware, probe, path: path.into() })
    }

    fn number(&mut self, cmd: &str, letter: char) -> Result<f64> {
        let a = talk(&mut self.port, cmd, true)?;
        after(&a, letter).ok_or_else(|| Error::Focuser(format!("{cmd} answered {a:?}, expected {letter} and a number")))
    }
}

impl<L: Line> Focuser for Gemini<L> {
    fn name(&self) -> String { "Gemini EAF".into() }

    fn firmware(&self) -> Option<String> { Some(self.firmware.to_string()) }

    fn hardware_max_step(&self) -> u32 { HARDWARE_MAX }

    fn state(&mut self) -> Result<FocuserState> {
        let position = self.number(":00#", 'P')?.max(0.0) as u32;
        let moving = self.number(":01#", 'I')? >= 1.0;
        let temperature_c = if self.probe { self.number(":06#", 'Z').ok().filter(|t| *t > -100.0 && *t < 100.0) } else { None };
        Ok(FocuserState { position, moving, hand_control: false, temperature_c })
    }

    /// `:05<position>#` sets the target and starts the move; it has no answer.
    fn move_to(&mut self, step: u32) -> Result<()> {
        let max = self.number(":08#", 'M')? as u32;
        if step > max.min(HARDWARE_MAX) {
            return Err(Error::Focuser(format!("{step} is beyond the focuser's maximum of {max}")));
        }
        talk(&mut self.port, &format!(":05{step}#"), false).map(|_| ())
    }

    /// `:27#` halts the motor.
    fn halt(&mut self) -> Result<()> {
        talk(&mut self.port, ":27#", false).map(|_| ())
    }

    fn settings(&mut self) -> Result<FocuserSettings> {
        let max_step = self.number(":08#", 'M')? as u32;
        let reverse = self.number(":13#", 'R')? >= 1.0;
        let backlash = self.number(":78#", '6').unwrap_or(0.0).max(0.0) as u32;
        Ok(FocuserSettings { max_step, backlash, reverse, beep: false })
    }

    /// The maximum (`:07<six digits>#`), the backlash in steps for both directions with its switches (`:77`, `:79`, `:73`, `:75`) and the direction (`:14<0|1>#`).
    fn set_settings(&mut self, s: &FocuserSettings) -> Result<()> {
        if s.max_step == 0 || s.max_step > HARDWARE_MAX {
            return Err(Error::Focuser(format!("the maximum must be between 1 and {HARDWARE_MAX}")));
        }
        talk(&mut self.port, &format!(":07{:06}#", s.max_step), false)?;
        let on = if s.backlash > 0 { '1' } else { '0' };
        talk(&mut self.port, &format!(":77{}#", s.backlash), false)?;
        talk(&mut self.port, &format!(":79{}#", s.backlash), false)?;
        talk(&mut self.port, &format!(":73{on}#"), false)?;
        talk(&mut self.port, &format!(":75{on}#"), false)?;
        talk(&mut self.port, &format!(":14{}#", u8::from(s.reverse)), false).map(|_| ())
    }

    /// `:31<position>#`: the position the focuser is at now is called this (nothing moves).
    fn set_position(&mut self, position: u32) -> Result<()> {
        talk(&mut self.port, &format!(":31{position}#"), false).map(|_| ())
    }
}

pub struct GeminiDriver;

/// The serial ports that could be this focuser: a CH340/CH341 adapter (USB id 1a86) among `/dev/serial/by-id`. Which of them is a focuser only the
/// handshake in `open` says.
fn candidates() -> Vec<(String, String)> {
    let Ok(d) = std::fs::read_dir("/dev/serial/by-id") else { return vec![] };
    let mut v: Vec<(String, String)> = d.flatten().filter_map(|e| {
        let name = e.file_name().to_string_lossy().to_string();
        let low = name.to_lowercase();
        (low.contains("1a86") || low.contains("ch34")).then(|| (format!("/dev/serial/by-id/{name}"), name))
    }).collect();
    v.sort();
    v
}

impl FocuserDriver for GeminiDriver {
    fn name(&self) -> &'static str { "gemini" }

    /// Lists the CH340/CH341 serial ports without opening them: the focuser is confirmed when it is opened.
    fn enumerate(&self) -> Result<Vec<FocuserInfo>> {
        Ok(candidates().into_iter().map(|(path, _)| FocuserInfo { driver: "gemini".into(), id: path, name: "Gemini EAF (beta, serial port)".into() }).collect())
    }

    fn open(&self, id: &str) -> Result<Box<dyn Focuser>> {
        let mut last = String::new();
        for baud in BAUDS {
            let port = serialport::new(id, baud).timeout(TIMEOUT).open().map_err(|e| Error::Focuser(format!("opening {id}: {e}")))?;
            // a CH340 board that resets when the port opens (an Arduino) needs a moment before it listens
            std::thread::sleep(Duration::from_millis(1500));
            match Gemini::new(port, id) {
                Ok(f) => return Ok(Box::new(f)),
                Err(e) => last = e.to_string(),
            }
        }
        Err(Error::Focuser(format!("{last} (tried {} baud)", BAUDS.iter().map(|b| b.to_string()).collect::<Vec<_>>().join(" and "))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    struct Mock { written: String, replies: VecDeque<u8> }
    impl Line for Mock {}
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

    /// The handshake (`:03#` then `:83#`, a probe fitted), then `extra`.
    fn focuser(extra: &str) -> Gemini<Mock> {
        Gemini::new(Mock { written: String::new(), replies: format!("F291#c1#{extra}").bytes().collect() }, "mock").unwrap()
    }

    #[test]
    fn the_handshake_asks_for_the_firmware_and_the_probe_and_moves_nothing() {
        let f = focuser("");
        assert_eq!(f.port.written, ":03#:83#");
        assert_eq!(f.firmware(), Some("291".into()));
        assert_eq!(f.name(), "Gemini EAF");
        assert!(f.probe);
    }

    #[test]
    fn a_port_that_does_not_answer_or_answers_otherwise_says_so() {
        let e = Gemini::new(Mock { written: String::new(), replies: VecDeque::new() }, "mock").err().expect("must fail");
        assert!(e.to_string().contains("Gemini focuser's serial port"), "{e}");
        let e = Gemini::new(Mock { written: String::new(), replies: "OK#".bytes().collect() }, "mock").err().expect("must fail");
        assert!(e.to_string().contains("answers :03#"), "{e}");
    }

    #[test]
    fn the_state_is_the_position_whether_it_moves_and_the_probe_temperature() {
        let mut f = focuser("P4300#I1#Z12.50#");
        let s = f.state().unwrap();
        assert_eq!((s.position, s.moving, s.temperature_c), (4300, true, Some(12.5)));
        // no probe fitted: no temperature is asked
        let mut f = Gemini::new(Mock { written: String::new(), replies: "F291#c0#P100#I0#".bytes().collect() }, "mock").unwrap();
        let s = f.state().unwrap();
        assert_eq!((s.position, s.moving, s.temperature_c), (100, false, None));
        assert!(!f.port.written.contains(":06#"));
    }

    #[test]
    fn a_move_checks_the_maximum_then_sets_the_target_and_a_halt_stops() {
        let mut f = focuser("M8000#M8000#");
        f.port.written.clear();
        f.move_to(4300).unwrap();
        assert_eq!(f.port.written, ":08#:054300#");
        f.port.written.clear();
        f.halt().unwrap();
        assert_eq!(f.port.written, ":27#");
        let e = f.move_to(9000).unwrap_err();
        assert!(e.to_string().contains("beyond"), "{e}");
    }

    #[test]
    fn the_settings_are_read_and_written() {
        let mut f = focuser("M8000#R1#640#");
        let s = f.settings().unwrap();
        assert_eq!((s.max_step, s.reverse), (8000, true));
        // the backlash answer is a 6 and a number: "640" is 6 and 40
        assert_eq!(s.backlash, 40);
        f.port.written.clear();
        f.set_settings(&FocuserSettings { max_step: 7000, backlash: 40, reverse: false, beep: false }).unwrap();
        assert_eq!(f.port.written, ":07007000#:7740#:7940#:731#:751#:140#");
        assert!(f.set_settings(&FocuserSettings { max_step: 0, backlash: 0, reverse: false, beep: false }).is_err());
        f.port.written.clear();
        f.set_position(5000).unwrap();
        assert_eq!(f.port.written, ":315000#");
    }
}
