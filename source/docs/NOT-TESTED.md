# What has not been tested

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE and the
Attack Shark X68 HE (case opened once). Every other keyboard in the list is untried. What changed and how it was checked: `CHANGES-3.0.md`, `CHANGES-3.2.0.md`, `CHANGES-3.3.md`, `CHANGES-4.0.md`, `CHANGES-4.1.md`. The rest of
this page is about the first keyboard, the MAD68 HE Limited: what was checked and what was not.

## 3.2.0: only pretend keyboards

What 3.2.0 changed in the program (`CHANGES-3.2.0.md`) was checked with pretend keyboards and pretend chips, in a browser
and in Electron on Linux. Nobody has done these for real:

| What | Why it's unknown | If it's wrong |
|---|---|---|
| Two keyboards plugged in while one is written | The pretend ones come and go in a fixed way; a real hub can be slower or list them in another order | The program stops and asks you to unplug the other one, also when it didn't have to |
| Finishing a write that was cut off, per maker | The cut is made up, block by block | The keyboard stays in its update mode. The maker's own updater can finish it too, where there is one |
| Closing, quitting and signing out of Windows during a write | The question was checked in Electron on Linux, not on Windows | Windows could end the program in the middle of a write. Don't sign out while a bar is moving |
| The driver button for one chip | The installer was a stand-in | The driver isn't there: plug in again, press it again, or see `desktop/drivers/README.txt` |
| Letters from the PC's own layout | Made-up layouts in Chrome | Wrong letters on the picture. The keys themselves are not touched |
| The Blind test | Made-up players only | See the end of `BLIND-TEST.md` |

## 4.0 and 4.1: not confirmed on a real keyboard

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE and the
Attack Shark X68 HE (case opened once). What 4.0 and 4.1 changed (`CHANGES-4.0.md`, `CHANGES-4.1.md`) was
measured with made-up players or a made-up finger on a PC, and with the firmware files in an emulator.
Nobody has confirmed those numbers on a named real keyboard.

| What | Why it's unknown | If it's wrong |
|---|---|---|
| Let every key adjust itself, and the new Lowest point learner | Made-up players only. No named real board has reported those numbers | A key could step too low and misclick, or stay more careful than it needs to |
| Always reading numbers in 4.0 | PC model of a finger. Always reading as a player test is still unconfirmed, even on the three real boards | Keys could feel later, or a brush could press |
| Rapid Trigger + gains | None of those milliseconds come from a real keyboard. One try of 4.0 on a real keyboard showed, on one key, "This key's floor gives too little for the pressure part." The pack does not name that keyboard. 4.1 itself has not run on a real keyboard | A held key could let go late, or the pressure part could stay off on a floor that gives little |
| MCHOSE Ace 68 Turbo 8K | Beta, checked in an emulator only. It has never run on a real one | The install or the way back could fail. The whole chip is saved first |

## Checked

- **Board wiring:** read out of your own stock firmware file (v1.01, sha256 ffb37b3d...).
  That covers the 15 column pins, the 5 sensor rows in the order the stock firmware's ADC
  reads them, the 68 lights on PC9, the lighting map and the Vial layout. Three
  independent tables in the stock file (keymap, lighting, layout) were checked against
  each other.
- **Firmware file:** it passes the same checks the updater relies on: IDs 373B:105C /
  2027, length, checksum, and a stack and start address inside the image at 0x08020000.
- **Emulator** (the real firmware file, run on a model of the chip):
  - `check_mad68_emu.py`: boot, clock setup, rescue rules (crash, two failed starts,
    watchdog), flash guard (only the settings block is ever written; the bootloader block
    never), all 52 lighting effects, Caps Lock and layer lights, and Esc-at-plug-in rescue.
  - `check_soul_emu.py`: Intent Trigger, Ultra Click, the bump guard, dead zones, Key Print
    recording, suggestions and applying them, SOCD advice to Null Bind, holding A then
    flicking D, factory reset, and the out-of-box Rapid Trigger + Intent Trigger keys (a
    fast press fires shallow, a slow rise lets go, a slow push presses again, a slow sink
    from the top waits for the firm point), and Auto optimise's apply (dead zones and
    Ultra Click written only when asked).
- **The Windows program's installer** (`app/flasher.mjs`): same packets as
  `tools/fwtool68.py` byte for byte, wrong or damaged files refused, and the whole page
  flow (stock keyboard -> updater -> Soul) against pretend USB devices. Soul has run on
  the three real keyboards named above. The stock download from MadLions could not be tried
  from here.
- **Firmware 2.07** (`docs/CHANGES-2.07.md`): `check_207_keys_emu.py` (SOCD tie, profile
  switch with keys held, Full press taps and slams, Quick Stop / Multi-tap with the WASD
  swap, duplicate / reset profile), `check_207_matrix_emu.py` (smoothing, rest drift,
  bottom-out saving), `check_207_store_emu.py` (power cut while saving or migrating, the
  clean-up and the watchdog, value clamps).
- **Tournament mode is gone** (firmware source after 2.13, Soul HE 2.26.0):
  `check_226_no_tournament_emu.py` (settings that had it on start with SOCD working and
  everything else kept, 0xD5 answers off, its old key does nothing), and the program
  switching it off on a keyboard with older firmware (`app/tests/tournoff_ui.cjs` on the
  pretend keyboard, `protocol_vs_firmware.mjs` on the 2.13 build in the emulator).
- **Core logic tests** (`make -C core test`): 20,224 checks (2.07), including deliberately broken
  copies to prove the tests catch faults.
- **Control app:** driven in a real browser against the pretend keyboard, and its
  protocol code was run against the real firmware file in the emulator.

The emulator check found two real bugs before any flash. The build left the interrupt
table pointing at the bootloader's, and Esc rescue used a fixed sensor level measured on
the MAD60. Both are fixed.

## Not checked, and what could go wrong

| What | Why it's unknown | If it's wrong |
|---|---|---|
| Sensor levels on the MAD68 | Calibration starts from MAD60 numbers | Keys feel off until **Recalibrate** is pressed; the firmware also learns each key's bottom as you use it |
| Flash size | The chip reports 512 KB, but settings live at the 1 MB mark (it worked on the MAD60 HE V1, which uses the same chip) | Settings can't be saved, and the board goes to the updater at start. Flash stock back |
| Switch travel | The app assumes 4.0 mm | The mm numbers shown in the app are off by the same ratio; Ultra Click's 0.10 mm becomes, say, 0.09 mm |
| Intent Trigger / Ultra Click numbers | My own starting values, the same idea as Soul Mouse | Tune them in the app, or let Key Print suggest them |
| Reading the stock MadLions settings | Packet layouts from OpenMAD (checked by its users on a real 105C, protocol version 9); tested here only against a pretend stock keyboard | If the stock firmware answers differently the program says it couldn't read them (or the numbers look wrong and it refuses); install still works and you set things by hand. It never writes to the stock firmware |
| Auto optimise's dead zones | The top zone is the resting wobble Key Print measured plus 1 unit; the bottom zone (2 to 6 units) only where you pressed to the floor. First guesses, never tried by a player | Undo puts the keys back; or change the zones by hand in Key settings |
| Bump guard (5 keys, 40 ms) | A first guess | Raise or lower it if it trips while you play (the Live tab counts trips) |
| hub.f.gg taking the file | The file is built exactly like the stock one, but the page itself wasn't run | Use `tools/fwtool68.py flash` instead |
| `fwtool68.py` on the 2027 bootloader | Written for the MAD60 HE's updater (same MadLions family); its self-test passes | Use hub.f.gg |
| Auto-build on any real keyboard | Only one real MadLions V1 stock file was available (the 105C). Built from it, the Soul V1 file behaves exactly like the hand-made Soul 68 HE in every emulator check; a made-up 66-key board (columns reversed, rows swapped) reads every key from the right pins in the emulator. Other boards' stock files may hold their tables in a shape the reader doesn't expect | The program refuses (it says which table it couldn't find or which two disagree) and nothing is installed. If it installs and a key is wrong, the key test shows it and one button puts the stock file back; holding Esc at plug-in also opens the updater |
| WS2812 lights on PC9 on every V1 board | True for the 105C and the MAD60 HE V1; assumed for the rest | Lights stay dark; keys are not affected |
| Lowest point mode's numbers on a real hand | The learner is checked on the PC (brushes stop firing after 2-3, real presses keep firing at the lowest point, fast shallow taps are never called misclicks, sensor noise is learned as rest) and in the chip emulator. The steps (speed limit +25% per misclick, -1 per 32 clean presses, firm point +4) are my estimates | If it feels too strict or too loose, tell me which and the step sizes change; Reset puts a key back to its start |
| Saving the learned values | Written only after 3 s with no key moving, at most every 2 minutes. When the settings log fills (rare), the keyboard clears a 128 KB flash block, which pauses it for about a second | Happens only while your keys are still |
| Quick Stop timing in games | 40 ms tap by default, adjustable 10-150 ms. Games stop you at different speeds | Change the tap length; Counter-Strike 2 kicks for it on official servers |
| Multi-tap in games | 15 ms between presses by default. A game that reads keys once per frame can merge presses closer than a frame | Raise the time between to 20-30 ms |
| The 2.07 Lowest point learner on a real hand | Checked with made-up presses on the PC: brushes are caught after two, real presses keep firing at the lowest point. Two misclicks in 20 presses are needed before a key tightens, so it reacts more slowly than 2.06 did | If a key still misclicks, use "Show what each key learned" and press Reset on it, or set that key by hand |
| Sensor smoothing and rest tracking numbers (2.07) | Tuned on the emulator's made-up sensor noise | Keys could feel a touch slower or noisier than expected; tell me what you see in the Live tab |
| Bottom-out saving (2.07) | Saved after 30 s with no key moving, at most every 5 minutes | If a key's bottom is learned wrong, **Recalibrate** puts it back |
| Neighbour guard (2.08) | Rules tuned on made-up strokes (3x faster and 3x deeper than the key) | A real roll could still fire a neighbour, or a quick chord could fire at the firm point instead of early; turn it off per profile on the Key Print page |
| Hold guard (2.09) | Made-up finger movement: a 0.1 mm float, quick 0.05 mm eases, a spring let-go of 15-30 units/ms | A real finger may float further than 0.25 mm while holding (then it still lets go), or a real let-go may be slower than 0.09 mm/ms at first (then it waits up to 0.25 mm of rise) |
| Speed ladder and confirmation times (2.08) | Simulator only. A fast press waits about 1 ms longer than in 2.07 | If keys feel late, use Show what each key learned and Reset; tell me |
| Column-by-column scanning and reports that never wait (2.08) | Emulator only; ADC timing on the real chip not measured | Keys could read a frame late or noisy; the Live tab shows it |
| Game watcher (2.13.0) | PowerShell foreground-window query never run on Windows | It simply doesn't switch; it is off until you turn it on |
| Change by pressing, the macro recorder and the SOCD try-out (3.0) | Pretend keyboard in Chrome; the firmware side in PC tests and, for the commands, the emulator | A key pressed could be missed or picked twice; click it on the picture instead |
| Program names of the games added in 3.0 | From Discord's list, not seen on a PC | The keyboard doesn't switch for that game; add its .exe by hand |
| 8 kHz polling | This build is the tested unmad setup: full-speed USB at 1 kHz | Nothing breaks; it just isn't 8 kHz yet |
| Soul-AT32-RY's USB port pick (high-speed RongYuan boards: FUN60 Ultra, M1 V5) | Emulator and PC tests only: the pin guess, the 2 s swap, the swap through the failed-start registers across RongYuan's bootloader, 8 kHz on the high-speed core. Never run on a RongYuan board on either port | Worst case the board swaps for good and, with a PC there, goes back to RongYuan's updater after about 3.5 minutes; flash the stock file or Soul again from there |
| The pin guess's thresholds | The PC's 15 kOhm pull-downs against the chip's weak pull-ups (30-50 kOhm) read as low on paper, not measured | A wrong first guess only costs a 2 s swap; "no PC seen" means a dead-USB board keeps swapping instead of going to the updater |
| Soul AT32 lights on the MAD Light 60 HE (AW20216S on SPI3, 1.12.0) | PC tests with a pretend chip, and the real firmware in an emulator that checks every message. Pins, registers and start-up values are read from the stock firmware. Never run on a real keyboard; the MAD60 HE V2's pins are assumed the same | Lights could stay dark, or a wrong light under a key. LED current could add noise to the key readings. Turn the lights off for good on the Home page turns it all off |
| Soul AT32 lighting (RongYuan and MadLions V2 builds, PA10) | PC tests with a pretend LED chain, and the firmware in an emulator that hands each DMA frame over at once. The SPI2 bit timing (296 ns / 593 ns high at 6.75 MHz from the internal 8 MHz oscillator) is worked out, not measured; the LED power pin and data pin of each real board are not known | LEDs could show wrong colours or flicker (the 1-bit is close to the WS2812's 580 ns minimum if the oscillator runs slow), or stay dark. LED current could also add noise to the key readings. Forget the light block (SCAN 19) to turn it all off |

## Names

"Intent Trigger" and "Ultra Click" are the names you chose for Soul Mouse, after
Finalmouse's public descriptions. Finalmouse says its version is patented, and Tekkusai
says KeystrokeDNA is patent pending. None of their code was used, and how theirs works
isn't published. Before selling anything with these features, rename them and get advice
on the patents.
