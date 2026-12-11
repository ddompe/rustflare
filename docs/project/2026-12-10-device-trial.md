# Cameras, filter wheel, focuser and flip-flat on one setup (2026-12-10)

One afternoon on a tester's setup, remote, watched through a webcam: an x86-64 mini PC (Ubuntu 26.04, the amd64 package built with
`playerone,asi,eaf,ble,toupcam`), a tube on a Sky-Watcher Wave 150i that stayed still throughout, and four devices plugged one at a time. Each
action was asked for, done in the web UI by the owner, and read back from the status and `/api/debug/events`.

## The setup

The mini PC's USB 3 port goes to the hub on the Wave's saddle, then to a power box with its own hub. Everything ended up at USB 2 speed:

| Device | Where | Link |
|---|---|---|
| Player One Uranus-C Pro | power box USB 3 port, but seen behind the camera's own built-in hub | 480 Mbps |
| ToupTek 290M (mono; libtoupcam names it `GPCMOS02000KMA`) | power box USB-C | 480 Mbps (a USB 2 camera) |
| ToupTek EFW (5 slots) | power box | |
| Gemini focuser (CH340) | power box | |
| Gemini flip-flat (CH340) | the Uranus's built-in hub | |

The two CH340 adapters have no serial number, so both claim the same `/dev/serial/by-id/usb-1a86_USB_Serial-if00-port0` name; only
`/dev/serial/by-path` tells them apart.

## Player One Uranus-C Pro: no frame, then found and fixed

It opened, then failed every 10.5 s with *timeout waiting for frame* and was reconnected, over and over; the kernel reset the device several
times a second while the SDK read it. Turning 16-bit off changed nothing, and the page flickered at each reconnection.

A small program on the SDK alone (no RustFlare) then tried frame sizes on the same USB 2 link:

| Frame | Size | Result |
|---|---|---|
| 640 × 480, 8 bits | 0.3 MB | 10 of 10, 57 fps |
| 1920 × 1080, 8 bits | 2.1 MB | 10 of 10, 14 fps |
| 3856 × 2100, 8 bits | 8.1 MB | 6 of 6, 3.6 fps |
| 3856 × 2180 (full), 8 bits | 8.4 MB | **none**, 208 kernel resets |
| full, 16 bits, bandwidth 40 % | 16.8 MB | none |

The line is 8 MiB, half of Linux's default 16 MB `usbfs_memory_mb`: the SDK keeps two frames in flight and cannot get the memory for them.
On the Pi this never showed because ZWO's libasi udev rule raises the limit to 200 MB whenever a ZWO device (such as the AM3 mount) is
plugged in; this machine had the rule but no ZWO device. With the limit at 200 MB, full frames came at 3.8 fps (8 bits) and 1.8 fps (16 bits)
in the program, and RustFlare streamed the full frame at 4.4 fps (8 bits) and 2.3 fps (16 bits) with no error. It is not a USB 2 matter: a
full 16-bit frame would fail on USB 3 too.

Fixed: RustFlare's udev rule raises the limit to 200 MB when a Player One or ToupTek camera is plugged in (never lowering a higher one).

A 432 × 420 region of interest at 16 bits ran at 10 fps with a 100 ms exposure, as it should, and at 100 to 130 fps with 5 ms: about
36 MB/s, the USB 2 ceiling. Just after the region was set, the rate read 40 to 100 fps for a few seconds even at 100 ms. The owner's guess,
not checked: the camera's own memory buffer emptying the frames it held while the stream restarted. If so, the first frames after a change are
older than their arrival time.

The cooler then worked: 17 °C to 0 °C in 2 min 40 s with no overshoot, -10 °C held at 17 % power (the owner sees 20 to 25 % at -10 °C with
10 to 15 °C outside), and on switching off the target rose 1 °C every 15 s. The owner finds that warm-up unneeded on modern sensors; switching off has since been made immediate ([ADR 0040](../adr/0040-switch-the-cooler-off-at-once.md)).

Open: after a few reconnections without a single frame, stop and say so rather than loop.

## ToupTek 290M (toupcam driver, first real camera)

| Check | Result |
|---|---|
| Listed | yes, as `GPCMOS02000KMA` (libtoupcam's model code); the EFW is not listed as a camera |
| Frames | 1920 × 1080, mono |
| Exposure | 10 000 µs applied and read back (the field is in µs and is sent on Enter or leaving it) |
| Rate | 9 fps at 16 bits, 17.9 at 8 bits: 37 MB/s, the USB 2 ceiling of this camera (it declares USB 2.00) |
| Gain | 3000 % applied, the picture brightened; the unit is libtoupcam's percent (100 = ×1, 5000 = ×50) |
| Offset | 16 to 100: the whole level rose by the same amount |
| Recording | a 100-frame 16-bit SER, size and header right |

Open: the model code shows in the list, the folder names and the headers; no binning is offered; one 98.8 s wait for a frame with no
recording running is unexplained.

## ToupTek EFW (first real wheel)

| Check | Result |
|---|---|
| Connect | 5 slots, at slot 1 after 0.3 s |
| Names | saved (two slots named alike, which makes a by-name choice ambiguous) |
| Slot 1 to 3 | 2.26 s |
| Slot 3 to 1 | 3.46 s: it went forward through 4 and 5, clockwise only (about 1.15 s a slot) |
| FITS | a still frame saved with `FILTER = 'Duoband'` |

Open: the EFW can take the shorter way (libtoupcam's bit 0x100; INDI has a setting for it), not offered yet.

## Gemini focuser

First try: *no answer* at either baud rate. Read-only questions with a script showed that it answers at 9600 baud, but only about 4 s after
the port opens (the CH340 restarts the board, which beeps): `:03#` gave firmware 338, `:00#` position 7173.

Fixed in the driver: 9600 baud first, `:03#` asked up to five times; CH340 ports offered by their place on the bus when two share a by-id name
(*Gemini EAF (beta, USB port 4.1)*). With the new package it connected at once and read 7173; 7173 to 7183 and back to 7173 were right.

## Gemini flip-flat (new driver)

Read-only questions first: `>H#` answered `*HGeminiFlatPanelPro#`, `>V#` `*V107#` and `>S#` `*S0M0L1C0D59C809O#` (motor stopped, light off, cap
closed; the rest not decoded). A flat cover device and a Gemini driver were then written from INDI's `gemini_flatpanel` commands
([ADR 0039](../adr/0039-flat-cover-device.md)).

| Action | Result |
|---|---|
| Connect (port 4.3.2) | *Gemini flat panel Pro (firmware 107)*, cap closed, light off; nothing moved |
| Open cap | *Opening...*, then *Open* 19.8 s later, read from the device; **the cap pressed at the end of its travel** |
| Close cap | *Closed* 19.8 s later |
| Light on, brightness 50, light off | light seen on and off on the webcam |

RustFlare sends only `>O#` and reads the state; where the cap stops is the device's own setting. Open: whether it presses the same way under
NINA; checking that the brightness reaches the light.

## Later checks the same afternoon

| Check | Result |
|---|---|
| Flip-flat brightness | 10 and 200 clearly different on the webcam; the device reports its light on |
| A 37 s recording (Uranus, full frame, 16 bits) | the wheel, cap, light and focuser buttons greyed with their reason; nothing sent to them; the SER right (78 frames, RGGB) |
| Focuser Stop | a move to +1000 stopped at +744; back to the start exactly |
| Focuser settings | maximum 20 000, backlash 0, not reversed: as in NINA |
| EFW backward (slot 2 to 1) | 4.93 s, four slots forward, as expected |
| Flats through the closed cap | the camera sees the panel (at brightness 10 the picture is partly saturated) |

**The EFW once never reported its arrival**: after a move from slot 1 to 2 it read "moving" (position -1) for over a minute, and the
buttons stayed greyed. Disconnect and Connect cleared it, and every move after that was right. The owner has seen the same under NINA and INDI.
RustFlare had no limit on a wheel move, so it waited without a word. Now a turn longer than 15 s sets `status.filter_wheel.stuck`, raises a
notice and the event `filter_wheel_stuck`, and the panel offers *Reconnect filter wheel*. Not yet seen on the real wheel (it did not stick
again).

The focuser's Stop left no event in `/api/debug/events`: it now logs `focuser_halt`. Also seen: on this mini PC the internal storage is labelled "Internal storage
(SD card)".

## Tests

On this machine 14 server tests fail with the default `/tmp` on `main` as on the branch: `/tmp` is a tmpfs, and the storage code takes any mount
other than `/` for a removable drive. With `TMPDIR` on `/`, all pass. A focuser test assumed the simulator is the first focuser listed, which is
not so with a CH340 plugged in (on `main` too); it now looks for it.
