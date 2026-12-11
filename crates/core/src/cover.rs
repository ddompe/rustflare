//! Flat cover abstraction: a motorised cap over the front of the telescope, with or without a light panel behind it for flats (a Gemini
//! flip-flat, an Alnitak Flip-Flat). ASCOM calls the same device a CoverCalibrator.
//!
//! Like the other devices, a driver is blocking and is called from the engine thread only. Opening and closing start the motion and return:
//! `state()` says when the cap is there.

use crate::Result;
use serde::Serialize;

/// A flat cover a driver found.
#[derive(Clone, Debug, PartialEq, Serialize, schemars::JsonSchema)]
pub struct FlatCoverInfo {
    pub driver: String,
    pub id: String,
    pub name: String,
}

/// Where the cap is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CapState {
    Closed,
    Open,
    Moving,
    /// The device gave up on a move (a Gemini reports a time-out when the cap did not reach its end).
    Stuck,
    Unknown,
}

/// What the cover reports.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, schemars::JsonSchema)]
pub struct FlatCoverState {
    pub cap: CapState,
    /// The light panel is lit (always false on a cover without one).
    pub light_on: bool,
    /// The light's brightness, from 0 to `brightness_max()`, when the device says.
    pub brightness: Option<u32>,
}

pub trait FlatCover: Send {
    /// The model ("Gemini flat panel Pro"): what it is called on the screen and in the logs.
    fn name(&self) -> String;
    /// Whether it has a light panel.
    fn has_light(&self) -> bool { false }
    /// The highest brightness the light takes (0 without a light).
    fn brightness_max(&self) -> u32 { 0 }
    fn state(&mut self) -> Result<FlatCoverState>;
    /// Starts opening (`true`) or closing (`false`) the cap and returns.
    fn set_cap(&mut self, open: bool) -> Result<()>;
    /// Switches the light panel on or off.
    fn set_light(&mut self, _on: bool) -> Result<()> { Err(crate::Error::Unsupported("a light on this cover".into())) }
    /// Sets the light's brightness (0 to `brightness_max()`).
    fn set_brightness(&mut self, _value: u32) -> Result<()> { Err(crate::Error::Unsupported("a light on this cover".into())) }
}

pub trait FlatCoverDriver: Send + Sync {
    fn name(&self) -> &'static str;
    fn enumerate(&self) -> Result<Vec<FlatCoverInfo>>;
    fn open(&self, id: &str) -> Result<Box<dyn FlatCover>>;
}
