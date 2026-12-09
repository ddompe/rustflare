# Sending us what we need when something does not work

A camera that is not found, a mount that is not listed, an app that crashes: we cannot see your computer, so one command collects everything we need into **one file** you email to us. It takes about two minutes, changes nothing on your computer, and removes your site coordinates, passwords, Bluetooth tokens and serial numbers before it writes anything.

You need a terminal on the computer that runs RustFlare (over SSH from your laptop, or on its own screen). The version must be 0.20.0 or newer (the corner of the status bar shows it); on an older one, update first ([Updating](updating.md)).

## 1. Something does not work: collect and send

With everything plugged in the way it fails (the camera or mount connected, and **switched on**), run:

```sh
sudo rustflare-diag
```

It lists what it is doing, and asks one question: *"The app will be stopped for about a minute... may I stop the app?"* Answer `y` if nothing is recording. The app is stopped only so the **camera test** can have the cameras to itself; it is started again by the tool. The test lists every camera, opens each one, reads its settings and takes ten short frames, in a separate program, so a camera that crashes the test cannot hurt anything and tells us exactly where it stopped.

At the end it prints the path of one file, `rustflare-diag-<date>.tgz` in your home folder. **Email that file to us.** Copy it to your laptop first if you ran it over SSH:

```sh
scp <your-user>@<the-computer>:rustflare-diag-*.tgz .
```

If the app is recording and you cannot stop it, run `sudo rustflare-diag --no-camera-test` instead (we then miss the camera test, so tell us which cameras you expect).

## 2. The app crashes: turn the crash recorder on first

A crash happens when it wants to, so let a small recorder run until it does. Once:

```sh
sudo rustflare-diag watch-on
```

It keeps running after reboots and uses almost nothing. Use RustFlare as you normally do. Each time the app ends in a way you did not ask for, the recorder saves how it ended (for example *signal 11, a crash inside a camera library*), the app's last 400 log lines, the kernel messages around it (a USB camera dropping off the bus, running out of memory), the USB devices, and the power and temperature readings. It also notes every time a USB device appears or disappears.

After a crash, run `sudo rustflare-diag` as in step 1 and send the file: it contains everything the recorder caught. To see what it has caught without sending anything: `rustflare-diag status`. To stop it: `sudo rustflare-diag watch-off`.

## Tell us too

- What you expected ("the ASI2600MC and the ASI120 are plugged in") and what you saw ("only the ASI120 is listed").
- Which cameras and mounts work and which do not, by model name, and whether it happens with one of them alone.
- What you were doing when the app crashed (changing a setting, starting a recording, unplugging).
- The USB cable and port: the blue ports of a Raspberry Pi 5 are USB 3.

## What is in the file

| File | What it is for |
|---|---|
| `usb.txt` | `lsusb`, the USB tree with speeds, the permissions of every USB device (a camera the app is not allowed to open looks like a camera that is not found), the serial devices |
| `dmesg.txt` | the kernel's messages: a camera that resets, a USB controller that complains, a serial port that appears |
| `system.txt` | the computer, the versions of the app and of the camera libraries, which camera library the app can load, the udev rules, what else uses the serial ports |
| `camera-test.txt` | the camera self-test, step by step |
| `app-journal.txt`, `app-logs/` | the app's own log and its event and mount-command logs of the last days |
| `crashes/`, `watch.jsonl` | what the crash recorder caught |
| `settings.json`, `app-api.json`, `health-check.txt` | the app's settings (the place removed), what it reports, the output of `rustflare-check` |

Open the `.tgz` yourself if you want to see it all before sending (`tar tzf rustflare-diag-*.tgz`, then `tar xzf`): it is plain text.
