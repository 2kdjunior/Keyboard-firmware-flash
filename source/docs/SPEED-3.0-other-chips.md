# Soul HE 3.0: scan speed on every chip except the AT32

**Nothing here was measured on a keyboard.** "Emulator" is the real firmware running in a model of
the chip, with the time the model gives it. "Calculated" is worked out from clocks and register
settings. For comparison: the AT32 MAD Light build reads 273,000 keys a second (emulator).

The universal builds (CH32V, HPM, M480, N32H, CH58x, N32G) don't know their keyboard before the key
finder has run. Their numbers are for a made-up board: 64 keys, 8 select addresses, 8 inputs.
Other wirings are further down. For most wirings the old scan reads each key twice and throws the
first reading away.

## Before (2.28)

| Build | How a scan works | A scan, us | Key readings a second | What limits it |
|---|---|---|---|---|
| MAD68 HE Limited (APM32F405) | timer, one ADC, DMA, interrupt per column | 614 (emulator) | 111,000 | conversions: 15 columns x 5 rows x 3 |
| soul-v1 (same chip) | the same | 615 (emulator) | 111,000 | the same |
| Keychron / Lemokey (STM32F401) | timer, one ADC, DMA | 1,429 (Q1, emulator) | 56,700 | 40 us settle and a slow ADC clock, both the maker's |
| CH32V30x | the CPU waits for each reading | 1,250 (emulator) | 51,000 | settle, then conversions, then the key work, one after the other |
| HPM5300 | the CPU waits | 304 + key work (emulator) | 211,000 at most | settle and key work |
| Nuvoton M480 | the CPU waits | 490 + key work (emulator) | 131,000 at most | every key read twice, settle |
| N32H48x | the CPU waits | 452 + key work (emulator) | 142,000 at most | every key read twice, settle |
| Wooting 80HE (GD32F425) | timer, one ADC, DMA | 218 (calculated) | 385,000 | the key work took longer than a scan |
| Wooting 60HE+ (GD32F303) | timer, one ADC, DMA | 515 (calculated) | 118,000 | 8 conversions a reading |
| CH58x | the CPU waits | about 1,200 with the key work (calculated) | 53,000 | one slow ADC, 62 MHz CPU |
| N32G43x | the CPU waits | about 800 with the key work (calculated) | 76,000 | one ADC, 32 KB of RAM |

None of these had quiet keys or key filter 2. All that read by column (MAD68, soul-v1, Keychron,
Wooting) already sent a key change from the middle of a scan; the universal ones only after a
whole scan.

## Now (3.0)

| Build | How a scan works | A scan, us | Key readings a second | Quiet keys | Filter 2 | Report from mid-scan |
|---|---|---|---|---|---|---|
| MAD68 HE Limited | three ADCs together, proves itself | 296 (emulator) | 230,000 | yes | yes | yes |
| soul-v1 | the same, if the wiring allows | 297 (emulator) | 229,000 | yes | yes | yes |
| Keychron / Lemokey Q1 | one ADC, shortest settle that proves right | 444 (emulator) | 182,000 | yes | yes | yes |
| Keychron Q6 JIS (112 keys) | the same | 625, was 2,000 (emulator) | 179,000, was 56,000 | yes | yes | yes |
| CH32V30x | runs by itself, two ADCs and DMA | 252 (emulator) | 254,000 | yes | yes | yes |
| HPM5300 | runs by itself, ADC sequence with its own DMA | 215 (emulator) | 298,000 | yes | yes | yes |
| Nuvoton M480 | runs by itself, all inputs of an address queued | 250 (emulator) | 256,000 | yes | yes | yes |
| N32H48x | runs by itself, four ADCs together | 255 (emulator) | 251,000 | yes | yes | yes |
| Wooting 80HE | as before | 218 (calculated) | 385,000 | yes | yes | yes |
| Wooting 60HE+ | 4 conversions a reading | 310 (calculated) | 197,000 | yes | yes | yes |
| CH58x | the CPU waits for readings, works on keys while an address settles | about 600 (calculated) | 107,000, plain multiplexer boards only | yes | yes | yes |
| N32G43x | as before | about 800 (calculated) | 76,000 | no (RAM) | yes | no |

"Runs by itself": a timer starts the readings when an address has settled, the CPU only copies them
and puts the next address out. On the CH32V the CPU is slower than the scan: with 64 keys it works
on every second or third scan (one every 377 to 741 us in the emulator, depending on how many keys
move).

### Other wirings, universal builds (emulator, us a scan)

| Wiring | CH32V | HPM | M480 | N32H |
|---|---|---|---|---|
| 8 addresses, 64 keys | 252 | 215 | 250 | 255 |
| 16 addresses, 82 keys | 452 | 395 | 440 | 412 |
| Counter (every key an address) | 1,805 | 1,718 | 1,863 | 1,762 |
| Power switched per row | 1,136 | plain scan | 1,111 | 1,111 |
| Enable lines | 861 | 835 | 901 | 842 |
| Shift register | 551 | 503 | 527 | 627 |
| Every sensor on its own pin, 16 keys | 119 | 115 | 123 | 123 |

Rows 3 to 7 of HPM, M480 and N32H come from the checks, where the CPU is made slower than it is.
The last row is held at about 100 us on purpose: faster leaves the CPU nothing but interrupts.

## How each fast scan stays safe

- **MAD68, soul-v1.** At every start all keys are read with one ADC and with three. If a key
  differs by more than the noise, one ADC stays in use. While you play, one column every 3 ms is
  read both ways. If they differ, or readings stop, it goes back to one ADC until the next start.
  A crash during the first try is remembered. The app can read all this: STATS 0xB3 bytes 32 to 39
  (`PROTOCOL.md`).
- **Keychron.** Settle times of 12, 20, 30 and 40 us are tried at every start against the maker's
  own times, and the first that reads the same is kept. It is checked again while you play.
- **CH32V, HPM, M480, N32H.** The scan must read the same as the plain one before it is used, as on
  the AT32. Three failures and the plain scan stays. The CH32V also drops its second ADC if that one
  reads differently.
- **Wooting, CH58x, N32G.** No new way of reading, so nothing to prove.

## Presses in the PC model

`fw/tests/boards/run.sh`: random fingers and sensor noise (3 counts), the build's own settings.

| Build | Finger moves to press, us | False presses |
|---|---|---|
| MAD68 | 2,306 to 2,278 | 0 |
| Keychron Q1 | 4,842 to 2,922 | 0 |
| HPM | 2,186 now | 0 |
| CH32V | 2,456 now | 0 with the defaults, 1 in 20 s with very light settings |
| Wooting 80HE | 1,635 to 2,135 | 8 before, 0 now |
| Wooting 60HE+ | 1,794 to 2,413 (4.2 counts of noise) | 91 before, 0 now |

The Wooting builds were quicker before only because they fired on noise. On very light settings (0.1
mm) and 4.2 counts of noise the 60HE+ model still shows about 3 false presses a minute; before it was
hundreds.

## USB

| Build | USB | 8000 Hz |
|---|---|---|
| MAD68, soul-v1 | high speed is in the chip | a choice in the app, off at first (soul-v1: new in 3.0) |
| Wooting 80HE, HPM, M480, N32H | high speed | asked for whenever the port runs at high speed |
| CH32V305 / V307 on their high-speed pins, CH585 (`soul-ch58x-hs`) | high speed | the same |
| Keychron / Lemokey, Wooting 60HE+, CH32V303, CH584, N32G43x | full speed only | not possible, 1000 Hz |

## Not done, and why

- **CH58x, a scan that runs by itself.** Its ADC can't step through inputs, so each reading would
  need an interrupt on a 62 MHz CPU. Possible later; the gain is small.
- **N32G43x, quiet keys.** 8 bytes of RAM are left.
- **Wooting 60HE+, two ADCs together.** The chip has them. Four conversions instead of eight gave
  the same gain without a new way of reading.
- **HPM with switched row power.** The pins can't be driven weakly by the fast scan; it stays plain.
- **Live read** (reading a moving key again in between, `soul-at32-ml2`) needs more than a new
  driver, so it stays on the AT32. (3.2 has it on the MAD68, soul-v1 and most Keychron builds:
  `CHANGES-3.2.md`.)

## Memory (bytes, now)

| Build | Flash | RAM |
|---|---|---|
| mad68he-limited | 109,692 | 64,160 |
| soul-v1 | 109,548 | 64,232 |
| keychron-q1he-ansi | 80,128 of 128 KB | 55,744 of 65,520 |
| keychron-q6he-jis | 78,416 of 128 KB | 65,416 of 65,520, 3 KB of it kept for the stack |
| soul-ch32v | 128,504 of 152 KB | 62,408 of 65,536 |
| soul-hpm | 152,304 of 976 KB | 106,768 of 130,304 |
| soul-m480 | 98,672 of 208 KB | 86,640 |
| soul-n32h | 103,420 of 128 KB | 97,112 |
| wooting-80he | 78,708 | 63,832 |
| wooting-60he-plus | 76,284 | 53,656 of 65,520 |
| soul-ch58x / -hs | 113,808 / 118,004 of 316 KB | 92,736 / 94,264 of 98,304 |
| soul-n32g | 83,640 of 98 KB | 32,744 of 32,752, 1.8 KB of it kept for the stack |

## A fault found on the way

`soul-ch32v` (64 KB of RAM) used about 7.4 KB of stack at its very first start, with about 3.5 KB
free, so it wrote over other data (emulator). It came from room for converting old settings, which
these builds never had. Fixed: at most about 1.2 KB now.
