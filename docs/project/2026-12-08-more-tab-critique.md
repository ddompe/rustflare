# More tab: design critique (2026-12-08)

!!! note "Status"
    A design review. Nothing in `web/src` was changed. The proposals and mockups are in [proposal-more-tab.md](proposal-more-tab.md). The Record tab is being reviewed separately; overlaps are marked **(Record)**.

## Method and limits

- Read every panel under More (`web/src/components/MoreTab.tsx` and the components it mounts), the tour steps and the e2e tests that touch it.
- Ran the simulator build (v0.16.0 binary, current `web/dist`) and looked at More on an iPhone-sized viewport (390 x 844) and a tablet landscape one (1180 x 820): [phone](mockups/more-tab/current-phone.png), [tablet](mockups/more-tab/current-tablet.png). Simulator only; no hardware, no sunlight. The sunlight comments come from the day-theme tokens and sizes, not from outdoor testing.
- The Impeccable tool found no `PRODUCT.md` or `DESIGN.md` and there is no `.impeccable/critique/` folder, so no earlier Impeccable critique exists. Context came from `AGENTS.md`, [ADR 0021](../adr/0021-use-profiles.md), [ADR 0022](../adr/0022-fixed-view-and-overlay-chips.md) and [ui-review.md](ui-review.md). This is an Operate surface: one person, one hand, bright daylight, a phone.

## What changed since the last critique

The last review that covers More is [ui-review.md](ui-review.md) (2026-11-21). It described More as "set once": Display, Optics, Storage, RAM buffer, Flats, Startup, "each one collapsed line with a summary". Since then:

| Then (2026-11-21) | Now |
|---|---|
| 6 sections | 13 rows (14 with the Auto-Lock note) |
| Flats in More | Flats and Darks moved to Record (still there); More keeps a manual Flat and Darks choice for the stacker |
| No stacker | Stacking (service state, 9 settings, Open stacks in Files) |
| No set-up flow | "Set up N of 5" strip; two of its five steps (Optical setup, Site) land in More |
| One storage chooser | Storage plus a Record line with a Change button, direct I/O, SD-card reserve, USB warnings |
| (none) | Power and computer, Plate solving (index download), Eclipse (checklist, rehearsal, mode, trace), Session log, Folder names, Guides, sampling report, measured Barlow |

The disclosure-row pattern held up and the summaries are good where they exist. The tab has grown by about 2x without a change of structure: it is the order in which features were added.

## Prioritised findings

### P0. Calibration is chosen by hand in a place that no longer decides it

More > Stacking > Stacker settings has a **Flat** dropdown and a **Darks** tick list. They write `flat` and `darks` into `stack.json`. Since ADR 0024 and the library, calibration is derived: the recorder writes `catalog.json` with the exact library dark and flat for each recording, and bursts stacked from memory carry the exact ones (PR #261). The stacker applies only an exact match; a nearest match is named in the manifest note and never applied (`crates/stack/src/calib.rs`, `choice_from_catalog`). The manual choice is only a fallback for recordings with no catalog entry, and it applies silently.

What is wrong for the user:

1. **It implies a duty that no longer exists.** A visitor sees two controls and concludes they must pick the right dark and flat. The hint "Each recording gets the dark with its exposure and gain; none is applied if none matches" describes the old rule (exposure and gain), not the match key (camera, region, bit depth, offset, gain, exposure, temperature, optical setup).
2. **It can override the right answer without saying so.** A ticked dark or a chosen flat that was right last month is applied to stacks where nothing exact exists. Nothing on screen says "a fixed flat is on".
3. **The list is not scoped.** `info.calibration` is every dark and flat on the drive, labelled by file name, frames, exposure and gain. Two cameras or two optical setups show as one pile with no camera or setup in the label.
4. **What was used is invisible.** Each stack entry already carries `dark_applied`, `flat_applied` and `notes` ("dark: ... (exact match, from catalog.json)", "flat: ... is only a nearest match (differs: ...): not applied"; the FITS header has `DARKCORR` and `FLATCORR`). The web UI reads none of that: the type exists in `Stacking.tsx` but only the Files line shows "dark, flat" flags (`FileManager.tsx`), and never the reason. The one question an imager has after a stack ("did it use a flat, which one, and if not why") is answered nowhere.
5. **Two meanings of "applied" next to each other.** On Record, *Darks: not applied* and *Flats: not applied* mean "not subtracted in the live view". In More, the same words would describe stacks. A stack can have `DARKCORR = T` while Record says *Darks: not applied*.
6. **The Stacker settings are duplicated (Record).** After each burst > Stacker settings (Record) repeats Stack finished recordings, Multi-point, Keep best (from video), Black disc and its size, with a link back to More for the rest. Three different "Keep best (%)" fields exist, one of them in two places. `round3.spec.ts` pins the labels.

Design direction (see the proposal): replace the pickers with a read-only **Calibration** card: what the camera is set to now, which library dark and flat match it exactly (or that none does, and what to do), and what the last stack actually used and why, taken from the manifest note and `DARKCORR`/`FLATCORR`. An **Override** survives only as a collapsed "Fixed dark or flat" fallback, off by default, with a chip when it is on.

### P1. More is a junk drawer, ordered by history

Thirteen rows with seven different jobs, in the order they were built:

| Job | Rows |
|---|---|
| Describe the equipment (once per setup) | Optical setup, Site |
| Where data goes and how it is made (once, then glanced at) | Storage, RAM buffer, Folder names, Stacking, Plate solving (index files) |
| Live-session preference | Display |
| Event | Eclipse (a checklist, a rehearsal, a mode and a trace) |
| The computer | Power and computer, Startup |
| Diagnostics for the developer | Session log |
| Help | Guides and glossary |

Nothing says which rows matter before the first recording. The one place that has the order (the *Set up N of 5* strip) covers camera, profile, optics, site, mount, and never mentions storage, calibration or the stacker, which decide whether the evening's data is usable. **Display** is the strongest misfit: it is a live control, it duplicates the rail's Display, Stretch, Prominence and Overlays buttons on the picture, and it is the first row. Eclipse is an event workflow (checklist and rehearsal) parked in a settings list.

### P1. On a phone, More is two and a half rows

With the picture and the Start button on top (ADR 0022: the page never scrolls, the picture keeps its size), the More panel on a 390 x 844 phone is about 250 px of list ([screenshot](mockups/more-tab/current-phone.png)). The Auto-Lock note, shown until dismissed, takes about half of it; Display, Optical setup and part of Site are all you see. On a tablet the rail shows about 8 of 13 rows. A first-time user does not know there are 13.

### P1. Controls and rows with no visible state, or state that lies by omission

- Row summaries mix two things: **state** ("grayscale · 3 rings", "ready", "1024 MB") and **description** ("where captures are saved", "camera and setup tags", "tour of the app, what the words mean"). A description is not information. Storage, the most consequential row, says *where captures are saved* and not how much room is left, even when the drive is FAT32 or the stick is on a bad USB port; those warnings appear only after opening the row.
- Rows can have an empty summary: Plate solving and RAM buffer before the status arrives, Power on a Pi that reports no input voltage.
- Warnings do not propagate: a measured-Barlow mismatch does (row text), a FAT32 limit, a USB 3 warning, SD-card use and an unsynchronised clock do not reach the row or a tab dot.
- Actions that save themselves look the same as actions that need a Save button (see consistency).
- The *Fixed* Flat or Darks selection has no indicator anywhere.

### P2. Jargon and text volume

- Developer language in the UI: "Write recordings directly to the drive ... skips the Linux page cache", "frame_gap events", index series numbers ("index 4107"), `RUSTFLARE_FIXTURES=<folder> cargo test -p rustflare-server ...` in Session log, "lane", "multi-point alignment", "Keep best (%): stacked from a video file", "RAM buffer", "ring in shared memory".
- Volume: Eclipse is a checklist, a rehearsal panel, three paragraphs, a switch and a closing essay; Plate solving opens with a paragraph; Power has a hint paragraph under nearly every control. The tour and glossary carry the explanation already (`[[flat]]`, `[[index-files]]`, `[[catalog]]` terms exist), so the panels can link a word instead of repeating it.
- Hints are .85 to .88 rem muted text. Fine indoors; in sunlight on a phone the muted-on-dark text is the first thing to wash out. The day theme is darker and has the right contrast tokens (`--muted #3a332f` on `#f6f3ef`), but hints still carry the decisions ("Set buffer is off until you type a new size").

### P2. Defaults the user must not need to touch, shown as equals

RAM buffer, direct I/O, SD-card reserve, preview fps, bullseye ring size, mask size, session-log picture interval, power thresholds, the stacker's When, Multi-point, "Also stack older recordings", the safety margin (Record) sit at the same level as Site and Optical setup. Fewer than five of them ever need a change; the rest are tuning knobs that should say "automatic" and hide behind one **Advanced** row, as Record already does.

### P2. Inconsistent naming, placement and saving

- **Saving:** Site has *Save site*; Plate solving has *Save*; Storage has *Use this drive*; RAM buffer has *Set buffer*; Folder names has a *Save* per row; Stacking, Power, Startup, Session log, Eclipse and Display save on change or on blur. The user cannot predict whether a typed value has taken effect.
- **Names:** the row is *Optical setup*, the code and tour call it *optics*, the dialog says *Manage*, the guide says *Optical setup (your telescopes)*; *Power and computer* vs *Startup* (both about the computer); *Folder names* (the tour, the code) vs *tags* (the API, the catalog); *Guides and glossary* vs the **?** button; *Stacker settings* is a section inside *Stacking*.
- **Depth:** Stacking > Stacker settings, Optical setup > Sampling report and Manage, Eclipse > Settings: three levels of disclosure on a phone, and the headings differ (`h2.subhead` in Display, `h3` in Eclipse, none elsewhere).
- **Duplicates:** Display (rail), Stacker settings (Record), Storage (Record line with Change), Site (Aim, *Mount time and place*, writes the mount's clock and place).
- **Guide drift:** `docs/guide/more.md` lists a *Version* section that does not exist in the tab (the version sits in the status bar), and its screenshot note lists eight sections.

### P3. Tablet use

At 1180 x 820 the rail is 400 px wide and the picture dominates; the layout works, but the tablet's extra room is not used: nothing is shown beside the list, so the user opens a row, reads, closes, opens the next. The picture is the most valuable thing on a tablet, so a calibration check or the storage status cannot sit beside it unless it is a chip.

### Things that work and should be kept

- Disclosure rows with a right-aligned summary, 56 px high; the open row is remembered.
- Gate hints that say why a control is off (profile rules, ADR 0021).
- Power shows only where there is something to show; the Optical setup row carries a warning in its summary ("size check suggests 3.34x").
- The stacker states in plain words ("starts it again by itself") with no shell commands.

## Inventory of panels and controls

"Needs it" says when; "State shown" says where the current value is visible without opening the row.

| Panel (row summary) | Control | Does | Needed | State shown |
|---|---|---|---|---|
| Notice | Got it (Auto-Lock, Add to Home Screen) | Dismisses a phone-setup tip | once | the notice itself |
| **Display** (tint, rings) | Auto-stretch | Brightens dim 16-bit preview | live | rail Stretch button; row summary no |
| | Prominence view, Mask size | Software coronagraph in the live view | live | rail Prominence button; chip |
| | Brightness, Contrast, Gamma, Colour, Invert | Display transform | live, rarely | summary shows colour only |
| | Crosshair, Thirds grid, Show overlays, edge circle, centre dot, Bullseye rings, Ring size | Overlays | setup, then live | on the picture |
| | Preview fps | Stream rate | once (Wi-Fi) | row no |
| | Reset display | Defaults | rare | no |
| **Optical setup** (setup name, focal length, scale) | Setup dropdown, Manage (dialog) | Choose or edit telescope, barlow/reducer, pixel size, binning | once per scope | row summary |
| | Measured scale, Sampling report (nested) | Compares entered and measured size; says if under/over-sampled | once per scope | summary (mismatch) |
| **Site** (lat, lon) | Latitude, Longitude, Use this device's location, Save site | Site for Go to Sun and the ephemeris | once per site | summary; clock sync line inside |
| **Stacking** (state, count) | Service status line | Says what the stacker is doing | after a burst | summary |
| | Open the stacks in Files | Opens Files | after a burst | no |
| | Stack finished recordings, When (3 choices), Keep best (%), Multi-point, Black disc and size, Also stack older recordings | Stacker policy | once, defaults fine | summary (keep, when, off) |
| | **Flat** dropdown, **Darks** ticks | Manual fallback calibration | should be automatic | **none** |
| **Storage** (where captures are saved) | Save to, Use this drive, Eject | Pick drive | once per drive, session start | Record line; row no |
| | Keep this much free (GB) | SD-card reserve | rare | no |
| | Write recordings directly | Skips page cache | troubleshooting | no |
| | FAT32, USB and SD warnings | Read-only notes | when present | only inside the row (and the Record line) |
| **Folder names** (camera and setup tags) | One text field and Save per camera and setup | Short names in folder and file names | once | no |
| **Power and computer** (battery, V) | Under-voltage stop, battery stop and level, power off after, Keep awake | Safety and sleep policy | once per machine | summary (battery, V) |
| **Plate solving** (ready, downloading) | Longest focal length, Storage for index files, Save, Download or Stop | Index files for solving | once | summary |
| **RAM buffer** (MB) | MB field, Set buffer | Capture buffer size | once, rarely | summary |
| **Eclipse** (mode, eclipse now) | Checklist, Rehearsal, Eclipse mode, Debug trace | Event preparation and settings | days before and on the day | summary, chip on the picture |
| **Session log** (recording, off) | Save frame when tracking is lost, Record a session log, picture interval | Diagnostics | when something went wrong | summary |
| **Guides and glossary** | Open the guides | Tours, glossary | first sessions | no |
| **Startup** (reconnects, manual) | Reconnect camera and mount at startup | Reopens devices after a restart | once | summary |

Counts: 13 rows, roughly 50 individual controls, 3 levels of disclosure at most.

## Sorting by when it is used

- **Live, in the session:** Display (duplicate of the picture's own buttons), Eclipse mode on the day, Stacking status after a burst, Storage space.
- **Once per equipment or site:** Optical setup, Site, Folder names, Plate solving index, Storage choice, Power policy, Startup.
- **Almost never:** RAM buffer, direct I/O, SD reserve, session log, stacker tuning, safety margin.
- **Defaults to hide:** everything in the previous line plus preview fps and ring size.

## First-session set-up workflow

The strip says *Set up 1 of 5* (camera, profile, optics, site, mount). A first-time user's real order is camera, profile, optical setup (so the Sun's size is known), site and clock, mount, **storage**, **a dark and a flat**, then record. Storage and calibration are where this fails: the Record line shows where it saves, but the *no flat* state of the calibration appears only if the user opens Stacking and notices that nothing is chosen. The strip ends before the two things that decide whether the stacks are usable. Optics and Site are single rows with nothing to say what is the next step after them.

## Recommendations in priority order

1. Replace the manual Flat and Darks with a derived Calibration card and a collapsed fallback (P0). No server change is needed; the data is in `/api/stack` entries and `catalog.json`.
2. Show state, not description, on every row; propagate warnings (Storage, Calibration, Stacker, Clock) to the row and to a one-line checklist at the top of More.
3. Group the rows by when they are needed (before you start, this session, computer, help) and move Display out of More (it is on the picture already).
4. One **Advanced** row for the knobs with good defaults; one saving rule (change applies at once, or an explicit Save for numbers).
5. De-duplicate the Stacker settings with Record; give *applied* one meaning.
6. Remove developer text from the app (Session log's `cargo test`, "page cache") or move it behind a "Details" link to the guide.
7. Add Storage and Calibration to the first-session checklist.

Next: [proposal-more-tab.md](proposal-more-tab.md).
