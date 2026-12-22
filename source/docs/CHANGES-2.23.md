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
