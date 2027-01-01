# Firmware 2.10 and Soul AT32 1.11.0 (Soul HE 2.17.0, 2026-12-20)

Firmware 2.10 is for the MAD68 HE Limited and the other MadLions V1 boards (Soul V1).
Soul AT32 1.11.0 brings the same work to the updater builds (Attack Shark X68 HE and the
other RongYuan boards, MadLions V2). Made by six builders from the research swarm of
2026-12-19 (`research/swarm-2026-12-19/`, write-up:
https://claude.ai/artifact/XjJ2VXJnB9SB3Dsb1JBBef). Each builder's own notes, with every
number, are kept in `docs/changes-2.10/` (w1-fixes, w2-speed, w3, W4, w5, w6).

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). Everything below is checked in the core
tests, the chip emulator and the program's page tests with pretend keyboards. See "Not
proven on hardware" at the end.

Version numbers: MAD68 and Soul V1 report 2.10 (bcdDevice 0x0210); INFO byte 24 = 3
(2.10 or newer; each 2.10 command is still refused on a build without it). The program
is 2.17.0 (2.16.0 is taken by an unmerged draft).

## Live learning on the keyboard (W4)

Lowest point mode already learns every key while you play. 2.10 lets you steer it from
the keyboard with Soul HE closed, and shows what happened on the key lights. Same
learner, no second one (`fw/src/soul_live.c`).

| Key | Code | Default Fn key | What it does |
|---|---|---|---|
| Learn | 0xFA | Fn+L | Tap: Lowest point on / off in this profile. Hold 1 s: lock / unlock what it learned (learning stops, the key points stay). While held, every key shows its step: green loose to red strict, purple firm only, grey off. |
| Looser / Stricter | 0xFD / 0xFC | Fn+[ / Fn+] | Profile trim -4..+4 on top of each key's learned step. Keys 1-9 show it (5 = none). |
| Reset a key | 0xFB | Fn+K | Tap, then press the key to forget (that press is not sent; Esc, a second tap or 5 s cancels). Hold 3 s: every key, saved at once. |
| Noise check | 0xFE | Fn+J | While held: each key's idle noise as a colour, dim / green / yellow / orange / red. |
| Missed it | 0xE1 | Fn+Enter | The last stroke (last 2 s) that looked meant but did not fire gets one step looser (or the firm point a little shallower). Flashes green. Once per stroke. |
| Misclick | 0xF9 | Fn+Backspace | As 2.08 (one step stricter), now flashes the key red. |
| Tournament | 0xF8 | Fn+T | As before. |

- None of these keys sends anything to the PC. Fn+M stays Mac mode; Fn+\, Fn+N, Fn+LGUI,
  the F-row and media keys are unchanged; W A S D stay see-through on Fn.
- **Layer and menu keys never fire early.** A key that is (or sits under) a layer,
  profile, Tournament or menu key skips Lowest point, Intent Trigger and Ultra Click and
  fires at 1.0 mm or deeper. A brush on Fn no longer opens the Fn layer at 0.10 mm.
  Profile keys on the keymap likewise never switch on a shallow brush.
- **Tournament mode** and a **locked** profile freeze learning. In Tournament mode every
  menu key only shows a short red light. Behaviour change: in 2.08 / 2.09 the misclick
  key still worked in Tournament mode.
- **Lights:** red / green 150 ms flash on a key that got stricter / looser (misclick,
  missed it, or the learner's own step change); the strictness map while Learn is held;
  the noise map while Noise check is held; a 700 ms note after each action; the profile
  number for 1 s after a profile switch. Static colours only, nothing painted otherwise.
- **Saving:** the Lowest point save path (3 s still, at most every 2 minutes). Reset-all
  saves at once. Lock and trim are one settings byte, written at once.
- **Learner fixes** (`core/soul_core.c`): the firm (slow press) point is no longer capped
  by the key's own actuation point, so late slow sinks stop firing on a low actuation. A
  new last step **"firm only"** (step 9): the key fires early only past its firm point.
  Reached by the misclick key from step 8, by tightening from step 8, or by trim. Older
  programs read it as step 8's limit ("very strict").
- **Command 0xB5 LEARN:** op 0 read, op 1 set lock + trim for a profile, op 2 missed it.
  Reset stays 0xD1, on / off stays 0xD0.
- **Program:** a "Live learning from the keyboard" card on the Key Print page: Learning
  on / off, Lock what it learned, Looser / Stricter, Forget what it learned, and the
  "Works with Soul HE closed" cheat sheet for this profile's keymap. **Add the
  keyboard-only controls to my Fn layer** writes the missing keys in one go, only onto
  empty Fn keys, says which keys it left alone, and has Undo.
- The MAD68 default Fn layer has the keys. Soul AT32 boards get them on empty Fn keys
  when the key finder builds the keymap (`withLiveFn`, `app/at32layouts.mjs`); boards set
  up before 1.11.0 need the button.
- Deeper strict steps were simulated and not adopted (false fires got worse when tired);
  "firm only" is the only new step. Details in `changes-2.10/W4.md`.

## Speed (W2)

- `layout_task` only calls the keys that have something to do: 6,770 -> 1,020
  instructions per pass at rest (emulator, defaults).
- The Intent speed uses a 32-bit divide: the same result in 33.5 M cases, no 64-bit
  division any more (459,684 instructions in 30 ms with 8 keys moving on 2.09).
- Idle noise is sampled on a quarter of the keys per frame (random quarter, so a wobble
  in step with the scan is still seen); the pending window keeps its 2.09 timing.
  0xD6's deepest movement is exact, peak-to-peak and sd come from a quarter of the
  readings; its window now lasts about 3 minutes.
- Together: scan + layout 52,924 -> 43,160 instructions per frame (-18 %).
- F405 ADC interrupt (MAD68 / V1): the next column is selected before the averaging, and
  the unused DMA half-transfer interrupt is off. About 15 us per frame sooner. Sample and
  settle times unchanged.
- Digital rain uses a xorshift instead of `rand()`: about 6.4 KB of newlib gone from the
  MAD68 image.

## 8000 Hz on the MAD68 HE Limited (W3, opt-in)

- The MAD68's chip has a high-speed USB PHY, and the stock firmware runs on it (read from
  the stock binary). Soul switches it on the same way, only when the new setting
  `usb_speed` is 1. Setting off = the same USB start as 2.09, register write for write.
- **Falls back to full speed (1000 Hz) by itself:** if the PHY gives no clock (same
  start, 10-30 ms), if no PC sets the keyboard up within 3 s, or if anything resets the
  keyboard during a try. After a fall-back every start runs at full speed until the power
  goes off or 8000 Hz is picked again. The firmware never changes the saved setting
  itself. None of these restarts counts as a failed start.
- A watchdog reset or HardFault during a try restarts at full speed instead of going to
  the MadLions updater. Outside a try the rescue rules are as before.
- **Command 0xB7 USB_SPEED:** read the setting, link speed, can-do, fell-back and PHY
  state; set 0 / 1 (the keyboard restarts 250 ms later when needed). MAD68 build only.
- Program: a **Polling rate** row (1000 / 8000 Hz) on the Keyboard page, saying what runs
  now or that the last try fell back.
- Every board: the 8-byte **boot report** when the PC asks for boot protocol (BIOS,
  BitLocker PIN, some KVMs), and **bcdDevice** = the firmware version.
- Soul AT32 RongYuan boards already pick their high-speed port by themselves (1.6).

## Sensor (W5)

- **Noise gate and common shift** on the MAD68 (`MATRIX_NOISE_FLOOR 1`,
  `MATRIX_COMMON_MODE 120`). Found on the way: measuring the shift from the low-edge rest
  dragged every rest down (96 counts in 2 minutes in the emulator); it is now measured
  from each key's idle mean.
- **Rest at the idle mean, gate at mean + 5.5 sigma per key.** Ready about 1.2 s after
  plug-in; before that, the old rest and noise floor. A gate grows at once when the noise
  grows (moving lights). In settings units the lowest useful point drops from 0.10 to
  0.06 mm on a quiet key and 0.14 to 0.10 mm on a noisy one, and the setting is now the
  real depth on every key. No stored bytes.
- **Rapid Trigger noise guard:** a let-go or re-press must also move at least 5 ADC
  counts (more on a noisier key). A key held mid-travel no longer flips on noise or
  tremor (noisy key + tremor: 265 flips/min -> 0 in the core test).
- **Release-rebound guard:** for 8 ms after a key comes back up, a new press needs more
  than 0.3 mm. A first press and a re-press from deeper are never delayed. Fast bounce
  ghosts 6 -> 0 in the emulator. Written from the description of Wooting's "Debounce
  Filter" (no code copied).
- **Check my keys sets lower bottoms too:** for 3 minutes after the check starts, each
  key's bottom is its deepest settled press (60-200 % of its old travel), up or down.
- **Integration fixes:** the mean window also pauses under a hovering finger after a
  Rapid Trigger let-go; a key with no mean yet (first second, held at plug-in) measures
  the common shift from its low-edge rest, so lights that change in the first second can
  no longer cause phantom holds (found on the pretend X68 HE).

## Fixes (W1)

- **No chatter at the actuation point:** with Rapid Trigger on (not Continuous) a finger
  resting on the point gave press / reset / press (999 presses in 0.5 s in the emulator).
  The reset point now has the plain key's small margin (at most 0.09 mm).
- **"W keeps walking" in Lowest point mode:** a light 0.2-0.3 mm hold could not rise the
  hold guard's 0.25 mm. With Rapid Trigger on, a press now lets go once the key is back
  over the lowest point.
- **Key held through a USB bus reset** is sent again in the first report.
- **Key scan restarts itself** (MAD68 / V1): an ADC overrun or DMA error, or 20 ms with no
  frame, restarts it; 40 ms with nothing lets go of every key once. STATS out[20..21]
  counts the restarts.
- **Flash clean-up never mid-game:** the wait for idle starts at half the log; a pending
  clean-up runs at plug-in; a full log while you play keeps writes in RAM until 30 s idle
  or USB suspend (a power cut loses those writes together, the flash keeps the state
  before them); the automatic Lowest point save writes at most 4 keys per scan.
- Column catch-up after a stall no longer trips the bump guard; Mac mode switched with
  Alt / GUI held no longer leaves a modifier stuck.
- **Rest tracking pauses** while a key is in a press (at most 25 s after its last press).
- **Key finder commit** (Soul AT32): the settings are cleaned up at once, so the reset to
  defaults is not lost in the restart that follows.
- Settings v5: defaults written in one go, and a repair of bad learn / trim / Tournament /
  USB speed bytes.

## Tools (W6, W2)

- **STATS 0xB3** (read only): main-loop passes per second, full scans per second, columns
  per pass, host wait (average, most, missed polls), scan-to-report time, high-speed
  link, scan restarts. Program: the **USB link** card ("Your keyboard is answering every
  poll" or "try a port on the back of the PC, not a hub").
- **Event log 0xB4** (256 events on MAD68 / V1, 64 on the Soul AT32 updater builds): every
  stroke that ends, with why (fired clean, misclick, meant, dropped, brush, rest wobble,
  held back, neighbour), depths, speed, times and what the learner changed. **0xB6**: a
  travel trace of each early fire (8 slots). Program: the **What fired and why** card with
  a session scorecard and "That was a misclick" / "That was meant".
- **LEARN 0xB5** and **USB_SPEED 0xB7**: see above.
- **Tournament mode per profile:** 0xD5 sub-op 2 read, 3 set (one bit per profile). A
  marked profile turns Tournament mode on while it is active. Program: "Tournament mode
  in this profile" under the Tournament switch.
- **A profile switch from the program waits until every key is up** (0xB0, at most 2 s).
- **Settings v5:** learn / trim per profile, Tournament profiles, USB speed, reserved.
- Desktop program: the game watcher polls every 100 ms and only switches after a game has
  been in front for 1.5 s; a **Windows check** card (Filter Keys, extra keyboard filter
  drivers, a hub in between; only Filter Keys has a one-click fix, with Undo).

## What each build has

| | MAD68 HE Limited 2.10 | Soul V1 2.10 (other MadLions V1) | Soul AT32 1.11.0 updater builds (RongYuan incl. Attack Shark X68 HE; MadLions V2) | Soul AT32 1.11.0 generic (recovery-mode installs) |
|---|---|---|---|---|
| Live learning + Fn keys, 0xB5 | yes | yes | yes | no |
| Learner fixes, firm only | yes | yes | yes | yes |
| Speed: layout gate | yes | yes | yes | no (every key, as 2.09) |
| Speed: ADC interrupt | yes | yes | n/a | n/a |
| 8000 Hz (0xB7) | yes, opt-in | no | port picked by itself (RongYuan, 1.6) | port picked by itself |
| Boot report | yes | yes | yes | no |
| Mean rest, gate, RT guard, bottom capture | yes | no | yes | no |
| Release-rebound guard | yes | yes | yes | no |
| Chatter, shallow hold, USB re-send | yes | yes | yes | yes |
| Flash clean-up never mid-game (RAM wait, spread save) | yes | yes | yes | half-log and plug-in clean-up only |
| Rest pause, Mac mode fix | yes | yes | yes | no |
| Scan self-restart | yes | yes | n/a | n/a |
| STATS 0xB3 | yes | yes | yes | no |
| Event log 0xB4 / 0xB6 | 256 | 256 | 64 | no |
| Tournament per profile, 0xB0 waits | yes | yes | yes | no |

Keychron HE builds from this source: no event log (64 KB RAM); the Keychron Q6 HE JIS
also has no rebound guard (RAM). The bundled Keychron, NuPhy and Wooting files are not
rebuilt in this release.

Flash / RAM: each builder's numbers are in its notes. The generic Soul AT32 build was already 168 B over its 86 KB
before 2.10; it fits now by building its cold files (key finder, chip set-up) for size,
keeping the old layout loop and leaving out the items marked "no" above.

## Not proven on hardware

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). These 2.10 points were not proven on hardware. In particular:

- **8000 Hz:** the emulator has no PHY. It proves the register writes match stock and
  that the fall-back logic works, not that the link comes up. TinyUSB has never run on
  this PHY. A few register values are copied from stock without knowing what they mean.
- **Fall-back** relies on the RAM words surviving the MadLions bootloader (seen on the
  MAD60) and on a dead PHY showing as a stuck core reset.
- **Sensor:** the MAD68's real noise per key (only the MAD60 was measured), whether keys
  go still within 1.2 s of plug-in, the real top-out rebound of its switches, finger
  tremor, its travel spans (the 60 % bound in Check my keys).
- **ADC restart:** checked against the HAL source and the emulator only.
- **Live learning lights:** colours and timings are emulator-checked only; the map colour
  bands are a first guess.
- **Speed:** instruction counts are exact, times are not. STATS is the way to read them
  on the board.
- **Flash:** settings kept in RAM while playing are lost by a power cut before the next
  idle 30 s.
- **Windows check and the 100 ms watcher:** tested against sample outputs only.

Owner test plan for 8000 Hz: pick 8000 Hz; the row should say "Running at 8000 Hz now"
(USB Device Tree Viewer: High-Speed, bInterval 1); try a front port or a hub, it should
fall back or run at 1000 Hz and say so; if stuck, unplug and plug in again.

## Checks

- Core (`core/test_soul.c`): test_210_reset_chatter, test_210_shallow_hold_lets_go,
  test_210_speed_scale, test_210_noise_sampled, test_210_firm_only, test_210_trim,
  test_210_missed, test_210_soak, test_210_rebound, test_210_rt_guard,
  test_210_outcomes; updated test_lowest_effective, test_lowest_slow_sinks,
  test_208_mark_misclick.
- Emulator (MAD68 build): check_210_fixes, check_210_speed, check_210_usb (13 parts),
  check_210_live (12 sections), check_210_sensor (6), check_210_events,
  check_210_tournprofile; deliberate changes in check_207_store 5, check_207_tournament,
  check_208_keys 32 and 37.
- Soul AT32: sa_holds (lit variant built as the updater build), kp_emu,
  at32_finder_check (live keys on every shape), the RongYuan and MadLions V2 emulators.
- Program: polling_check, usbspeed_ui, live_210_ui, tools_210_ui, features_208_ui,
  protocol_vs_firmware (0xB3, 0xB5, 0xB7, 2.10 block), at32_ui, casefree_ui,
  chipid_check, probe_check, probe_ui. Desktop: watcher_check, wincheck_check.
- Simulators: `changes-2.10/w5-sim/mean_rest.c`, misclicks-new-sim (deeper steps).
