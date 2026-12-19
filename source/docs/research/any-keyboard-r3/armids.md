# Round 3 "armids": which chip, and which Soul route, for the big "not known" groups

Research agent `armids`, 2026-12-19. Public sources only. Nothing was run on a keyboard. No vendor program or
downloaded image was run: images were read as data (`python3 -I`, Soul's own `app/chipid.mjs`). Nobody was contacted.
Every download sits in its own folder under `/tmp/armids-dl/<n>/` and is not committed.

The data behind this page is `source/app/routes_identified.mjs` (46 rows, 68 USB IDs), checked by
`source/app/tests/routes_identified_check.mjs`.

## 1. The answer in short

| Group | Chip | Soul route | Case shut? |
|---|---|---|---|
| **W669 / Witmod** (AULA WIN 60/68 HE standard, KP-TE153, Redragon K673 HE / K686 HE / K552-M), all 2E3C:C365 | **Artery AT32F405** (RCT7 on the WIN 68 HE, confirmed) | **Soul AT32 (exists)**: works today with the case opened once (ROM recovery 2E3C:DF11) | **Yes, later**: the W669 bootloader (2E3C:2F00, hold S+G+C while plugging in on the WIN 68 HE) takes any image and is not signed. Needs a 0x08004000 Soul AT32 build and a small writer. Someone else's open firmware already goes on this way |
| **SparkLink XS117** (Everglide AE64 Pro, SU75 Pro V1, WLMOUSE Ying75, Chilkey Slice75 HE) | **HPMicro HPM5300 family** (RISC-V; confirmed on the AE64 Pro) | **hpm** (the new port) | **Yes**: SparkLink's bootloader checks only a CRC-32 and the board ID, keeps a backup copy, and the stock files are on SparkLink's server |
| **SparkLink XS125** (Everglide SU75 Ultra / SU75 Pro V2, IPI Flash75 Pro) | ARM main chip + helper chips ("Gemini") | none | no (several chips) |
| **SparkLink 1CA5 / XS135 / JingTai** (GravaStar V75, HERO 68 HE PRO/ULTRA, AJAZZ AK680 MAX, IROK MG75) | ARM Cortex-M (RT-Thread), part not known | none yet | not settled: one image each |
| **AULA AG75** | not known | none yet | one image |
| **MCHOSE ARM** (Mix 87 III, Ace 68 III / Air III / Air 2 / V2 III / Turbo 8K, Ace 75 8K) | **Nations N32H48x class** (likely) | none yet; a Nations port would open it | **Yes, once ported**: the M HUB bootloader isn't signed and can't overwrite itself, and the running stock firmware can read out the whole flash first |
| **MCHOSE Ace 60** | **Nations N32G43x** (likely) | none yet | as above |
| **Luminkey Magger60 HE** (found on the way) | **Nations N32H48x** (confirmed) | none yet | as above; open firmware already runs on it this way |
| **Royal Kludge HE C-series** (C68/C84/C87/C96/C98 HE, M75 HE) | SparkLink 1CA2 board; RISC-V XS105 class **[guess]** | ch32v **[guess]** | not settled: one RK stock file |
| **IQUNIX, Lamzu, Varmilo, Machenike, Darmoshark, Durgod, Higround, Endgame Gear, Arbiter, Dareu (most)** | not known | none | one stock file or one chip photo each |

**Corrections to round 2:**
- W669 is **Artery AT32F405**, not Ruilian/unknown. The update path is now public and open (section 2.1).
- SparkLink **XS117 is RISC-V (HPMicro)**, not ARM. Round 2 grouped it with the ARM SparkLink boards.
- Round 2 put **IROK MG75 Pro** and **GravaStar V75** under XS117. They aren't XS117: they are separate ARM SparkLink lines.
- devices.mjs names **41E4:2132 "Ace 75 8K"**. HallJoy's image survey says 41E4:2132 is the **Ace 68 Air III**; the Ace 75 8K is **3837:303C**.
- **Mix 87 III is 3837:300D**. This ID is missing from devices.mjs.
- Round 2 said **HERO 68 HE PRO/ULTRA = "XS105 RISC-V"**. No source backs that. Their chip is **not known**.

## 2. What each route needs

### 2.1 W669 (2E3C:C365): Artery AT32F405, Soul AT32

The evidence comes from levifrsn63/win68he-re ("Mirage 68"). It studied the official firmware V3.14.30 statically
and ran its own firmware on a real WIN 68 HE (SI2828HEARGB). Mirage's own `win68he-0.9.0.bin` goes through Soul's
`chipid` as an **Artery AT32 F4-class chip, high confidence**: 6 of 11 F4 addresses, and it reads the chip ID at the
place where Artery keeps it. It is linked at **0x08004000**, behind a 16 KB bootloader, and the new W669 header marker
is found in it. Aether-HE (GPL-3) and HallJoy both list five boards that share 2E3C:C365. Each reports a W669
firmware string.

The stock layout:
- `0x08000000-0x08003FFF`: the HID IAP bootloader (Artery-derived, "HID IAP Config").
- `0x08004000`: the app, starting with its vector table.
- `0x08010000`: a header. It holds magic `0x5AA57733`, then a pointer to an info block at `0x0801FE00`. The info
  block holds the ID string `W669,01,KB,SI,SI2828HEARGB,V3.14.30` and magic `0x5AA5FFFF` at +0x50. Further in are a
  boot-key mask (+0x70), a "missing sensor" mask (+0x60) and a curve.
- `0x08021800-0x08021FFF`: left alone by the bootloader. A `WIT-INF` record sits at `0x08021C00`.

How the bootloader starts:
- It stays in update mode, shown as **2E3C:2F00**, in three cases:
  - the header or the info-block magic is wrong;
  - flag bit 19 is set and PB8 is low;
  - the keys in the boot mask are held at plug-in.
- The bootloader reads the Hall sensors itself to check those keys. On the WIN 68 HE the keys are **S + G + C**,
  checked on hardware by Mirage.
- So the way back into update mode does not depend on the app working.

The update protocol:
- HID report 1, 64-byte reports.
- Each data packet is `01 0C st SH SL LL data…`. The data bytes are XOR 0xFF.
- Sequence 0 erases 0x08004000 to the end of flash, except 0x08021800-0x08021FFF.
- Writing starts at 0x08000000. The first 16 KB are skipped, so the bootloader can't overwrite itself.
- `0xFFFF` ends the update.
- **There is no read-back and no signature.**

What Soul HE needs for a case-free W669:
1. A **Soul AT32 variant linked at 0x08004000**. It must carry the W669 header at 0x08010000 and a copy of the stock
   info block, keeping the stock boot-key mask so the recovery keys still work. The build is new; the code is the
   existing soul-at32. Not touched here (another thread owns `soul-at32*`).
2. A **W669 writer** in Soul HE: about 60 lines plus a fake, and the 2E3C:2F00 device filter.
3. The **key finder** must learn this wiring. There are two variants:
   - row select: 8 phases on PB9..PB2, active low, × 16 ADC inputs (PA0-7, PB0-1, PC0-5), started by TMR1 at 8 kHz;
   - a 3-bit analog mux on PD2 / PC13-15 (flag bit 0).
4. **The way back:**
   - AULA boards: AULA's updater .exe (`GD278CKB_W669KBSI_…zip`) holds the bootloader and the app unencrypted.
     Soul HE must take the user's copy and check its SHA-256 before erasing anything. aulacn.com is blocked from
     this sandbox, so the hash table is still owed.
   - Redragon: no public image was found. Soul HE needs the user's updater first, or uses the ROM recovery route,
     which saves the whole chip.

Until 1-3 exist, these boards stay on the **existing open-case-once route** (2E3C:DF11). devices.mjs already says
this.

### 2.2 SparkLink XS117: HPMicro HPM5300, the new **hpm** port

The evidence comes from tuk3kCS/everglide-ae64-pro-webdriver. It holds the six AE64 Pro stock files from
SparkLink's server (board `0x0030000A`, chip label `XS117`), a bootloader read-back, and a lot of static work.

Soul's `chipid` on all six stock files:

| File | Bytes | Result |
|---|---|---|
| XS117_C048P010_AE64Pro_App_v0.0.5.0 | 116,464 | SparkLink file, CRC ok, RISC-V, HPM 6/6, CherryUSB, USB 1CA6:300A |
| … v0.0.6.0 / v0.0.7.0 / v0.0.8.0 / v0.1.0.0 / v0.1.3.0 | 116,608-126,856 | the same, all six |

- Their bootloader read-back holds the HPM NOR config tag `0xFCF90002` at 0x80000400 and an HPM boot header (tag
  0xBF) at 0x80001000. Its startup matches the HPM5301 SDK `start.S`.
- WLMOUSE Ying75 (XS117_YING75): a third-party analysis found code at 0x8002xxxx, a stack at 0xA0000 (the top of the
  HPM5300 data RAM) and CherryUSB names.
- Chilkey Slice75 HE (XS117_75HE): HallJoy found a RISC-V image with the same matrix offset.
- So **XS117 = HPM5300 family**. The exact part (HPM5301/5321/5331/5361) is not read.

Flash layout (AE64 Pro):

| Range | Contents |
|---|---|
| `0x80000000-0x8001FFFF` | second-stage bootloader (V1.0.4.0) |
| `0x80020000` | the app file (4 KiB header + program; the program runs at **0x80021000**) |
| `0x80060000` | the bootloader's backup copy |
| `0x800A0000-0x800BFFFF` | settings and profiles |

The app file (now known to chipid):

| Offset | Contents |
|---|---|
| 0x00 | magic `0xBEAF5AA5` |
| 0x04 | board ID |
| 0x08 | header length 0x1000 |
| 0x0C | payload length |
| 0x10 | standard CRC-32 of the payload |
| 0x14 | zeros up to 0x1000 |

Payload: at most **252 KiB**.

How the bootloader decides:
- It checks only the magic, the board ID and the CRC.
- If the active app fails, it copies the backup back by itself.
- The app enters the bootloader with HID `08 01`. Then come `08 02` (offset + up to 56 bytes), `08 03` (flush and
  check) and `08 04` (reset).
- The project has written its own patched builds through this path. That is proof that the bootloader takes images
  that SparkLink did not make.

The way back: SparkLink's server gives every board's stock files by board ID, and the keyboard reports its board ID.
Soul HE must save that file before writing.

What the hpm port must follow:
- Link at 0x80021000 inside a SparkLink app file with the right board ID.
- Leave the bootloader and settings ranges alone.
- Start the stack at 0x000A0000 or below. ILM is at 0; DLM is at 0x80000.

Licence note: the AE64 repo has **no licence file**. Use its facts only, not its code. The HPM SDK snapshots inside
it are BSD-3 (HPMicro).

### 2.3 SparkLink ARM lines and XS125

- **XS125** (`SU75 Ultra_SZX`, IPI Flash75 Pro): the catalog class is "shuangzixin" (双子芯, "Gemini"). The program
  runs at 0x08009000 behind a 4 KiB header, on an ARM main chip. More than one chip reads the keys, so this is no
  for now.
- **XS135** (AJAZZ AK680 MAX, 1CA4:0601) and **GravaStar V75 / V75 Pro** (1CA5): ARM Cortex-M + RT-Thread. The part
  is not known.
- **IROK MG75 Pro**: its image sits at 0x08040000 + file offset.
- **IROK MG75 V2** (2F81:3007): its image loads at 0x08006000 through an "IAP_Demo" loader.
- **AULA HERO 68 HE PRO/ULTRA** (1CA5:0409/0407) and **AG75**: no image could be reached.

Every vendor host for these (gravastar, irok.cn, aulacn.com, ipigame.cn, xsyd/sparklinkplayjoy API, Shopify CDN,
web.archive.org) is **blocked by this sandbox's proxy**. One run of `node tools/chipid_cli.mjs <file>` on each file
settles each line. Their SparkLink app files are now unwrapped and CRC-checked automatically.

### 2.4 MCHOSE ARM and Luminkey: Nations N32H48x / N32G43x (no Soul port yet)

**Luminkey Magger60 HE, 19F5:FB49: confirmed.** The source is oliverwang1107/open-magger60 (Apache-2.0, no
third-party code). Its own firmware runs on the keyboard.

The chip is a **Nations N32H48x**: Cortex-M4F, 240 MHz, 512 KB flash in 8 KB sectors, 160 KB RAM, high-speed USB on
a **DWC2 core at 0x40040000** (the same USB block as AT32F405 / STM32F4).

Flash layout:

| Range | Contents |
|---|---|
| `0x08000000-0x08007FFF` | bootloader |
| `0x08008000-0x08027FFF` | app |
| `0x08028000` | app-ID block (`PID<<16 \| VID`) |
| `0x0802A000` onwards | settings (8 KiB pages) |
| `0x0802C000` byte 0 bit 0 | "go to update mode" flag |

Update mode:
- The keyboard shows up as **19F5:AF1F** when you hold **Esc + Left Ctrl** at plug-in, or when the app sets the flag.
- Commands: `81 07 VID PID 00` erases the app and ID sectors; `80` writes 32 bytes; `82` verifies; `83` / `84` end.
- No signature. Writing always starts at 0x08008000, so the bootloader can't be overwritten.
- The **running stock app answers E0 flash reads**, so you can save the bootloader and all settings first.

**MCHOSE ARM boards, likely the same platform:**
- HallJoy's survey of the official images found ARM code at **0x08008000** and settings pages at
  **0x0802A000 / 0x0802C000**, rewritten in **8 KiB** steps.
- They use the same `55`/`AA` command set as the Magger60, with E0 reads and the byte-7 flag.
- The Ace 60 bootloader protocol (backaround/ace60-re, MIT) is **byte for byte the Magger60's**: 129/128/130/131/132
  with VID/PID in the erase.
- ace60-re names the **Ace 60** chip as **Nations N32G43x**: app at 0x08004000, 2 KiB pages, full-speed USB.
- The MCHOSE images themselves (cdn.mchose.com.cn) are blocked here. One run of chipid on one Mix 87 III image would
  settle the part. The new `nationsH4` map and the "Cizhou" app-ID marker are made for exactly that file.

What it would take:
- A **Nations N32H48x port** of Soul. The USB is DWC2, like the AT32 build, so TinyUSB's dwc2 driver should fit.
  open-magger60 shows the clocks, ADC, DMA and flash registers in Apache-2.0 code, which can go into a GPL-3 port.
- A **writer for the M HUB / Cizhou bootloader**.

One port would open seven MCHOSE boards and the Luminkey line. This is a better next ARM port than any other unsettled
group here. I suggest it to the lead; nobody is building it in round 3.

### 2.5 Royal Kludge HE

- RK's web driver lists its Hall boards as **SparkLink VID 1CA2, PIDs 1601-161B**. Examples: M75 HE 160A and
  C87 HE 1607, from darsaliq00/open-he-config (GPL-3), tested by two owners. They use SparkLink protocol 1.0.7.
- Every other 1CA2 board with a known chip is RISC-V (AULA WIN 68 HE PRO "XS105", GravaStar V75 Lite). So **ch32v is
  a guess**, and no route is offered until one RK HE stock file has been checked.
- RK's other Hall boards are elsewhere:
  - RK68 HE and RK-C60 / R75 Pro: Bytech 372E (already in devices.mjs);
  - A72HE: RongYuan RY5088 (AT32, already covered).

### 2.6 Still unknown

No public stock file or chip photo was found for:
- IQUNIX EZ/EV;
- Lamzu Atlantis Pro;
- Varmilo Muse/Minilo HE;
- Machenike K500;
- Darmoshark K7/KT68/TOP75;
- Durgod K100 HE;
- Higround Basecamp;
- Endgame Gear KB65HE;
- Arbiter Polar / ARC;
- Dareu A75/EK75/GT87.

Dareu EK60 HE (260D:0117/0119) is ARM, linked at 0x0800xxxx; the part is not known. Dareu COOL 68 (372E:1083) is a
Bytech board.

Luminkey's other HE boards are probably Nations like the Magger60 **[guess]**.

## 3. Per-model table

"Case-free" means two things: the maker's own update mode (reached with the case shut) takes an unsigned image, and
stock can go back the same way. It does **not** mean Soul HE does it yet; the last column says what is missing.

| Brand | Model | USB ID | Update mode | Chip (how sure) | Route | Case-free | Still owed |
|---|---|---|---|---|---|---|---|
| AULA | WIN 68 HE (standard) (SI2828HEARGB) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (confirmed) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| AULA | WIN 68 HE (standard, KZ) (SI2828KZHEARGB) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (likely) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| AULA | WIN 60 HE (standard) (SI2825HEARGB) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (likely) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| AULA | WIN 60 HE (standard, KZ) (SI2825KZHEARGB) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (likely) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| AULA | KP-TE153 (SI2851UKKZHEARGB) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (likely) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| Redragon | K673 HE (7272BRHEXYXK673JCARGB) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (likely) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| Redragon | K686 HE (K686 (W669 7431...)) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (likely) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| Redragon | K552-M / Kumara RT Magnetic (K552 (W669 7295...)) | 2E3C:C365 | 2E3C:2F00 | Artery AT32F405 (RCT7 on the WIN 68 HE) (likely) | at32-romdfu | yes | W669 build + W669 writer + key finder for this wiring (section 2.1); until then open case once |
| Everglide | AE64 Pro | 1CA6:300A | 1CA6:300A (same ID, run mode 255) | HPMicro HPM5300 family (RISC-V, "XS117") (confirmed) | hpm | yes | HPM port in a SparkLink app file + SparkLink writer (section 2.2) |
| Everglide | SU75 Pro (V1 PCB "SU75 Pro_XS117") | 1CA6:3002 | - | HPMicro HPM5300 family (RISC-V, "XS117") (likely) | hpm | yes | HPM port in a SparkLink app file + SparkLink writer (section 2.2) |
| WLMOUSE | Ying75 | 36A7:F887 | - | HPMicro HPM5300 family (RISC-V, "XS117") (likely) | hpm | yes | HPM port in a SparkLink app file + SparkLink writer (section 2.2); check the older header |
| Chilkey | Slice75 HE | 1CA3:0701 | - | HPMicro HPM5300 family (RISC-V, "XS117") (likely) | hpm | yes | HPM port in a SparkLink app file + SparkLink writer (section 2.2) |
| Everglide | SU75 Ultra / SU75 Pro V2 PCB ("SU75 Ultra_SZX") | 1CA6:3007 | - | ARM Cortex-M main chip + helper chips ("XS125") (likely) | none | no | a way for one Soul chip to read all keys; not planned |
| IPI | Flash75 Pro ("Gemini tri-chip") | 1CA6:1A08, 1CA6:1A0F, 1CA6:1A10, 1CA6:1A11 | - | ARM Cortex-M main chip + helper chips ("XS125") (likely) | none | no | not planned (several chips) |
| GravaStar | Mercury V75 / V75 Pro | 1CA5:2201, 1CA5:2202 | - | ARM Cortex-M with RT-Thread, part not known (unknown) | none | no | one stock image through chipid (vendor hosts are blocked from this sandbox) |
| AULA | HERO 68 HE PRO | 1CA5:0409 | - | not known (SparkLink 1CA5 board, board ID 0x06050409) (unknown) | none | no | one stock image through chipid (vendor hosts are blocked from this sandbox) |
| AULA | HERO 68 HE ULTRA | 1CA5:0407 | - | not known (SparkLink 1CA5 board) (unknown) | none | no | one stock image through chipid (vendor hosts are blocked from this sandbox) |
| AJAZZ | AK680 MAX (SparkPlayJoy) | 1CA4:0601 | - | ARM Cortex-M with RT-Thread, part not known ("XS135") (unknown) | none | no | one stock image through chipid (vendor hosts are blocked from this sandbox) |
| IROK | MG75 Pro (JingTai / SparkLink V1) | not public | 1C4F:EE88 [likely] | ARM Cortex-M, part not known (unknown) | none | no | one stock image through chipid (vendor hosts are blocked from this sandbox); its USB ID |
| IROK | MG75 V2 | 2F81:3007 | - | ARM Cortex-M, part not known (unknown) | none | no | one stock image through chipid (vendor hosts are blocked from this sandbox) |
| AULA | AG75 (SparkLink V2) | 38A6:28DE-28F2 (7 IDs) | - | not known (unknown) | none | no | one stock image through chipid (vendor hosts are blocked from this sandbox) |
| Royal Kludge | M75 HE | 1CA2:160A | - | SparkLink 1CA2 board; RISC-V XS105 class (WCH CH32V30x) [guess] (guess) | ch32v | no | one RK HE stock file to confirm the chip before any route is offered |
| Royal Kludge | C87 HE | 1CA2:1607 | - | SparkLink 1CA2 board; RISC-V XS105 class [guess] (guess) | ch32v | no | one RK HE stock file |
| Royal Kludge | C68 / C84 / C96 / C98 HE (8 kHz) and other RK HE boards | 1CA2:1601-161B (25 IDs) | - | SparkLink 1CA2 board; RISC-V XS105 class [guess] (guess) | ch32v | no | one RK HE stock file; the PID of each model |
| MCHOSE | Ace 60 | 41E4:2101 | 41E4:2102 (Fn+Esc at plug-in) | Nations N32G43x (ARM Cortex-M4F, full-speed USB) (likely) | none (next port: n32g43x) | yes | a Nations N32G43x port (STM32F1-style full-speed USB device: closest to the gd32f303 fsdev work); one image through chipid |
| MCHOSE | Mix 87 III | 3837:300D | - | Nations N32H48x class (ARM Cortex-M4F, high-speed USB) (likely) | none (next port: n32h48x) | yes | one MCHOSE image through chipid; N32H48x port; M HUB bootloader writer (section 2.4) |
| MCHOSE | Ace 68 III | 3837:3003 | - | Nations N32H48x class (ARM Cortex-M4F, high-speed USB) (likely) | none (next port: n32h48x) | yes | one MCHOSE image through chipid; N32H48x port; M HUB bootloader writer (section 2.4) |
| MCHOSE | Ace 68 Air III | 41E4:2132 | - | Nations N32H48x class (ARM Cortex-M4F, high-speed USB) (likely) | none (next port: n32h48x) | yes | one MCHOSE image through chipid; N32H48x port; M HUB bootloader writer (section 2.4) |
| MCHOSE | Ace 68 Air 2 | 3837:300A | - | Nations N32H48x class (ARM Cortex-M4F, high-speed USB) (likely) | none (next port: n32h48x) | yes | one MCHOSE image through chipid; N32H48x port; M HUB bootloader writer (section 2.4) |
| MCHOSE | Ace 68 V2 III | 3837:3024 | - | Nations N32H48x class (ARM Cortex-M4F, high-speed USB) (likely) | none (next port: n32h48x) | yes | one MCHOSE image through chipid; N32H48x port; M HUB bootloader writer (section 2.4) |
| MCHOSE | Ace 68 Turbo 8K | 3837:3028 | - | Nations N32H48x class (ARM Cortex-M4F, high-speed USB) (likely) | none (next port: n32h48x) | yes | one MCHOSE image through chipid; N32H48x port; M HUB bootloader writer (section 2.4) |
| MCHOSE | Ace 75 8K | 3837:303C | - | Nations N32H48x class (ARM Cortex-M4F, high-speed USB) (likely) | none (next port: n32h48x) | yes | one MCHOSE image through chipid; N32H48x port; M HUB bootloader writer (section 2.4) |
| Luminkey | Magger60 HE | 19F5:FB49 | 19F5:AF1F (Esc + Left Ctrl at plug-in) | Nations N32H48x (Cortex-M4F 240 MHz, 512 KB flash, high-speed USB) (confirmed) | none (next port: n32h48x) | yes | a Nations N32H48x port of Soul (open-magger60 shows USB HS on DWC2, 8 KiB sectors, the app-ID block at 0x08028000 and the update flag at 0x0802C000) |
| Luminkey | Magger68 HE / Luminkey65 HE Ultra / Luminkey75 V2 HE / Titan75 HE | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Dareu | COOL 68 | 372E:1083 | - | Geehy APM32F4 class (Bytech board) (likely) | bytech | yes | the Bytech update capture (as all Bytech boards) |
| Dareu | EK60 HE / COOL 60 (TK599) | 260D:0117-0229 (8 IDs) | - | ARM Cortex-M, part not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Dareu | A75 HE / EK75 RT / EK75 RT 8K / GT87 TMR / Cool68 Pro | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| IQUNIX | EZ60 / EZ63 / EV63 / EZ75 / EZ80 | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Lamzu | Atlantis Pro (HE keyboard) | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Varmilo | Muse65 HE / Muse75 HE / Minilo75 HE | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Machenike | K500-M61 / K500-M81 | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Darmoshark | K7 MAX / KT68 MAX / TOP75 | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Durgod | K100 HE | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Higround | Basecamp 65HE / Default 65HE | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Endgame Gear | KB65HE / KB65HE 8K | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |
| Arbiter Studio | Polar 65 HE / Polar 75 Pro / ARC 65 HE | not public | - | not known (unknown) | none | no | one stock firmware file or one clear photo of the main chip |

## 4. What was built (branch `swarm/armids`)

| File | What |
|---|---|
| `app/routes_identified.mjs` | `ROUTES` (route ids, which devices.mjs statuses each fits) and `ROUTES_IDENTIFIED` (46 rows, 68 USB IDs); `identifiedFor(vid, pid, productString)` |
| `app/tests/routes_identified_check.mjs` | Checks:<br>• the schema;<br>• the brief's safety rules: no case-free claim without a way back, none on an unknown chip, an unknown chip gets no route;<br>• no accidental duplicate USB ID: boards sharing 2E3C:C365 need their own product string and one route;<br>• every overlap with devices.mjs agrees with its status or says what it supersedes; a shipped board is never re-routed;<br>• lookups.<br>**Result: all ok. 35 USB IDs overlap devices.mjs: 24 agree, 11 state a change.** |
| `app/chipid.mjs` (additive) | • SparkLink app file (unwrap, board ID, CRC-32), the older SparkLink header, XS1xx platform from the file name<br>• HPM NOR tag `0xFCF9000x`<br>• **Witmod W669 header** marker<br>• **Nations N32H4** memory map (`nationsH4`) and the "Cizhou" app-ID marker<br>• "Nations" SDK names |
| `app/tests/chipid_check.mjs` | 9 new synthetic cases + 2 optional real-file cases: **52 ok, all ok** (before: 41) |
| `tools/chipid_cli.mjs` | `node tools/chipid_cli.mjs [--json] [--at OFF] FILE...` |
| `README.md` | two lines in the test list |

Other checks that use chipid still pass:
- fwextract_check: 136/136
- usbcap_check: 88/88
- brands_check: all ok
- kbid_check: all ok

`casefree_check` needs `build/soul-at32-ml2`, which is not built in this worktree. That is not related to this work.

## 5. Sources (all public; licences)

Repos were cloned shallow and read as data:
- PashOK7/HallJoy (AGPL-3): docs only. Used: MCHOSE survey / ARM family / Mix87 / Ace60, the SparkLink and Everglide
  revisions, WLMOUSE Ying75, GravaStar static analysis, MG75 Pro V2, AULA sync, Dareu, Dark Project, Slice75, the
  SparkLink identity list (552 IDs; class "shuangzixin").
- tuk3kCS/everglide-ae64-pro-webdriver (no licence file: **facts only**): six AE64 Pro stock files, the container
  and flash protocol, the bootloader read-back, the HPM evidence.
- levifrsn63/win68he-re "Mirage 68" (no top-level licence file: **facts only**): the W669 notes, the bootloader
  protocol, the flasher constants, and its own build `win68he-0.9.0.bin`.
- oliverwang1107/open-magger60 (**Apache-2.0**, GPL-3 compatible): N32H48x register layer, bootloader analysis,
  flash layout.
- backaround/ace60-re (**MIT**): Ace 60 chip (N32G43x), bootloader protocol.
- MrWhosNexus/Aether-HE (**GPL-3**): the 2E3C:C365 board registry. Issue #3: the SayoDevice "WIN 60 HE Pro"
  8089:0009 is a CH32V307RBT6, PCB SI-2825C (a different board from the W669).
- darsaliq00/open-he-config (**GPL-3**): RK HE USB IDs 1CA2:1601-161B.
- swrd1337/OpenDriver: XS135 / AK680 MAX.
- matijuguera/wlmouse-ying75-auto-profiler: Ying75 XS117 analysis.
- shubh-3011/rk-keyboard-software-research (MIT): RK68 HE = Bytech.
- MCHOSE Linux tools (OpenMHub, mchose-adv, mchose-g75-v2: the G75 V2 is a mechanical Sinowealth board, out of scope).

Blocked by the sandbox proxy (noted, not retried): cdn.mchose.com.cn, web.archive.org, wlmouse.com, cdn.shopify.com
and api.sparklinkplayjoy.com (also refused through the fetch tool).

## 6. Still owed, and risks

1. **One image each**, through `tools/chipid_cli.mjs`:
   - MCHOSE Mix 87 III (settles the N32H48x part for the whole group);
   - GravaStar V75;
   - AULA HERO 68 HE PRO 0.1.5;
   - AULA AG75;
   - RK M75 HE or C87 HE;
   - IROK MG75 Pro.
2. **W669 case-free:**
   - a 0x08004000 Soul AT32 build (soul-at32 owner);
   - a W669 writer;
   - key finder support for the row-select wiring;
   - SHA-256 list of AULA's stock updater images;
   - the boot-key combination of the WIN 60 / KP-TE153 / Redragon boards (it is in each image's info block at +0x70,
     and Soul HE can read it from the stock file).
3. **hpm port** (another agent): link at 0x80021000 in a SparkLink app file, ≤ 252 KiB, plus the SparkLink writer.
   Soul HE must save the board's stock file from SparkLink's server first.
4. **Nations N32H48x port**: not started by anyone. It is suggested as the next ARM port: it opens seven MCHOSE
   boards and the Luminkey Magger line.
5. Risks:
   - "likely" rows rest on one confirmed board per platform.
   - The W669 bootloader has no read-back: a W669 board must never be erased before the stock file is in hand and
     checked.
   - The SparkLink bootloader stores the backup copy itself, but a power cut during an update is untested by anyone.
   - The Nations bootloader starts a watchdog (about 2 s) before the app runs, so a port must feed it from the first
     line.
