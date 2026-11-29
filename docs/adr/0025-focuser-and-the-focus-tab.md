# 0025. The focuser, the Focus tab and autofocus

Status: Accepted (built 2026-11-29; simulators only, the real EAF is to be tried on a night sky)

## Context

A ZWO EAF sits on the focus tube. Focusing by eye is hard on a bright day, and the focus assist (a seeing-averaged sharpness score) already exists. The screen is fixed (ADR 0022) and the Camera tab was full.

## Decisions

1. **A focuser is a trait** (`Focuser`, `FocuserDriver` in `rustflare-core`) with a simulator and the EAF behind the `eaf` Cargo feature, like cameras and mounts. The engine thread owns it (it is polled four times a second while it moves, every two seconds otherwise).
2. **A Focus tab** after Camera holds the focus assist and the focuser. With no focuser it is the manual focus assist with a "No focuser" line; nothing is hidden.
3. **Position per optical setup, never applied by itself.** A setup remembers where the focuser was in focus (button on the Focus tab); applying a setup does not move the focuser. A move is always the owner's press.
4. **The focuser does not move while a recording runs**, refused by the engine (400 with the reason) and greyed with the reason on the screen. Autofocus stops itself if a recording starts.
5. **Autofocus is a sweep, scored by the existing lucky-burst focus score** (two bursts per position, nine positions by default), a parabola through the sharpest point and its neighbours, and a return to the peak from below (backlash). It reports a flat result ("no clear peak") and a peak at the end of the sweep instead of pretending; it never runs unattended without a camera, a focus score and no recording.
6. **The simulated focuser blurs the simulated camera** (best focus at 4300 steps, through a shared value in `rustflare_core::sim`) so the whole chain is tested without a sky.

## Consequences

Six tabs on a phone: each has a small icon above its label; on a short landscape screen the label is dropped and stays as the accessible name. The EAF is a HID device (`/dev/hidraw*`): the package carries a udev rule and the ZWO library needs its device list refreshed after a replug. Autofocus has not met a real sky: `docs/project/hardware-checklist.md` lists what to check.
