# Proposal: the More tab

!!! note "Status"
    A proposal for the owner to review. Nothing here is built. The reasons are in the [critique](2026-12-08-more-tab-critique.md). The mockups are static HTML with the app's real design tokens (`web/src/styles.css`), invented neutral content, no external requests; the PNGs are renders of them. The mockups show the panel at full height; on a phone the real panel sits under the picture (ADR 0022) and scrolls.

## The one decision that is not a matter of taste

Stacking's Flat and Darks pickers go. The calibration is derived from the library and the recorder's `catalog.json`; the More tab should say **what was chosen and why**, and offer an override only as a collapsed fallback. This is in all three options below.

![Calibration card, phone](mockups/more-tab/calibration-phone.png)
![Calibration card, day theme](mockups/more-tab/calibration-phone-day.png)

What the card shows ([HTML](mockups/more-tab/calibration-phone.html), [day theme](mockups/more-tab/calibration-phone-day.html)):

1. **For this camera now.** The settings the match key is built from (exposure, gain, region, bit depth, temperature, optical setup). Under it, the library dark and flat for this camera and setup, each with a state tag in words: *exact*, *none for this setup*. If something is missing, one action: *Take flats on the Record tab* (opens Record at the Flats section).
2. **Last stack.** Which dark and flat it used, or that it used none and why, in the words of the manifest note: "exact match, from catalog" or "only a near match existed (differs: optical setup)". Source: the stack entry's `dark_applied`, `flat_applied`, `notes` (already in `/api/stack`) and the FITS `DARKCORR` and `FLATCORR`. One sentence explains the rule: a near match is never applied.
3. **Fixed dark or flat** (collapsed; summary *off · the library decides*). Inside: the old Flat dropdown and Darks list, scoped to the current camera and labelled by camera and setup, with the text "Used only for recordings with no exact match." When anything is set the row summary says *on* and a chip shows on the card and in the Ready checklist, so a fallback cannot hide. A *Clear* button removes it.
4. **Stacker** (collapsed): what Stacking has today minus calibration (enable, when, keep, multi-point, black disc, older recordings), with the Record tab's After each burst > Stacker settings reduced to the burst-only choices and a link here (see Record overlap below).

Open questions for the owner: whether the override is needed at all (if every recording has a catalog, it is dead code); I have kept it because the manual choice is what a stack made before the library falls back to. Also the word *library*: the guide and ADR 0024 use it; the mockup keeps it.

## Three structures

### A. Tidy More (one tab, grouped, status first)

![More home, phone](mockups/more-tab/more-home-phone.png)

[HTML](mockups/more-tab/more-home-phone.html). Keep the tab, name and the disclosure-row pattern. Change what is on it:

- **A "Ready to record?" card on top**: one line per check (optical setup, site and clock, storage, calibration), each a state in words, each a tap to its row. It is the continuation of *Set up N of 5* after the Sun is framed, and it is where storage and calibration finally get named. Warnings (FAT32, USB 3, no flat, clock not synchronised) show here, not only inside a row.
- **Four labelled groups**, in the order of use: *Before you start (set once)*: Optical setup, Site and clock, Storage, Calibration and stacking. *This session*: Eclipse. *Computer*: Power and computer, Advanced. *Help and records*: Guides and glossary, Logs and folder names.
- **Display leaves More.** It is on the picture's rail already (Display, Stretch, Prominence, Overlays). A *Display* sheet reachable from the rail replaces the row; no other copy.
- **Advanced** collects RAM buffer, direct I/O, Startup, SD-card reserve, preview fps, plate-solving numbers, with each value's summary reading *automatic* when it is the default.
- **Logs and folder names** merges Session log and Folder names; the developer text goes to the guide.
- One saving rule, stated once at the top of Advanced: *changes apply when you leave the field*; the numeric panels (Site, Plate solving, RAM buffer) use the same button label, **Save**, and show *Saved* on the row summary.

Cost: moderate; all inside `MoreTab.tsx` and its panels; no new routes.

### B. "Setup" hub with sub-pages (rename More)

![More, tablet landscape](mockups/more-tab/more-tablet-landscape.png)

[HTML](mockups/more-tab/more-tablet-landscape.html) (this is the tablet rendering of A and B; the difference is the tab name and sub-pages). The tab is renamed **Setup**, with the Ready card, the same four groups, and each group row opens a **sub-page with a Back link** rather than an accordion (as in the calibration mockup). On a tablet the row can expand beside the picture instead. Calibration and stacking, Storage and Optical setup become pages with their own status header.

Pro: a sub-page has the whole panel height on a phone (the accordion shares it with the picture and the other rows); a hub reads as a hub. Con: a page stack inside a tab that never scrolls needs a Back and a remembered location; the *open row is remembered* behaviour (`ui.more_open`) changes meaning; ~50 e2e lines click `More` then open a row.

### C. Dissolve More: put each thing where it is used

Display to the picture. Calibration and Storage to Record (they already have a line or a section there). Site, Optical setup and mount time to Aim. Plate solving to Track. Power, Startup, Advanced, Logs, Guides to a small *System* sheet from the header (next to **?** and **Files**). The tab bar goes from six tabs to five.

Pro: every control is where the task is; no drawer. Con: it spreads one first-session flow over four tabs; Record is being reworked separately and would grow; the first-session checklist would have to deep-link into four tabs; the biggest e2e, tour and guide churn; Site and the mount's own clock already confuse (Aim has *Mount time and place*) and this adds a third place.

## Comparison

| | A. Tidy More | B. Setup hub | C. Dissolve |
|---|---|---|---|
| Fixes the calibration problem | yes | yes | yes |
| Fixes the junk drawer | mostly | yes | yes |
| Phone height for a panel | same as today | best | best |
| Tablet use of space | small gain | gain (beside picture) | n/a |
| Tests changed | about 12 | about 25 | about 45 |
| Tour and guide churn | low | medium | high |
| Risk | low | medium | high |
| Reversible per step | yes | yes | hard |

## Recommendation

**A, shipped in steps, with B's sub-page only for Calibration and stacking** (it needs the height). Rename **More** to **Setup** as a last, separate change once the grouping has proved itself; it is a mechanical rename (~50 test locators) and the owner may prefer to keep the name. Do not do C: the first-session flow stays in one place, and Record's rework should not also absorb Storage and Calibration.

## Migration steps

Each step is one PR and keeps CI green.

1. **Calibration card (the P0).** New `Calibration` component in More; reads `/api/stack` (the config, `calibration` and the latest entry's `dark_applied`, `flat_applied`, `notes`). Move the Flat and Darks controls into a collapsed *Fixed dark or flat* with a camera- and setup-scoped list; add the *on* indicator and a Clear. Rename the Record summaries from *applied / not applied* to *live view: on / off* so *applied* means one thing.
   - Server: none required. If the latest entry's note lines are needed per recording rather than as the last stack, expose them already present in the manifest through `/api/stack` (`notes` is part of `StackEntry`).
   - e2e: `ui.spec.ts` *Stacking: the stacker, its settings...* (line ~503; it opens the section and `Stacker settings`, so keep the disclosure title); add a test of the card with a stack that has a nearest match (the synthetic stack tests have the case, `crates/stack/tests/synthetic.rs` ~394). `round3.spec.ts` ~541 reads the label list for *Keep best*: update when Stacker settings are de-duplicated.
   - Tour: step `stack` ("Its settings live in More") gets a sentence on calibration; `darks` and `flats` steps (Record) say they are for the live view and for taking the library; `tags` already mentions the catalog.
   - Guide: `docs/guide/stacking.md` ("The page: More > Stacking", Tuning) and `docs/guide/more.md` (Stacking); `docs/guide/record.md` if the Record wording changes. Run `node web/scripts/gen-guide-docs.mjs` then, because the tour text changes the generated walkthrough and glossary.
2. **Ready card and state-first summaries.** Replace description summaries with state ("212 GB free", "log off"); add the checklist (reads `setupDone`-style status, storage and calibration). No new routes.
   - e2e: `round2.spec.ts` and `ui.spec.ts` assertions on row summaries (`where captures are saved`, `camera and setup tags`); add Ready-card cases.
   - Tour: add one step on the Ready card; the *Set up N of 5* strip gains *Storage* and *Calibration* as steps 6 and 7 only after the owner agrees (it changes the count and `round3`/`setup` tests that say "of 5").
   - Guide: `docs/guide/more.md`, `getting-started.md`, `screen.md`; fix the stale *Version* section.
3. **Group the rows and move Display.** Four group headings; Display row removed; a Display sheet from the rail; Advanced row; Logs and folder names merged. The tour anchors `more-optics`, `more-stacking`, `more-foldernames`, `more-platesolve`, `more-eclipse` must survive (tour.spec fails if a target vanishes): keep `data-tour` ids, point `more-foldernames` into the merged row.
   - e2e: every test that opens *Display* in More: `ui.spec.ts` ~812 to ~876 (auto-stretch stays in step with More > Display), `picture-controls.spec.ts`, `round2`/`round3` (`tab(page, 'More')` flows that expand Display); `openMoreItem(page, title)` in `ui.spec.ts` uses the exact title: update titles it passes (`Folder names`, `RAM buffer`, `Startup`, `Session log`).
   - Tour: `tags` step target; step texts that say "in More" for moved rows.
   - Guide: `docs/guide/more.md` (sections), `screen.md` (Display), `plate-solving.md` (the row name).
4. **One saving rule and the developer-text clean-up.** Same button label, a *Saved* state; remove the `cargo test` line and the page-cache wording behind a link; `docs/guide/more.md`, `troubleshooting.md`. e2e: tests that click *Save site*, *Set buffer*, *Use this drive*, *Save* (`solve.spec.ts`, `ui.spec.ts`, `power.spec.ts`).
5. **Phone Auto-Lock note** moves from the top of the panel to *Help* (one line, shown in the Ready card until dismissed). It frees half of the phone panel for the first session. `ui.autolock_seen` is kept.
6. **Optional:** rename More to Setup. About 50 locators `getByRole('tab', { name: /^More/ })`, `tab(page, 'More')`, the `round3` tab-order test, the `tour` `"tab": "more"` entries, `data-tour="tab-more"`, the guide, the manual screenshots.

## Record-tab overlaps (for the other review)

- Flats and Darks sections on Record: keep them for taking and the live view; change *applied / not applied* wording (above).
- After each burst > Stacker settings duplicates More > Stacking; propose one home (More) and a link.
- The Storage line and Change button on Record show the same state as More > Storage; the Ready card should read the same data.
- Three *Keep best (%)* fields in two places.

## What I did not test

Simulator and static reading only. The day-theme mockup is a rendering of the day tokens, not an outdoor test. The statement that the calibration override is a pure fallback is from the owner and from `calib.rs` notes ("the configured one was used"); I did not trace the stacker's fallback order beyond that.
