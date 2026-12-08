# Proposal: the Record tab and the recording bar

Status: for the owner's review. Nothing here is implemented. Findings: [2026-12-08-record-tab-critique.md](2026-12-08-record-tab-critique.md). Mockups are static HTML in [`mockups/record-tab/`](mockups/record-tab/) (day theme, the app's real tokens, invented content only); each has a PNG render.

## Principles (from the owner's notes and ADR 0021 and 0022)

1. **One place for the live state.** Everything about a running recording is on one bar under the picture, in the same place on every tab, Record included, with **Pause** and **Stop** as labelled buttons. No other widget repeats it.
2. **The Record tab is for setup.** It never shows live state. While a recording runs it is locked with one line of reason (a greyed control with its reason, as ADR 0021 asks).
3. **Each fact once, in one format.** "Burst 26 of 600", "next in 21 s", "ends about 16:10 (in 6 h 22 min)".
4. **Warnings are chips on the picture** (ADR 0022) that say what to do in under ten words; the long text is one tap away.
5. **The state is shown where the decision is made**: Start's second line, not a paragraph below the fold.

## The bar, in every state (all three alternatives share it)

Placement: under the picture, as today, on every tab. Phone: three lines, about 110 px. Tablet: same bar under the picture, the picture takes the rest. Red border while recording, amber while paused, blue-green while saving, stacking or taking flats (a shape and a word carry the state as well, not colour alone). See [`bar-states.png`](mockups/record-tab/bar-states.png).

| State | Big line | Buttons | Second line | Notes |
|---|---|---|---|---|
| Idle (armed) | the Start strip: "Start / Sequence · 300 frames, every 60 s" | Start, Snap | amber when something should be known first: "Drive on USB 3: move it first" | Same pattern as "Stacker off, saves video". |
| Capturing, bursts | "Burst 26 of 600" | Pause, **Stop** | "Frame 206/300" left; "Ends about 16:10 · in 6 h 22 min" right | Progress bar = whole plan. |
| Capturing, one sequence | "206 of 300 frames" | Pause, Stop | "About 4 s left" · "Ends about 14:32" | No bursts, so the frame count is the plan. |
| Waiting between bursts | "Burst 26 of 600" | Pause, Stop | "Burst saved · next in 21 s" · ends about | The only countdown. The engine phase text "waiting N s for burst" is not shown. |
| Flushing | "Saving: 38 frames left to write" | Pause and Stop greyed | "Do not unplug the drive yet" | Stop is not possible here today (the writer is draining); greyed, not hidden. |
| Stacking | "Stacking: 2 bursts in the queue" | Stop (cancels the stacking) | "Camera is free: you can start the next recording" | Today this shows "Saving". |
| Paused by you | "Paused by you · Burst 26 of 600" | **Resume**, Discard | "Resume carries on in new files (-resumed)" | One short line replaces the paragraph. |
| Paused by the meridian flip | "Paused: meridian flip" | Resume (greyed), Discard | "Starts again by itself when the flip is done" | |
| Flats or darks running | "Flats: 12 of 50 frames" | Stop | "Keep the cap or diffuser on" | The modal closes when capture starts so the picture is free. |
| Drive warning | not in the bar | | | Chip on the picture, see below. |
| After it ends | the strip returns to Start | | | A green chip "Saved burst_b026 · 1.9 GB · Open in Files" for five minutes (exists today). |

### Messages that move

| Today | Becomes |
|---|---|
| Orange USB 3 paragraph on the tab | Chip "Drive on USB 3: use a black USB 2 port" with **Fix**. Tap opens a sheet with the three steps (stop, move to a black port, wait for it to mount). While recording the chip says "Drive on USB 3" and Fix says "After this recording: move it to a black USB 2 port". Before starting, Start's second line goes amber. |
| FAT32 warning | Chip "Drive is FAT32: files split at 4 GB" (informational, it splits files by itself); the "reformat" advice in the sheet. |
| SD card note | A one-line row on the tab under *Saving to*: "SD card: short bursts only", details behind "?". |
| RAM buffer sentence and bar | Gone from the tab. The picture's "Buffer 30%" stays as the only buffer readout. A chip "Buffer 85%: disk too slow" appears only when it fills. |
| File path | Gone from the live view. It is in the Saved chip and in Files. The details sheet (Alternative C) shows the folder. |
| "then the Pi powers off / mount goes home" in the bar | Chips "Will power off after the recording" / "Mount goes home after" (the first exists today). Removed from the bar text. |
| "Frames lost" and "Stopped early" | A red chip ("3 frames lost") and the Saved chip says "stopped early". The status bar keeps the long text (it is the system's message channel). |
| HUD Recording widget | Retired from the default set: the bar says the same thing. (Still selectable for full-screen mode.) |
| "Last: file" line | Removed; the Saved chip has it. |
| Explanatory sentences ("Stops at whichever comes first", "The Start button above ...") | Removed; the labels say it ("Frames", "or seconds"). A "?" opens the glossary term where an explanation is still needed ([[burst]], lane, prominence). |

## The Record tab: setup only

Order, top to bottom: **plan sentence** (one line: "300 frames, every 60 s, 600 times", under it "Ends about 16:10 · 1.9 GB per burst"), **What to record** (Sequence, + Prominence, HDR lanes), the fields, **After each burst**, **Saving to** (one row, with a badge when the drive needs attention), **Advanced**, **Stills**, **Files**. The plan line only grows a warning when something is wrong ("Drive too slow: the buffer is full after 40 s", with a Details link); six sentences of explanation become one.

Idle plan line rules: always say the count and the interval; say "until you stop it" when the number of repeats is empty; say "Ends about HH:MM" when it can be computed; add one amber clause only for the first problem (drive can't keep up, burst larger than the RAM buffer, stacker can't keep up).

While recording the form is greyed and a dashed line says "Locked while recording. These settings apply to the next recording." Stop and Pause are on the bar only.

## Flats and darks in the Camera tab

Out of Record. In the Camera tab, under Extra controls, one row: **Flats and darks** with a single status line ("Flat applied · Dark applied · both match", or "Dark differs: exposure 12.0 ms") and a **Manage** button. The picture's "Flat applied / Dark applied" readout also opens the modal. Mockup: [`flats-darks-modal.png`](mockups/record-tab/flats-darks-modal.png) (phone: bottom sheet; tablet: centred panel; the existing `Modal` component does both).

**What it lists.** Two segments, Flats and Darks. Each lists the masters in this camera's calibration library (the data `GET /stack` already returns as `calibration`: path, frames, exposure, gain) as rows: name and date, frame count, the settings it was taken with, and a status tag against the camera now: *Matches*, or the reason it does not (*Exposure 12.0 ms*, *Other setup*, *Other binning*). Below the list: the live-view switch ("Apply flat to the live view", "Subtract the dark in the live view") and **Take new flats...** / **Take new darks (cap on)...**, which open the existing steps (cap on, level, count) inside the modal.

**How a master is chosen.** Default is **Automatic: best match**: the newest master whose settings match the camera now (darks: exposure, gain, offset, bit depth, binning, region; flats: optical setup and camera). A row can be picked by hand (radio); a pick that does not match is allowed but tagged with its reason, and is remembered per optical setup. "No flat" / "No dark" is a row too. This one choice is used by the live view and, unless the stacker's own pick in More > Stacking says otherwise, by stacking: More > Stacking shows "Flat: from Camera, Flats and darks" instead of its own list unless overridden.

**Where its status shows.** The picture readout ("Flat applied", tappable, amber with the reason when a master does not match); the Camera tab row; a chip "Dark does not match: exposure" only while it applies to the live view; More > Stacking (one line); Files (below).

**What a stack used.** Each stack in Files lists "Dark: dark_g71_o10 (30 frames, 6.77 ms) · Flat: flats-2026-11 (50 frames)" taken from the recording's `catalog.json`, or "No dark, no flat", with the reason if one was skipped ("dark exposure 12.0 ms differs"). Recordings stay raw as before.

Backend: choosing by hand needs one new route to store the pick (for example `PUT /flats/selected` and `PUT /darks/selected`, with a safety tag of `control`) in `crates/server/data/api-routes.json` and the OpenAPI regeneration; the list is already available. Automatic needs none.

## Alternatives

### A. One live bar everywhere; Record is a tidied setup form (mockups `a-phone`, `a-tablet`)

The owner's request, taken literally. The bar is the labelled-Stop bar above, always visible including on Record. The Record tab keeps today's form shape (fields in the same order) with the prose removed and the plan line in front. Cheapest change; keeps every control where tests and the guide say it is. Weakness: the form is still a form; on a phone the setup is two screens of scrolling fields.

![A on a phone](mockups/record-tab/a-phone.png)

![A on a tablet](mockups/record-tab/a-tablet.png)

### B. A plus a summary-first setup (mockups `b-phone`, `b-tablet`)

The tab opens with a card "Start will record: 300 frames, every 60 s, 600 times, ends about 16:10" and one row per decision (What, How much and how often, After each burst, Saving to, More options, Single frame and prominence pair). Each row shows its current value and opens a sheet with only that decision's fields. The idle tab fits on a tablet without scrolling and shows the whole plan at a glance; fields are reached in two taps. Weakness: more taps to change a number; the Playwright tests that fill fields on the tab need an extra tap per field.

![B on a phone](mockups/record-tab/b-phone.png)

![B on a tablet](mockups/record-tab/b-tablet.png)

### C. A compact one-line bar with a details sheet (mockups `c-phone`, `c-tablet`)

The bar shrinks to one line plus a thin progress line (burst, next-in, Pause, Stop), keeping the picture large on a phone. Tapping the bar opens a details sheet: where it is saving, folder, disk speed, buffer, what happens after, the drive warning in full. Ends-about moves into the sheet. The Record tab is as in A. Strength: the largest picture. Weakness: "ends about" is the number the owner watches, and it is one tap away; the bar's second line (frame count, ends-about) is cut.

![C on a phone](mockups/record-tab/c-phone.png)

![C on a tablet](mockups/record-tab/c-tablet.png)

## Recommendation

**A for the bar, B's summary card and rows for the tab, adopted in two steps.** Step 1 (A) delivers everything the owner asked for with the smallest risk: one bar, labelled Pause and Stop, no live state on Record, the drive chip, flats and darks moved. Step 2 (B's rows) is worth it only if the idle tab still feels like a wall of fields after step 1; judge on the tablet. C's compact bar is not recommended: the second line is the part the owner says works. Keep C's details sheet as an idea for the drive chip's Fix target (it is the same sheet).

## Migration steps

1. **Bar**: remove `hideRec={tab === 'record'}` (`App.tsx:142`); add a labelled Stop and a labelled Resume/Discard to the bar; make the progress bar and ring the whole-plan share when `bursts_total` is known; one formatter for "Burst n of N", "next in", "ends about"; drop the phase text on the bar. Retire the HUD Recording widget from the defaults.
2. **Record tab**: delete `Progress` use and the `busy`/`paused` branches in `RecordTab`; render the form locked with the reason line while busy; remove the "Last:" line, "Stops at whichever comes first", "The Start button above ...", kind blurbs (move to glossary terms); replace the plan paragraph with the one-line plan.
3. **Drive**: replace `UsbWarning`/`Fat32Warning` in `StorageLine` with a badge, add chips `usbdrive` and `fat32` to `chipsFor`, add the amber second line to Start, keep the full text in More > Storage (`StorageSettings`) and a Fix sheet. No change to `storage.rs` warning text except a short form field (`warning_short`) next to it.
4. **Flats and darks**: new `CalibrationModal` in the Camera tab built on `Modal`, reusing `Flats`/`Darks` logic; remove the two `Disclosure`s from `RecordTab`; make the picture's readout open the modal; optional `PUT .../selected` routes; More > Stacking shows the shared pick.
5. **Docs and tour** (below), then `node web/scripts/gen-guide-docs.mjs`.
6. Optional step 2: B's rows and sheets.

## What changes in tests, tour and docs

**`web/e2e`** (Playwright; run on phone and desktop):
- `ui.spec.ts:139` "flats and darks live in the Record tab": invert (found in Camera, absent in Record and More); `ui.spec.ts:144` "Start flats..." now inside the modal.
- `ui.spec.ts:437-460`: Pause, "Recording paused", Resume, "Resume recording", "Stop recording" and Discard now click the bar's buttons (names: Pause, Stop, Resume, Discard); the check "Record tab offers ..." becomes "the bar offers ..., also on the Record tab".
- `ui.spec.ts:864` (USB 3 warning "where the drive is chosen"): keep for More > Storage; add one for the chip and for Start's amber line.
- `ui.spec.ts:472` (Ends about HH:MM on the Record tab) stays if the plan line keeps "Ends about".
- `round3.spec.ts:394` (`.recbar` visible) stays; add Record. `round3.spec.ts:500-515` (`.progress`, `.prog-title`, `progress.buf` "RAM buffer", "Stops at whichever comes first") is rewritten against the bar; the buffer check moves to the HUD.
- `poweroff.spec.ts`, `power.spec.ts`, `leftovers.spec.ts`, `round2.spec.ts`, `contrast.spec.ts`, `picture-controls.spec.ts`: each mentions the Record tab; re-run, expect locator fixes only. `contrast.spec.ts` needs the new bar states and the chips in its list.
- New: bar visible on every tab during a recording; Stop and Pause present and labelled on all six tabs; locked form while recording; modal open, choose, apply.

**`web/src/content/tour.json`**: steps with `tab: "record"` that stay (`[aria-label='What to record']`, `.quick`, `.plan`, `[data-tour='after-burst']`); steps `darks` and `flats` (levels "calibrated") change `tab` to `camera` and `target` to a new `[data-tour='calibration']` on the Camera row, with text pointing at **Manage**; add one step "Stop and Pause" targeting `.recbar`; a glossary term for the Saved chip is optional. `web/e2e/tour.spec.ts` will fail if any anchor is missing, which is the check.

**`docs/guide/record.md`**: remove the "paragraph about one line / one bar / RAM buffer" in "What to record", replace "Pause, resume and stop" with the bar (same on every tab, labelled Pause, Stop, Resume, Discard), delete the "Flats and darks" section (point to Camera), update "When will it end" (plan line and bar), update the screenshot note. **`docs/guide/camera.md`** ("Flats", `#flats` section and the line "Flats and darks are on the Record tab") gets the modal steps. **`docs/guide/screen.md`** (the Start strip and bar), **`docs/guide/more.md`** and **`stacking.md`** (calibration pick), **`pi-setup.md`** and **`troubleshooting.md`** (the USB 3 advice now says "chip"), and the generated walkthrough and glossary pages via `gen-guide-docs.mjs`. `docs/reference/api.md` and `api-routes.json` if the selected-master routes are added. No ADR is needed for A; B and the calibration modal justify a short ADR ("Live recording state lives on one bar", an amendment to ADR 0022).

## Open questions for the owner

1. Should Stop ask "Stop recording?" on the bar? Today Stop is immediate on every tab; a labelled, larger button makes an accidental tap more likely than the small glyph did. Suggestion: no confirmation, but Stop is placed last on the right and Pause/Stop never swap positions.
2. Is Stop while saving or stacking wanted? The mockups grey it during flushing and let it cancel stacking.
3. Should the unattended case (Pi powers off after) get its own bar line, for the night when nobody is watching?
