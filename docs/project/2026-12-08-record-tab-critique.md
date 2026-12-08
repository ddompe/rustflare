# Record tab critique, 2026-12-08

Revised 2026-12-08 after the owner's review (decisions in the proposal). Method: DEGRADED: single-context (delegated read-only run). Assessment A (design review) was done by reading `RecordTab.tsx`, `StatusStrip.tsx`, `Storage.tsx`, `AfterBurst.tsx`, `Flats.tsx`, `Darks.tsx`, `Hud.tsx`, `App.tsx` and the two owner screenshots of v0.19.0 (Record tab while recording; Track tab with the bar). Assessment B: `impeccable detect` on the two main files returned no findings (it does not judge layout or copy, so this says little). The app was not run; the mockups in [`mockups/record-tab/`](mockups/record-tab/) are static. Surface mode: Operate, used live on a tablet in sunlight with a Pi. The proposals are in [proposal-record-tab.md](proposal-record-tab.md). The MORE tab is being critiqued separately; overlaps are marked **(More)**.

## What the owner said, confirmed in the code

| Owner note | Cause in the code |
|---|---|
| "Too confusing, too much text, messages everywhere" | The idle tab has about nine always-visible prose paragraphs, and the recording tab renders one status model five times (table below). |
| "Repeated countdown" | While waiting between bursts the Record tab prints the engine phase "waiting 21 s for burst 27 of 600" **and** "next in 21 s" on the same line (`Progress`, `RecordTab.tsx:39`). The bar and the HUD add "next in 21 s" again. |
| "The bar works well but disappears on Record" | `App.tsx:142` passes `hideRec={tab === 'record'}`. The tab then draws its own `Progress` card with the same data, plus Stop. |
| "Track tab bar has Pause but no Stop" | Corrected by the owner: the bar has both. Stop is the round ring with the square at the bar's left (`StatusStrip.tsx:226`), Pause is the button at the right. The two are drawn differently (icon only, `aria-label="Stop"`, against a word), which is why it was read as missing; the revised proposal keeps the ring and adds an inline confirm. |
| "USB 3 warning is long and shown while recording" | `StorageLine` renders the 70-word `cur.warning` (from `storage.rs`) permanently, on idle and while recording. |

## Design health (Record tab and bar only; Nielsen, 0 to 4)

| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of system status | 2 | Everything is shown, five times; the one progress bar fills with the current burst, not the plan (300/300 at burst 26 of 600). |
| 2 | Match with the real world | 3 | Burst, frame, drive are the owner's words. "Saving" is also used while stacking. |
| 3 | User control and freedom | 2 | Stop is immediate (no confirm) and is refused with "nothing is being captured" while the buffer drains or the last stacks run; the Record tab shows a different pair (Pause, Stop recording). |
| 4 | Consistency and standards | 2 | "burst 2 of 600", "burst 26/600", "waiting 21 s for burst 27"; "Ends about", "ends about", "Ends about ... if started now"; Resume / Resume recording. |
| 5 | Error prevention | 3 | Plan line and Start's second line help; the drive risk is not shown where Start is pressed. |
| 6 | Recognition over recall | 2 | Flats and darks "applied" is a live-view switch, while the stack uses a separate pick in More > Stacking. |
| 7 | Flexibility and efficiency | 3 | One Start on every tab is good; the Snap button exists twice. |
| 8 | Aesthetic and minimalist design | 1 | 9 paragraphs, 4 disclosures, 3 repeated numbers, 14 px muted hint text in sunlight. |
| 9 | Error recovery | 2 | The USB 3 text says why before what to do; "Reformat to exFAT or ext4" and "restart the Pi" are in prose. |
| 10 | Help and documentation | 2 | Several lines explain the interface instead of being clear ("The Start button above starts exactly this recording, on any tab", "Stops at whichever comes first"). |
| | **Total** | **22/40** | Acceptable: needs significant improvement before it is readable at a glance. |

Design specificity: the bar, the ring-around-stop glyph, the chips on the picture and the plan line are specific to this product and good. The Record tab itself reads like a generic settings form with a paragraph under each field.

## Prioritized findings

**P1-1. One recording state is drawn in five places and the best place is hidden on the tab where it matters.** The table below lists them. The bar (`recbar`), the Record tab `Progress`, the HUD Recording widget, the Stop button of full-screen mode and the status bar all show part of it, in different words. Fix: the bar that already exists, kept visible on every tab including Record (remove `hideRec`), carrying every live fact; the Record tab never shows live state (Proposal A).

**P1-2. The Record tab is a wall of text, in sunlight.** Idle: kind blurb, "Stops at whichever comes first", the plan paragraph (up to six sentences: size, buffer fit, write load, drive speed, end time), "Give a number of repeats ...", After each burst, Storage line with up to three warnings, power-off hint, Advanced, Stills text, "The Start button above ...", and "Last: ...". Recording: title, status line, "Ends about", frames bar, RAM buffer sentence and bar, file path (three lines on a phone), Pause/Stop, storage line, drive paragraph. Hint text is `.88rem` muted grey on a light ground. Fix: one plan sentence, labels instead of paragraphs, details behind a "?" or a sheet (Proposals A and B).

**P1-3. Stop has no confirmation and stops answering while the recording is saving or stacking.** One tap on the ring ends a 6 hour plan. `Command::CaptureStop` (`engine.rs:3364`) returns "nothing is being captured" when `job` is idle, which is the state during the buffer drain (`flushing`) and the final stacking wait, and the bar then offers no Stop at all. Fix: an inline confirm on the bar; Stop that works in every state and says what it is waiting for (proposal section 3).

**P1-4. The progress bar and ring show the wrong thing for repeating recordings.** `done/total` is frames in the current burst; at burst 26 of 600 the bar is full ("300/300") for most of the cycle, then empties. The owner's own Track screenshot shows exactly that. Fix: bar = share of the whole plan (bursts done plus the fraction of this one) when the number of bursts is known; frames of this burst become a small secondary number.

**P1-5. The drive warning is long, permanent and not actionable at the moment it is shown.** The advice ("move the drive to a black USB 2.0 port") comes after the history of the Pi 5 bus drops, and while recording nothing can be done: unplugging a drive during a recording is the worst response. Fix (owner's decision): a short, dismissable status bar message with a stable id ("USB 3 drive: use a USB 2 port", detail one tap away), a one-word tag on the Saving to row and an amber Start line before a recording starts; the same model for every other prose warning on the tab (FAT32, SD card, buffer, stacker). **(More: Storage.)**

**P2-1. Flats and darks sit in Record, but they are camera calibration.** `Flats.tsx` even says "Lives in the Camera tab"; `ui.spec.ts:139` pins them to Record. They show only "applied / not applied", never which master, taken when, matching what. "Applied" is a live-view switch; the stack picks its own in More > Stacking (`Stacking.tsx:124-139`), so three places decide what calibration is used. Fix: a Flats and darks modal opened from the Camera tab (and from the picture's Flat/Dark readout), see the proposal. **(More: Stacking.)**

**P2-2. Wording and formats differ between copies of the same fact.** See the table. One format per fact: "Burst 26 of 600", "next in 21 s", "ends about 16:10 (in 6 h 22 min)".

**P2-3. Pause and its reason live in a different place on each tab.** On Record, paused shows a paragraph explaining Resume; on other tabs the bar shows Resume and Discard without the explanation. After a meridian flip pause, "Resume" is not offered at all and the reason is a sentence. Fix: one paused bar with the reason as its state word.

**P2-4. Where the decision is made, the state is not shown.** Start's second line says what is kept but not that the drive is risky, that the drive will fill in 10 minutes, or that the camera slows when the buffer is full (those are in the plan paragraph, below the fold on a phone). Fix: Start line goes amber with one short reason, same pattern as the existing "Stacker off, saves video" state.

**P3.** Snap exists on the strip (Video mode) and on the tab; "Last: ..." duplicates the Saved line; the RAM buffer sentence duplicates the HUD "Buffer 30%"; the tab dot is the only red element that survives on every tab and says only "recording"; the HUD "Flat applied / Dark applied" text is dim green on the dark picture in day theme (checked on the owner's screenshot) and not tappable.

## Every string and state (current behaviour)

Places: **BAR** = recording bar under the picture (`StatusStrip`, hidden when the Record tab is open); **TAB** = Record tab (`RecordTab`/`Progress`/`StorageLine`); **HUD** = widgets on the picture; **FULL** = full-screen button; **SB** = status bar at the bottom; **CHIP** = chips and the notes chip on the picture; **MORE** = More tab. A dash means not shown.

| String or state | Idle | Armed (Start strip) | Bursts (capturing, waiting) | Flushing / stacking | Paused | Drive warning | Repeated in |
|---|---|---|---|---|---|---|---|
| "Recording" (title and again as the first word of the status line) | - | - | BAR, TAB twice, HUD, FULL | "Saving" in BAR, TAB, HUD, FULL (also while stacking) | "Recording paused" BAR, TAB | - | 5 |
| "206 / 300 frames" | - | - | BAR, TAB, HUD, FULL | - | - | - | 4 (progress is per burst) |
| "burst 2 of 600" / "burst 26/600" | - | - | BAR, TAB, HUD | - | - | - | 3, two formats |
| "waiting 21 s for burst 27 of 600" (engine phase) | - | - | TAB | - | - | - | 1 |
| "next in 21 s" | - | - | BAR, TAB, HUD | - | - | - | 3, plus the phase above |
| "Ends about 16:10 (in 6 h 39 min)" | TAB plan line, "if started now" | - | BAR, TAB | - | - | - | 3 formats |
| "then the mount goes home / the Pi powers off" | TAB (switch hints) | - | BAR, TAB, CHIP "Will power off after the recording" | - | - | - | 4 |
| Frames progress bar / ring | - | - | BAR, TAB, ring on the stop glyph | hidden | - | - | 3 |
| "RAM buffer: 206 of 676 frames waiting to be written · 75 MB/s" + bar | - | - | TAB, HUD "Buffer 30%", HUD datasheet "Storage 75 MB/s" | HUD "flushing" | - | - | 3 |
| File path of the current file | "Last: ..." TAB | - | TAB (three lines on a phone), HUD rec | TAB phase text | - | - | 3 |
| "writing N buffered frames to disk" / "flushing to the storage medium (safe to unplug when done)" | - | - | - | TAB | - | - | 1 |
| "stacking N burst(s) from memory" | - | - | - | TAB | - | - | 1 |
| Pause | - | - | BAR, TAB | - | - | - | 2 |
| Stop | - | - | BAR (icon only), TAB "Stop recording", FULL | not available | - | - | 3 labels |
| Resume / Discard | - | - | - | - | BAR "Resume", "Discard"; TAB "Resume recording", "Discard" | - | 2 labels |
| Why it paused (paragraph about "-resumed" files) | - | - | - | - | TAB only | - | 1 |
| "Saved name · size · Open in Files" | TAB SavedLine, CHIP notes | - | - | - | - | - | 2 |
| "Stopped early: ..." / "frames lost" | SavedLine "stopped early" | - | TAB red lines, SB, HUD "N dropped" | - | - | - | 4 |
| "Saving to X, 192 GB free, ≈ 10 min at 58 fps" + Change | TAB | - | TAB | - | - | - | 2 (More > Storage) |
| USB 3 drive paragraph (about 70 words) | TAB | - | TAB | - | - | TAB, More > Storage | 2 |
| FAT32 and SD-card notes | TAB | - | TAB | - | - | - | 2 |
| Plan paragraph: size, buffer fit, write load, "At full speed ...", Ends | TAB | - | - | - | - | - | 1 (6 sentences) |
| Start second line ("Keep video", "Stacker off, saves video", "Calibrating: ...") | - | BAR strip | - | - | - | - | 1 |
| Flats / Darks "applied / not applied" | TAB disclosures | - | - | - | - | - | HUD "Flat applied", More > Stacking |
| Flats running ("Capturing flats: phase", "Keep the cap on") | - | - | BAR "Flats", TAB "Flats", TAB Flats panel | - | - | - | 3 |

## What changed since the last critique

The latest saved critique is `.impeccable/critique/2026-11-27T05-36-19Z__web-src.md` (round 3, whole UI, v0.8.1, 30/40, local to the owner's checkout, not in the repository). Of its open items, the ones touching this tab were: "no Saved confirmation after a burst" (fixed since: `SavedLine`, notes chip), "UTC file names" (explained in the file manager), "labels still differ" (still true here: see P2-2), "failures do not say what to do" (still true for the drive text and stop reasons). The older [ui-review.md](ui-review.md) (2026-11-21, marked historical) asked for "while recording a bar with burst, frames, next-in countdown, progress and a large **Stop**". That bar exists, but its Stop became an icon, it is hidden on Record, and since then the tab, the HUD widgets and the full-screen button grew their own copies. Nothing in the earlier reviews anticipated the repetition; the whole-UI 30/40 hid this tab, which scores 22/40 on its own.

## Persona check

- **Owner at the tablet in sunlight, recording running, wants to know "is it fine, when does it end, how do I stop it".** On Track: finds the bar, cannot find Stop. On Record: finds Stop, reads six lines to get "burst 2 of 600, ends 16:10". Fails the at-a-glance test.
- **First-timer starting a burst plan.** Reaches "Repeat every (s)" and "Number of repeats", needs "Stops at whichever comes first" and "Give a number of repeats to see when it will end" to understand them. The plan sentence is correct but buried under paragraphs.
- **Drive on USB 3 on a Pi 5.** Sees the amber paragraph on every visit, learns to ignore it, and misses it the day it matters.
