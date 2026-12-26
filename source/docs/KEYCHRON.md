# Soul on Keychron and Lemokey Hall effect keyboards

Status, 2026-12-16: **35 builds, one for each layout variant of the 17 Hall
effect (HE) models in Keychron's public source. None of them has run on a real
keyboard.** They compile, and an emulator runs each image through the boot and
the key scan. See "Not tested" at the end.

Everything here comes from Keychron's GPL QMK source:
[Keychron/qmk_firmware](https://github.com/Keychron/qmk_firmware), branch
`2025q3`, commit `57e682caa0a8`. The generator refuses any other commit unless
it is told otherwise.

## The keyboards

Every one of these boards uses the same parts:

- **Chip:** STM32F401xC, with 256 KB of flash and 64 KB of RAM.
- **Clock:** 16 MHz crystal. Soul runs the core at 72 MHz with 48 MHz for USB,
  the same settings Keychron uses.
- **USB:** full speed, so the host polls the keyboard at 1000 Hz.
- **Update mode:** the chip's own ROM DFU, `0483:DF11`.
- **Sensors:** each row of keys has its own ADC pin. The columns are selected
  by a 74HC164 shift register (DS PB3, CP PB5, MR PD2) that moves a single
  "on" bit along. Readings fall when a key is pressed.

What the table's columns mean:

- **Target:** the folder name under `fw/keyboards/`.
- **Stock ID:** the board's USB ID with Keychron's firmware on it.
- **Knob:** "yes" means the knob's push switch works as a key. Turning the knob
  does not work yet.
- **Frame:** the estimated time to read every key once, in ms.
- **RAM:** static RAM in bytes, out of 65,520.
- **Stack:** the RAM left for the stack, in bytes.
- **Image:** the image size in bytes. Code may take up to 131,072 bytes.

| Model | Target | Stock ID | Rows x cols | Keys | Knob | Layers | Frame | Image | RAM | Stack |
|---|---|---|---|---|---|---|---|---|---|---|
| Keychron Q0 HE (numpad) | `keychron-q0he-encoder` | 3434:0B00 | 6x5 | 27 | yes | 4 | 0.44 | 67,784 | 31,180 | 34,340 |
| Keychron Q1 HE ANSI | `keychron-q1he-ansi` | 3434:0B10 | 6x15 | 82 | yes | 4 | 1.32 | 69,108 | 47,340 | 18,180 |
| Keychron Q1 HE ISO | `keychron-q1he-iso` | 3434:0B11 | 6x15 | 83 | yes | 4 | 1.32 | 69,252 | 47,660 | 17,860 |
| Keychron Q1 HE JIS | `keychron-q1he-jis` | 3434:0B12 | 6x15 | 86 | yes | 4 | 1.32 | 69,264 | 48,588 | 16,932 |
| Keychron Q2 HE ANSI | `keychron-q2he-ansi` | 3434:0B20 | 5x15 | 67 | yes | 5 | 1.21 | 68,988 | 42,788 | 22,732 |
| Keychron Q3 HE ANSI | `keychron-q3he-ansi` | 3434:0B30 | 6x16 | 88 | yes | 4 | 1.41 | 69,344 | 49,196 | 16,324 |
| Keychron Q3 HE ISO | `keychron-q3he-iso` | 3434:0B31 | 6x16 | 89 | yes | 4 | 1.41 | 69,340 | 49,548 | 15,972 |
| Keychron Q3 HE JIS | `keychron-q3he-jis` | 3434:0B32 | 6x16 | 92 | yes | 4 | 1.41 | 69,416 | 50,444 | 15,076 |
| Keychron Q4 HE ANSI | `keychron-q4he-ansi` | 3434:0B40 | 5x14 | 61 | - | 5 | 1.13 | 68,660 | 40,884 | 24,636 |
| Keychron Q5 HE ANSI | `keychron-q5he-ansi` | 3434:0B50 | 6x19 | 102 | yes | 4 | 1.68 | 69,596 | 53,652 | 11,868 |
| Keychron Q5 HE ISO | `keychron-q5he-iso` | 3434:0B51 | 6x19 | 103 | yes | 4 | 1.68 | 69,696 | 53,980 | 11,540 |
| Keychron Q5 HE JIS | `keychron-q5he-jis` | 3434:0B52 | 6x19 | 106 | yes | 4 | 1.68 | 69,712 | 54,908 | 10,612 |
| Keychron Q6 HE ANSI | `keychron-q6he-ansi` | 3434:0B60 | 6x21 | 109 | yes | 4 | 1.85 | 69,844 | 55,892 | 9,628 |
| Keychron Q6 HE ISO | `keychron-q6he-iso` | 3434:0B61 | 6x21 | 110 | yes | 4 | 1.85 | 69,760 | 56,180 | 9,340 |
| Keychron Q6 HE JIS | `keychron-q6he-jis` | 3434:0B62 | 6x21 | 113 | yes | 4 | 1.85 | 69,940 | 57,140 | 8,380 |
| Keychron Q12 HE ANSI | `keychron-q12he-ansi` | 3434:0BC0 | 6x19 | 103 | yes | 4 | 1.68 | 69,708 | 53,980 | 11,540 |
| Keychron Q12 HE ISO | `keychron-q12he-iso` | 3434:0BC1 | 6x19 | 104 | yes | 4 | 1.68 | 69,736 | 54,268 | 11,252 |
| Keychron K2 HE ANSI | `keychron-k2he-ansi` | 3434:0E20 | 6x16 | 84 | - | 4 | 1.41 | 69,152 | 47,948 | 17,572 |
| Keychron K2 HE ISO | `keychron-k2he-iso` | 3434:0E21 | 6x16 | 85 | - | 4 | 1.41 | 69,204 | 48,292 | 17,228 |
| Keychron K2 HE JIS | `keychron-k2he-jis` | 3434:0E22 | 6x16 | 87 | - | 4 | 1.41 | 69,160 | 48,916 | 16,604 |
| Keychron K4 HE ANSI | `keychron-k4he-ansi` | 3434:0E40 | 6x19 | 100 | - | 4 | 1.68 | 69,496 | 53,020 | 12,500 |
| Keychron K4 HE ISO | `keychron-k4he-iso` | 3434:0E41 | 6x19 | 101 | - | 4 | 1.68 | 69,520 | 53,364 | 12,156 |
| Keychron K4 HE JIS | `keychron-k4he-jis` | 3434:0E42 | 6x19 | 103 | - | 4 | 1.68 | 69,564 | 53,980 | 11,540 |
| Keychron K6 HE ANSI | `keychron-k6he-ansi` | 3434:0E60 | 5x15 | 68 | - | 5 | 1.21 | 68,964 | 43,084 | 22,436 |
| Keychron K8 HE ANSI | `keychron-k8he-ansi` | 3434:0E80 | 6x16 | 87 | - | 4 | 1.41 | 69,160 | 48,916 | 16,604 |
| Keychron K8 HE ISO | `keychron-k8he-iso` | 3434:0E81 | 6x16 | 88 | - | 4 | 1.41 | 69,244 | 49,196 | 16,324 |
| Keychron K8 HE JIS | `keychron-k8he-jis` | 3434:0E82 | 6x16 | 91 | - | 4 | 1.41 | 69,272 | 50,156 | 15,364 |
| Keychron K10 HE ANSI | `keychron-k10he-ansi` | 3434:0EA0 | 6x21 | 104 | - | 4 | 1.85 | 69,612 | 54,300 | 11,220 |
| Keychron K10 HE ISO | `keychron-k10he-iso` | 3434:0EA1 | 6x21 | 105 | - | 4 | 1.85 | 69,668 | 54,644 | 10,876 |
| Lemokey L1 HE ANSI | `keychron-lemokey-l1he-ansi` | 362D:0510 | 6x16 | 86 | - | 4 | 1.41 | 69,028 | 48,588 | 16,932 |
| Lemokey P1 HE ANSI | `keychron-lemokey-p1he-ansi` | 362D:0610 | 6x15 | 82 | yes | 4 | 1.32 | 68,968 | 47,340 | 18,180 |
| Lemokey P1 HE ISO | `keychron-lemokey-p1he-iso` | 362D:0611 | 6x15 | 83 | yes | 4 | 1.32 | 69,092 | 47,660 | 17,860 |
| Lemokey P1 HE JIS | `keychron-lemokey-p1he-jis` | 362D:0612 | 6x15 | 86 | yes | 4 | 1.32 | 69,108 | 48,588 | 16,932 |
| Lemokey P2 HE ANSI | `keychron-lemokey-p2he-ansi` | 362D:0620 | 5x15 | 66 | yes | 4 | 1.21 | 68,680 | 42,340 | 23,180 |
| Lemokey P3 HE ANSI | `keychron-lemokey-p3he-ansi` | 362D:0630 | 6x16 | 87 | - | 4 | 1.41 | 69,028 | 48,916 | 16,604 |

Boards that differ from the rest (the generator reads all of this from the
source; it is listed here so nobody "fixes" it by hand):

- **Q5 HE JIS:**
  - Sensor power is on **PC12**, not PC13.
  - The EEPROM write-protect pin is **PC8**.
  - The shift register's CP and MR are swapped: **CP = PD2, MR = PB5**.
  - The research notes said the Q5 HE defines no power pin. That is wrong:
    the ANSI and ISO variants define it as PC13 in their own `config.h`.
- **Lemokey P2 HE:** the shift register skips one output before column 0
  (`SHIFTER_START_INDEX 1`).
- **K4 HE and K10 HE:** the Mac/Win switch is the other way round (the pin is
  high on Windows). On the K2 HE and K10 HE the switch is on PB14; on the
  others it is on PB12.
- **Q2, Q4 and K6 HE:** Keychron's keymap has a fifth layer (`FN2` / `FN1`).
  Soul keeps it as layer 4.
- **Q0 HE, Lemokey L1/P1/P2/P3:** no Mac/Win switch. Layers 0 and 1 are
  Keychron's BASE and FN; layers 2 and 3 start empty.

## Update mode (the chip's ROM DFU, 0483:DF11)

The ROM bootloader is part of the chip. Nothing written to flash can remove it,
so a bad image can always be replaced.

From the stock firmware, or from a board that does not start at all:

1. Set the mode switch to **Cable**.
2. Unplug the USB cable.
3. Hold **Esc**, or the **reset button under the spacebar keycap**. On the Q0
   HE, hold the reset key (Keychron calls it `〇`; it is the second key of the
   top row) or the button under the 0 key.
4. Plug the cable in, then let go.

Windows then shows "STM32 BOOTLOADER", `0483:DF11`. It needs the WinUSB driver.
Keychron warns that ST's "GuiSTDFUDev" driver breaks flashing.

From Soul, either of these works:

- Hold the same key (Esc, or the Q0's reset key) while plugging in. Soul's
  Bootmagic jumps to the ROM DFU.
- Use the reset button, as above.

The `SP_BOOT` keycode and the program's "update mode" command also jump to the
ROM DFU.

Cable mode matters. Keychron always asks for it before DFU. The mode switch
pins (PA9, PA10) are also the ROM bootloader's USART1 pins, and PA9 is
OTG_FS VBUS.

## Installing, and going back (for the installer in the program)

**Images**
- Path: `build/keychron/<target>.bin`, built by `tools/build_keychron.py` (sizes and tests; the files in the program come from `tools/build_all.py`).
- Format: raw binary for address **0x08000000**. No container and no header.
- Size: 67-70 KB each.

**Choosing the build**
- `tools/keychron_targets.json` maps the stock USB VID:PID to the target. It
  also lists the keys, rows, columns and Bootmagic key for each.
- Take the PID from the running board before it enters DFU. Or take it from
  the USB device descriptor inside the stock dump, which is
  `12 01 .. .. .. .. .. 40|08 34 34|2D 36 <pid>` in the first 64 KB.
- **Every STM32 shares 0483:DF11.** Accept it only after the user has picked a
  Keychron or Lemokey board, and check the dump.

**Flash layout (STM32F401xC)**
- Sectors 0-3: 16 KB each.
- Sector 4: 64 KB.
- Sector 5: 128 KB.
- Soul's code lives in sectors 0-4 (0x08000000-0x0801FFFF, at most 128 KB).
- Soul's settings live in sector 5 (0x08020000).
- An **F401xE** board (512 KB flash, 96 KB RAM) runs the same image; its
  settings are also in sector 5. Tell the two apart from the DFU interface
  string:
  - `@Internal Flash /0x08000000/04*016Kg,01*064Kg,01*128Kg` = 256 KB.
  - `...,03*128Kg` = 512 KB.

**Steps**
1. **Back up the whole chip.**
   - Read 256 KB (or 512 KB) from 0x08000000, twice, and compare the two reads.
   - A read that fails means readout protection is on. Stop there: an unlock
     erases the chip.
   - Keychron's own instructions flash with dfu-util, so protection is
     expected to be off.
2. Write the image to 0x08000000. Erase only sectors 0-4, using DfuSe's "erase
   sector at address" (0x41). Keep transfers at 1024 bytes or less.
3. **Erase sector 5.** It holds Keychron's own settings. Soul would format it
   by itself on first boot (anything it does not recognise is erased), but
   doing it here avoids a 1-2 s erase at the first start.
4. Read back and compare, then leave DFU (`leave` to 0x08000000).
5. Soul comes up as **`1209:0001`**, raw HID usage page **0xFFAB**, with the
   product string "Keychron Q1 HE ANSI (Soul)" and so on. Keychron Launcher
   and VIA do not see it.

**Back to stock**
- Write the whole backup back, or a Keychron `.bin` the user picks (check that
  its PID is the same board's).
- Keychron's own route works too: QMK Toolbox / dfu-util
  `-a 0 -s 0x08000000:leave -D <file>`.
- The factory key calibration sits in a separate I2C EEPROM that Soul never
  writes. The wireless module keeps its own firmware. So the stock firmware
  comes back calibrated and wireless.

## What Soul does on these boards

- **All of Soul's key features:** Rapid Trigger, Intent Trigger, Key Print,
  Lowest point mode, SOCD / Null Bind, dead zones, tap dance,
  macros, profiles and so on.
- **Profiles and layers:** 4 profiles × 4 layers (5 on the Q2, Q4 and K6 HE).
- **Default keymap:** Keychron's own. Windows base and Fn are layers 0 and 1,
  Mac base and Fn are layers 2 and 3.
  - The **Mac/Win switch** picks layer 0 or layer 2 at start-up.
  - Keychron-only keys become blank, or transparent on the Fn layers:
    lighting, Bluetooth host, battery level, Task View / File Explorer
    shortcuts, and the L1's macro keys. Remap them in the program.
- **Key positions:** each key's reading uses Keychron's travel curve (their
  cubic polynomial, `fw/include/distance_lut_keychron.h`) over a full travel
  of 4.0 mm.
- **Calibration:** the rest position is measured at every plug-in, and the
  bottom-out is learned as keys are pressed.
- **Knob push switch:** works as a normal key (Q0, Q1, Q2, Q3, Q5, Q6, Q12, P1,
  P2).
- **Battery:**
  - If the board runs from its battery (no USB power, no host) for 10 s, Soul
    switches the sensors off and stops the chip.
  - USB power or a move of the mode switch wakes it, and it restarts.
  - A board plugged into a PC never sleeps.
- **Scan timing:** Keychron's own timing is kept:
  - The scan waits 40 µs after each column step.
  - Each row is read once, with a 56-cycle sample at a 9 MHz ADC clock.
  - The first 5 frames after power-up are dropped.
  - A full frame takes about 0.44 ms (Q0) to 1.85 ms (21-column boards).
  - USB is still 1000 Hz.
  - Intent Trigger needs 2 frames to confirm, so it acts about 1.3-1.9 ms
    after the stroke starts.
  - The 40 µs settle may be shorter on the real sensors. Measure it before
    changing it (`ADC_SAMPLE_DELAY` in the generator).

## What it does not do

- **No wireless.**
  - The LKBT51 Bluetooth / 2.4 GHz module is held in reset (PC4 low), and its
    SPI pins are left alone.
  - Soul works by cable only. With the switch on BT or 2.4G and a cable in,
    it still works over the cable.
  - Wireless comes back with the stock firmware.
- **No lighting.** The SNLED27351 / SN3734 LED driver is held in shutdown (SDB
  low). There is no Soul driver for it yet.
- **Knob turning does nothing yet.** Soul has no rotary encoder support.
- **The factory calibration is not imported.**
  - The EEPROM (24Cxx at 0x51 on I2C3, PA8/PC9) is left alone. Its
    write-protect pin is pulled up.
  - Reading it, never writing it, is possible later.
- **Settings are reset when the settings layout changes.** A migration needs
  two copies of the settings on the stack (16 KB on the Q6 HE JIS), which 64
  KB of RAM cannot hold. When a future Soul version changes the layout, these
  boards start over from the defaults instead (`EECONFIG_NO_MIGRATION`).
  - The program should save the user's settings before it updates Soul on
    these boards.
- Keychron Launcher, VIA and the Keychron raw HID protocol do not work with
  Soul.

## RAM (64 KB)

The biggest board, the Q6 HE JIS with 113 keys, would need 61.7 KB of static
RAM with Soul's normal sizes. That leaves 3.8 KB for the stack, under the
4 KB minimum. These builds trim it to **57.1 KB, leaving 8.4 KB** (the table
above has every model):

- **No RGB code or buffers.**
- **`SOUL_SPEED_WINDOW` 4 instead of 8.** Every board but the Q0 keeps 4 speed
  samples per tracker instead of 8 (two trackers per key, -40 B per key). At
  these boards' frames of 0.5 ms or longer, the sample that is at least
  1.5 ms old is always among the last 4, so the speeds come out the same.
  `make -C core test-window` checks that over 500,000 speeds.
- **No heap** (nothing calls malloc).
- **No settings migration** (see above). It would need 16 KB of stack.
- The linker refuses any build that leaves less than **4 KB** for the stack.
  Soul's largest stack frames (`gcc -fstack-usage`) are about 300 bytes.

The 16 KB settings cache (`wl_cache`) is unchanged. It holds the libhmk
settings (up to 12 KB) and the Soul settings (the last 4 KB,
`SOUL_SETTINGS_OFFSET 12288`), the same layout as on every other Soul board.

## For developers

```sh
# Keychron's source (once). Its files are only read, never run.
git clone --filter=blob:none --no-checkout --branch 2025q3 --single-branch \
    https://github.com/Keychron/qmk_firmware.git /home/claude/deps/keychron-qmk
cd /home/claude/deps/keychron-qmk && git sparse-checkout init --no-cone
printf '/keyboards/keychron/*_he/\n/keyboards/lemokey/*_he/\n/keyboards/keychron/common/\n/LICENSE\n' \
    > .git/info/sparse-checkout && git checkout 57e682caa0a821e6de1b589e6f983f266151ab02

# Write the 35 targets + tools/keychron_targets.json
python3 -I tools/gen_keychron.py --qmk /home/claude/deps/keychron-qmk
# Build them all (images to build/keychron/, sizes to build/keychron/sizes.json)
python3 tools/build_keychron.py --deps /home/claude/deps
# Emulator check of the scan wiring (needs `pip install unicorn`)
python3 tools/check_keychron_emu.py build/keychron-*/firmware.elf
# Core logic tests + the speed window check
make -C core test test-window
```

Where things are:

- **`fw/src/hardware/stm32f405xx/analog.c`** (shared with the F401): the
  shift-register column mode (`ADC_MUX_SHIFT_REGISTER`), keys on plain GPIOs
  (`ANALOG_NUM_DIGITAL_KEYS`), the ADC clock (`ADC_CLOCK_PRESCALER`),
  dropping the first frames (`ADC_SKIP_FIRST_FRAMES`), and AN4073 ADC1DC2.
- **`fw/src/hardware/stm32f401xx/board.c`:** the clock (72 or 84 MHz) and the
  sleep request flag.
- **`fw/src/hardware/stm32f401xx/keychron.c`:** sensor power, the radio held in
  reset, LEDs off, EEPROM write protect, the Mac/Win switch and sleeping on
  battery.
- **keyboard.json fields:**
  - `hardware.chip` (`stm32f401xc`), `hardware.sysclk` (72000000).
  - `analog.mux.shift_register` (`ds`, `cp`, `mr`, `columns`, `start_index`).
  - `analog.digital` (`keys`, `rest`, `pressed`).
  - `_soul.defines`: defines every file must see, such as
    `SOUL_SPEED_WINDOW`.
- **`fw/linker/stm32f401xc.ld`:** 64 KB of RAM, no heap, a 4 KB minimum stack.

The existing targets build exactly as before: `mad68he-limited`, `soul-v1`,
`soul-at32*`, `mad60he` and `he60` produce the same sizes. Their images differ
only in the ~30 build-stamp bytes. `test-f401` grows by 16 bytes (the board
hooks).

## Not covered by these builds

- **Newer hardware revisions** with new PIDs:
  - 3434:0B13-0B17, 0B33/0B34, 0B53, 0B63-0B66, 0E24-0E2A, 0E43-0E46,
    0EA3-0EAD, 0BA8.
  - Their source is not public, and they may use another sensor (TMR) and a
    wider ADC range.
  - Identify one first: Keychron's raw HID command `A7 02` returns the MCU
    name. If it says STM32F401, the wiring still has to be learned (key
    finder) and the travel curve re-fitted.
- **Q1/Q3/Q6 HE 8K:** wired only, 8 kHz, so not an F401. Most likely an AT32F405.
- **Q11 HE (split), K3 HE, Q19 HE:** their source is not public.

## Not tested

- **Anything on a real keyboard.** These parts have never run on one:
  - The clock with the 16 MHz crystal, and USB enumeration on OTG_FS.
  - The 74HC164 timing: 16 NOP cycles per edge, about 220 ns.
  - The 40 µs settle, the ADC readings, the travel curve fit, and the 800-count
    initial bottom-out threshold.
  - Bootmagic Esc → ROM DFU, and the reset button.
  - The sleep on battery and its wake-up. In particular: whether PB0 really
    reads low with USB power (Keychron's `USB_POWER_CONNECTED_LEVEL 0`), and
    whether the battery charges while Soul runs.
  - Holding the LKBT51 in reset: does it draw more or less current that way?
  - The Mac/Win switch levels.
  - Flash erase and write of the 128 KB settings sector with the watchdog
    stretched.
- **What was checked:**
  - Every target compiles with `-Werror`.
  - `tools/check_keychron_emu.py` passes on all 35 images. It checks the
    clock registers, every pin, the ADC setup, the 74HC164 column order
    (including the P2's offset and the Q5 JIS's swapped pins), that every
    reading lands on the key `keyboard.json` names, the knob switch, frame
    dropping and counting, the Mac/Win switch, and the stop-mode path.
  - `make -C core test` and `test-window` pass.
