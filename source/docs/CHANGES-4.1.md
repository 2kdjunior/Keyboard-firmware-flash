# Rapid Trigger + on a stiff floor (Soul HE 4.1.0: Soul 2.19, Soul AT32 1.22.0, 2026-12-30)

It holds everything of 4.0.0 (`CHANGES-4.0.md`). New is one thing in the firmware, and what the program says
about it: the pressure part of Rapid Trigger + now also works on a key whose floor gives little.

Asked for: the first try of 4.0 on a real keyboard showed, on one key, "This key's floor gives too little for
the pressure part. The off-the-floor part still works." The question was: "is there a way to get this to work
either way?"

There is, for a smaller gain, and with limits. Both are below. The feature as a whole is in
`RAPID-TRIGGER-PLUS.md`; its part "A floor that gives little" says the same in more words.

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). **4.1 has not run on a real keyboard.** Every number here comes from a made-up stem or a made-up finger on a
PC, or from the firmware file in an emulator. None was measured on a keyboard.

## In short

- **A key whose floor gives little has the pressure part too.** In 4.0 such a key had the off-the-floor part
  only. Now the pressure part reads the last moment before the key rises: the reading must fall clearly under
  where the hold kept it, by more than that key's own noise can do.
- **The gain is smaller than on a floor that gives.** The rule on the PC, with a stem that comes up the way a
  finger lets a key up: 3.5 to 4.4 ms before the usual rules. The finger model on the PC: 1.1 to 2.3 ms before
  plain Rapid Trigger at 0.1 mm, and less the more the reading drifts slowly (0.2 to 0.6 ms with a slow drift
  of one count). In the whole key pipeline on the PC the pressure part adds 0.6 to 2.3 ms to what the
  off-the-floor part gains by itself. On a floor that gives enough, 4.0's emulator runs had 4 to 8 ms.
- **Very quick let-gos on a rigid floor gain the least:** 0.8 to 1.3 ms before plain Rapid Trigger in the
  finger model. The finger is nearly gone before there is a last moment to read.
- **A key whose floor gives enough works as in 4.0.** The new way is taken when a hold pushes the reading
  too little for the old one. That is also so on a soft key while its resting place is not known well yet
  (its first let-gos, or after a quick tap), which catches some let-gos sooner than 4.0 and none later than
  the usual rules.
- **Nothing to switch on.** It is the same switch per key. A key that showed 4.0's line shows the usual line
  now, with one sentence about its floor.
- **It is still never later than Rapid Trigger alone,** and a let-go that was none is still taken back,
  counted, and makes the key stricter.
- **A firmware file can be built without it** where a chip has no room. The keyboard tells the program, and
  the program then says what 4.0 said.

## What the program says

Only on a keyboard whose firmware says that it has the new way. On 4.0, on a 4.1 file built without it and on
anything older, every word is as it was.

| Where | 4.0 | 4.1 |
|---|---|---|
| The line under the switch, a key whose floor gives little | This key's floor gives too little for the pressure part. The off-the-floor part still works. | The line every key has (proving itself, on, taken back), and at its end: This key's floor gives little, so the pressure part can only see the last moment before the key rises and gains less than on a floor that gives. |
| The same key after 64 let-gos or more, the pressure part still not on | the same line | This key's floor gives little, and the pressure part has found nothing to gain on it so far. The off-the-floor part still works. |
| The same, when it has seen some let-gos early | the same line | This key's floor gives little, and the pressure part has found too little to gain on it so far (5 of 12). The off-the-floor part still works. |
| Pressure check, a stiff floor | This key's floor is too stiff: only the off-the-floor part will help. Red on the picture | This key's floor is stiff. The pressure part can still read the last moment before the key rises, but the gain will be small. Yellow on the picture |
| Pressure check, enough only with a hard hold | The pressure part should work on this key only with a firm hold. | The pressure part should work on this key with a firm hold. With your normal hold it can still read the last moment before the key rises, but the gain will be small. |
| Pressure check, in a few words (the list, the status line) | too stiff; only with a firm hold | stiff (a small gain); enough with a firm hold |

The Pressure check's "?" and "How it decides" follow: "It sees that best when the floor under the key gives a
little" where 4.0 has "It can only see that when", and one more sentence on what a stiff floor means.

The program promises no number for a stiff floor. The only number in the line is the one the key itself
measured ("on, about 3.5 ms sooner").

"Off the floor only" still switches the pressure part off for the whole keyboard, the stiff floor's way too.

## Mended

Two things that 4.0 has too, in every file of 4.1 (also one built without the stiff floor's way):

- **"Forget" while a pressure let-go is being checked.** In 4.0 the key then stayed up for the rest of that
  hold. Now it is down again at once.
- **A let-go that is taken back, and the real one right after it.** When the pressure part lets a key go and
  takes that back, the hold settles again for 10 ms. In 4.0 a stem that left the floor in that time was let
  go by the usual rules only: the off-the-floor part missed it. Now the off-the-floor part is still there.
  (On a stiff floor 4.0 never came here, because it made no pressure call there. 4.1 does, so without this
  mend such a press would have let go 2.5 to 3 ms later than in 4.0.)

## How it decides

The pressure part of 4.0 went by a share: 62 % of what a hold pushes the reading had to be gone. Where a hold
pushes the reading by less than about six times what it wanders by itself, a share of it cannot be told from
that wander, and 4.0 never let such a key go by pressure.

4.1 asks such a key for something else. The key measures how far its own reading sways while it is held (the
quick noise, what drifts slowly, a restless finger), and a let-go is a drop of several times that: 6.25 sways
in the mean of about the last four readings (one a millisecond), or 13.75 sways in one reading with the
reading before it at least three quarters of that down too. With a calm key that is 1.5 counts in the mean or
3.2 counts in one reading. Those least sizes are fixed on purpose: a neighbouring key's magnet moves a reading
by about half a count.

The sway measure rises twice as fast as it falls (over about 128 readings up, 256 down). A measure that
followed every lull of the reading let a held key go in the next unrest: 7 times in 111 hours of made-up
holding on a rigid floor. Since then: none in 333 hours.

On a stiff floor that drop only comes in the last moment before the key rises, when nearly all of the push is
gone. So the key lets go a little sooner than the off-the-floor part would, not as much sooner as on a floor
that gives.

The rest is as in 4.0, with three things that a stiff floor needs:

- **Proving itself.** The pressure part starts by only counting, switches itself on for a key when it would
  have been right 12 times, and off again when it is wrong too often. "Right" is a let-go seen at least 2 ms
  before the stem left the floor. For one made the new way it is 1 ms, because there is less to be ahead by.
- **The check.** After a let-go made the new way it checks for twice the key's usual gain plus 4 ms (6 ms at
  least, 40 at most): if the reading has come back, or the stem is still on the floor when that time is over,
  the key goes down again by itself. That short check is for a key whose resting places lie close together,
  as the off-the-floor part asks. Where they lie far apart the resting place is not known, the call can come
  early in the let-go, and it has 4.0's longer check (twice the gain plus 8 ms, 16 at least).
- **One hold that reads more.** On a key that has learned a squash under 4 counts, a hold that happens to
  read enough for 4.0's share still lets go on no less than 6.25 sways.

## What it cannot do

- **A reading that does not move with the push at all cannot be read for pressure, by any firmware.** What is
  left to gain there is that the moment the stem starts to rise is seen sooner.
- **Very quick let-gos on a rigid floor gain little** (finger model, let-gos of 10 to 30 ms: 0.8 to 1.3 ms
  before plain Rapid Trigger; the off-the-floor part alone has 0.3 to 0.6 of that).
- **A reading that drifts slowly gains less.** The key measures that drift as sway and asks for more. Finger
  model, stiff floors, let-gos of 30 to 80 ms: 1.1 to 2.3 ms with no slow drift, 0.9 to 2.0 with a drift of
  0.3 counts, 0.7 to 1.3 with 0.5, and 0.2 to 0.6 with 1 count (where it takes 19 to 99 let-gos to prove
  itself).
- **A rigid floor with always reading on gains the least.** Always reading sees the stem leave the floor
  sooner by itself, so less is left for the pressure part. In the whole key pipeline on the PC it added 0.6
  to 1.1 ms on a floor that gives 0 counts and proved itself after 14 to 34 let-gos; on a floor that gives 2
  counts, 1.2 to 1.7 ms after 13 to 20 let-gos.
- **A reading shaken by something else can let such a key go for a moment.** A neighbouring key pressed hard,
  or a finger rolling on the cap, can move the reading as much as a finger that leaves. On the PC a shift of
  4 counts let the key go and put it down again within 9 ms; the firmware files in the emulators took
  6 to 17 ms, and the rule allows 40 at the very most. Each one is counted ("taken back") and the
  key gets stricter. And because the key measures how far its reading sways, shifts that keep coming stop
  being let-gos after the first one or two (8 more shifts on the PC: none let go; in the key pipeline 0 or 1
  of 8, and 3 in one run of 48). If they do not stop, the pressure part switches itself off for that key.
- **A reading that jumps about as far as the key's floor is wide reads as the stem leaving, as in 4.0.** That
  is the off-the-floor part, not the pressure part, and it has no taking back: the key is up for as long as
  the jump lasts. A level still counts as on the floor up to 12 times the key's noise and its spread off the
  seat, 11 to 13 counts on the made-up keys here. Side by side on the same readings (a rigid floor, noise of
  1 count, a jump of 120 ms with no change of the push, 1,600 jumps a size), the key was up for the whole
  jump in 0 jumps of 4 and of 6 counts in both versions, 13 of 8 counts in both, 184 of 10 counts against
  4.0's 187, 741 of 12 against 729, 1,479 of 16 against 1,460, and all of 24 counts against 1,584. 4.1
  changes nothing in that; what it adds are the short let-gos of the bullet above on the smaller jumps (209
  of 1,600 at 4 counts, 240 at 6, each down again within 11 ms; 17 ms on a floor that gives 2 counts). This
  was true of 4.0 and was not written down for it.
- **On a floor that gives a lot, a let-go can turn into a short press again.** Where a key's resting places
  lie far apart (a soft floor and let-gos of very different speed), a call can come early in a slow let-go
  and be taken back before the stem has left: the key is up for about 17 ms, down for a few, and up for good
  at the usual rules' time. On a made-up floor of 40 counts that was 1 tap in 5,760. 4.0 made no call in such
  a hold, so it had none, and it let go later there. Where the finger rests on the bottomed key before it
  lifts, both versions take calls back, 4.1 more often: 693 against 456 in 24,000 taps on that floor.
- **No other key is asked.** A key decides from its own sensor alone. A neighbour's press is not used to hold
  a let-go back: one key, its own reading, nothing else.
- **A test rig must lift the way a finger does.** A stem that jumps to full speed in the first instant leaves
  the pressure part next to nothing. Where a held key is read all the time that is under 1 ms, too little
  to count, and the pressure part stays off as in 4.0 (the MAD68 HE file and the X68 HE file with always
  reading, in the emulator: never on in 20 such taps). Where a key is read once a scan the same taps can
  count, and it came on at the 18th (the X68 HE file, read once every 1.2 ms). In none of those taps was a
  let-go later than without the switch, and nothing was taken back.

## For the protocol

All of it: `PROTOCOL.md` ("Rapid Trigger +") and `RAPID-TRIGGER-PLUS.md` ("The protocol").

- **Command 0xBF, the options byte in the answer ([2]): bit 7** (0x80, `SOUL_RTP_HAS_STIFF`) is set when this
  firmware has the pressure part on a stiff floor too. It is in the answer only. It is not an option and it is
  not saved. A set (0xBF with 2) still takes bit 0 alone and refuses a byte with bit 7. 4.0 has it clear.
- **A row, byte 15: `sway`.** How far the mean of the last few levels wanders under the held level in a hold on
  a stiff floor, as a long mean that goes up over about 128 levels and comes down over about 256, in 1/64
  of a count. It was always 0 in 4.0. 64 (one
  count) after a forget.
- **A row, byte 17 (bits): bit 5** (32) says that this press's pressure call was made the stiff floor's way.
  **Bit 6** (64) says that a call of this press was taken back and the hold is settling again.
- **`"SOUL_RTP_STIFF": "0"`** in a build's `keyboard.json` leaves the new way out. Such a file behaves as 4.0,
  but for the two mends above, and has bit 7 clear. No file of 4.1 is built that way.
- **INFO byte 24 is 12** (Soul 2.19). Bytes 30 and 31 are as in 4.0. No new command, no new settings byte:
  the settings keep their version.
- **The program** reads bit 7 as `hasStiff` and keeps it out of `options`, so a backup holds 0 or 1 on either
  firmware and a backup of 4.1 goes onto 4.0 as it is. It never sends bit 7: the one place that writes the
  options byte takes it off, and the pretend keyboard refuses it as the firmware does.

## Checked

Nothing on a real keyboard. On the PC:

- **The rule** (`core/test_rtp.c`; a made-up stem, a reading that wanders by 1 count):
  - A floor that gives 2 counts, a stem that comes up from rest the way a finger lets a key up (4 mm in 30 ms,
    slowly at first): the pressure part is on after 15 taps and lets go 4.4 ms before the usual rules (3.5 at
    least). Nothing is taken back. A hold of 20 s is never let go.
  - A floor that gives 0 counts: on after 15 taps, 3.5 ms before the usual rules.
  - A stem that jumps to full speed in the first instant (4 mm in 10 ms, a straight line): under 0.1 ms, too
    little to count. The pressure part stays off, as in 4.0.
  - A reading that shifts by 4 counts with no change of the push: the key lets go and goes down again after
    about 8 ms. It is counted. 8 more such shifts: none lets the key go, because the key has measured the
    sway by then. After 40 calm taps the sway is down again and the gain is 3.4 ms.
  - "Forget" sent while a pressure let-go is being checked: the key is down again at once.
  - Quick taps, held just long enough for the pressure part to know the hold (29.5 to 46 ms): 34 of 34 let
    go sooner than the usual rules.
  - A let-go taken back and the stem lifting 10 to 22 ms after the shift that caused it: 13 of 13 still let
    go before the usual rules (2.1 to 2.7 ms), by the off-the-floor part.
  - A floor that gives 40 counts, 24 keys with taps of every kind (a resting place that moves by a count from
    tap to tap, pushes of different strength, let-gos of 2 to 27 ms): 1 let-go of 5,760 is taken back (4 with
    the short check on every stiff-way call), and none is later than the usual rules.
- **The rule alone, held keys and plain taps** (run by hand for this release; a reading that wanders by 1.5
  counts and drifts slowly by 0.3):
  - 400,000 s of holding (500 holds of 20 s on each of 40 keys) on a floor that gives 0, 2 and 4 counts: no
    held key let go. 333 hours in all.
  - 800,000 taps on each of the three floors, with a forget every 200 taps: no key let go during a hold.
- **Side by side with 4.0** (4.0's rule and 4.1's on the same made-up readings, each tap from the same
  learned state; 24,000 taps a run on floors that give 0, 1, 2, 3, 4, 5, 6, 8, 12, 20 and 40 counts and on
  floors picked at random; run by hand for this release, not a part of `tools/test_all.py`):
  - 4.1 built without the stiff floor's way: no tap later than 4.0 in 72,000, and what was taken back is
    the same.
  - Plain taps: no tap later than 4.0 on any floor but the one of 4 counts (7 taps, by 2.5 ms on average and
    5 at most) and 1 tap on the random floors. Sooner than 4.0: 521 taps of 24,000 on the rigid floor (by
    1.0 ms on average), 3,788 on 2 counts (1.2 ms), 5,901 on 6 counts (2.4 ms), 14,037 on 40 counts (5.1 ms).
    Taken back: 0 to 10 a run against 4.0's 0 to 2 on floors up to 6 counts, and none on 20 and 40 counts.
  - A push that eases and comes back during the hold: at most 5 taps a run later than 4.0. Taken back about
    as often as in 4.0 (519 against 499 on 6 counts, 1,315 against 1,300 on 8, 507 against 504 on 12).
  - A finger that rests on the bottomed key for up to 60 ms before it lifts: at most 17 taps a run later than
    4.0, by up to 27 ms (calls that 4.0 did not make and that were taken back). Taken back more often than
    in 4.0 on soft floors: 457 against 364 on 20 counts, 693 against 456 on 40.
  - "Off the floor only", floors of every kind: at most 11 taps in 24,000 later than 4.0, by one reading
    (1.2 ms at most). The key's noise measure stands still while a call is checked, which moves the
    off-the-floor part by a reading either way; about as many taps are a reading sooner for the same reason.
  - In no tap of any run is the let-go later than the usual rules.
  - A key that reads up while the push is still on the floor: never with plain taps or a resting finger, on
    any floor, in either version. With a push that eases, both do it about equally (on 6 counts 3,079 ms in
    all against 4.0's 3,056, 23 ms in the worst tap), and neither on floors that give 4 counts or less.
- **The finger model** (`core/bench/rtp_bench.c`; a reading that wanders by 1.5 counts):
  - Stiff floors (1 and 3 um a newton), let-gos that take 30 to 80 ms: 1.1 to 2.3 ms before plain Rapid
    Trigger at 0.1 mm, on after 13 to 19 let-gos, no wrong call in 1,600 let-gos. With slow noise added to
    the reading: 0.9 to 2.0 ms at 0.3 counts, 0.7 to 1.3 at 0.5, 0.2 to 0.6 at 1 count (on after 19 to 99
    let-gos, wrong calls 0 to 0.4 %).
  - Very quick let-gos (10 to 30 ms) on a rigid floor: 0.8 to 1.3 ms, on after 17 to 26 let-gos.
  - Holds of 200 s each, calm, normal and restless, with and without slow noise: no held key let go on the
    stiff floors.
- **The whole key pipeline** (the scan, the filter and the key rules as the firmware has them, with the
  MAD Light 60's wiring; `fw/keyboards/soul-at32/tests/sa_rtplus_run.sh`, here with six seeds, each with
  64 taps a part):
  - Held for 20 s, 12 holds on each of a rigid floor and one that gives 2 counts, with always reading on and
    off (48 holds): no key changed.
  - Always reading off: the pressure part is on after 13 to 15 let-gos (13 to 17 after a forget) and adds
    1.7 to 2.1 ms to the off-the-floor part's own gain on the rigid floor, 1.9 to 2.3 ms on 2 counts.
  - Always reading on: on after 13 to 19 let-gos on 2 counts (13 to 20 after a forget), adding 1.2 to 1.7 ms;
    on after 14 to 34 on the rigid floor (17 to 28 after a forget), adding 0.6 to 1.1 ms.
  - A reading shifted by 4 counts, 8 times: 0 or 1 let the key go (3 in one run of 48), each down again
    within 9 ms, and the pressure part was still on afterwards.
- **The program**, against a pretend keyboard that answers as 4.0, as 4.1, and as a 4.1 file built without
  the new way (`app/tests/rtplus_check.mjs`, `rtplus_ui.cjs`, `pressurecheck_check.mjs`,
  `pressurecheck_ui.cjs`): the words above on each of the three; bit 7 is read and never sent; a backup of
  either firmware goes onto the other; and on 4.0 the line under the switch is the same as before (27,648
  made-up rows of every kind, compared with the 4.0 program's own wording).

**The firmware files themselves, each in its chip's emulator** (made-up keys, 1 count of noise a reading, a
stem that comes up from rest in 30 ms):

- **The MAD68 HE file and the X68 HE file** (`check_40_rtplus_emu.py`; the X68 with always reading, and
  read once a scan):
  - A floor that gives 2 counts: the pressure part is on after 13 to 16 let-gos and lets go 1.76 ms (MAD68),
    1.89 ms (X68, always reading) and 2.48 ms (X68, once a scan) sooner than "off the floor only" does,
    0.9 ms at least. A floor that gives 0 counts: on after 13 to 18 let-gos, 1.52, 1.89 and 2.25 ms sooner.
  - No let-go later than without the switch, every press at the same scan, nothing taken back.
  - Held still for 20 s on each floor: no change, nothing counted.
  - A reading shifted by 4 counts, 8 times: the first shift lets the key go (down again after 7.2 to 9.1
    ms), the next seven do not. Read once a scan: none of 8 at 4 counts, the first of 8 at 8 counts (down
    again after 9.6 ms).
  - A scan with the stiff key held takes 156 to 344 instructions more than without the switch (1.0 to 2.0
    us; 0.39 % of the MAD68's scan, 0.08 to 0.17 % of the X68's), about what a soft key costs (144 to 302).
    With nothing pressed: 0 to 2 instructions.
- **Every chip family** (`fw/tests/rtp/check_rtp_emu.py`, 17 builds: `keychron-q1he-ansi`,
  `soul-at32-nuphy`, `soul-ch32v`, `soul-ch32v-96k`, `soul-ch58x`, `soul-hpm`, `soul-m480`, `soul-n32h`,
  `wooting-60he-plus`, `wooting-80he`, and the any-keyboard files `soul-any-gd32f303`, `soul-any-stm32f401` and
  `soul-any-stm32f405`, each full and small, and `soul-any-n32g43x-small`):
  - A floor that gives 2 counts: on after 13 to 17 let-gos, 1.25 to 4.48 ms sooner than "off the floor
    only". A floor that gives 0 counts: on after 13 to 23 let-gos, 1.08 to 3.30 ms sooner.
  - In no tap is the let-go later than the usual rules, and no key reads down while they have it up.
  - Held still for 6 s, two keys a build (34 holds): no change, nothing counted.
  - A reading shifted by 4 counts, 8 times a key: 0 to 3 of 8 let the key go (41 of 272 shifts in all),
    each down again after 6.2 to 16.5 ms. That is the check's time: twice the key's gain plus 4 ms, or plus 8 ms (16 at
    least) where the key's resting places lie apart. The four small any-keyboard files read a key only a
    few times a level, so their sway reads higher (25 to 32 after a still hold, 7 to 14 on the other
    builds) and it takes more to make such a key call: of their 8 keys one was let go by a shift of 4
    counts, one by 8, one by 16, and five by none of them (both keys of `soul-any-gd32f303-small` and of
    `soul-any-n32g43x-small`, one of `soul-any-stm32f401-small`). On `soul-ch58x` the rigid key answered
    only to 16 counts, 5 times of 8.
  - A shift of 16 counts was read as the stem leaving the floor once on `soul-ch58x` and once on
    `soul-any-n32g43x-small`: the key was up for the rest of the shift and nothing was counted. That is the
    off-the-floor part's limit above, as in 4.0.
  - The key's sway reads 20 to 61 (in 1/64 of a count) after a run of taps and 7 to 32 after a still
    hold of 6 s. In a run of taps the drain of every let-go is in it, and the sway comes down half as fast
    as it goes up, so a key that is tapped asks for a little more than one that is held.
  - Scan time while such a key is held: 0.998 to 1.017 times the scan without the switch on 16 of
    the builds (a soft key: 0.998 to 1.023). On the Keychron Q1 HE file the check read 3.9 % more, from 12
    holds against 4. Measured over 60 holds with the pressure part on and 36 without the switch (run by
    hand for this release), a scan takes 498.0 us against 488.6: 1.9 % more on average and 1.1 % in the
    middle hold. Counted by function in calm holds, the rule and its call take about 480 instructions
    of a scan's 27,000 for the held stiff key and 370 for a held soft key; the stiff floor's way is
    about 30 of them, the rest is 4.0's. What makes one hold longer than another there is not the
    switch: in some holds the readings of keys at rest leave their quiet range and get the whole
    work, which lengthens a scan by up to 15 %, with the switch (20 of 60 holds) and without it (8 of
    36). With no such key held a scan costs nothing more.

**No firmware file is built without it.** Every file that has Rapid Trigger + has the stiff floor's way
too (the files without Rapid Trigger + are the same as in 4.0). All 87 files build. The fullest ones:
`soul-any-at32f405` 12 bytes of flash left, `soul-ch32v-mchose` 208, MAD Light 60 HE 312, RongYuan (X68
HE) 456, W669 1,068. The small any-keyboard files are 64,076 to 65,152 bytes, of 65,536 at most.

## What is not proven

- **Whether it gains anything on a real keyboard.** Every gain above is a model's. A real finger may leave a
  shorter last moment than the model's, or none.
- **How often a real reading is shaken enough to let a key go.** The fixed sizes were chosen against a
  neighbouring key's magnet, taken as about half a count. How much it is on a real keyboard was not measured
  for this.
- **Whether the key that showed 4.0's line gains from it.** This work had nothing of that key but the line.
- **How it feels.** A let-go that is taken back after a few milliseconds may be felt in a game or not.

What would tell the most, on the keyboard that showed the line: turn the switch on for that key, play for a
few minutes, and read the line under the switch. "Pressure part: on, about N ms sooner" is the gain the key
measured for itself. "Has found nothing to gain on it so far" means the new way has not helped that key, and
"Taken back" with a number that keeps growing means it lets go when it should not.
