# Soul HE 2.25 (2026-12-22)

## 2.25.1: the program finds keyboards again

2.24.0 and 2.25.0 were packed without `app/stockcfg/` (`desktop/build-web.sh` copied only the
modules in `app/` and `app/probe/`), so the page's module script never started: "Looking for
keyboards…" for good, on every keyboard. The page tests run from `app/`, so they passed.

- `build-web.sh` copies every module folder, then runs `desktop/tests/web_files_check.mjs`,
  which follows the imports from `index.html` and stops the build if a file is missing.
- `desktop/tests/tray_electron_check.js` also checks that the page started and looked for
  keyboards, and runs on the packed program with `APP=dist/win-unpacked/resources/app.asar`.
  Run it that way before every release. It fails on 2.25.0 and passes on 2.25.1.

The firmware files are the same as in 2.25.0.

Program 2.25.0 (2.23.0 was skipped: 2.24.0 came out first), firmware 2.13 for the MAD68 HE Limited (INFO byte 24 = 6), Soul AT32 1.15.0
for the other AT32 boards. Research and audits: those round 6 notes are not in this repository.

## Firmware bugs fixed

- **One press typed several times, or a resting key kept typing.** With Intent Trigger or
  Ultra Click on and the actuation point set shallower than (nearer the top than) the intent point, letting go was judged
  from the intent point, so the key pressed again at once. With Rapid Trigger one slow press
  sent 4 to 9 presses in the tests; without it, actuation at the minimum (4) sent a press every
  8 ms while the finger rested. Normal settings behave exactly as before (random movements give
  byte-identical results).
- **Key Print learned a hovering finger as the key's rest level**, and counted one change of
  direction again for every re-tap on the same side (draft PR #10, included here).
- Proof Recorder: a re-press counts only after a real re-press; long holds stop at 1 s; a mark
  waits for a key still in its stroke.
- "Missed it" works outside Lowest point mode; copying or resetting a profile carries the Echo
  Guard and depth floor switches; a profile taken out of use is reset; a profile change that is
  waiting is dropped when you press another profile key.
- Settings still waiting to be written are written before a restart.
- Grave Escape and Repeat let go of the key they pressed.
- Soul AT32: two unchecked lengths in the key finder's wiring code (counter boards) could
  overrun the stack.

Which files have these fixes: MAD68 HE Limited and the four main Soul AT32 files. The other
bundled files (Keychron, NuPhy, Soul V1, Wooting, W669, Luminkey, CH32V, HPM, M480) are as in
2.24.0. Their sources build with this release's code again: the head start is AT32F405 only
(`SA_HW_TIMED`), and W669 leaves out the new Fn keys (no room). Not built here for want of their
SDKs or compilers: M480 and N32G (the shared code compiles), CH32V, CH58x and HPM.

## The USB link card on AT32 keyboards

It showed 1000 Hz and a wait that wasn't there. The firmware now reports the USB speed it
really has and times the wait inside the USB interrupt (STATS bytes [22] and [23],
docs/PROTOCOL.md). With older AT32 firmware the program hides the verdict.

## Faster scanning

Measured by running the real firmware images in an emulator, at an estimated 1.25 clock cycles
per instruction. Settle time (at least 20 us) and sample time are unchanged.

| MAD Light 60 HE | Before (1.14.0) | 2.25 (1.15.0) | Range (1.4 to 1.0 cycles) |
|---|---|---|---|
| One pass over all keys | 768 us | 419 us | 458 to 356 us |
| Passes a second | 1,301 | 2,389 | 2,185 to 2,810 |
| Key readings a second (61 keys) | 79,400 | 145,700 | 133,300 to 171,400 |

- Only the keys the board has are worked on, the ADC is read with direct register writes, and
  the firmware works on the keys just read while the next group settles (`SA_SETTLE_WORK`,
  this build only).
- MAD68 HE Limited: 624 to 611 us a pass.
- "128K scan rate" on MadLions' page is read here as key readings a second; that is a guess, no
  published test says how they count it.
- Same key reports as before in a 6,000-pass comparison. Lights running at the same time were
  not part of the measurement.

## Actuation and Rapid Trigger from the keyboard

Round 6 gap #4 (SYNTHESIS-A.md section 3; those notes are not in this repository): change when your keys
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
  build (24 B of flash free) has none of it (nor live learning: it refuses 0xB5), and a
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
SYNTHESIS-A.md section 3 (those notes are not in this repository).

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
  before 2.25 leave the key alone. When a program without Lock comes to the front, or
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

## Back up everything, copy a profile, and two jobs on one key (program only)

Round 6 gaps 3 and 5 (SYNTHESIS-A section 3; those notes are not in this repository). No firmware
change: everything uses commands every Soul build already answers.

### Back up and share (Settings)

Before, "Save as a file" said "everything on this profile" but kept only the key settings,
SOCD, Quick Stop, Multi-tap and full press. Tap-hold, toggle, tap dance, macros, gamepad and
lighting were silently left out.

The card is now **Back up and share**: one line, then

- **Back up the whole keyboard**: every profile plus what all profiles share (lighting:
  effect, colour, per-key colours, Caps Lock and layer light colours, lights-off time; the
  Tournament mode switch; the keyboard options such as Windows key lock and Mac mode).
- **Save profile N**: one profile, everything the keyboard keeps for it.
- **Load a file…**: a profile file goes onto the profile shown; a whole-keyboard file onto
  every profile. A preview lists what will change (grouped by profile), then one button;
  **Undo** puts it all back.
- **Copy profile N onto profile M**: the same preview, button and Undo.
- The share code moved into a fold ("Send a friend a short code"). It is unchanged (format
  1 content, short on purpose) and the fold says what it doesn't carry.

What a profile holds in the file (format 2, `"soulhe": 2`): actuation and Rapid Trigger, Soul
key settings, every layer of the keymap, all 32 advanced key slots exactly as the keyboard
stores them (SOCD pairs, full press, tap-hold, toggle, macro keys, tap dance), the 128 macro
steps, Quick Stop, Multi-tap, Lowest point mode, neighbour guard, Echo Guard, depth floor,
live-learning lock and trim, Tournament mode for that profile (2.10), gamepad buttons and
options, tick rate. Never in a file: calibration (it belongs to one keyboard's switches) and
the polling rate (a restore keeps the keyboard's own, so it never drops off USB mid-way).

Restore order per profile: actuation, Soul keys, keymap; advanced key slots that change are
cleared first, then the macro steps, then the new advanced keys (a macro key never points at
steps that are not there yet); then game keys and the per-profile switches. Only what
differs is written.

Refused in plain words, nothing written: another key count, another key order (as before),
more profiles than the keyboard has, layers it doesn't have (unless they are empty), more
than 32 advanced keys or 128 macro steps, a file from a newer program, damaged data.

Older files (format 1, 2.08 to 2.22) still load as before; the preview says tap-hold,
toggle, macros and lighting on the keyboard stay as they are.

### Two jobs on one key (Keymap & lights > Keymap)

The note sending people to hmkconf is gone. A new card under the key picker:

- Pick one key (and the layer above), **Set up <key>**, then **Tap / hold** (tap sends, hold
  sends, hold time 100 to 1000 ms, default 200, "another key pressed while it is down counts
  as hold") or **Toggle** (a tap keeps the key down until the next tap; held longer than the
  hold time it is a normal key). **Save to the keyboard**.
- The list shows every tap-hold and toggle on the profile with **Change** and **Remove**,
  and names macros or tap dance set in another app (left as they are).
- A key in a SOCD pair or with a full press is refused with the same words as the full
  press card; W A S D get a warning that the tap would only go out on release.
- Both stay on in Tournament mode (one key per press; checked in the emulator, below).
- The SOCD and full press messages that said "set in hmkconf" now say which feature the key
  already has and where to remove it.

Bytes: libhmk SET_ADVANCED_KEYS 133, 12 per slot: `[layer, key, 3, tap, hold, term u16 LE,
hold-on-other-key]` and `[layer, key, 4, keycode, term u16 LE]` (fw/include/common.h).

### Switch picker (gap 6)

Not done: lowest priority, and it needs travel values from maker data sheets with links,
which this round did not collect.

### For the code

- `app/protocol.mjs`: DUPLICATE_PROFILE 12, tick rate 134/135, gamepad 136-139, macros
  140/141, lighting 0xE2/0xE3 (key colours), 0xE7/0xE8 (Caps), 0xEB/0xEC (layer), 0xEF/0xF0
  (idle); `encodeTapHold`, `encodeToggle`, `decodeAk`.
- `app/share.mjs`: `collect`, `collectKeyboard`, `normalise`, `toJson` / `fromJson` (format
  1 and 2), `fitProblem`, `describeChanges`, `describeKeyboard`, `applyProfile`,
  `applyKeyboard`; the card.
- `app/keyjobs.mjs` (new): the card; `slotFor`, `jobsOf`.
- `app/index.html`: the two cards' places, `paintHooks`, ctx `numProfiles` and
  `afterRestore` (lighting sliders and Tournament state after a restore).
- `app/fake.mjs`: the pretend keyboard keeps SOCD pairs as Null Binds in the advanced key
  slots, as the firmware does (so SOCD on a tap-hold key is refused, IN_OTHER_AK), checks
  advanced keys like the firmware, and answers macros, tick rate, gamepad, profile copy and
  the lighting extras.

### Checked

- `app/tests/backup_check.mjs` (new, node): 59 ok. Round trip of a profile with tap-hold,
  toggle, macro key and steps, SOCD, full press, gamepad, tick rate and the per-profile
  switches; Undo; copy; whole keyboard with lighting, options (polling rate kept) and
  Tournament switch, and its Undo; format 1 file; share code; every refusal.
- `app/tests/backup_ui.cjs` (new, pretend keyboard): tap-hold and toggle add, change,
  remove, refusals, W A S D warning, Tournament mode; whole backup file contents; profile
  file; copy with preview and Undo; restore with preview and Undo; refused files; format 1
  file.
- `app/tests/protocol_vs_firmware.mjs` against the MAD68 build in the emulator: 105 ok,
  with a new block (tap-hold / toggle bytes read back, SOCD on a tap-hold key refused, bad
  layer refused, macros, tick rate, gamepad, duplicate and reset profile).
- `fw/keyboards/mad68he-limited/tests/check_223_keyjobs_emu.py` (new, real MAD68 build):
  the app's tap-hold on Caps and toggle on E with Tournament mode on: tap / hold / toggle /
  plain-key behaviour, nothing else sent.
- Page tests still passing: features_208_ui (updated: share code in a fold, format 2),
  kb_identity_ui, game_keys_ui, auto_optimise_ui, friendly_ui, at32_ui, tools_210_ui,
  live_210_ui, settingscost_ui, shotdrill_ui, strafe_ui, ghostcheck_ui, at32_map_ui,
  at32_lights_ui, at32_wire_ui, install_ui, at32_chip_lights_ui. soul_update_ui fails the
  same way without these changes (a file path missing in this tree).
- Not run on Windows or a real keyboard.
