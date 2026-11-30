//! Focuser abstraction (an electronic focuser on the telescope's focus tube: the ZWO EAF).
//!
//! Positions are in the focuser's own steps, counted from a zero the user can set (`zero`); the dial is not in microns because the
//! step size depends on the telescope's focus tube and the gearing. Like `Camera` and `Mount`, a driver is blocking and is called from
//! the engine thread only.

use crate::Result;
use serde::Serialize;

/// A focuser a driver found.
#[derive(Clone, Debug, PartialEq, Serialize, schemars::JsonSchema)]
pub struct FocuserInfo {
    pub driver: String,
    pub id: String,
    pub name: String,
}

/// Where the focuser is and what it is doing.
#[derive(Copy, Clone, Debug, Default, PartialEq, Serialize, schemars::JsonSchema)]
pub struct FocuserState {
    pub position: u32,
    pub moving: bool,
    /// The focuser is being turned with its hand controller (the app should not fight it).
    pub hand_control: bool,
    /// The focuser's own temperature sensor, which reads the focus tube's neighbourhood and not the air; `None` when it has none.
    pub temperature_c: Option<f64>,
}

/// What the focuser keeps in itself between sessions.
#[derive(Copy, Clone, Debug, PartialEq, Serialize, schemars::JsonSchema)]
pub struct FocuserSettings {
    /// The furthest position the focuser may be sent to (at most `Focuser::hardware_max_step`): a stop short of where the draw tube would jam.
    pub max_step: u32,
    /// Steps taken extra when the direction changes, to take up the slack of the gearing.
    pub backlash: u32,
    pub reverse: bool,
    /// Whether it beeps when it moves.
    pub beep: bool,
}

pub trait Focuser: Send {
    /// The model ("ZWO EAF"): what it is called on the screen and in the logs, without version numbers or serials.
    fn name(&self) -> String;
    /// The firmware version, shown with the specs of the unit and not in its name.
    fn firmware(&self) -> Option<String> { None }
    /// The most steps the hardware can count; `FocuserSettings::max_step` is a limit set below it.
    fn hardware_max_step(&self) -> u32;
    fn state(&mut self) -> Result<FocuserState>;
    /// Starts a move to `step` (refused beyond the maximum) and returns at once: `state().moving` says when it is there.
    fn move_to(&mut self, step: u32) -> Result<()>;
    fn halt(&mut self) -> Result<()>;
    fn settings(&mut self) -> Result<FocuserSettings>;
    fn set_settings(&mut self, s: &FocuserSettings) -> Result<()>;
    /// Calls the current position `position` (a new zero: the focuser does not move).
    fn set_position(&mut self, position: u32) -> Result<()>;
}

pub trait FocuserDriver: Send + Sync {
    fn name(&self) -> &'static str;
    fn enumerate(&self) -> Result<Vec<FocuserInfo>>;
    fn open(&self, id: &str) -> Result<Box<dyn Focuser>>;
}
