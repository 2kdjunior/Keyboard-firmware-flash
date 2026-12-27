# Soul HE 3.0.0: one way in for almost any keyboard (2026-12-27)

Abel asked for: as many keyboards as possible, one method that works for almost every keyboard,
faster firmware, and a layout that is simple and looks like other keyboard programs.

**Every speed number here comes from an emulator or a PC model, not from a real keyboard.** Soul has
run on three real keyboards: the MAD68 HE Limited, the MAD Light 60 HE and the Attack Shark X68 HE
(case opened once). Every other keyboard is offered and marked "Not tried on a real one yet". So far
nothing new in 3.0 has run on a real one either.

## Adding a keyboard

**One wizard for all of them** (`app/addkb`, `app/route.mjs`). Four steps: plug in, save the way
back, install, check your keys. It picks the best of four ways and keeps the rest under "Other ways".

| Way | What happens | Case |
|---|---|---|
| Known | Soul HE speaks this maker's updater | shut |
| Learn (new) | the owner runs the maker's own updater once, Soul HE records it and works out how it is done | shut |
| Open once | the chip's own loader, or a small USB probe | opened once |
| Settings only | the maker's firmware stays, Soul HE changes its settings | shut |

**How learning works** (`app/learn`, `app/recordui.mjs`, `desktop/record*.js`):

1. The maker's website opens in a window of the program, or USBPcap records the maker's Windows
   program. What you type is left out.
2. Soul HE works out the update from that one recording. It believes itself only if its description
   builds every recorded message again, byte for byte. If not, it says why and stops.
3. The recording holds the stock firmware. Soul HE saves it, and puts it back on **first**, as proof.
4. Only then does Soul go on. The key finder learns the wiring.
5. The owner can share what was learned as a small file. The maker's firmware is not in it.

In the tests, 21 of 21 plain update protocols (pretend keyboards) were learned with the stock file
and replayed exactly, and the 2 that had to be refused were (`learn_boards_check.mjs`). Scrambled and
signed updates are refused, not worked around.

**One Soul per chip** (`app/anyfw.mjs`, `ANY-CHIP.md`). Images that move to any start address, with no
keyboard built in: Artery AT32F402/405, STM32F405/407 and Geehy APM32F405/407, STM32F401/411,
GigaDevice GD32F303, Nations N32G43x (61 keys at most). WCH CH32V30x, CH584/585, HPMicro HPM5300,
Nations N32H48x and Nuvoton M480 have images for fixed addresses.

**The list** (`COVERAGE.md`): 694 models from 182 brands, was 572.

| | 2.28 | 3.0 |
|---|---|---|
| Case shut | 83 | 326 |
| Open the case once | 220 | 94 |
| Watch the maker's updater once | - | 195 |
| Settings only | - | 31 |
| Can't | - | 48 |
| Built but not offered, or no route | 96 + 173 | - |

About 140 of the 195 have a chip nobody knows. There it means "can be tried", not "will work".

What moved: about 360 more RongYuan model numbers are accepted, a stock copy from another owner of the
same model counts as a way back, and Soul finds its own places in any Sonix SN34F280 stock file or
says no.

## Speed

Key readings a second, emulator unless it says otherwise.

| Keyboard or chip | 2.28 | 3.0 |
|---|---|---|
| MAD68 HE Limited | 111,000 | 230,000 |
| Other MadLions V1 boards | 111,000 | 229,000 |
| MAD Light 60 HE | 273,000 | 270,000, and up to 343,000 once it has learned a 10 us wait |
| RongYuan, FUN60 wiring | 29,800 | 36,600, then 57,000 |
| RongYuan, M1 V5 wiring | 126,000 | 205,000, then 268,000 |
| Attack Shark X68 HE | 42,000 | 57,000 |
| Keychron Q1 HE | 56,700 | 182,000 |
| Keychron Q6 HE JIS (112 keys) | 56,000 | 179,000 |
| Wooting 80HE (calculated) | 385,000 | 385,000 |
| Wooting 60HE+ (calculated) | 118,000 | 197,000 |
| WCH CH32V30x | 51,000 | 254,000 |
| HPMicro HPM5300 | 211,000 at most | 298,000 |
| Nuvoton M480 | 131,000 at most | 256,000 |
| Nations N32H48x | 142,000 at most | 251,000 |
| WCH CH58x (calculated) | 53,000 | 107,000 |
| Nations N32G43x (calculated) | 76,000 | 76,000 |

- "Then" is after the keyboard has learned its own shortest safe wait. The MAD Light 60 HE is about 1%
  slower than in 2.28 until then. The learning needs still keys, and it is checked again while you play.
- Every faster way of reading has to read the same as the slow one before it is used, and is checked
  again later. If it fails, the keyboard goes back to the old way by itself.
- The universal chips (CH32V, HPM, M480, N32H, CH58x, N32G) are counted on a made-up 64-key board.
- MadLions V1 boards other than the MAD68 HE Limited can now be set to 8000 Hz too. Off at first.

**Wrong presses, PC model with sensor noise:** Wooting 80HE 8 to 0, Wooting 60HE+ 91 to 0. The price
is a slower press on those two: 1.6 to 2.1 ms and 1.8 to 2.4 ms. They were quicker only because they
fired on noise. On very light settings the 60HE+ model still shows about 3 false presses a minute.
Keychron Q1 presses went from 4.8 to 2.9 ms.

**Fixed on the way:** the CH32V build with 64 KB of RAM used more stack than it had at its first start.

More: `SPEED-3.0-other-chips.md`, `PROTOCOL.md`.

## Layout

Keyboard picture on top, a rail with seven pages, the settings for the picked keys right under the
picture, profiles 1 to 4 at the top (`UI-3.0.md`).

- Home is gone. A connected keyboard opens on **Actuation**, with the quick setups in one row.
- Nothing picked means every key, so the page works right away. Before, it was greyed out until you picked one.
- One bar for changes: how many keys, Discard, Save.
- Lights has its own page. Firmware is under Settings.
- Fewer words on the pages: Settings 200 to 151, SOCD 131 to 86, Actuation 141 to 104. The reasons are
  behind "?" and in folds.

Nothing you could set was removed.

## Every feature, gone through once

**Safety** (`audit_check`, `audit_ui`, `keep_check`, `writing_electron_check`)
- The wrong keyboard is refused: another model with the same USB number, a second keyboard in the same update
  mode, or another Soul keyboard.
- A program closed in the middle of a write finds the waiting keyboard again.
- The PC stays awake while a keyboard is written, and closing the program asks first.
- Stock copies are read back after saving and never replaced.
- A watchdog the maker's bootloader left running no longer restarts Soul while it checks itself.

**Firmware** (`tools/test_all.py`, `docs/FIRMWARE-3.0.md` lists every file)
- Pick your switch type under Test, Check keys, and the depths in mm are the real ones. Every key keeps firing
  at the same place.
- RongYuan boards see a press about 1 ms sooner. A noisy key keeps the old filter.
- Smaller Soul files for five chips, so keyboards with less room fit. The program hides what they leave out.
- SOCD "deeper key wins" no longer flickers. Macros play to the end. Full press sends Alt and Space.

**Keys and games** (`docs/GAME-RULES.md`)
- Change a key by pressing it, put it back, swap two keys. A dot marks what differs from the start.
- Double tap, and a recorder for macros.
- A place to try SOCD before you save. 18 more games in Switch by game.

**Actuation and Key Print** (`tune_ui`, `tune_check`)
- Type a number, use the arrow keys or the wheel. Unsaved changes show on the picture.
- Try it: press a key and see where it fires and lets go.
- One Undo that goes back change by change.
- Key Print says what it still needs while it records.

**Keyboard speed** (`speedinfo_check`): one number, one verdict, and the learned wait in words.

**Lights** (`lights_ui`): pick an effect by watching it on the picture, and your own colour for every key.

**Test page:** three questions with plain answers, and a report you can save.

**Soul Instant 68** (`instant_check`, `instant_ui`): loading and updating the self-built keyboard, from 2.29.0
(`CHANGES-2.29.md`, `INSTANT-68.md`). 2.29.0 never came out as a program of its own, so 3.0.0 is the first with it.
A chip that waits in recovery mode always shows its card, on top. The file in here is the one 2.29.0 was tested with.

**The program** (`kept_check`, `backup_check`)
- Your settings are copied by themselves and can be put back with one press, also on another keyboard.
- "Which keyboards work?" is a list you can search.
- A line says when a new version is out. You can turn it off.
- Starts in about 1.25 s instead of 1.75 s (measured on our test PC).

**Working on it:** `tools/build_all.py` builds every firmware file, `tools/test_all.py` runs every check,
`tools/package_all.sh` makes the program. The same sources give the same bytes.

## Not tested, and what could go wrong

- The program has not been run by us on Windows with a real keyboard for this version. Tests ran in
  Chrome on Linux and in the packaged program's own checks.
- A maker's updater may check more than a recording shows, and then not start Soul. The stock firmware
  can be sent again the same way.
- If no way back into the maker's updater is found in the stock firmware, Soul HE asks first. Then the
  case may have to be opened to go back.
- A faster scan can meet noise the emulator does not have. The keyboard checks itself and falls back.
