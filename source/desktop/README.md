# Soul HE (Windows program)

`Soul-HE-<version>.exe` is a single file: double-click it, nothing is installed.

When it opens it looks at the USB keyboards plugged in and says, for each one it knows:

- **Supported**: the Soul firmware can go on it. Today that is the MADLIONS MAD68 HE
  Limited (USB 373B:105C). Buttons: **Install Soul 68 HE**, and **Save the stock
  firmware first** (downloads the stock file from MadLions' own update server into
  `Documents\Soul HE\stock-backup`).
- **In update mode**: the MadLions updater is waiting. Install Soul, or a stock file.
- **Soul firmware is on it**: the settings open underneath (the same pages as the web app).
  **Reinstall** and **Put the stock MadLions firmware back…** are there too.
- **Not yet / not supported**: with the reason (see `app/devices.mjs` for the full list
  and sources: other MadLions V1 boards need their own stock file read first, V2 boards
  are a newer chip, other MadLions boards are unchecked, Wooting loads only Wooting
  firmware).

Installing is done by the program itself, the same way the MadLions web updater does it:
it switches the keyboard to update mode, erases the program area (never the updater),
writes the file in 64-byte packets, checks every reply, and starts the new firmware. A file
for a different keyboard is refused before anything is written. If writing stops half way,
the keyboard stays in update mode and the program can install again (Soul or stock).

## Build

    npm install
    ./build-web.sh                         # copies ../app and the current firmware into web/
    npx electron-builder --win portable --x64

The `.exe` is not code-signed, so Windows SmartScreen shows "Windows protected your PC" the
first time: **More info -> Run anyway**.

## Checked here (Linux container)

- `../app/tests/flasher_check.mjs`: the program's installer sends byte for byte the same
  packets as `tools/fwtool68.py` for the Soul file and the stock file, refuses damaged or
  wrong files, and a pretend updater ends up holding exactly the image.
- `../app/tests/install_ui.cjs`: the page with pretend USB devices: finds a stock MAD68 HE
  Limited (and ignores a mouse), installs through a pretend updater, ends with the Soul
  firmware connected and its settings shown.
- `install_ui.cjs` also reads a pretend stock keyboard's settings (per-key actuation and
  Rapid Trigger, dead zones, SOCD and Rappy Snappy, a remapped key), checks nothing was
  written to it, brings them across after the install, and undoes it.
- `../app/tests/auto_optimise_ui.cjs`: Key Print's Auto optimise against the pretend
  keyboard: refuses before a recording, then sets dead zones, Ultra Click and SOCD on the
  movement keys, lists what it changed, and Undo puts it all back.
- The packaged program starts (Electron 45, from its archive) and reads its bundled file.
- `tests/tray_check.js` (plain Node, stand-ins for Electron): with Switch by game on,
  closing the window hides it to the tray (Open Soul HE / Switch by game / Quit); Quit
  and Windows shutting down really quit; "Start with Windows (in the tray)" is a sign-in
  entry for the portable .exe with `--hidden`. `tests/tray_electron_check.js` runs the
  real Electron 45 on Linux under `xvfb-run`: `--hidden` shows no window and the page's
  timers keep running, a second copy only brings the first forward.

## Running in the tray (2.23)

While Switch by game is on, or Start with Windows is ticked, closing the window leaves the
program in the tray, so the keyboard keeps following the game in front. The window is
hidden, not closed: the keyboard link (WebHID) lives in the page, which already
reconnects after a replug or sleep. Quit it from the tray icon's menu. Only one copy runs;
opening it again shows the one in the tray.

## Not checked

Never run on Windows or on a real keyboard. The MadLions stock download could not be tried
from here (their server is blocked), and the "Mad68" file name it asks for is a guess.
