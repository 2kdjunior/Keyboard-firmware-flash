# Soul HE 2.15.0 (get the stock firmware, 2026-12-16)

Firmware for the MAD68 HE Limited and MadLions V1 boards is unchanged (2.09).
**None of this has run on a real keyboard yet.** Everything is tested with
pretend keyboards in the program and with the firmware in an emulator.

## Get any keyboard's firmware file (new)

Home, **Other ways in**, **Get any keyboard's firmware file**. Many makers
don't post their firmware. These are the ways to get a copy anyway. They all
read files only: nothing is unlocked, decrypted or sent to the keyboard. Full
guide: docs/GET-STOCK-FIRMWARE.md.

1. **Search this PC** (program only). Looks in Temp, Downloads, the folders
   of keyboard driver apps and their download caches for a firmware image,
   and says whether each one fits the keyboard plugged in. It never reads
   cookies, sign-ins, passwords or browser storage (one deny list,
   desktop/pcscan.js).
2. **Find the firmware in the maker's updater.** Drop the updater (.exe,
   zip, app.asar, HEX, UF2, DFU, RongYuan x1 and more) and the program finds
   the firmware images inside it. Same reader in tools/fw_extract.py.
3. **Catch it while the updater runs** (program only). Watches Temp,
   AppData and Downloads for 15 minutes while you run the maker's update and
   keeps a copy of every firmware file that appears
   (Documents\Soul HE\caught-firmware).
4. **Read a USB recording.** A USBPcap / Wireshark recording of the maker's
   update is turned back into the firmware file for MadLions, RongYuan,
   NuPhy, Wooting and chip ROM update modes (Bytech is a best guess).

When none of these can work, it says so plainly. For example, the Attack Shark
X68 HE has no copy on RongYuan's server, and an up-to-date board won't run an
update to catch.

## Soul AT32 files 1.6

- **RongYuan boards: both USB ports.** Some RongYuan boards wire USB-C to the
  chip's high-speed port, which is the one their 8 kHz models use. Soul-AT32-RY
  now picks the port at start-up from the saved wiring, then from which pair
  the PC pulls down. If the PC doesn't answer within 2 s, it tries the other
  port. The swap survives the maker's bootloader and doesn't count as a
  failed start. On the high-speed port Soul reports at 8000 Hz.
- NuPhy Air75 HE (2.09.1) uses the same port picking, kept across its
  bootloader.
- MadLions V2 (ML2) stays on its fixed port.

## Wooting 80HE 2.09.1: Wooting's own USB fixes

Fixes from Wooting's open TinyUSB fork for this chip's USB core (MIT,
WootingKb/tinyusb c66f00e3c5ed) are applied to the 80HE build only:

- a stuck receive after a short packet is cleared;
- control packets are armed before setup;
- bus reset is handled when it starts;
- wake-up or start-of-frame ends suspend;
- a bigger receive buffer (60 to 284 words).

Every other keyboard's build is byte-for-byte unchanged by this.

## Checks

Firmware: sa_host_test 334, sa_universal 638, finder 925, core 20,333,
vendor emulator ML2 49 and RY 82, NuPhy 78, 80HE 32, MAD68 2.07-2.09 suites.
App: fwextract 136, usbcap 88, pcscan 44, updwatch 46, protocol 54, and all
19 page tests (getstock 32, pcscan 39, fwextract 25, wooting 40, nuphy 39).

## 2.15.1: ask RongYuan's server anyway

The list of RongYuan models whose stock firmware is on RongYuan's server is a
snapshot. A model not on it (for example the Attack Shark X68 HE) now gets an
**Ask RongYuan's server anyway** button on its card. It only downloads, by the
model number the keyboard reports, and nothing is sent to the keyboard. If the
server has a copy, it is checked (RongYuan AT32F405 image), saved as that
model's way back, and Soul AT32 can go on with no case opening. If the server
has nothing, it says so and nothing changes. Page test: casefree_ui 74.

## 2.15.2: install with no way back (the owner's choice)

For a RongYuan Artery model with no stock copy anywhere (not on RongYuan's
server, no update file), the card now also offers **Install Soul AT32 with no
way back…**. Two plain warnings come first: the stock firmware is erased for
good, with wireless, the lights and the maker's app. Soul goes on through
RongYuan's own updater, which is never written, so the keyboard can always go
back to update mode and take Soul again, or a stock copy if one ever turns up.
The Soul card then shows no "put the stock firmware back" button, and in
update mode there is **Install Soul AT32 again**. Page test: casefree_ui 82.

From dot-agi/ry5088-flasher (re-read 2026-12-16): all three X68 HE models are
8 kHz designs (2270 x68rt004, 2472 x682, 2902 x68v2), so they use the chip's
high-speed USB port (2.15.0 picks it by itself). No pin profile for them is
published; the key finder learns the wiring.

## 2.15.3: finder report

The key finder panel has **Save a finder report**. For about a minute Soul
holds each free pin with its weak pull-up, then pull-down, and pulses it 12
times each way, reading the sensor inputs after each step (the finder's own
commands, weak pulls only, nothing written). The text file lists which pins
float, which are driven, every ADC input, and what each pin does to them, so a
board the finder can't learn (first case: Attack Shark X68 HE) can be worked
out and the finder taught. Page test: at32_ui 27.

## 2.15.4: Soul AT32 1.7, the sensor power switch

First hardware run (Attack Shark X68 HE, RongYuan RY5088): Soul AT32 ran, but
both finders said the sensors never read a sensible value. The finder report
showed why: every sensor input read 47-106 of 4095 and 30 chip pins were held
at ground. The sensors, multiplexer and column counter sit on a supply that a
pin switches on (as on the FUN60 Ultra reference design, PF7), and Soul never
switched it on. Port F was also off limits to Soul.

- Soul AT32 may now use PF4-PF7 (never PF0/PF1, crystal, or PF11, BOOT0).
  INFO byte 24 = usable PF0-PF7.
- Universal finder step 0, sensor power: when no input reads inside the
  rails and at least 3 inputs something drives sit near ground, every usable
  pin is given its weak pull each way for 2 ms. The pin that wakes the most
  inputs (more freed pins break a tie) keeps its pull.
- It becomes a weak hold of the scan: SOULWIRE byte 110 (was reserved, 0 in
  old blocks) = hold_weak, bit i = hold i keeps its weak pull for good and is
  never driven push-pull, so it needs no proof (the switch may sit behind a
  transistor and not float). sw_prepare and the commit check put weak holds
  on first and wait 2 ms, then prove the other pins (they are only free once
  the chips have power). Program text: "the sensor power switch (PF7, kept
  on)".
- Finder report: every usable pin (driven ones too) is now held both ways,
  not only floating pins.
- Tests: pretend board "rypower" (ry behind a PF7 switch through a
  transistor base, unpowered pins clamped, PB1 floating, USB on the HS pair);
  pretend chips have PF4-PF7 unconnected. finder 1059, sa_host_test 334,
  sa_universal 712, at32_wire_ui (keychron + BOARD=rypower), at32_ui 27,
  probe_ui 33, casefree_ui 82, RongYuan emulator 82, MadLions V2 49.
- Limit: if the board pulls the switch off with a strong resistor (under
  ~40 kOhm), the weak pull can't win and the finder still fails; the finder
  report shows that case.
- NuPhy build unchanged (still 2.09.1).

## 2.15.5: finder report with the sensor power on

Abel's second report (2.15.4): the power switch is PA8, not PF7. Its pull-up
wakes ch2/6/7/8/11/12/14/15 (PA2 PA6 PA7 PB0 PC1 PC2 PC4 PC5) to ~2400; ch3
and ch13 move a little. The universal finder kept PA8 on and found 10 inputs,
but no pin moved them, so no select stage; the page then lost the keyboard
("Failed to write the report", a WebHID send failure). The report had tested
every other pin with the power OFF, so it could not show the select wiring.

The report (app/at32report.mjs) now: surveys with everything floating; picks
the pin and pull that wakes the most inputs; holds it and runs the whole
survey again with the sensors powered (probe, ADC, every pin's pulls, every
pin pulsed 12 times each way, threshold 25); watches the awake inputs for 4 s
(does the board stay up); keeps what it read if the keyboard stops
answering. Firmware unchanged (Soul AT32 1.7). Tests: at32_wire_ui
BOARD=rypower 17 (report finds PF7, counter pins float with power on, clock
shows when pulsed), keychron 12, at32_ui 27.

## 2.15.6: Soul AT32 1.8, select pins held by resistors

Abel's third report (2.15.5, sensors powered via PA8): 9 inputs awake (PA2
PA6 PA7 PB0 PC0 PC1 PC2 PC4 PC5, ~2400); no pin moved them with weak pulls;
the select pins sit among pins that read 0 with both pulls even powered (held
low through resistors). PB12 pulled down raised every input by ~170.

- Drive check: sw_drive_ok (soul_wiring.c) floats the pin, reads its level,
  drives it push-pull to the other level and back for ~1 us each with
  interrupts off (sa_hw_drive_test), reading back each time. A pin a
  stronger driver holds fails and is left alone.
- Finder, only when the owner allows it (SCAN 5 in[2] bit0, the program asks
  when the gentle run finds fewer places than the shape has keys): pins that
  aren't floating, have no ADC channel (could be a multiplexer output) and
  pass the drive check become push-pull candidates idling at their resistor's
  level. A scan using them gets SOULWIRE src.flags SW_SRCF_DRIVEN: always
  walked push-pull, proved at every start with sw_prove (weak probe, or the
  drive check for DRIVEN scans). Op 8 can't switch DRIVEN on. SCAN 6 out[63]
  = drive-checked pins used; INFO byte 25 = 1.
- uniform_shift: a pin that moves every live input the same way by about the
  same amount (> 2x noise threshold) is a supply/reference change, not a
  select (PB12 on the X68).
- sw_find floats every usable pin first (an earlier run may have left the
  power switch on, so it was never found again).
- Program: asks once, in plain words, before letting Soul drive pins.
- Tests: pretend board rydrive (X68 copy: PA8 power, nine 8:1 muxes selected
  by PC6-PC8 held low by resistors, 17 held decoys, PB12 shift; 68 keys):
  weak run 9 sites, drive run 1 binary stage PC6-8 + PA8 weak hold, 72 sites,
  68/68 keys, 0 brief fights. finder 1186, sa_universal 803, sa_host_test
  334, at32_wire_ui rydrive 16 / keychron 15 / rypower 19, at32_ui 27,
  finder_check 154, RongYuan emulator 82, MadLions V2 49. Safety review by a
  separate agent: 5 hardening points applied (no ADC pins as drive
  candidates, op 8 guard, DRIVEN scans never walked weak, flag set after the
  busy check, stricter uniform_shift).

## 2.15.7: Soul AT32 1.8.1, no more updater after Finish

Abel's first full run (2.15.6): the finder found the keys, but after Finish
the board came up in RongYuan's update mode at every start. Cause (found by
an agent, shown in the PC model): the "Esc held at plug-in -> updater" check
(matrix_bootmagic, BOOTMAGIC_REL_MARGIN) compared Esc with the average rest
of all 110 key slots; unused slots read 0, so with 68 keys the average fell
to ~60 % of a real rest value and Esc at rest looked held. It only bites once
a wiring is saved (during the finder there is no block, so no Esc key). Since
c7b6ba6; the X68 is the first board on a vendor build to reach a commit.
Fix: average only keys in use (rest != 0), skip with fewer than 2.
sa_universal checks Esc at rest against that rule after every power cycle
(836). The saved wiring (0x08028000, outside the updater's erase range)
survives reinstalling, so the owner just installs 1.8.1 again.

Also in 2.15.7 (Abel: "the bottom row was returning the top row's key
presses" in the key tester, first run): the timing check after the key
presses picks the fastest settle that reads like the finder's own 30 us, by
comparing rest readings; on one multiplexer input, neighbouring channels rest
too alike for that to show a read that lags one select step, so the saved
scan could read every key one step late (the last step wrapping to the
first). DRIVEN scans now never settle faster than 30 us
(SW_DRIVEN_MIN_SETTLE_US, sw_settle_us in the firmware, so an already saved
wiring is read at the finder's own timing; the program only tries 30/40/80
us for them). rydrive's multiplexers now lag 20 us after a select change:
with the floor at 1 us sa_universal fails the fast-timing check, at 30 all
836 pass.

## 2.15.8: Soul AT32 1.9, select pins on ADC-capable pins + drive survey

Abel's X68 on 1.8.1: only the bottom row is ever seen (one multiplexer
position), also with driving allowed. The 1.8 finder never drove a pin with
an ADC channel (it might be a multiplexer output), and on the X68 every
held pin left is one: PA0 PA1 PA3 PA4 PA5 PC3. Report 4 (19:44): PA0 PA3
PC3 move by themselves (±490) with the sensors on, so another chip drives
those; PA1 PA4 PA5 sit quietly near ground (PA4/PA5 ~370 ohm).

- Firmware: sa_hw_drive_sample (up to 4 pins driven together, interrupts
  off, read back after ~1 us, all let go at once if one does not follow,
  inputs sampled while driven).
- Finder (sw_drive_ok): a held pin with an ADC channel can be a drive
  candidate only if, with the sensors on, it reads quietly (spread <= 150)
  within 300 counts of its resting rail floating and with both pulls, passes
  the two ~1 us drive tests, and its own ADC reads near the driven rail while
  driven (sw_hw_drive_adc). Sensor inputs (mid-rail) never pass. The same
  check runs at commit and every start (sw_prove). Inputs that move by
  themselves (spread > 300 at rest, not floating) are not watched.
  uniform_shift counts only sensors. Pretend boards rydriveadc (selects PA1
  PA4 PA5, PA0 PA3 PC3 toggled by another chip: 68/68, no fights),
  rymuxgnd, rycountadc (counter clock/reset on ADC pins: 112/112).
- SCAN op 10 "drive and sample" (owner flag, up to 4 pins, settle <= 100 us,
  repeat for pulses; refuses busy ADC pins) and INFO[26] = 1.
- Finder report (3): with the owner's OK a "drive survey": each held pin
  driven both ways and pulsed, which inputs move; then a held-key search
  (hold Esc, Q, A, Z: every pin, pair and triple driven) that names the pins
  that bring each key into view.
- Tests: finder 1532, sa_host 363, sa_universal 1064, at32_wire_ui rydrive
  32 / rydriveadc 16 / rypower 21 / keychron 15, at32_ui 27, casefree_ui 82,
  probe_ui 33, at32_finder_check 154. Done by two parallel agents (survey,
  finder) on top of the shared primitive.
- Real-board risk: assumes the AT32 ADC reads a pin set as a push-pull
  output; if not, those pins are refused (nothing driven, still short).

## 2.15.9: Soul AT32 1.9.1, port C switched on + diagnostics

Report 5 (2.15.8, 20:31): the finder found only 3 inputs and refused PA1
PA4 PA5 as "busy"; PC6..PC13 "did not follow" a drive.
- Port C was never clocked in Soul AT32 builds (its analog_init replaces
  the stock one that turned GPIOC on; analog.o links empty), so PC6..PC13
  read 0 and ignored every mode. sa_hw_pin_mode now clocks A..C on first
  use. Board photos (pin-trace.md): the X68 has no multiplexers, it powers
  one row of sensors at a time (5 NPN + P-MOSFET switches; PA8 = bottom
  row; the others most likely PC6..PC9) and reads 15 ADC columns.
- The ADC carries part of the previous channel's charge into the first
  conversion: checks now settle 25 us and throw away 2 conversions
  (sw_adc_steady, median + spread without the extremes). 1a drops an input
  only if it sits near a rail and spikes, twice 20 ms apart.
- Diagnostics: SCAN op 10 status 3 returns the readings, op 11 raw ADC,
  op 12 finder notes (max 10), INFO[27]. Report (4): finder notes, ADC
  check, power-on settle lines, busy numbers.
- Tests: finder 1659, sa_host 387, sa_universal 1178, at32_report_check 59.
- Row power switches (from the board photos): when two or more pins each
  wake sensors from nothing, they are one switched supply per row, not a
  sensor power switch. They become the outer one-hot stage (SW_SF_POWER
  0x10), only ever pulled (selected row weak pull-up, others pull-down),
  never held, never driven; settle_us counts 10 us steps on that stage; the
  program tries 50 us .. 1.6 ms a row. Pretend board ryrows (PA8 + PC6..PC9,
  15 ADC columns, rows rise 150 us): 68/68, ~930 scans/s at 200 us a row.
  Finder 1877, sa_universal 1310, at32_wire_ui ryrows 16.

## Unreleased: Soul AT32, phantom holds on the X68 HE

Report: an Attack Shark X68 HE (RY5088, soul-at32-ry) now and then holds D
or W by itself; its settings came from a MAD68 HE (RT 4 = 0.06 mm,
actuation learned by Key Print, Auto optimise). New test
`fw/keyboards/soul-at32/tests/sa_holds_run.sh`: the pretend X68 (ryrows,
now with ADC carry-over, row rise/fall tails, noise, LED current, short
travel and sensor spread in `fw/tests/finder/fake.c`, all off by default)
through Soul's real key pipeline (matrix.c, soul.c, eeconfig.c), 20 s of
typing + 3 s idle, with the defaults, the owner's settings and owner +
Lowest point. Before: 32 of 135 checks failed. What made keys press or hold
on their own:
- ADC carry-over: part of the previous conversion bleeds into the next
  channel, so holding S pulled D (next in conversion order) past an
  actuation of ~9 counts. 20 % carry: 33 phantom presses with the defaults,
  59 with the owner's settings, most held for seconds.
- Noise against settings made on a quieter board: rest is the low edge of
  the filtered reading, so a noisy key sits 4..10 units "pressed" at rest.
  With RT 4 and Continuous RT it never sees 0 again, and the hold guard
  needs a 16-unit rise: one wobble became a hold of up to 8..13 s.
- Rows read before their supply has settled (blocks saved at 50 us a row).
- LED current moving every sensor's supply further than rest tracking's
  +10 counts.
- Plug-in: a key whose sensor simply rests higher than the others was taken
  for a key held at plug-in and read pressed for its first 3 s.
Fixes (Soul AT32 only; MAD68 / MAD60 builds are unchanged):
- soul_wiring.c: every key reading throws away conversions first, 2 on
  boards with row power switches (else 1); a row-power stage settles at
  least 100 us (SW_POWER_MIN_SETTLE_US).
- matrix.c MATRIX_NOISE_FLOOR (2 counts, soul-at32): a filtered reading
  within twice the noise band the key showed at calibration (or 1.2 x the
  noise measured since, the 0xD6 numbers), plus 2, is at rest (distance 0),
  at most 32 counts.
- matrix.c MATRIX_COMMON_MODE (120, lit builds RY / ML2 only, flash):
  every reading loses half the median movement of the keys at rest.
- Keys held at plug-in are told by each key's own rest from the finder
  (analog_rest_hint, ANALOG_HAS_REST_HINT) after the shift all keys share.
After: 0 phantom presses in every case, all three settings; sa_holds 135 +
171 (lit) checks. Scan: ~1.07 ms -> ~1.2 ms at 200 us a row (~930 ->
~830 scans/s). Sizes: soul-at32 87624 (440 B free), RY 115888, ML2 114140.
Finder 1877, sa_host 786, sa_universal 1641, vendor emulators RY 109,
ML2 76.

## 2.15.10: Soul AT32 1.10 - lights, Key Print, no phantom holds, per-keyboard settings, polling

Abel on 2.15.9 (2026-12-16 21:53Z): "IT WORKED THE KEYBOARD WORKS", then:
lights dark, Key Print records but doesn't read back, random W/D holds,
settings from the MAD68 seem to carry over, no polling-rate choice. Built
by parallel agents (lights research/firmware/program, Key Print, holds,
per-keyboard settings, polling).
- Lights (RY + ML2 builds): WS2812 over SPI2 + DMA on PA10 (6.75 MHz,
  0xC0/0xF0, GRB, 303 us latch), optional power pin; SCAN ops 13..19
  (info, test, off, stage, commit, read, forget), INFO[28]; light block
  "SLIT" 509 B in its own page after the settings (survives reinstall);
  rgb.c runtime layout. Program: "Find the lights" (PA10 alone, then power
  pin candidates; colour order; light one LED, owner presses the key under
  it), Lighting tab once saved. X68 research: ~70 per-key LEDs, power
  likely PB13 high, no underglow fitted.
- Key Print: kp_feed measured strokes from 0; a key resting above 0 (held-
  at-plug-in rest) swallowed every later press and noise counted as
  strokes. Rest level per key, noise-aware gate; KP_APPLY reads 72 keys.
  kp_emu.py (Unicorn, real RY build) + at32_keyprint_ui.
- Phantom holds: ADC carry-over into the next column at runtime (1-2
  discarded conversions per key), row settle >= 100 us, noise floor in
  matrix.c (MATRIX_NOISE_FLOOR), LED common-mode shift removed
  (MATRIX_COMMON_MODE, lit builds), plug-in held keys judged against the
  finder's rest. sa_holds_run.sh (old firmware fails 32/135). ~830 scans/s.
- Per-keyboard settings: keyboards told apart by chip ID (GET_SERIAL 14);
  MadLions settings, game rules, Undo, chip copies and install records are
  per keyboard; nothing is applied to another keyboard; unplug noticed.
- Polling: the X68 already runs high-speed USB at 8000 Hz; new picker
  8000/4000/2000/1000 (eeconfig poll_slower), descriptors follow the real
  link speed, INFO[40..43] link speed, rate, key reads/s.
- Neighbour table loads after the wiring block (soul_init ran first).
- Command handlers built -Os so the generic build fits (87896 / 88064).

## 2.15.11: Soul AT32 1.10.1, lights: find the power switch, settle, resend, bit-bang

The X68 HE's lights stayed dark in 2.15.10: every try ran, none lit, and the
most likely LED power switch (PB13 switched on firmly) was never tried.

### Firmware

Abel's X68 HE on 1.10: every light test answered 0 (ok) and nothing lit,
with PA10 alone, weak pull-ups on PC10-13 / PB12 / PB13 / PA9, pull-downs
on PC10-13, push-pull high on PC10-12 and push-pull low on PC10-11. PB13
was never driven push-pull high, which is the likeliest LED power switch
(the stock firmware drives it high once USB is up). Op 13 with no saved
block answered junk (data PA0, power PA0, order 77, max 121).
- Op 14 (test) in[12] flags: bit 0 the bit-bang sender, bit 1 probe only
  (no frame). in[13] settle ms (0 = 50, at most 250). out[2] = PA10's
  level with its weak pull-up after the power pin and the settle, out[3]
  before it (255 = not read). An LED supply that is off clamps the data
  line low through the LEDs' input diode (reads 0); on, it reads 1: the
  program can find the power switch by probing, no one has to watch the
  keyboard. A probe keeps the power pin set until op 15 / the next test.
- A normal test waits the settle time after the power pin, sends, then
  sends the frame again every 20 ms (main loop) until op 15 or the next
  test. A saved block lights with its power pin set, the first frame 50 ms
  later from the main loop (USB start-up does not wait), then the frame
  again every 20 ms for 2 s, then only on change. Same after a commit and
  after op 15.
- Bit-bang WS2812 sender on PA10 (fallback if SPI2 on mux 5 is wrong on
  this chip): plain push-pull output, bits timed from DWT->CYCCNT at 216 MHz
  (T0H 0.35 us = 76 cycles, T1H 0.8 us = 173, 1.25 us = 270 a bit),
  interrupts off for the frame's bits (~2.1 ms for 70 LEDs), 300 us latch.
  Chosen by the test's flag bit 0 or the light block's order bit 1 (order
  0..3 now: bit 0 RGB / GRB as before). Same bytes and brightness caps as
  the SPI path; switching re-muxes PA10 (mux 5 for SPI2, mux 0 for
  bit-bang).
- Op 13 with no valid block: [4] 255 [5] 255 [6..9] 0.
- INFO[28] = 2 on lit builds (1.10 answered 1).
- SPI path checked against the Artery library (at32lib V2.1.7 headers):
  SPI2 clock APB1EN bit 14 (108 MHz bus: /16 = 6.75 MHz), DMAMUX request
  SPI2_TX = 0x0D, half-duplex transmit master, 8-bit MSB first, CPOL 0.
  PA10 = SPI2 MOSI on mux 5 is NOT in the library (it has no pin table) nor
  in any Artery document in the repo; it comes from the ry5088-flasher
  project's reading of RongYuan's stock firmware. Hence the bit-bang
  fallback.
- PC tests: the pretend boards have an LED supply (sa_fake_leds.c),
  powered only while PB13 is push-pull high (SA_FAKE_LIGHT_POWER=<pin>:
  <mode> | none | off moves it); unpowered, PA10's pull-up reads 0 and
  frames light nothing. sa_ubridge: LR <switch>, T <ms>, LP gains supply
  on / frames sent / bit-bang; M and B let the 50 ms settle pass.
- Program tests that light LEDs with no power pin on the bridge need
  SA_FAKE_LIGHT_POWER=none (or LR none) until they probe for PB13.
- The program's "Find the lights" still reads INFO[28] === 1
  (app/at32finder.mjs): it must take >= 1, or it hides the lights on 1.10.1.
- Checks: sa_host 915 (811 before), sa_universal 1643, sa_holds 135 + 171,
  finder 1877, core 20336, vendor emulators RY 166 (bit-bang edges timed,
  re-mux, 50 ms settle, 2 s resend) and ML2 133, kp_emu RY 35/35,
  at32_finder_check 154, at32_report_check 59. Sizes: soul-at32 87928
  (unchanged, lights not built in), RY 116840 (+720), ML2 115108 (+728).

### Program: find the lights' power switch by itself

Report: the X68 HE's lights never came on. "Find the lights" only tried
the data pin alone, a weak pull-up on the first 7 free pins and a pull-down
on the first 4, then (after asking) push-pull on 4 + 2 pins: on the real
board that was PC10..PC13 push-pull and PB13 only pulled up. The research
says PB13 push-pull high most likely switches the lights' supply.
Program side of the new light ops (INFO[28] 2; firmware in parallel):
- The probe first, no questions: op 14 with flags bit 1 (no frame) reads
  PA10 with its weak pull-up before and after the power pin; an unpowered
  chain clamps PA10 low, so a pin that turns it from 0 to 1 switches the
  lights' supply. PA10 alone first (already 1: the supply is always on).
  Then every pin Soul may use that the wiring doesn't (never PA10, USB,
  SWD, the crystals, BOOT0, PB11), PB13, PB8, PB9, PF7, PC13 first: weak
  pull-up and pull-down; then, after one plain question, push-pull high
  and low (the firmware refuses a pin that fails its drive check). Power
  off (op 15) after every probe. Progress: "Checking pin 3 of 58".
- Each switch found (or the always-on supply) is shown and asked about:
  SPI, then the bit-bang sender (flags bit 0), then one light each way. A
  bit-bang win is saved as order bit 1 and used for the colours and the
  mapping too.
- Nothing found: PA10 alone both ways, then the old visual tries, now
  PB13, PB8, PB9, PF7, PC13 first (push-pull: PB13 high first, 5 high +
  2 low). Older firmware (INFO[28] 1) gets only these, as before.
- Lights report: INFO[28], every probe (pin, mode, before, after, status,
  "power switch"), every try (sender, how many lights, answer), which way
  lit them, the result. Light info with nothing saved says "no block
  saved" (older firmware's junk fields are ignored).
- Tests: at32_lights_check 341 (mock: supply pin and mode, PA10 clamp,
  SPI / bit-bang, one-light supply, older firmware), at32_lights_ui
  MOCK=js 26 (PB13 high) and bridge 22 (this tree's older firmware path),
  at32_finder_check 154, at32_report_check 59, at32_ui 27.

## 2.15.12: Soul AT32 1.10.2, the keyboard works before Windows starts

Report: with Soul on the Attack Shark X68 HE (RY5088, soul-at32-ry), the
keyboard is dead at power-on in the BIOS and the boot menu (choosing which
Windows to start) and only comes on once Windows has loaded.

### Firmware

- **Cause: the 2 s USB port swap.** Soul-AT32-RY (and the BOOT-pad build)
  pick the USB port at start-up and, when the PC has not talked within 2 s,
  restart on the other port. At power-on the PC stays silent far longer than
  that (memory training, POST), so the keyboard kept restarting between its
  wired port and the unwired one right while the BIOS looked for a keyboard;
  Windows asks again later and caught it. A set-up board's wiring block
  already names the port it answered on while the key finder ran: that port
  is now taken and kept, however long the PC takes, with no swap and no
  failed-start count (board.c `board_usb_pinned`). A board with no wiring
  block yet (key finder not run) swaps as before. MadLions V2 (fixed port)
  is unchanged.
- **The BIOS gets the boot keyboard report exactly.** After SET_PROTOCOL boot
  (BIOS, boot menus, UEFI programs) the keyboard report is the 8-byte boot
  report (modifiers, reserved, six keys) instead of the 28-byte NKRO report
  with the boot layout in front: some UEFI keyboard drivers drop a longer
  report. Report protocol (Windows) is unchanged. Shared code (hid.c), so it
  also reaches every other Soul firmware with its next build.
- Still in place: the watchdog, the image check, Esc held at plug-in and the
  program's update mode button. Only the "both ports silent for minutes"
  route to the maker's updater no longer applies to a set-up board (it never
  restarts on its own any more).

### Checks

- `check_vendor_emu.py` (RongYuan 198 checks, MadLions V2 133): a set-up
  HS board and a set-up FS board (wiring block), with no hint, no PC yet, and
  pins pointing at the other port: the block's port every time, no swap
  through 10 minutes of silence, watchdog fed, no strike, mounts when the PC
  talks; an old swap request still in the registers loses to the block. The
  2.15.11 firmware fails 19 of these (it swaps at 2001 ms).
- `check_208_keys_emu.py` 40 (MAD68 build, real hid.c): boot protocol sends
  8-byte reports with A and D in the key list and an all-up report after;
  report protocol sends 28 bytes with the bitmap.
- Sizes: soul-at32 87968 (96 B free), RY 116896, ML2 115140.

Not tried on a real keyboard or a real BIOS yet.
