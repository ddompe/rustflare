# 0045. Rotators: a device like the filter wheel, a rail button only while one is connected

- Status: Accepted (simulated rotator and a mock of ZWO's library only; not yet run on a real CAA)
- Date: 2026-12-11
- Extends: [0038](0038-toupcam-cameras-and-filter-wheels.md) and [0044](0044-filter-names-belong-to-the-wheel.md) (the wheel device and its identity), [0043](0043-bundle-zwo-sdk-libraries.md) (bundled libraries), [0022](0022-fixed-view-and-overlay-chips.md) (the fixed screen)

## Context

A camera rotator turns the camera around the optical axis so the picture on the sensor turns with it. The owner has a ZWO CAA (Camera Angle Adjuster, a USB HID device `03c3:1f20`) and ZWO's SDK (`libCAA`, V1.6.1). It behaves like the other ZWO HID devices (EFW, EAF): the SDK's id changes when it is plugged in again, and a reset of the USB hub the camera hangs from drops it together with the camera ([issue 105](https://github.com/ddompe/rustflare/issues/105)).

## Decision

1. **A device of its own, the wheel's pattern.** `rustflare_core::Rotator` / `RotatorDriver` (`crates/core/src/rotator.rs`): `name`, `identity` (the serial number), `firmware`, `range` (the mechanical angles it can reach), `state` (angle, moving, hand control), `move_to`, `move_by` (default: the angle read plus the amount), `halt`, `reverse` / `set_reverse`. Drivers live in `crates/rotator` (`caa`, behind the feature `caa`, and the simulator).
2. **Two angles.** The *mechanical* angle is what the rotator reports. The *sky position angle* is what the owner means. The difference (the *offset*, set with *Set sky angle*: "the picture is at 30 degrees now") is kept by the app per rotator and **never written into the device** (`CAACurDegree` is not called): a rotator moved to another computer does not carry a number the other program does not know about, and a reset of the rotator does not lose it.
3. **Per rotator by identity.** Offset, direction and name are saved in the settings file under `rotator`, a map from the rotator's identity (`caa-` and the 8 serial bytes as hex; else `driver/name`, as for the wheels in [0044](0044-filter-names-belong-to-the-wheel.md)) to `{offset_deg, reverse, label}`. The direction is also applied again to the rotator every time it connects.
4. **Finding it again.** The remembered rotator is `startup.rotator` and `startup.rotator_identity`. The matching is the wheel's (`find_rotator` = `find_wheel`): the remembered id first, then every other rotator the driver lists, kept if its identity matches. The remembered id is updated. What is new: the wait between tries grows (5, 10, 20, 40, 60 s) while the rotator stays away, and a rotator that drops again within two minutes of the last "stopped answering" notice raises no second notice (the log and the events `rotator_lost` and `rotator_open` have every time). Closing it on purpose forgets it.
5. **Stuck.** A move is called stuck when it takes longer than 15 s plus one second per 3 degrees of the distance (135 s for a whole turn). The speed is a guess until the turn time of a real CAA is written down ([hardware checklist](../project/hardware-checklist.md)). `status.rotator.stuck`, the event `rotator_stuck` and one notice; *Halt* or a reconnection clears it.
6. **It does not move during a recording.** Like the wheel and the focuser, a move is refused with 400 while a recording runs (a frame exposed while the picture turns is spoiled, and the angle written into the recording would be wrong); *Halt* is never refused, and *Set sky angle* (which moves nothing) is allowed. A rotator turned by its hand control is not moved either (the SDK says `CAAStop` cannot stop that).
7. **The angles are in the data.** A recording's FITS header has `ROTATANG` (the rotator's own angle) and `OBJCTROT` (the sky position angle: the card that MaxIm DL, SGP and NINA write for the field rotation), and its note has a `rotator` block. Both are left out while the rotator turns. The names are the usual ones; `ROTATANG` is what NINA writes for the mechanical angle.
8. **The rail button is absent, not greyed, without a rotator.** [0021](0021-use-profiles.md) greys what does not apply to the profile, because a profile is a choice on one screen. A rotator is equipment most setups do not have, and a rail with an icon that can never be used is clutter on a phone. So *Rotator* is in the rail only while `status.rotator` is not `null`; it comes and goes without moving the picture (the rail has a fixed width and scrolls when it is taller than its room: [0022](0022-fixed-view-and-overlay-chips.md)), and the card closes with the rotator. Detection, connecting, disconnecting and reconnecting stay in the Camera tab's *Rotator* section, next to the filter wheel, which says *none found* when there is none.
9. **The library is bundled** like ZWO's others ([0043](0043-bundle-zwo-sdk-libraries.md)): `libCAA.so` 1.6.1 for arm64 and amd64 in `vendor/sdk-manifest.json`, in `/opt/rustflare/lib`, `RUSTFLARE_CAA_LIB` first. The release `vendor-sdks-2026-12` must carry the two new assets (`zwo-arm64-libCAA.so`, `zwo-amd64-libCAA.so`); until it does, a pull request's package builds without them (the opt-out of [0043](0043-bundle-zwo-sdk-libraries.md)) and main and tags do not. ZWO's `license.txt` in the CAA SDK is byte for byte the one of the other ZWO SDKs (MIT, "Copyright (c) 2015, ZWO Company"), so `vendor/zwo/LICENSE-ZWO-SDK.txt` already covers it. The udev rule that gives the `plugdev` group access to every ZWO HID device already covers `03c3:1f20`.

## What the SDK header and the library said (and the driver does)

- `CAAMoveTo` (absolute, 0 to 360; `CAA_ERROR_OUT_RANGE` outside), `CAAStop`, `CAAIsMoving(id, &moving, &hand_control)`, `CAAGetDegree`, `CAAGetMaxDegree`, `CAAGetReverse` / `CAASetReverse`, `CAAGetSerialNumber` (8 bytes, `CAA_ERROR_NOT_SUPPORTED` on old firmware), `CAAGetFirmwareVersion`, `CAAGetType` ("CAA-M54"), `CAAGetProperty` (`CAA_INFO { int ID; char Name[64]; int MaxStep; }`). Errors include `CAA_ERROR_STALL` (the motor is blocked) and `CAA_ERROR_OVER_LIMIT`, both said in words.
- `CAAMinDegree(int, float*)` is declared in the header but the 1.6.1 library exports only a C++ `CAAMinDegree(int, float)` (a setter): the symbol is optional in the driver and the lowest angle is taken as 0. This is the kind of thing the EFW work taught: signatures come from the header **and** from the library's exports.
- The relative `CAAMove` is not used: the header says "step value between 0 and MaxStep" and not how the other way is asked for. `move_by` is the angle read plus the amount, through `CAAMoveTo`.
- The angle is read after `CAAIsMoving` says it is not moving, so the number is where it stopped.
- `CAAGetDegree` is in the library's own frame, which `CAACurDegree` can shift. Whether that frame is the mechanical angle on a factory unit is on the hardware checklist.

## Alternatives considered

- Greying the rail button with the reason: against the owner's explicit requirement (a clean rail for the many setups without a rotator).
- Writing the sky angle into the device with `CAACurDegree`: ties the number to one device and one program; the app cannot tell when the device was reset or moved by hand.
- Moving the rotator between bursts of a recording (a derotator for planets): not now; a recording would then need the angle per burst, which the note already can carry.
- Building the sky angle from the mount (field rotation by hour angle, a true field derotator): out of scope; this is a manual rotator.

## Consequences

- A CAA can be driven from the screen and the API on a Pi or an x86 computer, with the angle kept in every recording; it is not run on a real CAA yet.
- Reversing the direction changes which way the picture turns, so the offset must be set again: the screen says so.
- Rotators of other makers need only a driver in `crates/rotator`.
- `DeviceKind` in the catalog (camera, mount, focuser) has no rotator card; not needed yet.
