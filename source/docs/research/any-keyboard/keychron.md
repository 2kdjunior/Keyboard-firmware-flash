# Keychron and Lemokey Hall effect boards: putting Soul on them

Researcher: keychron agent. Date: 2026-12-16. Public sources only. Nothing was
run on any keyboard and nobody was contacted.

Keychron's GPL QMK fork was cloned for reading into a scratch folder (branch
`2025q3` @ `57e682c`, 2026-10-30, and `hall_effect_playground` @ `bc56b3c`,
2025-12-01). Upstream libhmk (`main` @ `1d2b2e2`, 2026-10-11) and
`Keychron/MKF` (@ `4b83401`) were cloned the same way.

Every fact below comes from those files unless it says otherwise.
- **[guess]** marks an inference.
- **[web]** marks something read on a web page that could not be checked in source.

## Summary

- **Every Keychron and Lemokey HE board in the public source is an STM32F401.**
  That is 17 models and 35 layout variants. The firmware is linked as
  **STM32F401xC** (256 KB flash, 64 KB RAM). The crystal is 16 MHz HSE and the
  core runs at 72 MHz, with 48 MHz for USB from PLLQ. USB is the full-speed
  OTG_FS port on PA11/PA12, and the update mode is **ST's ROM DFU, 0483:DF11**.
  The source has **no** F411, AT32 or WB32 HE board.
- **Every one of them has the same sensor front end.**
  - Columns are driven by a 74HC164 shift-register chain: DS=PB3, CP=PB5,
    MR=PD2. A single "1" walks down the chain.
  - Each matrix row goes to its own ADC1 pin: PC0-PC3, PA0, PA1. Five-row boards
    drop PC0.
  - Sensor power is enabled on PC13 (active high).
  - The scan waits 40 µs after each column step and samples for 56 ADC cycles.
  - Readings **fall** when a key is pressed: about 3000 at rest, about 2100 at
    the bottom.
  - The only per-board differences are the row pins, the column count (5-21),
    which matrix slots hold a magnetic key, and one Lemokey board with a shift
    offset (P2 HE, `SHIFTER_START_INDEX 1`).
- **Getting in without opening the case:** set the switch to **Cable**, unplug,
  then hold **Esc** (stock firmware) **or the reset button under the spacebar
  keycap**, and plug in. On the Q0 HE the key is `〇` and the button sits under
  the 0 key.
  - The reset button reaches the ROM bootloader whatever is in flash
    [guess: it is wired to BOOT0. Keychron says it brings up "STM32 DFU" even on
    a bricked board].
  - Nothing we write can remove it, so this is the safest target in the whole
    project.
- **Readout protection is most likely off (RDP level 0).** This is inferred:
  Keychron's own instructions flash with QMK Toolbox / dfu-util, which cannot
  erase or write an STM32F4 at RDP level 1 without an unprotect that wipes the
  chip. So a **full-chip DFU backup** should work. The program already detects
  a locked read (`Dfu.read` throws `.locked`) and must stop there.
- **Factory key calibration lives in an external I2C EEPROM**, not in the STM32's
  flash.
  - The chip is a 24Cxx at 7-bit address 0x51 on I2C3: SCL=PA8, SDA=PC9,
    write-protect pin PB10.
  - Reflashing the STM32 never touches it. Soul can **read** it to start with
    Keychron's factory rest and bottom-out values, but must **never write** it.
    (The third-party RMK Q6 HE firmware does write its own calibration there.)
- **Wireless:** every HE board in the source builds Keychron's LKBT51 Bluetooth /
  2.4 GHz module driver. The module is a separate chip on SPI1 with its own
  firmware, which Keychron updates separately.
  - Soul would be **wired only**. The module and its firmware stay untouched, so
    putting the stock image back restores wireless.
  - Soul should hold the module in reset and handle the battery/power-sense pins
    (see "Wireless and battery").
- **Stock firmware is downloadable.** Keychron's HE firmware page lists a `.bin`
  for every PID [web]; the links sit behind JavaScript and this session's proxy
  blocks keychron.com.
  - The safer way back is the full-chip DFU backup taken before installing.
  - A third way back is building from the GPL source.
- **libhmk has no STM32F401 support**, upstream or in our fork. It has only
  `stm32f446xx` and `at32f405xx`, and our fork adds `stm32f405xx`.
  - The port is small. The F446 board/flash code and our F405 one-hot column
    scan cover most of it.
  - New parts: clocks with no PLLSAI or overdrive, the OTG_FS VBUS register
    bits, a shift-register "select" mode, a linker script for 256 KB / 64 KB,
    and a **RAM diet** (see "RAM").
- **The wiring can be generated automatically.**
  - A prototype generator (Appendix A) read all **35** variants from Keychron's
    source. It produced the libhmk mux matrix, digital keys and default keymap
    for each, and all 35 passed its consistency checks (layout ↔ mask ↔ keymap
    counts).
  - A key in the layout whose bit is clear in `analog_matrix_mask` is wired as a
    digital key (it does not use a Hall sensor).
- **Not in the public source (cannot be generated, needs a closer look):**
  - Newer hardware revisions with new PIDs (0x0B13-0B17, 0x0B33/34, 0x0B53,
    0x0B63-66, 0x0E24-2A, 0x0E43-46, 0x0EA3-AD and more). Their changelogs speak
    of "updated hardware" and "inconsistent Hall-sensor readings", and one K2 HE
    review found a **TMR** sensor [web].
  - Q11 HE (0x0BB0, split), K3 HE and Q19 HE.
  - The **Q1/Q3/Q6 HE 8K** (wired only, TMR [web]). Their MCU is unknown
    [guess: Artery AT32F405, because every Keychron 8K board that *is* in the
    source is an AT32F405 with `at32-dfu`: C1/C2/C3 Pro 8K, C100 8K, V1/V3/V6 8K].
    If that holds, the reset button would put them into Artery ROM DFU
    2E3C:DF11, and **Soul AT32 + the key finder would cover them with no case
    opening**.
- **Keychron MKF** (GPL-3 "Magnetic Keyboard Firmware") still holds only its
  LICENSE file (one commit, 2026-11-12).

## Per-model table (models in the public source)

The same for every row below:
- **MCU:** STM32F401 (QMK `processor: STM32F401`, built as STM32F401xC: at
  least 256 KB flash and 64 KB RAM). The exact part (RC/RE) is not stated
  [guess: RC].
- **Update mode:** ROM DFU **0483:DF11**.
- **Clocks:** HSE 16 MHz, 72 MHz SYSCLK.
- **Columns:** 74HC164 chain with DS PB3, CP PB5, MR PD2.
- **ADC:** ADC1 with one channel per row and 56-cycle sampling.
- **Sensor power:** PC13 = 1, wake pin PC5. The Q5 HE config defines no power
  pin.
- **Factory calibration:** I2C3 EEPROM (PA8/PC9, WP PB10; the Q5 HE defines no
  WP pin).
- **LED driver:** SNLED27351 over SPI1 (PA5/PA6/PA7), CS PB8/PB9, SDB PB7. The
  Q2/K6 HE use an SN3734.
- **Wireless:** LKBT51 module on SPI1, reset PC4, interrupts PB1 / PA4. USB
  power sense is PB0 (low = USB present), charge status PB13, mode switch
  PA9 (BT) / PA10 (2.4G).
- **Wireless verdict:** Soul is wired only; the module keeps its own firmware.

Column notes:
- **DFU entry:** Cable mode + hold Esc or the reset button under the spacebar
  while plugging in, unless the row says otherwise.
- **Stock .bin:** Keychron HE firmware page [web]; also a full DFU backup, or a
  build from source.
- **Digital key:** a key that is not magnetic (the knob's push switch), shown
  as its matrix slot and GPIO.

| Model (variants) | Normal USB IDs | Rows (ADC pins) × cols | Keys (analog + digital) | Digital key | Knob (rotary) | Verdict |
|---|---|---|---|---|---|---|
| Keychron Q0 HE (numpad) | 3434:0B00 | 6 (C0-C3,A0,A1) × 5 | 27 (26+1) | [0,0] PA3 | yes | Port. DFU entry: `〇` key / button under 0 |
| Keychron Q1 HE ANSI/ISO/JIS | 3434:0B10 / 0B11 / 0B12 | 6 × 15 | 82/83/86 (n-1 analog) | [0,14] PA3 | B14/B15 | **First target** (most common, the owner named it) |
| Keychron Q2 HE ANSI | 3434:0B20 | 5 (C1-C3,A0,A1) × 15 | 67 (66+1) | [0,14] PA3 | yes | Port |
| Keychron Q3 HE ANSI/ISO/JIS | 3434:0B30 / 0B31 / 0B32 | 6 × 16 | 88/89/92 | [5,5] PA3 | yes | Port |
| Keychron Q4 HE ANSI | 3434:0B40 | 5 × 14 | 61 (all analog) | none | no | Port |
| Keychron Q5 HE ANSI/ISO/JIS | 3434:0B50 / 0B51 / 0B52 | 6 × 19 | 102/103/106 | [0,18] PA3 | yes | Port (no power-pin / WP defines: keep PC13 alone) |
| Keychron Q6 HE ANSI/ISO/JIS | 3434:0B60 / 0B61 / 0B62 | 6 × 21 | 109/110/113 | [0,13] (JIS [3,13]) PA3 | yes | Port; tightest RAM (113 keys) |
| Keychron Q12 HE ANSI/ISO | 3434:0BC0 / 0BC1 | 6 × 19 | 103/104 | [0,0] **PC6** | yes | Port |
| Keychron K2 HE ANSI/ISO/JIS | 3434:0E20 / 0E21 / 0E22 | 6 × 16 | 84/85/87 (all analog) | none | no | Port |
| Keychron K4 HE ANSI/ISO/JIS | 3434:0E40 / 0E41 / 0E42 | 6 × 19 | 100/101/103 | none | no | Port |
| Keychron K6 HE ANSI | 3434:0E60 | 5 × 15 | 68 | none | no | Port |
| Keychron K8 HE ANSI/ISO/JIS | 3434:0E80 / 0E81 / 0E82 | 6 × 16 | 87/88/91 | none | no | Port |
| Keychron K10 HE ANSI/ISO | 3434:0EA0 / 0EA1 | 6 × 21 | 104/105 | none | no | Port |
| Lemokey L1 HE ANSI | 362D:0510 | 6 × 16 | 86 | none | no | Port |
| Lemokey P1 HE ANSI/ISO/JIS | 362D:0610 / 0611 / 0612 | 6 × 15 | 82/83/86 | [0,14] (JIS [3,14]) PA3 | yes | Port |
| Lemokey P2 HE ANSI | 362D:0620 | 5 × 15 | 66 | [0,14] PA3 | yes | Port; **shift offset 1** (`SHIFTER_START_INDEX 1`) |
| Lemokey P3 HE ANSI | 362D:0630 | 6 × 16 | 87 | none | no | Port |

In update mode, the DFU interface name tells the program the real flash size,
so RC (256 KB) and RE (512 KB) can be told apart there:
- `@Internal Flash /0x08000000/04*016Kg,01*064Kg,01*128Kg` = 256 KB
- `...,03*128Kg` = 512 KB

The F401RE also has 96 KB RAM, and each size gets its own build.

Most boards also have a Mac/Win slide switch on PB12, which Keychron maps to
default layer 0 or 2. Two boards define the switch on PB14 instead.

### Models not in the public source

| Model | IDs | What is known | Verdict |
|---|---|---|---|
| New revisions of the Q/K HE (0x0B13-17, 0x0B33/34, 0x0B53, 0x0B63-66, 0x0E24-2A, 0x0E43-46, 0x0EA3-AD, 0x0BA8) | 3434:new PIDs | Changelogs: "Widened the ADC detection range to 900–4,000", "updated hardware", "inconsistent Hall-sensor readings" [web]. Probably a new sensor (TMR) [guess]. MCU unknown, probably still F401 [guess] | **Identify first.** Ask the stock firmware for its chip: Keychron raw HID `A7 02` (DFU_INFO_GET) returns the `QMK_MCU` string and the bootloader type. If it says STM32F401, use the same build with the **key finder** instead of a generated table, and a new travel curve |
| Q1 / Q3 / Q6 HE 8K | not public | Wired only, TMR, 8 kHz [web]. 8 kHz needs high-speed USB, which the F401 does not have | [guess] AT32F405 → **Soul AT32 + key finder** through 2E3C:DF11 via the reset button. Confirm with `A7 02` or the DFU IDs seen after pressing the button |
| Q11 HE (split) | 3434:0BB0 | Firmware listed, source not public | Not now |
| K3 HE, Q19 HE, others | ? | Seen in Keychron's menus only | Not now |

## How the Keychron front end works (from `common/analog_matrix/analog_matrix_scan.c`)

- **Init:**
  - PC13 high (sensor power), PC5 input with pull-up (wake-up).
  - DS, CP and MR are outputs, with MR held low.
  - Row pins in analog mode.
  - ADC1 sequence = the row channels in order, each with `ADC_SAMPLE_56`.
  - `SYSCFG->PMC |= SYSCFG_PMC_ADC1DC2` (AN4073 option 2, the ADC accuracy fix).
  - The first 5 full scans are thrown away ("value of initial ADC seems
    abnormal").
- **Per column:**
  - Column 0: MR low, then high, then shift in a 1, then (start index) extra
    zeros.
  - Every other column: shift in a 0, which moves the single 1 one place along
    (outputs are active high).
  - Each clock edge is padded with about 50 NOPs.
  - Wait 40 µs, convert all rows once, then shift in a 0 to "unselect".
  - Up to 3 conversions are taken while the state is changing (an analog
    debounce).
- **Timing estimate:** about 2 µs to shift + 40 µs settle + about 11 µs to
  convert (6 × 68 cycles at a 36 MHz ADC clock) ≈ 53 µs per column.
  - 15 columns ≈ 0.8 ms per full scan; 21 columns ≈ 1.1 ms.
  - That is about 1 kHz, which matches full-speed USB's 1 kHz polling.
  - [guess] The 40 µs is the sensors' power-up time, with the 74HC164 outputs
    powering each column's sensors. It should be measured before it is
    shortened.
- **Values:**
  - Defaults are `DEFAULT_ZERO_TRAVEL_VALUE 3000` and `DEFAULT_FULL_RANGE 900`.
  - The valid raw range is 1200-3500. A missing switch reads above 3250.
  - Travel follows a cubic polynomial in the raw value: `A1=426.88962,
    B1=-0.48358, C1=2.04637e-4, D1=-2.99368e-8`, with reference rest 3121 and
    bottom 1940, over a full travel of 4.0 mm (`FULL_TRAVEL_UNIT 40`).
  - No board overrides any of this.
  - Soul needs `invert_adc: true` and a distance table fitted to that curve, not
    the GEON/OH49E log curve.
- **Calibration EEPROM layout:**
  - Bytes 0-3: magic = USB VID as a uint32 (`34 34 00 00`, or `2D 36 00 00` on
    Lemokey).
  - Byte 4: the `calibrated` flag.
  - From byte 5: one 3-byte record per key, `[row][col]` in row-major order over
    MATRIX_ROWS × MATRIX_COLS. Each record packs two 12-bit fields: zero_travel
    in bits 0-11 and full_travel in bits 12-23 (GCC bit-field order).
  - The page size is 32 bytes and addresses are 2 bytes.
  - A copy is also kept in QMK's flash EEPROM (wear-leveling, 12 KB backing at
    the end of flash).

## Wireless and battery (what Soul has to do on these boards)

- **Hold the LKBT51 in reset:** drive PC4 low. Keychron's driver pulses PC4 low
  then high to reset the module, so low = reset. Leave the SPI1 pins as inputs.
  - [guess] This keeps the module quiet and saves power. A board put back to
    stock re-inits the module normally.
- **Keep the LED driver shut down:** drive SDB (PB7) low until a SNLED27351 SPI
  driver exists.
- **Battery:**
  - [guess] In Cable mode the board runs from USB. If the switch is left on
    BT/2.4G, Soul would run from the battery with no USB host.
  - So: if PB0 (USB power sense, low = USB present) shows no USB and the mode
    switch (PA9/PA10) is not on Cable, stop the scan, cut PC13, and go to STOP
    mode with a wake-up on PB0.
  - Without this, the battery drains.
- **The update mode needs Cable mode as well.** Keychron always says "toggle
  mode switch to Cable" before DFU [guess as to why: PA9 / PA10 are USART1 pins
  that the ROM bootloader also listens on, and PA9 is OTG_FS VBUS on F4].

## Porting Soul (libhmk) to the STM32F401: file-level plan

The base for most files is `fw/src/hardware/stm32f446xx` (same F4 HAL, same
flash controller and sector style). The column scan logic comes from our
`fw/src/hardware/stm32f405xx/analog.c`, which already has `ADC_MUX_ONE_HOT`,
oversampling, frame counts and column timestamps.

Firmware (`fw/`):

1. **`scripts/drivers.py`:** add `STM32F401XX`.
   - PlatformIO: `board="genericSTM32F401RC"`, `framework="stm32cube"`,
     `platform="ststm32"`, `ldscript="stm32f401xc.ld"`.
   - TinyUSB: `mcu="stm32f4"`.
   - Bootloader: `address=0x1FFF0000`, `magic=0xDEADBEEF`, `app_offset=0`.
   - Flash: `NonUniformSectors([16K]*4 + [64K] + [128K])`.
   - ADC: same pins as F446.
   - Add an `STM32F401XE` entry (512 KB: `+[128K]*2`, 96 KB RAM) for RE boards.
2. **`linker/stm32f401xc.ld`** (and `stm32f401xe.ld`): copy `stm32f446retx.ld`
   and change FLASH to 256K and RAM to 64K - 4, keeping the
   `_board_bootloader_flag` word at the top of RAM.
   - Soul's code (about 95 KB) fits in sectors 0-4 (0x08000000-0x0801FFFF).
   - Wear leveling (virtual 8-16 KB + log 64 KB) rounds up to sector 5 (128 KB
     at 0x08020000), the same place Keychron keeps its settings.
   - A 128 KB sector erase takes about 1-2 s, as on the F446: save settings
     only when idle.
3. **`hardware/stm32f401xx/board_def.h`:**
   - `ADC_NUM_SAMPLE_CYCLES ADC_SAMPLETIME_56CYCLES`.
   - `ADC_OVERSAMPLE 2` at most: six rows × 3 = 18 breaks the "≤16 conversions"
     assert in our F405 analog.c.
   - `ANALOG_HAS_FRAME_COUNT` and `ANALOG_HAS_COLUMN_SEQ`.
4. **`src/hardware/stm32f401xx/board.c`** (from the F446 board.c):
   - **Clock:** HSE 16 MHz, PLLM 8, PLLN 144, PLLP 4 (72 MHz), PLLQ 6 (48 MHz),
     the same as Keychron. `PWR_REGULATOR_VOLTAGE_SCALE2`, **no**
     `HAL_PWREx_EnableOverDrive` (the F401 has none), `FLASH_LATENCY_2`, APB1
     /2, APB2 /1.
     - 84 MHz (M16 N336 P4 Q7) also works but leaves Keychron's tested
       settings.
   - **USB:** drop the whole `RCC_PERIPHCLK_CLK48` / PLLSAI block (the F401
     takes 48 MHz from PLLQ). OTG_FS on PA11/PA12, AF10.
     - VBUS sensing off uses the **older OTG core bits**:
       `USB_OTG_FS->GCCFG |= USB_OTG_GCCFG_NOVBUSSENS;` and clear
       `VBUSASEN|VBUSBSEN`.
     - `USB_OTG_GCCFG_VBDEN` does not exist in the F401 CMSIS headers, so the
       F446 lines will not compile.
     - Only `OTG_FS_IRQHandler`, rhport 0, `BOARD_USB_FS`.
   - **Bootloader jump:** keep the F446 RAM-flag scheme → jump to 0x1FFF0000
     before HAL_Init. It works because the ROM is the bootloader.
   - **Keychron pins at init:**
     - PC13 = 1 (sensor power)
     - PC4 = 0 (LKBT51 held in reset)
     - PB7 = 0 (LED driver off)
     - PB10 = input with pull-up (EEPROM write-protected)
     - PB12 = input (Mac/Win switch)
   - **Keep the IWDG watchdog** from the F405 board.c (about 6.5 s, fed by the
     main loop). It is not needed for safety (the ROM DFU is always there), but
     it avoids a frozen board.
   - **Bootmagic:** hold Esc (key 0 in the generated keymap) while plugging in →
     ROM DFU. Copy the F405 `BOOTMAGIC_*` logic.
5. **`src/hardware/stm32f401xx/analog.c`:** copy `stm32f405xx/analog.c` and add a
   **shift-register select back end** (`ADC_MUX_SHIFT_REGISTER`) next to
   `ADC_MUX_ONE_HOT`.
   - `analog_mux_select(0)`: MR low, then high; DS=1, CP pulse; then
     `ADC_MUX_SHIFT_START` × (DS=0, CP pulse).
   - `analog_mux_select(n>0)`: DS=0, CP pulse.
   - Give each edge at least 20 ns. The 74HC164 needs about 20-25 ns at 3.3 V
     [datasheet-typical]. A few NOPs are enough, so do not copy Keychron's 50.
   - The settle delay uses the existing TIM10 path with `ADC_SAMPLE_DELAY 40`
     (µs) to start.
   - Add `SYSCFG->PMC |= SYSCFG_PMC_ADC1DC2` (enable the SYSCFG clock first).
   - Skip the first 5 frames.
   - DMA2 Stream0 Ch0 and TIM1_UP_TIM10_IRQn are the same on F401 and F446.
6. **`src/hardware/stm32f401xx/{flash.c,crc32.c,timer.c}`:** copy from
   `stm32f446xx`. They work as-is with the sector table from drivers.py, and
   the F401 has the CRC unit.
7. **`src/hardware/stm32f401xx/kc_calib.c`** (optional, second step): read-only
   I2C3 driver.
   - Pins: PA8 SCL, PC9 SDA, AF4, open drain.
   - Read 5 + rows×cols×3 bytes from 0x51.
   - Check the magic against the VID, then seed each key's
     `initial_rest_value` / bottom-out from zero_travel/full_travel (inverted).
   - **Never write it.**
   - Hook: a weak `board_initial_calibration(key, &rest, &bottom)` called from
     `src/matrix.c` init.
8. **`scripts/schema/keyboard.py` + `scripts/make.py`:**
   - Allow `analog.mux.shift_register: {ds, cp, mr, start_index, columns}` in
     place of `select`. Number of states = `columns`.
   - Emit `ADC_MUX_SHIFT_REGISTER`, `ADC_MUX_SHIFT_{DS,CP,MR}_{PORT,PIN}`,
     `ADC_MUX_SHIFT_START` and `ADC_NUM_MUX_SELECT_PINS=columns`.
   - Allow `analog.digital: [{pin, key, active_low}]` for the knob switch, and
     feed it as a fake ADC value (rest or bottom) so the rest of libhmk is
     unchanged.
   - Allow `analog.power: {pin, level}`.
9. **`tools/distance_lut_keychron.py`:** turn Keychron's cubic polynomial into
   the 1024-entry `distance_lut`, normalised to the rest/bottom range. Then
   choose per board: `calibration.initial_rest_value` (≈ 4095 - 3000 after
   inversion) and `initial_bottom_out_threshold` (≈ 900 counts).
10. **`tools/gen_keychron.py`:** the generator (Appendix A turned into a real
    tool). It writes `fw/keyboards/kc-<model>-<variant>/keyboard.json` (+
    `config.h`) for all 35 variants from a **pinned** Keychron commit.
    - Contents: USB name, the rows as `mux.input`, the shift register, the mux
      matrix (column × row → key index + 1), digital keys, and the layer-0 and
      Fn layers from `keymaps/default/keymap.c` (QMK `KC_*` names are already
      Soul's names; Keychron-only codes such as `BT_HST1`, `RGB_*` and `KC_TASK`
      become `KC_TRNS`).
    - The physical layout comes from `x/y/w/h`.
    - `soul` USB IDs: keep Soul's own VID/PID. The program finds Soul by its HID
      usage page.
11. **Encoder** (knob, PB14/PB15): Soul has no encoder support today. Phase 2:
    a small quadrature reader in `board_task` that taps two virtual keys.
12. **RGB** (SNLED27351 / SN3734 over SPI): phase 3. The tables are in each
    variant's `.c` (`g_snled27351_leds`) and can be generated the same way.

### RAM (the real risk on the F401xC)

The current Soul MAD68 build (68 keys) uses **51 KB of bss + 1.7 KB of data**.
The biggest items are:

| Item | Size | Per key |
|---|---|---|
| `wl_cache` | 16 KB | — |
| `soul_kp` | 8 KB | about 118 B |
| `intent_state` | 4.9 KB | about 72 B |
| `soul_lp_keys` | 4.6 KB | about 68 B |
| `rgb_slots` | 3.7 KB | — |
| `soul_noise` | 2.7 KB | about 40 B |

That is roughly 310 B per key. At 113 keys (Q6 HE JIS) the total is about
**65 KB, over the F401xC's 64 KB** before the stack.

Needed for the big boards, enforced by the build:
- Leave out RGB until there is an LED driver (-3.7 KB).
- Set `wear_leveling.virtual_size` to 8192. This only works if the settings
  for the board's key count still fit; check it with the build's size assert.
- Shrink or drop per-key `soul_kp` / `soul_lp` for boards over about 90 keys,
  or put them behind a flag.
- Add a linker assert that leaves at least 4 KB for the stack.

The 60-87-key boards fit with RGB left out. An F401RE (96 KB), detected from the
DFU layout, removes the problem.

## Program side (Soul HE)

- **`app/dfu.mjs`:** add `export const STM32_DFU = { vendorId: 0x0483, productId:
  0xdf11 }`.
  - Checked here: `parseLayout` already handles ST's mixed-sector strings
    (256 KB → 6 sectors, 512 KB → 8).
  - `write()` erases by sector with DfuSe 0x41, which the ST ROM treats as
    "erase the sector at this address". Keep transfers at 1024 bytes or less
    (ST reports 2048).
  - `describeDump` should recognise a Keychron image by finding a USB device
    descriptor (`12 01 .. .. .. .. .. 40|08 34 34|2D 36 <pid>`) in the first
    64 KB, and map the PID to the build.
- **`app/devices.mjs`:** move the Keychron/Lemokey rows from `later` to a new
  `rom-dfu` status.
  - Add 0483:DF11 as "STM32 chip in its built-in recovery mode", accepted
    **only after a Keychron card was picked**. Every STM32 shares this ID, so
    also check the dump.
  - Add the new-revision PIDs as `identify`.
- **New `app/keychron.mjs`** (the flow):
  1. Optional, on a button press: identify the board on the VIA raw-HID
     interface (usage page 0xFF60, 32-byte reports).
     - `A7 02` returns status 0, the type-1 `"STM32F401"` string, type 2, and
       bootloader type 1 (STM32).
     - `A1` returns the firmware version.
     - New-PID boards that answer anything other than STM32F401 are not
       offered this build.
  2. Instructions: switch to Cable, unplug, hold Esc (or the button under the
     spacebar), plug in.
  3. WinUSB driver for 0483:DF11 (the bundled `qmk_driver_installer.exe`
     covers it; Keychron warns that "GuiSTDFUDev" breaks flashing).
  4. **Full-chip backup**: read twice and compare. A failed read means RDP is
     on, so stop. Save to `Documents\Soul HE\stock-backup`.
  5. Pick the build from the PID in the dump plus the flash size from the
     layout.
  6. Write Soul to sectors 0-4, erase sector 5, read back, `leave(0x08000000)`.
  7. **Back to stock**: write the whole backup (or a Keychron .bin chosen by
     hand, checked for the same PID).
     - The external calibration EEPROM was never touched, so stock comes back
       calibrated.
- **Tests:**
  - Extend `fake_dfu.mjs` with an F401 profile (layout string, sector erase,
    RDP-locked mode).
  - Add `app/tests/keychron_check.mjs` covering dump recognition, PID→build,
    and refusal of a locked chip, an unknown PID, or a 0483:DF11 that is not a
    Keychron.
  - Add `fw/keyboards/kc-*/tests` host tests for the shift-register select
    order (state 0 = MR + 1, later states = 0, start offset).

## Effort and order

1. Do the F401 driver + Q1 HE ANSI build + DFU flow first (about 2-3 days of
   work [guess]). The ROM DFU makes it safe to try on real hardware.
   **Still needs one real board**: the USB clock, the 40 µs settle time, the
   sensor values and the RAM headroom have not been tested.
2. Generate the other 34 variants (the generator already passed all of them).
3. Calibration import from the EEPROM, the knob, the battery/STOP handling.
4. New-revision PIDs (identify, key finder, TMR curve) and the 8K boards (via
   Soul AT32 if `A7 02` or the DFU IDs say AT32F405).

## Sources

- Keychron QMK fork, branch `2025q3`: https://github.com/Keychron/qmk_firmware/tree/2025q3
  - `keyboards/keychron/{q0,q1,q2,q3,q4,q5,q6,q12,k2,k4,k6,k8,k10}_he/` and
    `keyboards/lemokey/{l1,p1,p2,p3}_he/`: `info.json`, `*/keyboard.json`,
    `config.h`, `mcuconf.h`, `rules.mk`, `*/<variant>.c` (`analog_matrix_mask`),
    `keymaps/default/keymap.c`, `readme.md` (the "Reset Key" text).
  - `keyboards/keychron/common/analog_matrix/analog_matrix_scan.c`: the 74HC164
    scan, ADC setup, 40 µs, ADC1DC2.
  - `.../analog_matrix.c`, `.../analog_matrix.h`, `.../analog_matrix_eeconfig.h`,
    `.../analog_matrix_type.h`, `.../eeprom_he.c/.h`: calibration, the travel
    polynomial, and the EEPROM layout and address.
  - `keyboards/keychron/common/wireless/{wireless.mk,lkbt51.c,battery.c}`:
    LKBT51 and the power pins.
  - `keyboards/keychron/common/{keychron_raw_hid.c/.h,dfu_info.c}`: `A7 02`
    returning the MCU string.
  - `keyboards/keychron/{c1_pro_8k,c2_pro_8k,c3_pro_8k,c100_8k,v1_8k,v3_8k,v6_8k}`:
    `processor: AT32F405`, `bootloader: at32-dfu`.
  - `platforms/chibios/mcu_selection.mk`: STM32F401 → `MCU_LDSCRIPT ?=
    STM32F401xC`, bootloader 0x1FFF0000.
- Branch `hall_effect_playground` (same scan code; the older HE set):
  https://github.com/Keychron/qmk_firmware/tree/hall_effect_playground
- Keychron HE firmware page (PIDs, versions, revision notes, QMK Toolbox steps,
  "STM32 DFU device connected (WinUSB)"):
  https://www.keychron.com/pages/firmware-and-json-files-of-the-keychron-he-series-keyboards
- Keychron Q HE / Q HE 8K firmware page:
  https://www.keychron.com/pages/firmware-and-json-files-of-the-keychron-qmk-q-he-and-q-he-8k-series-keyboards
- Keychron wireless (Bluetooth / 2.4G) firmware page, which updates the module
  separately and covers "Q HE, K HE":
  https://www.keychron.com/pages/keychron-v-max-q-max-k-max-series-bluetooth-firmware
- Keychron MKF (only a LICENSE file): https://github.com/Keychron/MKF
- Upstream libhmk (hardware: `at32f405xx`, `stm32f446xx` only): https://github.com/peppapighs/libhmk
- RMK Q6 HE firmware (writes its own calibration to the EEPROM):
  https://awesome.ecosyste.ms/projects/github.com%2Ffuchskurt%2Fkeychron_q6_he_rmk
- K2 HE teardown (TMR sensor, 4000 mAh battery): https://aphnetworks.com/reviews/keychron-k2-he/3
- Q1 HE 8K review (wired only, TMR):
  https://www.notebookcheck.net/A-basic-gaming-keyboard-executed-nearly-flawlessly-wireless-be-damned-Keychron-Q1-HE-8K-review.1165481.0.html
- Soul repo: `fw/src/hardware/stm32f446xx/*`, `fw/src/hardware/stm32f405xx/analog.c`,
  `fw/scripts/{drivers.py,make.py}`, `app/dfu.mjs` (`parseLayout` was tested
  here on both F401 layout strings), `app/devices.mjs`, `build/mad68he-limited/firmware.elf`
  (sizes from `arm-none-eabi-size` / `nm`).

## Appendix A: prototype generator (checked on all 35 variants)

Run it as `python3 -I gen.py <path to a Keychron qmk_firmware checkout>`. Its
output for every variant is `pid`, `keys`, `analog`, `digital`, `enc_sw`, `rows`,
`cols`, `shift_start`, `km0` and `stray`. The result: **ok 35, check 0**.

The real tool should also:
- write the JSON
- map keycodes
- pin the Keychron commit and refuse to run on any other.

```python
import json, os, re, sys
root = sys.argv[1]
def load(p): return json.loads(re.sub(r'(?m)^\s*//.*$', '', open(p).read()))
def merge(a, b):
    r = dict(a)
    for k, v in b.items():
        r[k] = merge(r[k], v) if isinstance(v, dict) and isinstance(r.get(k), dict) else v
    return r
def defines(p):
    d = {}
    if os.path.exists(p):
        for m in re.finditer(r'#\s*define\s+(\w+)\s+([^\n/]*)', open(p).read()): d[m.group(1)] = m.group(2).strip()
    return d
def mask_of(cfile):
    m = re.search(r'analog_matrix_mask\[\]\s*=\s*\{(.*?)\};', open(cfile).read(), re.S)
    return [int(v, 2) for v in re.findall(r'0b([01]+)', m.group(1))]
def keymap0(kmfile):  # layer 0 of keymaps/default/keymap.c, split at top-level commas
    t = re.sub(r'//[^\n]*', '', open(kmfile).read())
    m = re.search(r'\[\s*\w+\s*\]\s*=\s*LAYOUT\w*\((.*?)\)\s*,\s*\n\s*\[', t, re.S)
    if not m: return None
    out, depth, cur = [], 0, ''
    for ch in m.group(1):
        depth += (ch == '(') - (ch == ')')
        if ch == ',' and depth == 0: out.append(cur.strip()); cur = ''
        else: cur += ch
    return out + ([cur.strip()] if cur.strip() else [])
for brand in ('keychron', 'lemokey'):
    base = os.path.join(root, 'keyboards', brand)
    for kb in sorted(x for x in os.listdir(base) if x.endswith('_he')):
        kd = os.path.join(base, kb); info = load(os.path.join(kd, 'info.json')); cfg = defines(os.path.join(kd, 'config.h'))
        for v in sorted(os.listdir(kd)):
            kj = os.path.join(kd, v, 'keyboard.json')
            if not os.path.exists(kj): continue
            j = merge(info, load(kj))
            rows = j['matrix_pins']['rows']; ncols = len(j['matrix_pins']['cols'])
            mask = mask_of(os.path.join(kd, v, v + '.c'))
            layout = list(j['layouts'].values())[0]['layout']
            mux = [[0] * len(rows) for _ in range(ncols)]   # libhmk: [column][row] -> key index + 1
            digital = []
            for i, k in enumerate(layout):
                r, c = k['matrix']
                if mask[r] >> c & 1: mux[c][r] = i + 1
                else: digital.append((i, r, c))           # knob push switch (GPIO, see ENCODER_SWITCH_PIN)
            # mux, rows, ncols, cfg.get('SHIFTER_START_INDEX', 0), digital, keymap0(...) -> keyboard.json
```
