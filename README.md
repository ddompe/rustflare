<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/logo-mark-dark.svg">
    <img src="docs/img/logo-mark-light.svg" alt="RustFlare" width="128">
  </picture>
</p>

<h1 align="center">RustFlare</h1>

<p align="center">
  <a href="https://github.com/ddompe/rustflare/actions/workflows/ci.yml"><img src="https://github.com/ddompe/rustflare/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/ddompe/rustflare/releases/latest"><img src="https://img.shields.io/github/v/release/ddompe/rustflare" alt="Latest release"></a>
  <a href="https://ddompe.github.io/rustflare/manual/"><img src="https://img.shields.io/badge/docs-user%20manual-blue" alt="User manual"></a>
  <a href="https://github.com/sponsors/ddompe"><img src="https://img.shields.io/badge/sponsor-%E2%9D%A4-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor"></a>
</p>

<p align="center">
  <img src="docs/img/real/disc-and-prominence.jpg" alt="An H-alpha solar disc and the prominence lane of the same cycle, with the disc masked" width="900"><br>
  <sub>One cycle of a prominence recording, straight from a RustFlare session in H-alpha (colour added for display): the disc lane (left) and the long-exposure lane with the coronagraph mask (right).</sub>
</p>

**RustFlare is a small observatory computer for the Sun, the Moon and the planets.** It lives next to the telescope, on a Raspberry Pi or an x86 mini PC or laptop, and you run it from the browser on your phone: find the target, centre it, hold it there, record, and look at the result, without a keyboard or a Windows PC at the scope. It began as a solar tool and the Sun is still the best-supported target.

## Why it exists

Most astronomy control software is built for deep-sky imaging: long exposures, plate solving, guide stars. The Sun has none of that. It is enormous and bright, there are no stars to solve against in the daytime, the seeing changes the picture every few milliseconds, and what you want is thousands of short frames, kept raw, to be stacked afterwards. A tracker has to follow the *disc* it sees, not a star, and clouds, shadows and a hand over the lens must not send the mount somewhere else.

RustFlare is built around that:

- **The disc is the guide star.** It finds the Sun's limb in the live picture (the full disc, a partial disc, or a sunspot), keeps one model of where the Sun is, and corrects slow drift only. It never acts on a single measurement: a cloud that makes the detector jump by hundreds of pixels moves nothing.
- **Raw data is the product.** Recordings are raw SER or FITS, straight from the camera, through a RAM buffer so a slow drive never limits a fast camera. Everything else (debayer, stretch, masks) is for display only, and says so. The files open in Siril, AutoStakkert, PIPP and any other SER tool.
- **Prominences and the disc together.** A software coronagraph blacks out the disc so you can set the exposure for prominences, and *+ Prominence* records a disc lane and a long-exposure lane in one cycle.
- **A stacker that stays out of the way.** A separate low-priority program stacks bursts with multi-point alignment while you keep recording, and gives the machine back to the recorder when it needs it.
- **A screen that does not move.** The page never scrolls and the picture keeps its size: anything that comes and goes is a chip on the picture, so a thumb never lands on a different button than it aimed at. A profile (Sun in H-alpha or white light, Moon, Planet) adapts the words and the defaults; what does not apply is greyed with its reason, never hidden.
- **Honest about what is proven.** Every driver has simulators and mock-port tests, and CI runs the whole thing, browser included, without hardware. What has been run on a real device and what has not is listed in the [hardware checklist](docs/project/hardware-checklist.md), and anything unverified says so in the app and the docs.

## How it differs from other projects

| | |
|---|---|
| **Deep-sky suites** (KStars/Ekos with INDI, N.I.N.A., ASIAIR and similar) | Excellent for long-exposure imaging, plate solving and star guiding. RustFlare is not trying to be one: it has no plate solving or star guider, and does the solar and planetary side instead. |
| **Desktop capture programs** (FireCapture, SharpCap) | Mature, rich capture tools on a PC at the telescope. RustFlare runs headless on a small computer, adds mount control and disc tracking, and is controlled from a phone. It does not replace their processing features. |
| **Stackers and processors** (AutoStakkert, Siril, PIPP) | RustFlare records files these tools open, and includes its own stacker for a quick result at the telescope. For your best final image, use whichever stacker you prefer on the raw recordings. |
| **Vidoxide** | RustFlare borrows ideas and code from it ([NOTICE.md](NOTICE.md)); RustFlare is a headless server with a web interface, mount control, disc tracking and a stacker. |

It is open source (MIT), written in Rust (server) and React (interface), has a documented HTTP API with an OpenAPI description, and a small [MCP server](docs/reference/agents.md) so an assistant can read the state and, with permission, help run a session.

## What you can do with it

Go to the Sun, the Moon or a planet and track it; follow and guide on the disc; focus with an electronic focuser; record single frames, sequences and scheduled bursts as SER, PNG or FITS; take darks and flats; stack; manage and download the files from the phone. The full list is in [What it does](docs/guide/features.md).

**Equipment:** mounts ZWO AM3 family (USB or Bluetooth), iOptron CEM70 and HAE69C, OnStep controllers, a beta Sky-Watcher driver; cameras Player One and ZWO ASI; focusers ZWO EAF and a beta Gemini driver; and simulators for everything, so you can try it with nothing connected.

## Install

A package for the **Raspberry Pi** (arm64) and for an **x86-64 Linux computer** (amd64: a mini PC, a laptop or a virtual machine), installable from a signed apt repository, so that updates are `sudo apt update && sudo apt install rustflare`.

- **From a blank card to the screen on your phone:** the [Installation guide](docs/guide/install.md), with a path for a Raspberry Pi and one for a mini PC, laptop or virtual machine.
- **Connect from a phone** (HTTPS, the Home Screen app, a password): [Phone setup](docs/guide/phone-setup.md).
- **The user guide:** [docs/index.md](docs/index.md), published at <https://ddompe.github.io/rustflare/manual/>.

## Status

Developed against a Raspberry Pi 5, a Player One Apollo-M MINI, a ZWO ASI174MM Mini, a ZWO AM3 and an iOptron HAE69C.

| Area | State |
|---|---|
| ZWO AM3 over USB and Bluetooth: connect, tracking, nudge, send home, Go to Sun | **Verified on the real mount** |
| Capture path: camera and USB stick on separate USB 3 controllers (~57 fps at 1944x1472, 3.4 GB sequence) | **Verified on the Pi** |
| Storage, 4 GB FAT32 split, camera settings restore, package install and upgrade | **Verified on the Pi** |
| Flats, guider on a real sky, prominence tools, USB recovery, iPhone app, HTTPS on the phone | Built and tested on the simulators; **waiting for a real-hardware check** ([checklist](docs/project/hardware-checklist.md)). Tracking on real H-alpha images, safe eject, focus assist and the coronagraph lanes have been run on the Sun and are listed there |
| iOptron HAE69C over USB: connect (model code `0066`), slews, home, search home, tracking, the mount's site and time | **Verified on a real mount**: slews, Send home, Search home, tracking, site and time (replies take 300 to 600 ms). Guiding and Go to Sun after a time sync are still to be checked |
| ZWO ASI174MM Mini: open, controls, frames | **Verified on the Pi on a USB 2 port** (8.7 fps at 16-bit); the USB 3 frame rate is not measured |
| x86-64 Linux package (mini PC, laptop, virtual machine) | Built, installed in clean Debian 12, Ubuntu 22.04 and 24.04 containers and smoke-tested there; **nothing with a camera or mount has run on an x86 computer yet** |
| ZWO ASI cooler, fan and anti-dew; ASI colour cameras; the Moon and Planet profiles; optical setups on a real telescope | Built and tested on the simulators (and a fake SDK); **waiting for the real device** |

See [docs/project/roadmap.md](docs/project/roadmap.md) for the plan and milestones.

## Try it without hardware

```sh
cd web && npm install && npm run build && cd ..
cargo run --release -p rustflare-server        # http://localhost:8080
```

Open the *simulated camera*, connect the *simulator* mount, start tracking. `scripts/smoke.sh` does the same through the API. See [Development](docs/project/development.md) for tests and builds.

## Documentation

The [user guide](docs/index.md) (what each screen does, troubleshooting, field networking), the reference (API, hardware, agents) and the developer material: [architecture](docs/project/architecture.md) and the [decisions](docs/adr/README.md). The plan is in the [roadmap](docs/project/roadmap.md); the open issues are the backlog.

## Support the project

RustFlare is built and tested in the open on one person's telescope. If it is useful to you, you can support the work on [GitHub Sponsors](https://github.com/sponsors/ddompe); issues, field reports from your own equipment (the hardware checklist says what is still untried) and pull requests help just as much.

## Security

By default there is **no password** and the server can slew a mount: use a trusted network, or set a password and enable HTTPS ([Phone setup](docs/guide/phone-setup.md)). It is built for a telescope on a LAN, not for exposure to the internet.

## Credits

Based on ideas and code from [Vidoxide](https://github.com/GreatAttractor/vidoxide) (MIT), see [NOTICE.md](NOTICE.md).
