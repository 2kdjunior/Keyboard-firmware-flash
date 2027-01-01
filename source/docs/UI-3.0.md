# The 3.0 layout

Asked for: simple, easy to understand, laid out like the other keyboard programs.

## What the other programs share

Makers' own sites and the web configurators were not reachable from where this was written.
What follows comes from what search showed of the pages below (help pages, manuals, reviews),
not from using each program.

| Program | Layout | Source |
|---|---|---|
| Wooting Wootility | Profiles first. Keyboard drawing on top, a bar of pages under it, settings at the bottom. "Set per key actuation", then pick keys on the drawing. An own page for advanced keys | [help.wooting.io, actuation point](https://help.wooting.io/article/97-how-to-adjust-your-actuation-point), [LANOC review](https://lanoc.org/review/input-devices/wooting-60he?start=3) |
| SteelSeries GG | Three tabs top centre: key bindings, actuation, illumination. All keys are selected until you pick some, and a line under the drawing says so. One slider and a number | [steelseries.com, Apex Pro actuation](https://steelseries.com/blog/how-to-customize-actuation-apex-pro-keyboard-855) |
| Keychron Launcher | Connect, then pick keys on the drawing or by pressing them, Select all and Clear, distance section under the drawing, the numbers on the keycaps, 3 profiles | [keychron.com, HE mode](https://www.keychron.com/pages/how-to-use-he-mode-on-keychron-launcher) |
| MelGeek Hive | Icon rail on the left (keys, performance, advanced keys, lights), profile first, per key or all keys, 4 profiles | [melgeek.com, Hive guide](https://www.melgeek.com/pages/hive-driver-guide) |
| DrunkDeer Antler | One Connect button, then lights, performance, remap. Pick keys on the drawing. Live key depth | [drunkdeer.com, Antler](https://drunkdeer.com/pages/drunkdeer-antler) |

No description of the layout could be found for: NuPhyIO, AULA and RongYuan web drivers, IQUNIX,
Razer Synapse Web, MadLions hub, ATK hub (reviews only praise "clear tabs").

The shared pattern: **connect, keyboard drawing on top, a few pages, settings for the picked
keys right under the drawing, profiles at the top.**

## What Soul HE 3.0 does with it

- **No keyboard:** one screen, "Plug in your keyboard". The wizard (`app/addkb`) draws here.
  The rest is in one fold, "Other keyboards and other ways in".
- **Top bar:** keyboard name (a menu: firmware, add another keyboard, settings), profile 1 to 4
  as buttons, Saved or Not saved yet.
- **Rail:** Actuation, Keys, Game keys, Key Print, Lights, Test, Settings.
- **Picture:** same place on every page about keys. Key Print and Settings don't need it.
  60% to 100%, ISO, JIS, knobs and number pads draw from their own layout; it shrinks to the window.
- **Actuation:** one row of quick setups (games are a menu in it), then Press on the left and
  Rapid Trigger on the right. A keyboard connected opens here.
- **Nothing picked means every key.** The line under the picture says so. Only the numbers you
  move are written; where keys differ it says "Keys differ" and leaves them alone.
- **Changes** show one bar at the bottom: how many keys, Discard, Save.
- **Numbers** can be typed (click them), and take the arrow keys and the mouse wheel. A change shows
  on the picture before it is saved, and **Try it** shows the pressed key against its points and says in words what it did (3.2).
- **Undo** (undo.mjs) is one list for setups, games, Key Print, Check my keys and Settings cost: the
  newest change shows its Undo, and it puts back everything that change could touch.
- **Key Print** says while it records which keys need more presses; after Stop it is one sentence
  and one button, with a fold that lists what changes on each key and why (3.2). Practice has the Blind test
  (3.2, `docs/BLIND-TEST.md`). **Settings, Keyboard speed** is one number and one verdict, the rest is folded.
- **While adding a keyboard** each step names it, and shows only what is next: after the install the
  key check, then the old settings, then Actuation. "Add another keyboard" asks for the other one.
- **Not saved is never shown as saved:** a save that failed leaves the change open, the picture reads
  the keyboard again, and a change lost to other keys, another profile or the cable is said.
- **Two Soul keyboards** plugged in: the menu under the name has "Show the other Soul keyboard" (3.2).
- **Without a mouse** (3.2): the picture is one Tab stop, the arrow keys move in it, Enter picks. Esc held for a second
  gets out of the parts that take every key press. `tests/a11y_ui.cjs`, also at 125 to 200 %.
- **Letters** on the caps follow the PC's layout (3.2, `keycode.mjs`); the number row stays as it is.
- **After an install** Actuation starts with two steps: pick a setup, Check my keys (firstrun.mjs).
- **Words:** what a thing does is one line or a "?" note. The long reasons are in folds.

## Where things went

| 2.28 | 3.0 |
|---|---|
| Home: quick setups, games | Actuation, top row |
| Home: On the keyboard now | "On now" on the setup, "Everything that is on" under Actuation |
| Home: firmware, back to stock, other keyboards | Settings, Firmware. First screen with no keyboard |
| Settings: MadLions updater | Settings, Firmware |
| Remap, Lighting | Lights, a page of its own. The colour shows on the big picture. Soul AT32's light finder is there too (was on Home) |
| Sidebar profile list | Four buttons, top bar |
| Game setup "Typing" | Quick setup "Typing" (same numbers, it was there twice) |

Nothing you can set was removed. Two buttons changed what they do: **Competitive** now also turns
Lowest point mode off and takes Movement keys' Ultra Click back (before, it was greyed out then),
and its Undo puts both back.

## Size of each page (1280 x 860, pretend keyboard)

Height in px / words / controls showing. Keycaps are not counted.

| Page | 2.28 | 3.0 |
|---|---|---|
| No keyboard yet | 860 / 86 / 3 | 860 / 48 / 3 |
| Home | 1136 / 170 / 12 | gone, its parts moved |
| Actuation (Performance) | 1229 / 141 / 11, greyed out until a key is picked | 860 / 104 / 21, all usable |
| Keys (Remap) | 1438 / 168 / 17 | 935 / 131 / 16 |
| Game keys: SOCD | 1017 / 131 / 8 | 860 / 86 / 9 |
| Game keys: Quick Stop and more | 1417 / 211 / 18 | 860 / 172 / 19 |
| Game keys: Switch by game | 860 / 79 / 7 | 860 / 57 / 7 |
| Key Print: Record and tune | 860 / 102 / 10 | 860 / 77 / 10 |
| Key Print: Lowest point mode | 1194 / 204 / 20 | 990 / 180 / 20 |
| Key Print: Practice | 866 / 106 / 9 | 860 / 80 / 9 |
| Lights | 860 / 38 / 8 | 860 / 17 / 6 |
| Test: Watch keys | 1326 / 204 / 15 | 1054 / 153 / 11 |
| Test: Check keys | 887 / 113 / 9 | 985 / 91 / 9 (has the picture now) |
| Test: What fired | 860 / 54 / 5 | 860 / 31 / 5 |
| Settings | 1210 / 200 / 16 | 860 / 151 / 16, Firmware 860 / 45 / 5 |

After the polish round, Keys, Lowest point, Watch keys and Check keys are 860 px high too. The Lights
and Test rows above were counted before their new parts. In a small window (1000 x 700, 1366 x 768)
some pages still scroll a little.

## For the code

- `app/index.html`: the page and its script. `app/ui/app.css`: every look. `app/ui/shell.mjs`: toast,
  profile buttons, notes, the wizard's place. `app/ui/layout.mjs`: `placeKeys(layout)`, the one
  place that says where a key sits (x, y, w, h, knob). `app/ui/boards.mjs`: pictures for the
  Keychron, Lemokey and Wooting builds by USB name, made by `tools/gen_ui_boards.py`.
- `app/lightsui.mjs`: the Lights page. `app/rgbfx.mjs`: the firmware's light effects again in the
  program, for the picture. A change in `fw/src/rgb.c` must be made there too:
  `tests/rgbfx_check.mjs` compares the two light by light.
- `app/testreport.mjs`: the report for a support person. It holds counts per key, never the order
  of what was typed.
- The page scrolls inside `.app`, not the window. `ctx.mark(fn, who)` colours keys on the big
  picture (good, some, bad, done, part, ask); `ctx.page()` is the page now showing.
- `PAGES`, `GROUPS`, `KB_PAGES` (has the picture) and `goPage(leaf)` in `index.html`. Leaves are
  as before: `home keys keymap socd extras bygame print lowest practice light live check fired board`.
- A box for a maker goes in `#kbboxes` with its own id. The wizard may move it out and back.
- The wizard: `shell.addKb(hooks)` loads `addkb/index.mjs` or `addkb/addkb.mjs` and hands over
  `scan connectSoul link soul findAgain done`. `?boxes` in the address leaves it out: the older
  page tests use that.
- `?board=Keychron Q6 HE ISO (Soul)` gives the pretend keyboard that keyboard's keys.
- One surface: a panel on the page. Inside it, lines, not boxes. One accent; green, yellow and red
  only say good, careful, wrong.

## Keys and Game keys, second round

- **Keys:** "Change by pressing": press the key, then what it should be, and on to the next. The line
  above the palette lists what is no longer as it came, each with a Put back; two keys picked can
  swap. The palette has tabs, so every key can be found by looking.
- **Two jobs on one key, or a macro:** also double tap, and a macro recorder with your own times.
- **SOCD:** A + D and W + S are one click. A try-out follows the real keys and shows what the game
  would get with the rule picked, before it is saved. Which games allow it: `docs/GAME-RULES.md`.

## Rapid Trigger + (4.0)

Only when the keyboard has it (`docs/RAPID-TRIGGER-PLUS.md`); on older firmware nothing below shows
and no page changes.

- **Actuation**, under Rapid Trigger: one row (the name, a "?", the switch) and one line under it
  that says why the switch is greyed out, or what the picked key has learned. "Forget what this key
  learned" sits in the row once there is something to forget. "Off the floor only", for the whole
  keyboard, is one row in "More for these keys".
- **Test, Check keys:** a seventh row, "How much does the floor under a key give?" (the Pressure
  check; it shows on every firmware). The rows of that list are 10 px closer so that all seven fit
  1280 x 860 (`[data-panel=check] .lrow` in `app/ui/app.css`).
- **Heights at 1280 x 860, pretend 4.0:** the main controls and the switch are in the window. The
  page itself is 16 px higher than the window with a key picked and the switch off, 39 px with the
  one line under it, 61 px when that line needs two (a key whose let-gos were taken back, a stiff
  floor). Without Rapid Trigger + it is 0, and 36 px while something is not saved yet.
- **Pretend 4.1, a key whose floor gives little:** its line has one sentence more
  (`docs/CHANGES-4.1.md`), so it needs three lines, 21 px more than two, and four (42 px more) when
  let-gos were taken back as well. The longest one still ends inside the window, at 796 of 860 px,
  and inside its box (`tests/rtplus_ui.cjs`). The Pressure check's words for a stiff floor are other
  ones there, in the same places.

## Checked

`tests/layout_300_ui.cjs` and `tests/ui_layout_check.mjs`, and every older page test moved to the new
pages. All with a pretend keyboard in Chrome on Linux. Not run on Windows, nor with a real keyboard.
