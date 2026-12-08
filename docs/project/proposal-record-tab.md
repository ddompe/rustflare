# Proposal: the Record tab, the recording bar and the messages

Status: revised after the owner's review of PR #265. Nothing here is implemented. Findings: [2026-12-08-record-tab-critique.md](2026-12-08-record-tab-critique.md). Mockups are static HTML in [`mockups/record-tab/`](mockups/record-tab/) (day theme, the app's real tokens, invented content only), each with a PNG.

## The owner's decisions

1. The recording bar **already has** Pause and Stop (the ring with the stop square at its left, Pause at its right). It stays as it is, in the same place on every tab, **including Record**. The Record tab loses its Record, Pause and Stop controls and all live recording state: it is setup only.
2. Messages do not live on the tabs. Warnings and hints become short, dismissable **status bar** messages with a severity and a stable id.
3. Stop asks for confirmation.
4. Stop works while the recording is saving (flushing) and while it is stacking, with feedback.

## What changes, in one picture

Idle, Record tab, setup only, the drive advice as a status bar message; recording with the Record tab open (same bar as every tab); Track tab, same bar:

![A on a phone](mockups/record-tab/a-phone.png)

![A on a tablet](mockups/record-tab/a-tablet.png)

## 1. The bar, in every state

Placement: under the picture on every tab, as today; `hideRec={tab === 'record'}` (`App.tsx:142`) is removed. Red border while recording, amber while paused, blue-green while stopping, stacking or taking flats; a word and a shape carry the state as well as the colour. The ring is the share of the **whole plan** (bursts done plus the fraction of this one) when the number of bursts is known, not of the current burst as today. Pause stays beside it. See [`bar-states.png`](mockups/record-tab/bar-states.png) and [`stop-flow.png`](mockups/record-tab/stop-flow.png).

![Bar states](mockups/record-tab/bar-states.png)

| State | Big line | Controls | Second line | Notes |
|---|---|---|---|---|
| Idle (armed) | the Start strip: "Start / Sequence · 300 frames, every 60 s" | Start, Snap | amber with one short reason when something should be known first: "USB 3 drive: move it first" | Same pattern as "Stacker off, saves video". The decision point shows the state. |
| Capturing, bursts | "Burst 26 of 600" | ring (Stop), Pause | "Frame 206/300 · ends about 16:10 (in 6 h 22 min)" | |
| Capturing, one sequence | "206 of 300 frames" | ring, Pause | "About 4 s left · ends about 14:32" | |
| Waiting between bursts | "Burst 26 of 600" | ring, Pause | "Next burst in 21 s · ends about 16:10" | The only countdown. The engine phase "waiting N s for burst" is not shown anywhere. |
| Paused by you | "Paused by you · Burst 26 of 600" | Resume, Discard | "Resume carries on in new files (-resumed)" | One line replaces the paragraph on the tab. |
| Paused by the meridian flip | "Paused: meridian flip" | Resume (greyed), Discard | "Starts again by itself when the flip is done" | |
| Stopping: writing | "Writing 38 frames" | ring (live) | "Finishing the files · safe to unplug when this is done" | See section 3. |
| Finishing: stacking | "Stacking 2 bursts" | ring (live) | "Video is written · the camera is free · Stop cancels the stacks still waiting" | Today this says "Saving". |
| Flats or darks running | "Flats 12 of 50 frames" | ring | "Keep the cap or diffuser on" | |
| After it ends | back to the Start strip | | | An information message in the status bar: "Saved burst_b026 · 1.9 GB · Open in Files" for five minutes (today: a chip and a line on the tab). |

What the bar does not show any more: the file path, the RAM buffer sentence and bar (the picture's "Buffer 30%" is the one readout), "then the Pi powers off" (a chip while armed, as today), the engine's phase strings, frames lost (a status bar message).

## 2. Messages: the status bar

### Model

The status bar already shows one line, a chevron, a count badge and **Dismiss** (0.18.0), takes server `notices` (with an id and `acked`) and client-derived messages (dismissed by their text, `rf.barGone`). Proposal: one model for all of them.

| Field | Meaning |
|---|---|
| `id` | Stable, readable: `drive.usb3`, `drive.fat32`, `buffer.high`. Not derived from the wording. |
| `severity` | `bad` (data may be lost), `warn` (nothing lost, you should do something), `info` (good to know). Order: bad, warn, info; newest first within a severity. |
| `text` | At most about 40 characters, what is wrong and what to do: "USB 3 drive: use a USB 2 port". |
| `detail` | The long form, shown only when the bar is opened (tap the line): why, and the steps. |
| `action` | Optional one-word link: "How", "Open in Files", "Open Advanced". |
| `sig` | The condition's signature (drive label and port, burst mode, severity). A dismissed message stays dismissed while its `id` and `sig` are unchanged, and is forgotten when the condition ends, so it shows again the next time it happens; a changed `sig` (another drive, the buffer going from warn to bad) shows it again. |

The closed bar shows the most serious undismissed message, the count badge when there are more, **Dismiss** (dismisses that one and brings up the next) and the action. The opened bar lists all of them, each with its detail and its own Dismiss. A new `info` tone is added next to `warn` and `bad`. Dismissals are kept in `localStorage` (today `sessionStorage`) so they survive a reload and a tablet that sleeps. Server notices keep working as they do (an event has a new id each time); state-like messages are derived from `status` and the storage state in the client (a `messagesFor(status, storage)` next to `chipsFor`), with no API change in the first step.

![Status bar messages](mockups/record-tab/status-messages.png)

### Which message goes where

Rule: a **chip on the picture** is about what you are looking at, or an automatic action in progress that you may cancel. A **status bar message** is advice or a warning about the equipment or the plan. The **tabs** keep controls, labels and one-word states ("USB 3", "Locked", "Matches"), and one plan line; no paragraph.

| Today | Becomes | Severity |
|---|---|---|
| USB 3 drive paragraph (70 words, tab and More > Storage) | Message `drive.usb3` "USB 3 drive: use a USB 2 port", action How. Detail: "On a Pi 5 the camera and the drive can drop off the bus under load. Stop, move the drive to a black USB 2 port, wait for it to mount." A one-word tag "USB 3" on the Saving to row. Start's second line goes amber. More > Storage keeps the full text. | warn |
| FAT32 warning | `drive.fat32` "Drive is FAT32: files split at 4 GB" | info |
| SD card note | `drive.sdcard` "Saving to the SD card: short bursts only" | info |
| Drive not available | `drive.missing` "Drive not available: <problem>"; Start greyed with the reason (exists) | bad |
| RAM buffer sentence | gone from the tab; `buffer.high` "Buffer 85%: disk too slow" only when it fills | warn, bad when frames are dropped |
| Plan paragraph sentences ("Larger than the RAM buffer ...", "At full speed this writes ...") | One amber clause in the plan line, and `plan.slow_drive` "Drive too slow for full speed: buffer full after 40 s" while the Record tab is open | warn |
| Stacker not running, stacks queueing (in After each burst) | `stacker.off` "Stacker off: saved as video", `stacker.late` "Stacks queue up: a burst may be saved as video" | warn |
| Frames lost, stopped early (tab, status bar, Saved line) | `frames.lost` "3 frames lost", `recording.early` "Recording stopped early: <reason>" | bad |
| Saved chip and "Last:" line | `recording.saved` "Saved burst_b026 · 1.9 GB" with Open in Files, five minutes | info |
| Camera on a slow USB link (notes chip) | `camera.usb` "Camera on USB 2: frame rate limited" | warn |
| Hints about the plan ("Stops at whichever comes first", "The Start button above ...") | Removed; the labels say it, a "?" opens the glossary where an explanation is needed | n/a |

Stay as chips on the picture: clipping, no Sun found, mount parked, calibrating, eclipse, the power-off countdown and "will power off after the recording" (a cancel is behind them), "mount goes home after". To agree with the MORE review: under-voltage and battery (they are warnings about equipment, so they fit the status bar, but they are chips today), the mount clock note (it carries a Send action).

## 3. Stop: confirmation and what it does in each state

### Confirmation

Inline on the bar, not a dialog. Tapping the ring replaces the bar's content, at the same size and place, with a heavy dark border: "Stop recording? Burst 26 is saved up to here. The 574 bursts to come are not taken." and two big buttons, **Keep recording** (left, the default focus) and **Stop** (danger, right). It reverts by itself to the running bar after 8 seconds, as "Keep recording", never as Stop. Reasons: the picture stays visible, nothing needs a backdrop that is hard to read in sunlight, and the ring's place does not change. If a "when it finishes" action is armed (mount goes home, the Pi powers off, the cooler switches off) the line says "A stop does none of it", as `afterText` already says. Frame 2 in [`stop-flow.png`](mockups/record-tab/stop-flow.png).

![Stop flow](mockups/record-tab/stop-flow.png)

Confirmation is needed for Stop while capturing or waiting, and for **Discard** of a paused recording (it forgets the rest of the plan), and for stopping the stacking when waiting stacks would be cancelled. It is **not** needed for Pause and Resume (reversible), for Stop during Flats or Darks (cheap, nothing is lost), for Stop while only writing (nothing can be cancelled, see below), or for Snap. It is a UI rule only: the API's `POST /api/capture/stop` stays immediate for scripts and the simulator tests.

### Stop in each state, today and proposed

What the engine does today (`engine.rs`): `Command::CaptureStop` (line 3364) refuses with "nothing is being captured" whenever `job` is idle, which is exactly the state while the buffer drains (`draining`, shown as `capture.state = "flushing"`) and while the last bursts are still being stacked (`close_when_stacked`). While capturing it calls `abort_job`: the current burst ends with the frames taken, the sink is closed and the writer drains **every** buffered frame (nothing lost), and `stack_jobs` are untouched, so stacks already handed to the stacker go on. The stacker (`crates/stack/src/serve.rs`) accepts only `ring` and `burst` messages and handles one burst at a time, with no cancel.

| State | Press the ring | What is kept | Bar text | Engine today and what must change |
|---|---|---|---|---|
| Capturing or waiting | Confirm, then stop at once | The frames taken so far, in files with their sidecar; bursts already handed to the stacker are still stacked | "Stopping: writing N frames" appears as soon as the buffer is draining; if nothing is buffered it goes straight to idle | Works today. Add structured status for the bar (below). |
| Writing the buffer (flushing) | Feedback, no confirm: the ring pulses and the bar says "Already stopped. Waiting for the drive to take the last frames; nothing is lost." | Everything: raw frames are the product, so there is no way to discard them from here | "Writing 38 frames", ring = share written | Today `CaptureStop` returns an error. Change it to succeed and report `{already_stopped: true, queued: n}` when only the writer is draining. A "discard the buffer" is deliberately not offered. |
| Stacking (after the last burst, `close_when_stacked`) | Confirm "Stop stacking? The stack running now finishes. The burst still waiting is kept as video only." then Stop stacking | The stack running; waiting bursts: in video modes they are already on disk as video (the stack is simply not made, Re-stack in Files can make it later); in stack-only or best-frames modes their frames are still in RAM and are written as video (`fallback` with `Resolution::WriteAll`, which exists) | "Stopping: finishing the stack in progress", "1 waiting stack cancelled; its video is saved" | Needs a new path: `CaptureStop` while `stack_jobs` is not empty cancels the waiting ones. Cheap version in the engine alone: call `fallback` for every job but the running one and ignore their later `done` messages (the stacker still spends CPU on them). Proper version: a `{"t":"cancel","id":N}` message and a reader thread plus queue in the stacker (`serve.rs`) so waiting bursts can be purged, answered with `done ok:false error:"cancelled"`. |
| Paused | Resume or Discard (confirm on Discard) | Discard keeps what was recorded and drops the rest of the plan | "Paused by you" | Works today. |
| Flats or darks | Stop at once | Nothing; the exposure is restored | "Flats 12 of 50" | Works today (`abort_job`). |

Status the bar needs that is not there: `capture.stopping` with `what` ("writing" or "stacking"), `done`, `total` (the number of frames queued when the stop was pressed, and the number of bursts waiting) so the ring can show real progress, and `after_burst.stack_eta_s` (from `stack_s_per_frame` times the waiting frames, both already known). The phase strings stay for the log; the UI no longer prints them.

### Hardware and stacker caveats

Not run on hardware or on a real stacker queue; the engine behaviour above is read from the code. The `abort_job` path is covered by existing tests (`CaptureStop` in the `engine.rs` tests); the new paths need unit tests with the simulator camera and a fake stacker bridge.

## 4. The Record tab: setup only

Order: **plan sentence** ("300 frames, every 60 s, 600 times"; under it "Ends about 16:10 · 1.9 GB per burst"), **What to record**, the fields, **After each burst**, **Saving to** (one row with free space and a one-word tag if the drive needs attention), **Advanced**, **Stills**, **Files**. The plan line grows one amber clause for the first problem only (drive too slow, burst larger than the RAM buffer, stacker cannot keep up); the rest is a status bar message.

While recording the form is greyed with one dashed line: "Locked while recording. These settings apply to the next recording." It is the only text the tab adds. Pause, Stop and live numbers are on the bar only. The Start strip is the one record control, as today.

## 5. Flats and darks in the Camera tab

Kept from the first proposal. Out of Record; in the Camera tab, under Extra controls, one row **Flats and darks** with a single status line ("Flat applied · Dark applied · both match", or "Dark differs: exposure 12.0 ms") and **Manage**. The picture's "Flat applied / Dark applied" readout also opens it. [`flats-darks-modal.png`](mockups/record-tab/flats-darks-modal.png): a bottom sheet on a phone, a centred panel on a tablet (the existing `Modal`).

![Flats and darks modal](mockups/record-tab/flats-darks-modal.png)

- **What it lists.** Segments Flats and Darks; each lists the masters of this camera's library (the `calibration` list `GET /stack` returns: path, frames, exposure, gain), as rows with name and date, frames, the settings they were taken with and a tag against the camera now: *Matches*, or the reason (*Exposure 12.0 ms*, *Other setup*, *Other binning*). Below: the live-view switch and **Take new flats...** / **Take new darks (cap on)...**, which run the existing steps inside the modal.
- **How a master is chosen.** Default **Automatic: best match** (newest master whose settings match: darks by exposure, gain, offset, bit depth, binning, region; flats by optical setup and camera). A row can be picked by hand (remembered per optical setup); a pick that does not match is allowed and tagged with its reason. "No flat" and "No dark" are rows. The one choice is used for the live view and, unless the stacker's own pick in More > Stacking overrides it, for stacking, which then shows "Flat: from Camera, Flats and darks".
- **Where its status shows.** The picture readout (tappable; amber with the reason when a master does not match), the Camera row, a status bar warning `calib.dark_mismatch` "Dark does not match: exposure" only while it is applied to the live view, one line in More > Stacking.
- **What a stack used.** Each stack in Files lists "Dark: dark_g71_o10 (30 frames, 6.77 ms) · Flat: flats-2026-11 (50 frames)" from the recording's `catalog.json`, or "No dark, no flat" with the reason when one was skipped. Recordings stay raw.
- Backend: picking by hand needs a route to store it (for example `PUT /flats/selected` and `PUT /darks/selected`, tag `control`) in `crates/server/data/api-routes.json` and the regenerated OpenAPI; automatic needs none.
- While flats or darks run, the bar shows "Flats 12 of 50 frames" and the modal closes so the picture is free.

## Alternatives

Alternative C of the first proposal (a one-line bar with a details sheet) is dropped: the owner wants the bar as it is, and the details sheet is now the opened status bar. Two remain.

**A. The bar on every tab; the Record tab is a tidied setup form.** Everything above, with today's form in today's order and the prose removed. Cheapest; every control stays where tests and the guide put it. Weakness: still two screens of fields on a phone.

**B. A, plus summary-first setup.** The tab opens with "Start will record: 300 frames, every 60 s, 600 times, ends about 16:10" and one row per decision (What, How much and how often, After each burst, Saving to, More options, Single frame and prominence pair), each opening a sheet with only its fields. The idle tab fits a tablet without scrolling. Weakness: one more tap per field, and the Playwright tests that fill fields need a tap first.

![B on a phone](mockups/record-tab/b-phone.png)

![B on a tablet](mockups/record-tab/b-tablet.png)

## Recommendation

**A first, then B's rows only if the idle tab still feels like a wall of fields on the tablet.** The decisions above (the bar everywhere, setup-only tab, status bar messages, confirmed Stop that always answers) are all in A. They are four independent steps, in this order of value and risk: bar and tab (UI only), messages (UI only), flats and darks modal (UI, optional route), Stop in flushing and stacking (engine and stacker).

## Migration steps

1. **Bar and tab (web only).** Remove `hideRec` (`App.tsx:142`). In `RecordTab` delete the `busy` and `paused` branches, `Progress` and `SavedLine`, the "Last:" line and the explanatory paragraphs; render the form locked with one reason line while a recording runs. Whole-plan ring and bar; one formatter for "Burst n of N", "next in", "ends about" (the plan line uses the same words); drop the phase text. Retire the HUD Recording widget from the defaults. New inline confirm in the bar for Stop and for Discard (8 s revert).
2. **Messages (web only).** `messagesFor(status, storage)` with the table above; `StatusBar` takes them next to `notices` and the derived list; the `info` tone; the opened bar lists every message with detail and its own Dismiss; dismissal by `id` plus `sig` in `localStorage`; chips `usb`, `saved` and the notes that become messages are removed from `chipsFor`/`notesFor`; Start's second line amber for `drive.*`. Keep the full storage text in More > Storage.
3. **Flats and darks (web, optional route).** `CalibrationModal` in the Camera tab on `Modal`; remove the two disclosures from `RecordTab`; the picture readout opens it; More > Stacking shows the shared pick.
4. **Stop while saving and stacking (engine, stacker, then web).** `Command::CaptureStop`: succeed with `already_stopped` while only draining; cancel waiting stacks while `stack_jobs` is not empty (first with `fallback`, then a `cancel` message in `crates/stack/src/serve.rs` and the bridge); `capture.stopping` fields in `status.rs` and `api.ts`; the bar's "Stopping" and "Finishing" states. Update `api-routes.json` (the summary of `POST /api/capture/stop`) and `UPDATE_OPENAPI=1 cargo test -p rustflare-server openapi`, and `docs/reference/api.md` (the row for `/api/capture/stop`).
5. **Docs, tour, tests** (below), then `node web/scripts/gen-guide-docs.mjs`.
6. Optional: B's rows and sheets.

## What changes in tests, tour and docs

**`web/e2e`** (each runs on a phone and a desktop viewport):
- `ui.spec.ts:139` ("flats and darks live in the Record tab") inverts: found in Camera under Manage, absent from Record and More; `ui.spec.ts:144` "Start flats..." is inside the modal.
- `ui.spec.ts:437-460` click Pause, Resume and Stop on the bar; the Record-tab-specific names "Resume recording" and "Stop recording" go; Stop now needs the confirm (`alertdialog` named "Stop recording?", button Stop; a second test taps Keep recording and checks it is still running). "Recording paused" is asserted on the bar on every tab including Record.
- `ui.spec.ts:864` (USB 3 warning "where the drive is chosen") stays for More > Storage; add one for the status bar message, its Dismiss, that it stays dismissed after a reload and comes back when the drive label changes, and Start's amber line.
- `ui.spec.ts:472` (Ends about HH:MM) stays on the plan line.
- `round3.spec.ts:394` (`.recbar`) is extended to the Record tab; `round3.spec.ts:500-515` (`.progress`, `.prog-title`, `progress.buf`, "Stops at whichever comes first") is rewritten against the bar; the buffer check moves to the HUD. `round3.spec.ts:221-305` and `round2.spec.ts:45,406,412` assert the status bar (`.sbar-btn`, `.sbar-pop`, `.sbar-dismiss`, "Ready"): update for the `info` tone, the per-message list and `localStorage`.
- `poweroff.spec.ts`, `power.spec.ts`, `leftovers.spec.ts`, `picture-controls.spec.ts`, `contrast.spec.ts` mention the Record tab; expect locator fixes. `contrast.spec.ts` gets the new bar states and the three message tones.
- New: bar present on every tab during a recording including Record; no Record, Pause or Stop control inside the Record tab; locked form; Stop confirm and revert; Stop while writing and while stacking gives feedback (needs a slow-drive or slow-stacker switch in the simulator).
- Rust: `engine.rs` tests for `CaptureStop` while draining and while stacking (waiting bursts resolved as video, nothing lost), a stacker test for `cancel`.

**`web/src/content/tour.json`**: steps with `tab: "record"` stay (`[aria-label='What to record']`, `.quick`, `.plan`, `[data-tour='after-burst']`); the `darks` and `flats` steps (level "calibrated") move to `tab: "camera"` with a new `[data-tour='calibration']` on the Camera row and text pointing at **Manage**; add a step "Stop and Pause" on `.recbar` (works on every tab) and one on the status bar ("Messages: tap to read, Dismiss to hide"). `web/e2e/tour.spec.ts` fails if an anchor is missing.

**Docs**: `docs/guide/record.md` (remove the paragraph on one line / one bar / RAM buffer, rewrite "Pause, resume and stop" for the bar and the confirm, delete "Flats and darks", update "When will it end" and the screenshot note); `docs/guide/camera.md` (the Flats section and the sentence that sends readers to the Record tab get the modal steps); `docs/guide/screen.md` (the status bar section lists the messages and their severities, the Start strip and bar section); `docs/guide/more.md`, `stacking.md` (calibration pick); `pi-setup.md`, `troubleshooting.md` (USB 3 advice now says "status bar message"); the generated walkthrough and glossary pages; `docs/reference/api.md` and `api-routes.json` (stop, optional selected-master routes). A short ADR, "Messages live in the status bar, live state on the bar", amending ADR 0022.

## Open questions

The three from the first proposal are answered (Stop confirms inline; Stop works while saving and stacking; see sections 3 and 1). Remaining:

1. **Stop while stacking in video modes**: cancelling a waiting stack loses nothing (the video is on disk), but a proper cancel needs the stacker change; is the cheap version (the engine ignores the result, the stacker finishes in the background) acceptable for a first release?
2. **Battery, under-voltage and the mount clock** are chips today: move them to the status bar too, or keep them where the MORE critique decides?
3. **Dismissal lifetime**: until the condition ends (proposed), or at least until the next recording starts, so a message hidden last night shows again tonight?
4. The unattended case (Pi powers off after): a line on the bar, or the chip only?
