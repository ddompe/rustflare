# Proposal: the settings rail (a right rail instead of tabs and Hide controls)

!!! note "Status"
    A proposal for the owner to review. Nothing is built. The reasons are in the [critique](2026-12-08-settings-rail-critique.md). The mockups are static HTML with the app's day-theme tokens (`web/src/styles.css`), invented neutral content and no external requests; the PNGs are renders of them at the real viewport sizes. All picture sizes are **computed from the CSS** for a 4:3 frame (the app was not run for this review); the model reproduces the owner's screenshot of the 1180 px tablet (about 722 x 546 px) within 3 percent. Tested on nothing: this is a design review.

## The idea

> "The show controls / hide controls is kind of async to the rest of the interface; instead make a right rail with icons and text for the settings (the settings rail), so instead of tabs we have panels that push. This gives a consistent UI: image at center, with overlays; status bar at bottom; left rail for controls and overlays; right rail for configs."

## Answers in short

1. **Is the frame more consistent?** Yes on a tablet and a desktop: tools left, setup right, picture in the middle, state below, and one place for each. It is **not** a gain on a phone in portrait, where the rail that fits is the bottom bar, i.e. the tab bar again. What is lost: nothing in state (the marks move onto the icons); the full-screen view if *Hide controls* is simply deleted; some discoverability of the fold.
2. **Push or overlay?** Push, with a fixed-width panel; the picture's box gets smaller by the panel's width and **a rail of 72 px more than today's tab strip costs**. Open: 13 to 17 percent less picture area than today on a tablet; folded: 31 to 68 percent more. Safe for tracking (the tracker reads the frame), but the picture's centre moves when the panel opens, so scale about the image centre and snap, do not animate.
3. **Phone.** Portrait: keep a **bottom rail** (alternative A), which is today's tab bar with the fold added. Landscape: a **right icon rail of 56 px** with a 300 px panel beside it, which costs no picture size. Right rails with overlay panels (B) and sheets dragged over the picture (D) are worse.
4. **Left rail.** Stays as it is. Boundary rule below; six controls cross it and are flagged.
5. **Panels.** One open at a time; tapping the open icon folds it; a labelled *Fold* in the panel header does the same; *Full picture* is its own action and replaces nothing.
6. **Recommendation: do it for tablet and desktop**, in four reversible steps, keep the bottom bar on the phone in portrait, a vertical bar on the phone in landscape. About 10 to 12 working days with the tests and the guide, of which the CSS-only first step (the layout) is two.

## 1. Alternatives for the frame

| | A. Today | B. Settings rail, panel pushes (the idea) | C. Settings rail, panel overlays the picture |
|---|---|---|---|
| Picture while a panel is open (1180 x 820) | 742 x 556 | 694 x 520 | 848 x 636 (panel on top of it) |
| Picture folded | n/a (a Hide controls is full screen) | 848 x 636 | 848 x 636 |
| What covers the Sun | nothing | nothing | the panel, in the part you are adjusting |
| Re-layout when a panel opens | none | picture resizes | none |
| Needs ADR 0022 changed | no | point 1 and 5 (header, tab bar) | point 2 (picture size) is kept, point 3 (chips) fights the panel |
| Verdict | works, has the corner button | **recommended on tablet and desktop** | no: guiding and exposure changes need the picture in view |

The mockups: [tablet, panel open](mockups/settings-rail/tablet-open.html), [tablet, folded](mockups/settings-rail/tablet-collapsed.html), [desktop, panel open](mockups/settings-rail/desktop-open.html), [desktop, folded](mockups/settings-rail/desktop-collapsed.html).

![Tablet 1180 x 820, Track panel open](mockups/settings-rail/tablet-open.png)
![Tablet 1180 x 820, panel folded](mockups/settings-rail/tablet-collapsed.png)
![Desktop 1440 x 900, Track panel open](mockups/settings-rail/desktop-open.png)
![Desktop 1440 x 900, panel folded](mockups/settings-rail/desktop-collapsed.png)

What the rail looks like (tablet and desktop): six items of 60 px (icon of 22 px, word of 11.5 px under it), each with the tone mark it has today in its top right corner; a gap; then four smaller items at the foot, *Files*, *Guides*, *Theme*, *Full picture*. The open item has a raised background, a border and an accent bar on the edge that faces the panel. The header keeps the name, the link state and the camera line, and loses all its buttons. The Start strip and the recording bar stay under the picture, as in the mockups; the status bar stays full width.

## 2. Widths and picture sizes (computed)

Model: header 56 px (34 px on a landscape phone), status bar 44 px (36 px landscape phone), the Start or recording strip 76 px (50 px landscape phone), 4:3 frame, picture = the largest 4:3 box that fits. *Today* uses the real CSS: panel `clamp(340px, 30vw, 440px)` (phone landscape `clamp(300px, 42vw, 400px)`), left rail 72 px (52 px on a phone). Proposed panel `clamp(320px, 28vw, 400px)` on tablets and desktops, 300 px on a phone in landscape. The tab strip's width is part of today's panel column.

| Viewport | Right rail | Panel (new, today) | Picture today | Picture, panel open | Picture, panel folded | Picture, Full picture |
|---|---|---|---|---|---|---|
| Tablet 1180 x 820 | 72 px | 330 (354) | 742 x 556 | **694 x 520** (-13 % area) | **848 x 636** (+31 %) | 1077 x 808 |
| Tablet 1024 x 768 | 72 px | 320 (340) | 600 x 450 | **548 x 411** (-17 %) | **779 x 584** (+68 %) | 1008 x 756 |
| Desktop 1440 x 900 | 72 px | 400 (432) | 924 x 693 | **884 x 663** (-8 %) | **955 x 716** (+7 %) | 1184 x 888 |
| Phone portrait 390 x 844 | bottom bar, 58 px high | sheet, the height left (about 350) | 326 x 244 | 326 x 244 | 326 x 244 (width-limited) | 390 x 292 |
| Phone landscape 844 x 390 | 56 px, icons only | 300 (354) | 352 x 264 | 352 x 264 | 352 x 264 (height-limited) | 509 x 382 |
| *Phone portrait, right rail (alternative B)* | 56 px | covers the picture | n/a | **274 x 206** | n/a | n/a |

Reading the table:

- On the tablets the picture is **width-limited**, so every pixel of rail and panel comes out of it. The 1024 px tablet loses the most when open and gains the most when folded: it is where the fold pays.
- On the desktop the picture is close to height-limited, so the cost is small either way and the gain is small. The desktop has no problem today; the rail is for consistency there, not for room.
- On the phone the picture is limited by the **other** dimension (width in portrait, height in landscape), so **folding does not make it bigger**. What a fold frees there is panel space; the mockups use it for the readouts (fps, exposure, mount, meridian, histogram) that are chips on the picture today, so it is a way to take widgets off the picture, not to enlarge it. Whether that is worth having is an open question for the owner.
- Left rail and right rail together: 144 px of 1180 (12 percent), 144 of 1024 (14 percent). If that is too much, the right rail goes to icons only (56 px) at 1024 px; the words matter less on the right than on the left because there are only six and they are learned.

## 3. The phone

The owner is unsure. The four options, as sketches at the phone's real proportions:

![Phone alternatives](mockups/settings-rail/phone-alternatives.png)

| | What | Fits? | Verdict |
|---|---|---|---|
| **A. Bottom rail + sheet** | The tab bar, renamed the rail, six items of 58 px with marks. Panel under the picture as today. Tap the active icon, or *Fold*, and the panel becomes a one-line peek of that area's state ("Track: following, 2.1 px") | Yes: picture 326 x 244, the same as today | **Use in portrait.** It is the one place a six-item rail fits at 48 px or more, and thumbs reach it |
| **B. Right icon rail + full-height overlay** | 56 px rail at the right, panel over everything | The picture falls to 274 x 206 and the panel covers it | No. Fails ADR 0022 point 2 |
| **C. One rail that changes side** | Bottom in portrait, right in landscape | Yes | **Use as the rule**: it is A in portrait and the tablet rail in landscape. The same component, rotated by a media query |
| **D. Slide-over, picture above** | A sheet dragged up over the lower half, no rail | The picture stays; the panel has its own tab row inside | No. Needs a drag, loses the state marks (no rail), and a drag on a sunlit glass tablet-sized screen is the gesture that fails most |

![Phone portrait, panel open](mockups/settings-rail/phone-portrait-open.png)
![Phone portrait, panel folded to a peek](mockups/settings-rail/phone-portrait-collapsed.png)
![Phone landscape, panel open](mockups/settings-rail/phone-landscape-open.png)
![Phone landscape, panel folded](mockups/settings-rail/phone-landscape-collapsed.png)

Notes for the phone:

- **Portrait.** The header keeps *Guides*, *Files* and *Full picture* as 44 px icons; the bottom bar replaces the tab bar one for one. Nothing is lost and little is gained except the fold and the consistent mark placement. Say that plainly in the ADR.
- **Landscape.** Six icon-only items of 50 px (300 px) fit the 312 px between header and status bar; the words are in the accessible names and on the first tap's tooltip chip. Header: three 34 px icons (the guideline floor of 44 px is met by padding the hit area to the header's height; today's landscape header is already 34 px). The panel is 300 px, the same as the minimum today, so the picture does not change.
- The left rail in phone landscape shows eight icons without scrolling; the rest scroll under an arrow, as today.

## 4. The boundary rule and every control

**Left rail: it acts on the picture or the pointing, now.** Momentary or reversible, needs the picture in view, and does not belong to any one step of the session. **Right rail: it sets the session up.** A value you set, check and leave. **Neither: it is a live action with a fixed place** (Start, Stop, Pause), under the picture, because the hand goes there.

| Control (today) | Today | Lands | Note |
|---|---|---|---|
| Slew pad (hold-to-move, STOP, speed) | Left rail card | **Left** | Flag: talks to the mount (Aim's subject). It needs the picture in view and must not push or resize while a hold is active. It stays a floating card |
| Go to | Left rail card | **Left** | Flag: same; the distance badge stays on the icon |
| Focus (EAF focuser card) | Left rail card | **Left** | Flag: two things called Focus on screen once the right rail exists |
| Focus tab (focus assist, sharpness number) | Tab | **Right, renamed Sharpness** (or merged into the left Focus card) | Flag. Rename needs the tour, the manual and the tests |
| Solve (Moon, planet, other) | Left rail card | Left | |
| Zoom +, Zoom - | Left, act at once | Left | |
| Stretch, Prominence, Overlays | Left toggles | Left | |
| Region | Left tool, **fields in the right panel** | Left, and its fields in a card on the stage, not the panel | Flag: today `region.active` forces the right panel open and Hide controls off. The card removes that coupling |
| Display | Left, card on the picture | Left | Settings in character, a picture tool in use (it changes only the view) |
| Widgets | Left, card | Left | |
| Camera tab: exposure, gain, bit depth, binning, region of interest, cooler, colour, optics link, flats and darks entry | Tab | **Right: Camera** | |
| Aim tab: mount connect, clock and place, meridian flip, park, home | Tab | **Right: Aim** | |
| Track tab: tracking state, Calibrate, Hold position, guiding settings, Centre the disc | Tab | **Right: Track** | |
| *Stop guiding* (red button in the Track panel) | Track tab | **Also on the bar when the panel is folded** | Flag, P1-5. Nothing that stops motion may live only in a panel that folds |
| Record tab: plan, After each burst, Storage, Advanced | Tab, setup only | **Right: Record** | Start and Stop are not here (below) |
| More tab: Ready card, optics, site and clock, storage, calibration and stacking, eclipse, power, advanced | Tab | **Right: More** | Matches [proposal-more-tab.md](proposal-more-tab.md) |
| Start, Snap (Start strip) | Under the picture, every tab | **Neither; stays under the picture** | Flag: Start is the only control that is both frequent and consequential; it does not move |
| Recording bar: Stop ring, Pause, plan | Under the picture | Same | Flag: Stop never goes into a rail or a panel |
| Setup progress (*Set up N of 5*) | Pill on the picture, bar in Camera | Pill stays; the rail marks the area of the next step with a numbered dot | See below |
| Files | Header | **Rail foot** (header on phones) | Opens the file manager screen |
| Guides (?), Theme | Header | **Rail foot** (header on phones) | |
| Hide controls / Show controls | Header, then a floating chip | **Full picture** at the rail foot (header on phones); the chip stays | Not a panel fold; see 5 |
| Status bar and the version | Bottom | Same | |
| HUD widgets, chips, notes chip | On the picture | Same | On a phone with a folded panel they may move to the freed space (open question) |
| Tour and glossary | `?` | Same | |

### Badges, dots and the setup progress on the rail

- The **tone marks** (`ok`, `warn`, `bad`, `rec`) are drawn by `ToneIcon` from the `tone()` function in `App.tsx`; they move to the top right of each icon unchanged, 15 px on the rail, with the same reason as `title` and screen-reader text. The state is as visible at a glance as in the tab strip and a little more so, because it is always at the same place on the edge.
- The **reason** in words: the open panel's first line (*Aim: the mount clock differs from the Pi*), and the status-bar messages of [ADR 0032](../adr/0032-messages-in-the-status-bar-live-state-on-the-bar.md) for what matters. No hover on a tablet, so a tooltip is not the answer.
- The **setup progress**: the pill on the picture stays (it is a chip, as ADR 0022 wants). The rail adds a **numbered dot** (1 to 5) in place of the tone mark on the area where the next step is, until that step is done; the dot is a different shape (a filled circle with a number) from the tone marks (check, triangle, cross, record dot) and goes when the step is done. One dot at a time.
- **Rec** is a red dot on the Record icon while recording, which also tells the person that the setup is open for the next recording, as the tab does today. The bar remains the control.

## 5. Panels: the rules

- **One panel open at a time**, as today (one tab). The rail is a vertical `tablist` with `aria-orientation="vertical"`; arrow Up and Down move between items (today Left and Right), Home and End as now; the panel is the `tabpanel`. Keeping the `tab` and `tabpanel` roles and the accessible names (*Camera*, *Aim*, ...) keeps the 106 `getByRole('tab', ...)` lookups in the tests valid.
- **The icon of the open panel** folds it. Because that is invisible, the panel header carries a labelled **Fold** button as well (and the tour says it). Tapping any icon while folded opens that panel. The fold state is saved in `ui.panel_open`, next to `ui.tab`.
- **Things that force the panel open**: choosing a region (today it forces Hide controls off), the tour stepping to a control in a panel, `openMore(...)` and `goto(...)` from a status-bar action or a setup step. All of them already go through `setTab`, which becomes the single place that also unfolds.
- **Full picture** is separate: `data-full`, as today, with its *Show controls* chip and its *Recording n/N · Stop* button, plus the guiding stop (item 5 of the migration).
- **Targets for sunlight**: rail items 60 px tall on tablet and desktop (50 px on a landscape phone, 58 px in the phone's bottom bar), never under 48 px; icons 22 px with a word at 11.5 px and weight 700, `--fg` on `--surface` in the day theme (the same contrast as the tabs now); the open item is shown with a border and a bar as well as a background, because a background alone vanishes in sunlight; focus ring `--focus`.
- **Animation and reflow**: **do not animate the width.** The picture box is a canvas, and a CSS width animation reflows it, the chips and the cards on every frame on a Pi-served page opened on a tablet. Snap the layout; at most a 120 ms opacity fade on the panel's contents. Keep the zoom and the anchor in image coordinates and scale about the image centre, so the Sun does not slide when the panel opens; check the floating cards (they sit at stage offsets) with a test.
- **Effect on the tour**: `tour.json` has 45 steps with a `tab` field and the anchors `tabs`, `tab-camera` ... `tab-more` (`data-tour` on the buttons). If the buttons stay buttons with the same `data-tour`, only the placement of the tooltip changes (it must avoid the rail edge: the tour already measures the target). Add one step that points at the fold button. A step that points at a panel control must unfold first, which `setTab` does. `web/e2e/tour.spec.ts` fails if a step points at nothing, which is the guard. Regenerate the manual pages with `node web/scripts/gen-guide-docs.mjs`.
- **Effect on the tests**: the `tab` role lookups stay. Four places click *Hide controls* / *Show controls* (`round2.spec.ts`, `round3.spec.ts`, `picture-controls.spec.ts`) and change to the new *Full picture* name or keep the name. Layout checks in `round2.spec.ts` and `round3.spec.ts` (sizes at several viewports) change numbers. A test that clicks the tab it is already on would fold the panel if tap-the-active-icon is on; hence step 4 below is separate.

## 6. Migration plan (each step ships alone and keeps CI green)

| # | Step | What changes | Tests | Effort |
|---|---|---|---|---|
| 0 | Measure | A Playwright script that screenshots the real app at the five viewports and records `.live` sizes; replaces the computed table with measured numbers | none (a script under `web/e2e/*-shots.mjs`, like the existing ones) | 0.5 d |
| 1 | **The layout, CSS only** | On tablet, desktop (the existing `min-width` queries) the `.tabs` element moves to a vertical right rail outside the panel; same DOM, same roles, same names; panel left of it; phone portrait unchanged | Update size numbers in `round2` and `round3`; screenshots | 2 d |
| 2 | Foot of the rail | `?`, *Files*, theme and *Hide controls* (renamed *Full picture*, same state) move to the rail foot on tablet and desktop; header shrinks; phones unchanged | `round3` (Files, theme, Hide controls are whole and tappable), `round2`, `picture-controls`; `docs/guide/screen.md` | 1.5 d |
| 3 | **Fold** | `panelOpen` state, a *Fold* button in the panel header, picture re-centres about the image centre, `setTab` and `region.active` force it open; saved in `ui.panel_open` | New spec: fold, reopen, the tour, Region; no existing test changes | 2 d |
| 4 | Tap the active icon | The shortcut | Audit helpers that re-click the current tab; add a click-twice spec | 1 d |
| 5 | Stops that cannot fold | *Guiding · Stop* beside the recording bar whenever the guider runs; the rail's Track mark stays state only | New spec; `TrackTab` keeps its button | 1 d |
| 6 | Names and Region | Right *Focus* becomes *Sharpness* (or merges into the left card); Region gets a card on the stage | Tour text, `focus.spec.ts`, `region-ui.spec.ts`, manual | 1.5 d |
| 7 | Phone | Landscape vertical rail of 56 px with a 300 px panel; portrait bottom bar gets the fold and the peek line | `round3` phone viewports | 1.5 d |
| 8 | Tour, ADR, guide | One step for the fold, tour anchors checked, a new ADR (it supersedes ADR 0022 points 1 and 5 on the header and the tab bar), the manual screenshots regenerated | `tour.spec.ts`, the guide check in CI | 1.5 d |

Total about 12 working days at a careful pace, 8 to 10 with a coding agent; steps 1 to 3 are the useful part and about 5 days. Step 1 is reversible by a media query.

## Risks

- **The picture is smaller while a panel is open** on a tablet (13 to 17 percent). If that is a problem in the field, the panel goes to 300 px and the rail to 56 px, which gives 740 x 555 at 1180 px (nearly today's size) at the price of words under the icons.
- **People may not fold.** Then the change costs 72 px for the same layout. The *Fold* button, the tour and the saved state are the mitigation; measure with the owner for a session.
- **Stop guiding hidden by a fold.** Covered by step 5; do not ship step 3 without it.
- **Naming clash** between the two Focus items until step 6.
- **Manual and screenshots**: every picture in `docs/img/manual/` is of the old frame.
- **Static mockups**: these were not tried on the tablet in sunlight; the contrast is the day theme's, as the tabs have.

## Recommendation

**Do it for tablet and desktop, keep the phone close to today.** In order:

1. Steps 1 to 3 and 5 (a rail on the right, the foot, the fold, the guiding stop). Try it on the tablet for one session.
2. If it works, steps 4, 6, 7, 8.
3. Do **not** delete the full-screen view; call it *Full picture* and give it its own icon.
4. On the phone in portrait do not put a rail on the right; the bottom bar is the rail.

The alternative of keeping the tabs and only moving *Hide controls* (for instance into the panel's own header as a button next to the tab names, or to the foot of the left rail where the other picture tools are) costs about two days and removes the corner button, but it gives neither the fold nor the symmetry. If the owner mainly wants *Hide controls* to belong to the rest of the interface, that is the smaller answer; if they want the frame, the rail is the answer.
