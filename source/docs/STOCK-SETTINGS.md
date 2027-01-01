# Settings for your keyboard, no flashing (beta)

**Status: beta. Built and checked with pretend keyboards and in the app's browser test. Never run on
a real keyboard.** If you try it, start with "Read its settings" only, and keep the maker's app at
hand.

Some keyboards can't take Soul yet. Many of them still have good settings inside the maker's own
firmware: actuation point, Rapid Trigger, Snap Tap, polling rate, profiles. Soul HE can now change
those settings directly, the same way the maker's app does. Nothing is flashed. The keyboard keeps
its own firmware.

You find it on the first screen in the box **"Change its settings, no flashing"**. The keyboard
card also says "Soul HE can change its settings without flashing" when your board is one of them.
Whether Soul can be installed on that board does not change.

## Which keyboards

**RongYuan Hall effect boards** (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, Hator, VGN, YUNZII,
Keydous, MageGee, Cherry Xtrfy TMR, MSI STRIKE 700 HE and many more). Soul HE does not trust the USB
ID here, because one ID is shared by many different boards. It asks the keyboard for its model number
first and looks it up in a list of 835 known models.

| What the model number says | What Soul HE does |
|---|---|
| RY5088 board (about 680 models) | read and change settings |
| YiChip YC3121 board with firmware 2.00 or newer (about 25 models) | read and change settings |
| other boards that speak the same language (YC3123, WCH CH58x "RY6602", PAN1086 and a few more) | read only: Soul HE shows the settings but does not change them, because nobody has checked the writes on these boards |
| a model not in the list, an older YiChip firmware, or a board whose language is not known | refused: nothing but the model-number question is sent |

**DrunkDeer** (A75, G60, G65, G75 and others, new in 3.0): per-key actuation and Rapid Trigger. Newer models are read first,
like the rest. Older models can't say what they are set to, so Soul HE asks you before it writes
anything there, and Undo sends what this program sent last, or DrunkDeer's own defaults.

**MadLions on the stock firmware** (new in 3.0): per-key actuation and Rapid Trigger, for models whose
settings channel says version 9.

**AULA MINI 60 HE PRO** (Sonix, 0C45:80A2 / 80B2, also the Red Square Alumix 68 Yotei on 80A2):
per-key actuation and Rapid Trigger, polling rate, top and bottom dead zones.

## What you can change

| | RongYuan | AULA MINI 60 HE PRO |
|---|---|---|
| actuation point, per key | yes | yes |
| release point, per key | yes | no |
| Rapid Trigger on/off and press / release distance, per key | yes | yes |
| bottom dead zone | per key | whole board (top and bottom) |
| Snap Tap (SOCD) on A/D | yes | no (use Soul's Quick Stop on Sonix, see `docs/SONIX.md`) |
| polling rate | yes | yes |
| profile switch | yes | no |
| Soul HE game presets (actuation + Rapid Trigger) | yes | yes |

The game presets are the same ones as in the rest of Soul HE. A preset never turns on Snap Tap: some
games (CS2, Valorant) do not allow it, so you turn it on yourself.

Keys with a special job in the maker's app (DKS, Mod-tap, Toggle) are shown but left alone. Change
those in the maker's app.

## How to use it

1. Plug the keyboard in by cable (not the 2.4 GHz receiver).
2. Click **Read its settings**. Soul HE asks for the model number, then reads everything. Nothing is
   written yet.
3. Pick keys (or "All", "W A S D"), set values, or click a game preset. Click **Save to keyboard**.
4. Soul HE reads everything back and checks it. If something did not stick, it says so.
5. **Undo** puts back exactly what was read in step 2. Soul HE remembers this even after the app is
   closed.

## How it stays safe

- **Read first.** Soul HE only offers changes after a full read, so it can always put things back
  (older DrunkDeer models can't be read: see above).
- **Only known setting commands.** Each brand has a short allow list of commands whose meaning is
  public. Everything else is blocked before it leaves the program, including every update, boot,
  erase, calibration and factory-reset command we know of (for RongYuan: the boot entry 0x7F, chip
  erase 0xAC, calibration 0x1C / 0x1E, reset 0x01 / 0x02 and more; for AULA: factory reset, flash
  download, calibration and the update "magic").
- **Values are checked** against what the board allows before sending (travel, Rapid Trigger range,
  polling rates the board reported).
- **Read back after every save,** like the maker's app does.
- No firmware, option bytes or protection settings are ever touched.

## What is not supported (yet)

- **AULA HERO HE and other ByteTech, XSYD and Witmod boards:** a public description exists (OpenAula,
  Apache-2.0). Possible next step; not built.
- **Other Sonix boards** (AULA F75 HE, AJAZZ AK820 MAX HE and others): their settings commands have
  not been seen yet. One USB recording of the maker's app would be enough to check.
- **Wireless:** cable only.

## Where the knowledge comes from

All public, all with licences that fit Soul HE (GPL-3.0-or-later). No code was copied; the command meanings and
the model list come from:

- RongYuan: **sharkfin** by dniminenn (GPL-3.0-or-later): the protocol notes and the list of 835 models
  (turned into `app/stockcfg/ry_registry.mjs` by `tools/gen_ry_registry.py`); also
  **monsgeek-akko-linux** (GPL-3) and **ry5088-flasher** (MIT) for the dangerous commands to block.
- AULA MINI 60 HE PRO: **OpenAula** by cvanelteren (GPL-3).
- DrunkDeer: **RoadSobriety** by duneshell (GPL-3.0-or-later). MadLions: **OpenMAD** by acciaw (GPL-3.0).
- Researched, not used: OpenAula by shizunavn (Apache-2.0), DrunkDeer-Control (MIT), cli-drunkdeer
  (Apache-2.0), DrunkDeerSDK (MIT).

## For developers

- Drivers: `app/stockcfg/` (`rongyuan.mjs`, `aula.mjs`, shared `common.mjs`, `index.mjs`). Each has
  `detect`, `readSettings`, `writeSettings`, `undo`, and a guard that checks every report before it
  is sent.
- Pretend keyboards: `app/stockcfg/fake_rongyuan.mjs`, `app/stockcfg/fake_aula.mjs`.
- Box on the Home page: `app/stockcfgui.mjs`. Card text: `app/routes_stockcfg.mjs`.
- Checks: `node app/tests/stockcfg_check.mjs` and `PORT=... node app/tests/stockcfg_ui.cjs`.

## Not checked on hardware

- Timings (100 ms between pages, 2 s after saving) come from sharkfin, not from our own tests.
- AULA: the polling-rate / dead-zone write ("game mode") has not been seen on a real board. The top
  dead zone may be stored in a different size on some firmware; Soul HE leaves it alone unless you
  change it.
- RongYuan read-only lines (YC3123, CH58x) stay read-only until someone checks the writes.
