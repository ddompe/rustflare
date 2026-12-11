# 0036. Measure every stack once, grade it against its folder

- Status: Accepted (simulators and synthetic stacks only; not yet run on the Pi or on real stacks)
- Date: 2026-12-09
- Refines: [0035](0035-size-the-buffer-once-and-bound-the-stacker.md) (the stacker)

## Context

A palm tree threw shadows into the recordings. The stacker ranks the frames of a burst by detail per unit of brightness and keeps the best part; that works inside a burst (on a test video every kept frame was at 94 % brightness or more). A burst that was dark as a whole (cloud, a shadow over the telescope) gives a dark, soft or nearly black stack that looks like any other file. Of 150 recent stacks about 10 had a disc level under 70 % of the median and a few were near zero. The owner wants to sort the stacks by usefulness and delete the useless ones. A stack cannot be judged by a fixed number: its brightness depends on the Sun's height, the exposure, gain and filter.

## Decision

1. **Measure once, in absolute numbers, in one place** (`crates/stack/src/measure.rs`): `level` (median of the disc pixels; the disc is what is above half of the 95th percentile of a strided sample), `sharp` (variance of the 5-point Laplacian over the disc, 8 pixels from its edge, over level squared), `noise` (standard deviation of the residual from the 3x3 mean in a 64 pixel block at the disc's centre, over level), `gradient` (the larger of the left-right and top-bottom brightness difference of the disc halves, over level) and, when the stacker made the stack, `kept_brightness_rel` (median brightness of the kept frames over the 90th percentile of all the frames' brightness; `Report.kept_brightness_rel`). A stack with no light or no disc measures as black (level 0, noise 1000). They are stored in the stack's manifest entry (`measure`) and in its FITS header (`STKLEVEL`, `STKSHARP`, `STKNOISE`, `STKGRAD`, `KEPTBRIT`), written at stack time.
2. **Grade when a folder is listed, never store the grade.** `grade_folder` groups the folder's stacks by exposure and gain, takes the group's median level, sharpness, noise and gradient, and needs at least 3 measured stacks (else no grade). Thresholds, all constants with tests in `measure.rs`: `dim` below 0.70 of the median level, `dark` below 0.35 or noise above 6 times the median, `soft` below 0.50 of the median sharpness, `noisy` above 2 times the median noise, `dim` also for a gradient 0.20 above the median or `kept_brightness_rel` below 0.70. Order: dark, dim, noisy, soft, good. The quality is 100 times the weakest of five parts (level against 0.9 of the median, sharpness against 0.8, noise from 1.5 to 6 times, shading, kept brightness). Stacks with a black disc over the Sun (`masked`) are not graded: their "disc" is the corona. The file view returns `quality`, `grade`, `reason`, `level_rel`, `sharp_rel` for a stack and `measured` for any stack in the manifest.
3. **Backfill by the stacker, not by the server.** `POST /api/stack/measure` leaves a request file in the stacker's folder (`measure-requests/`); `rustflare-stack watch` (nice 19, the service that already owns the manifest) reads it, and measures one stack per turn, only when nothing is waiting to be stacked and the recorder is idle or not running. It never runs in the server. The same code is `rustflare-stack measure <folder|files>` by hand. The server refuses while a capture runs or when no stacker is running.
4. **The header is rewritten safely**: a temporary file beside the stack, the new header (earlier measurement cards replaced), the data copied unchanged, the old file's modification time set on the new one (so "newest first" does not move), flushed, renamed over the old. If that fails the stack is left as it was and the manifest still gets the numbers (the grade reads the manifest).
5. **Deleting a stack leaves its manifest entry**, as before: the stacker finds the recording in the manifest and does not make the stack again.

## Alternatives considered

- Absolute thresholds: wrong on every other day and filter.
- Storing the grade: it would be stale as soon as the folder changed.
- Measuring in the server: a capture may be running; an offline stacker once starved the live one.
- Keeping the numbers only in the manifest: lost when a stack is copied away; the header travels with the file.
- Changing the frame score to prefer bright frames: the score is per unit of brightness on purpose; with no real recordings to check a change against, only the measurement and the bench (`crates/stack/tests/synthetic.rs`, `scripts/analysis/rank_bench.py`) were added.

## Consequences

Stacks can be sorted and the poor ones picked for the usual Delete. A folder with fewer than three stacks of one kind is not graded. The thresholds are guesses from the owner's numbers (70 % of the median, a few near 0) and are untested on real stacks: look at the first real folder and move the constants. Measuring 600 old stacks reads 600 files of 11 MB once.

## Amendment 2026-12-10: the sharpness is measured after a blur (method 2)

On the day's 541 stacks, 102 graded `soft`, 46 of them in a row early in the morning, yet the owner could not tell them from the good ones. Two real stacks (one `soft` at 6 % of the folder's median, one `good`) had a raw Laplacian variance twenty times apart, but after a Gaussian blur of 1 px the ratio was 0.55, after 2 px 1.2, and a band-pass (DoG 2 to 6, 4 to 12, 8 to 24 px) was within 10 %: the raw Laplacian measured pixel-scale content (noise, the fixed pattern a flat or a dark leaves), not the detail the eye judges. `sharp` is now the Laplacian variance of the picture blurred about sigma 2 px (a 5x5 box twice), `STKSHVER = 2` marks the method and a stack with another version (or none) reads as not measured, so **Measure** redoes it. Re-measured, 15 old-`soft` and 15 `good` stacks of that day overlap completely (1.0 to 2.7e-6 and 0.9 to 3.0e-6). The 0.5 threshold is unchanged and still a guess; the synthetic tests now use texture a few pixels wide, not white noise.
