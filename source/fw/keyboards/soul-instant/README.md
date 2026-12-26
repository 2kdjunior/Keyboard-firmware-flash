# Soul Instant 68, the talker's firmware

**Never run on a real board.** Checked on a PC only: the C code by itself, and the finished .bin in an emulator.

Build (needs TinyUSB and Artery's library in the `--deps` folder, no PlatformIO):

    make -C instant/reader                                # only if the readers' program changed
    python3 tools/gen_instant_map.py [keys.csv]           # only if the board changed
    python3 build.py -k soul-instant --deps <folder>
    sh fw/keyboards/soul-instant/tests/run.sh             # about 15 minutes, --quick for instant_emu.py: 4

`build/soul-instant/soul-instant.bin` goes to 0x08000000 through the chip's own USB loader (2E3C:DF11). It carries the
readers' program. `instant/loader/make_load_file.py` makes the 256 KB file Soul HE takes for the first load.

| Where | What |
| --- | --- |
| `fw/include/instant_core.h` | frames, averages, which way a key reads |
| `fw/src/hardware/at32f405xx/instant_link.c` | the three SPI streams, and the readings for the matrix |
| `fw/src/hardware/at32f405xx/instant_board.c` | start-up check, power, loader call, USB sockets, sleep, 0xBA |
| `instant_map.h`, `keyboard.json`, `soul_neighbours.h`, `keys.csv` | made by `tools/gen_instant_map.py` |

- **Into the USB loader, case closed:** Soul HE's button (0xD7), or hold Esc while plugging in. Without a working
  program it goes there by itself: the first 2 KB check the rest at every start, and three failed starts in a row end
  there too. These 2 KB must stay the same in every version (`build.py` stops when they do not:
  `header_sha256` in `keyboard.json`). Only a load cut off while they are being written needs the BOOT button.
- **Which way a key reads** is found per key, from its first press, and kept in flash (page 0x08033800, before the settings).
- **Asleep** the sensors are looked at every 120 ms: a key held that long wakes the PC, a quick tap may not.
- **How long a key takes** (emulator, 216 MHz x 1.25 cycles an instruction, 1.8 in brackets; the chip itself has never
  been timed): newest frame in memory to report ready 17 us on average and 21 at worst (23 and 27), the same with three
  other keys held. Before that 17 us from the sensor to memory, after it 0 to 125 us until the PC's next poll.
  A key's live reading is worked on alone and its report goes out before what is written down about it
  (`MATRIX_REPORT_FIRST`). The keys at rest have their turn every `INSTANT_SCAN_US`, in between.
- **No waiting for the PC's poll:** a report is ready as soon as a key changes. Holding the last look back until just
  before the poll would send no key change sooner.
