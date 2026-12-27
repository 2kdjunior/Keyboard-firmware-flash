# The Soul HE page

This folder is what the Windows program shows. It also runs by itself on your own PC and talks to the
keyboard over USB. Nothing is installed, and nothing leaves your computer: it listens on 127.0.0.1 only.
Installing Soul with a maker's updater needs the Windows program.

1. Install Python 3 from python.org if you don't have it.
2. Double-click `run.bat` (or run `python run.py`). It opens http://127.0.0.1:8768/.
3. Use **Chrome or Edge**. Firefox can't talk to USB devices.
4. Press **Connect the keyboard** and pick yours.

No keyboard yet? Press **Look around with a pretend keyboard**. Every page works against a built-in fake.

What each page does: `../docs/UI-3.0.md` and the guide in `../../guide`.

## More than one keyboard

Every Soul keyboard shows up on USB as the same device (1209:0001), so the program asks
each one for its chip's own ID (libhmk's GET_SERIAL, the chip's 96-bit unique ID) and
keeps what it saves on the PC under that ID (`app/kbid.mjs`). Plug in a different
keyboard and the top of the page says so by name; that keyboard's own settings are shown,
and nothing saved for, or still on screen from, the other keyboard is put on it: no Undo
button, Key Print result, MadLions settings or Switch by game rule crosses over. With two
plugged in, the page shows one (the one used last) and the Home card switches to the other.

The keyboard's settings themselves (actuation, Key Print, SOCD, keymap, lighting,
calibration) live on the keyboard, never on the PC. To copy a profile to another keyboard
on purpose, save it as a file on one and load it on the other (Keyboard page): the file
says which keyboard and key order it came from, and a keyboard whose keys are numbered
differently refuses it.

Things saved before keyboards had IDs:

- **MadLions settings** read from a stock MadLions keyboard: they go to the first Soul
  keyboard of that same model that connects (Soul goes on right after the read), and are
  only ever offered to it. A Soul AT32 board (Attack Shark X68 HE and the like) never gets
  them.
- **Switch by game rules**: they say nothing about the keyboard, so no keyboard uses them
  until you say whose they are. The Game keys page asks once on each keyboard ("Use them
  for …" or "Not this keyboard's").
- **Whole-chip copy** (Soul AT32 recovery mode) and the **no-case-opening install record**:
  they go to the Soul AT32 keyboard that comes up after the install. Putting a copy back on
  a keyboard it isn't from is refused; when the program can't tell which keyboard is in
  recovery mode, it asks first.
- Firmware files and update-mode IDs saved per model (stock files, MadLions boot IDs) are
  the same for every keyboard of that model and stay as they are.

Firmware that doesn't answer GET_SERIAL (none known) is told apart by model and key order
only, so two keyboards of the same model would look like one.
