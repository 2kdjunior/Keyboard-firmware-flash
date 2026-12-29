# Rapid Trigger + on a stiff floor (Soul HE 4.1.0: Soul 2.19, Soul AT32 1.22.0, 2026-12-30)

It holds everything of 4.0.0 (`CHANGES-4.0.md`). New is one thing in the firmware, and what the program says
about it: the pressure part of Rapid Trigger + now also works on a key whose floor gives little.

Asked for: the first try of 4.0 on a real keyboard showed, on one key, "This key's floor gives too little for
the pressure part. The off-the-floor part still works." The question was: "is there a way to get this to work
either way?"

There is, for a smaller gain, and with limits. Both are below. The feature as a whole is in
`RAPID-TRIGGER-PLUS.md`; its part "A floor that gives little" says the same in more words.

**4.1 has not run on a real keyboard.** Every number here comes from a made-up stem or a made-up finger on a
PC, or from the firmware file in an emulator. None was measured on a keyboard.

## In short

- **A key whose floor gives little has the pressure part too.** In 4.0 such a key had the off-the-floor part
  only. Now the pressure part reads the last moment before the key rises: the reading must fall clearly under
  where the hold kept it, by more than that key's own noise can do.
- **The gain is smaller than on a floor that gives.** The rule on the PC, with a stem that comes up the way a
  finger lets a key up: 3.4 to 4.4 ms before the usual rules. The finger model on the PC: 1.1 to 2.5 ms before
  plain Rapid Trigger at 0.1 mm. In the whole key pipeline on the PC the pressure part adds 0.5 to 2.5 ms to
  what the off-the-floor part gains by itself. On a floor that gives enough, 4.0's emulator runs had 4 to 8 ms.
- **Very quick let-gos on a rigid floor gain nothing more than in 4.0.** The finger is gone before there is a
  last moment to read. The pressure part then stays off for that key, and the program says so.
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

On a stiff floor that drop only comes in the last moment before the key rises, when nearly all of the push is
gone. So the key lets go a little sooner than the off-the-floor part would, not as much sooner as on a floor
that gives.

The rest is as in 4.0. The pressure part starts by only counting, switches itself on for a key when it would
have been right 12 times, and off again when it is wrong too often. After a let-go made the new way it checks
for twice the key's usual gain plus 4 ms (6 ms at least, 40 at most): if the reading has come back, or the
stem is still on the floor when that time is over, the key goes down again by itself.

## What it cannot do

- **A reading that does not move with the push at all cannot be read for pressure, by any firmware.** What is
  left to gain there is that the moment the stem starts to rise is seen sooner.
- **Very quick let-gos on a rigid floor gain nothing more than in 4.0** (finger model: 0.3 to 0.6 ms, as
  before). The pressure part never proves itself there and stays off.
- **A rigid floor with always reading on gains the least.** Always reading sees the stem leave the floor
  sooner by itself, so less is left for the pressure part: in the whole key pipeline on the PC it added 0.5
  to 1.4 ms there and mostly did not prove itself within 40 taps. To prove itself it must be 2 ms ahead of
  the off-the-floor part, 12 times.
- **A reading shaken by something else can let such a key go for a moment.** A neighbouring key pressed hard,
  or a finger rolling on the cap, can move the reading as much as a finger that leaves. On the PC a shift of
  4 counts let the key go and put it down again after about 9 ms. Each one is counted ("taken back") and the
  key gets stricter. And because the key measures how far its reading sways, shifts that keep coming stop
  being let-gos after the first one or two (8 more shifts on the PC: none let go). If they do not stop, the
  pressure part switches itself off for that key.
- **No other key is asked.** A key decides from its own sensor alone. A neighbour's press is not used to hold
  a let-go back: one key, its own reading, nothing else.
- **A test rig must lift the way a finger does.** A stem that jumps to full speed in the first instant gains
  under 2 ms, which is too little to count, so the pressure part stays off as in 4.0.

## For the protocol

All of it: `PROTOCOL.md` ("Rapid Trigger +") and `RAPID-TRIGGER-PLUS.md` ("The protocol").

- **Command 0xBF, the options byte in the answer ([2]): bit 7** (0x80, `SOUL_RTP_HAS_STIFF`) is set when this
  firmware has the pressure part on a stiff floor too. It is in the answer only. It is not an option and it is
  not saved. A set (0xBF with 2) still takes bit 0 alone and refuses a byte with bit 7. 4.0 has it clear.
- **A row, byte 15: `sway`.** How far the mean of the last few levels wanders under the held level in a hold on
  a stiff floor, as a long and exact mean (128 levels), in 1/64 of a count. It was always 0 in 4.0. 64 (one
  count) after a forget.
- **A row, byte 17 (bits): bit 5** (32) says that this press's pressure call was made the stiff floor's way.
  **Bit 6** (64) says that a call of this press was taken back and the hold is settling again.
- **`"SOUL_RTP_STIFF": "0"`** in a build's `keyboard.json` leaves the new way out. Such a file behaves as 4.0,
  but for the two mends below, and has bit 7 clear. No file of 4.1 is built that way.
- **INFO byte 24 is 12** (Soul 2.19). Bytes 30 and 31 are as in 4.0. No new command, no new settings byte:
  the settings keep their version.
- **The program** reads bit 7 as `hasStiff` and keeps it out of `options`, so a backup holds 0 or 1 on either
  firmware and a backup of 4.1 goes onto 4.0 as it is. It never sends bit 7: the one place that writes the
  options byte takes it off, and the pretend keyboard refuses it as the firmware does.

## Checked

Nothing on a real keyboard. On the PC:

- **The rule** (`core/test_rtp.c`; a made-up stem, a reading that wanders by 1 count):
  - A floor that gives 2 counts, a stem that comes up from rest the way a finger lets a key up (4 mm in 30 ms,
    slowly at first): the pressure part is on after 16 taps and lets go 4.4 ms before the usual rules (3.6 at
    least). Nothing is taken back. A hold of 20 s is never let go.
  - A floor that gives 0 counts: on after 26 taps, 3.4 ms before the usual rules.
  - A stem that jumps to full speed in the first instant (4 mm in 10 ms, a straight line): under 0.1 ms, too
    little to count. The pressure part stays off, as in 4.0.
  - A reading that shifts by 4 counts with no change of the push: the key lets go and goes down again after
    about 9 ms. It is counted. 8 more such shifts: none lets the key go, because the key has measured the
    sway by then. After 40 calm taps the sway is back at its least and the gain is 4.4 ms again.
  - "Forget" sent while a pressure let-go is being checked: the key is down again at once.
  - Quick taps, held just long enough for the pressure part to know the hold (29.5 to 46 ms): 34 of 34 let
    go sooner than the usual rules.
  - A let-go taken back and the stem lifting 10 to 22 ms after the shift that caused it: 13 of 13 still let
    go before the usual rules (1.8 to 2.7 ms), by the off-the-floor part.
- **Side by side with 4.0** (4.0's rule and 4.1's on the same made-up readings, each tap from the same
  learned state; 24,000 taps a run; run by hand for this release, not a part of `tools/test_all.py`):
  - 4.1 built without the stiff floor's way: no tap later than 4.0 in 72,000, and what was taken back is
    the same.
  - Floors that give 12 counts or more: no tap later than 4.0; many sooner.
  - Floors that give 0 to 3 counts, and floors of every kind with "Off the floor only": at most 16 taps in
    24,000 later than 4.0, by one reading (1.2 ms at most). The key's noise measure stands still while a call
    is checked, which moves the off-the-floor part by a reading either way; about as many taps are a reading
    sooner for the same reason.
  - A floor at the border (6 counts), with a push that eases and comes back during the hold: 5 taps of 48,000
    later than 4.0 (a call that was taken back made the key stricter), 296 sooner. Let-gos taken back: 679
    against 4.0's 533.
  - In no tap of any run is the let-go later than the usual rules.
- **The finger model** (`core/bench/rtp_bench.c`; a reading that wanders by 1.5 counts):
  - Stiff floors (1 and 3 um a newton), let-gos that take 30 to 80 ms: 1.1 to 2.5 ms before plain Rapid
    Trigger at 0.1 mm, no wrong call in 1,600 let-gos. With slow noise added to the reading: 0.4 to 2.0 ms,
    wrong calls 0 to 0.4 %.
  - Very quick let-gos (10 to 30 ms) on a rigid floor: 0.3 to 0.6 ms, nothing more than 4.0.
  - Holds of 200 s each, calm, normal and restless, with and without slow noise: no held key let go on the
    stiff floors.
- **The program**, against a pretend keyboard that answers as 4.0, as 4.1, and as a 4.1 file built without
  the new way (`app/tests/rtplus_check.mjs`, `rtplus_ui.cjs`, `pressurecheck_check.mjs`,
  `pressurecheck_ui.cjs`): the words above on each of the three; bit 7 is read and never sent; a backup of
  either firmware goes onto the other; and on 4.0 the line under the switch is the same as before (27,648
  made-up rows of every kind, compared with the 4.0 program's own wording).

**The firmware files in the emulators: to be added here.**

**No firmware file is built without it.** Every file that has Rapid Trigger + has the stiff floor's way
too (the files without Rapid Trigger + are the same as in 4.0). All 87 files build. The fullest ones: `soul-any-at32f405` 92 bytes of flash left, `soul-ch32v-mchose` 280, MAD Light 60 HE 392, RongYuan (X68
HE) 536, W669 1,148.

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
