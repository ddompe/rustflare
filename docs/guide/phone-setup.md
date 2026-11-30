# Phone setup: secure connection and Home Screen app

By default RustFlare uses plain HTTP and no password. That works on your own Wi-Fi, but a **secure (HTTPS) connection** is worth setting up once, because it:

- unlocks the **Use this device's location** button (browsers refuse to share the location on plain `http://`, so the button is not shown there);
- lets you add RustFlare to the Home Screen as a **full-screen app** that opens without browser bars;
- makes a password safe to use (over plain HTTP it travels in the clear).

It has three parts: make the Pi serve HTTPS (once), tell your phone to trust it (once per phone), and add the app to the Home Screen (once per phone). About ten minutes.

!!! note "Why the phone has to be told"
    A private device cannot get a certificate from a public authority, and a bare self-signed one makes every visit show a scary warning. So `rustflare-tls` makes a small **private authority** ("RustFlare local CA") and a certificate for the Pi signed by it. You install the authority on your phone once; after that `https://<pi-name>.local:8443` is trusted like any website. The authority only lets your phone trust this Pi's certificate; keep the Pi's `/var/lib/rustflare/tls` folder to yourself.

## 1. On the Pi (once)

```sh
sudo rustflare-tls
sudo systemctl restart rustflare
```

The service now serves HTTPS on port **8443**. Plain HTTP on port 8080 then only offers the certificate download and a landing page that points you to these steps.

If the phone will use the Pi by **IP address** (see the Android notes), add it: `sudo rustflare-tls 192.168.1.50`, then restart the service again. Run `sudo rustflare-tls` again whenever the Pi's name or address changes; the authority stays the same, so phones keep trusting it. (The certificate is valid for 800 days; re-running the command renews it.)

## 2. iPhone and iPad

Use **Safari** for the first three steps (other iOS browsers cannot install the profile).

1. Join the same Wi-Fi as the Pi. In Safari open `http://<pi-name>.local:8080/rustflare-ca.crt` (for example `http://astropi.local:8080/rustflare-ca.crt`). Safari asks *This website is trying to download a configuration profile*: tap **Allow**, then **Close**.
2. Open **Settings**. A line **Profile Downloaded** appears near the top: tap it, tap **Install** (top right), enter your passcode, tap **Install** twice more, then **Done**. (If you do not see the line: Settings > General > VPN & Device Management > *RustFlare local CA* > Install.)
3. Switch it on: Settings > General > About > **Certificate Trust Settings** > turn on **RustFlare local CA** and confirm. This step is the one people miss: without it Safari still warns.
4. In Safari open `https://<pi-name>.local:8443`. There should be no warning and a padlock. If the picture and the tabs appear, the secure connection works.

**Add it to the Home Screen as an app**

1. In Safari, on the `https://...:8443` address, tap the **Share** button (the square with an arrow).
2. Scroll the sheet and tap **Add to Home Screen**.
3. Leave the name as *RustFlare* (you can change it) and tap **Add**. If you see an **Open as Web App** switch, leave it on.

The RustFlare icon is now on the Home Screen and opens full screen, with no address bar. iOS keeps a Home Screen app's data separate from Safari's, so the first-run questions can appear once more; that is normal. Set **Settings > Display & Brightness > Auto-Lock** to **Never** for the session, so the screen stays on while you observe (the app does not keep it awake).

## 3. Android

Use **Chrome**. The wording of the Settings menus differs between makers (Pixel, Samsung and others); the names below are the common ones.

1. Join the same Wi-Fi as the Pi. In Chrome open `http://<pi-name>.local:8080/rustflare-ca.crt`. Chrome may say the file could be harmful: tap **Download anyway**. It is saved as `rustflare-ca.crt` in your Downloads.
2. Android requires a **screen lock** (a PIN, pattern or password) before it will install a certificate. Set one if you have none.
3. Install the certificate **from Settings** (opening the file from Downloads does not install it on Android 11 and later):
    - **Pixel and most phones:** Settings > Security & privacy > More security & privacy > **Encryption & credentials** > **Install a certificate** > **CA certificate**.
    - **Samsung:** Settings > Security and privacy > More security settings > **Install from device storage** > **CA certificate**.
4. Android warns that *your data may be at risk*: tap **Install anyway**, enter your lock, pick `rustflare-ca.crt` in Downloads. A message says *CA certificate installed*.
5. In Chrome open `https://<pi-name>.local:8443`. No warning and a padlock means it works.

**If `<pi-name>.local` does not open on your Android phone.** Some Android versions do not resolve `.local` names. Use the Pi's IP address instead: give the Pi a fixed address in your router (a *DHCP reservation*), run `sudo rustflare-tls <that address>` and restart the service, then open `https://<that address>:8443` and install the certificate as above. (The certificate for the address is made by the same authority, so a phone that already trusts it only needs the new address.)

**Add it to the Home Screen as an app**

1. In Chrome, on the `https://...:8443` address, open the **menu** (three dots, top right).
2. Tap **Install app** (or **Add to Home screen**, then **Install** if it asks).
3. Confirm. The RustFlare icon appears on the Home Screen and in the app drawer, and opens full screen without the browser bars.

Keep the screen on while you observe: Settings > Display > **Screen timeout** to the longest, or use your phone's *keep screen on* setting.

!!! tip "Firefox and other browsers on Android"
    Firefox on Android uses its own settings for user certificates (Settings > About Firefox: tap the logo five times to unlock *Secret Settings*, then switch on *Use third party CA certificates*). Chrome needs nothing extra.

## 4. A computer

On macOS, Windows or Linux download `http://<pi-name>.local:8080/rustflare-ca.crt` and add it to the system's trusted authorities (macOS: open it in *Keychain Access*, open its *Trust* section and choose *Always Trust*; Windows: double-click, *Install Certificate*, *Local Machine*, *Trusted Root Certification Authorities*). Chrome and Edge can then install the page as an app from the address bar's install icon, or *Cast, save and share > Install page as app*.

## If something does not work

| What you see | What to do |
|---|---|
| The browser still warns that the connection is not private | iPhone: step 3 (Certificate Trust Settings) was not done. Android: the certificate was not installed as a *CA certificate*. Both: you may be on an address the certificate does not name, such as an IP: run `sudo rustflare-tls <address>` and restart the service |
| `.local` does not open | Use the Pi's IP address (see above). Check you are on the same Wi-Fi, not the phone's guest network or mobile data |
| The location button is missing | You are on `http://`: open the `https://...:8443` address (or the Home Screen app made from it) |
| It worked, then stopped after weeks or months | The Pi's address changed (run `sudo rustflare-tls` again) or the certificate ended (800 days: run it again). The phone keeps trusting the authority |
| The Home Screen app shows an old address | Delete the icon and add it again from the `https://` address |
| The page opens but nothing responds | The service is not running on the Pi: `systemctl status rustflare`, and see [Troubleshooting](troubleshooting.md) |

## Password

Edit `/etc/default/rustflare`, set `RUSTFLARE_PASSWORD=...` and restart the service (`sudo systemctl restart rustflare`). The browser asks for it (the user name can be anything). Use it together with HTTPS: over plain HTTP the password is not protected. The certificate download stays available without a password, so a phone can be set up before it has one.

This is access control for a telescope on a LAN, not a hardened internet service. Do not expose the port to the internet.

See also [Installation](install.md), [Field networking](hotspot.md) (the Pi's own Wi-Fi, `https://10.42.0.1:8443`) and [Configuration](../reference/configuration.md).
