//! Rotator abstraction (a motorised camera angle adjuster or field rotator: the ZWO CAA). It turns the camera, so the picture on the sensor
//! turns with it. Like the other devices a driver is blocking and is called from the engine thread only.
//!
//! Angles are in degrees. The **mechanical** angle is what the rotator reports (0 to 360 for a CAA, which cannot turn a full circle through
//! 0: it has end stops, so a move goes the long way round). The **sky position angle** is what the owner means by "the picture is at 30 degrees";
//! the app keeps the difference (the offset, per rotator, in `engine/rotator.rs`) and a driver knows nothing of it.

use crate::Result;
use serde::Serialize;

/// A rotator a driver found.
#[derive(Clone, Debug, PartialEq, Serialize, schemars::JsonSchema)]
pub struct RotatorInfo {
    pub driver: String,
    pub id: String,
    pub name: String,
}

/// What a rotator says about itself when it is read.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RotatorState {
    /// Where it is, in mechanical degrees.
    pub angle_deg: f64,
    pub moving: bool,
    /// It is being turned with its own hand control (a CAA takes an external control): `halt` cannot stop that.
    pub hand_control: bool,
}

pub trait Rotator: Send {
    /// The model ("ZWO CAA"): what it is called on the screen and in the logs.
    fn name(&self) -> String;
    /// What tells THIS rotator from another one and stays the same when it is unplugged or plugged into another port (the maker's serial number);
    /// `None` when it has none. Its saved settings are kept under it, and a reconnection finds it by it (the SDK's id changes after a
    /// re-plug). A rotator without one falls back to the key `driver/name` (`engine/rotator.rs`, ADR 0045).
    fn identity(&self) -> Option<String> { None }
    /// The firmware version, when the rotator tells.
    fn firmware(&self) -> Option<String> { None }
    /// The mechanical angles it can reach: (lowest, highest). A move outside is refused before it is sent.
    fn range(&self) -> (f64, f64) { (0.0, 360.0) }
    /// Where it is and whether it moves.
    fn state(&mut self) -> Result<RotatorState>;
    /// Starts a move to the mechanical angle `deg` and returns at once: `state()` says when it is there.
    fn move_to(&mut self, deg: f64) -> Result<()>;
    /// Starts a move by `deg` from where it is now (negative: the other way). The default reads the position and moves to the sum, which is what
    /// a driver whose own relative move has no documented sign does too.
    fn move_by(&mut self, deg: f64) -> Result<()> {
        let at = self.state()?.angle_deg;
        self.move_to(at + deg)
    }
    /// Stops a move.
    fn halt(&mut self) -> Result<()>;
    /// Whether the motor runs the other way (`None`: this rotator has no such setting).
    fn reverse(&mut self) -> Result<Option<bool>> { Ok(None) }
    fn set_reverse(&mut self, _on: bool) -> Result<()> { Err(crate::Error::Unsupported("reversing the direction on this rotator".into())) }
}

pub trait RotatorDriver: Send + Sync {
    fn name(&self) -> &'static str;
    fn enumerate(&self) -> Result<Vec<RotatorInfo>>;
    fn open(&self, id: &str) -> Result<Box<dyn Rotator>>;
}
