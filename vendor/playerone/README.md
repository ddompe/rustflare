# Player One filter wheel library (kept for a coming driver, NOT packaged yet)

`libPlayerOnePW.so.1.2.3` for arm64 and amd64 (not in this repository: an asset of the vendor release in `../sdk-manifest.json`, not packaged), from `PlayerOne_FilterWheel_SDK_Linux_V1.2.3.tar` (Player One's download page), with
`PlayerOnePW.h` and its `license.txt`: "You can use our company's products and this SDK to develop any products without any
restrictions" and "The above copyright notice and this permission notice shall be included in all copies". Redistribution is therefore
allowed with that notice. It needs libudev.so.1, libstdc++6, libgcc-s1 and libc. No driver loads it yet, so the package does not install
it; when the driver exists, install it in `/opt/rustflare/lib/` the way `scripts/build-deb.sh` does for ZWO and ship the licence.

The Player One *camera* library is not kept here: the `playerone-sdk-sys` crate carries it (SDK 3.7.0) and the package installs it next to
the binary (ADR 0006). The current camera SDK is 3.11.0; updating the crate or bundling 3.11.0 is a separate step.
