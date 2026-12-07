# 0030. Confirm our own stops, never interfere with another controller

- Status: Accepted (mock ports and simulators only; real HAE69C check pending, issue #255)
- Date: 2026-12-07

## Context

An iOptron HAE69C answers most commands in 300 to 600 ms, a pulse cut short by a stop moved the picture four times too far, and the owner reports slews that do not stop under ASIAIR. Whether the firmware drops a command that arrives while it is busy is a hypothesis, not a fact ([the measurements](../reference/ioptron-hae69c-stop-behaviour.md)). The same mount is sometimes driven by a hand controller, ASIAIR or the iOptron app while RustFlare is connected.

## Decision

1. After a stop that RustFlare itself sent (Stop, the release of the slew pad), the engine reads the mount's slewing state and, if it still slews, sends `:Q#` again, at most 3 times, at least 700 ms apart. It logs `mount_stop_confirmed` (with the stop-to-halt latency), `mount_stop_retry`, `mount_stop_unconfirmed` (plus a warning notice) in `events.jsonl`.
2. This happens only in a 5 s window after our own stop. A mount that moves with nothing of ours active gets no command from us; it is logged as `mount_moving_not_ours` at most once a minute, with no notice.
3. The `Mount` trait gets one optional method (`stop_again`, default `stop`).

## Alternatives considered

- Send every stop several times blindly: a command sent while the mount is busy may be the one that is dropped, and it would also stop moves that are not ours.
- Stop any slewing the mount reports: interferes with a hand controller or another app; rejected.
- Do nothing until the hypothesis is proven: the cost of a stop that does not take is a mount that runs into its limits; a bounded, logged retry costs nothing when it is not needed.

## Consequences

The real mount's behaviour is finally measured by the latency in every stop event. The window and the "not ours" rule are the safety of this feature and must stay. If the real mount never needs a retry, the code stays as a harmless check.
