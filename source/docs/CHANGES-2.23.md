# Soul HE 2.23 (changes)

Each part below is self-contained; several builders add to this file.

## Switch by game in the tray, and the Windows key lock (round 6, gaps 1 and 2)

Program only: no firmware change. Gaps 1 and 2 of
`research/round6-2026-12-22/SYNTHESIS-A.md` section 3.

### Switch by game keeps working with the window closed (Windows program)

- While Switch by game is on, closing the window hides it to the tray (the icons by the
  clock) instead of quitting. The first time, a note by the clock says it is still running.
- Tray menu: **Open Soul HE**, **Switch by game** (ticked while on; turning it on or off
  here does the same as the switch on the Games page), **Quit**. Clicking the icon opens
  the window. With no keyboard connected, turning it on from the tray opens the window
  and says why.
- **Start with Windows (in the tray)**: a tick box under Switch by game (shown while it is
  on), off by default. It adds a Windows sign-in entry for the Soul HE .exe with
  `--hidden`, which starts the program in the tray with no window. While it is ticked,
  closing the window also goes to the tray. The build is a portable .exe, so the entry
  points at the .exe itself (`PORTABLE_EXECUTABLE_FILE`), not the copy unpacked in Temp;
  moving the .exe means ticking it again.
- Only one copy runs at a time (two would fight over the keyboard); starting it again
  shows the one already running.
- How: the window is hidden, not closed, and its page is never slowed down in the
  background (`backgroundThrottling: false`). The keyboard link (WebHID) and the rules
  stay in the page, which already reconnects after a replug or sleep. Moving the switching
  into the main process would need a native USB module in the portable .exe and a second
  copy of the protocol, and two owners of one keyboard would fight.
- Files: `desktop/tray.js` (new: the close decision, tray menu, sign-in entry),
  `desktop/main.js`, `desktop/watcher.js` (`onChange` for the tray),
  `desktop/preload.js` (`onTrayWatch`, `startWithWindows`, `showWindow`),
  `desktop/package.json` (ships `tray.js`), `app/watcher.mjs`.

### Windows key lock (Games page)

- New card on Games > Tournament mode: **Windows key lock**, one switch. The Windows keys
  send nothing while it is on. It is libhmk's saved option `gui_lock_enabled`, bit 4 of
  the options word (GET_OPTIONS 9 / SET_OPTIONS 10): the app reads the word, changes that
  one bit and writes it back, so the polling-rate bits stay and the keyboard does not
  reconnect. It is for the whole keyboard, every profile; Fn + Win on the keyboard flips
  the same bit.
- Switch by game has a **Lock** column: each game on the list can lock the Windows key
  while it is in front. New rules (the games list and anything you add) lock; rules saved
  before 2.23 leave the key alone. When a program without Lock comes to the front, or
  Switch by game is turned off, the lock that Switch by game set goes again. A lock you
  set yourself (the card, or Fn + Win) is never undone by it. Which lock Switch by game
  set is kept on this PC per keyboard (`soulhe-kb-<id>-winlock-auto`), so it is still
  taken back after a restart mid-game.
- Files: `app/winlock.mjs` (new), `app/protocol.mjs` (`OPT`, `withOption`,
  `winLock()`, `setWinLock()`), `app/watcher.mjs` (rule field `win`), `app/index.html`
  (the card's place and wiring), `app/fake.mjs` (`.options()` on the pretend keyboard;
  `?options=0x...` sets its saved options).

### Checked

- `app/tests/winlock_check.mjs` (Node): bit 4 read from `fw/include/eeconfig.h`, the other
  option bits too; read, change, write on the pretend keyboard keeps every other bit and
  writes nothing when nothing changes; rules old and new; the lock Switch by game sets
  and takes back, the one it leaves alone, and a click on the switch while a game switch
  is under way (one change at a time; your lock wins). 25 checks, all ok.
- `app/tests/winlock_ui.cjs` (page, pretend keyboard): the card (0x3044 -> 0x3054 -> 0x3044),
  and with a stand-in for the Windows program: Lock per game, unlock after the game, your
  own lock kept, the tray menu's on/off, Start with Windows, none of it in a browser.
  26 checks, all ok. `features_208_ui.cjs`, `kb_identity_ui.cjs`, `game_keys_ui.cjs`,
  `tools_210_ui.cjs`, `at32_ui.cjs`, `polling_check.mjs` still pass.
- `app/tests/protocol_vs_firmware.mjs` on the MAD68 HE Limited build in the emulator:
  the lock saved as bit 4, every other bit kept.
- `fw/keyboards/mad68he-limited/tests/check_208_keys_emu.py` test 41 on the same build:
  a locked Win sends nothing, unlocked it does, locking while Win is held leaves nothing
  stuck.
- `desktop/tests/tray_check.js` (Node, stand-ins for Electron): 40 checks, all ok.
  `desktop/tests/watcher_check.js` unchanged and passing.
- `desktop/tests/tray_electron_check.js`: the real Electron 45 on Linux under
  `xvfb-run`: normal start, page not throttled, closing with Switch by game off quits,
  `--hidden` shows no window and the page's timers keep running, a second copy leaves
  and brings the first forward.

### Not checked

Never run on Windows or on a real keyboard. Not tried: the tray icon and its balloon on
Windows, the sign-in entry after a real sign-in, a hidden window holding the keyboard
across sleep (the page's own reconnect is the same as with the window showing), and
closing to the tray with the game watcher really running (it runs on Windows only; that
path is covered by the stand-in test).
