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
        w.dev.move_to(slot).map_err(s)?;
        let from = w.position;
        w.target = Some(slot);
        w.position = None;
        self.event("filter_wheel_move", json!({ "from": from, "to": slot, "filter": filter_name(&names, slot) }));
        self.last_wheel_poll = Instant::now() - Duration::from_secs(10);
        self.refresh_wheel_status();
        Ok(json!({}))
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
        self.wheel = Some(OpenWheel { driver: driver.into(), id: id.into(), dev, target: None, position });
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
                let changed = p != w.position;
                if p.is_some() && (w.target.is_none() || w.target == p) {
                    w.target = None; // it is there
                }
                w.position = p;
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
    use super::filter_name;

    #[test]
    fn slots_without_a_name_are_numbered_from_one() {
        let names = vec!["L".to_string(), " ".to_string(), "Ha".to_string()];
        assert_eq!(filter_name(&names, 0), "L");
        assert_eq!(filter_name(&names, 1), "Slot 2");
        assert_eq!(filter_name(&names, 2), "Ha");
        assert_eq!(filter_name(&names, 4), "Slot 5");
    }
}
