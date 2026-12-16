# Soul 68 HE control app

A page that runs on your own PC and talks to the keyboard over USB. Nothing is installed,
and nothing leaves your computer: it listens on 127.0.0.1 only.

1. Install Python 3 from python.org if you don't have it.
2. Double-click `run.bat` (or run `python run.py`). It opens http://127.0.0.1:8768/.
3. Use **Chrome or Edge**. Firefox can't talk to USB devices.
4. Press **Connect the keyboard** and pick "Soul 68 HE".

No keyboard with the new firmware yet? Press **Try it with a pretend keyboard**. Every page
works against a built-in fake with made-up numbers.

- **Key settings:** pick keys on the picture (shift-click for a run, or W A S D / All keys),
  choose how a press fires (Actuation point, Intent Trigger or Ultra Click) and tick Rapid
  Trigger on top if you want it, set the millimetres and the dead zones, then press Save.
  The panel at the top (**On the keyboard now**) is read back from the keyboard after every
  save, so it shows what is really on. Hover a key to see all its settings. **Rapid Trigger +
  Intent Trigger on every key** turns both on in one click. Saving writes to the profile shown at the top.
- **Key Print:** start a recording, play for 5 to 10 minutes, stop, then read the results.
  Press **Auto optimise** to tune every key it learned in one go (actuation, Rapid Trigger,
  Intent Trigger, dead zones, Ultra Click on steady movement keys, SOCD for A/D and W/S),
  with an Undo. Or tick the keys you want and use the suggestions.
- **SOCD:** click two keys on the keyboard picture, choose who wins when both are down, and
  press Save. Your pairs are listed underneath with Change and Remove. Key Print's advice
  for A/D and W/S is under the list.
- **Key Print:** the banner says plainly whether it is recording. It only watches; every
  other setting keeps working while it records, and nothing changes until you press
  *Auto optimise* or *Use the suggestions*.
- **Live:** watch each key's travel, see which presses Intent Trigger fired, and see bump
  guard trips.
- **Keymap / Lighting / Keyboard:** remap keys, set the lighting, recalibrate, factory
  reset, and **Open the MadLions updater** to load a firmware file (including the stock one).

The millimetre figures assume 4.0 mm of key travel.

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
