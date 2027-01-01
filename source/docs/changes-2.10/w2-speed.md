# 2.10 speed (W2): less CPU per main-loop pass, a leaner ADC interrupt, STATS

Research behind it: `research/swarm-2026-12-19/latency.md` items 1, 2, 3 and 6a/6b,
`chip-limits.md` item 7, `windows-driver.md` item 1. Everything below is proven in the
core tests and the Unicorn emulator only. Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once).

## What changed

### 1. `layout_task` looks only at keys that have something to do (`fw/src/layout.c`)
- A new `layout_keys_to_process()` builds a bitmap per pass: a press or release (the
  matrix state differs from the one last seen), a press left for later (Tap Dance), a
  pressed key with an active advanced key (Null Bind/SOCD, DKS, Tap-Hold, Toggle, Macro,
  Tap Dance get hold events), or every key while the XInput gamepad is on.
- `layout_process_key()` runs only for those, still in key order. For any other key the
  call changed nothing (no branch ran; its state was written back as it was).
- When no key needs a call, `advanced_key_tap_dance_busy()` and
  `advanced_key_tap_hold_waiting()` (two loops over the 32 advanced keys) are skipped too.
- Quick Stop and Multi-tap (`soul_layout_task`), the advanced-key tick and the reports
  run exactly as before.
- **Measured** (emulator, defaults: Intent + Rapid Trigger + Key Print on every key,
  nothing moving): `layout_task` **6,770 -> 1,020 instructions per pass**; with W held
  6,774 -> 1,024.

### 2. Less work per key and frame
- `core/soul_core.c`: the Intent speed `(int64_t)dd * 16000 / dt` is now
  `soul_speed_scale()`, a 32-bit divide (|dd| <= 255, so the product fits; any dt over
  INT32_MAX gives 0, as before). **Exactly the same results**: the core test
  `test_210_speed_scale` compares it with the 2.09 formula for every dd in -255..255
  against every dt 1..65,536 us, a geometric sweep (x1.0007) to 2^32 and the edges
  (4,080,000, INT32_MAX, 2^31, 2^32-1): 0 differences in 33.5 M cases.
  **Measured**: 64-bit division while 8 keys move for 30 ms: 459,684 instructions on 2.09
  (56 per key and frame), 0 now.
- `soul_noise_feed_ex()` (core): the idle readings are taken only on scans the caller
  picks; strokes, the settle timer, the deepest unpressed movement **and the times the
  pending readings start and go into the measurement** are followed on every call
  (a new `p_open` flag), exactly as with every reading. `soul_noise_feed()` is the same
  as 2.09 (all tests unchanged).
  - Why the timing matters: a first version started the 50 ms pending window at the
    first *sampled* reading. That shifted when pending readings go in, and the start
    of a slow 0.6 mm movement (still under the idle limit) went in as noise more often:
    check_208_misclick test 32 then read peak-to-peak 10 instead of 4. With the window
    kept on every call it goes in only when it does with every reading sampled
    (core test: 300 slow movements at random phases, 56 extra with the first version,
    0 now).
  - Seen on the way (2.08 behaviour, not changed, for W5): even with every reading,
    72 of those 300 slow movements had their start counted as idle noise, because a
    pending window that ends during the first ~15 ms of a slow movement goes in whole.
- `fw/src/soul.c`: the idle measurement runs on a quarter of the keys each frame
  (`SOUL_NOISE_EVERY`, default 4), which quarter picked by a xorshift per frame, so a
  wobble in step with the scan is still seen (a fixed key + frame pattern would alias:
  the check_208_misclick test 32 jitter of 0/+4 every other scan would read 0).
  - What 0xD6 reports: the deepest movement is exact; peak-to-peak and standard
    deviation come from a quarter of the readings. Core test `test_210_noise_sampled`
    (160,000 readings of +-3/+-4 noise with brushes and presses): deepest and
    peak-to-peak identical, sd x10 within 1, 30,000-40,000 readings against
    65,535.
  - The measurement window of 65,535 readings now lasts ~4x longer (about 3 minutes at
    the real scan rate instead of 42 s). The app's 5 s noise check still gets ~2,000
    readings per key.
  - No existing check's numbers moved (check_208_misclick 32 still reads p2p 4, sd 19-21).
  - **Measured**: noise statistics 3,932 -> 2,962 instructions per frame at rest (-25 %).
    Skipping whole calls gave 1,973, but then the pending window moves and the noise
    readings change (see above); the window bookkeeping on every call costs ~14 per key.
- Together (emulator, defaults, nothing moving): `matrix_scan` 46,155 -> 42,141 per frame
  (679 -> 620 per key); scan + layout **52,924 -> 43,160** instructions (-18 %).

### 3. ADC interrupt (`fw/src/hardware/stm32f405xx/analog.c`, MAD68 and other F405 boards)
- `HAL_ADC_ConvCpltCallback`: the next column is selected and its settle timer started
  **before** the averaging (2.09 averaged first). The averaging runs during the settle
  time; the next conversion starts only when the timer runs out, so the buffer it reads
  is never written under it. The settle time itself is unchanged; each column comes
  about the averaging time (~1 us, guess) sooner, ~15 us per frame (latency.md 6a).
- `analog_start_dma()`: after every `HAL_ADC_Start_DMA` the DMA half-transfer interrupt
  is turned off again (the HAL turns it on because it sets a callback nobody uses): one
  interrupt (~60 instructions) less per column (latency.md 6b).
- **Not changed**: sample time (`ADC_NUM_SAMPLE_CYCLES`, 28 cycles,
  `fw/hardware/stm32f405xx/board_def.h`) and settle time (`ADC_SAMPLE_DELAY`, 10 us,
  `keyboards/mad68he-limited/config.h`). Both were already config macros; they need the
  real-board noise test before any change.
- Proven in `check_210_speed_emu.py` test 3 (analog_init, then the timer and DMA
  interrupts run by hand): the 16 select-pin writes and the timer start come before the
  first write of the averages; the averages are right; the stream's HTIE bit is 0 and
  TCIE 1 after every start. On 2.09 the same check finds 0 pin writes before the
  averaging and HTIE on.

### 4. `rand()` out of the lighting (`fw/src/rgb.c`)
- Digital rain used newlib `rand()`, which pulled in assert, fprintf, stdio, malloc and
  signal. Now a 32-bit xorshift with the same chance per column (1 in 24).
- **Measured** from the map/nm: rand, srand, printf/vfprintf, malloc/free, stdio,
  signal/raise are all gone from the MAD68 image. (The newlib exit chain is still listed
  as archive members, but `--gc-sections` drops it: nothing of it is in the elf.)

### 5. STATS, command 0xB3 (read only) (`fw/src/soul.c`, `fw/include/soul.h`)
- `SOUL_CMD_STATS = 0xB3` in the command enum. Format (fixed for W6's UI), little-endian:
  out[0] 0xB3; [1..4] main-loop passes per second u32; [5..8] full matrix scans per
  second u32; [9..10] average columns handled per pass x10 u16; [11..12] average host
  wait us u16; [13..14] most host wait us in the window u16; [15..16] reports that waited
  more than 1.5 poll intervals u16; [17..18] average scan-to-report us u16; [19] 1 =
  high-speed USB (from `soul_usb_high_speed()`, declared here weak returning false; W3
  sets it).
- Counted over 1 s windows (`timer_read()`); the command returns the last whole window,
  all 0 until the first ends. Cost (measured): 24 instructions per pass with nothing
  happening, 136 per pass when a report goes out every pass (two clock reads).
- Hooks: `matrix_scan` (pass start, columns), `matrix_frame_end` (full scans),
  `matrix_scan_key` (a key changed: the column's read time), `hid.c` (report waiting,
  loaded into the endpoint, taken by the host in `tud_hid_report_complete_cb`).
- Definitions:
  - host wait = report loaded into the endpoint -> the main loop sees TinyUSB's
    complete callback. It reads **up to one main-loop pass long** (the callback runs in
    `tud_task`, not in the interrupt).
  - missed = host wait > 1.5 poll intervals (1,500 us at full speed, 187 us at high
    speed).
  - scan to report = the read time of the column that saw the first change not yet
    reported -> that report loaded into the endpoint (includes any wait for a busy
    endpoint). A change that does not change the report (a layer key) is not counted.
  - columns per pass: a whole frame at once counts all its columns (1 on a driver
    without columns, e.g. AT32).
  - samples over 65,535 us (a suspend) count as 65,535.
- `SOUL_STATS` (default 1) can leave it all out; **soul-at32 (generic) sets it to 0**
  (flash, see below) and then refuses 0xB3.
- `docs/PROTOCOL.md` has the B3 row.
- `check_210_speed_emu.py` test 4 plays USB and the host: 100 passes/s and 100 full
  scans/s at a pass every 10 ms, 15.0 columns per pass (whole frames in the emulator);
  a 1000 Hz host taking each report 700 us later -> wait 700, missed 0, scan-to-report
  0; every 4th report 2.5 ms late -> wait 1,150 avg, most 2,500, 25 missed; two changes
  0.3 ms apart with one poll a ms -> scan-to-report 350 avg (0 and 700), wait 1,000.

## Tests
- Core: `test_210_speed_scale`, `test_210_noise_sampled` (new). All others unchanged.
- New emulator check `fw/keyboards/mad68he-limited/tests/check_210_speed_emu.py`
  (sections 1-4 above). It fails on 2.09 at every section (layout 6,770 instructions,
  459,684 64-bit division instructions, pin writes after the averaging and HTIE on,
  0xB3 refused).
- No existing check's assertions changed.

## Flash / RAM (built from this branch)
| Build | Base (c36b83f) | W2 |
|---|---|---|
| mad68he-limited | 95,836 B flash / 53,400 B RAM | **89,944 / 53,064** (-5,892 / -336) |
| soul-v1 | 96,916 / 53,960 | 90,960 / 53,624 |
| soul-at32-nuphy | 68,372 / 53,752 | 69,328 / 53,840 (no rand() there; STATS on) |
| soul-at32 (generic, 86 KB) | **88,232: already 168 B over** | 88,484: 420 B over (STATS off) |

- MAD68: rand() and what it pulled in -6.4 KB; STATS about +640 B; the layout gate +280 B.
- soul-at32 (generic): **the base commit already does not link** (168 B over its 86 KB,
  settings v5). This work adds 252 B there with `SOUL_STATS 0` (layout gate +280 B, noise
  sampling, speed divide; STATS on would be ~+900 B). The integrator has to find room on
  that build anyway; the AT32 build has no rand() to drop.
- AT32 builds need the deps as `at32lib` (`~/deps` names it
  `AT32F402_405_Firmware_Library`); I built them with a symlink farm in `/tmp/w2deps`.

## Not proven on hardware
- CPI on the APM32: instruction counts are exact, times are not. STATS is the way to
  read them on the board (passes/s, columns per pass: about 1 = headroom, 3+ = the CPU
  is the limit).
- The ADC reorder assumes the next conversion cannot start before the averaging ends
  (it needs the 10 us settle timer first; all interrupts are at the same priority, so
  the timer interrupt cannot cut in). Worth one look at the rest noise (0xD6) on the
  board, which should not change.
- The DMA half-transfer bit is cleared while the stream runs; RM0090 allows writing the
  interrupt-enable bits then, and the HAL's own IRQ handler does the same.
- STATS host wait is measured in the main loop; on the board it should read ~500 us
  average at 1000 Hz.
