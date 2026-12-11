//! The filter wheel in the engine: open, turn to a slot, name the filters, and keep the screen told where it is. Like the focuser, a wheel
//! that stops answering is dropped with a notice and the remembered one is tried again every few seconds. The wheel never turns while a
//! recording runs (a frame half through a filter change is spoiled). Filter names and the slot count the owner chose are saved in the
//! settings file under `filter_wheel` (they belong to the wheel the owner has, not to one USB port).

use super::*;

pub(super) struct OpenWheel {
    pub driver: String,
    pub id: String,
    pub dev: Box<dyn rustflare_core::FilterWheel>,
    /// The slot it was last sent to, until it is there.
    pub target: Option<u32>,
    /// Where it is (`None` while it turns).
    pub position: Option<u32>,
    /// When it started turning, until it is somewhere.
    pub since: Option<Instant>,
    /// It has been turning for longer than [`WHEEL_MOVE_LIMIT`]: it may never say it arrived.
    pub stuck: bool,
}

/// A turn longer than this is taken as a wheel that will not say it arrived. A ToupTek EFW turns a slot in about 1.2 s and never more than
/// seven slots (8.5 s); once, on 2026-12-10, one read "turning" for over a minute after a one-slot move and needed a reconnection, as its owner
/// had seen under NINA and INDI.
pub(super) const WHEEL_MOVE_LIMIT: Duration = Duration::from_secs(15);

/// A recording that needs a wheel that is not connected waits this long for it to come back before it stops.
pub(super) const WHEEL_WAIT: Duration = Duration::from_secs(120);

pub(super) fn stuck_message(wheel: &str) -> String {
    format!("the filter wheel ({wheel}) did not arrive at the filter: it has not said it arrived after {} s. Disconnect it and connect it again, then start again", WHEEL_MOVE_LIMIT.as_secs())
}

/// Whether a wheel still turning should now be reported stuck (once).
pub(super) fn turn_overdue(since: Option<Instant>, stuck: bool, now: Instant) -> bool {
    !stuck && since.is_some_and(|t| now.duration_since(t) >= WHEEL_MOVE_LIMIT)
}

/// What the owner chose for the wheel, saved under `filter_wheel`.
#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub(super) struct WheelSettings {
    /// Filter names by slot (from 0); a missing or empty one is shown as "Slot N".
    pub names: Vec<String>,
    /// The slot count the owner chose, for wheels that cannot tell (a ToupTek EFW without the memory).
    pub slots: Option<u32>,
}

pub(super) fn wheel_settings(storage: &crate::storage::Storage) -> WheelSettings {
    crate::config::read(storage.config_file()).get("filter_wheel").and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default()
}

/// The name the screen shows for a slot (from 0).
pub(super) fn filter_name(names: &[String], slot: u32) -> String {
    names.get(slot as usize).map(|n| n.trim()).filter(|n| !n.is_empty()).map(String::from).unwrap_or_else(|| format!("Slot {}", slot + 1))
}

impl Engine {
    pub(super) fn cmd_list_filter_wheels(&mut self) -> Reply {
        let mut list = vec![];
        for d in &self.wheel_drivers {
            match d.enumerate() {
                Ok(w) => list.extend(w),
                Err(e) => log::debug!("filter wheel driver {}: {e}", d.name()),
            }
        }
        Ok(json!(list))
    }

    pub(super) fn cmd_open_filter_wheel(&mut self, driver: String, id: String) -> Reply {
        self.close_wheel();
        self.open_wheel(&driver, &id)?;
        if driver != "simulator" {
            self.startup.filter_wheel = Some((driver, id));
            self.save_startup();
        }
        Ok(json!({}))
    }

    pub(super) fn cmd_close_filter_wheel(&mut self) -> Reply {
        self.close_wheel();
        self.startup.filter_wheel = None; // closing on purpose: do not reopen it by itself
        self.save_startup();
        Ok(json!({}))
    }

    /// Turns the wheel to `slot` (from 0), or to the slot whose filter is called `name` (case is ignored).
    pub(super) fn cmd_filter_wheel_select(&mut self, slot: Option<u32>, name: Option<String>) -> Reply {
        self.require_no_recording("the filter wheel does not turn")?;
        let names = self.wheel_settings.names.clone();
        let w = self.wheel.as_mut().ok_or("no filter wheel open")?;
        let slot = match (slot, name) {
            (Some(s), _) => s,
            (None, Some(n)) => (0..w.dev.slots())
                .find(|s| filter_name(&names, *s).eq_ignore_ascii_case(n.trim()))
                .ok_or_else(|| format!("no filter called {n} in the wheel"))?,
            (None, None) => return Err("say which slot (slot) or which filter (name)".into()),
        };
        self.turn_wheel(slot)?;
        Ok(json!({}))
    }

    /// Starts the turn to `slot` (from 0) and returns at once; `poll_wheel` says when it is there.
    pub(super) fn turn_wheel(&mut self, slot: u32) -> Result<(), String> {
        let names = self.wheel_settings.names.clone();
        let w = self.wheel.as_mut().ok_or("no filter wheel open")?;
        w.dev.move_to(slot).map_err(s)?;
        let from = w.position;
        w.target = Some(slot);
        w.position = None;
        w.since = Some(Instant::now());
        w.stuck = false;
        self.event("filter_wheel_move", json!({ "from": from, "to": slot, "filter": filter_name(&names, slot) }));
        self.last_wheel_poll = Instant::now() - Duration::from_secs(10);
        self.refresh_wheel_status();
        Ok(())
    }

    /// The slot (from 0) whose filter is called `name`, case and edge spaces aside.
    pub(super) fn slot_of(&self, name: &str) -> Option<u32> {
        let w = self.wheel.as_ref()?;
        (0..w.dev.slots()).find(|s| filter_name(&self.wheel_settings.names, *s).eq_ignore_ascii_case(name.trim()))
    }

    /// A filter as the wheel names it (the case the owner typed it in), or the text trimmed when the wheel is not open or has no such filter.
    pub(super) fn canonical_filter(&self, name: &str) -> String {
        match self.slot_of(name) {
            Some(s) => filter_name(&self.wheel_settings.names, s),
            None => name.trim().to_string(),
        }
    }

    /// Refuses to start a recording whose filters cannot be had: a wheel that is not open (unless `resuming`: after a restart the wheel is
    /// found again by itself a few seconds later and the recording waits for it), a filter the wheel does not have, a wheel that is stuck.
    pub(super) fn check_filters(&self, wanted: &[Option<&str>], resuming: bool) -> Result<(), String> {
        let wanted: Vec<&str> = wanted.iter().flatten().copied().filter(|f| !f.trim().is_empty()).collect();
        if wanted.is_empty() { return Ok(()); }
        let Some(w) = self.wheel.as_ref() else {
            if resuming { return Ok(()); }
            return Err(format!("the filter {} was chosen but no filter wheel is connected: connect it (More, Filter wheel) or choose no filter", wanted[0]));
        };
        if w.stuck {
            return Err(stuck_message(&w.dev.name()));
        }
        for f in wanted {
            if self.slot_of(f).is_none() {
                let have: Vec<String> = (0..w.dev.slots()).map(|i| filter_name(&self.wheel_settings.names, i)).collect();
                return Err(format!("no filter called {f} in the wheel (it has {})", have.join(", ")));
            }
        }
        Ok(())
    }

    /// Gets the wheel to the filter `name` for the next burst of a recording. `Ok(true)`: it is there and has been read back (`position()`);
    /// `Ok(false)`: it is turning (or not connected yet: it is waited for up to [`WHEEL_WAIT`], `waiting` keeps since when); `Err`: the recording
    /// cannot go on (a wheel that does not arrive, one that is gone for good, a filter it does not have). Called for every frame while it turns.
    pub(super) fn wheel_for_recording(&mut self, name: &str, waiting: &mut Option<Instant>) -> Result<bool, String> {
        if self.wheel.is_none() {
            let since = *waiting.get_or_insert_with(Instant::now);
            if since.elapsed() >= WHEEL_WAIT {
                return Err(format!("the filter wheel is not connected and the filter {name} was chosen: it was waited for {} s", WHEEL_WAIT.as_secs()));
            }
            self.poll_wheel(); // tries to reopen the remembered wheel
            return Ok(false);
        }
        *waiting = None;
        let slot = self.slot_of(name).ok_or_else(|| format!("no filter called {name} in the wheel"))?;
        let w = self.wheel.as_mut().unwrap();
        if w.stuck {
            return Err(stuck_message(&w.dev.name()));
        }
        if w.target.is_none() {
            // it says it is somewhere: read it back before the first frame, a wheel moved by hand or reset is not where it was left
            match w.dev.position().map_err(s)? {
                Some(p) if p == slot => {
                    w.position = Some(p);
                    return Ok(true);
                }
                p => w.position = p,
            }
        }
        if w.target != Some(slot) {
            self.turn_wheel(slot)?;
        }
        self.poll_wheel();
        Ok(false)
    }

    /// Saves the filter names and, for a wheel that takes it, the slot count.
    pub(super) fn cmd_filter_wheel_settings(&mut self, names: Option<Vec<String>>, slots: Option<u32>) -> Reply {
        if let Some(n) = slots {
            let w = self.wheel.as_mut().ok_or("no filter wheel open")?;
            if !w.dev.slot_choices().contains(&n) {
                return Err(format!("this wheel cannot be set to {n} slots"));
            }
            w.dev.set_slots(n).map_err(s)?;
            self.wheel_settings.slots = Some(n);
        }
        if let Some(mut n) = names {
            n.truncate(16);
            for x in n.iter_mut() {
                *x = x.trim().chars().take(24).collect();
            }
            self.wheel_settings.names = n;
        }
        crate::config::set(self.storage.config_file(), "filter_wheel", serde_json::to_value(&self.wheel_settings).unwrap_or_default())?;
        self.refresh_wheel_status();
        Ok(json!({}))
    }

    pub(super) fn open_wheel(&mut self, driver: &str, id: &str) -> Result<(), String> {
        let d = self.wheel_drivers.iter().find(|d| d.name() == driver).ok_or_else(|| format!("no filter wheel driver {driver}"))?;
        let mut dev = d.open(id).map_err(s)?;
        if let Some(n) = self.wheel_settings.slots {
            if dev.slot_choices().contains(&n) && n != dev.slots() {
                dev.set_slots(n).map_err(s)?;
            }
        }
        let position = dev.position().map_err(s)?;
        log::info!("filter wheel {driver}/{id} open: {} ({} slots) at {:?}", dev.name(), dev.slots(), position);
        self.event("filter_wheel_open", json!({ "driver": driver, "id": id, "name": dev.name(), "slots": dev.slots(), "position": position }));
        let since = position.is_none().then(Instant::now); // a reset on connecting turns it too
        self.wheel = Some(OpenWheel { driver: driver.into(), id: id.into(), dev, target: None, position, since, stuck: false });
        self.refresh_wheel_status();
        Ok(())
    }

    pub(super) fn close_wheel(&mut self) {
        self.wheel = None;
        self.status.filter_wheel = None;
    }

    pub(super) fn refresh_wheel_status(&mut self) {
        let names = &self.wheel_settings.names;
        self.status.filter_wheel = self.wheel.as_ref().map(|w| {
            let slots = w.dev.slots();
            crate::status::FilterWheelStatus {
                driver: w.driver.clone(),
                id: w.id.clone(),
                name: w.dev.name(),
                slots,
                slot_choices: w.dev.slot_choices(),
                position: w.position,
                target: w.target,
                moving: w.position.is_none(),
                stuck: w.stuck,
                filters: (0..slots).map(|i| filter_name(names, i)).collect(),
                filter: w.position.map(|p| filter_name(names, p)),
            }
        });
    }

    /// The filter in the light path now, for the recordings' metadata (`None`: no wheel, or it is turning).
    pub(super) fn current_filter(&self) -> Option<String> {
        let w = self.wheel.as_ref()?;
        w.position.map(|p| filter_name(&self.wheel_settings.names, p))
    }

    /// Reads the wheel (four times a second while it turns, every three seconds otherwise) and publishes what changed.
    pub(super) fn poll_wheel(&mut self) {
        let Some(w) = self.wheel.as_mut() else {
            if self.startup.enabled && self.last_wheel_try.elapsed() >= Duration::from_secs(5) {
                self.last_wheel_try = Instant::now();
                if let Some((driver, id)) = self.startup.filter_wheel.clone() {
                    if self.open_wheel(&driver, &id).is_ok() { self.publish(); }
                }
            }
            return;
        };
        let every = if w.position.is_none() || w.target.is_some() { Duration::from_millis(250) } else { Duration::from_secs(3) };
        if self.last_wheel_poll.elapsed() < every { return; }
        self.last_wheel_poll = Instant::now();
        match w.dev.position() {
            Ok(p) => {
                let mut changed = p != w.position;
                if p.is_some() && (w.target.is_none() || w.target == p) {
                    w.target = None; // it is there
                }
                w.position = p;
                let mut overdue = None;
                if p.is_some() {
                    w.since = None;
                    if w.stuck { w.stuck = false; changed = true; }
                } else if w.since.is_none() {
                    w.since = Some(Instant::now()); // turning without being asked (a reset)
                } else if turn_overdue(w.since, w.stuck, Instant::now()) {
                    w.stuck = true;
                    changed = true;
                    overdue = Some((w.dev.name(), w.target));
                }
                if let Some((name, target)) = overdue {
                    log::warn!("filter wheel {name}: still turning after {} s", WHEEL_MOVE_LIMIT.as_secs());
                    self.event("filter_wheel_stuck", json!({ "target": target, "after_s": WHEEL_MOVE_LIMIT.as_secs() }));
                    self.notice("error", format!("The filter wheel ({name}) has not said it arrived after {} s. Disconnect it and connect it again: it finds its reference and the filters can be chosen again.", WHEEL_MOVE_LIMIT.as_secs()));
                }
                if changed {
                    if let Some(at) = p { self.event("filter_wheel_at", json!({ "slot": at, "filter": filter_name(&self.wheel_settings.names, at) })); }
                    self.refresh_wheel_status();
                    self.publish();
                }
            }
            Err(e) => {
                let name = w.dev.name();
                self.close_wheel();
                self.notice("error", format!("The filter wheel ({name}) stopped answering ({e}). It is reconnected by itself when it is back."));
                self.publish();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{filter_name, turn_overdue, WHEEL_MOVE_LIMIT};
    use std::time::{Duration, Instant};

    #[test]
    fn a_turn_is_called_stuck_once_after_the_limit() {
        let start = Instant::now();
        assert!(!turn_overdue(None, false, start + WHEEL_MOVE_LIMIT * 2), "not turning");
        assert!(!turn_overdue(Some(start), false, start + WHEEL_MOVE_LIMIT - Duration::from_millis(1)), "still in time");
        assert!(turn_overdue(Some(start), false, start + WHEEL_MOVE_LIMIT), "overdue");
        assert!(!turn_overdue(Some(start), true, start + WHEEL_MOVE_LIMIT * 4), "already said");
    }

    #[test]
    fn slots_without_a_name_are_numbered_from_one() {
        let names = vec!["L".to_string(), " ".to_string(), "Ha".to_string()];
        assert_eq!(filter_name(&names, 0), "L");
        assert_eq!(filter_name(&names, 1), "Slot 2");
        assert_eq!(filter_name(&names, 2), "Ha");
        assert_eq!(filter_name(&names, 4), "Slot 5");
    }
}
