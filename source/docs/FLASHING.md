# Putting Soul 68 HE on a MAD68 HE Limited, and going back

Everything here is done from the PC over the keyboard's normal USB-C cable.
No debug probe is needed.

Read `NOT-TESTED.md` and the README before you flash. Soul has been run on a
real MAD68 HE Limited; later program versions still need their own real-keyboard
check. If you need the keyboard tonight, wait.

## What you need

- The Soul HE program (`Soul-HE-4.1.0.exe` on the Releases page), or the same
  pages in Chrome or Edge.
- The keyboard on its cable. Keep a mouse at hand: while it is in the updater
  it does not type.
- One keyboard of this kind plugged in.

Keep the stock MadLions file on this PC before Soul goes on. The Windows
program can download it into `Documents\Soul HE\stock-backup`. In Chrome or
Edge, choose that file. Keep a copy somewhere else as well.

## Put Soul 68 HE on

1. Open Soul HE and plug in the MAD68 HE Limited.
2. Save the stock firmware first, or choose the stock file if you already
   have it. Install stays off until that file is kept.
3. Press **Install Soul 68 HE 2.19**. Leave the cable in until it says it is
   done. The keyboard restarts as **Soul 68 HE**.
4. Take your hands off the keyboard and let the key calibration finish.

The current program writes the file itself, the same updater steps as
MadLions' page. A file for a different keyboard is refused before anything is
written. If writing stops half way, the keyboard stays in update mode and
Soul HE can install again.

The older manual path still works if you need it: MadLions' web updater
(hub.f.gg) can load `Soul68HE-v2.19.bin`. That file carries the same IDs as
the stock file (373B:105C, updater 373B:2027).

## Go back to the stock firmware

In Soul HE, use **Put the stock MadLions firmware back**. The kept stock
file goes back on. If that copy is not in the program, pick the saved file.
Or hold **Esc** while you plug in, then load that file with Soul HE or
MadLions' updater.

While it is in the updater the keyboard does not type, and Windows shows a
MadLions device with ID 373B:2027.

`python tools/fwtool68.py flash STOCKFILE --yes` can also write a file. It
needs `hidapi`.

## Why this is safe to try

- The MadLions bootloader (the updater) lives in the first block of the chip.
  Soul 68 HE cannot write there.
- A firmware that crashes before it has started properly lands back in the
  updater.
- A watchdog restarts a hung firmware into the updater.

## When you would need a probe

Only if a build is broken so badly that it gets past those rescue rules and
still does not work. The MAD68's own chip has a USB rescue mode, but its USB
pins are wired to keys rather than to the USB-C port, so it cannot be reached
without opening the board. A Raspberry Pi Pico running `debugprobe` on the
board's SWD pads can write the stock file back.
