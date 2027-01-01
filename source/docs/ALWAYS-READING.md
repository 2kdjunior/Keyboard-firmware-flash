# Always reading: which keyboards have it (Soul HE 4.1)

Soul 2.19 / Soul AT32 1.22.0. "Always reading" means a key you press is read again and again in
between the others. It is on when you install, and it is a switch in Settings, Keyboard speed.
It checks itself: if its readings don't match the normal ones, it stops until you plug in again, and the
keys are read the normal way.

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). The numbers on this page come from emulators and a PC model of a finger.

## In short

Soul can be installed on 428 keyboards of the list today (359 with the case shut, 69 after opening it once).
**414 of them have Always reading. 14 don't.** For the 193 keyboards Soul HE has to learn first, it depends on the
chip and on how much room the maker left: see the second table.

## New in 4.0: each key learns how surely you press it

Reading a key more often no longer makes a press sooner: a key that moves is already read as fast as its chip
allows. What was left is a wait. Near the top the keyboard waits a moment to see whether a finger presses the key or
only brushes it, and that wait was the same for everybody.

Now each key counts. A press that goes on down is one more. A touch that was nearly as fast as a press and turned back
takes 64 away. After 48 clean presses the wait of that key is half as long, after 96 a quarter (keyboards with a slow
scan, like the X68 HE and FUN60: half at most). A hand that often brushes its keys stays at the careful wait of 3.3.0,
and no key ever waits longer than it did there.

PC model, default settings, 120 to 350 mm/s, after some hundred clean presses:

| Keyboard | Press after the point, 3.3.0 | 4.0 | Brushes that press, one brush in three strokes |
|---|---|---|---|
| MAD68 HE | 0.95 ms | 0.35 ms | 9 of 100, was 8 |
| MAD Light 60 HE | 0.75 ms | 0.48 ms | 10 of 100, was 9 |
| X68 HE | 1.69 ms | 1.51 ms | 1 of 100, was 1 |

- Works where presses can come early (Intent Trigger, Ultra Click, Lowest point mode) on every keyboard with Always
  reading. A plain key presses at its point as before: there is no such wait.
- Kept on the keyboard with what a key learned (Soul 2.18): it is written when that key's learned values are, in Lowest
  point mode or with "Let every key adjust itself" on. In a profile with neither, and on the files that have no such
  values (the small and the setup files, `soul-n32g`, the movable N32G43x file), it starts careful again after unplugging.
- Tried and left out: reading the keys you play with before they move. On the fast boards it won nothing in play, on
  the X68 it made the other keys later.

## New in 4.0: keys you only hold give way

Hold W and shift, tap A and D: until now the held keys took their turn in the quick readings, though nothing about
them changes. Now, while a key moves and for 30 ms after, keys that are down and still are left to the normal
reading (every keyboard whose sensors take turns; the MAD68 HE and others read fast enough without it).

PC model, two keys held, Rapid Trigger at 0.1 mm, 150 mm/s:

| Keyboard | Let go, 3.3.0 | 4.0 | Press again, 3.3.0 | 4.0 |
|---|---|---|---|---|
| X68 HE | 1.01 ms | 0.20 ms | 1.50 ms | 0.25 ms |
| MAD Light 60 HE | 0.05 ms | 0.00 ms | | |

Letting go of a held key while another one is tapped is not later than it was.

## The 14 without it

| Keyboards | Why not | What they get instead |
|---|---|---|
| 13 with a Sonix chip: AULA MINI 60 HE, HE MAX, HE PRO and F75 HE, AJAZZ AK820 MAX HE (Sonix version) and AK980 MAX HE, Dark Project Frame 83, Epomaker HE80, Fantech ATOM HE68, IO Type 68 / 84, Langtu BOOM68, Red Square Alumix 68 and 104 Yotei | The maker's own firmware stays on and reads the keys. Soul only adds a small part to it | Soul's additions, at the maker's own reading speed |
| Keychron Q0 HE | A number pad with five columns: it reads every key in 0.14 ms as it is. Reading one again gains nothing | The better key filter and quicker early press rules |

## Where it depends

| What | Always reading |
|---|---|
| Learned keyboards, normal size firmware (chips AT32F405, STM32F405 / APM32F405, STM32F401, GD32F303, N32G43x, CH32V, HPM) | Yes |
| Learned keyboards where the maker's file is small, so only the small Soul (64 KB) fits | No: there is no room for it. They get the better key filter. GD32F303 and N32G43x also get the faster normal reading |
| HPMicro keyboards (7 in the list) that switch the power of their key rows | No: there is no place for it in that way of reading. The others have it. The program can't tell before Soul is on; the switch simply isn't there |
| WCH CH58x keyboards (about 8 RongYuan models, research, not offered yet) | Yes, but not behind a counter with more than 16 steps |
| Bytech keyboards (18 models) | Soul can't read their keys at all yet: nobody knows which pin is which key |
| 31 "settings only" keyboards and 52 that can't be done | No Soul on them |

## All the parts, by kind of keyboard

"In step": the keyboard reads your moving key right before the PC asks. "Key goes out first": a press is sent before the
rest of the work on that reading is done.

| Keyboards | Always reading | In step with the PC | Key goes out first |
|---|---|---|---|
| MadLions V2: MAD Light 60 HE and 20 more | yes | yes | yes |
| RongYuan with plain key rows | yes | yes | yes |
| RongYuan with powered key rows: X68 HE | yes, at its own quicker pace | no: a row needs longer to wake up (0.2 ms) than the PC waits (0.125 ms) | yes |
| RongYuan with a counter: FUN60 | yes | no: the counter only goes forward | yes |
| Witmod W669 (8) | yes | yes | yes |
| Any AT32F405 that was learned | yes | yes | yes |
| MadLions V1: MAD68 HE and 8 more | yes | no | no |
| Keychron and Lemokey (all but Q0) | yes | no: 1000 Hz | no |
| Wooting 60HE+, 80HE | yes | no | no |
| NuPhy Air75 HE | yes, in its own loop | no: two extra chips read the keys, and the keyboard has to wait for them | yes |
| Nations N32H (Luminkey Magger60 HE, MCHOSE Ace 68 Turbo 8K), Nuvoton M480 (6) | yes | no: not made | yes |
| CH32V, HPM, GD32F303, STM32, N32G43x | yes | no: not made | no |
| Any AT32F405 through recovery mode, case open | yes | no: no room | no: no room |

If a key presses by itself: turn Always reading off and compare.
