# The readers' programmer (runs on talker A)

`instant_loader.h` is the whole interface. `instant_loader_run(mask)` blocks, so call it before USB starts or run USB from `instant_loader_idle_hook()`.
That hook must feed the watchdog: the longest time between two calls is about 4 ms (slower if interrupts are heavy).

| File | What |
| --- | --- |
| `instant_loader.c/.h` | tries, status, order of things |
| `stm32g4_flash.c/.h` | halt at reset, chip checks, boot setting, page by page writing, reading back |
| `swd.c/.h` | the debug wire protocol (ADIv5) |
| `instant_pins.h` | the six pins of talker A |
| `instant_image.c` | brings in `../reader/reader_image.h`, the program written to the readers. Do not include that header next to `instant_loader.h` |
| `make_load_file.py` | talker .bin to the 256 KB first-load file |
| `LOADING.md` | for the owner |
| `test/` | `make` = PC tests, `make arm AT32=<library>` = the real ARM code in Unicorn |

- Order for a reader that differs: put zeros over the start address, erase page 0, write the other pages, write page 0, start address last, compare all of it. A cut anywhere leaves a reader that does not start.
- Clock 1 MHz, then 0.5 and 0.2 MHz on the second and third try. Before the second try the readers' power goes off for 0.1 s, and that try resets through the debug port instead of RRST.
- RRST low is given 5 ms (1.4 ms needed: 2.2k and 3 x 100 nF), high 2 ms (0.15 ms needed).
- Settings (FLASH_OPTR), written only when they differ, and last, when the whole program is in and compared: reset leg input only (NRST_MODE = 1), and the boot bits if the chip could not start from flash. A cut while they are written leaves a chip that reads as protected (level 1): it is opened again, which wipes it, and programmed. Level 2 is refused.
  Such a chip may also have BOOT_LOCK set, and is then deaf on the debug wires until its program sets DBG_SWEN (reader build 3 does that
  first thing). So the second try stops a protected chip where it runs and does not reset it. An empty chip in that state cannot be reached
  by anybody, which is why the settings go last. Whether a real STM32G431 loads BOOT_LOCK = 1 after a cut is not known; the model says yes.
- FLASH_ACR bit 18 (DBG_SWEN) must stay 1 in every write: 0 switches off the debug part.
- After a run RSWCLK1-3 stay driven low and RSWDIO is an input with pull-up. Set all four to plain inputs before switching S_EN off.
