# Every setting adjusts itself (Soul HE 4.0.0: Soul 2.18, Soul AT32 1.21.0, 2026-12-29)

It holds everything of 3.3.0 (`CHANGES-3.3.md`). New is the firmware, and what the program shows of it.

Asked for: "all settings that the user enables to change automatically whilst they are playing, like what lowest
point does but for every setting", Lowest point mode that "records the data from all key presses" and always tends
"towards a lower actuation point", Always reading "the best it can possibly be", and Rapid Trigger +.

Three parts, built side by side and joined here: the learner (this document), always reading and the setup file
(`ALWAYS-READING.md`), and Rapid Trigger + (`RAPID-TRIGGER-PLUS.md`).

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). The first try of 4.0 on a real keyboard is noted in `CHANGES-4.1.md`. Every number on this page comes from made-up players on a PC (a model of a finger
and a noisy sensor, not recordings of people), or from the real firmware image in an emulator.

## In short

- **One new switch per profile: "Let every key adjust itself"** (Key Print > Lowest point mode). It is off until you
  turn it on. With it on, every key keeps tuning the numbers of the features that are on for it, while you play.
  It never switches a feature on or off, and a choice that has no number (the SOCD rule) stays as you chose it.
- **Lowest point mode learns three things per key now, not one:** how fast a press must be, where a slow press
  fires (down to 0.2 mm, was 0.4), and how far the key rises before it lets go. Each one steps lower after 32 clean
  presses and steps back the moment it costs a misclick.
- **It remembers what went wrong.** The fastest brush, the deepest resting finger and the biggest bounce a key has
  seen are kept on the keyboard. No value steps lower than what those allow, so the same misclick is not learned
  twice.
- **Made-up players, new learner against 3.3.0's** (about 650,000 presses): a press fires after 4.68 ms on average
  (was 5.53), 2 presses never fired (was 132), 3,636 brushes fired (was 3,966), no resting finger fired (as before),
  4 extra presses from a bouncing finger (was 931), a key lets go after 0.88 ms (was 1.54).
- **Always reading: each key learns how surely you press it** and stops waiting before a press near the top.
  First press with the default settings, 3.3.0 to 4.0: MAD68 HE 0.95 to 0.35 ms, MAD Light 60 HE 0.75 to 0.48,
  X68 HE 1.69 to 1.51. It is kept with the other learned values.
- **Held keys leave the readings to the key that moves.** Two other keys held, Rapid Trigger 0.1 mm, 150 mm/s:
  the X68 HE lets go after 0.20 ms (was 1.01) and presses again after 0.25 ms (was 1.50).
- **Rapid Trigger +: a held key lets go when your finger eases off it, before the key has risen.** A switch per
  key under Rapid Trigger, off until you turn it on, for up to 8 keys of a profile. Never later than Rapid Trigger
  alone. Made-up finger on the real MAD68 HE and X68 HE files in an emulator: 6.5 ms sooner when the push goes in
  15 ms, 4 ms sooner when it goes in 8 ms, where the floor under the key gives enough. Whether a real floor does
  is not known: the new Pressure check (Test > Check keys) measures it.
- **The key finder moved into a setup file** on the three fullest keyboard files (MAD Light 60 HE and the other
  MadLions V2, RongYuan case-free, W669). It runs once, when Soul is put on a keyboard; the everyday file is the
  one you play with. That freed the 7 KB all of the above needed.

## What adjusts, setting by setting

With "Let every key adjust itself" on in a profile:

| The key has | What it tunes | Between |
|---|---|---|
| Intent Trigger or Ultra Click | It plays as a Lowest point key: the speed a press needs, and the point where a slow press fires | 9 speed steps; 0.2 to 0.8 mm |
| Rapid Trigger | How far it rises before it lets go, and sinks before it presses again: your own distance, made finer or wider | never finer than 0.05 mm, never made wider than 0.45 mm |
| An early press without Rapid Trigger | How far it rises before it lets go (the lift) | the same |
| Neither (a plain key) | Its actuation point. It starts at 0.6 mm, or at your own point if that is lower, and never fires deeper than your own point | 0.2 mm to your own point (0.8 mm at most) |

Not changed by it: which switches are on, the SOCD rule, Quick Stop, tap and hold times, dead zones, the keymap, and
layer and menu keys. A locked profile changes nothing at all. With Lowest point mode itself on, every key plays as a
Lowest point key as before, whatever this switch says.

**A plain key set deeper than 0.6 mm fires at 0.6 mm as soon as the switch is on.** That is what "tend towards a
lower actuation point" asks for, and it is the one thing the switch changes before it has learned anything.

**A plain key never fires deeper than the point you set.** It plays at the lower of your point and what it learned,
so a key you set lower later follows at once, and a key you set under 0.2 mm stays where you set it. Misclicks on
such a key make it slower to try a step lower, but they do not push it past your point: how deep that key may go
is your choice. (A Lowest point key is different: there misclicks do take the slow-press point deeper, up to
0.8 mm, as before.)

The learned values are one set per key, shared by all profiles, as in 3.3.0. "Reset all" forgets them.

They are kept on the keyboard. Two keyboard files have no room for the new ones (a settings space of 2 KB:
`soul-n32g` and the movable N32G43x file): there the let-go distance, the usual depth and what a key has seen
start again when the keyboard is unplugged, and the program's table says so. The speed step and the slow press
point are kept there as before.

## How the learner decides

1. **A step lower takes 32 clean presses** of that key, for each of the three values by itself.
2. **A misclick takes the step back at once** when the value is under where the key started, or within 32 presses
   of a step lower. The next try then takes four times as long (128, 512, 2,048 presses). A step that holds makes
   the key less careful again.
3. **Over its start a value comes back after 256 clean presses**, as in 3.3.0. (Letting what the key had seen hold
   it there made players who brush keys often 0.9 ms slower, and lost presses.)
4. **What a key has seen holds its values clear of it before it fires anything:** the slow press point stays
   0.13 mm over the deepest resting finger (up to 0.6 mm), the let-go distance stays over the biggest bounce by a
   third of it (0.02 to 0.05 mm). What was seen fades, one step every 512 presses (a resting finger: every 4,096).
5. **A bounce is small.** A key that rises more than 0.45 mm and is pressed again is a second press, however quick.
   (Found by the firmware's own delay check: its quick double presses had widened the let-go distance to its
   most, and keys let go 3.5 ms late.)
6. **Letting go is quick on a careful key too.** Until now the speed a lift needed followed the speed a press
   needed, so a key that had learned to be strict also let go late (95 of 100 within 21 ms without Rapid Trigger).

## What got worse, or did not get better

- Made-up players who brush 2 % of their strokes fire 0.15 ms later on home keys than with 3.3.0, for 9 % fewer
  brushes that fire.
- Brushes that come only once in 300 to 1,000 presses fire a little more often: 10 of 14, was 6.
- The learner cannot tell a press that was meant from one that was not. It goes by what a stroke looks like:
  how deep, how fast, how long. The "missed it" and "misclick" keys of the Fn menu still tell it directly.
- Always reading's shorter wait lets a few more brushes press: with one brush in three strokes, 9 of 100 on the
  MAD68 HE (was 8) and 10 of 100 on the MAD Light 60 HE (was 9).
- One set of learned values per key serves all profiles. A key that is a plain key at 0.2 mm in one profile
  starts its slow press point there in another profile's Lowest point mode too.
- "What fired" shows the strokes of a key that adjusts itself as ordinary strokes, without what the learner
  changed, unless Lowest point mode is on.
- The Soul for any N32G43x keyboard has no gamepad any more. What the keys learn took 2.9 KB, and behind an
  updater that starts Soul at 0x08005000 that file had 140 bytes left. The other choice was the small Soul
  there, without Lowest point mode.

## Always reading and the setup file

Written up in `ALWAYS-READING.md` ("New in 4.0") and in `AT32-KEY-FINDER.md` ("Two files"), `CASE-FREE.md`
and `W669.md`.

- A press near the top waits a moment to see whether the finger presses or only brushes the key. Each key now
  counts its clean presses: after 48 the wait is half as long, after 96 a quarter (keyboards with a slow scan:
  half at most). A touch that was nearly a press takes 64 away. No key ever waits longer than in 3.3.0.
- While one key moves, keys that are only held are read once a scan and not in between.
- Soul AT32 comes as two files where room is short. The program puts the setup file on a fresh keyboard, lets
  it find the keys, and follows with the everyday file. An update of a keyboard that already knows its keys
  takes the everyday file alone. The everyday file refuses the finder; the program knows which one a keyboard has.

## Rapid Trigger +

All of it is in `RAPID-TRIGGER-PLUS.md`: what it is, how to use it, what is proven, the protocol (command `0xBF`,
key flag bit 3, INFO bytes 30 and 31).

- Each key with the switch learns by itself in about 13 let-gos, in the keyboard's memory only. It forgets when
  the keyboard loses power. A wrong call (you ease off and push again) puts the key down again and makes that key
  stricter.
- It runs after the learner in the scan, so the learner goes by what the usual rules decided, and a key that lets
  go early by pressure is not taken for a bouncing finger. Fn + K (forget what a key learned) forgets it too.
- A locked profile stops its learning as it stops the learner's. The key still works.
- Left out, no room: the Soul for any N32G43x keyboard (its small Soul has it) and the small Soul for the
  AT32F405. The program hides the switch there.

## Room

With all three parts in, 6 of the 87 files no longer fitted. None lost a feature for it:

| File | Short by | What gave |
|---|---|---|
| Soul for any AT32F405 keyboard | 12 bytes of flash | two parts that read no keys are built for size |
| RongYuan case-free (X68 HE and others) | 96 bytes | three such parts |
| MAD Light 60 HE start-up test file | 648 bytes | built like the everyday file |
| CH32V, 96 KB RAM | 2,120 bytes | built like the other CH32V files with a maker's updater |
| MCHOSE (research file, not offered) | 1,280 bytes | six more such parts |
| Keychron Q6 HE ANSI | 448 bytes of RAM | the default profile is made in the memory of the measured noise, as on the ISO and JIS files |

The Soul for any keyboard of a chip grew by 6 to 7 KB (AT32F405 131,952 to 138,740 bytes, STM32F405 107,020 to
113,420, STM32F401 106,660 to 113,068, GD32F303 97,364 to 103,808). A keyboard that Soul HE learned gets the full Soul only when
its maker's firmware is at least that long, because nothing longer could be put back. One whose own firmware is
shorter gets the small Soul, which has no Lowest point mode.

Least room left now: MCHOSE 100 bytes, MAD Light 60 HE 656, RongYuan case-free 856, W669 1,484. The next
firmware feature needs room made first on those.

## The program

- Actuation has the Rapid Trigger + switch under Rapid Trigger, and Test > Check keys has the Pressure check.
- Key Print > Lowest point mode has the new switch, with one line under it. The table of keys shows three more
  columns: "Lets go after", "Usual depth" and "Why not lower" (on trial, held by a brush, held by a resting finger,
  held by the finger's bounce, at its lowest, or how many clean presses are left).
- Backups and share codes carry the switch. A backup from 3.3.0 or older leaves it as it is.
- With firmware older than 2.18 the card says that the keyboard needs the update, and the switch stays off.
- Nothing else on the pages moved. Record and tune stays its own tab: it is for profiles without learning, for
  SOCD advice and for practice.

## For the protocol

`0xB5` mode 3 sets the switch for a profile, and its answer says which profiles have it. `0xBB` reads what each key
learned beyond 3.3.0: the let-go distance, the usual depth, how careful it is, and what it has seen. The settings
keep version 5: the new values live in a block of their own at the end of the settings space, 7 bytes a key.
All of it: `PROTOCOL.md`.

## Found on the way, in code that had not shipped

A second, independent read of the learner's firmware code and the firmware's own checks found these before
anything was built for release:

- A locked profile still let a key's let-go distance grow. Locked now changes nothing.
- In a locked profile a key's 32nd clean press still noted "on trial", so one shallow press after the lock took a
  step back the key had never taken. Found by playing the MAD68 HE file in the emulator.
- A plain key set under 0.2 mm fired at 0.2 mm with the switch on, and a key set lower after the switch came on
  did not follow. Found the same way.
- The misclick and "missed it" keys did not reach a key that adjusts itself outside Lowest point mode.
- The misclick key pressed on the keyboard never found a key that had fired without an early press: its own
  press, and Fn's before it, took that key's place in the record. Only the same command sent by the program worked.
- A half lift that did not let the key go, and the delay check's quick double presses, were taken for a
  bouncing finger and widened the let-go distance step by step.
- A learned let-go distance more than 0.45 mm finer than the key's own was dropped at power-up.

## Checks

All on the PC, 2026-12-29, `tools/test_all.py`, on the three parts joined:

- **Firmware, 303 checks** (core, host, build, emulator, and the long ones): all pass. 300 in their full run. The
  other three: the N32G research file (`soul-n32g`, not bundled) was 192 bytes of RAM over with Rapid Trigger + and
  is built without it now; one emulator check judged a let-go by two taps where the same tap lands up to 3 ms apart
  by itself (`soul-any-gd32f303-small`, before the join too), and taps more now: 4.86 ms with Rapid Trigger +,
  4.98 ms without; and Soul Instant's whole-board check, skipped for want of a newer emulator library, was run
  with it.
- **Program, 172 checks, and the desktop's 16:** all pass. 171 of the 172 in their full run; the last one is the
  layout check, which did not know that the Rapid Trigger + switch is greyed out until a key is picked. That run
  was the second. The first was stopped after 105 checks with six failed: in two the pretend keyboard still called
  its firmware 2.17, so every page offered it an update; one was a "?" note that opened 2 px from the window's top
  edge in a very small window (repaired); two checks did not know 4.0's files yet (the setup file, the larger
  any-keyboard file); and one needed the repository's tags, which that checkout lacked.
- All 104 firmware files built from the sources, compared byte for byte with the ones in the program.
- The try-out .exe: packed, started, hidden in the tray and closed with Electron on Linux. Not on Windows.
- The learner on the real MAD68 HE file in the emulator: 14 steps (`check_218_adjust_emu.py`). It found four of the
  faults in the list above that the PC checks had missed.

## What only the keyboard can confirm

Everything. In this order it would tell the most:

1. Does a key that adjusts itself feel quicker after an evening of play, and does it misclick?
2. Does "Why not lower" name what you would name: the key you rest a finger on, the one you brush?
3. Unplug and plug in: are the learned values still there (Show what each key learned)?
4. MAD Light 60 HE, a MadLions V2, a RongYuan case-free keyboard or a W669: does the update from 3.3.0 keep the
   key setup, and does a fresh install find the keys with the setup file and then follow with the everyday one?
5. The Pressure check (Test > Check keys): does the floor under your keys give enough for Rapid Trigger +, and
   does a key with the switch let go sooner without ever letting go by itself?
