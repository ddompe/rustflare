# 0027. The API describes itself, and every operation says how dangerous it is

Status: Accepted (built 2026-11-30; tested against the real Pi in read-only mode, not with a real MCP client yet)

## Context

The recorder is a LAN service that can move a mount, switch a cooler, delete files and power the Pi off. The web page is its only designed client, and the API is described in a hand-written table. An agent (or a script, or a monitoring page) that is to watch a session and find out what went wrong needs to discover the routes and the shape of `Status`, and, as important, to know which calls are safe to make without asking a person.

## Decisions

1. **The Pi serves an OpenAPI 3.1 description** (`GET /api/openapi.json`, a browsable page at `/api/docs`), and the same file is committed (`docs/reference/openapi.json`) for reading without the Pi.
2. **One source of truth, enforced by a test.** The shape of `Status` is generated from the Rust types (`schemars`, the doc comments become the descriptions), so it cannot drift. The routes are in `crates/server/data/api-routes.json` (method, path, safety tag, summary, description); a test parses `api.rs` and fails when a route is missing from the table or stale in it, and when the committed file is out of date. Request bodies are described in words: the handlers' bodies are plain structs with no schema.
3. **Every operation has a safety tag**: `read` (never changes anything), `debug` (read-only diagnostics), `settings` (a configuration that can be changed back, nothing interrupted), `session` (starts, stops or interrupts a recording, tracking, a connection, the camera, the drive or the live exposure), `moves` (the mount, the focuser, where the mount believes it points, the cooler), `destructive` (deleting files, arming a power-off), `test` (simulator hooks). The first version had one `control` tag; it mixed a profile change with stopping a recording, and so could not give an agent "tune but do not interrupt": it was split the same day (`--allow control` stays as shorthand for both). A sync is `moves`: it moves nothing but changes where later Go to's land. Tests pin the dangerous ones and require every GET to be `read` or `debug`. A new route gets its tag when it is added (`AGENTS.md`).
4. **The MCP server generates its tools from that description** (`scripts/rustflare-mcp.py`, Python standard library only): one tool per operation, so a new route appears at the next start. **It offers `read` and `debug` by default**; more only by an explicit `--allow`; a tool not offered cannot be called; the tools carry MCP's `readOnlyHint` and `destructiveHint` so a client can ask a person. With anything beyond reading and a Pi that is not on the same computer, a password is required or it refuses to start. The Pi's own refusals (no moves while a recording runs, no Go to below the horizon) apply to every caller; the MCP layer is not a second line of defence, only a narrower door.
5. **A Python script, not a Rust crate or a daemon on the Pi**: it needs no build, runs on a laptop or the Pi, and the Pi's binary does not grow. The cost is a second language in the repository, kept small and tested in CI against a mock Pi that serves the committed file.

## Consequences

- An agent can be given the Pi safely for monitoring; giving it more is a decision made on the command line.
- The tags are a judgement (the cooler is `moves`, arming a power-off is `destructive`); a wrong tag is a bug to fix in the table, and the tests pin the ones that matter.
- Not done: typed request bodies (they would need schemas on every handler's input), an AsyncAPI description of the WebSocket (described in words), and a test with a real MCP client.
