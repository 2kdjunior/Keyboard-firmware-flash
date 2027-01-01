# Soul HE: the source

The Soul firmware for Hall effect keyboards, and the Soul HE program that puts it on and sets it up.
It started on the MadLions MAD68 HE Limited (USB 373B:105C, updater 373B:2027). It has run on three
real keyboards (MAD68 HE Limited, MAD Light 60 HE, Attack Shark X68 HE). Everything else is checked
in emulators and with pretend keyboards only: read `docs/NOT-TESTED.md`.

| | |
|---|---|
| `../firmware/` | the Soul 68 HE file for the MadLions web updater |
| `docs/CHANGES-4.1.md` | **what 4.1.0 changed**: the pressure part of Rapid Trigger + also works on a key whose floor gives little, for a smaller gain; what the program says about it, the limits, the protocol, what was checked on the PC, what is unproven |
| `docs/CHANGES-4.0.md` | **what 4.0.0 changed**: every switched-on setting adjusts itself while you play, the new Lowest point learner, always reading that learns each key, Rapid Trigger +, the setup file; numbers, what got worse, what is unproven |
| `docs/CHANGES-3.2.0.md` | **what 3.2.0 changed**: the repairs after an outside check of 3.1.1, one line each with its test |
| `docs/BLIND-TEST.md` | the Blind test: how it works, how sure it is, what it can't find |
| `docs/RAPID-TRIGGER-PLUS.md` | Rapid Trigger + (4.0, and 4.1 for stiff floors): a held key lets go when the finger eases off, before the key rises. What it is, how to use it, a floor that gives little, what is proven and what is not, the protocol |
| `docs/CHANGES-3.3.md` | **what 3.3.0 changed**: less delay (the key filter, early presses, always reading on nearly every keyboard, 8000 Hz in one press), the audit's firmware faults; before and after, and what is unproven |
| `docs/ALWAYS-READING.md` | which keyboards have always reading, which don't, and why |
| `docs/CHANGES-3.1.1.md` | keys that read as held after a start: the cause, the fix, the checks |
| `docs/CHANGES-3.1.md` | what 3.1 changed: one key on every profile, controller mode, the desk check |
| `docs/CHANGES-3.0.md` | **what 3.0 changed**: the wizard, learning a maker's updater, one Soul per chip, faster scans, the new layout |
| `docs/ANY-CHIP.md` | one Soul image per chip, put at any start address; the USB probe |
| `docs/SPEED-3.0-other-chips.md` | scan speed on every chip except the AT32, before and after |
| `docs/UI-3.0.md` | the 3.0 layout and where everything went |
| `docs/CHANGES-2.08.md` | what firmware 2.08 / Soul HE 2.13.0 changed (neighbour guard, new learner, faster scanning, new look) |
| `docs/CHANGES-2.09.md` | what firmware 2.09 / Soul HE 2.13.1 changed (hold guard: a held key no longer lets go on a small wobble) |
| `docs/CHANGES-2.10.md` | what firmware 2.10 / Soul AT32 1.11.0 / Soul HE 2.17.0 changed (live learning from Fn keys, 8000 Hz opt-in, per-key noise gate, event log, fixes) |
| `docs/CHANGES-2.14.md` | what Soul HE 2.14.0 added: Wooting 80HE, NuPhy Air75 HE, 35 Keychron/Lemokey boards, 33 more MadLions boards, RongYuan update files, universal key finder |
| `docs/CHANGES-2.15.md` | what Soul HE 2.15 added: get any keyboard's firmware file, Soul AT32 1.6-1.10.1, Wooting 80HE USB fixes |
| `docs/CHANGES-2.16.md` | what Soul HE 2.16.0 added: Wooting 60HE+ and AULA MINI 60 HE PRO (beta), new research ports (WCH CH32V, HPMicro, Nuvoton), every brand's card brought up to date |
| `docs/CHANGES-2.26.md` | what Soul HE 2.26.0 removed: Tournament mode (program and firmware source), and what happens to keyboards that had it on |
| `docs/CHANGES-2.29.md` | what Soul HE 2.29.0 added: loading and updating the self-built Soul Instant 68 (four processors, one cable) |
| `docs/CHANGES-2.07.md` | what firmware 2.07 fixed and added |
| `app/` | the control pages. Owners use the Windows program (`desktop/`). On a PC with Chrome or Edge, `run.bat` (or `python3 run.py`) still opens the same pages |
| `docs/FLASHING.md` | how to put it on, and how to go back to stock |
| `docs/WOOTING.md` | Wooting 80HE and 60HE+ through Wooting's own bootloader (beta), which models are not offered and why, the way back (Wootility) |
| `docs/NOT-TESTED.md` | what was checked and what was not |
| `docs/PROTOCOL.md` | the raw HID commands the app uses |
| `docs/CH32V.md` | Soul on WCH CH32V30x (RISC-V) keyboards: builds, install route, image layout (untested on hardware) |
| `docs/HPM.md` | research: HPMicro HPM5300 keyboards (MelGeek), Soul HPM build and the chip's ROM recovery route; untested on hardware |
| `docs/INSTANT-68.md` | the self-built Soul Instant 68: first load, updates, the Processors card, bundling a new build (untested on hardware) |
| `docs/WCH-ISP.md` | the WCH chip loader (CH32V30x and friends): open the case once, the maker's whole-chip file first; research |
| `docs/SPARKLINK.md` | SparkLink boards: Soul HPM through SparkLink's own loader on the Everglide AE64 Pro / SU75 Pro V1 (beta, case shut); the V1 loader's wire (not offered) |
| `docs/NUVOTON.md` | Nuvoton M484 keyboards (Witmod boards: IROK ND75 HE and others): Soul M480 build, ISP loader; research |
| `docs/SONIX.md` | Sonix SN34F280 keyboards (AULA MINI 60 HE and others): Soul features on the stock firmware, case shut (beta for the MINI 60 HE PRO V1.53 and MINI 60 HE MAX V1.52) |
| `docs/STOCK-SETTINGS.md` | settings for your keyboard with no flashing: actuation, Rapid Trigger, Snap Tap, polling on RongYuan and AULA MINI 60 HE PRO stock firmware (beta, untested on hardware) |
| `docs/W669.md` | Witmod W669 keyboards (AULA WIN 60/68 HE standard, KP-TE153, Redragon K673 HE and others): Soul AT32 through Witmod's own update mode, case shut, the maker's stock file first (beta, untested on hardware) |
| `docs/MCHOSE.md` | research: MCHOSE Ace 60 (Nations N32G43x), Soul N32G HE build and MCHOSE's update mode; stock file first, not offered yet |
| `docs/NATIONS.md` | Nations N32H48x keyboards (Luminkey Magger60 HE, MCHOSE Ace 68 Turbo 8K; other MCHOSE N32H boards, research): Soul N32H HE through the maker's update mode, case shut (beta) |
| `docs/BYTECH.md` | research: Bytech "BY" boards (AULA HERO HE, FURYCUBE, RK68 HE), learning the update from one USB recording |
| `docs/CH58X.md` | research: RongYuan RY6602 (WCH CH584) boards, Soul CH58x through RongYuan's own boot; checked in an emulator, untested on hardware |
| `docs/ODD-CHIPS.md` | the keyboards Soul HE can't take yet (YiChip, RongYuan RY6602 = WCH CH584M, SteelSeries, UF2 boards) and why |
| `docs/YICHIP.md` | research: RongYuan YiChip boards (about 60 Hall effect models): why Soul can't go on them yet, how their updater works, what is owed |
| `docs/OTHER-BRANDS.md` | every other brand: chip, route and what the program says about it |
| `docs/FIRMWARE-3.0.md` | every firmware file in the program: version, size, room left, sha256 (made by `tools/build_all.py`) |
| `docs/COVERAGE.md` | the master list: every Hall effect keyboard on sale 2024-2026, its status (A case shut / B open case once / C research / D no route) and what is owed (`tools/he_coverage.csv`) |
| `core/` | Intent Trigger, Ultra Click, bump guard, dead zones and Key Print, as plain C with host tests |
| `fw/` | the firmware: unmad-firmware (libhmk for MadLions V1 boards, GPL-3.0-or-later) plus board `mad68he-limited` and the Soul hooks |
| `tools/` | `test_all.py` (every check), `gen_board.py` (board tables from the stock file), `fwfile.py` (updater file), `fwtool68.py` (PC flasher), `he_coverage.py` (the keyboard list), `guide_shots.cjs` and `guide_pdf.cjs` (the guide's pictures and PDF) |

## Windows program

`desktop/` builds **Soul HE**, a single `.exe`: it finds your keyboard, says whether it can
take the Soul firmware, installs it (or the stock file) by itself, and then shows the
settings. See `desktop/README.md`.

**Auto-build (Soul HE 2.6.0, firmware 2.05):** the other MadLions V1 boards (MAD68 HE / RGB /
Ultra, MAD60 HE family, same APM32F405 and updater) get Soul without anyone compiling
anything. `fw/keyboards/soul-v1` is one build with no board compiled in: its pins, key
matrix, lights, default keymap and Esc/Caps/WASD come from a **board block**
(`fw/include/soul_board.h`). The program reads the keyboard's own stock firmware
(`app/boardread.mjs`: ChibiOS pin table, ADC read order, QMK keymap, `g_led_config`, the
xz-packed Vial layout via `app/xz.mjs`), checks every table against the others, refuses on
any disagreement, fills the block into the prebuilt file for that key count
(`app/boardpatch.mjs`, files in `app/firmware/soul-v1/`, `tools/build_all.py`), and
installs it. The firmware checks the block again at power-up (`soul_board_ok`) and goes
straight back to the MadLions updater if it is empty or damaged. After the install a key
test screen asks for every key once, and one button puts the board's own stock file back.

**Other brands (Soul HE 2.9.0):** the program knows ATK (VXE), RongYuan boards (most Attack
Shark HE, MonsGeek, Akko, Ajazz, Epomaker, ...), Keychron/Lemokey HE, AULA, DrunkDeer and NuPhy
by USB ID and says what each one needs; the ATK68 V2 Pro (MadLions controller) joins the
auto-build, with its update-mode ID taken from its own stock file. The firmware-file check
also recognises RongYuan, Bytech and Sonix images. See `docs/OTHER-BRANDS.md`.

**Any other keyboard (3.0):** `app/route.mjs` says which ways a keyboard has (known, learn, open
once, settings only) and `app/addkb/` shows them in four steps. "Learn" is `app/recordui.mjs` and
`desktop/record.js` (the recording), `app/learn/` (what it means, and doing it again) and
`app/anyfw.mjs` (Soul for that chip at that address).

**Layout (3.0):** a rail of seven pages: Actuation, Keys, Game keys, Key Print, Lights, Test and
Settings. The keyboard picture is on top, profiles 1 to 4 and the keyboard's name are in the top bar.
Nothing picked means every key. `docs/UI-3.0.md` has the rest. The icon is `art/icon.svg`;
`desktop/set-icon.js` puts it and the version info on the .exe after packing (resedit, no wine needed).

## Features

- **Per-key actuation point, Rapid Trigger (press / release sensitivity, continuous)**: from libhmk.
- **Rapid Trigger and Intent Trigger together** (on every key out of the box, since 2.02):
  Intent Trigger (or Ultra Click) decides the first press, then Rapid Trigger lets go as
  soon as the key rises its let-go distance and presses again as soon as it goes down its
  press distance, at any speed, until the key is back near the top.
- **On the keyboard now**: the app's top panel reads back from the keyboard what is on
  (Rapid Trigger, Intent Trigger, Ultra Click, both together, SOCD per pair, dead zones,
  Key Print), each key shows a dot per feature, and hovering a key lists its settings.
- **Intent Trigger** (from Soul Mouse): a fast, deliberate press fires at a shallow intent
  point. A finger resting or sinking slowly has to reach the key's actuation point (the firm
  point). Without Rapid Trigger, a quick lift lets go early, and pushing back down presses
  again. A steady hold stays held. A press must be fast on two readings in a row, so a single noisy
  reading can't fire a key.
- **Ultra Click**: Intent Trigger with the intent point locked at 0.10 mm.
- **Rapid Trigger +** (4.0, per key, for up to 8 keys of a profile): a held
  key lets go when the finger starts to ease off it, before the key has risen. Never later than
  Rapid Trigger alone. Each key learns by itself in about 13 let-gos and forgets at power-off. For
  movement keys such as A and D. How much it gains depends on how much the floor under the key
  gives: the **Pressure check** (Test, Check keys) shows that, also on older firmware. From 4.1 its
  pressure part also works on a key whose floor gives little, for a smaller gain; 4.0 had only the
  off-the-floor part there. No number for it comes from a real keyboard: 4.0 has had one try on
  one, 4.1 none yet. `docs/RAPID-TRIGGER-PLUS.md`, `docs/CHANGES-4.1.md`.
- **Bump guard**: when 5 or more Intent keys move fast at the same moment (the desk was
  knocked), only firm points count for 40 ms.
- **Dead zones**: top and bottom, per key.
- **Key Print** (our own take on a keystroke fingerprint): records per-key depth, speed
  down and up, rest wobble, hold time, intent fires and shallow (probably unmeant) intent
  fires, plus how A/D and W/S overlap. On the keyboard itself it suggests actuation, Rapid
  Trigger and Intent Trigger numbers, flags keys that suit Ultra Click, makes Intent
  stricter on keys that misfire, and advises an SOCD mode per pair. It keeps numbers only,
  never what you typed, and only in RAM.
- **Your MadLions settings come across** (Soul HE 2.5.0): before installing, the program
  reads what the stock firmware has on the keyboard (actuation and Rapid Trigger per key,
  dead zones, SOCD / Rappy Snappy pairs, key remaps), shows it on the keyboard's card,
  keeps a copy in Documents\Soul HE\settings-backup, and once Soul is running offers
  **Bring them across** (with Undo). It only reads from the stock firmware, never writes.
  The packet layouts follow OpenMAD (GPL-3), which was checked on a real 105C. Soul's own
  settings live in their own flash block, so reinstalling or updating Soul keeps them, and
  the app reads them back every time the keyboard connects.
- **Auto optimise** (since 2.04, Key Print tab): after a recording, one press writes every
  key's suggested actuation, Rapid Trigger and Intent numbers, turns Intent Trigger on,
  sets a top dead zone just past the key's resting wobble (and a bottom zone of 2 to 6
  units only on keys pressed to the floor), puts Ultra Click on the movement keys (the
  Key Print pairs, A/D and W/S) whose presses are steady enough and takes it off the
  others, and writes Key Print's SOCD advice for each pair (a pair you already set up in
  another way is kept). It says what changes on each key before you press it (3.2), lists
  what it changed and has an Undo.
- **SOCD** (libhmk Null Bind) on any two keys: click them on the app's keyboard picture
  and choose who wins (last key pressed, deeper key, the first key always, the second key
  always, or neither). Key Print's advice for A/D and W/S still applies in one click.
- **Lowest point mode** (2.06, learner reworked in 2.07; Key Print tab): one switch per
  profile. Every key fires at 0.10 mm on a press made on purpose, and the keyboard learns
  each key while you play: a press that fires, stays shallow and was only just fast enough
  is a misclick (so is a slow press that barely passes the firm point). Two misclicks
  within the last 20 presses make that key one step stricter; 8 clean presses in a row
  loosen it one step; every 64 presses it drifts a step back towards the defaults (speed
  limit 4-12, firm point 0.4-0.8 mm, never later than the key's actuation point). A
  resting finger or slow wobble that goes back up (or sits still for 1 s) sets the key's
  top dead zone. Learned values are saved on the keyboard (after 3 s of stillness, at
  most every 2 minutes). Rapid Trigger and the bottom dead zone still come from the key's
  own settings.
- **Game keys** (2.06): Quick Stop (let go of one key of a pair after holding it, with the
  other one up, and the keyboard taps the other one for 10-150 ms), Multi-tap (one press
  sends a key 2-8 times), and Full press adds a key (Sprint / Crouch: libhmk Dynamic
  Keystroke). Counter-Strike 2 kicks players for this kind of automation on official
  servers (Valve, August 2024).
- **Neighbour guard and misclick key** (2.08): a key can't fire early while the key next
  to it is moving much faster and deeper (never between W A S D or SOCD pairs); the
  MISCLICK key makes the key that just fired early one step stricter.
- **Hold guard** (2.09): a key held for 0.15 s or more lets go only on a quick rise or a
  0.25 mm rise, so W held while walking no longer drops out on a small finger float or
  when you ease off at the bottom; taps are unchanged.
- **Live learning from the keyboard** (2.10): Fn+L learning on / off (hold: lock),
  Fn+[ / ] looser / stricter, Fn+K forget a key, Fn+J noise check, Fn+Enter missed it,
  Fn+Backspace misclick, with Soul HE closed; the keys light up to
  show what changed. Each key also measures its own noise and ignores it (rest at its
  idle mean), and Rapid Trigger can't flip on noise. Details: `docs/CHANGES-2.10.md`.
- **Your print** (2.06, Key Print tab): after a recording, a curve of how you press (rest,
  press speed, hold, release speed), a hand type, and one-click suggestions: protect keys
  your fingers brush from misclicks, lower the actuation of keys whose taps stop short,
  Ultra Click on steady movement keys, stricter Intent Trigger where it misfired.
- **Keymap picker**: Main / Fn / layer buttons, a searchable key list, Clear key and Reset
  layer. Precision (Standard / High / Ultra) sets how fine the distance sliders move
  (Ultra = one sensor step, about 0.016 mm on a 4 mm switch).
- **Polling rate: 1000 Hz, or 8000 Hz opt-in** (2.10, Settings page): the chip's own
  high-speed USB PHY, switched on as the stock firmware does it. If the PC doesn't set
  the keyboard up within 3 s it falls back to 1000 Hz by itself. Not yet tried on a real
  board. It works on top of Intent Trigger: flick D while holding A,
  and D fires at its intent point while A lets go at the same moment.
- Keymap with 4 layers and 4 profiles, 52 lighting effects, Caps Lock and layer lights,
  tap dance, macros and the rest of libhmk (configurable with hmkconf too).
- Rescue rules: crash, hang, two failed starts, or Esc held at plug-in all go to the
  MadLions updater. Nothing in this build can write the bootloader.

## Building and checking

A release, in two commands (versions: `tools/fwversions.py` and `desktop/package.json`):

    python3 tools/build_all.py --deps ~/deps          # every firmware file, checked, named and put in the program
    tools/package_all.sh --deps ~/deps                # Soul-HE-<version>.exe, checked, in parts for upload/

`build_all.py --check` says whether the files in the program are what the sources build now
(the same sources give the same bytes). `docs/FIRMWARE-3.0.md` lists them all.

What is needed besides Python 3 and Node (all SDKs side by side in one folder, `~/deps` here; what
the commands in `build.py` look for):

| Folder in `~/deps` | From | For |
|---|---|---|
| `tinyusb` | hathach/tinyusb 0.20.0 | every keyboard |
| `cmsis-core` | STMicroelectronics/cmsis-core | every ARM chip |
| `stm32f4xx-hal-driver`, `cmsis-device-f4` | STMicroelectronics | MadLions V1, Keychron, STM32F4 |
| `at32lib` | ArteryTek/AT32F402_405_Firmware_Library v2.1.7 | Artery AT32F405 |
| `gd32firmware` | CommunityGD32Cores/GD32Firmware | Wooting, GD32F303 |
| `n32g43x-sdk` | NSING-Community/N32G43x-SDK | Nations N32G43x |
| `m480bsp` | OpenNuvoton/M480BSP | Nuvoton M480 |
| `hpm_sdk` | hpmicro/hpm_sdk v1.13.0 | HPMicro HPM5300 |

ARM chips build with `gcc-arm-none-eabi`. CH32V, CH58x and HPM5300 are RISC-V: put
[xPack riscv-none-elf-gcc](https://github.com/xpack-dev-tools/riscv-none-elf-gcc-xpack/releases) 14.2 on
the PATH.

    sudo apt install gcc-arm-none-eabi libnewlib-arm-none-eabi
    pip install unicorn==2.1.1 pydantic==2.13.5
    python3 build.py -k mad68he-limited --deps ~/deps      # one keyboard; names are the folders in fw/keyboards
    PATH=~/xpack-riscv/bin:$PATH python3 build.py -k soul-ch32v --deps ~/deps
    python3 build.py -k soul-any-at32f405 --deps ~/deps    # one Soul for a chip, any start address

Every check with one command (it says what it skipped and why):

    python3 tools/test_all.py --quick                      # pages and program, a few minutes
    python3 tools/test_all.py --deps ~/deps                # firmware builds and emulators too
    python3 tools/test_all.py --only learn                 # by name

The guide (pictures with pretend keyboards, then the PDF):

    node tools/guide_shots.cjs && node tools/guide_pdf.cjs

By hand, one at a time:

    python3 tools/fwfile.py check --board mad68he-limited build/mad68he-limited/mad68he-limited-v2.19.bin
    python3 tools/test_all.py --group core                 # press logic, window, filter, travel, Rapid Trigger +
    cp build/mad68he-limited/firmware.bin build/mad68he-limited/raw.bin
    python3 fw/keyboards/mad68he-limited/tests/check_mad68_emu.py build/mad68he-limited/firmware.elf
    python3 fw/keyboards/mad68he-limited/tests/check_soul_emu.py build/mad68he-limited/firmware.elf
    python3 fw/keyboards/mad68he-limited/tests/check_206_emu.py build/mad68he-limited/firmware.elf
    for t in 207_keys 207_matrix 207_store 208_keys 208_matrix 208_misclick; do python3 fw/keyboards/mad68he-limited/tests/check_${t}_emu.py build/mad68he-limited/firmware.elf; done
    node app/tests/protocol_vs_firmware.mjs build/mad68he-limited/firmware.elf
    # auto-build (Soul V1): every key count, then the checks
    python3 tools/build_all.py --deps ~/deps --only 'soul-v1*'
    node app/tests/xz_check.mjs stock-backup/MAD68HE-Limited-105C-stock-v1.01.bin
    python3 app/tests/make_fake_stock.py <105C stock> /tmp/fake1057.bin      # a made-up 66-key board
    python3 app/tests/make_fake_stock.py <105C stock> /tmp/fake-rows.bin --break rows
    node app/tests/autobuild_prep.mjs /tmp/abcases build <105C stock> /tmp/fake1057.bin
    python3 fw/keyboards/soul-v1/tests/check_autobuild_emu.py /tmp/abcases
    node app/tests/game_keys_ui.cjs      # app/run.py serving the app
    node app/tests/friendly_ui.cjs       # pages, Quick setups, Pick by pressing, save bar
    node app/tests/autobuild_ui.cjs /tmp/fake1057.bin /tmp/fake-rows.bin <105C stock>
    node app/tests/atk_autobuild_ui.cjs /tmp/fake1057.bin <105C stock>   # ATK68 V2 Pro, update mode from its file
    node app/tests/brands_check.mjs <105C stock>   # other brands: list, identify, firmware-file check
    node app/tests/brands_ui.cjs                   # other brands' cards on the home page
    node app/tests/routes_identified_check.mjs     # round 3: chip and route for the "not known" boards
    node app/tests/routes_wired_check.mjs          # round 3: every proposed row is on the list, no research route offered
    node app/tests/layout_300_ui.cjs               # the 3.0 layout
    node app/tests/install_swap_check.mjs          # installs and ways back with two keyboards, at random
    node app/tests/settings_storm_check.mjs        # restore, undo, codes, every profile and Switch by game, at random
    node app/tests/a11y_ui.cjs                     # every page without a mouse, and in a small window
    node app/tests/firstuse_ui.cjs                 # the first use, from plug in to the first settings
    node app/tests/addkb_ui.cjs                    # the wizard, with everything that can go wrong
    node app/tests/addkb_whole_check.mjs           # record, learn, proof, Soul, back to stock with the real parts
    node app/tests/learn_boards_check.mjs          # every maker's protocol learned from one recording
    node app/tests/anyfw_check.mjs                 # moving a chip's Soul to another address
    # round 3 flashers (pretend chips, nothing is sent to a keyboard)
    node app/tests/wchisp_check.mjs                # WCH chip loader: stock file first, never writes settings
    node app/tests/xsyd_check.mjs                  # SparkLink bootloader (research, refuses unless asked)
    node app/tests/hpmisp_check.mjs                # HPMicro ROM recovery (research)
    node app/tests/nuvoton_check.mjs               # Nuvoton ISP loader (research)
    node app/tests/sonix_check.mjs                 # Sonix update channel, stock file first, overlay
    node app/tests/nations_check.mjs               # Nations N32H48x (Luminkey Magger60 HE): whole chip read twice, install, way back
    node app/tests/wooting60_check.mjs             # Wooting 60HE+ bootloader with a pretend 60HE+
    node app/tests/bytech_iap_check.mjs            # Bytech update learned from a recording (research)
    node app/tests/oddchips_check.mjs              # YiChip / WCH CH58x / SteelSeries file readers
    node app/tests/uf2_check.mjs                   # UF2 maker with the stock guard
    PORT=8726 node app/tests/sonix_ui.cjs          # the Sonix box (app/run.py serving the app)
    PORT=8726 node app/tests/wooting_ui.cjs        # the Wooting card, 80HE and 60HE+
    python3 tools/tests/test_sonix_overlay.py      # Sonix overlay in the emulator (pip install unicorn)
    python3 tools/tests/test_by_capture.py         # Bytech recording reader
    # round 3 firmware builds, each checked in the emulator (python3 build.py -k <name> --deps ~/deps first)
    python3 fw/keyboards/soul-ch32v/tests/check_ch32v_emu.py build/soul-ch32v
    python3 fw/keyboards/soul-ch32v/tests/check_ch32v_image.py build/soul-ch32v/soul-ch32v.bin
    python3 fw/keyboards/soul-hpm/tests/check_hpm_emu.py build/soul-hpm/firmware.elf
    python3 fw/keyboards/soul-m480/tests/check_m480_emu.py build/soul-m480/firmware.elf
    python3 fw/keyboards/soul-n32h/tests/check_n32h_emu.py   # Soul N32H (Nations N32H48x) in the emulator
    python3 fw/keyboards/wooting-60he-plus/tests/check_60heplus_emu.py build/wooting-60he-plus
    python3 fw/keyboards/wooting-80he/tests/check_80he_emu.py build/wooting-80he
    node tools/chipid_cli.mjs <file> [...]         # chip fingerprint of any stock file, from the command line

## Licence

GPL-3.0-or-later, like the libhmk and unmad-firmware code it is built on (`LICENSE`).
If you share the firmware file, share this source with it. Upstream:
thienanbeou/unmad-firmware 65969e8 (`fw/UPSTREAM.txt`), which builds on peppapighs/libhmk.
No MadLions, Tekkusai or Finalmouse code is included. The stock MadLions firmware file
is your own backup, for going back to stock only. Don't redistribute it.
