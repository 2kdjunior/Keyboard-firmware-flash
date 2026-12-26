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
- **Words:** what a thing does is one line or a "?" note. The long reasons are in folds.

## Where things went

| 2.28 | 3.0 |
|---|---|
| Home: quick setups, games | Actuation, top row |
| Home: On the keyboard now | "On now" on the setup, "Everything that is on" under Actuation |
| Home: firmware, back to stock, other keyboards | Settings, Firmware. First screen with no keyboard |
| Settings: MadLions updater | Settings, Firmware |
| Remap, Lighting | Lights, a page of its own. The colour shows on the big picture |
| Sidebar profile list | Four buttons, top bar |
| Game setup "Typing" | Quick setup "Typing" (same numbers, it was there twice) |

Nothing you can set was removed. Two buttons changed what they do: **Competitive** now also turns
Lowest point mode off and takes Movement keys' Ultra Click back (before, it was greyed out then),
and its Undo puts both back.

## Size of each page (1280 x 860, pretend keyboard)

Height in px / words / controls showing. Keycaps are not counted.

@@TABLE@@

## For the code

- `app/index.html`: the page and its script. `app/ui/app.css`: every look. `app/ui/shell.mjs`: toast,
  profile buttons, notes, the wizard's place. `app/ui/layout.mjs`: `placeKeys(layout)`, the one
  place that says where a key sits (x, y, w, h, knob). `app/ui/boards.mjs`: pictures for the
  Keychron, Lemokey and Wooting builds by USB name, made by `tools/gen_ui_boards.py`.
- `PAGES`, `GROUPS`, `KB_PAGES` (has the picture) and `goPage(leaf)` in `index.html`. Leaves are
  as before: `home keys keymap socd extras bygame print lowest practice light live check fired board`.
- A box for a maker goes in `#kbboxes` with its own id. The wizard may move it out and back.
- The wizard: `shell.addKb(hooks)` loads `addkb/index.mjs` or `addkb/addkb.mjs` and hands over
  `scan connectSoul link soul findAgain done`. `?boxes` in the address leaves it out: the older
  page tests use that.
- `?board=Keychron Q6 HE ISO (Soul)` gives the pretend keyboard that keyboard's keys.
- One surface: a panel on the page. Inside it, lines, not boxes. One accent; green, yellow and red
  only say good, careful, wrong.

## Checked

`tests/layout_300_ui.cjs` and `tests/ui_layout_check.mjs`, and every older page test moved to the new
pages. All with a pretend keyboard in Chrome on Linux. Not run on Windows, nor with a real keyboard.
