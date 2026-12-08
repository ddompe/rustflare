# The Record tab as built (simulators)

Screenshots of the new Record tab on the simulators, phone portrait (390 x 844) and tablet landscape (1180 x 820). Everything shown is invented: the simulated camera and mount, and recording states put on the WebSocket by the script (nothing records, so the numbers do not add up to the plan on the tab). No site, coordinates or serial numbers.

Made by `web/e2e/record-tab-shots.mjs` (see the header of that file). Not for the main README.

| File (phone- and tablet- prefix) | Shows |
|---|---|
| `1-idle` | Record tab, nothing recording: the summary card and one row per decision |
| `2-recording` | The recording bar under the picture (ring = Stop, Pause), form locked |
| `3-stop-confirmation` | Stop recording? with Keep recording as the default |
| `4-stopping` | Stopping: writing 38 frames (the bar says what it waits for) |
| `5-two-messages` | The status bar with two messages (a USB 3 drive and a drive too slow for the plan), opened |
| `6-summary-row-sheet` | The sheet a summary row opens (How much and how often) |
