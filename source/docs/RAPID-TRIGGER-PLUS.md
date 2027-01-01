# Rapid Trigger + (Soul HE 4.0, and 4.1 for stiff floors)

## What's new

**Rapid Trigger +** lets a held key go when your finger starts to ease off it, before the key has
risen. Rapid Trigger has to wait until the key moves up; a finger first takes its push off the key,
and only then does the key move. Rapid Trigger + watches for that. It is a switch per key on the
Actuation page, under Rapid Trigger, for up to 8 keys of a profile. It is never later than Rapid
Trigger alone. Each key learns by itself in about 13 let-gos and forgets when the keyboard loses
power. A check, **Pressure check** (Test, Check keys), says in
about two minutes how much your keyboard's floor gives for it.

**New in 4.1:** a key whose floor gives little has the pressure part too. In 4.0 such a key had the
off-the-floor part only, and the program said "This key's floor gives too little for the pressure
part". Now the pressure part reads the last moment before the key rises there. The gain is smaller
than on a floor that gives, and on a rigid floor with very quick let-gos there is none. See "A
floor that gives little".

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). **None of Rapid Trigger +'s numbers come from a real keyboard.** 4.0 has had one try on a real keyboard, and one
key there showed the line about the floor; that is what 4.1 is for. 4.1 itself has not run on a real
keyboard yet: see "What is and is not proven".

## What it is

A key you hold at the bottom carries more push than its spring needs. To let go, your finger first
takes that extra push away, and for a short time the key still sits on the floor of the switch.
Rapid Trigger sees nothing in that time, because the key has not moved.

The sensor can see it on some keyboards. The floor under a key gives a little (the switch's pad, the
foam, the plate), so the reading of a key at the bottom moves with the push on it. Rapid Trigger +
has two parts:

| Part | What it does | Where it works |
|---|---|---|
| Off the floor | The key lets go as soon as it has left the place where it rests on the floor and is rising fast. It does not wait for the usual let-go distance | Any keyboard |
| Pressure | The key lets go while it still sits on the floor, when most of your push has gone within a few tens of milliseconds | Best where the floor gives enough: the Pressure check shows that. From 4.1 also where it gives little, for a smaller gain (below). In 4.0 not there at all |

The usual rules (Rapid Trigger, Intent Trigger) keep running underneath, so a let-go is never later
than without it. It only ever adds an earlier let-go to a key that is pressed. It looks at one key
and that key's own sensor, and sends nothing your finger is not doing.

The pressure part can be wrong: you ease off and push again without letting go. Then the key goes
down again (the program says the let-go was **taken back**) and that key gets stricter. The pressure
part starts by only counting: it switches itself on for a key when it would have been right 12
times (a wrong call counts as 4 against it), and off again if it is wrong too often.

What a key learns stays in the keyboard's memory until it loses power. Nothing of it is saved, so
there is nothing to back up, and a profile or a share code carries only the switch.

## A floor that gives little (4.1)

On some keys the reading hardly moves with the push: a hard pad, a stiff plate, little foam. The
pressure part of 4.0 went by a share of that movement (62 % of it had to be gone), and where there
was too little of it to tell from the reading's own wander, it never let go. Such a key had the
off-the-floor part only.

In 4.1 such a key has the pressure part too, by another measure. It no longer asks for a share of
a movement that is hardly there. Each such key measures how far its own reading sways while it is
held: the quick noise, what drifts slowly, a restless finger, all of it. A let-go is a drop several
times that sway under where the hold kept the reading, in the mean of the last few milliseconds or
in one step. On a stiff floor that only happens in the last moment before the key rises,
when nearly all of the push is gone and the stem is about to leave the floor. So it lets go a
little sooner than the off-the-floor part would, not as much sooner as on a floor that gives.

Everything else is as before. It starts by only counting and switches itself on when it would have
been right 12 times (on a stiff floor "right" is 1 ms ahead of the stem leaving the floor, where a
floor that gives asks for 2). A let-go that was none is taken back as soon as the reading has come
back (after 6 to 40 ms at the latest), counted, and makes the key stricter. It is never later than
Rapid Trigger alone. A key whose floor gives enough works as in 4.0. One thing differs: while
such a key's resting place is not known well yet (the first let-gos, or after a quick tap), it is
read the new way too. On the PC that caught many let-gos sooner than 4.0 and none later than the
usual rules.

What it cannot do:

- **A reading that does not move with the push at all cannot be read for pressure, by any
  firmware.** On such a key the only thing left to gain is that the moment the stem starts to rise
  is seen sooner.
- **Very quick let-gos on a rigid floor gain the least** (about 1 ms in the finger model). The
  finger is nearly gone before there is a last moment to read. Where the pressure part never
  proves itself it stays off, and after 64 let-gos the line under the switch says that it has
  found nothing to gain on that key.
- **A reading that drifts slowly gains less.** The key measures that drift as sway and asks for a
  bigger drop: with a slow drift of one count the finger model has 0.2 to 0.6 ms left.
- **A reading shaken by something else can let such a key go for a moment.** A neighbouring key
  pressed hard, or the finger rolling on the cap, can move the reading as much as a finger that
  leaves. The key then lets go and comes back by itself: within 9 ms in the PC's checks, after
  6 to 17 ms in the emulators, and after 40 ms at the latest. It counts each of those ("taken back") and gets stricter. And
  because the key measures how far its reading sways, shifts that keep coming stop being let-gos
  after the first one or two; if they do not, it switches its pressure part off by itself.
  "Off the floor only" switches the pressure part off for the whole keyboard.
- **A reading that jumps a long way by itself reads as the stem leaving the floor.** That is the
  off-the-floor part, in 4.0 as in 4.1, and it has no taking back: the key is up until the reading
  comes back. "A long way" is about as far as the key's floor is wide (12 times its noise and its
  spread; from 8 to 12 counts on in the model). The numbers are in `CHANGES-4.1.md`, "What it
  cannot do".
- **A firmware file can be built without it** where the chip has no room (`"SOUL_RTP_STIFF": "0"`).
  The keyboard tells the program, and such a key then has the off-the-floor part only and the line
  of 4.0.

Numbers, all from the PC, none from a real keyboard, are under "What is and is not proven".

## How to use it

1. **Actuation**, pick a key (A or D for example). Rapid Trigger must be on for it.
2. Turn on **Rapid Trigger +** under Rapid Trigger, and **Save to the keyboard**.
3. Play. The line under the switch says how far the key is:

| The line says | What it means |
|---|---|
| Learning this key: let go of it a few times. | Nothing learned yet. Press it to the bottom and let go, as you do in a game |
| Learning: 2 of 4. | It has seen 2 of the 4 let-gos it needs to know where the key rests |
| Off the floor part: working. Pressure part: proving itself, 5 of 12. | The first part is at work. The second has been right 5 times and switches on at 12 |
| Off the floor part: working. Pressure part: on, about 7.8 ms sooner. | Both at work. The number is how much earlier than the usual let-go the pressure part has been on this key |
| ... Taken back 3 times. | The pressure part let go 3 times when you had not meant it, and put the key down again |
| ... This key's floor gives little, so the pressure part can only see the last moment before the key rises and gains less than on a floor that gives. | 4.1. After 16 let-gos the reading still hardly moves with your push. The line is the same as on any other key (proving itself, on, taken back), with this sentence at its end |
| This key's floor gives little, and the pressure part has found nothing to gain on it so far. The off-the-floor part still works. | 4.1. After 64 let-gos or more the pressure part has still not switched itself on for this key, and it has not seen one let-go early. It goes on trying. A rigid floor with very quick let-gos gains nothing |
| ... has found too little to gain on it so far (5 of 12). ... | The same, but it has seen some let-gos early: 5 of the 12 it needs, with wrong calls taken off |
| This key's floor gives too little for the pressure part. The off-the-floor part still works. | Firmware 4.0, or a 4.1 file built without the stiff floor's way: after 16 let-gos the reading still hardly moves with your push, and the pressure part cannot work there. Nothing to do: the first part goes on |
| Off the floor part: still learning, the key does not come to rest at the same place each time. | The key bottoms out at different readings. It goes on trying |
| Not at work on this key: other keys have it. Up to 8 keys at once. | More keys of this profile have the switch than the keyboard can watch |

- **For movement keys**, such as A and D. Not for jump or fire: there, a let-go that comes early
  when you only eased off is worse than one that comes a little later.
- **Up to 8 keys at once** in a profile (a build can be made with fewer; the program says how many).
  When they are used up the switch is greyed out on other keys and says which keys have it.
- **Greyed out?** The line says why: no key picked, Rapid Trigger is off for the key, it is a layer
  or menu key (those never let go early), or the keys are used up.
- **Forget what this key learned**: the key starts over. Use it after you changed the switch, the
  keycap or the foam under it.
- **Off the floor only** (in "More for these keys", for the whole keyboard, saved at once): the
  pressure part never lets go. For a keyboard where it takes let-gos back too often.
- **Pressure check** (Test, Check keys, "How much does the floor under a key give?"): you hold a key
  three ways, 3 seconds each: as lightly as will keep it at the bottom, the way you hold it in a
  game, and hard. It checks A and D, or up to four keys you picked on Actuation. It then says one
  of: the pressure part should work well on this key; should work; only with a firm hold; or this
  key's floor is too stiff, so only the off-the-floor part will help. On a keyboard with 4.1 the
  last two read differently, because the pressure part works on a stiff floor there too: it should
  work with a firm hold, and with your normal hold it can still read the last moment before the
  key rises, but the gain will be small; or this key's floor is stiff, the pressure part can still
  read the last moment before the key rises, but the gain will be small. It shows the numbers. It only
  reads, so it also works before the keyboard has 4.0: you can check a keyboard before you update
  it. It is an estimate from a smoothed reading; the line under the switch is the real answer.

The switch only shows when the keyboard's firmware has Rapid Trigger +. Older firmware never gets
the new command, and a profile with the switch on that is put on such a keyboard says it is left out.

## Which keyboards have it

Every keyboard Soul firmware 2.18 (Soul HE 4.0) or 2.19 (4.1) runs on, except where the chip has no room left for it:

| Not in | Why |
|---|---|
| The full any-keyboard file for the N32G43x chip (`soul-any-n32g43x`), and the research file for the same chip (`soul-n32g`, not offered) | Flash: it needs 1.9 KB and those files are full. The small file for the same chip has it |
| The small any-keyboard file for AT32F405 (`soul-any-at32f405-small`) | Flash: the file must stay under 64 KB |

There the program does not show the switch (INFO byte 30 is 0), and everything else is as before.
(The Keychron Q6 HE ANSI had no memory for it either. It now makes its default profile in the memory of
the measured noise, as the ISO and JIS files already did, and all three have it: 4.0 to 4.5 KB are left
for the stack, which needs 3 KB.)
To leave it out of a build, or put it back: `"SOUL_RTP": 0` in the build's `keyboard.json`
(`"SOUL_RTP_SLOTS": n` for fewer keys at once). To leave out only 4.1's way for a stiff floor:
`"SOUL_RTP_STIFF": "0"`. Such a file behaves as 4.0, but for 4.1's two mends (`CHANGES-4.1.md`,
"Mended"), and tells the program so (the options byte of its 0xBF answer has bit 7 clear). No file
of 4.1 is built that way.

## What is and is not proven

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). **No Rapid Trigger + number here comes from a real keyboard.** 4.0 has had one try on a real keyboard: one key
there showed "This key's floor gives too little for the pressure part", which is the reason for
4.1. No measurement from that try is in this document, and 4.1 has not run on a real keyboard
yet. What there is:

- **One real recording.** Replaying a recording of one key from an open-source analog keypad project
  (one tap, a silent switch), it let go 8 ms before Rapid Trigger at 0.1 mm. That is one key, one
  tap, one switch.
- **The compiled firmware, in emulators.** A made-up finger taps a key of the firmware file itself,
  in an emulator of the chip: the MAD68 HE, the X68 HE with always reading on and off, and one
  build of each other chip family (`tools/test_all.py`, tests `*/40_rtplus*` and `*/rtp`). With a
  floor that gives 16 counts under the hold and a push that goes away over 15 ms, the key lets go 6
  to 8 ms before the usual rules; over 8 ms, about 4 ms before. The pressure part switches itself
  on after 13 taps. In no tap is the let-go later than the usual rules' own, a key without the
  switch behaves as before, and a push that dips and comes back is let go and put down again after
  6 to 12 ms.
- **A finger model.** In a model of a finger on a switch it was 6 to 12 ms sooner than plain Rapid
  Trigger where the floor gives enough and the hold is firm, and up to 1 ms where the floor is
  stiff (in 4.0 only the off-the-floor part worked there).
- **A stiff floor in 4.1, the rule on the PC** (`core/test_rtp.c`; a made-up stem, a reading that
  wanders by 1 count). A floor that gives 2 counts, and a stem that comes up from rest the way a
  finger lets a key up (4 mm in 30 ms, slowly at first): the pressure part is on after 15 taps and
  lets go 4.4 ms before the usual rules, nothing is taken back, and a hold of 20 s is never let go.
  A floor that gives 0 counts: on after 15 taps, 3.5 ms. A stem that jumps to full speed in the
  first instant (4 mm in 10 ms, a straight line): under 0.1 ms, which is too little to count, so
  the pressure part stays off as in 4.0. A reading that shifts by 4 counts with no change of the
  push: the key lets go and is put down again after about 8 ms, and that is counted. Of 8 more
  such shifts none lets the key go, because the key has measured the sway by then; after 40 calm
  taps the sway is down again and the gain is 3.4 ms.
- **A stiff floor in 4.1, the finger model on the PC** (`core/bench/rtp_bench.c`; a reading that
  wanders by 1.5 counts). Stiff floors with let-gos that take 30 to 80 ms: 1.1 to 2.3 ms sooner
  than plain Rapid Trigger at 0.1 mm; with slow noise added to the reading 0.9 to 2.0 ms (0.3
  counts), 0.7 to 1.3 (0.5) and 0.2 to 0.6 (1 count). Very quick let-gos (10 to 30 ms) on a rigid
  floor: 0.8 to 1.3 ms. Wrong calls: none in 1,600 let-gos without the slow noise, up to 0.4 %
  with it. Holds of 200 s each, calm to restless: no held key let go on the stiff floors.
- **A stiff floor in 4.1, the whole key pipeline on the PC** (the scan, the filter and the key
  rules as the firmware has them; `fw/keyboards/soul-at32/tests/sa_rtplus_run.sh`). What the
  pressure part adds to the off-the-floor part's own gain, and the held keys, are in
  `CHANGES-4.1.md`, "Checked".
- **A stiff floor in 4.1, in the emulators:** what was run on the compiled firmware files is in
  `CHANGES-4.1.md`, "Checked".
- **The cost, in the model.** 2 let-gos taken back (about 25 ms each) in 200 s of restless holding,
  none with a calm hold.
- **The program** is checked against a pretend keyboard that answers as the firmware does, not
  against a keyboard.

Not known: how much a real keyboard's floor gives (that is what the Pressure check is for), how a
real hand's restless hold compares with the model's, how it feels in a game, and whether the gain
on a real keyboard is anywhere near the model's. For a stiff floor also: whether a real finger
leaves a last moment long enough to read, and how often a neighbouring key or a rolling finger
shakes a real reading enough to let a key go. The Pressure check's verdict is an estimate too:
it reads a smoothed value a few hundred times a second, the firmware works on its own 1 ms levels
and learns from real let-gos.

## The protocol

Raw HID as in `PROTOCOL.md`. Firmware: `core/soul_rtp.h` (the rule), `fw/include/soul_plus.h`
(which keys, the command). Program: `app/protocol.mjs`.

**INFO (C0)**: byte [30] = 1 when the build has Rapid Trigger +, byte [31] = the keys that can have
it at once (8 in every build of 4.0 that has it; a build can be made with fewer, `SOUL_RTP_SLOTS`). Older firmware has 0 in both. The program shows the switch only when [30] is
exactly 1, and then sends 0xBF.

**The switch** is bit 3 (value 8) of a key's flags byte (C1 / C2), per profile. Older firmware
drops the bit on a write. The keyboard gives a place (a slot) to the keys of the current profile
that have the bit, as many as [31] says. A key keeps its slot, and what it learned, while it has
the bit, also across a profile change when the new profile has it on that key too. The rule only
acts on a key with Rapid Trigger on that is not a layer or menu key.

**Command 0xBF**:

| in [1] | in [2] | Does |
|---|---|---|
| 0 read | the first slot wanted | Nothing else |
| 1 forget | a key, or 255 = every key | What the key learned is gone; it keeps its slot. Rows from slot 0 follow |
| 2 set | the options byte | Saved (only when it changed). A byte with any other bit than bit 0 is refused. Rows from slot 0 follow |

Anything else in [1] is refused (0xFF), as is the whole command on a build without it.

Reply: [1] slots (as INFO [31]), [2] the options byte, [3] the length of a row (18), then from [4]
up to 3 rows, one per slot. A read from slot 0, 3 and 6 has all 8. A read past the last slot has no
row. A program should step by [3], so a later firmware can make rows longer.

Options byte (saved, for the whole keyboard): bit 0 = off the floor only (the pressure part never
lets go). Bits 1 to 6 are 0.

Bit 7 of that byte is in the reply only (4.1, `SOUL_RTP_HAS_STIFF`): it is set when this firmware
has the pressure part on a stiff floor too. It is not an option. It is not saved, and a set with it
is refused like a set with any other bit than bit 0. 4.0 has it clear, and so has a 4.1 file built
with `SOUL_RTP_STIFF` 0. The program reads it as `hasStiff`, keeps it out of `options` (so a backup
holds 0 or 1 on either firmware) and never sends it.

A row (18 bytes, the start of `rtp_slot_t`):

| Byte | Name | What |
|---|---|---|
| 0-1 | seat | u16 LE: the level where the key rests on the floor with no extra push. A level is 16 times a reading in counts. 0 = not known yet |
| 2 | spread | how far the seats lie apart, half counts |
| 3 | squash | how far a hold pushes the reading past the seat, counts |
| 4 | noise | how much the reading wanders at the bottom, sixteenths of a count |
| 5 | lead | quarter ms a pressure let-go came before the usual one |
| 6 | score | 0 to 24. The pressure part switches on at 12, off again at 4 |
| 7 | step | how strict the pressure part is on this key, 0 to 5 |
| 8 | seats | let-gos a seat was learned from |
| 9 | flags | bit 0: the pressure part is on for this key |
| 10 | clean | (the firmware's own count) |
| 11 | odd | (the firmware's own count) |
| 12 | wrongs | let-gos taken back, in all; stops at 255 |
| 13 | trim | signed, -2 to +2, added to step |
| 14 | key + 1 | 0 = the slot is free |
| 15 | sway | 4.1: how far the mean of the last few levels wanders under the held level in a hold on a stiff floor, as a long mean that goes up over about 128 levels and comes down over about 256, in 1/64 of a count. What a stiff floor's let-go is sized by. 64 (one count) after a forget. Always 0 in 4.0 |
| 16 | state | of this press: 0 idle, 1 landing, 2 held on the floor, 3 a pressure let-go being checked, 4 off the floor |
| 17 | bits | of this press: bit 0 pressed by the usual rules, bit 3 the pressure part called this press's let-go, bit 4 let go by Rapid Trigger + right now, bit 5 (4.1) that call was made the stiff floor's way, bit 6 (4.1) a call of this press was taken back and the hold is settling again. Bits 1 and 2 are the firmware's own |

What the program makes of a row (`decodeRtpRow`, `rtPlusWords` in `app/rtplus.mjs`):

- off the floor part at work: seats >= 4 and spread <= 12
- the floor gives little (`stiff`): seats >= 16 and squash x 16 < 6 x q + spread x 16, with q = noise kept inside 8 to 32
  (`rtp_stiff()`). With bit 7 of the options byte clear the line is 4.0's "gives too little for
  the pressure part". With it set the line is the same as for any key, with the sentence about
  the floor at its end; and from 64 seats on, while the pressure part is not on, "has found
  nothing to gain" (lead is 0: no let-go was ever seen early) or "too little to gain (n of 12)"
- pressure part on: flags bit 0; "about X ms sooner": lead / 4
- proving itself: score of 12

A forget leaves a row with its key, its trim, step 2 and noise 16 (one count), and in 4.1 sway 64
(one count).

**How a stiff floor is read (4.1,** `rtp_level()` in `core/soul_rtp.c`**).** At every level the
firmware asks whether this hold's squash is under the least that a share can be taken of (the
test above without the seats). If it is, with sw = sway (taken as at least 15) x (8 + step):

- patient = the larger of the share of (squash + 8 x spread) and 5 x sw / 32, in sixteenths of a
  count
- need = the larger of the same share and 11 x sw / 32
- the patient mean is a running mean, over about 4 levels, of how far the level lies under the
  held level. The key lets go when that mean is at least patient, or when the level is at least
  need under the held level and the level before was at least three quarters of need under it
- sway is the long mean of how far the patient mean lies from zero while the key is held (a mean
  that is half way to a let-go counts as that and no more). It goes up over about 128 levels and
  comes down over about 256: a measure that followed every lull let a held key go in the next
  unrest. So the let-go sizes are 6.25 and 13.75 times the key's own sway at step 2
- with step 2 and a calm key (sway 15 or less) that is 1.5 counts in the mean, or 3.2 counts in
  one level. These least sizes are fixed on purpose: a neighbouring key's magnet moves a reading
  by about half a count
- the check time after such a call is twice the lead plus 4 ms, at least 6 and at most 40 ms,
  where the key's seats lie close (spread <= 12, as the off-the-floor part asks). Where they lie
  further apart the seat is not known, the call can come early in the let-go, and the check is
  4.0's: twice the lead plus 8 ms, at least 16. It is taken back when the mean has come back under
  half of what it took, or when that time passes with the stem still on the floor
- such a call counts as seen early (score, lead) when it led by 1 ms; a call made by the share
  needs 2 ms, as in 4.0
- what a key measures (seat, squash, noise, sway) still follows while learning is locked

A hold whose squash is not under that least is read as in 4.0, with one more condition: on a key
that has learned a squash under 4 counts (byte 3) and reads stiff by the test above, the share is
taken as at least 5 x sw / 32. One hold of a stiff key that reads a little more does not let go on
less than the key sways by.

**Sharing and backups.** A profile file, a share code, the kept copies and Undo carry the switch
per key (`rtPlus`). Put on a keyboard that can have it on fewer keys, the first keys by number keep
it and the program names the ones that stay off before anything is written; on firmware without it
the switch is left out. A whole-keyboard backup also holds the options byte (`rtPlusOptions`), and
0xBF with 2 counts as a write for the copy kept before a change.

**Pressure check** (`app/pressurecheck.mjs`) uses only ANALOG_INFO (5), one key at a time. Per key:
the light hold's reading is the seat; the squash of the normal and of the hard hold is how many
counts further they read; the wander is the mean step from one reading to the next while held (the
middle one of the three holds). Needs = 6 x the wander, the wander counted as 0.5 to 2 counts.
Normal hold >= 2 x needs: should work well. >= needs: should work. Only the hard hold >= needs:
only with a firm hold. Neither: stiff. The words for the last two go by bit 7 of the options byte,
as the page has read it for the switch (`ctx.rtPlusStiff`); the check itself still sends command 5
alone. Set: "with a firm hold ... the gain will be small" and "stiff ... the gain will be small",
yellow on the picture. Clear, or no Rapid Trigger + at all: "only with a firm hold" and "too stiff:
only the off-the-floor part will help", red.

**The pretend keyboard** (`app/fake.mjs`): `fakeKeyboard({ fw: "4.0" })` or `?pretend=4.0` in the
address has Rapid Trigger + on 8 keys (`rtSlots: 2` or `&rtslots=2`: on 2). `fw: "4.1"`
(`?pretend=4.1`) has all of that, says Soul 2.19 (INFO [24] = 12), sets bit 7 of the options byte
in every 0xBF answer, has `sway` in a row and may have bit 5 in its bits. `rtStiff: false`
(`&rtstiff=0`) is a 4.1 file built without the stiff floor's way: bit 7 clear. Every other level
answers as old firmware does: INFO [30] = 0, bit 3 dropped, 0xBF refused. `FAKE_DEFAULT_FW` at the
top of `app/fake.mjs` says which firmware a pretend keyboard has when none is asked for: the one
the program carries, so it changes with `tools/fwversions.py`. `fw: "3.3"` (`?pretend=3.3`) is the
newest without Rapid Trigger + whatever that constant says, with the default's Soul version: the
tests that need a keyboard without Rapid Trigger + ask for it. The tests of Rapid Trigger + and of
the Pressure check name the firmware of every keyboard they use. Tests write what a key has learned with `transport.rtp.set(key, fields)`
and hold a key at the bottom with `transport.hand.hold(key, { force })` or `{ push, noise }`;
`opts.floor` (or `window.pretendFloor`) says how many counts the floor gives.

Tests: `app/tests/rtplus_check.mjs`, `rtplus_ui.cjs`, `pressurecheck_check.mjs`, `pressurecheck_ui.cjs`.
