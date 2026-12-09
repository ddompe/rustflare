# HTTP API

JSON over HTTP; errors are `400 {"error": "…"}`. The web UI uses only this API, so you can script a session with `curl` (see `scripts/smoke.sh`).

**For tools and agents: an OpenAPI 3.1 description.** The Pi serves it itself: [`GET /api/openapi.json`](openapi.json) (a copy for reading without the Pi is [`docs/reference/openapi.json`](openapi.json)) and a browsable page at `/api/docs`. It describes every route (the table below is the long form), the full `Status` object (generated from the Rust types, with their doc comments as descriptions), and gives **every operation a safety tag** (`x-safety`, also its first tag): `read` never changes anything; `debug` is read-only diagnostics; `settings` changes a configuration that can be changed back and interrupts nothing; `session` starts, stops or interrupts something (a recording, tracking, a connection, the camera, the drive, the live exposure); `moves` moves the mount or the focuser, changes where the mount believes it points (a sync) or switches the cooler; `destructive` deletes files or arms a power-off; `test` is a hook for the simulators. A harness can allow `read` and `debug` freely and ask a person for the rest. Request bodies are described in words in each operation's description. The routes live in `crates/server/data/api-routes.json`; a test fails when the router has a route that file does not describe, and when the committed copy is out of date (`UPDATE_OPENAPI=1 cargo test -p rustflare-server openapi` rewrites it). It is a LAN service: set a password and HTTPS before exposing it beyond your network.

## State

| | |
|---|---|
| `GET /api/status` | full `Status` snapshot |
| `GET /api/ws` | WebSocket; pushes `Status` JSON on change (≤ ~7/s) |
| `GET /stream.mjpg[?fps=N]` | live preview (multipart MJPEG), optionally capped to N fps per viewer |
| `GET /snapshot.jpg` | latest preview frame |
| `GET /api/files`, `GET /files/<path>` | list / download captures (a PNG burst is listed as a folder with its frame count) |
| `GET /api/storage` | current storage location (free space, filesystem, availability) and candidate drives |
| `PUT /api/storage/reserve` | `{"gb": 2 to 100}`: how much of the internal disk a recording must leave free (default 8). `GET /api/storage` marks the internal disk with `internal: true` and its `reserve_bytes`, and lists it among the candidates |
| `PUT /api/storage` | `{"path"}`: choose a location (a folder on a drive); refused while capturing |
| `GET /api/mount/detect` | the serial ports, each with `driver` and `model` when a mount we drive answered a read-only question there (ZWO `:GVP#` at 9600 baud, iOptron `:MountInfo#` at 115200); a few hundred ms a port; no answers while a mount is connected |
| `PUT /api/profile` | `{id}`: what is imaged, one of `sun_white`, `sun_ha` (default), `moon`, `planet`, `other`. Saved in the settings file, reported as `status.profile`, used for the FITS `OBJECT`, the target of the meridian flip and its tracking rate (`flip_target`), the expected size, the default name of an unnamed recording (`Moon`, the planet's name), which measurer finds the target (disc and limb for the Sun and Moon, the brightest small disc for a planet, none for `other`), the clipping rule (the planet: `camera.peak`) and by the UI for its words and its greyed controls; the API refuses nothing because of it |
| `PUT /api/optics` | `{"focal_length_mm"?,"pixel_size_um"?,"binning"}` |
| `PUT /api/power` | `{keep_awake?: "recording"\|"always"\|"never", low_battery_stop?: bool, low_battery_percent?: 1..50, low_battery_poweroff?: bool, undervoltage_stop_s?: 0..3600}`: the fields sent are merged into the power settings; `status.power` has what the machine reports (`battery`, `pi`: `input_v`, `undervoltage_now`, `undervoltage_since_boot`, throttling; `can_sleep`, `has_lid`), the settings, `awake_held` and `awake_error`, `undervoltage_events`, `lowest_input_v` and `low_battery_action` |
| `POST /api/debug/sim-power` | test hook, simulated camera only: `{battery_percent, charging, on_ac, undervoltage, input_v, can_sleep, has_lid}` instead of the machine's readings; `{clear: true}` goes back |
| `GET /api/optics/sampling?seeing=good\|average\|poor` | the sampling report of the optical setup in use: `verdict` (`under`, `good`, `over`, `well_over`), the image scale, the focal ratio, the smallest detail in arcseconds and how many pixels fall across it, the field of view, whether the target fits, `details` (sentences) and `suggestions` (a Barlow or reducer, binning, a catalogue camera, each with its new scale and verdict); `{ready: false, message}` when the focal length or the pixel size is missing |
| `GET /api/optics/setups` | `{active, modified, setups: [...]}`: the named optical setups (trains) in the order saved, the one in use (`null` when none; nothing is created by itself) and whether the current optics or profile differ from it. A setup is `{name, profile, focal_length_mm, focal_multiplier, pixel_size_um, binning, aperture_mm, notes, flat, dark}`; `profile` is one of the profiles or `null` (applying leaves the profile alone), `pixel_size_um` is the override or `null`, `flat` and `dark` name the master files |
| `PUT /api/optics/setups/{name}` | saves (creates or replaces) a setup. Fields missing from the body come from the optics, profile, flat and dark in use now, so an empty body is "save as". Names are trimmed, 1 to 40 characters, no control characters and no `/`, unique; the ranges are those of `PUT /api/optics`; `aperture_mm` 5 to 5000; `notes` at most 500 characters; at most 50 setups; 400 on anything else. The saved setup becomes the active one when it equals what is in use now (or was already active); `"activate": false` in the body prevents that. `"rename_to": "New name"` renames the setup called `{name}` in place (same position in the list, still the active one if it was; 404 if `{name}` does not exist, 400 if the new name is taken or invalid) |
| `POST /api/optics/setups/{name}/apply` | makes it the current optics (the same validation and effect as `PUT /api/optics`: the expected radius and the tracker follow), switches to its profile when it has one (the same path as `PUT /api/profile`), re-selects its flat and dark when named and present, and makes it the active setup. Returns `{applied, before, after, not_restored}`: `before` and `after` are `{profile, focal_length_mm, focal_multiplier, effective_focal_mm, binning, scale_arcsec_per_px, expected_radius_px}`, `not_restored` lists `{what, name, reason}` for a flat or dark that could not be selected (never an error). Refused while a capture runs (the UI greys the dropdown to match). Moves no mount, starts nothing. 404 for an unknown name |
| `DELETE /api/optics/setups/{name}` | forgets a setup (the optics in use stay; if it was active nothing is active afterwards). 404 for an unknown name |
| `GET/PUT /api/preview` | `{"stretch"}`: auto-stretch of the live view |

`Status` has `version` (the software version, `0.8.2`, or `0.8.2 (local <commit>)` for a build made with `scripts/build-deb.sh` on a computer), `profile`, `target`, `optics`, `sun` (located target: pos, radius, partial; for the Moon profile the Moon, for the planet profile the planet, absent for Other), `camera` (name, controls, fps, `usb` {speed_mbps, slow} for a ZWO or Player One camera on Linux, mean, saturation, `peak`, histogram, size; for a colour camera also `histogram_rgb` and `saturated_rgb`; `cooler` for a cooled one), `roi`, `colour`, `coronagraph`, `focus`, `darks` and `flats` (`flats.flat_dark`: the master dark taken off the live flat, or null: the flat carries its own dark current; each with `differs`: what differs between the settings the master was taken with and the camera's now, and `load_error`: why a saved master could not be read, null otherwise; it is retried every few seconds and a notice says when it loaded), `mount` (below), `startup`, `session_log`, `guide_params`, `perf`, `tracking` (mode, x, y, radius, lost), `guiding` (state, calibration, target, error_px), `capture` (state, phase, done, total, file, last_file: paths such as `2026-12-08/sun_ha_533MC/burst_100901_..._b001.ser`, the date and time are the Pi's local ones (older files end in `Z` and are UTC, see [ADR 0031](../adr/0031-name-files-in-local-time.md); times inside files and in the API are UTC), `stopping`: null or {writing_frames, stacks_pending, since_s} after Stop while saving or stacking), `after_burst`, `notices`, `usb_trouble` (absent until USB trouble was seen this session: {camera_drops, camera_drops_hour, drive_losses, drive_losses_hour, last_at, last_what, drive_link_mbps, camera_link_mbps}; also the event `usb_trouble` in the event log), `error`.

## Camera

| | body |
|---|---|
| `GET /api/cameras` | — |
| `POST /api/camera/open` | `{"driver","id"}` |
| `POST /api/camera/close` | |
| `PUT /api/camera/control` | `{"id","value"}` (ids come from `status.camera.controls`) |
| `PUT /api/camera/cooler` | any of `{"on":bool,"target_c":number,"fan":bool,"heater":bool,"immediate":bool}`; 400 when nothing is given, the camera has no cooler, or the control is missing. Switching **off** a cooler while the sensor is below 15 degrees does not switch it off at once: the target is raised 1 degree every 15 s first and the answer is `{"warming_up":true}`; `"immediate":true` skips that. A new `on` or `target_c` cancels a warm-up. |

`status.camera.cooler` is `{available, on, target_c, target_min_c, target_max_c, power_pct, temp_c, fan, heater, warming_up}`; `available` is false (and the rest empty) for an uncooled camera, and `fan` and `heater` are null where the camera has no such switch. The target is in whole degrees Celsius.

## Mount

| | body |
|---|---|
| `GET /api/mount/drivers` | `["zwo","ioptron","simulator"]` |
| `GET /api/mount/ports` | the serial devices that could be a mount (stable `/dev/serial/by-id/` names when there are any): `[{path, label}]` |
| `GET /api/mount/scan` | nearby Bluetooth mounts (takes about 6 s; 409 if a scan is already running): `[{name, address, rssi}]` |
| `POST /api/mount/connect` | `{"driver":"zwo"\|"ioptron","device":"/dev/ttyACM0"}`, `{"driver":"zwo","transport":"ble","device":"AA:BB:CC:DD:EE:FF"}` (Bluetooth, ZWO only; the address comes from the scan) or `{"driver":"simulator"}`. `transport` is `usb` (default) or `ble` |
| `POST /api/mount/disconnect` | |
| `POST /api/mount/tracking` | `{"enabled"?:bool,"rate"?:"solar"\|"lunar"\|"sidereal"}`: switches tracking on or off. With only `rate` (no `enabled`) it changes the rate and leaves tracking as it is. Without `rate`, enabling keeps the rate the mount last had (a Go to Saturn leaves it sidereal); `status.mount.rate` says which |
| `POST /api/mount/slew` | `{"axis":"primary"\|"secondary","speed":8}` — signed multiples of sidereal; `0` stops |
| `POST /api/mount/stop` | stops all motion (does not change sky tracking) |
| `POST /api/mount/search-home` | `{"confirm":true}`: the mount moves both axes until its homing sensors find the mechanical zero and **makes that its new zero** (not the same as `/api/mount/home`). Only for drivers with `status.mount.can_search_home` (the iOptron, `:MSH#`); 400 without `confirm` or when the driver cannot |
| `PUT /api/mount/auto-site-time` | `{"enabled"}`: whether the Pi sends its site and time by itself once after connecting when they differ (default on; `status.mount.auto_sync_site_time`) |
| `GET /api/debug/mount-query?what=` | a read-only question to the mount by name (ZWO: `GAT` why tracking is off, `GTa` meridian behaviour, `GU` status flags, `GLC`, `GLH`, `GLL` altitude limits ...), iOptron: `MountInfo`, `GLS`, `GUT`, `GEP`, `GAC`, `GTR`, `GPC`, `GSR`, `GAL`, `AG`, `GMT`, `FW1`, `FW2`), answered `{"what","reply"}` (400 for a name the driver does not allow) |

`status.mount` is `{info, tracking, rate, slewing, at_home, park, alt_az, link (usb or ble), link_up, slew_speeds, can_search_home, auto_sync_site_time, site_time}`: `slew_speeds` are the multiples of sidereal the driver offers for `POST /api/mount/slew` (the UI builds its list from them), and `info` is the model the mount reported (for example `iOptron HAE69C`). Reply times: about 60 ms a command over Bluetooth (ZWO), and 300 to 600 ms for some commands of the iOptron HAE69C (its driver waits up to 2 s for a reply).
## Tracking & guiding

| | body |
|---|---|
| `POST /api/tracking/start` | `{"mode":"planet"}` (centroid of the brightest small disc: a planet), `{"mode":"limb"}` (optional `"radius"` px; default from Optics), `{"mode":"sun_disc"}`, `{"mode":"anchor","x":640,"y":480}` |
| `POST /api/tracking/stop` | |
| `POST /api/guiding/calibrate` | needs tracking + mount sky tracking |
| `POST /api/guiding/start` | `{"center":true}` moves the target to the frame centre, otherwise holds the current position; needs calibration |
| `POST /api/guiding/stop` | |

## Capture

| | body |
|---|---|
| `POST /api/capture/single` | `{"name"?,"format"?}` |
| `POST /api/capture/sequence` | `{"name"?,"frames"?,"seconds"?,"format"?}` (`format`: `ser` or `png`; at least one limit) |
| `POST /api/capture/bursts` | `{"name"?,"frames"?,"seconds"?,"interval_s","bursts"?,"format"?}`: a burst every `interval_s` (start to start); `bursts` omitted = until stopped |
| `POST /api/capture/lanes` | `{"name"?,"kind"?:"hdr"\|"prominence","cycle_interval_s"?,"cycles"?,"format"?,"on_full"?,"home_when_done"?,"lanes":[{"name","exposure_us","gain"?,"frames"?,"seconds"?,"mask_disc"?}]}`: HDR or prominence lanes, see [Capture formats](capture-formats.md#hdr-bracketing-lanes). `mask_disc` saves the disc position with every frame of that lane (the frames stay raw) |
| `POST /api/capture/prominence` | `{"name"?,"factor"?}` (2 to 64, default 8): the prominence pair, a disc PNG, a PNG with `factor` times the exposure and a composite; needs the Sun in view |
| `POST /api/capture/darks` | `{"name"?,"frames"?}` (default 30): dark frames with the cap on, at the current exposure and gain |
| `POST /api/capture/flat-darks` | `{"flat"?,"frames"?}` (default 20, enough for a dark): a flat dark, dark frames with the cap on at a flat's OWN exposure (the one in the flat's note `details.exposure_us`, not the imaging exposure its `calibration_key` carries), gain and offset; `flat` is the flat's `.ser` or `_master.png` (default: the flat in the live view). Refused when the camera's gain, offset, region or bit depth differ from the flat's. It is saved in the camera's `darks/` folder with `details.flat_for` naming the flat, is an ordinary dark wherever its settings match, and does not become the live dark; the exposure is put back afterwards. The live flat is rebuilt with it (`status.flats.flat_dark`) |
| `PUT /api/darks/applied` | `{"enabled"}`: subtract the master dark in the live view |
| `PUT /api/capture/buffer` | `{"mb"}`: RAM buffer size (64–8192) |
| `PUT /api/capture/direct-io` | `{"enabled"}`: write recordings with `O_DIRECT` (refused if the drive does not allow it) |
| `PUT /api/capture/after-burst` | any of `{"mode":"video"\|"video_stack"\|"stack_only"\|"best_frames","stack_keep_percent":1-100,"raw_keep_percent":1-100,"margin":1-5}`: what happens after each burst ([guide](../guide/recording-modes.md)). `stack_only` and `best_frames` are refused (400) while the stacker is not connected. Returns the settings; `status.after_burst` has them with `stacker_connected`, `stacking`, `stacked`, `last` and the measured `stack_s_per_frame` |
| `POST /api/notices/ack` | `{"id"?}`: dismiss one notice, or all. `status.notices` lists what the user must know about (`level` error or warning, `text`, `at`, `acked`): frames lost, a recording stopped early, a stack that fell back to video |
| `POST /api/capture/flats` | `{"name"?,"frames","level"?}` (`level` 0.1–0.9, default 0.5) |
| `POST /api/capture/stop` | also forgets a paused recording and a scheduled resume. Stop also works while the RAM buffer is still being written or stacks still run: nothing is cancelled and no frame is discarded, no new burst starts, and the answer is `{"waiting":true,"already_stopped":bool,"writing_frames":N\|null,"stacks_pending":N}`; `status.capture.stopping` is `null` or `{"writing_frames":N\|null,"stacks_pending":N,"since_s":float}` until both reach 0 (events `capture_stop_waiting`, `capture_stopped_after_drain`). With nothing capturing, writing or stacking it answers an error ("nothing is being captured"). |
| `POST /api/capture/pause` | pauses a running sequence or lane recording, keeping what is left |
| `POST /api/capture/resume` | starts the paused recording again: the same name (no suffix), the burst counter carried on after the burst that was cut off, total unchanged; each burst note says `resumed_after: "pause"` and `gap_s` |
| `PUT /api/capture/auto-resume` | `{"enabled"?,"window_min"?}`: resume a sequence cut off by a camera drop or an app restart by itself (default on); `window_min` 1 to 240 (default 15) is how long after its last sign of life a plan may still be resumed. 400 for a value out of range |
| `POST /api/capture/resume-pending/cancel` | cancels a resume that is pending and forgets the plan; an error when none is pending |
| `PUT /api/flats/applied` | `{"enabled"}`: apply the master flat to the live view (needs a master flat) |

### Persistent sequences (issue #299, [ADR 0033](../adr/0033-persistent-sequences.md))

A running sequence (bursts, lanes, a long recording) is kept as a plan in `sequence.plan` next to the settings file, on the app's own disk, rewritten at each burst start and every 30 s, and deleted by a Stop, the normal end, a cancel, a pause, a stop for the supply and an error with the drive. After a camera drop (once the camera is back) or an app restart with a plan on file, the engine starts the next burst of the same plan by itself: same name, numbering carried on (`b045` after `b044`), total unchanged, no suffix. Each burst's `.json` note (under `details`) has `resumed_after` (`camera_drop`, `restart`, `pause`; null otherwise) and `gap_s`.

`status.capture`: `plan` (`kind`, `name`, `burst`, `bursts_total`; null when nothing could be resumed), `resumes` (in the last hour; at most 6, then a notice and no more), `last_resume` (`at`, `after`, `gap_s`, `burst`), `resume_pending` (`after`, `in_s` or `waiting_for`: the camera, tracking, the drive, `burst`, `bursts_total`, `attempts`; null when none) and `auto_resume` (`enabled`, `window_min`). Events: `sequence_interrupted`, `sequence_resumed`, `sequence_resume_failed`, `sequence_resume_refused`, `sequence_resume_cancelled`. Not resumed: a Stop by the user, a plan last seen alive more than `window_min` ago, a drive that is missing or below the reserve (it waits until the window ends), tracking that did not come back, the switch off. Nothing here sends a mount command; after a restart tracking and guiding come back only by the path in [updating](../guide/updating.md).

## Settings the screen keeps in the engine

| | body |
|---|---|
| `PUT /api/camera/roi` | `{"fraction"}`: read out the centre `fraction` (0.1 to 1) of the sensor; the UI offers 1, 0.75, 0.5, 0.25. Or `{"x","y","width","height"}` in sensor pixels (all four): any window. The engine rounds it to what the camera takes (size down to the steps, corner to the nearest step, then inside the sensor) and answers with the effective `{x, y, width, height}`. Refused with 400 and a reason: outside the sensor, larger than it, below the minimum size, only some of the four numbers, both forms at once, or while a capture runs. Restarts tracking. `status.roi` is `{x, y, width, height, sensor_width, sensor_height, limits}` or null where the camera cannot; `limits` is `{step_x, step_y, step_w, step_h, min_w, min_h}` (ZWO ASI 2, 2, 8, 2, minimum 64 x 64; Player One 2, 2, 4, 2, 64 x 64) |
| `PUT /api/colour` | `{"mode":"off"\|"auto"\|"manual","r"?,"b"?}`: white balance of a colour camera's live view and debayered PNG (gains 0.25 to 4) |
| `PUT /api/coronagraph` | `{"enabled","scale"?}`: the prominence view (display only); `scale` 0.8 to 1.2 of the Sun's radius, default 1.03 |
| `PUT /api/focus` | `{"enabled","reset"?}`: focus assist; `status.focus` carries the score and its history |
| `PUT /api/guiding/params` | `{"window_s","deadband_px","gain","speed","fast_speed","fast_above_px"}` (all required; window 2 to 60, dead band 0 to 30, gain 0.05 to 1, speeds 0.1 to 0.9, fast above 2 to 200; optional `pause_while_recording` bool, default false, kept when left out: hold the routine guiding corrections while frames are being captured and send them between bursts, see [track](../guide/track.md); `status.guide_params.pause_while_recording`, and `status.guiding.pulses_capturing`, `pulses_between`, `pulses_held`, `pulses_forced`, `correction_held`, `last_forced` count them since the recording started) |
| `POST /api/eclipse/rehearsal` | `{"action":"start","mode":"total"\|"annular"\|"partial","totality_s"?:30..420 (for an annular one, how long the ring lasts),"depth_pct"?:5..95,"speed"?:1..60}` or `{"action":"stop"}`: rehearse an eclipse on the simulated camera (an error with any other camera); `status.rehearsal` has the `mode`, `phase` (`lead`, `partial`, `totality`, `partial_out`, `tail`), `progress`, the seconds elapsed and in all, the `speed`. The simulated camera's controls `sim_eclipse` (the Moon's place from first to last contact, 0 to 1.2) and `sim_eclipse_miss` (how far its path misses the Sun's centre, 0 to 1) are what it drives |
| `POST /api/debug/sim-camera-drop` | test hook, simulated camera only: it drops as if unplugged (used to test that tracking and guiding start again by themselves) |
| `POST /api/mount/sync` | `{"target": "sun"\|"moon"\|"mars"\|"jupiter"\|"saturn", "allow_unsynced_clock"?: bool}`: tell the mount that where it points now is where the target is (iOptron: `:SRA`, `:Sd`, `:CM#`); the object must be found in the picture and within 8% of the sensor from its middle. Refused while the mount moves or is parked, below the horizon, and after a meridian crossing since the last Go to. Returns `before_arcmin` (how far off the model was), `after_arcmin`, `centre_offset_px`, `side_known`; `status.mount.can_sync` |
| `POST /api/solve` | `{"blind"?: bool}`: plate solves the picture on the screen with astrometry.net `solve-field` in the background (the mount's position is the hint, the optical setup the scale); moves nothing. The answer is `status.solve` (`phase` solving, solved or failed; `offset_arcmin`, `stars`, `rotation_deg`); `status.solver.ready` and `.reason` say whether it can run. Logs a `plate_solve` event with the offset read as of-date and as J2000. Allowed in Video mode (the API does not refuse for the screen's mode), but the answer then carries a `warning`: the picture is a short exposure that rarely solves; the screen disables the button there |
| `POST /api/solve/cancel` | stops the plate solve that is running: `solve-field` and what it started are killed within a fraction of a second, its temporary files removed, and `status.solve.phase` becomes `cancelled` (not `failed`). An error if none runs. While solving, `status.solve.seconds` counts up and `status.solve.limit_seconds` is the 120 s the solver is given |
| `POST /api/solve/sync` | `{"goto"?: "sun"\|"moon"\|"mars"\|"jupiter"\|"saturn", "confirm"?: bool, "allow_unsynced_clock"?: bool}`: after a solve, tell the mount where the picture points; with `goto` then Go to that target (moves, needs `confirm: true`). Refused without a solve from the last 15 minutes, when the mount moved since the picture, while it moves or is parked, and after a meridian crossing since the last Go to |
| `PUT /api/solver/settings` | `{"max_focal_length_mm", "max_storage_gb", "sensor_height_mm"}`: the longest focal length plate solving should work at and the storage the index files may take; answers the plan (`status.solver.plan`) |
| `POST /api/solver/download` | `{"action": "start"\|"stop"}`: the background download of the index files (one file at a time, continuing partial files, paused while a recording runs, resumed after a restart); progress is `status.solver.download` |
| `GET /api/eclipse/next?days=800` | The next eclipse of the Sun at the site that is above the horizon at its middle: `kind` (`partial`, `total`, `annular`), the contact times `c1`, `c2`, `c3`, `c4` and the middle `max` (UTC Unix seconds; `c2`, `c3` only when there is totality or a ring), `totality_s`, `magnitude`, `obscuration`, `sun_altitude_deg`, `accuracy_s` (about 60); `{"found": false}` when there is none in that time; an error when the site is not set |
| `PUT /api/cooler-off-when-done` | `{"enabled": bool}`: arm or disarm switching the camera's cooler off (the gentle warm-up first) when a recording finishes by itself, without powering the Pi off (an error when the camera has no cooler); `status.cooler_off_when_done`. Armed for one recording, a day at most; a stop leaves the cooler as it is |
| `PUT /api/power-off-when-done` | `{"enabled": bool}`: arm or disarm powering the Pi off when a recording finishes by itself (never after a stop or a failure; a cooler that is on is warmed up and switched off first; armed for one recording, for a day at most); `status.power_off` (`phase`: `armed`, `waiting_cooler`, `waiting_mount`, `waiting_stacker`, `countdown`, `seconds_left`, `message`) and `status.power_off_available` (the polkit rule is installed). The environment variables `RUSTFLARE_POWER_OFF_DRY_RUN` (announce, do not power off) and `RUSTFLARE_POWER_OFF_COUNTDOWN_S` are for the tests |
| `PUT /api/eclipse` | `{"mode"?: "auto"\|"off"\|"force", "trace"?: bool}`: eclipse mode and the automatic eclipse trace (`status.eclipse_settings`: mode, trace, trace_running, keyframes); `status.eclipse` says what is believed: `state` (`possible`, `partial`, `carried`), the ephemeris' separation and cover, the measured cover, a warning |
| `PUT /api/session-log` | `{"enabled","frame_every_s"?}`: the opt-in session log |
| `PUT /api/startup` | `{"enabled"}`: reconnect the last camera and mount after a restart (`status.startup`) |
| `GET /api/ui`, `PUT /api/ui` | `{"key","value"}`: small UI preferences kept on the Pi (slew speed, form fields, open sections), at most 200 keys of 4096 bytes; `GET` returns them all |
| `GET /api/datasheet/camera`, `/mount` | see below |

## Mount: Go to Sun, site, home

| | body |
|---|---|
| `PUT /api/site` | `{"latitude","longitude"}` degrees, east-positive longitude; saved in the settings file |
| `POST /api/mount/goto` | `{"target":"sun"|"moon"|"mars"|"jupiter"|"saturn","confirm":true,"allow_unsynced_clock"?,"allow_below_horizon"?}`: like goto-sun for any target; tracks at the solar, lunar or sidereal rate on arrival. Planets and the Moon below the horizon need `allow_below_horizon`; the Sun never goes. `status.sky_targets` lists each one's altitude, azimuth, RA and Dec |
| `POST /api/mount/goto-sun` | `{"confirm":true,"allow_unsynced_clock"?}`: sends site and time to the mount, slews to the Sun, then switches solar tracking on; refused without a site, below the horizon, with a capture running, or (unless overridden) when the Pi's clock is not NTP-synchronised. `status.goto` shows progress |
| `POST /api/mount/sync-site-time` | sends the Pi's saved site and clock to the mount (it moves nothing, so no `confirm`) and reads them back; answers `{"site_time": ...}`. Refused (400, with the reason) without a mount, without a saved site, while the mount is parked or slewing. Logs a `mount_site_time_sync` event |
| `PUT /api/debug/sim-solve-delay` | test hook, simulated camera only: `{"seconds": 5}` makes the simulated plate solve take that long (0: at once), so Cancel can be tried |
| `PUT /api/debug/sim-solve-scale` | test hook, simulated camera only: `{"scale_arcsec_px": 0.5}` is the scale the simulated plate solve answers (null: the optical setup's own) |
| `POST /api/debug/sim-mount-clock` | test hook, simulated mount only: `{"time_offset_s"?, "latitude_deg"?, "longitude_east_deg"?}` sets what the simulated mount holds and re-reads it, to exercise a mismatch |
| `POST /api/mount/home` | `{"confirm":true}`: Send home, to the zero position the mount already has |
| `POST /api/mount/stop` | also cancels a GoTo |
| `POST /api/mount/flip` | meridian flip assist: `{"record_only":true}` saves the pointing and the Sun's place; `{"confirm":true}` flips and re-centres; `{"confirm":true,"restore":true}` re-centres after a manual flip. Needs an idle camera |
| `PUT /api/mount/autoflip` | `{"enabled","record_min"?,"flip_min"?}`: unattended flip (minutes before the meridian to record, minutes after to flip). `status.auto_flip` carries `stage`, `message` and `resume_pending`. The flip is decided from the mount's own hour angle (`status.mount.pointing`), not the Sun's. `status.last_flip` carries the recorded `pre` position and, after a flip: `turned_over` (`null` when unknown) and `turned_over_from` (`the picture`, or `assumed` from the mount's hour angle when the Sun was not in view), `calibration` and `summary` (what happened to the guiding calibration), `attempt` (automatic tries, up to 3), `mount_hour_angle_h`, `mount_flags_before`/`mount_flags_after` (the mount's raw status flags, ZWO `:GU#`) |

`status.mount.pointing` is the mount's one position: `{ra_hours, dec_deg, altitude_deg, azimuth_deg, hour_angle_h, minutes_to_meridian, age_s}` (altitude and the rest need a saved site; `age_s` is the seconds since the mount was asked: reads come every 5 s, 2 s while slewing, 30 s on an iOptron). It is null until the first read or when the driver reports no position; a failed read keeps the last one and its age grows. There is no `status.mount.ra_hours` or `dec_deg`: read `pointing` (the UI does everywhere).

`status.mount.site_time` is what the mount itself holds against the Pi's, read on connect and every 30 s: `{read_at_unix, mount:{latitude_deg, longitude_east_deg, unix_secs, utc_offset_minutes}, pi:{...}, time_diff_s (mount minus Pi), place_diff_deg, time_ok, place_ok, ok, why}`; fields the mount does not report are `null` (a ZWO mount reports its place only if `:GMGE#` answers in a format the driver parses), and the whole object is `null` when the driver cannot read them or nothing was read yet. `ok` is false when the clock differs by more than 5 s or the place by more than 0.05 degrees. The Pi's NTP state is `status.clock.ntp_synchronized`.

`status` also carries `site`, `sky_sun` (altitude/azimuth/RA/Dec of the Sun now), `target` (`{id, name}`: what the profile images; null for `other` and for `planet` until a planet was gone to), `flip_target` (the body the meridian flip follows: `{id, name, ra_hours, dec_deg, hour_angle_h, minutes_to_meridian, rate}`; for the Sun the same numbers as `sky_sun`, for the Moon its own hour-angle rate, `rate` is what is restored after a flip), `optics.target_radius_arcsec` (the Sun's, the Moon's or the planet's apparent radius), `optics.setup` (`{active, modified}`: the optical setup in use), `clock.ntp_synchronized` and `flats` (`available`, `applied`, `name`).

## Focuser

`GET /api/focusers` lists focusers (a ZWO EAF, the simulator); `POST /api/focuser/open {driver, id}` and `/api/focuser/close`; `POST /api/focuser/move {to}` or `{by}`; `POST /api/focuser/halt`; `PUT /api/focuser/settings {max_step, backlash, reverse, beep, position}` (`position: 0` makes the present position the new zero). `POST /api/focuser/autofocus {span, points, bursts}` sweeps the focuser `span` steps (default 400, 20 to 5000) either side of where it is in `points` positions (default 9, 5 to 21), averaging `bursts` focus scores at each (default 2, 1 to 12), scores each with the focus assist (two bursts per position) and goes to the fitted peak, arriving from below; `POST /api/focuser/autofocus/stop` stops it where it is. `status.focuser.autofocus` has `state` (`running`, `done`, `failed`, `stopped`), `message`, `step`, `of`, the measured `points` (position, score, error) and `best`. Moves by hand are refused while it runs, and it stops itself if a recording starts, the camera closes or the focuser stops answering. Also: `POST /api/focuser/save-position``POST /api/focuser/save-position` remembers the present position for the active optical setup (`status.focuser.setup`, `setup_position`); it is never applied by itself. Moves and a new zero are refused with 400 while a recording runs.

## Storage and captures

| | body |
|---|---|
| `GET /api/storage`, `PUT /api/storage` | candidates and the current location; `{"path"}` selects |
| `POST /api/storage/eject` | `{"mount_point"}`: flush, unmount and power off a removable drive; refused while capturing or writing |
| `POST /api/catalog/refresh` | `{"path"?}`: rebuilds `catalog.json` in the recording folders under a day or folder (none: every day); returns `{folders}` |
| `POST /api/catalog/export` | `{"path"}`: copies the dark and flat files a folder's catalog names into the folder (`calibration/`) and points the catalog at them; returns `{copied, bytes, missing}` |
| `GET /api/tags` / `PUT /api/tags` | the tags in folder and file names, `{camera: [{full, tag}], setup: [...]}`; `PUT {scope: "camera"\|"setup", full, tag}` renames one (1 to 24 letters, digits and dashes, not used by another) |
| `GET /api/files` | the captures (date folder / name) |
| `GET /api/files/list?path=<folder>` | one folder of the drive (`""` is the top): `{path, entries:[{name, path, dir, type, size, files, capped, modified, stack?, from?}]}`. `type` is `day`, `stacks`, `logs`, `hdr`, `prominence`, `lane`, `folder`, `recording`, `stack`, `fits`, `image`, `notes` or `file`. For a folder `size` and `files` are totals below it (`capped` when counting stopped early). `stack` (on a recording) and `from` (on a stack) link the two from `stacks/manifest.json`. Notes files, `.ready` markers and the thumbnail cache are not listed |
| `GET /api/files/archive?path=<folder or file>[&names=<JSON array>]` | the folder as one streamed `.tar` (known `Content-Length`); with `names` (a JSON array of names inside `path`) only those items, as `selection.tar`; with `token` the selection prepared by the POST below. 409 while a capture is running, except under `stacks/`; 400 if a name does not fit in tar |
| `POST /api/files/archive` | `{"path","names":[...]}`: for a selection of any size (a URL with a few hundred names is too long for HTTP/2 and answers 431). Does every check of the download below and answers JSON errors (400, 409); on success keeps the plan 10 minutes in memory (at most 32 plans) and returns `{token, size, files}`. Download it with `GET /api/files/archive?token=<token>` (404 once expired or unknown). No `names`: the whole folder. At most 100000 names |
| `GET /api/files/stats?path=` | SER header, measured fps and duration, sampled brightness, `mostly_dark`, `complete` |
| `POST /api/files/delete` | `{"path","confirm":true}`: deletes one file or folder (below a day folder) and its notes file; refused while recording, and for `stacks/manifest.json` |
| `GET /api/datasheet/camera`, `/mount` | `{live, catalog}` for the device cards |

## Debugging

Read-only except the snapshot and the switch. See [Debugging and logs](debugging.md).

| | |
|---|---|
| `GET /api/debug/state` | engine internals: the Sun used for the mask, whether it is a prediction, learned drift, lane state, dead reckoning |
| `GET /api/debug/events?n=` | the last `n` events (tracking lost/found, guiding, exposure, lanes, captures, flips) |
| `GET /api/debug/mount?n=&skip_polls=1` | the last `n` commands sent to the mount and its replies |
| `GET /api/debug/logs` | every file in the logs folders, newest first; drive files from `/files/<path>`, internal ones (`internal/...`) from `/api/debug/internal/<day>/<file>` |
| `GET /api/diag` | the Send diagnostics page: whether the collector is installed, the progress of a collection, the newest file, whether the crash recorder runs and how many crashes it caught |
| `POST /api/diag/collect` | starts making the diagnostic file (`{"camera_test":true}` stops the app for about a minute and starts it again; refused while recording) |
| `GET /api/diag/download` | the newest diagnostic file (`.tgz`) |
| `POST /api/debug/snapshot` | saves the latest full frame and a note; returns their URLs |
| `PUT /api/debug/lost-frames` | `{"enabled"}`: keep the frame when tracking is lost (on by default) |


`home_when_done` (boolean, default false) can be added to `/api/capture/sequence`, `/bursts` and `/lanes`: when the recording finishes by itself the mount is sent home (guiding stops first). `status.capture.eta_s` is the estimated seconds until the running recording ends (null when it runs until stopped).

## Stacking

The stacker (`rustflare-stack`, see [Stacking](../guide/stacking.md)) is a separate program; these endpoints read its files and edit its settings.

| Endpoint | |
|---|---|
| `GET /api/calibration` | the open camera's calibration library for the Camera tab's Flats and darks sheet: `camera`, `settings` (what the camera is set to now), `dark` and `flat` (the master the recorder would choose with the same matcher it uses for every burst: `file`, `match` `exact`, `nearest` or `none`, `differs`) and `files` (each raw dark or flat of this camera: `kind`, `written_utc`, `frames`, `settings`, `differs` from the camera now, `matches`, `chosen`, `in_live_view`; a flat also `flat_exposure_us` (the exposure it was taken at) and `flat_dark` (`file`, `match`, `differs`: the dark at that exposure, gain and offset, within 3 percent, nearest temperature, newest; a dark made for this flat first), a dark `flat_for`) |
| `GET /api/stack` | `{service, restart, status, config, stacks, total, calibration}`: whether the `rustflare-stack` service is active (`restart` is `{attempts, error}`: how many times the server started it again since it last saw it running, and why the last try failed; the server does this itself every 20 s or longer, only where the unit exists and the stacker is switched on), its `stack-status.json`, its settings, the newest 48 stacks (source, output, frames kept, thumbnail name, `path` to download under `/files/`) and the raw dark and flat recordings on the drive |
| `PUT /api/stack/config` | any of `enabled`, `policy` (`when_idle`, `between_bursts`, `always`), `min_gap_s`, `keep_percent` (1 to 100), `multipoint`, `ap_half` (8 to 64), `search` (4 to 40), `min_structure` (0 to 1), `threads` (1 to 4), `float`, `flat`, `darks` (paths relative to the storage folder), `include_unmarked`, `disc_mask` (black disc on prominence stacks), `disc_scale` (0.8 to 1.2); returns the settings now in force |
| `POST /api/stack/restack` | `{"path":"stacks/...","confirm":true}`: deletes the stack (or every stack in the folder) and removes it from the manifest so the stacker makes it again from its recording with the current settings. 409 while capturing or while the stacker is working; 400 if a recording is gone. Returns `{queued, deleted}` |
| `GET /api/stack/thumb/<path>` | a PNG preview (at most 640 px wide, auto-stretched, display only) of a stack under `stacks/`, made on first request |
