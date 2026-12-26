# Soul Instant 68, the talker's firmware

**Never run on a real board.** Checked on a PC only: the C code by itself, and the finished .bin in an emulator.

Build (needs TinyUSB and Artery's library in the `--deps` folder, no PlatformIO):

    make -C instant/reader                                # only if the readers' program changed
    python3 tools/gen_instant_map.py [keys.csv]           # only if the board changed
    python3 build.py -k soul-instant --deps <folder>
    sh fw/keyboards/soul-instant/tests/run.sh             # about 15 minutes (instant_emu.py alone with --quick: about 10)
    python3 instant/tests/whole_board.py                  # everything together, the readers' real program too: about 20 minutes, --quick: 10

`build/soul-instant/soul-instant.bin` goes to 0x08000000 through the chip's own USB loader (2E3C:DF11). It carries the
readers' program. Soul HE carries it (`python3 tools/bundle_instant.py`) and writes it with **Load Soul Instant 68**: see
`instant/loader/LOADING.md`. `instant/loader/make_load_file.py` makes a 256 KB file for other programs.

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
- **It runs but the PC does not see it:** hold Esc at plug-in (that needs reader 1); if that fails, BOOT.
- **A reader that worked and falls silent:** its keys are let go at once, and the readers' shared reset wire is let go for
  6 ms after 0.1, 1 and 10 s. All three restart, and held keys of the other two stay down. The wire is never driven low.
- **PC asleep:** the USB clock keeps running (no stop-clock here), so a wake-up or a bus reset always gets through.
- **Which way a key reads** is found per key, from its first press, and kept in flash (page 0x08033800, before the settings).
  A key that was down at plug-in and is let go looks the same at first; it is told apart by the reading going back towards
  the sensor's middle and towards the other keys (`ic_judge` in `fw/include/instant_core.h`). It then rests where it is.
- **Asleep** the sensors are looked at every 120 ms: a key that goes down and stays down that long wakes the PC, a quick
  tap may not. A key that was down already when the PC went to sleep does not.
- **How long a key takes** (emulator, 216 MHz x 1.25 cycles an instruction, 1.8 in brackets; the chip itself has never
  been timed): newest frame in memory to report ready 17 us on average and 21 at worst (23 and 27), the same with three
  other keys held. Before that 17 us from the sensor to memory, after it 0 to 125 us until the PC's next poll.
  A key's live reading is worked on alone and its report goes out before what is written down about it
  (`MATRIX_REPORT_FIRST`). The keys at rest have their turn every `INSTANT_SCAN_US`, in between.
- **No waiting for the PC's poll:** a report is ready as soon as a key changes. Holding the last look back until just
  before the poll would send no key change sooner.
