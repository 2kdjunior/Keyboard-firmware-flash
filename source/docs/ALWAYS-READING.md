# Always reading: which keyboards have it (Soul HE 3.3.0)

Soul 2.17 / Soul AT32 1.20.0. "Always reading" means a key you press is read again and again in
between the others. It is on when you install, and it is a switch in Settings, Keyboard speed.
It checks itself: if its readings don't match the normal ones, it stops until you plug in again, and the
keys are read the normal way.

**Nothing here has run on a real keyboard.** It was built and checked in emulators and with a PC model of a finger.

## In short

Soul can be installed on 427 keyboards of the list today (358 with the case shut, 69 after opening it once).
**413 of them have Always reading. 14 don't.** For the 194 keyboards Soul HE has to learn first, it depends on the
chip and on how much room the maker left: see the second table.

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
| Nations N32H (Luminkey), Nuvoton M480 (6) | yes | no: not made | yes |
| CH32V, HPM, GD32F303, STM32, N32G43x | yes | no: not made | no |
| Any AT32F405 through recovery mode, case open | yes | no: no room | no: no room |

If a key presses by itself: turn Always reading off and compare.
