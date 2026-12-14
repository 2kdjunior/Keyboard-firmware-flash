# Putting Soul 68 HE on your MAD68 HE Limited, and going back

Everything here is done from your PC over the keyboard's normal USB-C cable.
No debug probe is needed.

**Read `NOT-TESTED.md` first.** This firmware has never run on a real MAD68 HE.

## What you need

- Chrome or Edge.
- `Soul68HE-v2.03.bin`, the Soul 68 HE firmware file.
- Your stock backup, `stock-backup/MAD68HE-Limited-105C-stock-v1.01.bin`.
  Copy it somewhere safe, such as a USB stick or cloud storage, before you start.
- A second keyboard nearby is handy. While the MAD68 is in the updater it does not type.

## Put Soul 68 HE on

1. Open the MadLions web updater (hub.f.gg) in Chrome or Edge, and connect the keyboard
   there the way you normally would.
2. Choose to add your own firmware file, and pick `Soul68HE-v2.03.bin`.
   The file carries the same IDs as the stock file (373B:105C, updater 373B:2027),
   so the updater accepts it for this keyboard.
3. Let it finish, and don't unplug the keyboard while it writes. Afterwards the keyboard
   restarts as **Soul 68 HE**.
4. The MadLions page no longer recognises the keyboard, which is expected. Open the
   control app instead: double-click `app/run.bat` (it needs Python 3 from python.org),
   then press **Connect the keyboard**.
5. Take your hands off the keyboard and press **Recalibrate the keys** on the Keyboard tab
   once.

At first every key works like a normal Hall-effect key: it fires at 1.8 mm, with Rapid
Trigger, Intent Trigger and Ultra Click all off. Turn on what you want in the app.

The stock firmware's settings (its own keymap and actuation) stay in their own area of the
chip. Soul 68 HE keeps its settings somewhere else, so neither firmware wipes the other.

## Go back to the stock firmware

**Step 1: put the keyboard in the MadLions updater.** Do any one of these:

- In the control app, open the Keyboard tab and press **Open the MadLions updater**.
- Unplug the keyboard, **hold Esc**, plug it back in, then let go after about a second.
- Do nothing. If Soul 68 HE crashes, hangs, or fails to start twice in a row, the keyboard
  goes to the updater by itself.

While it's in the updater the keyboard does not type, and Windows shows a MadLions device
with ID 373B:2027.

**Step 2: load the stock file.** In the MadLions web updater, add
`MAD68HE-Limited-105C-stock-v1.01.bin` as your own firmware file. Or, from a command
prompt in this folder (it needs `pip install hidapi` once):

    python tools/fwtool68.py flash stock-backup/MAD68HE-Limited-105C-stock-v1.01.bin --yes

`fwtool68.py` also works straight from Soul 68 HE, because it asks the keyboard to open the
updater itself.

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
