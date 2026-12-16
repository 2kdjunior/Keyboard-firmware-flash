# Porting Soul to more MCU families (porting layer)

Date: 2026-12-16. Scope: what a new chip family needs in Soul (`/home/claude/soul68/fw`), how hard each
candidate family is, and an STM32F401/F411 port, which is done and builds.

**Short answer**
- The porting layer is small and clean. All chip-specific code sits behind 5 headers in
  `fw/include/hardware/`. The generic code (`fw/src/*.c`, `core/`) uses no Cortex-M intrinsics and almost
  no floating point.
- The blockers are in `build.py`. It hard-codes `arm-none-eabi-`, `-mcpu=cortex-m4 -mfpu=fpv4-sp-d16 -mfloat-abi=hard`
  and TinyUSB's **DWC2** port. Any chip with another USB IP (fsdev, WCH, ChipIdea), with no FPU, or with a RISC-V core
  first needs those three made per-driver.
- **STM32F401/F411 (Keychron/Lemokey HE, about 20 SKUs): done on branch `port-f401`, commit `4510ec3`. It builds,
  but it has not been tried on hardware.**

---

## 1. What a new chip family needs (checklist)

Line counts are from today's tree (`main` @ `01e0cb3`).

### 1a. Build plumbing (Python)

| Item | Where | What to add |
|---|---|---|
| Driver metadata | `fw/scripts/drivers.py` (one `Driver(...)` per family, about 40 lines each) | Bootloader address + magic (+ `app_offset` when a vendor loader owns the start of flash), flash sector sizes (uniform or not), empty value, ADC input pin list in channel order, pin to `GPIOx`/`GPIO_PIN_n` mapping, TinyUSB MCU name |
| Driver lookup | `fw/scripts/utils.py` `get_driver()` | one `case` |
| Compiler/SDK | `build.py` (driver branch, about 20 lines per family) | CMSIS device define, `F_CPU`, SDK `.c` files, `system_*.c` with the `VECT_TAB_OFFSET` patch, startup `.s`. **Today these are hard-coded for everyone:** the `arm-none-eabi-` prefix, the M4F flags (`mcu = [...]`), and the TinyUSB source list (`dcd_dwc2.c`, `dwc2_common.c`). These must become per-driver for M0/M3/M4-no-FPU, RISC-V, and non-DWC2 USB. |
| Default linker script | `tools/fwfile.py` `default_ldscript()` | one entry |
| Linker script | `fw/linker/<chip>.ld` (158-196 lines, derived from ST's) | `FLASH` = start .. `WL_BASE_ADDRESS` (wear-leveling at the end of flash, from `make.py`); `RAM` minus 16 bytes at the top for the flag words; `_board_bootloader_flag` (and `_board_rescue` for vendor-loader boards) |

### 1b. C driver: `fw/hardware/<driver>/board_def.h` + `fw/src/hardware/<driver>/*.c`

These are the API functions in `fw/include/hardware/{board,analog,flash,timer}_api.h` and `rgb.h`.

| Function block | API | STM32F405 (MAD60/68 HE) | AT32F405 | STM32F446 (upstream) | Notes for a port |
|---|---|---|---|---|---|
| **Clock** | inside `board_init()` | `board.c` 393 lines total | `board.c` 479 | `board.c` 204 | HSE to PLL to `F_CPU`, a 48 MHz USB clock, flash wait states. Keep APB/ADC/timer clocks equal to an existing driver if you want to reuse its `analog.c`/`rgb.c`. |
| **USB device** | `board_init()` + USB IRQ to `tud_int_handler(rhport)`, `BOARD_TUD_RHPORT` | (same file) | (same file) + PHY clock on suspend | (same file) | Pins/AF, core clock, VBUS-sense off (old OTG cores: `NOVBUSSENS`; new: `VBDEN`), the TinyUSB portable for the IP |
| **ADC + DMA + mux timer** | `analog_init/task/read` (+ optional `analog_frame_count/_cycles`, `analog_column_*` when `ANALOG_HAS_FRAME_COUNT`/`ANALOG_HAS_COLUMN_SEQ`) | `analog.c` 475 (oversampling, frame and column counters, one-hot mux, board block) | `analog.c` 314 + `soul_at32.c` 803 (universal AT32 scan) + `soul_at32_hw.c` 185 | `analog.c` 293 (plain libhmk) | Circular DMA of one regular sequence (max 16 conversions on ST), a one-shot timer for the mux settle delay (`ADC_SAMPLE_DELAY` µs), ISR writes `adc_values[]` |
| **GPIO** | inside analog/board | (in analog.c) | (in analog.c) | (in analog.c) | mux select lines (binary or one-hot), analog pins, USB pins |
| **Flash (settings)** | `flash_init/erase/read/write` (+ generic `fw/src/flash.c` 26 for sector sizes) | `flash.c` 123 (wear-leveling-region-only guard, IWDG stretch during 128 KB erase) | `flash.c` 80 | `flash.c` 68 | Word program, sector erase, never below `WL_BASE_ADDRESS`. Wear-leveling store = 8 KB virtual + 64 KB log, rounded up to whole sectors from the end. |
| **Timer** | `timer_init/read` (ms) | `timer.c` 22 (HAL tick) | `timer.c` 30 | `timer.c` 22 | SysTick 1 ms |
| **Cycle counter** | `board_cycle_count()` | DWT `CYCCNT` | DWT | DWT | No DWT on M0 / RISC-V: use SysTick or `mcycle`. `soul.h` builds µs time on top of it. |
| **Bootloader jump** | `board_enter_bootloader()` | magic at the top of RAM + reset, vendor IAP at 0x08000000 | ROM DFU 0x1FFFA400 or vendor | RAM flag, then jump to ROM 0x1FFF0000 before clocks are set up | Jump right after a reset, with clocks in their reset state |
| **Watchdog** | `board_task()` refresh | IWDG + rescue counters (failed boots go to the bootloader) | yes | none | A system reset stops the IWDG, so the jump to ROM is safe |
| **Unique ID** | `board_serial()` | 96-bit UID, 24 hex digits | UID | UID | — |
| **CRC32** | `crc32_init/compute` | `crc32.c` 43 (HW CRC) | `crc32.c` 36 | `crc32.c` 43 | Optional: weak software fallback in `fw/src/crc32.c` |
| **RGB** | `rgb_driver_init/set/flush` (when `RGB_NUM_LEDS`) | `rgb.c` 129 (WS2812, TIM3_CH4 PC9 + DMA1) | — | — | Optional |
| **Vendor loader glue** | `soul_vendor.h` / `soul_rescue.c` 59 | — | `soul_vendor_hw.c` 343 | — | Only for boards that keep a maker's IAP loader |
| `board_def.h` | | 107 | 37 (+153 AT32 lib conf) | 38 | ADC sample time, resolution map, frame/column flags, oversample, RHPORT, watchdog ms |

**Minimum new code for an ST-like chip:** about 250-450 lines of C plus about 60 lines of Python and a linker
script. This assumes TinyUSB already has the USB IP. A brand-new USB IP adds a TinyUSB `dcd_*.c` (about 800-1500 lines).

**RAM floor:** the smallest Soul build (`test-f401`, 67 keys, no RGB) uses **17.8 KB** RAM.
`mad68he-limited` (RGB, board block) uses **52.9 KB**. **Any part with 16 KB of RAM or less is out** (APM32F072,
SN32F2xx, CH32V203 small variants).

### 1c. Upstream libhmk status (checked 2026-12-16, git, `peppapighs/libhmk`)

- `main`/`dev` (v1.9, 2026-10-11) still has only **`stm32f446xx`** and **`at32f405xx`**.
- Open PRs with new chips:
  - **#3 `stm32f411xx`** (vermilion00 / Luca Spengler, 2025-11, unmerged). It runs the F411 at 96 MHz (PLLN 192, P 2, Q 4) and sets `NOVBUSSENS`, the same idea as our port.
  - **#24/#25/#27 `stm32f723xx`** (Fefedu973, "kbhe-75he", 2026-08). It runs the STM32F723 with its built-in high-speed PHY and has its own analog/flash/rgb.
- Other forks: `thienanbeou/unmad-firmware` adds STM32F405 (our base). Other agents' notes list Leiifa60-HE (libhmk, MAD60 HE V2) and Fefe-Nayz/kbhe-monorepo.
- The GitHub API (fork list) was blocked in this session, so forks were not listed in full.
- TinyUSB: deps pin **0.20.0**.
  - **0.21.0** (2026-06-30) adds **HPMicro** (`OPT_MCU_HPM`, ChipIdea HS) and AT32F45x.
  - **master** adds **Geehy APM32F0xx / F103 / F107** (dwc2_apm32.h, fsdev).
  - Still not supported anywhere: **GD32F3/F4** (only GD32VF103), **Nuvoton M480**, **Sonix SN32**.

---

## 2. Candidate families

Effort: **S** = a day, with reuse of an existing driver. **M** = new board/analog/flash files plus `build.py`
per-driver USB/flags, about 1 week. **L** = new architecture or a new TinyUSB port, several weeks.

| Family (keyboards seen on) | Core / clock / RAM | GCC toolchain | SDK / headers (license) | TinyUSB | Effort | Verdict |
|---|---|---|---|---|---|---|
| **STM32F401xE / F411xE** (Keychron Q/K HE, Lemokey P/L HE; ROM DFU 0483:DF11) | M4F 84/100 MHz, 96/128 KB | arm-none-eabi (installed) | ST HAL + cmsis-device-f4 (BSD-3), **already in deps** | Official (`STM32F4`, DWC2 OTG_FS) | **S, done** | **Built.** Next: Keychron's scan layout. Each row has its own ADC pin and the columns come from a **74HC164 shift register**, which the current mux code does not do (M). F401xC (256 KB / 64 KB) needs its own flash/RAM layout. |
| **Geehy APM32F4** (APM32F405: MadLions V1) | M4F 168 MHz | arm-none-eabi | ST HAL works as-is; Geehy SDK on geehy.com (Geehy license, not checked) | Through the STM32F4 DWC2 path (proven on MAD60 HE) | **S** (F405: done today; APM32F411: try the new `stm32f401xx` image) | Yes. Already shipping on F405. |
| **Geehy APM32F0** (APM32F072) | M0 48 MHz, **16 KB RAM** | arm-none-eabi | — | master only (`APM32F0XX`, fsdev) | L | **No**: RAM is below the 17.8 KB floor, and there is no FPU or DWT. |
| **AT32F403A / F407** | M4F 240 MHz, 96-224 KB | arm-none-eabi | ArteryTek/AT32F403A_407_Firmware_Library (**BSD-3**, GitHub) | Official (`AT32F403A_407`, **fsdev**, FS only) | M | Feasible: copy the at32f405 style; `build.py` must pick the fsdev portable. No HE board known on it. |
| **AT32F415** | M4 **no FPU** 150 MHz, 32 KB | arm-none-eabi (`-mfloat-abi=soft`) | ArteryTek/AT32F415_Firmware_Library (**BSD-3**) | Official (`AT32F415`, DWC2 OTG_FS) | M | Feasible (only 4 float uses in `advanced_keys.c`). No HE board known. |
| **GD32F303** (Wooting 60HE+, per wooting.md / case-free-install.md) | M4F 120 MHz, 48-96 KB | arm-none-eabi | GD32F30x Firmware Library (**BSD-3**, GigaDevice; mirror CommunityGD32Cores/GD32Firmware). GD ships Keil/IAR startup files; GCC startup/linker must be written or taken from the community cores. | **Not official.** USBD is the ST "fsdev" IP, so it needs a small `fsdev_gd32.h` glue (or building as STM32F103) | M | Second after F401, if the Wooting bootloader route is open. Flash pages are 2 KB, like AT32. |
| **GD32F4xx: F405/F407/F425/F450** (Wooting 80HE = **GD32F425**) | M4F 168-200 MHz, 128-512 KB | arm-none-eabi | GD32F4xx Firmware Library (**BSD-3**, same mirror) | **Not official.** USBFS is a DWC2 core: add a `dwc2_gd32f4` glue (clock + IRQ + base address, about 50 lines). F425 has no high-speed PHY, so FS only. | M | Good target. The flash sectors are STM32F4-like (16/64/128 KB), so most of `stm32f405xx/flash.c` carries over. Do not assume the STM32F405 binary runs as-is. |
| **WCH CH32V30x** (V303/305/307; ATK68 V2 per one unverified repo) | RISC-V QingKe V4F 144 MHz, 32-128 KB | upstream GCC works (`gcc-riscv64-unknown-elf` 13.2 is in apt here, or xPack `riscv-none-elf-gcc`) with `-march=rv32imafc_zicsr -mabi=ilp32f`. WCH's `"WCH-Interrupt-fast"` needs MounRiver GCC: use the standard `interrupt("machine")` and keep HPE off. | openwch/ch32v307 EVT (**Apache-2.0**, checked) | **Official** (`CH32V307`: USBHS with on-chip 480 M PHY, and USBFS) | L | Later. Needs a RISC-V `build.py` path, no DWT (use SysTick's 64-bit counter), fast-mode 256 B flash pages, PFIC instead of NVIC. Worth it only once a target HE board is confirmed. |
| **HPMicro HPM5300 / HPM6200** (guessed for VXE/ATK) | RISC-V Andes D25/D45 480-600 MHz, 288 KB+ | riscv32 GCC (hpm_sdk docs; xPack works) | hpmicro/hpm_sdk (**BSD-3**, checked). Ships its own TinyUSB + CherryUSB ports. | Official from **0.21.0** (`OPT_MCU_HPM`, ChipIdea HS, built-in PHY). Bump deps first. | L | Speculative. Flash is **external XIP NOR through the ROM API** (erase/program must run from RAM), and the ADC16 is very different. |
| **Nuvoton M480** (M481-M487; MelGeek boards enumerate under VID 0416, MCU unconfirmed) | M4F 192 MHz, 128-160 KB | arm-none-eabi | OpenNuvoton/M480BSP (**Apache-2.0**, checked; has GCC startup) | **None.** M480 USBD (FS) / HSUSBD (HS) look like the NUC121/NUC505 ports, but the port is new work. | L | Blocked anyway: MelGeek firmware is encrypted and there is no known ROM-loader entry (melgeek.md). **M2351**: TrustZone M23 security part, not seen in keyboards, so skip it. |
| **Sonix SN32F2xx** (SN32F248B/F268/F299; older mechanical boards, Aula per aula.md) | M0 48 MHz, about 8-12 KB RAM (approx.) | arm-none-eabi | Headers + ChibiOS LLD in SonixQMK/ChibiOS-Contrib (vendor header license unclear) | **None** (only the ChibiOS USB LLD exists) | L | **No**: RAM is below the floor, there is no TinyUSB port, and no HE board is known. |

**Order to do them:**
1. STM32F401/F411 (done; add the Keychron 74HC164 scan next).
2. GD32F4xx (GD32F425, Wooting 80HE).
3. GD32F303 (Wooting 60HE+).
4. AT32F403A/F415, only if a board shows up.
5. CH32V30x and HPM, only after a RISC-V `build.py` path, and only if a target board is confirmed.

Before item 2, make `build.py` take the toolchain prefix, `-mcpu` flags and the TinyUSB portable list from
`drivers.py` instead of hard-coding them.

---

## 3. STM32F401 port: result

- **Worktree / branch:** `/tmp/port401`, branch **`port-f401`**, commit **`4510ec3`** ("STM32F401/F411 driver
  (stm32f401xx) and a compile-only test-f401 target"). The main checkout was not touched.
- **Build:** `python3 build.py -k test-f401 --deps /home/claude/deps`

  ```
  FLASH:  51,876 B of 384 KB (13.2 %)    FLASH_WL: 128 KB (last 128 KB sector)
  RAM:    17,808 B of 98,288 B (18.1 %)
  text 50196  data 1636  bss 16176
  ```

  - Vector table: SP `0x20017FF0`, reset `0x0800B435`. `OTG_FS_IRQHandler`, `ADC_IRQHandler`,
    `DMA2_Stream0_IRQHandler`, `TIM1_UP_TIM10_IRQHandler` and `SysTick_Handler` are linked, not the default handler.
  - For scale, `mad68he-limited` (RGB + board block) is 95 KB flash / 52.9 KB RAM, which also fits an F401xE.

### What the port contains

- **`fw/src/hardware/stm32f401xx/board.c`** (new, about 200 lines):
  - 84 MHz from HSE (M = HSE/1 MHz, N 336, P 4, Q 7), voltage scale 2, 2 wait states.
  - APB1 42 MHz, so its timers run at 84 MHz; APB2 84 MHz; ADC 21 MHz. **These are the same peripheral clocks as the F405 at 168 MHz.**
  - OTG_FS on PA11/PA12 with VBUS sensing off (`NOVBUSSENS`).
  - The ROM DFU jump (RAM flag, then a jump before clock setup with the SYSCFG system-memory remap).
  - IWDG 2 s, refreshed in `board_task`, which also runs `rgb_task`. Serial from the 96-bit UID. DWT cycle counter.
- **`analog.c`, `flash.c`, `crc32.c`, `timer.c`, `rgb.c`**:
  - Each one `#include`s the STM32F405 driver file. The F401 has the same ADC1 / DMA2 Stream0 / TIM10 / CRC /
    flash controller / TIM3 + DMA1, at the same clocks. So F401 boards get Soul's oversampling, frame and column
    counters, one-hot mux, the write guard that limits flash writes to the wear-leveling area, and the IWDG
    stretch during a 128 KB erase.
- **`fw/hardware/stm32f401xx/board_def.h`**: the F405 ADC settings, `BOARD_TUD_RHPORT 0`, and the watchdog timeout.
  `ADC_OVERSAMPLE` drops 3 → 2 → 1 so that the regular sequence stays within 16 conversions. The HE60 matrix's 9
  mux inputs need 1.
- **`drivers.py` / `utils.py`**: `STM32F401XX` (ROM bootloader 0x1FFF0000, F446 sector map 4×16 + 64 + 3×128 KB, ADC1 IN0-15 pins).
- **`fw/linker/stm32f401xe.ld`**: 96 KB RAM minus 16 bytes, with the bootloader flag at the top.
- **`build.py`**: one STM32F4 branch keyed by driver (device define, `F_CPU`, startup file). **`stm32f446xx`
  (he60) builds again.** Before this, `build.py` stopped with "unknown driver".
  - `mad68he-limited` and `soul-at32` still build to the same size.
  - Their bytes differ in about 30 places, which is the same build-stamp difference seen between two builds of unchanged `main`.
- `core/` tests: 20,333 checks, 0 failed.
- **`fw/keyboards/test-f401`**: the HE60 matrix on an F401 with an 8 MHz HSE. **Compile-only placeholder, not for
  flashing.** Its README says so.

### What is untested

All of it on hardware. The open points:
1. The clock tree with each board's real crystal.
2. USB enumeration on OTG_FS.
3. The `SP_BOOT` jump into ROM DFU with the remap.
4. IWDG timing, and the erase stretch on a real 128 KB sector.
5. The ADC/mux timing. It should be identical to the F405, but has not been measured.
6. Scan rate and main-loop headroom at 84 MHz, half the F405's speed.
7. RGB: compiled, but not built by the test target.
8. F411xE running the image (it should, as a superset).
9. F401xC (64 KB RAM) is **not** covered by this linker script.
10. USB is full-speed only, so polling tops out at 1 kHz.

**Not done yet for Keychron:**
- Keychron's row-ADC + 74HC164 column scan needs a new mux mode in `analog.c`: shift a single 1 through DS/CP, and handle MR.
- A `keyboard.json` per model, taken from Keychron's GPL QMK source (pins listed in `docs/research/others.md`).

Recovery is always possible: the ROM DFU cannot be erased (reset button under the spacebar, or BOOT0), and
`dfu-util -a 0 -s 0x08000000:leave -D firmware.bin` puts any image back.
