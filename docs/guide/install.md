# Installation guide

From a blank memory card to the RustFlare screen on your phone, about twenty minutes. You do this once. Everything runs on a computer at the telescope, usually a **Raspberry Pi**; you control it from a phone, tablet or computer on the same network.

!!! tip "A mini PC, a laptop or a virtual machine instead of a Pi?"
    RustFlare runs on an **x86-64 Linux computer** too (Debian 12 or Ubuntu 22.04 or newer). Skip steps 1 and 2 and follow [A Linux computer, a mini PC, a laptop or a virtual machine](linux-computer.md), which also covers what differs (the dependencies, power and sleep, the battery); the rest of this guide applies from step 3.

## What you need

- A **Raspberry Pi 5** (a Pi 4 works; 8 GB is best if you will stack) with the official 27 W power supply and a fan or active cooler.
- A **microSD card** (32 GB or more) for the system, and a **USB stick or SSD** for the recordings. Recordings do not belong on the SD card: see [Setting up the Pi](pi-setup.md#1-the-capture-drive).
- A computer to prepare the card (Windows, macOS or Linux), and your Wi-Fi name and password.
- A camera and, optionally, a mount ([Hardware](../reference/hardware.md)). You can try everything first on the built-in simulators with nothing connected.

## 1. Put Raspberry Pi OS on the card

1. Install **Raspberry Pi Imager** from [raspberrypi.com/software](https://www.raspberrypi.com/software/) on your computer.
2. Choose your Pi model, then the system **Raspberry Pi OS (64-bit)**, then the card.
3. When it offers *Edit settings* (or *Customisation*), fill in:
    - **Host name**: for example `astropi`. This becomes the address `astropi.local`, which you will type on your phone. Short and without spaces.
    - **User name and password**: your own. You need them for `ssh`.
    - **Wi-Fi**: your network's name and password, and your **Wi-Fi country** (the Pi will not use Wi-Fi without it).
    - **Services**: switch **SSH** on (password login is fine).
    - **Time zone**: yours.
4. Write the card, put it in the Pi and power it on. The first start takes a minute or two.

!!! tip
    If you would rather use a cable, plug the Pi into your router with Ethernet and skip the Wi-Fi settings.

## 2. Log in to the Pi

From your computer (on the same network), open a terminal (Windows: PowerShell) and run:

```sh
ssh <user>@<host name>.local
```

for example `ssh sam@astropi.local`. Accept the fingerprint question and type your password. If `astropi.local` is not found, find the Pi's address in your router's device list and use `ssh sam@192.168.1.50` with that number.

Bring the system up to date once (this takes a few minutes, and you do not do it again during an observing session):

```sh
sudo apt update && sudo apt full-upgrade -y
```

## 3. Install RustFlare

**From the signed apt repository (recommended: later updates are one command).** On the Pi or the Linux computer (the architecture, arm64 or amd64, is filled in for you):

```sh
curl -fsSL https://ddompe.github.io/rustflare/rustflare.gpg | sudo tee /usr/share/keyrings/rustflare.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/rustflare.gpg arch=$(dpkg --print-architecture)] https://ddompe.github.io/rustflare stable main" | sudo tee /etc/apt/sources.list.d/rustflare.list
sudo apt update && sudo apt install rustflare
```

**Or from a downloaded package** (for a Pi with no internet of its own, or to pick a version). Download the `.deb` and `SHA256SUMS` from the [releases page](https://github.com/ddompe/rustflare/releases/latest) on your computer, copy them to the Pi with `scp`, and on the Pi:

```sh
sha256sum -c SHA256SUMS --ignore-missing     # must print OK for the package
sudo apt install ./rustflare_*_$(dpkg --print-architecture).deb
```

(The release has a package for each architecture: the Pi's is `arm64`, a normal PC's is `amd64`; the command above picks yours.)

The package installs the recorder and the stacker as services that start by themselves at every boot, the camera and mount permissions, and the helper commands `rustflare-check`, `rustflare-tls`, `rustflare-hotspot` and `rustflare-user`. If you installed as a normal user, the services run as that user so they can write to the drives the desktop mounts for you.

Open `http://<host name>.local:8080/` in a browser on any device on the same network. You should see the live view. Without a camera, open the **Camera** tab and choose the *Simulated solar camera* to look around.

!!! warning
    Out of the box there is **no password** and the server can move a mount. Do the next step before you use it anywhere that is not your own network.

## 4. Secure it: HTTPS, and a password if you want one

On the Pi:

```sh
sudo rustflare-tls
sudo systemctl restart rustflare
```

This creates a small private certificate authority and a certificate for the Pi, and the service now also answers on `https://<host name>.local:8443`. Your phone must trust that authority once: the step by step for **iPhone and Android** is in [Phone setup](phone-setup.md), together with adding RustFlare to the Home Screen as an app. HTTPS is what makes the *Use this device's location* button, the Home Screen app and a password safe to use.

To set a password, see [Phone setup, Password](phone-setup.md#password).

## 5. The drive, the memory and a check

Follow [Setting up the Pi](pi-setup.md): the capture drive (on a black USB 2.0 port, the camera on a blue USB 3 port), the RAM buffer for your Pi's memory, and one reboot for the stacker's memory limit. Then:

```sh
rustflare-check
```

It changes nothing and prints OK, WARN or FAIL for each item, with what to do about a warning. Run it any time something seems off.

## 6. Connect the equipment and set up the site

1. Plug the camera into a **blue USB 3** port and the mount into the Pi (USB, or Bluetooth for a ZWO AM3).
2. In the app open the **Camera** tab and connect the camera, and the **Aim** tab and choose **Find my mount** (it asks each USB port which mount answers, read-only).
3. In **More** set your **Site** (latitude and longitude, or the location button once HTTPS works), your **Optical setup** (focal length, Barlow or reducer) and the **Storage** drive. [Getting started](getting-started.md#before-the-first-night) says what each does.

## Away from home

At a dark site with no Wi-Fi, use the Pi's own hotspot: [Field networking](hotspot.md). Set it up once at home.

## Updating, and when something is wrong

- Update with `sudo apt update && sudo apt install rustflare` (or the `apt install ./...deb` command with a newer package), with the Pi idle: [Updating](updating.md). Your settings and recordings stay.
- The address does not open: check `systemctl status rustflare` on the Pi, and see [Troubleshooting](troubleshooting.md). The log is `journalctl -u rustflare -e`.
- Remove it with `sudo apt remove rustflare`; `sudo apt purge rustflare` also deletes `/etc/default/rustflare` (the password and addresses you set there). Your settings, the certificate and what is in `/var/lib/rustflare`, and the recordings on your drive, are deliberately kept either way.
