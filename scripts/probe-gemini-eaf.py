#!/usr/bin/env python3
"""Passive probe of a Gemini Astro focuser (geminiastro.cc "Automatic Astro Focuser Pro" / EAF) on its USB serial port.

    python3 scripts/probe-gemini-eaf.py /dev/ttyUSB0          (Linux; the focuser shows as a CH340/CH341 serial port, USB id 1a86:7523)
    python3 scripts/probe-gemini-eaf.py /dev/cu.usbserial-XXXX (macOS, with the CH34x driver)

By default it only LISTENS: it opens the port at 9600, 19200, 38400, 57600 and 115200 baud for a few seconds each and prints every byte that
arrives on its own (a focuser that announces itself, or reports its position). It sends nothing, so it cannot move the focuser.

To try a command deliberately, once you know what it is (from the capture of the Windows app's traffic, see the issue), give it exactly as text with
--send, and the baud rate with --baud. Nothing is sent without --send:

    python3 scripts/probe-gemini-eaf.py /dev/ttyUSB0 --baud 9600 --send '<the command>'

Send the whole output to whoever is writing the driver. Needs only the Python 3 standard library.
"""
import argparse, os, select, sys, termios, time

BAUD = {9600: termios.B9600, 19200: termios.B19200, 38400: termios.B38400, 57600: termios.B57600, 115200: termios.B115200}


def open_port(path, baud):
    fd = os.open(path, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
    a = termios.tcgetattr(fd)
    a[0] = 0; a[1] = 0; a[3] = 0
    a[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
    a[4] = a[5] = BAUD[baud]
    a[6][termios.VMIN] = 0; a[6][termios.VTIME] = 0
    termios.tcsetattr(fd, termios.TCSANOW, a)
    termios.tcflush(fd, termios.TCIOFLUSH)
    return fd


def listen(fd, seconds):
    out = b""
    end = time.time() + seconds
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.2)
        if r:
            try:
                out += os.read(fd, 256)
            except BlockingIOError:
                pass
    return out


def show(label, data):
    print(f"{label}: {len(data)} bytes")
    if data:
        print("  hex  :", data.hex(" "))
        print("  text :", repr(data.decode("latin-1")))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("port")
    p.add_argument("--baud", type=int, choices=sorted(BAUD))
    p.add_argument("--send", help="text to send once (nothing is sent without this); \\r and \\n are understood")
    p.add_argument("--seconds", type=float, default=3.0)
    a = p.parse_args()
    if a.send is not None:
        if not a.baud:
            sys.exit("--send needs --baud")
        fd = open_port(a.port, a.baud)
        msg = a.send.encode().decode("unicode_escape").encode("latin-1")
        print("sending", msg)
        os.write(fd, msg)
        show("answer", listen(fd, a.seconds))
        return
    for baud in ([a.baud] if a.baud else sorted(BAUD)):
        fd = open_port(a.port, baud)
        show(f"{baud} baud, listening {a.seconds:.0f} s", listen(fd, a.seconds))
        os.close(fd)


if __name__ == "__main__":
    main()
