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
