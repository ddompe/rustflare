# 0026. Eclipse mode, the ephemeris check and the eclipse trace

Status: Accepted (built 2026-11-30; simulators only, to be tried on a real partial eclipse before the total one in 2027)

## Context

An eclipse of the Sun is unique and unforgiving: a total eclipse lasts minutes and cannot be repeated. The app models the Moon across the Sun (ADR-free parts are in `docs/project/tracking-algorithms.md`), but a software believing something about an eclipse must say so, must not start one on a bad frame, and must leave a record to learn from.

## Decisions

1. **Automatic, with a mode.** Auto fits and draws the Moon when the Sun is in view; Off never does; Force draws from the first fit and relaxes the profile. The owner can always switch it off, and the safe choice on an ordinary day is a single control.
2. **A start rule.** A Moon is drawn only after three agreeing fits, so a cloud edge or a shadow does not make an eclipse.
3. **The ephemeris is a gate and a prior, never the authority.** Meeus chapter 47 and 25 (about 10 arcseconds; measured against NASA's 2024 greatest eclipse: 20 arcseconds, 45 s) give the Sun to Moon separation and the cover. It adds a chip and a warning when the picture and the ephemeris disagree; it never hides a Moon the picture shows (a wrong clock must not hide a real eclipse).
4. **The state is visible and logged.** A chip on the picture says what is believed and why; `status.eclipse`; an `eclipse_state` event on every change.
5. **A debug trace is collected by itself**, on by default: a session log with a picture every 5 s and full key frames with a note, started when an eclipse becomes possible and stopped five minutes after it ends. The owner is told, and asked to keep it after the eclipse and send it if anything looked wrong. A session log the owner started is never stopped by it.

## Consequences

The trace costs disk on the capture drive (a few hundred MB for a long eclipse: 24 full frames at most, small pictures every 5 s, 200 MB cap of the session log). Key frames are written from the engine thread (a few tens of milliseconds each, at most every 90 s). The ephemeris needs the site and the clock; without a site the chip says so and the picture alone decides.
