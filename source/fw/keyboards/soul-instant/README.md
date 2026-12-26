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
  there too. These 2 KB must stay the same in every version (the emulator prints their hash). Only a load cut off
  while they are being written needs the BOOT button.
- **Which way a key reads** is found per key, from its first press, and kept in flash (page 0x08033800, before the settings).
- **Asleep** the sensors are looked at every 120 ms: a key held that long wakes the PC, a quick tap may not.
