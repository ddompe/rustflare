# Saturn session 2026-12-06/07: tracking and guiding analysis

Setup: ASI533MC Pro, C11 with a 2x Barlow, iOptron HAE69C with a rough polar alignment, planet profile. Binning 3x3 (1000 px frames, then a 496 px ROI) until 02:07 UTC, 2x2 (568x576 ROI) afterwards; exposure 20 ms, gain 435; guide speed 0.2x sidereal, gain 0.7, dead band 3 px, window 10 s.

What was used: `events.jsonl`, `mount.jsonl`, the two `session_*.jsonl` (one status row a second; they cover 01:48 to 02:06 and 02:28 to 02:43 only, so the tracker positions after 02:43 are missing), the 13 `lost/` frames and one Saturn PNG. What was not: the SER recordings. The Pi was recording the whole time (`capture.state == "bursts"`), so none was copied. The centroid replay was therefore done on 10 frames from the log folders, not on a recording, with a Python port of `locate_planet` (it reproduces the logged centroids and radii to 0.01 px, for example r = 29.94 on the PNG of 01:53).

## (a) Does guiding keep up?

Yes for Dec, and it is not gain limited in the sense of too few pulses. Numbers for 02:16 to 03:00:

- Dec: one `:ZC` pulse of 0.55 s on average every 7.5 s, 4.0 to 5.0 s of pulse per minute, never `:ZE`. At 0.2x and a calibrated 64 px/s per sidereal rate that is 0.9 px/s, which is the drift the guider learned (0.92 to 0.94 px/s). The unguided drift measured in the frames before guiding (01:48 to 01:50, bin 3: 39 px in 60 s, 0.65 px/s, equal to 0.98 px/s at bin 2) agrees. Over the 45 minutes the commanded Dec motion added up to 2435 px; the Pi's drift model would predict 2400.
- Response of a Dec pulse, measured as the position step after 131 isolated pulses: 1.09 times the commanded one. So the Dec calibration (rate and axis direction) is valid.
- RA: pulses both ways, net only -65 px in 45 minutes (1 to 6 pulses a minute each way, 0.1 to 1.1 s long). The RA axis has no real drift here; the pulses chase something else (see below).
- The error the guider reports sat at 12 to 15 px (median, 10th to 90th percentile 9.5 to 21 px) for the whole 30 minutes, in three windows, while the Dec offset was a constant x offset of about 11 px from the target (x mean 265 against 276). A proportional controller with a feed-forward of half an interval leaves exactly that against a constant drift: drift x interval / gain is 0.93 x 7.5 / 0.7 = 10 px, plus the lag of the 10 s average. It is the structure of the loop (no integral term, the dead band, gain 0.7), not too few or too short pulses: each Dec pulse (7 px) cancels one interval's drift.

The RA wander: the y position has an RMS of 11 px, almost all of it at periods of 90 to 120 s (spectral peaks at 92, 100, 110, 122 s); the part faster than 0.1 Hz is 1.6 px RMS (x: 1.3 px). So the 9 to 17 px error is slow motion, not centroid noise. Pulses are isolated and sized at 8 to 17 px. For the 34 RA pulses long enough to see (0.4 s and over) the position moved only 0.3 to 0.7 of what the calibration promises (`:ZQ` 0.68, `:ZS` 0.28, a small and noisy sample, calibrated at 0.5x and used at 0.2x). The data cannot say whether this is a ~100 s limit cycle of the guider on a mount that answers RA pulses weakly, or the mount's periodic error plus the polar misalignment; it needs a session with the guider off for ten minutes (to get the unguided RA curve) and then a guide-speed comparison.

## (b) The centroid

On the ten available well exposed bin-3 frames (r = 29.3 to 30.3 px, exposures from 10 ms to 250 ms, the same planet) `locate_planet` gives a stable globe:

- Moving the flood threshold from 25 % to 10 % shifts the centroid by at most 0.3 px (radius 30 to 34); to 50 % by at most 0.9 px (radius 23). Only 75 % moves it by 2 to 4 px, and that threshold is not used.
- A brightness weighted centroid inside a fixed 60 px window around the seed, using the same 25 % cut, agrees with the flood to 0.1 px.
- The radius is 29.3 to 30.3 px between exposures that differ by 25 times, so the 30 to 44 px "radius jump" of the live session was the change of binning from 3 to 2 at 02:07:41 (ratio 1.49), not the threshold following the exposure. Inside the bin-2 part (02:28 to 02:43) r is 43.8 +/- 1.5 px with a minimum of 25.4 px on the dim frames.
- Frame-to-frame centroid steps in guiding: robust sigma 0.6 to 0.9 px, fast (above 0.1 Hz) RMS 1.3 to 1.6 px. The seeing scatter of the centroid is therefore about a pixel and cannot explain 9 to 17 px errors.

So the data do not support a new centroid method, and none was written. What it does show about the `sun_predicted` events: the ones at 02:12 to 02:15 (measurement 20 to 60 px from the model's estimate) are inside the unguided stretch in which the mount log has manual moves (`:mw`, `:me`, `:mn`, `:ms` at 02:11 and 02:13, so the planet really moved fast and the model, which only follows slowly, lagged; that is what the gate is for). The ones during guiding at 02:33 to 02:40 are "no disc found" frames: the four `lost/` frames of that time are bin-2 frames with Saturn at a tenth of its earlier brightness (brightest pixel 0.04 of full scale against 0.4 to 0.9; thin cloud or haze). The block mean over the sky is 0.0076 against 8 sigma = 0.0081, so `locate_planet` correctly refuses it at its 8 sigma rule (sigma comes from the sparse grid of single pixels; a 4x4 block mean has a quarter of that noise, so the rule is stricter on a 16 pixel block than its wording says). Not changed here: it is a detection threshold. It is worth testing whether 5 sigma on the block would help in a haze, against false locks on noise.

## (c) The calibration

The calibration of 02:09 gives axes 83.5 degrees apart (primary (-0.06, -1.00), secondary (-1.00, -0.05)); the acceptance is 90 +/- 25, so it passed, but a 6.5 degree skew is what the rough polar alignment gives and it makes a Dec move show up as 0.1 px of RA per px. The drift measured before the calibration (-39, +6.4 px in 60 s) points 12 degrees from the secondary axis: both agree that the drift is nearly all Dec (with a rough polar alignment the field also rotates a little), which is why the guider needed a pulse every 7.5 s on `:ZC` only. The Dec rate stayed valid for 45 minutes (above). The RA rate may be too optimistic at 0.2x (above).

## The stop at 03:00:03 (`guiding_diverged`)

The tracker positions after 02:43 were not logged to the drive, so the cause cannot be read from them. From the mount log: in the last minutes the RA pulses added up to 2 to 4 s a minute (as in the hour before) and the last `:ZS01136#` (1.1 s). The pulses before it were the same size as in the 30 minutes before (0.4 to 1.1 s, 6 to 17 px by the calibration), so a 1.1 s pulse does not overshoot at this scale: at 0.2x it is 17 px by the calibration and at most about 10 px in reality (RA response 0.3 to 0.7). The reported position was (233, 374) against the target (276, 290): 94 px away, which is far beyond anything the 11 px RMS wander of the earlier hour explains. The divergence rule needs three judgements in a row with an offset more than 1.15 times the last plus 3 px, after pulses, and above 9 px. At the earlier 14 px error and 11 px wander it did not fire for 44 minutes, and at 94 px it was right to fire: the loop was not holding. I would not loosen it for a planet. Which of centroid scatter, a lock on something else (a moon of Saturn, a star) or the RA response caused the excursion cannot be shown without the positions of the last 15 minutes or the SER files: see the issue filed with this note.

## What this changed

- The loss and error messages say planet, Moon, Sun or target (`TrackError::describe`), in the status error, the `tracking_lost` event and the saved lost frame.
- Nothing about detection, the sun model, the gates or the defaults.

## Proposals (not applied; tested nowhere but in this analysis)

- Planet profile only: a small integral term or a longer feed-forward lag compensation would remove the 10 px steady offset against the learned drift without a higher gain. At 0.28"/px the offset is 3", at the planet's 60 to 90 px size it is 12 to 20 % of the disc; the "dead band 3 px" and gain 0.7 are Sun values. Suggested trial: gain 0.9 and a feed-forward of a full interval for the planet profile; check on a simulator with the 0.93 px/s drift first (`crates/tracking/src/guiding.rs` has the closed-loop world).
- Guide the RA axis with a larger dead band (about 6 px) for a planet: its pulses were chasing 100 s wander that a 10 s average cannot tell from a correction.
- Log the tracker position next to the status rows while a recording runs: the session log stopped at 02:43 (the file system showed no later write) and the divergence cannot be analysed from it.
