# Soul HE 2.23 (2026-12-22)

## Actuation and Rapid Trigger from the keyboard

Round 6 gap #4 (research/round6-2026-12-22/SYNTHESIS-A.md section 3): change when your keys
fire with the program closed, as Razer's Fn keys and the ASUS wheel do. Four new Fn keys, on
the MAD68 HE's default Fn layer:

| Keys | What one press does, to every key in this profile |
|---|---|
| Fn + , | Fire sooner: actuation point about 0.1 mm higher |
| Fn + . | Fire later: actuation point about 0.1 mm deeper |
| Fn + ; | Rapid Trigger more sensitive: both distances about 0.05 mm finer |
| Fn + ' | Rapid Trigger less sensitive: both distances about 0.05 mm wider |

- Every key moves by the same amount, so the keys keep their own differences. Values stop
  at the program's ranges (actuation 4-250 units, Rapid Trigger 1-60). The Rapid Trigger keys
  change only keys that have Rapid Trigger on; a let-go distance of "same as press" stays so.
- Hold a key: after 0.4 s it goes on, a step every 0.1 s.
- Lights: while you press, the number row shows the W key's value as two digits, the first
  white and the second blue (purple when both are the same digit). Actuation is in tenths of
  a mm (1.8 mm: 1 white, 8 blue), Rapid Trigger in hundredths (0.15 mm: 1 white, 5 blue). No
  lighting code was changed: it is drawn through the live learning lights
  (`soul_live_paint`) that the keyboard already shows.
- Saving: the steps are kept in RAM and written once, 2 s after your last press with no key
  down (a run of presses is one write), as one transaction through the normal settings log,
  whose clean-up still waits for 30 s without a key. A press in another profile saves the
  waiting steps at once. Unplugged within those 2 s, the last steps are lost.
- Refused, with a short red light on the key: in Tournament mode, while live learning is
  locked in this profile, and (Rapid Trigger keys) when no key has Rapid Trigger on.
- In Lowest point mode or with Intent Trigger, the actuation point is where a slow press fires.
- The program: the keymap picker names them (search "actuation" or "rapid"; keycaps "Fire
  later", "Fire sooner", "RT less", "RT more"); Key Print > Lowest point lists them under "Keys
  that work with Soul HE closed", and "Add the keyboard-only controls to my Fn layer" puts back
  any that are missing. Performance reads the keys again each time it is opened, so it shows
  what you changed on the keyboard (edits you have not saved stay).
- Builds: on with the live learning keys, except SOUL_LEAN builds. The generic Soul AT32
  build (208 B of flash free) has none of it (nor live learning: it refuses 0xB5), and a
  build without them answers 0xB5 with byte 7 = 0, so the program neither lists nor adds the
  keys there. The Soul AT32 key finder puts them on the same Fn keys.

### For the code

- Keycodes 0xE2 SP_ACTUATION_DEEPER, 0xE3 SP_ACTUATION_HIGHER, 0xE4 SP_RAPID_TRIGGER_LESS,
  0xE5 SP_RAPID_TRIGGER_MORE (fw/include/keycodes.h; the spec's SP_AP_UP / DOWN, SP_RT_UP /
  DOWN). docs/PROTOCOL.md has the details.
- Step logic and limits in core (`ob_move`, `ob_add`, `ob_readout`, `OB_*`), host-tested in
  `test_223_onboard`. Keys, saving and lights in fw/src/soul_live.c behind `SOUL_ONBOARD`
  (fw/include/soul_live.h: 1 with SOUL_LIVE_MENU and without SOUL_LEAN; a config.h can set 0).
- 0xB5 LEARN answer byte 7 bit 0 = this build has them (was always 0). app/protocol.mjs
  `learn().onboard`.
- App: app/live.mjs (`CONTROLS`, `ONBOARD`, `planFnControls(defaultFn, layers, onboard)`),
  app/at32layouts.mjs (`FN_LIVE`), app/index.html (picker names, Performance re-read),
  app/fake.mjs (0xB5 byte 7; `fnKey(kc)` presses one on the pretend keyboard; `?pretend=2.12`
  is a keyboard from before them).

### Sizes (linker FLASH / RAM used, before -> after)

| Build | Flash | RAM |
|---|---|---|
| mad68he-limited | 105560 -> 106700 B of 768 KB | 62880 -> 62888 B |
| soul-at32-ml2 | 123700 -> 124812 B of 126 KB (4212 B free) | 96160 -> 96168 B of 98272 |
| soul-at32 (generic) | 87856 -> 87856 B of 86 KB (compiled out, unchanged) | unchanged |
| keychron-q6he-ansi (fullest RAM) | 76628 -> 77740 B of 128 KB | 64704 -> 64720 B of 65520 |

The Keychron builds keep the keys: they cost 16 B of RAM and no buffer (the save writes key
by key), and the fullest Keychron build still has 800 B left over its stack reserve.

### Checked

- `make -C core test`: 0 failed (test_223_onboard: steps, limits, rt_up 0, Rapid Trigger off,
  values past a range, the step count, the readout).
- fw/keyboards/mad68he-limited/tests/check_213_onboard_emu.py on the real MAD68 build in
  Unicorn: default Fn keys, nothing sent to the PC, nothing written for 2 s then one write,
  waits for no key down, Rapid Trigger only where it is on, held repeat up to the ends, the
  number-row readout, refusals (locked, Tournament mode), a profile change saving at once, and
  the values after a power cycle.
- app/tests/onboard_223_ui.cjs (pretend keyboard): picker names, cheat sheet, the Add button,
  Performance after presses on the keyboard, a locked profile refusing, a 2.12 keyboard.
  live_210_ui.cjs, at32_finder_check.mjs, protocol_vs_firmware.mjs (now also checks 0xB5 byte
  7) and check_vendor_emu.py on soul-at32-ml2 still pass. check_210_live_emu.py passes 1-9 and
  stops at 10 (the misclick command in Tournament mode) on this tree with or without this
  change: not from this work.
- Not tried on a real keyboard.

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
