# Soul on any keyboard: the universal route (identify the chip, then a debug probe)

Research agent "universal route", 2026-12-16. Desk research only: nothing was run
on any keyboard, probe or chip, and nobody was contacted. Read first:
`docs/OTHER-BRANDS.md`, `docs/AT32-KEY-FINDER.md`, `docs/CASE-FREE.md`, `app/dfu.mjs`,
`app/at32finder.mjs`, `fw/include/soul_at32_hw.h`, `desktop/main.js`.

Marks: **[guess]** = my inference, not checked against a datasheet or a real chip.
**[src N]** = see the numbered sources at the end. Anything without a mark is from a
source, or is how ARM debug works (ADIv5 / ARMv7-M / ARMv8-M architecture manuals).

---

## 0. Where this fits, and the honest limits

Soul HE already has three ways onto a board: the **maker's updater** (MadLions V1/V2,
RongYuan case-free), the **chip's ROM recovery mode** over USB DFU (AT32, `app/dfu.mjs`),
and the **key finder** to learn the wiring (`app/at32finder.mjs`). This document adds
the last-resort route that works whatever the maker did:

| Route | Needs | Works on | Fails when |
|---|---|---|---|
| A. Maker's updater | the maker's protocol and a stock image | boards already reverse-engineered | protocol unknown, signed, or no stock image |
| B. ROM bootloader (BOOT pad) | case open, BOOT0 to 3.3 V | chips with a USB ROM bootloader (ST, GD32, AT32, APM32, WCH, RP2040) | no USB ROM loader (Nuvoton, Sonix, nRF), readout locked |
| **C. Debug probe (SWD)** | case open, 3-4 wires, a $4-12 probe | **every ARM Cortex-M chip**, whoever made it | readout locked (backup impossible), RDP level 2 / FAP high / ICE lock (nothing possible), RISC-V chips (need WCH-LinkE) |

What "any keyboard" really means after this research:

- **Any ARM Cortex-M keyboard whose flash is not read-locked**: yes. Identify, save the
  whole chip, flash Soul, learn the wiring, put stock back later. This covers STM32,
  APM32 (Geehy), GD32 (GigaDevice, e.g. Wooting), AT32 (Artery, RongYuan, MadLions V2),
  Nuvoton NuMicro, HK32/MM32/N32 clones, RP2040.
- **ARM but read-locked (RDP level 1 / FAP low / Nuvoton LOCK)**: possible only by a
  mass erase. The stock firmware is then **gone forever** unless a vendor image exists.
  The program must never do this without an explicit, typed confirmation.
- **RDP level 2 / AT32 "FAP high" / GD32 SPC high (0xCC)**: debug port permanently
  off. Nothing can be done short of replacing the chip.
- **RISC-V (WCH CH32V, HPMicro, GD32VF, AULA WIN PRO boards, reported ATK68 V2)**: Soul is
  ARM-only today. A WCH-LinkE can identify and back them up, but Soul needs a RISC-V
  port first. Not in phase 1.
- **8051 (Sinowealth SH68F90 / BYK, VID 258A), Sonix SN34F280, YiChip YC3121**: no
  Hall-effect Soul possible (no port, 8-bit, or no open code). Identification still
  tells the user why.
- **Soul still needs a port per chip family** (clock, USB core, ADC, flash). The probe
  removes the "how do I get code onto it" and "what chip is it" problems, not the
  porting. The key finder removes the "how is it wired" problem.

---

## 1. Identifying the MCU without vendor documents

Do these in order; each step is cheaper and safer than the next. Steps 1.1-1.3 touch no
hardware beyond reading what the PC already sees.

### 1.1 USB descriptors the keyboard already shows

The program already lists VID:PID (`app/devices.mjs`). Add for unknown boards: the
manufacturer / product / serial strings, `bcdDevice`, the HID report descriptors
(usage pages), and the configuration descriptor (endpoint sizes: **512-byte bulk or
1024-byte interrupt max packet = high-speed USB**, which narrows the field to chips
with a HS core or a ULPI PHY: AT32F405/F402, STM32F4 + USB3300, GD32F4 + ULPI, HPM,
CH32V307, Nuvoton M480 HSUSBD).

**VID tells the chip only when the maker kept the chip vendor's demo VID.** Cheap
boards often do:

| VID | Owner | Meaning on a keyboard |
|---|---|---|
| 0483 | STMicroelectronics | STM32 demo VID kept (or ST ROM DFU 0483:DF11) |
| 28E9 | GigaDevice | GD32 (ROM DFU 28E9:0189 [src 15]) |
| 2E3C | Artery | AT32 (ROM DFU 2E3C:DF11, `app/dfu.mjs`) |
| 314B | Geehy | APM32 (ROM DFU 314B:0106 [src 12]; AULA update mode 314B:03EC in OTHER-BRANDS) |
| 0416 | Winbond / Nuvoton | Nuvoton NuMicro (NUC123/NUC126/M031/M480...) |
| 1A86 | QinHeng (WCH) | CH32 / CH55x / CH58x; WCH-LinkE probe 1A86:8010 (RV) / 8012 (DAP) [src 13] |
| 4348 | WinChipHead (WCH) | WCH ROM ISP 4348:55E0 [src 14] |
| 0C45 | Microdia | Sonix SN32 keyboards |
| 258A | Sino Wealth | 8051 keyboards (SH68F90/BYK): not a Soul target |
| 04D9 | Holtek | Holtek HT32 (ARM M0+) or 8-bit Holtek [guess for which] |
| 2E8A | Raspberry Pi | RP2040 / RP2350 (BOOTSEL 2E8A:0003 / 000F) |
| 1915 | Nordic | nRF52 (wireless boards) |
| 34B7 | HPMicro | HPM RISC-V [guess] |
| 05AC | Apple | Mac-mode spoofing: says nothing about the chip |

Keyboard-maker VIDs (373B MadLions, 3151 RongYuan, 31E3 Wooting, 3434 Keychron, 352D
DrunkDeer, 19F5 NuPhy...) say nothing about the chip. **Never send anything** to an
unknown board to learn more (the existing rule); reading descriptors is passive.

### 1.2 The maker's firmware update file (offline, no hardware)

Extend `app/fwcheck.mjs` with a generic fingerprinter. Algorithm:

1. **Unwrap**: Intel HEX, DfuSe (`"DfuSe"` prefix, target address per element), UF2
   (magic `0x0A324655`), zip, known vendor headers (RongYuan `AT32F405 8KMKB`, MadLions
   header), or the image is inside the updater `.exe` (search the exe's resources for a
   vector table, see 2). If the whole thing has ~8 bits/byte entropy and no vector table
   anywhere, it is **encrypted**: fingerprinting stops, go to 1.4.
2. **Architecture** from the first words at each candidate offset:
   - ARM Cortex-M: word0 = initial SP in RAM (`0x2000_0000-0x2010_0000`, or
     `0x1000_xxxx` CCM on STM32F4), word1 = reset handler, **odd** (Thumb), inside the
     image's address range; words 2-15 mostly odd or zero.
   - RISC-V (WCH CH32V, GD32VF103, HPM): word0 is an instruction, not an address:
     low 7 bits `0x6F` (`jal`/`j`) or `0x17`/`0x97` (`auipc`) [guess for which
     toolchains use which]; WCH images follow with a table of even handler addresses.
   - 8051 (Sinowealth): byte0 = `0x02` (LJMP) + 16-bit target.
   - RP2040: 256-byte boot2 with CRC-32 at offset 0xFC, then a Cortex-M0+ vector
     table at 0x100, addresses `0x1000_xxxx`.
3. **Link address** from the reset vector (masked to 64 KB): `0x0800_xxxx` =
   ST-style map (STM32/APM32/GD32/AT32/CH32F/HK32/N32/MM32); `0x0000_xxxx` = flash at
   0 (Nuvoton, nRF, Sonix, Holtek, CH32V alias); `0x1000_xxxx` = RP2040 XIP;
   `0x8000_xxxx` = HPM XPI flash [guess]. The app's start minus the flash base = the
   **size of the maker's bootloader** (MadLions V1 0x20000, V2 0x10000, RongYuan
   0x5200).
4. **Literal-pool scan**: count aligned 32-bit words that equal the peripheral base
   addresses in the table below; the family with the most distinct hits wins. Compilers
   put peripheral bases in literal pools, so this works on stripped binaries.
5. **Strings and leftovers**: SDK names (`at32f4`, `crm_`, `gd32f`, `rcu_`, `apm32`,
   `rcm_`, `stm32`, `NUC1`, `M480`, `CH32V`, `hpm_`), USB string descriptors left from
   vendor examples (UTF-16 "Artery", "GigaDevice", "Geehy", "STMicroelectronics",
   "Nuvoton", "WCH"), and the **firmware's own USB device descriptor** (search for
   `12 01 00 02` / `12 01 10 01` and read idVendor/idProduct at +8/+10: a demo VID
   there names the chip vendor).
6. **Vector table length** (count of plausible handler words) narrows the part inside
   a family (STM32F405 = 16 + 82 vectors, STM32F401 = 16 + 85) [guess for non-ST parts:
   build the table from each vendor's startup file before relying on it].

### 1.3 MCU fingerprint table (peripheral bases)

"ST-F1 map" and "ST-F4 map" are the two memory maps almost every Chinese Cortex-M copies.

| Family (examples) | Core | Flash ctrl | RCC / CRM / RCU | GPIOA | USB | ID / size registers | How to tell it from its look-alikes |
|---|---|---|---|---|---|---|---|
| **STM32F1 map**: STM32F1, GD32F1/F3, APM32F1, CH32F1, HK32F1, N32G4 [guess], MM32F1 [guess] | M3/M4 | `0x40022000` (KEYR +4, SR +0xC, CR +0x10, AR +0x14, OBR +0x1C) | `0x40021000` | `0x40010800` | FS device `0x40005C00`; OTG FS `0x50000000` (CL parts, GD32F30x CL) | UID `0x1FFFF7E8`, flash KB `0x1FFFF7E0` | GD32: SRAM KB in `0x1FFFF7E2` (ST reads 0xFFFF) [guess]; `RCU_ADDCTL` / IRC48M code [guess]; CH32: extend register `0x40023800` [guess]; strings |
| **AT32 F1-class**: AT32F403A/F407/F413/F415/F421/F425, WB415 | M4 | `0x40022000`, Artery offsets: PSR 0, UNLOCK 4, USD_UNLOCK 8, STS 0xC, CTRL 0x10, ADDR 0x14, USD 0x1C, EPPS0 0x20 [src 6,7] | `0x40021000` | `0x40010800` | FS device | DEBUG IDCODE `0xE0042000` = `0x7xxxxxxx` / `0x5xxxxxxx` (e.g. `0x70050240` AT32F403AVCT7) [src 6,7]; UID `0x1FFFF7E8`; USD `0x1FFFF800` | IDCODE format (ST's is `0xRRRR0DDD`); 240 MHz PLL setup; `crm_` strings |
| **STM32F4 map**: STM32F2/F4, APM32F4 (MadLions V1), GD32F4 (Wooting likely) | M4 | `0x40023C00` (ACR 0, KEYR 4, OPTKEYR 8, SR 0xC, CR 0x10, OPTCR 0x14) | `0x40023800` | `0x40020000` | OTG FS `0x50000000`, OTG HS `0x40040000` | STM32F4: IDCODE `0xE0042000` (DEV_ID 0x413 F405/407, 0x423/0x433 F401, 0x431 F411); UID `0x1FFF7A10`; flash KB `0x1FFF7A22`; option bytes `0x1FFFC000` | APM32F4: `rcm_` strings, ROM bootloader text, USB DFU 314B:0106; GD32F4: `rcu_` strings, DFU 28E9:0189, memory density at `0x1FFF7A20` [guess]; IDCODE values of clones [guess: they copy ST's] |
| **AT32 F4-class**: AT32F405/F402 (RongYuan, MadLions V2), F435/F437, F423 | M4 | `0x40023C00` **with Artery's F1-style offsets**, not ST's F4 ones [src 6,7] | `0x40023800` | `0x40020000` | OTG HS with built-in PHY at `0x40040000` (F405/F402), OTG FS `0x50000000` | IDCODE `0x7xxxxxxx` at `0xE0042000` (F435 e.g. `0x70084598`) [src 6]; flash KB `0x1FFFF7E0`, UID `0x1FFFF7E8`, USD `0x1FFFC000` (all used by `fw/src/hardware/at32f405xx/board.c`) | Looks like STM32F4 by base address; flash register offsets, IDCODE format and flash-size address differ. **A STM32F4 flash driver would corrupt it** |
| STM32F0/F3/L4/G4 map (also many M0 clones: HK32F0, PY32 [guess]) | M0/M4 | `0x40022000` | `0x40021000` | `0x48000000` | FS `0x40005C00` / `0x40006000` | UID varies | GPIOA address alone separates it |
| STM32G0/C0 map, Puya PY32F0 [guess] | M0+ | `0x40022000` | `0x40021000` | `0x50000000` | (G0B1 USB) | | |
| **Nuvoton NuMicro new map**: M480 (M4), M031/M032 (M0), M2351/M2354 (M23, NS alias `0x5xxx_xxxx`) | | FMC `0x4000C000` (ISPCTL 0, ISPADDR 4, ISPDAT 8, ISPCMD 0xC, ISPTRG 0x10) [guess on offsets, from BSP memory] | SYS `0x40000000`, CLK `0x40000200` | PA `0x40004000` | USBD `0x400C0000`, HSUSBD (M480) | **PDID at `0x40000000`**, CONFIG0 `0x00300000`, LDROM `0x00100000` | Flash at 0 + `0x4000xxxx` peripherals; register-lock sequence `0x59 0x16 0x88` to `0x40000100` |
| **Nuvoton old map**: NUC123/NUC126/NUC029, M051 (M0) | M0 | FMC `0x5000C000` | GCR `0x50000000`, CLK `0x50000200` | `0x50004000` | USBD `0x40060000` [guess] | PDID `0x50000000` | Peripherals at `0x5000xxxx` with flash at 0 |
| Sonix SN32F2xx (M0) | M0 | `0x40062000` [guess] | SYS0 `0x40060000` [guess] | GPIO0 `0x40044000` [guess] | `0x4005C000` [guess] | code option `0x1FFF2000` [guess] | `0C45` VID, SonixQMK headers |
| RP2040 / RP2350 | M0+ / M33 | QSPI XIP (ROM functions) | RESETS `0x4000C000` | IO_BANK0 `0x40014000`, SIO `0xD0000000` | `0x50110000` | none (no readout lock on RP2040) | boot2 + CRC at 0xFC |
| Nordic nRF52840 | M4 | NVMC `0x4001E000` | CLOCK `0x40000000` | P0 `0x50000000` | USBD `0x40027000` | FICR `0x10000000`, UICR `0x10001000` (APPROTECT `0x10001208`) | MBR / SoftDevice at 0 |
| WCH CH32V20x/V30x (RISC-V) | QingKe V4 | `0x40022000` | `0x40021000` | `0x40010800` | USBHS `0x40023400` (V307) [guess], OTG FS `0x50000000` | UID `0x1FFFF7E8` | RISC-V first word; PFIC `0xE000E000` |
| HPMicro HPM5300/6200/6700 (RISC-V) | Andes D25/D45 | XPI NOR at `0x80000000` [guess] | `0xF4xxxxxx` sysctl [guess] | `0xF00D0000` [guess] | `0xF300C000` [guess] | | Boot header in first 4-8 KB [guess] |
| Sinowealth SH68F90/BYK (8051) | 8051 | | | | | | Byte 0 = `0x02` |

### 1.4 FCC ID photos, teardowns, ROM bootloader IDs

- **FCC ID** (fccid.io or fcc.gov/oet/ea/fccid): only wireless / tri-mode boards have one
  (a wired-only keyboard is self-declared, no filing). The "Internal Photos" exhibit
  often shows the MCU marking; it can be under short-term confidentiality for months.
  The FCC ID is on the bottom label; the grantee code is the first 3 or 5 characters.
- **Reviews and teardowns**: TechPowerUp names the MCU in most keyboard reviews (e.g.
  Wooting 80HE: a GigaDevice USB MCU + SMSC/Microchip USB3300 HS PHY + Winbond W25Q64JV
  [src 17]). The ULPI PHY means a **GD32F4-class** part [guess: GD32F450/470; the part
  number is not public].
- **Ask the user for a photo of the chip** (the program shows where to look: the
  biggest square chip near the USB connector). The marking settles everything.
- **ROM bootloader USB IDs when BOOT0 is held** (Route B; the ID is the identification):

| ROM bootloader | VID:PID | Reads flash back? |
|---|---|---|
| ST STM32 | 0483:DF11 (DfuSe) | yes, if RDP 0 |
| GigaDevice GD32 (USB parts) | 28E9:0189 [src 15] | yes, if SPC off [guess] |
| Artery AT32 | 2E3C:DF11 (`app/dfu.mjs`) | yes, if FAP off |
| Geehy APM32 | 314B:0106 [src 12] | yes [guess] |
| WCH CH32/CH5xx | 4348:55E0 (newer: 1A86:55E0 [guess]) [src 14] | **no** (write/verify only, so no backup) |
| RP2040 / RP2350 | 2E8A:0003 / 2E8A:000F | yes (PICOBOOT) |
| Nuvoton | no USB ROM loader on most parts; the factory LDROM ISP (0416:3F00 HID [guess]) may have been replaced by the maker's | LDROM ISP can read even when LOCK is set [src 10] |
| Sonix SN32F2 | 0C45:70xx [guess] | [guess] |

Adding these IDs to `RECOVERY` in `desktop/main.js` and making `app/dfu.mjs` accept
any DfuSe layout (it already parses `@Internal Flash /0x08000000/...` generically; the
sector-aware write already rejects non-boundary writes) gives Route B to ST, GD32 and
APM32 boards for little work. The probe route below is for everything else.

---

## 2. The debug probe route (SWD from the program)

### 2.1 What to buy

| Probe | Price (approx.) | Protocol | Windows driver | Why |
|---|---|---|---|---|
| **Raspberry Pi Debug Probe** | ~$12 | CMSIS-DAP v2 (bulk) + v1 (HID), 2E8A:000C | none needed: WinUSB through MS OS 2.0 descriptors [src 3] | Assembled, cables included (JST to 0.1" female leads), 3.3 V I/O. **Recommended.** |
| Raspberry Pi **Pico / Pico 2** + `debugprobe_on_pico.uf2` | ~$4-5 | same firmware (MIT) [src 3] | none | Cheapest. The program can ship the UF2 and copy it to the RPI-RP2 drive for the user. Needs a soldered header or hooks. |
| **WCH-LinkE** | ~$4-6 | ARM mode = CMSIS-DAP (1A86:8012); RV mode 1A86:8010 for CH32V [src 13] | WCH driver for RV mode [guess] | The only cheap probe that also reaches WCH RISC-V chips (phase 3). |
| Generic "CMSIS-DAP / DAPLink" clone | ~$3 | usually v1 HID only | none (HID) | Works over WebHID, slower (64-byte HID reports). |
| ST-Link V2 clone | ~$2 | ST's own protocol, not CMSIS-DAP | needs WinUSB | **Not supported** in phase 1 (different protocol). Tell the user to re-flash it with DAPLink or buy a Pico. |

Also needed: 4 Dupont wires, ideally "test hook" clips or a SOIC/pogo clip; a cheap
multimeter (continuity mode) helps find pads. No soldering if the pads are big enough
for hooks; otherwise one wire per pad.

### 2.2 Can Electron talk to the probe? Yes.

- **WebUSB, CMSIS-DAP v2**: the probe interface is vendor class 0xFF with bulk
  endpoints. DAPjs's WebUSB transport already looks for a class-0xFF interface and
  prefers one with endpoints, then uses `transferIn`/`transferOut` [src 1, read in
  `src/transport/webusb.ts`]. Windows binds WinUSB to that function automatically via
  the MS OS 2.0 descriptor in debugprobe [src 3]; Chromium's WebUSB opens WinUSB
  functions of composite devices [guess, but it is how `dfu.mjs` reaches the AT32 ROM
  today after the WinUSB install].
- **WebHID, CMSIS-DAP v1**: HID interface, 64-byte reports; not on Chromium's HID
  blocklist (only FIDO usages are blocked) [guess]. DAPjs has a node-hid transport but no
  WebHID one; a WebHID transport is ~60 lines.
- Electron permissions: add a `PROBES` list next to `RECOVERY` in `desktop/main.js`:
  2E8A:000C, 1A86:8012, 0D28:0204 (DAPLink/mbed [guess for clones]) for WebUSB, and HID
  devices whose product string contains "CMSIS-DAP" for WebHID. Keep the "only our own
  pages" origin check.
- **Library choice**: DAPjs is MIT (Arm, v2.3.0) with DAP, ADI (readDP/writeDP,
  readAP/writeAP, readMem32/writeMem32) and Cortex-M (halt, resume, core registers)
  layers [src 1]. Its `flash()` is only DAPLink's drag-and-drop, so flash programming must
  be written anyway. **Recommendation: write a small own stack** (~1,200 lines) in the
  style of `dfu.mjs`/`fake_dfu.mjs` so it can be tested against a pretend chip, using
  DAPjs (MIT, keep its notice where code is copied) as the reference. FreeOCD-web
  (BSD-3, WebUSB + DAPjs, nRF54 only) shows the same architecture working in a browser
  [src 2].

### 2.3 The SWD sequence the program runs (read-only part)

1. `DAP_Info` (vendor, product, packet size/count), `DAP_Connect(SWD)`,
   `DAP_SWJ_Clock(1 MHz)` (raise to 4-10 MHz after a clean connect).
2. Line reset (>= 50 clocks SWDIO high), JTAG-to-SWD `0xE79E`, line reset, 2 idle
   clocks. For DPv2 multi-drop targets (RP2040), dormant wake-up + `TARGETSEL`.
3. Read **DPIDR** (DP 0x0): e.g. `0x2BA01477` Cortex-M3/M4 SW-DP, `0x0BB11477` M0,
   `0x0BC11477` M0+, `0x1BA01477` (AT32F4x per OpenOCD's `at32f4x.cfg` [src 7]; also
   STM32F1). No answer = wrong pads, no ground, SWD pins re-used by the stock firmware
   (go to 2.5), or debug permanently disabled (RDP2 / FAP high / ICE lock).
4. Write `ABORT = 0x1E`, `CTRL/STAT = 0x50000000` (CSYSPWRUPREQ | CDBGPWRUPREQ), wait
   for both ACK bits.
5. Scan APs (IDR at 0xFC): `0x24770011` = AHB-AP of M3/M4, `0x04770021` = AHB-AP of
   M0/M0+, `0x14770015`-style = AHB5-AP of ARMv8-M [guess on the exact value per core].
   Set CSW = 32-bit, auto-increment (TAR wraps at 1 KB: split block transfers there).
6. **CPUID** `0xE000ED00`: PARTNO `0xC20` M0, `0xC60` M0+, `0xC23` M3, `0xC24` M4,
   `0xC27` M7, `0xD20` M23, `0xD21` M33; revision field r?p? also differs between
   ST and clones [guess].
7. **ROM table** at the AP's BASE (usually `0xE00FF000`): CIDR `0xB105100D`; PIDR0-4
   give the **SoC designer's JEP106 code** and a part number. ST puts JEP106 `0x020` and
   the DEV_ID (e.g. `0x413`) here. Clones often show ARM's code `0x43B` or copy ST's
   [guess]: treat it as a hint, never as proof.
8. Family probes, read-only, each wrapped so a bus fault (sticky error) is cleared and
   simply means "not this family":
   - `0xE0042000` (DBGMCU / Artery DEBUG IDCODE): ST format `0xRRRR0DDD`; Artery
     `0x7xxxxxxx`/`0x5xxxxxxx` (look up in OpenOCD `artery.c` table, ~150 parts) [src 6,7].
   - Flash size + UID: `0x1FFF7A22`/`0x1FFF7A10` (F4 map), `0x1FFFF7E0`/`0x1FFFF7E8`
     (F1 map, AT32).
   - Nuvoton PDID `0x40000000` or `0x50000000` (only when the map looks Nuvoton:
     reset vector in `0x0000xxxx` and no ST-style ID answered).
   - **ROM bootloader text scan**: read the system memory (`0x1FFF0000`, 30 KB on F4
     map; `0x1FFFF000` on F1 map; `0x1FFFxxxx` on AT32 [guess]) and search for
     "STM32", "GD32", "Artery"/"AT32", "Geehy"/"APM32" in its USB strings. The ROM
     names its own maker; this is the most robust clone test [guess that clones keep
     their name there; true for ST and AT32 DFU product strings].
   - Never read peripheral data registers (UART DR, FIFOs): reads can have side effects.
9. **Protection status** (read-only):
   - F4 map: `FLASH_OPTCR 0x40023C14` bits 15:8: `0xAA` = level 0, `0xCC` = level 2,
     anything else = level 1. APM32F4: RPROT in the option bytes at `0x1FFFC000`, 0xAA =
     open [src 9]. GD32F4: same values (0xAA none, 0xCC high) [src 11].
   - F1 map: `FLASH_OBR 0x4002201C` bit 1 (RDPRT / SPC). Note the F1-family "open"
     option-byte value is `0xA5`, not `0xAA`.
   - AT32: flash `USD` register (flash base + 0x1C) FAP bit, plus "FAP high level" on the
     series that have it [src 6]; also **sLib** (execute-only code area): reads of a
     sLib area return nothing useful [guess on what they return].
   - Nuvoton: CONFIG0 bit 1 LOCK (0 = locked); when locked only device ID, CONFIG0 and
     CONFIG1 can be read over SWD; other flash reads as `0xFFFFFFFF` [src 10].
   - nRF52: APPROTECT; a locked nRF52 has a CTRL-AP only (no AHB-AP) [guess].
   - Cross-check: read the first 1 KB of flash; a valid vector table = really readable.
10. Show the **identity card**: chip family and part, core, flash size, UID, protection,
    confidence (high when IDCODE + ROM text agree), and what Soul can do with it.

Nothing up to here changes the chip. The core is not even halted (MEM-AP reads work on a
running core); the keyboard keeps typing.

### 2.4 Save, install, restore

- **Save the whole chip** (only when readable): halt (`DHCSR 0xE000EDF0 = 0xA05F0003`),
  read all flash twice and compare, plus option bytes / USD / CONFIG, OTP, UID, and the
  identity card. File: `Documents\Soul HE\stock-backup\<family>-<uid>-<date>.bin` +
  `.json` (sha256, chip, UID, protection, flash size, how it was read). Refuse an
  all-`0x00`/all-`0xFF` read or two reads that differ (same rules as `dfu.mjs`).
- **Install Soul**: only after a save in this session (same rule as Soul AT32). Erase
  only the sectors Soul occupies, program, read back, compare; **never** the option
  bytes. Reset: `DEMCR 0xE000EDFC` VC_CORERESET off, `AIRCR 0xE000ED0C = 0x05FA0004`,
  or pulse NRST.
- **Restore**: only a backup whose UID and flash size match the connected chip; erase +
  program + verify the whole flash; option bytes are never written (they were never
  changed).
- **Speed**: register-level programming over SWD (no RAM stub) runs roughly 10-40 KB/s
  on a Pico probe [guess]; 256 KB < 30 s. A RAM stub (our own, GPL-3) can come later.

### 2.5 When the stock firmware disables SWD

Some firmwares turn PA13/PA14 into GPIOs. Two fixes, in order:

1. **Connect under reset**: wire NRST, hold it low, connect, set
   `DEMCR.VC_CORERESET`, release: the core halts before the firmware runs.
2. **BOOT0 + SWD**: hold the BOOT0 pad at 3.3 V while plugging the keyboard in. The ROM
   bootloader runs instead of the firmware and leaves SWD enabled (ST, GD32, AT32,
   APM32 [guess for APM32/GD32]). The program can then use SWD *or* the ROM DFU.

### 2.6 Flash drivers needed (own code, register level)

| Driver | Chips | Facts |
|---|---|---|
| `flash/stf4.mjs` | STM32F2/F4, APM32F4 (MadLions V1), GD32F4 (Wooting [guess]) | FLASH `0x40023C00`; KEYR +4 keys `0x45670123`, `0xCDEF89AB`; SR +0xC (BSY bit 16); CR +0x10: PG 0, SER 1, SNB 6:3, PSIZE 9:8 (x32 = 2), STRT 16, LOCK 31. Sectors 4x16K, 1x64K, then 128K. GD32F4 >1 MB banks and sector map: check against the GD32F4 manual [guess] |
| `flash/stf1.mjs` | STM32F1, GD32F1/F3, CH32F1, HK32, APM32F1 | FLASH `0x40022000`; KEYR +4, SR +0xC (BSY 0, PGERR 2, WRPRTERR 4, EOP 5), CR +0x10 (PG 0, PER 1, MER 2, OPTPG 4 **never**, OPTER 5 **never**, STRT 6, LOCK 7), AR +0x14. Half-word program (GD32F3 word). GD32F30x XL: second bank registers +0x40 [guess] |
| `flash/artery.mjs` | all AT32 (F405/F402/F435/F403A/F413/F415/F421/F425) | Port of OpenOCD `artery.c` (GPL-2.0-or-later, so fine in GPL-3): flash base `0x40022000` or `0x40023C00`, offsets PSR 0, UNLOCK 4, USD_UNLOCK 8 (**never used**), STS 0xC, CTRL 0x10, ADDR 0x14, USD 0x1C, EPPS0 0x20; part table with page size (1, 2 or 4 KB) per PID [src 6,7] |
| `flash/numicro.mjs` | Nuvoton M031/M480/M2351, NUC123/126 | FMC ISP: unlock `SYS_REGLCTL` (0x59, 0x16, 0x88), ISPCTL ISPEN + APUEN (**never CFGUEN**), ISPCMD `0x22` page erase, `0x21` program, `0x00` read, ISPTRG bit 0 [guess on codes; port from OpenOCD `numicro.c`, GPL-2.0-or-later]. Page 512 B (NUC1xx) / 4 KB (M480) [guess] |
| `flash/rp2040.mjs` | RP2040 | Not needed: use the BOOTSEL USB mode (PICOBOOT/UF2) instead, no probe |
| (phase 3) `flash/ch32v.mjs` via WCH-LinkE RV mode | CH32V | Port the protocol from wlink (MIT/Apache) [src 13]; Soul needs a RISC-V port first |
| (optional) `flash/flm.mjs` | anything with a Keil pack | Run a **user-supplied** `.FLM` (ELF): load to RAM, call `Init`/`EraseSector`/`ProgramPage`/`UnInit` with a BKPT return address. The program never ships vendor FLMs (see 3) |

All drivers share one **guard** (`probe/guard.mjs`): an allow-list of address ranges
per family (main flash only), a deny-list (option bytes / USD / CONFIG / OTP / the
`OPTCR`/`USD_UNLOCK`/`CFGUEN`/`MER`/`OPTPG`/`OPTER`/`OPTSTRT` bits) checked on every
register write the driver makes, so a driver bug cannot lock a chip.

---

## 3. Licensing (Soul HE is GPL-3.0-or-later, `LICENSE`)

| Piece | License | Usable in Soul HE? |
|---|---|---|
| DAPjs (Arm) | MIT [src 1] | Yes (keep notice for copied code) |
| debugprobe firmware (Raspberry Pi) | MIT [src 3] | Yes, the UF2 can be bundled with its license text |
| FreeOCD-web | BSD-3-Clause [src 2] | Yes (reference only) |
| pyOCD | Apache-2.0 [src 4] | Code: yes (Apache-2.0 goes into GPLv3, not GPLv2) |
| probe-rs | MIT OR Apache-2.0 [src 5] | Code: yes. Its target YAML files embed vendor FLM blobs taken from CMSIS packs [src 5]: those keep **the vendor pack's** license, check each or avoid |
| CMSIS `FlashOS.h` (FLM interface) | Apache-2.0 | Fine for GPL-3 (the OpenOCD concern was GPLv2-only) [src 8] |
| Vendor FLM files in CMSIS packs (ST, GigaDevice, Artery, Geehy, Nuvoton) | per pack, varies; some not redistributable [guess for which] | **Do not ship.** Running one on the target is not linking; letting the user point at a pack they installed is fine [src 8] |
| OpenOCD flash drivers (`artery.c`, `stm32f1x.c`, `stm32f2x.c`, `numicro.c`) | GPL-2.0-or-later [src 6] | Yes: port them into GPL-3 code with copyright notices |
| wlink (WCH-Link RV) | MIT OR Apache-2.0 [src 13] | Yes |
| wchisp (WCH ROM ISP) | GPL-2.0 (Cargo "GPL-2.0" = only) [src 14] | **Not compatible** with GPL-3.0-or-later for copying code; reimplement from the protocol facts |

Conclusion: write own register-level drivers (ported from GPL-2.0-or-later OpenOCD
where useful), use MIT DAPjs as reference, ship no vendor blobs. Everything stays GPL-3.0-or-later.

---

## 4. Safety rules the program enforces

1. **Never write option bytes / USD / CONFIG**: no RDP/FAP/SPC/LOCK change, no write
   protection, no BOOT config. The guard refuses the unlock keys for those blocks
   (`OPTKEYR`, `USD_UNLOCK`, `CFGUEN`) outright. (Same rule as `dfu.mjs` alt 1.)
2. **No mass erase** unless (a) a verified backup of this chip (UID match) exists, or
   (b) the chip is read-locked and the user typed a confirmation that the stock firmware
   will be lost forever, ideally with a vendor image already loaded and fingerprinted to
   the same chip. Unlocking a locked STM32/GD32/APM32/AT32 = mass erase, by design of the
   chip [src 11]; on Nuvoton a whole-chip erase via ICP [src 10]. Offer it last, in red.
3. **Refuse permanently locked chips** (RDP2, FAP high, SPC 0xCC, ICE lock): show "this
   chip can never be changed" and stop. Never try glitching or exploits.
4. **Backup before any write**, read twice, compared, saved to disk *and* kept in the
   program; restore only onto the same UID.
5. **Erase only Soul's sectors** on install; never the maker's bootloader (keeps the
   maker's updater as a way back, like `CASE-FREE.md`).
6. **3.3 V only.** Connect GND, SWDIO, SWCLK (and NRST if used). **Do not connect the
   probe's 3V3 to the keyboard** while the keyboard has its own USB cable: two supplies
   fight. Power the keyboard from its own cable on the same PC (common ground through
   USB). Never touch 5 V (VBUS) pads. Never connect anything to the Hall-sensor supply or
   the battery of wireless boards.
7. **Which pads**: SWDIO = PA13, SWCLK = PA14 on every ST-style chip (LQFP48 pins 34/37,
   LQFP64 pins 46/49, NRST pin 7, BOOT0 pin 44 (LQFP48) / 60 (LQFP64)); Nuvoton ICE_DAT /
   ICE_CLK (pin numbers per package) [guess]. Pads are usually labelled SWD/SWC, DIO/CLK,
   IO/CK, or are 4-5 unlabelled test points in a row near the MCU. The program asks the
   user to confirm with the multimeter (continuity from pad to MCU pin) before
   connecting, and never drives SWD lines until DPIDR reads.
8. **Wireless boards have a second chip** (radio: PAN1080, nRF, BK): the program only
   talks to the AP whose ROM table matched the USB MCU; warns if more than one SWD pad
   set exists.
9. **Halt before write, resume or reset after**; always release NRST and leave the
   probe idle-low so unplugging is safe.

---

## 5. Generalising the key finder beyond AT32

The firmware is already split well: `fw/include/soul_at32_hw.h` (`sa_hw_pin_mode`,
`sa_hw_pin_write`, `sa_hw_pin_read`, `sa_hw_adc`, `sa_hw_delay_us`, block page, USB
port, flash KB, leave) is the whole chip-specific surface; `soul_at32.c` and
`at32finder.mjs` are chip-neutral except for tables.

**What is chip-specific**:

| Item | AT32F405 today | Generalised |
|---|---|---|
| Pin numbering | port*16 + pin, ports A-D, 80-bit usable mask | same scheme, port count from the chip descriptor |
| Forbidden pins | USB PA11/12, PB14/15; SWD PA13/14; OSC PF0/1, PC14/15 | per chip: USB pins, SWD/ICE pins, OSC, BOOT0, plus pins used by the radio link on wireless boards |
| GPIO registers | ST-F4 style (MODER/PUPDR/IDR/BSRR) | F4 style (STM32F4/APM32F4/GD32F4/AT32F4), F1 style (CRL/CRH 4-bit fields, pulls via ODR), Nuvoton (Px_MODE, Px_PUSEL, Px_PIN), RP2040 (SIO + PADS) |
| ADC | ADC1 channel per pin, `ADC_PIN` table in `app/at32block.mjs` | per-chip `adcPins: [{pin, channel}]`, sample time, resolution (12-bit everywhere here) |
| Flash | block page at `0x08013800`, 2 KB pages | per chip: page size, block page and settings area addresses |
| USB | FS or HS-PHY guessed at run time | per chip: FS only / HS internal PHY / ULPI (Wooting-style needs ULPI support) |

**Proposed abstraction**: one JSON **chip descriptor** per family
(`app/chips/at32f405.json`, `stm32f405.json`, `gd32f4.json`, `apm32f405.json`,
`nuc123.json`...) holding pins, forbidden pins, ADC map, flash layout, USB options, and
the **GPIO/ADC register map**. It is used three ways:

1. by the firmware build (`build.py` generates the pin tables and the `sa_hw_*` port is
   one C file per register style, not per chip: `sa_hw_f4.c`, `sa_hw_f1.c`,
   `sa_hw_numicro.c`);
2. by `at32finder.mjs` → renamed `finder.mjs`, taking `ADC_PIN`/pin names from the
   descriptor instead of `at32block.mjs`; the `SOULAT32` block gains a chip-family byte;
3. by a new **SWD finder back-end** (`probe/swdhal.mjs`): the same PROBE / SET / ADC /
   PULSE primitives done by register writes over SWD with the stock firmware **halted**.
   The wiring is then learned **before anything is erased**, so the user can stop with
   the keyboard untouched, and Soul is built with the right block on the first flash.
   (SWD register polling is slow, ~1-5k register ops/s [guess], but the finder needs only
   thousands of reads per key.) Same safety rules as the firmware: weak pulls only while
   finding, push-pull only on proven pins, forbidden pins never touched; the stock
   firmware resumes (or the chip is reset) when the user cancels.

---

## 6. The "Debug probe" route in Soul HE: concrete design

### 6.1 Screens

1. **Entry**: on the device card of any unknown or "not possible yet" board, and in
   Home > "Another keyboard": card "**Any keyboard: debug probe** (advanced, case open)".
   Shows what is known so far (VID owner, descriptors, file fingerprint if the user gave
   one) and the plain-language limits (locked chips, RISC-V).
2. **What you need**: probe choice (Pi Debug Probe / Pico + "Make my Pico a probe"
   button that copies the bundled UF2 to the RPI-RP2 drive via the main process / WCH-LinkE),
   wires or hooks, multimeter. Links open in the browser.
3. **Connect the probe** (probe only, no keyboard yet): WebUSB/WebHID picker limited to
   `PROBES`; shows probe name, CMSIS-DAP version, firmware version. Self-test: SWJ pins
   readback.
4. **Find the pads**: annotated drawings (chip packages with PA13/PA14/NRST/BOOT0 pin 1
   marks), "photograph your board" checklist, a continuity checklist the user ticks.
5. **Wire it** (picture): Pico on the left, keyboard PCB on the right:
   `Pico GP2 (pin 4) ── SWCLK pad`, `Pico GP3 (pin 5) ── SWDIO pad`,
   `Pico GND (pin 3) ── GND pad`, optional `Pico GP1 (pin 2) ── NRST pad`
   [pins from debugprobe `board_pico_config.h`, src 3]; a red crossed-out line from Pico
   3V3 to the keyboard's 3V3 ("leave unconnected"); the keyboard's own USB cable goes to
   the PC. Debug Probe variant: "D" port, orange = SC (SWCLK), black = GND, yellow = SD
   (SWDIO) [colours per Raspberry Pi docs, check before shipping].
6. **Who are you?** (read-only, section 2.3): progress lines "Talking to the chip...",
   identity card, protection verdict, and one of: *Soul can be installed* / *Soul needs a
   port for this chip family (we saved what we learned)* / *locked: backup impossible* /
   *permanently locked*. Button "Save report" (JSON) so unknown chips can be added later.
7. **Save the whole chip**: progress, sha256, file path, "Open folder".
8. **Learn the wiring** (optional, recommended): SWD finder with stock halted, same UI
   as the AT32 finder (hands-off minute, then press each key). Or "Skip: learn after
   install over USB" (existing USB finder).
9. **Install Soul**: shows exactly which address range will be erased and that option
   bytes are not touched; type-free single confirm (a backup exists). Progress, verify,
   reset; then the normal Soul pages (and the USB key finder if step 8 was skipped).
10. **Put the stock firmware back**: from the Soul card or this route; UID check, full
    write, verify.
11. **Locked chip** (only when relevant): red card explaining mass erase = stock lost
    forever, needs a typed sentence; offered only if a family flash driver exists and a
    Soul build exists for it.

### 6.2 JS modules (new folder `app/probe/`)

| Module | Job | Size [guess] |
|---|---|---|
| `transport.mjs` | WebUSB (v2 bulk) and WebHID (v1) transports; packet size/count from `DAP_Info` | 150 |
| `dap.mjs` | CMSIS-DAP commands: Info, Connect, SWJ_Clock/Sequence/Pins, Transfer, TransferBlock, ResetTarget | 250 |
| `adi.mjs` | DP/AP access, power-up, sticky-error handling, AP scan, MEM-AP block reads/writes with 1 KB TAR wrap | 250 |
| `cortexm.mjs` | halt, resume, reset-and-halt, connect-under-reset, CPUID | 120 |
| `romtable.mjs` + `jep106.mjs` | ROM table walk, PIDR/CIDR decode, small JEP106 subset | 150 |
| `identify.mjs` + `app/chips/*.json` | decision tree of 2.3, family probes, protection verdict, identity card | 300 |
| `guard.mjs` | allow/deny ranges and forbidden register bits per family, checked on every write | 100 |
| `flash/stf4.mjs`, `flash/stf1.mjs`, `flash/artery.mjs`, `flash/numicro.mjs`, (`flash/flm.mjs`) | erase/program/verify | 150 each |
| `backup.mjs` | double read, compare, sha256, file + metadata, UID-matched restore | 150 |
| `swdhal.mjs` | finder primitives over SWD (section 5) | 250 |
| `fake_probe.mjs` | pretend probe + pretend chips (STM32F405 open, APM32F405, GD32F4, AT32F405, RDP1, RDP2, SWD-disabled firmware) for tests, like `fake_dfu.mjs` | 400 |
| `probeui.mjs` | the screens | 500 |
| `fwcheck.mjs` (extend) | generic fingerprinter of 1.2/1.3 | +250 |

Tests to add (same style as `app/tests/dfu_check.mjs`, `at32_ui.cjs`):
`probe_check.mjs` (protocol against `fake_probe`), `identify_check.mjs` (every fake chip
identified, RDP verdicts), `guard_check.mjs` (every forbidden write refused, including
from a deliberately buggy driver), `probe_ui.cjs` (whole flow, stock back byte for
byte), `fingerprint_check.mjs` (the stock images already in the repo: MadLions V1
APM32, MadLions V2 AT32, RongYuan AT32, Bytech/Geehy).

Main process (`desktop/main.js`): `PROBES` allow-list for WebUSB/WebHID permission and the
device pickers; an IPC call to copy the bundled debugprobe UF2 to a drive whose
`INFO_UF2.TXT` says "RPI-RP2" or "RP2350".

### 6.3 Phases

1. **Identify only** (no writes): probe stack, identify, identity card, save report,
   generic firmware fingerprinter. Useful at once for MelGeek / unknown boards.
2. **Backup + restore** for STM32F4-map (APM32F405 = MadLions V1, STM32F405) and Artery
   (AT32F405): Soul already has firmware for both; the probe route doubles as an
   un-brick tool for MadLions V1/V2 and RongYuan boards.
3. **Install Soul** on those two families + the SWD key finder.
4. **New ports** chosen by what identification finds most: GD32F4 (Wooting class, needs
   ULPI HS), STM32F401 (Keychron), Nuvoton. Then RISC-V (CH32V via WCH-LinkE) only if a
   RISC-V Soul port happens.

---

## 7. Per-brand notes for this route

- **Wooting** (31E3): GigaDevice MCU + USB3300 ULPI + external SPI flash (80HE) [src 17].
  SWD would work if the GD32 is not SPC-locked (unknown). Soul needs a GD32F4 + ULPI port.
  The openwoot route through Wooting's own bootloader (see OTHER-BRANDS) is better for
  flashing; the probe is for identification and backup.
- **MelGeek (Made68 etc.)**: MCU unknown, no public data (docs/research/others.md). This
  route's step 6 ("Who are you?") is exactly what is needed; ask a user with one for the
  report JSON or a chip photo first.
- **MadLions**: V1 APM32F405, V2 AT32F405: already supported; probe adds un-bricking and
  a backup path if the updater fails.
- **Attack Shark / RongYuan**: AT32F405: ROM DFU already works; probe adds nothing unless
  a board is FAP-locked (then backup is impossible either way).
- **AULA HERO (Geehy APM32)**: probe gives the chip, a full dump and the wiring; then the
  existing APM32F405-class Soul may fit [guess: depends on the exact APM32 part].

---

## 8. Risks

- **Locked chips**: the biggest unknown. Many keyboard makers ship RDP1/FAP on [guess:
  RongYuan/MadLions evidently do not, since `dfu.mjs` reads them]. Locked = no backup;
  the program must default to "stop".
- **Clone IDs lie**: GD32/APM32 may report ST DEV_IDs; ROM tables may claim ST or ARM.
  Mitigation: two independent signals (IDCODE format + ROM bootloader text + flash-size
  address) before choosing a flash driver; unknown = identify-only, no writes.
- **Wrong flash driver = bricked or locked chip** (e.g. STM32F4 driver on AT32F405 writes
  to the wrong offsets). Mitigation: the guard deny-list on option-byte keys/bits, and a
  read-back of `CR`/`STS` after unlock to confirm the expected reset values before any erase.
- **Users damaging boards**: shorts with probes, 5 V on 3.3 V pads, lifting tiny pads.
  Mitigation: the wiring screen, "no 3V3 wire", multimeter checks, hooks not solder.
- **Wireless boards**: second chip, battery; SWD pads may belong to the radio chip.
- **Soul ports remain the real cost**: each new family = clock, USB (FS/HS/ULPI), ADC,
  flash, timer. The probe does not remove that work.
- **Windows drivers**: debugprobe needs none; WCH-LinkE RV mode and old CMSIS-DAP v2
  clones without MS OS descriptors need WinUSB (reuse the existing driver-installer path
  for 2E3C:DF11).
- **Legal/warranty**: opening the case voids warranty; reading one's own device's
  firmware for interoperability is generally allowed in the EU/US [guess, not legal
  advice]; never redistribute dumped stock firmware.

---

## Sources

1. DAPjs (Arm, MIT; WebUSB/node-hid/USB transports; DAP/ADI/Processor/DAPLink layers): https://github.com/ARMmbed/dapjs ; README v2.3.0 https://cdn.jsdelivr.net/npm/dapjs@2.3.0/README.md ; transport source `src/transport/webusb.ts` (raw.githubusercontent.com/ARMmbed/dapjs/master)
2. FreeOCD-web (BSD-3, WebUSB CMSIS-DAP flasher on DAPjs): https://github.com/FreeOCD/freeocd-web
3. Raspberry Pi debugprobe (MIT; 2E8A:000C; CMSIS-DAP v1 HID + v2 bulk; MS OS 2.0 WinUSB descriptors; Pico pins GP2 SWCLK, GP3 SWDIO, GP1 reset, GP4/GP5 UART): https://github.com/raspberrypi/debugprobe , https://www.raspberrypi.com/documentation/microcontrollers/debug-probe.html , https://www.raspberrypi.com/products/debug-probe/
4. pyOCD (Apache-2.0): https://github.com/pyocd/pyOCD ; FlashAlgo: https://github.com/pyocd/FlashAlgo
5. probe-rs (MIT OR Apache-2.0; target-gen extracts FLM blobs from CMSIS packs into YAML): https://github.com/probe-rs/probe-rs , https://probe.rs/docs/knowledge-base/cmsis-packs
6. OpenOCD Artery flash driver `artery.c` (GPL-2.0-or-later; flash/CRM/USD bases, register offsets, part IDs e.g. 0x70050240, 0x70084598): https://openocd.org/doc/doxygen/html/artery_8c_source.html
7. OpenOCD commits adding `artery.c` and `tcl/target/artery/at32f4x.cfg` (SWD DPIDR 0x1ba01477): https://sourceforge.net/p/openocd/mailman/message/59218570
8. OpenOCD list on FLM licensing (FlashOS.h Apache-2.0, incompatible with GPLv2 only; separate vendor FLM files): https://mail-archive.com/openocd-devel@lists.sourceforge.net/msg14688.html
9. SEGGER KB, Geehy APM32F4xx (RPROT at 0x1FFFC000, 0xAA = open): https://kb.segger.com/Geehy_APM32F4xx
10. Nuvoton AN0001 NuMicro Cortex-M Code Protection (CONFIG0[1] LOCK, locked = only IDs/CONFIG readable, ISP can still read, unlock by whole-chip erase): https://www.nuvoton.com/export/resource-files/AN0001_NuMicro_Cortex-M_Code_Protection_EN_V1.00.pdf
11. SEGGER KB, GigaDevice GD32 (SPC 0xAA none / low / 0xCC high not recoverable; unlock = mass erase): https://kb.segger.com/GigaDevice_GD32
12. APM32 DFU with dfu-util (314b:0106, BOOT0 to VDD): https://www.hackster.io/davidlauwei/apm32-uses-opensource-dfu-03384a
13. wlink (MIT OR Apache-2.0; WCH-Link RV 1A86:8010, DAP 1A86:8012; supported CH32V/CH5xx list): https://docs.rs/crate/wlink/latest , https://github.com/ch32-rs/wlink
14. wchisp (GPL-2.0; WCH ROM ISP 4348:55E0; CH32V003 has no USB ISP): https://github.com/ch32-rs/wchisp , https://docs.rs/crate/wchisp/latest
15. GD32 DFU 28E9:0189 (dfu-util list threads, Longan Nano notes): https://lists.osmocom.org/hyperkitty/list/dfu-util@lists.osmocom.org/2021/3 , https://wiki.kewl.org/dokuwiki/boards:longan
16. SEGGER KB, Artery AT32F40x (memory map incl. USD 0x1FFFF800 / QSPI on F402/F405): https://kb.segger.com/Artery_AT32F40x
17. TechPowerUp, Wooting 80HE review, PCB page (GigaDevice MCU, USB3300 PHY, W25Q64JV): https://techpowerup.com/review/wooting-80he-hall-effect-analog-gaming-keyboard/4.html
18. CMSIS-DAP specification (v2 bulk interface, WinUSB): https://arm-software.github.io/CMSIS_5/DAP/html/group__DAP__ConfigUSB__gr.html
19. Chrome WebUSB guide (WinUSB / MS OS 2.0 on Windows): https://developer.chrome.com/docs/capabilities/build-for-webusb
20. Project files: `app/dfu.mjs`, `app/at32finder.mjs`, `app/at32block.mjs`, `app/fwcheck.mjs`, `desktop/main.js`, `fw/include/soul_at32_hw.h`, `fw/src/hardware/at32f405xx/board.c` (AT32F405 UID 0x1FFFF7E8, flash KB 0x1FFFF7E0, USD 0x1FFFC000), `fw/src/hardware/stm32f405xx/board.c` (option bytes 0x1FFFC000, FLASH_OPTCR 0x40023C14, DBGMCU 0xE0042000), `docs/research/others.md`.

Not verified and worth a check before coding: exact Artery FAP/USD bit positions in the
`USD` status register for AT32F405, GD32F4 sector map and density address, APM32F4 and
GD32F4 IDCODE values, Nuvoton FMC offsets/commands per series, ROM bootloader strings,
Debug Probe cable colours.
