# Putting Soul on a keyboard, and going back

Owners use the Windows program **Soul HE**. Download `Soul-HE-4.1.0.exe` from the
[Releases](https://github.com/2kdjunior/Keyboard-firmware-flash/releases/latest) page,
double-click it, and follow the [guide](../../guide/Soul-HE-guide.md). The program
finds the keyboard, says which way fits, keeps the way back, and writes Soul.
Nothing is installed on the PC.

**Read `NOT-TESTED.md` first.** Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once).

## What you need

- A Windows PC and the keyboard's cable, not wireless.
- `Soul-HE-4.1.0.exe`. The Soul firmware files are inside it.
- For a MAD68 HE Limited that you flash by hand: `Soul68HE-v2.19.bin` in `firmware/`,
  and your stock backup `MAD68HE-Limited-105C-stock-v1.01.bin`. Copy the stock file
  somewhere safe before you start.

## Put Soul on

1. Open Soul HE and plug the keyboard in. It finds it by itself.
2. Press **Start**. First **Save my stock firmware**, then **Install Soul**.
   On a MAD68 HE Limited, Install stays off until that stock file is kept.
   In Chrome or Edge, choose the stock file if the program cannot download it.
3. If it asks, show Soul your keys, then press every key once.
4. Press **Set up my keys**.

Don't unplug the keyboard while a bar is moving. The full steps, with pictures, are in
the guide.

On a MAD68 HE Limited you can still use the MadLions web updater (hub.f.gg) and pick
`Soul68HE-v2.19.bin`. The file carries the same IDs as the stock file (373B:105C,
updater 373B:2027), so the updater accepts it. After that, open Soul HE to set the keys.

The developers' page (`app/run.bat`, Chrome or Edge) can set keys on a keyboard that
already runs Soul. Installing Soul with a maker's updater needs the Windows program.

## Go back to the stock firmware

In Soul HE: **Settings**, **Firmware**, **Put the stock firmware back**. The
[Can I go back?](../../guide/Soul-HE-guide.md#can-i-go-back) table says what happens
on your keyboard. The kept files are in `Documents\Soul HE\stock-backup`.
On a MAD68 HE Limited the kept stock file goes back on with that button. If the
copy is not in the program, pick the saved file.

On a MAD68 HE Limited you can also:

- Unplug the keyboard, **hold Esc**, plug it back in, then let go after about a second.
  Windows then shows a MadLions device with ID 373B:2027.
- Load `MAD68HE-Limited-105C-stock-v1.01.bin` in the MadLions web updater, or from a
  command prompt in `source/` (it needs `pip install hidapi` once):

    python tools/fwtool68.py flash stock-backup/MAD68HE-Limited-105C-stock-v1.01.bin --yes

If Soul crashes, hangs, or fails to start twice in a row, a MAD68 HE Limited goes to
the updater by itself.

## Why this is safe to try

- The MadLions bootloader (the updater) lives in the first block of the chip. Soul 68 HE
  cannot write there: the commands that could are left out of this build. So the way
  back to stock always stays.
- The vendor updater sets a flag before starting the firmware, and Soul 68 HE clears it only
  once it has started properly. A firmware that crashes before that point lands back in
  the updater.
- A watchdog restarts a hung firmware into the updater.

## When you would need a probe

Only if a build is broken so badly that it gets past all of the rescue rules above and
still doesn't work, for example if it starts, clears the flag, and then sits in a
loop that keeps feeding the watchdog. The MAD68's own chip has a USB rescue mode, but its
USB pins are wired to keys rather than to the USB-C port, so it can't be reached without
opening the board. If that ever happens, a Raspberry Pi Pico running `debugprobe` (about
A$10) on the board's SWD pads can write the stock file back. The emulator checks
(`fw/keyboards/mad68he-limited/tests/`) exist to catch this kind of fault before you ever flash.
