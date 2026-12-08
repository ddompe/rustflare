# Settings rail critique, 2026-12-08

Method: DEGRADED: single-context (delegated read-only run; no PRODUCT.md exists, so `impeccable context` asked for init and this scoped critique proceeded on the code). Assessment A was done by reading `App.tsx`, `Rail.tsx`, `StatusStrip.tsx`, `styles.css` (the grid, the `data-full` rules, the landscape queries), `Tour.tsx`, `tour.json`, ADR 0022 and ADR 0029, and the two owner screenshots of v0.19.0 (Record tab while recording; Track tab with the bar). Nothing was run: no server was built, so the widths below are **computed from the CSS** with a 4:3 frame and the bars' heights read from the screenshots (about 722 x 546 px for the picture on the owner's 1180 px wide tablet, which the model reproduces to within 3 percent). The mockups in [`mockups/settings-rail/`](mockups/settings-rail/) are static HTML with the app's day-theme tokens and invented content. Surface mode: Operate, used in sunlight on a tablet. The proposal is in [proposal-settings-rail.md](proposal-settings-rail.md).

The owner's idea: replace the tab strip and the *Hide controls* button by a **right rail of icons with text (the settings rail)**; a tap opens a panel that **pushes** the picture; picture in the middle, status bar at the bottom, **left rail for controls and overlays, right rail for configuration**. "Not sure how it would look on a phone."

## Verdict in one paragraph

The frame is right and the owner's diagnosis is right: *Hide controls* is the one control in the header that is not about the page, it is about the layout, and it lives in a corner far from the thing it hides. A symmetrical frame (tools left, settings right, picture between, status below) is easier to explain than a tab strip on top of a panel. But three claims in the idea do not survive the numbers: **(1)** on a phone in portrait a right rail does not fit, and the rail that does fit (at the bottom) is the tab bar again; **(2)** *Hide controls* is not "fold the panel", it is "full-screen the picture" (header, Start strip, panel and tabs all go), so a fold gives a smaller gain and cannot replace it; **(3)** pushing makes the picture **smaller than today** while a panel is open (about 13 percent less area on the 1180 px tablet, 17 percent on the 1024 px one), because the rail costs 72 px that the tab strip did not. The win is the folded state (31 percent more area on the 1180 px tablet, 68 percent on the 1024 px one). Recommendation in the proposal: do it for tablet and desktop, keep a bottom bar on the phone in portrait, a vertical icon bar in phone landscape, and keep a separate *Full picture* action.

## What the screen has today (checked in the code)

| Fact | Where |
|---|---|
| The tab strip is a `tablist` of six buttons with a tone mark each (`ok`, `warn`, `bad`, `rec`) and a screen-reader reason; arrow keys move between them; the last tab is saved in `ui.tab` | `App.tsx:131-178`, `onKey` |
| At 700 px wide and landscape, or 900 px and wider, the tab strip sits above the panel in a right column of `clamp(340px, 30vw, 440px)`; below that it is a bottom bar | `styles.css:44-47` |
| Phone landscape (height 520 px or less): header and tabs share the top row, panel `clamp(300px, 42vw, 400px)` at the right | `styles.css:756-767` |
| *Hide controls* sets `data-full`: **header, tabs, panel and the Start strip are `display: none`**, the picture takes the screen, the left rail and the status bar stay; while recording a *Recording n/N · Stop* button floats on the picture; choosing a region switches it off | `styles.css:777-779`, `App.tsx:60, 196-197` |
| The left rail is already 12 icons: Slew, Solve (profile-dependent), Go to, Focus, Zoom +, Zoom -, Stretch, Prominence, Overlays, Region, Display, Widgets; the first four open **floating cards** on the stage, the rest act at once | `Rail.tsx` |
| The recording bar and the Start strip are under the picture on every tab (not in a rail) | `StatusStrip.tsx` |
| Tests that depend on the tab strip: 106 `getByRole('tab', ...)` calls in 15 specs, 4 places that click *Hide controls* / *Show controls*; the tour has 45 steps with a `tab` field, and the `tabs`, `tab-camera` ... `tab-more` anchors | `web/e2e/*.spec.ts`, `tour.json` |

## Prioritized findings

**P1-1. Hide controls is full screen, and the idea would lose it.** *Hide controls* removes the header, the Start strip, the panel and the tab bar so the picture gets the whole window above the status line (`data-full`). A panel that folds frees only the panel's column. On the 1180 px tablet that is 848 x 636 px of picture folded, against 1077 x 808 px full. The owner uses the full view to look, to frame by eye, and for the cards to have room (ADR 0029, point 7). Replacing the button with "tap the active icon" removes a mode people use. Fix: two actions with two icons: **fold** (tap the active rail icon, or the chevron in the panel header) and **Full picture** (its own icon at the foot of the rail, and a double tap on the picture's empty area stays unclaimed because the picture is also the place where taps pick the anchor). Keep the floating *Show controls* chip and the Stop-while-recording button as they are.

**P1-2. A right rail does not fit a phone in portrait; the rail that fits is the tab bar.** At 390 px wide, the left rail of 52 px, the right rail of 56 px and the margins leave 274 x 206 px for a 4:3 picture (today 326 x 244), and the panel as an overlay then covers it (alternative B in the proposal). The one place a six-icon rail fits is the bottom edge, which is where the tab bar is. So on a phone in portrait the idea is "the tab bar, with the same icons", plus fold. That is fine, but it means the "consistent frame" is a tablet and desktop frame; say so. Phone landscape works: the picture is height-limited (352 x 264 px) and the rail of 56 px plus a panel of 300 px fit beside it **without making the picture smaller**.

**P1-3. Pushing makes the picture smaller when a panel is open, and the picture moves under the user's eye.** The tab strip sits inside the panel's column, so today the right column costs 354 px on the 1180 px tablet. With a rail (72 px) outside a panel of the same width the column costs 426 px. Even with the panel trimmed to 330 px the picture goes from 742 x 556 to 694 x 520 (-13 percent area), and from 600 x 450 to 548 x 411 on 1024 x 768 (-17 percent). Each time a panel opens or folds the picture changes size and its centre moves by half the width change (24 to 77 px). The tracker works on the frame, not the screen, so tracking and recording are unaffected, but the person looks at the Sun while tapping. Fix: scale the picture about its **centre of the image**, not of the box; snap, do not animate (animating the width reflows the canvas and the chips on every frame on a Pi-served page); keep zoom and the anchor in image coordinates (check before building: `LiveView.tsx` and `Stage.tsx` must already do this because the tablet and the 4:3 box change size with the window, but the cards that sit on the stage at fixed offsets need a test).

**P1-4. Two rails of 72 px take 12 to 14 percent of the width, and the left rail is already overfull.** Left rail 72 + right rail 72 = 144 px of 1180. The left rail has 12 icons at 58 px: it needs 700 px of height and the stage on the 1180 x 820 tablet has about 650 px, so the last icons scroll (the owner's screenshots show the cut-off Widgets icon and the scroll arrow). Adding a second rail does not help that. The mockups use 50 px tall left icons (still above the 48 px floor) on the tablet and 54 px on the desktop. Phone landscape (312 px of height) has room for 8 left icons without scrolling and 6 right icons at 50 px.

**P1-5. Stop guiding, Stop slew and anything that stops something must not live in a panel that can fold.** *Stop guiding* is the red button in the Track panel (second screenshot). With the panel folded, or with *Hide controls* as today, the guider cannot be stopped from the screen. Today the full view only keeps a Stop for a recording. A fold makes this easy to hit and makes folding the normal state in the field. Fix: while the guider runs, a chip or a bar item next to the recording bar (*Guiding · Stop*), same pattern as the recording bar; the rail icon of Track shows the state, it is not the control.

**P2-1. The boundary rule is clear for 80 percent of the controls and wrong for six.** Proposed rule: **left = acts on the picture or the pointing now (momentary, reversible, needs the picture in view); right = sets up the session (persistent, you leave it alone once it is right).** Controls that cross it: *Slew* and *Go to* are on the left and talk to the mount, which is Aim's subject; *Focus* (the EAF card, left) and the *Focus* tab (right, focus assist) have the same name next to each other on one screen; *Region* is a left tool whose fields open in the **right panel** (`RegionPanel`, `region.active`); *Display* is settings but is a card; *Start* and *Stop* are neither. Table in the proposal. Fix: rename the right-hand *Focus* to **Sharpness** (what it shows: focus assist, not the focuser) or fold it into the left Focus card; give Region its own card on the stage, not the right panel.

**P2-2. The setup-progress strip has no home on a rail.** *Set up N of 5* is a pill on the picture on every tab but Camera and a bar at the top of the Camera tab, with steps that point at four different areas (optics and site in More, mount clock in Aim, camera in Camera). A rail of six items has no place for five more states. Fix: keep the pill (ADR 0022: a chip on the picture), and let the **rail mark the area where the next step is** with a small numbered dot (Camera, Aim, More) in place of the tone mark until the step is done. See the proposal.

**P2-3. The tab strip's at-a-glance state survives the move, the reason text does not get better.** The tone marks (check, triangle, cross, record dot) and their reasons are data in `tone()`; they move to the rail unchanged, and they are **more** visible on a rail of 72 px with a 15 px mark than in a 13 px mark above a six-way strip. What does not improve: the reason is a `title` (no hover on a tablet) and screen-reader text. Fix: the panel's header says the reason in words when the panel is open (it is the first line), and the status-bar messages of ADR 0032 already carry the ones that matter (clock differs, tracking off).

**P2-4. Discoverability: "tap the open icon to fold" is invisible.** *Hide controls* is a labelled button; folding by a repeat tap has no label. Users who never fold lose the +31 percent. Fix: a visible fold chevron with the word in the panel header (*Fold*), a tour step, and tap-again on the icon as the shortcut. Do not make the shortcut the only way.

**P3-1. The Record icon has two jobs.** The Record tab is setup only; the recording itself is on the bar. The rail icon carries a red dot while recording, which is state, not a place; a person may tap it to stop. It opens the setup, as today. Acceptable, but the tour and the manual must say it.

**P3-2. Files, Guides, theme.** On a tablet and desktop they move to the foot of the rail (four more 52 px items fit in 820 px) and the header shrinks to the name, the link state and the camera. On a phone they stay in the header (a landscape phone has no height for ten rail items).

**P3-3. The status bar's right side and the version.** Nothing changes; the version stays at the right edge. The rail ends above the status bar so the bar stays full width, as in the mockups.

## Design health (frame only: how the screen is organised, not the contents of the panels; Nielsen 0 to 4)

| # | Heuristic | Tabs and Hide controls (today) | Settings rail (tablet and desktop) | Note |
|---|---|---|---|---|
| 1 | Visibility of system status | 3 | 3 | Same marks; the rail's are larger and always on the same edge |
| 2 | Match with the real world | 3 | 3 | Words stay under the icons |
| 3 | User control and freedom | 2 | 3 | Fold is cheaper than Hide controls; full picture stays; Stop must be pulled out of panels |
| 4 | Consistency and standards | 2 | 3 | Tools left, setup right, state below; but two things named Focus |
| 5 | Error prevention | 3 | 3 | n/a to the frame |
| 6 | Recognition over recall | 3 | 3 | Icon plus word both |
| 7 | Flexibility and efficiency | 2 | 3 | Panel open or folded in one tap, the area stays |
| 8 | Aesthetic and minimalist design | 2 | 2 | Two rails of icons, plus a bar: busier than today in the folded state |
| 9 | Error recovery | 2 | 2 | A folded panel can hide a problem unless the marks and messages carry it |
| 10 | Help and documentation | 2 | 2 | The tour changes; the manual's screenshots all change |
| | **Total** | **24/40** | **27/40** | Acceptable, and better; not a redesign |

## What works today and must survive

- The tab strip's marks are a good idea: a state per area without opening anything. The rail keeps them.
- The picture that stays the same size when messages come and go (ADR 0022) and the chips on it. A pushing panel must not break that: the panel's column is a fixed width, nothing in it changes the picture's size.
- The recording bar under the picture on every tab, and the Start strip. They are not in a rail and should not move: the person reaches for Start and Stop where the picture is.
- The floating cards from the left rail (ADR 0029): they are why the stage needs room.

## Weaknesses of the idea, stated plainly

1. It is a tablet and desktop idea. On the phone in portrait it adds nothing but the fold.
2. It does not give more room while a panel is open; it gives less. The gain is only in the folded state, which only helps if people fold.
3. The frame is symmetrical but the content is not: the left rail has 12 icons, the right has 6 plus 4 foot items. A balanced look would need either more on the right or fewer on the left.
4. The picture's box changes size every time a panel opens; the one stable thing in ADR 0022 becomes less stable, even if the image is not.
5. All 15 spec files that click tabs, the tour's 45 tab steps and the manual's pictures assume the current frame. The CSS-only first step avoids the test churn; the fold behaviour does not.
6. "Panels that push" is also what the screen does today (the right column is already a pushed panel). The change is the rail, the fold and the removal of the header button, not the push.

## Questions to the owner

1. Do you use *Hide controls* to look at the picture, or to give the cards room? If the first, a fold is enough on a tablet; if the second, keep Full picture.
2. Which matters more on the 1024 px tablet: a bigger picture while a panel is open (panel 320 px, rail icons only, 56 px) or words under the icons (72 px)?
3. May the right-hand *Focus* be renamed *Sharpness*?
