# 0043. Filter names and the slot count belong to the wheel, not to the app

- Status: Accepted (simulated wheels and mock libraries only; not yet run with real wheels)
- Date: 2026-12-11
- Refines: [0038](0038-toupcam-cameras-and-filter-wheels.md) (the wheel device), [0042](0042-filter-per-recording-and-per-lane-and-flats-by-filter.md) (filters in the data)

## Context

The names the owner gives the slots, and the slot count of a wheel that cannot tell, were saved once for the whole app (config key `filter_wheel`, `{ "names": [...], "slots": n }`). Two wheels shared them, and swapping a wheel for another one showed the first one's names on the second. The USB id a driver gives (`EFWGetID`, a ToupTek `tp-1-4-9`) is an index or a bus position, so it cannot be the key either: it changes with the port.

## Decision

1. **A wheel has an identity.** `FilterWheel::identity() -> Option<String>` (default `None`): the serial number the maker put in the wheel, the same on every port.
   * ZWO EFW: `EFWGetSerialNumber` (8 bytes), written as hex with the prefix `efw-`. A call that fails ("not supported" on an old firmware), or a serial that reads all zeros or all 0xff, or a library without the symbol, gives `None`.
   * ToupTek EFW: `Toupcam_get_SerialNumber` (32 characters), prefix `toupcam-`; `None` when the library lacks it, the call fails, or the text is empty or all zeros.
   * Simulator: `simulator-0` (a second, unlisted `simulator-1` exists for the tests).
2. **The key.** The settings of a wheel are saved under its identity. A wheel without one (a real EFW can have serial 0 in its USB descriptor) is saved under `driver/name` (for example `toupcam/ToupTek EFW`). The id is left out on purpose, because the SDK renumbers a wheel; the price is that two wheels of one model that both lack a serial share their names.
3. **Finding the wheel again.** The id the SDK gives is not stable: on a real ZWO EFW, after it was unplugged and plugged in again, it was 1 where it had been 0, and opening `efw/0` answered "not found" for ever. The remembered wheel is therefore kept with its identity (`startup.filter_wheel_identity`), and when it is opened again (at start, by the automatic reconnection, by *Reconnect filter wheel*) the remembered id is tried first, then every other wheel the driver lists, and the one whose identity matches is kept (a wheel with another identity is closed again). With no identity the remembered id is tried, then the only wheel the driver lists (two wheels: nothing is guessed). The remembered id is updated to the new one.
4. **Storage.** `filter_wheel` is a map from key to `{ "names": [...], "slots": n }`. The settings are read when a wheel opens (and dropped when it closes) and saved under that wheel's key when `PUT /api/filter-wheel/settings` changes them; the other wheels' entries are untouched. The API does not change: the call acts on the open wheel. `status.filter_wheel.identity` is the identity (`null` when the wheel has none), shown as a tooltip on the Camera tab's wheel line.
5. **Migration.** The old layout (an object with `names` or `slots` at its top) is still read. The first wheel opened after the upgrade takes it over (it is the wheel whose names the owner typed), and the file is rewritten in the new layout at once. A wheel opened later starts empty. Until a wheel has been opened the old object stays in the file.

## Alternatives considered

- Key on `driver/id` only: the id changes with the port, which is the problem.
- Ask the owner to name each wheel: one more thing to type; the serial does it by itself where there is one.
- Keep the old object for wheels without an identity: a second wheel without a serial would again share names.

## Consequences

- Two wheels, or a swap, no longer share names; a wheel that is unplugged, moved to another port or re-indexed keeps its names (when it has a serial).
- A wheel without a serial keeps its names by driver and model, and is found again as the only wheel of its driver; two of one model without serials are not told apart.
- Names saved under the old layout belong to whichever wheel opens first after the upgrade; if that is the wrong one the owner retypes them.
- The serial calls are written from the SDK headers and are not run on real wheels yet ([hardware checklist](../project/hardware-checklist.md)).
