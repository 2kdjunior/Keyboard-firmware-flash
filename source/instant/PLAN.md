# Soul Instant 68 firmware: how the pieces fit

Board: `/mnt/project-files/soul-keyboard-instant/hw/` (wires: `hw/fw-map/processor-legs.csv`, `keys.csv`). GPL-3 (the talker is the Soul firmware, a libhmk fork).

**Readers** (three STM32G431RBT6, one identical program, `reader/`). Only read keys and stream `common/instant_frame.h`. No settings, no serial port, nothing to configure:
they start, learn their number from legs 40/41, and stream for ever. They own nothing that can be set up wrongly. Watchdog on.

**Talker** (AT32F405RCT7-7, `../fw`, keyboard `soul-instant`). The Soul firmware with a new analogue driver that takes readings from the three
SPI streams instead of its own ADC. All Soul features and the Soul HE program keep working. One program for both talker positions; leg 8 says which.
One USB cable is the normal build (talker B, its crystal, diode, regulator and USB socket left unfitted). The firmware must run right with B absent
(its wires then float: use internal pulls) and with B fitted (B stays quiet while A is alive on USB; the two-cable share-out is a later step).

**Loading everything over one USB cable** (`loader/` + talker): the PC only ever loads the talker, through the AT32's built-in USB loader
(BOOT button held at plug-in the first time, afterwards a command or key hold). The talker program carries the readers' program inside it.
At start-up the talker powers the readers, listens for their frames, and when a reader is silent or its build number is not the one carried,
writes the program into that reader over the debug wires (RSWDIO shared, RSWCLK1..3, RRST shared), checks it, and starts it. Blank readers need nothing special.
A reader that fails three times is skipped and reported over USB; the other keys still work. Never writes when the build number already matches.

Start-up order: S_EN high (readers' supplies), 5 ms, RRST released, wait for frames. Drive S_EN and RRST only high or let go, never low. A_KILL open drain.
RRST has a 2.2k pull-down on the board, S_EN a 12k pull-down. To reset the readers, let RRST go.
The loader also sets each reader's reset leg to input only (NRST_MODE = 1), so a reader that restarts itself does not pull the other two down.
A reader that worked and falls silent: RRST is let go for 6 ms after 0.1, 1 and 10 s, then no more until it has run for a minute.

File ownership: reader/ and common/ = reader work. loader/ = debug-wire programmer. ../fw = talker work.
