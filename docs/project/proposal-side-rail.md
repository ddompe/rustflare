# Proposal: a side rail for the picture's tools

Status: proposed, for review with the owner before any code. Date: 2026-12-04. Follows [ADR 0028](../adr/0028-controls-on-the-picture.md) and [the picture-controls proposal](proposal-picture-controls.md).

## Why

With the Slew and Plate solve chips, the Tools button, the widgets (mount position, histogram, fps), the warning chips and the cards, the picture is crowded: on the phone, a chip or a card sits on the target while you slew to it. The owner's idea: a rail at the left, outside the picture, always open, with an icon for each panel and the tools.

## What the screen has room for

Measured on the simulators (390 px wide phone, portrait): the picture is height-limited (a share of the screen, ADR 0022), so with a 4:3 frame it is 328 px wide and leaves 31 px free on each side; with a square frame (the ASI533) it leaves more than 140 px. **A rail of 52 px fits beside the picture without making it smaller for 4:3 frames and square frames.** In phone landscape the tools already stand in a column beside the picture (`.live-tools` is static there), so the rail is what landscape does now. On a desktop window there is plenty of room.

## The rail

Always open, outside the picture box, at the left, same place on every tab. Icon over a one-word label (ADR 0022: tools are named in words), 52 px wide, 48 px high targets:

| Icon | Opens | Notes |
| --- | --- | --- |
| Slew | the slew pad | hold-to-move, STOP, speed; greyed with its reason when parked or a Go to runs |
| Solve | plate solve | only for the Moon, Planet and Other profiles, as now |
| Go to | the Go to card | appears while a Go to runs, with the distance left as a badge; replaces the chip on the picture |
| Zoom + / − | acts at once | the picture's zoom, as in Tools now |
| Stretch, Overlays | toggle at once | highlighted when on |
| Tools | the rest: Prominence, Widgets, Display, Region | the existing Tools sheet, opened from the rail |

Everything that is a chip on the picture now (Slew, Plate solve, Go to, Tools) moves to the rail. What stays on the picture is information: the size label, the fps, the warning and notes chips, the widgets, the exposure bar.

## Where a panel opens (the real question)

A slew pad over the target is the wrong place: you move the mount to bring the target into the picture and need to see it. Two ways, and a recommendation:

- **A. Dock below the picture (recommended on the phone in portrait).** The panel opens in the tab panel's place, under the picture and above the tab bar, with the same labelled **Close ✕** and Escape; the tab's own controls come back on Close. The picture is never covered. The panel is the size of the tab panel (at least 330 px), so the pad can be large and the speed list and the Go to rows fit without squeezing. One panel at a time, as now.
- **B. A flyout next to the rail, over the picture's left edge (recommended on desktop and in phone landscape).** There is room beside the picture, so the card opens in the free space and covers nothing, or only a margin. On a wide window the card sits left of the picture, between rail and picture.
- **C. Over the picture (as now).** Keep only as the fallback for a very small window.

The rule would be: *a panel never covers the picture while something moves or is exposed.*

## What changes in the code

- A `Rail` component beside `LiveView`'s picture box; `LiveView` no longer draws the Slew, Plate solve, Go to and Tools chips. `SolveOverlay`, `SlewPad`, `GotoCard` and the Tools sheet keep their logic and render in the docked panel or flyout through `PictureCard`; the one-open-panel store (`pictureCard.ts`) stays.
- Layout: `.live-slot` becomes a row (rail, picture); the picture keeps its size per tab (ADR 0022). In *Hide controls* (full screen picture) the rail hides too, with Stop still reachable.
- The tour steps for Slew and Plate solve point at the rail icons; the browser tests that open the Slew chip and the Plate solve chip are updated, and a test checks that the picture's size does not change with the rail on the phone sizes and the wide font.

## Open questions

1. Is the rail text label under each icon right, or icons only with a tooltip? (Words are the rule so far; it costs about 14 px of height per icon: eight icons need about 440 px, more than a landscape phone has, so the rail would scroll or the less used ones (Display, Region, Widgets) stay behind **Tools**.)
2. Dock (A) in portrait: is covering the tab panel while the pad is open fine? The tab controls come back on Close, and nothing stops running.
3. Should the Go to icon always be there (showing the last Go to), or only while one runs?
4. Left or right? Left is the owner's choice; right-handed thumbs on a phone reach the right edge more easily, so the rail could be mirrored by a setting later.

## Order of work

1. The rail with Slew, Solve and Tools, the dock and the flyout, tests on the phone and desktop sizes.
2. Move Go to, Zoom, Stretch and Overlays; the chips come off the picture.
3. Tour, guide, screenshots; ADR 0029 replacing the placement parts of ADR 0028.
