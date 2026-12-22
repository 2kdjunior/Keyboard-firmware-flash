# Soul HE 2.22.0: a simpler program (2026-12-22)

Abel: "the ui is so convoluted simplify it a bit". Program only: the firmware files are the
same as in 2.21.0 (firmware 2.12, Soul AT32 1.14.0).

## What moved

| Before | Now |
|---|---|
| Game keys: Tournament mode, Switch by game | Games > Tournament mode |
| Game keys: Quick Stop, Multi-tap, Full press | Games > Extra keys |
| SOCD | Games > SOCD |
| Key Print: record, results, Auto optimise | Key Print > Record and tune |
| Key Print: Lowest point mode, learning, misclick protection | Key Print > Lowest point mode |
| Key Print: Counter-strafe, Stop-and-Shoot, Settings cost ("Fingers or settings?") | Key Print > Practice |
| Keymap, Lighting | Keymap & lights (two tabs) |
| Test keys: live view, travel graph | Test > Watch keys |
| Test keys: key test, ghost check; Keyboard: recalibrate, Check my keys | Test > Check keys |
| Test keys: What fired and why | Test > What fired |
| Keyboard | Settings |

Home's game presets are one row of buttons; the picked game's panel opens under it. Other
keyboards and other ways in, "Everything that is on" and every long explanation are folds.

## Removed

Nothing you can set was removed. Gone are doubles: a second lowest-point switch and a second
"forget" button in the learning card, and SOCD's extra summary card on the old Game keys page.

## Size of each page (1280 px wide, pretend keyboard)

Height in px / words / controls showing, before and after:

| Page | 2.21.0 | 2.22.0 |
|---|---|---|
| Home | 2340 / 558 / 36 | 1136 / 169 / 36 |
| Game keys -> Games | 1943 / 638 / 23 | 860 / 138 / 9 (Extra keys 1417 / 419 / 18) |
| Key Print | 3922 / 1467 / 40 | 860 / 104 / 12 (Lowest point 1182 / 215 / 22, Practice 866 / 107 / 9) |
| Test keys -> Test | 2139 / 511 / 15 | 1326 / 348 / 15 (Check keys 887 px, What fired 860 px) |
| Keyboard -> Settings | 1832 / 380 / 16 | 1073 / 161 / 14 |
| Performance | 1558 / 455 / 22 | 1419 / 375 / 21 |
| SOCD | 1009 / 364 / 24 | 1017 / 339 / 26 |

## For the code

- `PAGES` (sidebar), `GROUPS` (tabs of a page) and `goPage(leaf)` in `app/index.html`. A new
  card goes in the leaf section it belongs to; leaves are `home keys game socd extras print
  lowest practice keymap light live check fired board`.
- Card pattern: title, one line, one button, then `<details class="tuck">` for the rest.
  A card that redraws keeps its folds open with `data-fold` (`openFolds` in `guard.mjs`).

## Checked

The page tests in a browser with pretend keyboards. Not run: `at32_keyprint_ui.cjs` and
`casefree_check.mjs`, which need a firmware build (Artery's library isn't here). Never run on
Windows or on a real keyboard.
