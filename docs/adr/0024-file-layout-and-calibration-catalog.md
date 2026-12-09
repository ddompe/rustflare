# 24. A self-describing file layout, a calibration library per camera and a catalog per folder

Date: 2026-11-28. Note: dates and times in names are now local, not UTC ([ADR 0031](0031-name-files-in-local-time.md)). Status: accepted and built: the match key and per-camera masters, the folders, tags and library names, `catalog.json` (written, refreshable, read by the stacker, exportable with its calibration), editing the tags in the app and the Files screen filters. The full text is the [proposal](../project/proposal-file-layout.md).

## Context

Recordings, darks and flats shared a day folder and nothing in a name said which camera or optical setup made a file. One master dark and one master flat were active for the whole app, and a dark was judged only by exposure and gain (and its pixel size). The data travels on a USB key to a laptop without RustFlare, where the folders and names must explain themselves, and where a tool must not have to guess which dark belongs to which video. Two cameras on one day, the 533 behind several trains, made all of this likely to go wrong.

## Decision

1. **A match key** is written into the note of every master dark and flat: camera, region (size and position), bit depth, offset, gain, exposure, sensor temperature and the optical setup. The app compares it with the camera's state and says what differs (a dark: camera, region, bit depth, gain, offset, exposure, temperature within 3 C; a flat: camera, region, bit depth, gain, optical setup). Built (`crates/server/src/calkey.rs`).
2. **One master dark and flat per camera**, remembered across restarts (config key `calibration`, by driver and id) and loaded when that camera opens; a camera never gets another's. A master from before this is taken over only when its note names this camera. Built.
3. **Layout**: `<date>/<target>_<camera tag>_<setup tag>/` for recordings (the Sun by its profile), `calibration/<camera>/darks|flats/` as a library reused across nights, `stacks/<date>/` with the same tags. Tags are short ASCII, a clash gets `-2`, file names carry the match key and the region's size only. Existing folders stay where they are and are still read. Built (recordings in `<date>/<target>_<camera>_<setup>/`, the library in `calibration/<camera>/`; tags are kept in the settings file (key `tags`) and edited in More > Folder names).
4. **`catalog.json` in every recording folder**: the recordings in order with their settings, and for each the library dark and flat that calibrate it (relative paths, sizes, how good the match is), written after each recording, refreshed when new calibration frames appear, read by the stacker. An export copies the referenced calibration files next to the recordings. Not built.
5. The Files screen filters and groups by the same tags: a view over a layout that is already readable without the app.

## Consequences

- A wrong dark or flat is named in words instead of silently applied. Masters made before the key was written are judged by exposure and gain as before.
- Moving the USB key to a laptop gives readable folders and a catalog, not a pile of files.
- The calibration library is a second tree next to the day folders; tools that assumed darks and flats beside the recordings read the catalog instead.

## Addendum 2026-12-08: flat darks (issue #289)

A flat taken with a dim diffuser is a long exposure (3.69 s against 6.77 ms for the imaging frames), so it carries dark current, hot pixels and amp glow that the images do not have; dividing by it printed a fixed pattern into every stack. A **flat dark** is a dark taken at the flat's own exposure, gain and offset.

- **Kind of its own? No: an ordinary dark with a link.** It is stored in `calibration/<camera>/darks/` under the usual dark name (its exposure is in the name and its key), with `details.flat_for` in its note naming the flat's `.ser`. It is therefore also a normal dark wherever its settings match a recording, and nothing about dark matching changed. It does not become the live-view dark.
- **Two exposures, never mixed.** A flat's `calibration_key.exposure_us` is the *restored imaging* exposure (what the camera was set to after the flats); the exposure the flat used is `details.exposure_us` in its note. The flat dark is chosen against the second (`LibFile.flat_exposure_us`, read by `scan_library`); a flat whose note lacks it gets none. The camera's gain, offset, region and bit depth must equal the flat's when a flat dark is taken (refused otherwise, naming what differs); the exposure is set to the flat's and restored afterwards.
- **Choice** (`catalog::choose_flat_dark`): the dark with the flat's gain and offset, exposure within 3 percent of the flat's own, the same camera, region and bit depth; of those one made for this very flat (`flat_for`), then the nearest sensor temperature, then the newest. `exact` is applied; a `nearest` (something differs) is named and never applied, as for every master. It is only looked for when the flat itself is an exact match.
- **Carried** by `catalog.json` (`flat_dark` beside `dark` and `flat` in each recording; older catalogs have none and work as before) and by the ring-burst message's `calibration` object. The stacker builds the flat with `Calibration::load_with_dark` (flat master minus flat dark, then normalised); the stack's FITS header says `FLATDARK = T/F`, its manifest entry has `flat_dark_applied` and a note. A flat dark is optional: without one the flat is loaded alone as before.
- **Live view**: the flat is rebuilt with the flat dark (`FlatField::from_master_with_dark`) when a flat is loaded or installed and when a flat dark is taken; `status.flats.flat_dark` names it. `GET /api/calibration` shows, for each flat, `flat_dark` and the exposure it was taken at, and for each dark `flat_for`.
- API: `POST /api/capture/flat-darks` `{flat?, frames?}` (default 20, enough for a dark). The Camera tab sheet offers it after flats with the cap-on prompt and says on each flat row whether a flat dark matches.

Tested on the simulators only; the hardware checklist has the row for the real diffuser and cooled camera.
