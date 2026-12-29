# Rapid Trigger + (Soul HE 4.0)

## What's new

**Rapid Trigger +** lets a held key go when your finger starts to ease off it, before the key has
risen. Rapid Trigger has to wait until the key moves up; a finger first takes its push off the key,
and only then does the key move. Rapid Trigger + watches for that. It is a switch per key on the
Actuation page, under Rapid Trigger, for up to 8 keys of a profile. It is never later than Rapid
Trigger alone. Each key learns by itself in about 13 let-gos and forgets when the keyboard loses
power. A new check, **Pressure check** (Test, Check keys), says in
about two minutes whether your keyboard's floor gives enough for it. **It has not been tried by a
person on a real keyboard yet**: see "What is and is not proven".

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
| Pressure | The key lets go while it still sits on the floor, when most of your push has gone within a few tens of milliseconds | Only where the floor gives enough. The Pressure check shows that |

The usual rules (Rapid Trigger, Intent Trigger) keep running underneath, so a let-go is never later
than without it. It only ever adds an earlier let-go to a key that is pressed. It looks at one key
and that key's own sensor, and sends nothing your finger is not doing.

The pressure part can be wrong: you ease off and push again without letting go. Then the key goes
down again (the program says the let-go was **taken back**) and that key gets stricter. The pressure
part starts by only counting: it switches itself on for a key when it would have been right 12
times (a wrong call counts as 4 against it), and off again if it is wrong too often.

What a key learns stays in the keyboard's memory until it loses power. Nothing of it is saved, so
there is nothing to back up, and a profile or a share code carries only the switch.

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
| This key's floor gives too little for the pressure part. The off-the-floor part still works. | After 16 let-gos the reading still hardly moves with your push. Nothing to do: the first part goes on |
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
  key's floor is too stiff, so only the off-the-floor part will help. It shows the numbers. It only
  reads, so it also works before the keyboard has 4.0: you can check a keyboard before you update
  it. It is an estimate from a smoothed reading; the line under the switch is the real answer.

The switch only shows when the keyboard's firmware has Rapid Trigger +. Older firmware never gets
the new command, and a profile with the switch on that is put on such a keyboard says it is left out.

## Which keyboards have it

Every keyboard Soul firmware 2.18 runs on, except where the chip has no room left for it:

| Not in | Why |
|---|---|
| The full any-keyboard file for the N32G43x chip (`soul-any-n32g43x`), and the research file for the same chip (`soul-n32g`, not offered) | Flash: it needs 1.9 KB and those files are full. The small file for the same chip has it |
| The small any-keyboard file for AT32F405 (`soul-any-at32f405-small`) | Flash: the file must stay under 64 KB |

There the program does not show the switch (INFO byte 30 is 0), and everything else is as before.
(The Keychron Q6 HE ANSI had no memory for it either. It now makes its default profile in the memory of
the measured noise, as the ISO and JIS files already did, and all three have it: 4.0 to 4.5 KB are left
for the stack, which needs 3 KB.)
To leave it out of a build, or put it back: `"SOUL_RTP": 0` in the build's `keyboard.json`
(`"SOUL_RTP_SLOTS": n` for fewer keys at once).

## What is and is not proven

**It has not been tried by a person on a real keyboard yet.** What there is:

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
  stiff (only the off-the-floor part works there).
- **The cost, in the model.** 2 let-gos taken back (about 25 ms each) in 200 s of restless holding,
  none with a calm hold.
- **The program** is checked against a pretend keyboard that answers as the firmware does, not
  against a keyboard.

Not known: how much a real keyboard's floor gives (that is what the Pressure check is for), how a
real hand's restless hold compares with the model's, how it feels in a game, and whether the gain
on a real keyboard is anywhere near the model's. The Pressure check's verdict is an estimate too:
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
lets go). The other bits are 0.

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
| 15 | 0 | |
| 16 | state | of this press |
| 17 | bits | of this press: bit 0 pressed, bit 4 let go by Rapid Trigger + |

What the program makes of a row (`decodeRtpRow`, `rtPlusWords` in `app/rtplus.mjs`):

- off the floor part at work: seats >= 4 and spread <= 12
- floor too stiff: seats >= 16 and squash x 16 < 6 x q + spread x 16, with q = noise kept inside 8 to 32
- pressure part on: flags bit 0; "about X ms sooner": lead / 4
- proving itself: score of 12

A forget leaves a row with its key, its trim, step 2 and noise 16 (one count).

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
only with a firm hold. Neither: too stiff.

**The pretend keyboard** (`app/fake.mjs`): `fakeKeyboard({ fw: "4.0" })` or `?pretend=4.0` in the
address has Rapid Trigger + on 8 keys (`rtSlots: 2` or `&rtslots=2`: on 2). Every other level
answers as old firmware does: INFO [30] = 0, bit 3 dropped, 0xBF refused. The default is still
today's firmware; `FAKE_DEFAULT_FW` at the top of `app/fake.mjs` is the one constant to change when
4.0 is the bundled version. `fw: "3.3"` (`?pretend=3.3`) is the newest from before 4.0 whatever that
constant says: the tests that need a keyboard without Rapid Trigger + ask for it. Tests write what a key has learned with `transport.rtp.set(key, fields)`
and hold a key at the bottom with `transport.hand.hold(key, { force })` or `{ push, noise }`;
`opts.floor` (or `window.pretendFloor`) says how many counts the floor gives.

Tests: `app/tests/rtplus_check.mjs`, `rtplus_ui.cjs`, `pressurecheck_check.mjs`, `pressurecheck_ui.cjs`.
