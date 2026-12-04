# Proposal: controls on the picture (mode, record, slew, Go to)

Status: built on the branch `picture-controls` after the owner's answers (the slew pad replaces the Aim tab pad; the mode switch is beside the record control; one ring for the whole sequence; Snap only in Video mode); decision in [ADR 0028](../adr/0028-controls-on-the-picture.md). Date: 2026-12-04. Follows [ADR 0022](../adr/0022-fixed-view-and-overlay-chips.md) (fixed view, chips on the picture).

## Why

First tries of long exposure and plate solving (PR #219) on a phone showed four things:

1. The plate solve card had a Close that was too small to find (fixed: labelled **Close ✕**, Escape).
2. The binning selector had no visible name (fixed: headings **Binning** and **Region size**).
3. **Video or Long exposure is a mode of the whole session**, yet it is a section inside the Camera tab, and the Start strip says "repeating recording · 100 frames, Keep video" in a long label that changes meaning with the mode.
4. **The things you do all the time at the telescope (record, slew, watch a Go to) are in panels**, behind a tab, and the Aim tab's slew controls are only there while that tab is open. ASIAIR keeps a small fixed set of controls on the picture. We have the rule (ADR 0022) but have only applied it to messages, not to actions.

## Rule (would become an ADR next to 0022)

- **On the picture: what you do again and again, and what you must be able to reach at once.** Mode, record or stop, slew, stop everything, Go to progress, plate solve.
- **In the tabs: setting things up.** Anything with many options.
- **Every card on the picture closes the same way:** a labelled **Close ✕** button in a header that stays put, Escape, and a tap on its chip. Closing a card never stops anything that is running.
- **Controls on the picture keep their place on every tab**, are at least 44 px, and grey out with a reason like everything else ([ADR 0021](../adr/0021-use-profiles.md)).
- **Anything that moves the mount asks for the same care everywhere:** a move happens only while a button is held or after a confirmation; a Stop is always visible while the mount is moving.

## 1. Mode switch (Video | Long exposure)

A two-segment switch on the picture, top left, below the profile chip, on every tab. It replaces the *Exposure mode* section of the Camera tab (that tab keeps the presets and the exposure range).

- **Video:** the exposure and gain you set, frames as fast as the camera goes, stretch as before.
- **Long exposure:** the preset (2 to 60 s) and the stretch for faint things; the live picture updates once per exposure.
- Greyed with its reason while recording ("Stop the recording first").
- Remembered in the browser, as now (`rf.exposureMode`).

## 2. Record control that follows the mode

One round control, bottom centre of the Start strip (the strip keeps its place under the picture, ADR 0022 item 5). *Snap* stays beside it, smaller.

| State | Look | Centre text | Caption under it |
| --- | --- | --- | --- |
| Idle, Video | filled red circle | none | what it will keep, short: *Video, repeating, 100 frames* |
| Recording, Video | red square (stop), slow pulse ring | elapsed *0:42* | *Recording · 31 fps · 1,300 frames* |
| Idle, Long exposure | filled red circle with a thin ring | none | *10 s exposure · keeps FITS* |
| Long exposure running | ring filling clockwise by percent of the exposure | seconds left *7* | *Exposing 3 of 10* |
| Sequence or repeating recording | outer ring = percent of the whole sequence, inner pulse = current frame | frames left | *Frame 31 of 100* |
| Cannot start | grey circle | none | the reason, one line |

- The detail the old label carried ("Keep video", repeating, count) moves into the caption and the Record tab; the control itself is the same shape in every state, so the thumb finds it.
- Stop is the same place and size as Start, never a different button.
- Colour is never the only cue: the square, the ring and the caption say the state (colour-blind and sunlight).
- Needs from the server: progress for a long exposure (we have `frames` and the exposure; the browser already draws the bar in `ExposureProgress`) and for a sequence (frames done, frames planned; check `capture` status, add if missing).

## 3. Slew pad on the picture

A collapsible pad, bottom left of the picture, fixed place on every tab. Collapsed: one round button *Slew*. Open:

```
        [ N ]
   [ W ] [ ■ ] [ E ]        speed:  Guide · Centre · Find · Max
        [ S ]               (the mount's own speeds, as in Aim)
```

- A direction moves the mount **only while it is held**; letting go stops it. Same code path as the Aim tab buttons (no new mount command).
- The centre **Stop** is always the biggest target and is also the way to cancel a Go to.
- Disabled with a reason when the mount is not connected, parked, or a Go to or flip is running (the Go to card has the Stop then).
- The Aim tab keeps its pad for now, so nothing is lost while we try the overlay; if the overlay proves itself on the phone it replaces the Aim tab pad and that tab gets room for Go to targets and time and place.
- The picture's own gestures (drag to pan when zoomed) must not conflict: the pad stops pointer events like the solve card does.
- **Hardware rule:** this is the riskiest control. Tested on the simulators first; the owner tries it on the HAE69C himself, with the hardware checklist row added first.

## 4. Go to card

While a Go to runs (`status.goto`), a card on the picture, bottom right (where the plate solve card sits; only one of the two is open at a time):

```
┌ Going to Jupiter ─────────── Close ✕ ┐
│ From   RA 5h 12m 03s   Dec +21° 04′  │
│ Now    RA 4h 48m 11s   Dec +20° 31′  │
│ To     RA 5h 12m 03s   Dec +21° 04′  │
│ Left   6.1°           about 40 s     │
│ [          STOP          ]           │
└──────────────────────────────────────┘
```

- **Shows:** target name, the target position, the current position (live), the distance left and a time left when the mount's slew speed is known.
- **Stop** is wide and always on the card.
- **Close ✕** hides the card; the slew continues and a *Going to Jupiter · 6.1°* chip stays on the picture, tapping it reopens the card. Closing never stops the slew.
- **Two-step Go to (PR #214):** the card shows *Step 1 of 2: near the target*, then *Step 2 of 2: final move*.
- **End:** *Arrived, 0.3′ from the target* for a few seconds, then it closes; if the mount stops short or stops itself, it stays and says why.
- **Needs from the server:** `status.goto` has only `target` and `phase` today. Add the target position (RA, Dec of date), the start position, and the distance left (angle between the mount reading and the target, computed in the engine). The mount reading already exists.
- While it is up the slew pad is greyed with the reason *A Go to is running*.

## Layout on the phone

```
┌──────────────────────────────┐
│ header                       │
│ ┌──────────────────────────┐ │
│ │[Video|Long]   chips      │ │   mode: top left
│ │                          │ │
│ │       picture            │ │
│ │                          │ │
│ │ (Slew)         [Solve]   │ │   slew bottom left, solve bottom right
│ └──────────────────────────┘ │   cards open over the picture, one at a time
│        (   ●   )  [Snap]     │   record control + caption
│ tab panel (scrolls)          │
│ tab bar / status line        │
└──────────────────────────────┘
```

- **One card at a time** on the picture (solve, Go to, slew, tools): opening one closes the other, so the picture is never covered twice.
- On a wide desktop window the same controls stay on the picture; the card width is capped as now.
- The picture keeps its size per tab (ADR 0022): nothing here takes height.

## Order of work

1. Shared card header (Close ✕, Escape, chip) used by the plate solve card and the new ones.
2. Go to card (needs the status fields, small server change, tests on the simulator).
3. Mode switch on the picture, and the record control with its states and captions.
4. Slew pad overlay (simulators first, then the owner on the HAE69C).
5. ADR "Controls on the picture", guide and tour updates (new steps pointing at the mode switch, record control, slew pad), browser tests for each state on phone and desktop viewports.

## Answers (2026-12-04)

- The slew pad replaces the Aim tab pad (the tab was crowded).
- The mode switch sits beside the record control.
- A sequence ring is the whole sequence.
- Snap sits next to the record control and appears only in Video mode.
