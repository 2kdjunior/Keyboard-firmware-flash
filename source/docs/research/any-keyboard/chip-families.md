# Chip families behind the "no / research" keyboards: what the chip is, how to get in, and whether Soul can run

Researcher: chip-families agent, 2026-12-16. Public sources only. Read-only clones of public repos went into a scratch
folder (HallJoy, both OpenAula projects, atk68, atk68v2-mod, furycube-m68he-v2-firmware-fix). Nothing was run on any
keyboard, no vendor program or downloaded binary was executed, and nobody was contacted. The ATK firmware CDN
(bpcdn.atkgear.com) and the Bytech firmware API (hubx.pro) are blocked from this sandbox, so **no stock image was read
byte by byte here**. Claims marked **[guess]** are inference. "Confirmed" means a public source states it or shows it on hardware.

Builds on `soul68/docs/OTHER-BRANDS.md` and `docs/research/{aula,vxe-atk,attackshark,others,case-free-install}.md`.

## Verdict key

| Verdict | Meaning |
|---|---|
| **case-free** | Soul (or a vendor-format image) can go on through the maker's own USB update path, no screwdriver |
| **open case once** | The case has to come off once to bridge a BOOT pad or pin for the chip's ROM loader. After that, updates are case-free |
| **debug probe** | Needs an SWD, JTAG or WCH-Link probe soldered or clipped to the board, and/or reverse-engineering of an unknown chip |
| **impossible (for now)** | No known way in, or the chip can't run libhmk (8051, crypto-locked, unknown multi-chip design) |

Port effort: **S** = days (existing Soul HAL plus new linker, header and flasher); **M** = 2–4 weeks (new HAL on a
documented chip that TinyUSB supports); **L** = months (new architecture, no TinyUSB port, or an undocumented
analog front end); **XL** = several chips to reverse-engineer.

What a port costs in Soul: libhmk's core is portable C. All ARM-specific code sits in `fw/src/hardware/<chip>/`
(analog.c, board.c, flash.c, crc32.c, timer.c: about 1,000 lines a chip), plus a linker script, a PlatformIO
platform entry in `fw/scripts/drivers.py`, and a TinyUSB `CFG_TUSB_MCU`. The local TinyUSB checkout
(`/home/claude/deps/tinyusb`, 2025-11-20) has ports for **CH32V307, CH32V20x, CH32V103, CH32F20x**, all Artery
AT32 parts and STM32F4/H7, but **none for HPMicro, Sonix, Geehy-by-name, Holtek HT32, Nuvoton M480, YiChip or
Sinowealth**. Geehy APM32F4 already works through the STM32F4 (DWC2) driver, as in Soul V1. HPMicro ships its own
TinyUSB and CherryUSB port inside hpm_sdk.

---

## Headline findings (new since the 2026-12-14 notes)

1. **AULA "Standard"/W669 boards (2E3C:C365) are almost certainly Artery AT32.** 0x2E3C is Artery's USB vendor ID,
   the same one the AT32 ROM DFU uses (2E3C:DF11). The update image is a 256 KiB Cortex-M image with code at
   0x0801xxxx, which fits an AT32F405 (256 KB) exactly [likely]. This family also covers **Redragon K673 HE, K686 HE
   and K552-M (Kumara RT Magnetic)** on the same 2E3C:C365 transport. If the chip is an AT32F405, Soul AT32 and the key
   finder already exist for it: **effort S–M, open case once** (BOOT0 → 2E3C:DF11). This moves W669 from "unknown" to
   "best new lead".
2. **Bytech/Geehy (AULA HERO HE, FURYCUBE M68HE v2, IPI, GravaStar K98 Pro) accept modified images.** A FURYCUBE
   owner edited the UUID in the header of a stock `firmware.bin`, flashed it with the stock BY_UpgradeTool, and the
   board booted and typed. Changing the UUID copy in the trailer kept it in the bootloader. So there is no
   cryptographic signature, only UUID tags. The password is checked before the erase. **Case-free is realistic** once
   the GEEHY_USB_V2 wire protocol is captured once.
3. **The AULA WIN 60/68 HE PRO/MAX "XS105/SI2828C" RISC-V chip has the WCH CH32V30x layout** [guess]: RV32IMC, reset
   `j` at offset 0, code linked low with flash also at 0x0800_0000, a 256 KB flash range (0x08000000..0x08040000) with
   4 KB erase blocks, RAM at 0x2000_0000, and interrupts masked while the flash erases. The ATK68 V2 (ARBITER) is also
   reported as CH32V305/307. **A single CH32V30x port of Soul (effort M; TinyUSB has a CH32V307 high-speed driver)
   would cover both families.** It needs one board, or one image, to confirm the chip.
4. **ATK BITYUAN (EDGE / RS6 / RS7 V2 / Hex80 / 68 RX …) is a multi-chip design.** A 480 MHz main MCU sits beside
   **12 to 15 helper chips, each sensing 6 or 7 keys**. Even with the main chip identified (HPMicro HPM5300 is the best
   fit [guess]; STM32H7 is the other 480 MHz option), Soul would have to drive or replace a dozen helper firmwares.
   **Impossible for now (XL).**
5. **AULA Sonix SN34F280 boards can be flashed today** (proven round trip and a modified overlay on hardware), but the
   Hall analog block is undocumented. A full Soul port is L. **"Soul features as an overlay" on the stock firmware
   (code-cave patching, already demonstrated by OpenAula-cv) is the realistic middle road.**

---

## 1. Geehy APM32 / Bytech "BY" platform (AULA HERO HE family, FURYCUBE, IPI, GravaStar K98 Pro)

| Item | Finding | Confidence |
|---|---|---|
| Chip | Geehy APM32, **exact part not identified**. Flash layout: vendor bootloader 0x08000000–0x08007FFF (32 KB), `firmware.bin` file base 0x08008000, app vector table at **0x08010000** (reset 0x080101A9), data at 0x08030000, settings at **0x0807C000 / 0x0807E000**; initial SP 0x20017240 (≥ 93 KB RAM). Settings 8 KB apart at the very top of 512 KB suggest small (2 KB) pages, i.e. an **APM32E103xE** (Cortex-M3, 512 KB, 128 KB SRAM, full-speed USB) [guess]. An APM32F405/407 would have 128 KB sectors at that address, which fits badly [guess] | layout confirmed (OpenAula, HallJoy); part = guess |
| How to settle the part | Scan `firmware.bin` for peripheral bases: RCC 0x40023800 plus OTG 0x50000000 or 0x40040000 means **APM32F4**; RCC 0x40021000 plus USBD 0x40005C00 means **APM32E103/F103 class**. Also the vendor command `0x82` sub `0x0B` returns the 16-byte chip ID | method |
| Vendor bootloader | **314B:03EC "APM32 HID" (manufacturer Geehy)**, flash-resident, protocol `GEEHY_USB_V2` via `BY_UpgradeTool.exe` + `config.json` (`pass` = 12-digit UUID) | confirmed (furycube repo) |
| Entering it | From the app: vendor command `0x7F AA 55` (enterBootloader). A failed or wrong update leaves the board in 314B:03EC, where the updater can reflash it. No key combo found | confirmed (OpenAula) / key combo unknown |
| Signed / encrypted? | **No.** The image is plain Thumb. It carries a `KB 11 00 00 00 00 XX` UUID tag at file offsets 7, 16383 and 16391 plus a trailer copy at offset 163832. Editing the header UUIDs booted. Editing the trailer copy left the board in the bootloader (the bootloader checks the trailer tag against the password). The password is checked **before** the erase, so a wrong UUID is harmless | confirmed on hardware by one user (furycube repo) |
| ROM bootloader | APM32F4: system-memory **USB DFU 314B:0106** with BOOT0 tied to VDD (dfu-util works, WinUSB via Zadig). APM32E103: system bootloader is UART-only [guess; check the APM32E103 manual] | F4 confirmed (hackster); E1 guess |
| Readout protection | APM32F4 option byte RPROT at 0x1FFFC000: 0xAA = unprotected, any other value = protected. As on STM32, going back to 0xAA mass-erases [likely] | RPROT confirmed (SEGGER KB); erase likely |
| Debug | SWD (J-Link supports APM32F4/E1) | confirmed |
| SDK / toolchain / USB | Geehy SDK (CMSIS, GCC/Keil), PlatformIO has no official Geehy platform. **Soul already runs on APM32F405** through the STM32F4 HAL + TinyUSB `stm32f4` (DWC2). APM32E103's USBD is STM32F1-style; TinyUSB's `stm32_fsdev` driver should fit [guess] | confirmed (Soul V1) / guess |
| Soul port | **F4 part: S.** Existing HAL, linker origin 0x08010000, a KB header/trailer with the board's UUID, and a GEEHY_USB_V2 flasher in Soul HE. **E103 part: M.** New HAL with F1-style ADC/flash/USB, full speed only (1 kHz). Both need the pin, ADC and mux map, either from the stock image (Ghidra at base 0x08008000) or from the key finder | |
| Missing | (1) One USBPcap capture of BY_UpgradeTool flashing stock firmware, made on the owner's PC (gives the GEEHY_USB_V2 frames). (2) The part number (static scan above). (3) A rule in Soul firmware that answers `0x7F AA 55` so it can go back to stock | |
| Verdict | **case-free** (after the capture); open the case only if the app is broken before USB comes up, and only an APM32F4 has a ROM USB loader | |

## 2. Sonix SN34F280 / HFD platform (AULA MINI 60 HE family, F75 HE, AJAZZ AK820/AK980 MAX HE, Epomaker HE80)

| Item | Finding | Confidence |
|---|---|---|
| Chip | **Sonix SN34F280**, the Hall-effect sibling of SN32F280. 512 KB flash (app 0x00000–0x7DFFF, ISP loader in the top 8 KB), RAM 0x20000000–0x20008000 (32 KB), full-speed USB. Core: OpenAula-cv's FIRMWARE.md says Cortex-M0, its later QMK_SHIM.md corrects this to **Cortex-M3 class (ARMv7-M)** | confirmed (core: see warning) |

> [!warning] Contradiction
> OpenAula-cv FIRMWARE.md calls the core Cortex-M0. QMK_SHIM.md, written later after disassembly, says the image is
> full of ARMv7-M instructions and corrects it to Cortex-M3. The later note is more credible.

| Item | Finding | Confidence |
|---|---|---|
| ROM ISP | **0C45:7210** (SonixFlasherC "SN34F28X"). In normal use the ISP runs in place on the hidden USB **interface 3** (HID feature reports, magic `AA55A55AFF0033CC`, cmds 01/02/04 erase/05 program/07, 16-bit word-sum). Interrupted flash → stays on 0C45:7210 | confirmed (OpenAula-cv, SonixFlasherC) |
| Signed? | **No.** Stock round trip **and a modified overlay image** flashed and booted on a MINI 60 HE PRO | confirmed on hardware |
| Forced entry | SN32F2 parts have a BOOT pin (to GND at power-up); the SN34F280 pad on AULA PCBs has **not been located**. A key-hold on plug-in made no difference on the PRO | unknown |
| Readout protection | Code-security setting blocks reading the flash (no full dump possible); `CodeSecurity=0` in the ISP .ini, CS value 0xFFFF on the wire. Unlocking behaviour not documented | confirmed (no dump) |
| Debug | SWD exists on the SN32F2 family, but code security blocks reads | likely |
| SDK / USB | No public SN34F280 datasheet (NDA). SonixQMK's ChibiOS-Contrib has an SN32F2xx HAL, USB LLD and ADC model. **No TinyUSB port.** The Hall front end (extra blocks at 0x4001F000 / 0x40021000, ADC near 0x40026000/0x40027000) is undocumented | confirmed |
| Soul port | **L**: write a TinyUSB `dcd` for Sonix (port it from the ChibiOS LLD), plus a HAL, plus reverse-engineering of the undocumented analog block | |
| Middle road | **Soul-feature overlay**: keep AULA's Hall scan, calibration and wireless, and compile Soul features (SOCD, mod-tap, DKS-like logic) into the free ~411 KB of flash with two hooks. OpenAula-cv already ships this with a working table-driven mod-tap engine. Must be redone for each stock firmware version: **M** | demonstrated |
| Verdict | **case-free** to flash; full Soul = **impossible for now / L**; overlay = **case-free, M** | |

## 3. XSYD / "SparkPlayJoy" RISC-V platform (AULA WIN 60/68 HE PRO/MAX; 1CA5 boards uncertain)

| Item | Finding | Confidence |
|---|---|---|
| Chip | Marked **"XS105 / SI2828C"** in the firmware file name, RV32IMC. Image: reset `j 0x49E6` at offset 0, linked at file+0x4000 behind a 16 KB vendor bootloader; config pages at 0x08020000–0x08038000 inside a **0x08000000..0x08040000 (256 KB)** range in 4 KB steps; RAM 0x20000000; interrupts masked during flash erase | confirmed (OpenAula xsyd_knownstate.md) |
| Which real chip | All of the above is the **WCH CH32V30x** pattern [guess]: `j handle_reset` at 0, flash aliased at 0 and 0x08000000, 256 KB for CH32V307, flash on a stacked die that stalls during erase. GD32VF103 is the other RV32 part with the same memory map, but it has no high-speed USB. To confirm, look for CH32V30x bases in the image: USBHS 0x40023400, RCC 0x40021000, PFIC 0xE000E000 [guess, from WCH headers] | guess |
| Vendor update | WebHID in the web driver: BL_SIGN is TEA with **keys in the public JS**, BL_ERASE, BL_WRITE (244 B), BL_RCRC (CRC-16/0x8408), BL_TOAPP. Bootloader 1C4F:EE88 (1C4F = SiGma Micro VID). **Offline mode accepts any local .bin.** Entering boot erases the app | confirmed |
| ROM loader | If WCH: BOOT0 high at reset → ROM USB ISP **4348:55E0**; open tool `wchisp` (USB and UART) | guess (chip) / confirmed (WCH ISP) |
| Soul port | Same as section 4 (CH32V30x HAL), linked at 0x4000 behind the XSYD bootloader, plus a TEA/KB2 flasher in Soul HE: **M** once the chip is confirmed | |
| Verdict | **case-free** (vendor bootloader stays; app-only rewrite), port **M**, gated on confirming the chip | |

HERO 68 HE PRO (1CA5:0409) and HERO 68 HE ULTRA (1CA5:0407) share the XSYD/KB2 tooling but their MCU is not known. The
GravaStar Mercury V75 on 1CA5 is reported as Cortex-M + RT-Thread. **Unknown; needs one image.**

## 4. WCH CH32V30x / CH32F20x (ATK68 V2 "ARBITER"; WCH's own HE reference design)

| Item | Finding | Confidence |
|---|---|---|
| Who uses it | ATK68 V2 (373B:105E / 10C2, boot 373B:2029), reported as **CH32V305/307 + 2× IS31FL3733** by atk68v2-mod. WCH publishes a magnetic-keyboard reference: **CH32V305 + CH448 8-channel analog mux**, 12-bit ADC at ~1 µs a channel, built-in USB HS PHY, 8 kHz polling. That is the same single-MCU + mux design libhmk already uses | ATK: unverified; WCH design: confirmed |

> [!warning] Contradiction
> The MadLions Nano68 Pro uses the same ARBITER protocol and has a 124,656-byte **ARM Thumb** image, which a RISC-V
> CH32V can't run. A way both can be true [guess]: ARBITER boards use WCH's **CH32F20x** (Cortex-M3 twin of the
> CH32V20x/30x, same peripherals) on some models and CH32V30x on others. One image or a photo of the chip settles it.

| Item | Finding | Confidence |
|---|---|---|
| ROM loader | System-flash ISP: **BOOT0 high (BOOT1 low) at reset → USB ISP 4348:55E0** (also UART). Open tools: `wchisp` (probe, flash, verify, config/RDPR read and reset), `wch-isp`. CH32V00x is UART-only | confirmed (wchisp) |
| Readout protection | RDPR 0xA5 = unprotected. WCH ISP refuses to read; unprotecting goes with an erase of user flash [likely, as STM32F1 RDP] | likely |
| Debug | 2-wire SDI/SWD via **WCH-LinkE**; open tools `wlink` and WCH's OpenOCD fork | confirmed |
| SDK / toolchain / USB | WCH EVT SDK (open, MounRiver GCC or xPack riscv-none-elf-gcc); PlatformIO community `platform-ch32v`; `ch32fun`. **TinyUSB: OPT_MCU_CH32V307 (HS), CH32V20X, CH32F20X** | confirmed |
| Vendor update | ATK hub "ATK68 V2 Firmware Tool", B0/B1 boot commands, `51 00 AA BB` jump, boot PID 0x2029. Whether images are signed is **unknown** | confirmed (protocol) / unknown (signing) |
| Soul port | **M**: new `ch32v30x` HAL (ADC + mux, 4 KB-block flash, SysTick or machine timer), RISC-V toolchain in `drivers.py`, TinyUSB `ch32v307`. The libhmk core needs no ARM changes | |
| Verdict | **open case once** (BOOT0 → ROM ISP, always works, ROM can't be overwritten). Case-free only if the ARBITER IAP accepts unsigned images (unknown) | |

## 5. ATK "BITYUAN" class (EDGE 60/63/75 HE, 60 RX, RS6 family, RS63 Air, 68 V3, 68 RX, RS6 Cube, RS7 V2/Air/Turbo, Hex80, Nothing 68)

| Item | Finding | Confidence |
|---|---|---|
| Architecture | **480 MHz main MCU + 12 helper chips (EDGE 75 HE: "12+1 chips", each helper handling 6–7 keys), 15 helpers on Hex80.** ATK's own RS6/RS6+ material says "480MHz 高性能MCU" and never names the part | confirmed (hlplanet, bilibili, IT之家) |
| Main chip | Not identified. 480 MHz is the top clock of **HPMicro HPM5300** (HPM5301/5321/5331/5361: RISC-V, 2× 16-bit 2 MSPS ADC, HS USB with PHY, 1 MB in-package flash) and of **STM32H743/H750** (Cortex-M7). WCH CH32H417 is 400 MHz, so it fits less well. Chinese pricing makes HPM5300 the more likely [guess] | guess |
| How to tell from a stock `.bin` | HPM: firmware container / boot header near 0xC00–0x1000 and code linked at **0x8000_3000** (XPI flash at 0x80000000), with peripherals at 0xF0xx_xxxx [guess on exact offsets]. STM32H7: ARM vector table, SP 0x2000_xxxx or 0x2400_xxxx (AXI SRAM), reset vector at 0x0800_xxxx | method |
| HPM ROM loader | BOOT_MODE pins (or OTP): `00` flash boot, `01` serial boot, `10` **ISP over UART or USB-HID** in ROM. Open host tool `hpm_isp` (Rust, MIT, HID). hpm_sdk is open (BSD-3, GCC, OpenOCD, TinyUSB + CherryUSB) | confirmed (HPM boot-mode guide, hpm_isp) |
| HPM lock-down | OTP holds a **public-key hash (signed boot)**, **EXIP AES keys** for encrypted execute-in-place, and **JTAG_DISABLE / DEBUG_DISABLE** bits. If ATK burned these, even the ROM ISP only accepts signed images [likely, if used]. Whether ATK used them: unknown | OTP fields confirmed (hpm_sdk otp table) |
| STM32H7 alternative | ROM DFU 0483:DF11 via BOOT0; RDP1 → 0 mass-erases; RDP2 is permanent; TinyUSB supports H7 | confirmed (ST) |
| Helper chips | Unknown parts and an unknown bus/protocol. Soul would have to talk to them as the stock firmware does (reverse-engineer the main image), or replace all 12–15 helper firmwares over SWD | |
| Soul port | **XL**: new main-chip HAL plus the helper protocol | |
| Verdict | **impossible for now.** Next cheap step: Soul HE's existing `download-stock` (which reaches api-hub-cloud from the user's PC) fetches RS6 2.02 (`61212ffff681f9a0d1f8b8de06172603.bin`) or EDGE60 2.02 for a static fingerprint, without flashing anything | |

## 6. ATK "GTECH" class (original VXE/ATK68, ATK68 L/LK, ATK75 G/L, ATK68 Air)

| Item | Finding | Confidence |
|---|---|---|
| Chips | **Two MCUs** (vendor zips hold MCU1 + MCU2 images, e.g. `ATK75-GR_MCU1_V0.33_MCU2_V1.14`). PCB KG648U: two chips blacked out with marker, one marked **"GTRY52…"** (no public data). USB VID 1A81 (Holtek), self-reports "Gtech ATK68" | confirmed (smzdm teardown, atk68) |
| Probable family | Holtek **HT32** (Cortex-M0+/M3), because of the Holtek VID [guess]. HT32 has a ROM ISP (USB/UART, BOOT pins) and SWD; no TinyUSB port | guess |
| Signed / encrypted? | bsdrop/atk68 says images are "encrypted + signed". Unverified: that repo flags itself as possibly unreliable AI output | unverified |
| Soul port | **L**: unknown chips, two of them, no USB stack port | |
| Verdict | **debug probe at best; treat as impossible.** These boards are discontinued | |

## 7. W669 / "Witmod" platform on VID 2E3C (AULA WIN 60/68 HE Standard, KP-TE153, Redragon K673 HE / K686 HE / K552-M)

| Item | Finding | Confidence |
|---|---|---|
| Identity | Firmware string `W669,34,KB,SI,SI2825KZHEARGB,V3.17.07` (also SI2828, SI2851, `7295…K552`, `7431…K686`, `7272…K673` products), USB **2E3C:C365**, vendor HID FF1B:0091. Configurator built on `witmodSdk.dll` (Witmod firmware house). Witmod's sister controller "M484" runs on **Nuvoton M484** (IROK ND75, 0416:7372) | confirmed (HallJoy) |
| Chip | **0x2E3C = Artery's USB VID** (AT32 ROM DFU enumerates as 2E3C:DF11). The update holds a raw **256 KiB** Cortex-M image with code at 0x0801xxxx (handlers at 0x080118C2, 0x080180E2). That fits an **Artery AT32F405 (256 KB)** or AT32F403A/F415 [likely Artery; part = guess]. 8 kHz claims (K673 HE "8K") point to the high-speed AT32F405 [guess] | likely |
| Vendor update | Authenticode-signed updater .exe holding a raw image; the web driver (hed.aulacn.com) has no flash path. Whether the bootloader checks a signature is unknown. HallJoy holds the extracted image (not redistributed) | confirmed / unknown |
| ROM loader (if AT32) | **BOOT0 → 2E3C:DF11** (Artery DFU, dfu-util), the same route Soul HE already uses for RongYuan; FAP readout protection (unlocking = mass erase); SWD | confirmed for AT32 |
| Soul port | **S–M** if AT32F405: the `soul-at32` build and the key finder already exist. Needs the Witmod bootloader's app offset, or a full-chip ROM DFU flash after a dump | |
| Verdict | **open case once** (ROM DFU), possibly **case-free** later if the Witmod updater accepts our image | |

## 8. Nuvoton M484 (Witmod "M484" boards: IROK ND75 HE and others)

Nuvoton M480 series: Cortex-M4F at 192 MHz, HS USB (HSUSBD). It has an LDROM ISP (Nuvoton ISP tool, USB/UART) and
SWD (ICP). Security lock: erasing it means a full chip erase [likely]. TinyUSB has no M480 HSUSBD port (only
NUC120/121/126/505). **Effort L, verdict debug probe or open case once (ICP).** Low priority. Source: HallJoy IROK_ND75 notes.

## 9. YiChip YC3121 (older RongYuan HE: Attack Shark K85 dev 1466, X65HE dev 1025 "yc500"; MonsGeek MG75S HE, M1W HE; Akko MOD007B V3 HE; Fuling GP75HE/GP87HE)

A Chinese secure/payment-class MCU with a BLE/2.4 GHz role in these boards. No open SDK, no TinyUSB port, an
undocumented bootloader; ry5088-flasher refuses it on purpose. Exact core and security features not confirmed (the
datasheet links returned empty pages) [guess: a secure Cortex-M class core]. **Impossible for now.**

## 10. Sinowealth / BYK (贝盈) 8051 keyboard chips

These are 8051 cores (Sinowealth SH68F90/BYK916 family, VID 258A on "BY Tech" Redragon boards). A HID ISP is
documented and `sinowealth-kb-tool` (open) can read and write them. **No Hall-effect board on these chips was found.**
An 8051 can't run libhmk (32-bit C, TinyUSB). **Impossible.** Not to be confused with **Bytech "BY"** (VID 372E),
which is the Geehy-based family in section 1.

## 11. Attack Shark models that are not RongYuan AT32

| Model | What is known | Verdict |
|---|---|---|
| K85 (dev 1466, `yc3121_sg8948_dm_hall`), 3151:502D | YiChip YC3121 | impossible |
| X65 HE old entry (dev 1025, 3151:4010) | YiChip yc500 family (catalog only) | impossible |
| M36 HE (one-handed, 8 kHz) | "Custom high-frequency chip" per the product page; USB IDs and chip unknown | needs `lsusb` / Device Manager IDs from an owner |
| AK029 (Attack Shark × AJAZZ) | Unknown; AJAZZ HE boards in the catalogs are RY5088 (AT32F405), so likely the same [guess] | unknown, probably AT32 |

---

## Per-model table

| Brand / model | Normal USB | Update USB | Chip (confidence) | Verdict | Effort |
|---|---|---|---|---|---|
| AULA HERO 68 / 84 / 87 / 99 / 75 / 108 HE, 68 MINI / Air / XS, WIN68HE Ultra | 372E:103E (UUID per model) | 314B:03EC "APM32 HID" | Geehy APM32 (E103xE or F405/407 [guess]) | case-free | S (F4) / M (E1) |
| FURYCUBE M68HE v2 | 372E:10A3 | 314B:03EC | Geehy APM32 (confirmed brand) | case-free | S / M |
| IPI QBZ / Aurora, GravaStar K98 Pro | 372E:105C … | 314B:03EC | Geehy APM32 | case-free | S / M |
| AULA MINI 60 HE / PRO / MAX | 0C45:8032 / 80A2, 80B2 / 80A1 | iface 3 in place; ROM 0C45:7210 | Sonix SN34F280 (confirmed) | case-free flash; Soul L; overlay M | L / M |
| AULA F75 HE (orig / new) | 38A6:2729 / 2742 | Sonix ISP | SN34F280 (confirmed) | as above | L / M |
| AJAZZ AK820 MAX HE / AK980 MAX HE | 0C45:80B1 / 8043 | Sonix ISP | SN34F280 | as above | L / M |
| Epomaker HE80 | 0C45:8092 | Sonix web ISP | Sonix SN34F28x | as above | L / M |
| AULA WIN 68 HE PRO / MAX | 1CA2:1901 | 1C4F:EE88 | "XS105/SI2828C" RV32IMC, CH32V307-like [guess] | case-free (after port) | M |
| AULA WIN 60 HE PRO / MAX | 1CA2:1902 | 1C4F:EE88 | same platform [likely] | case-free (after port) | M |
| AULA HERO 68 HE PRO / ULTRA | 1CA5:0409 / 0407 | KB2 bootloader [likely] | unknown (1CA5 GravaStar = Cortex-M + RT-Thread) | unknown | ? |
| AULA WIN 60 HE / WIN 68 HE Standard, KP-TE153 | 2E3C:C365 | unknown (signed .exe updater) | Artery AT32 (VID) [likely], AT32F405 [guess] | open case once | S–M |
| Redragon K673 HE / K686 HE / K552-M | 2E3C:C365 | unknown | same W669 platform | open case once | S–M |
| IROK ND75 HE | 0416:7372 | unknown | Nuvoton M484 (Witmod "M484") | debug probe | L |
| AULA AG75 (SparkLink V2) | 38A6:28DE–28F2 | unknown | unknown | unknown | ? |
| ATK68 V2 (ARBITER) | 373B:105E, 10C2 | 373B:2029 | WCH CH32V305/307 (one repo; conflicts with ARM Nano68 Pro image) | open case once | M |
| MadLions NANO68 / NANO68 Pro (ARBITER) | 373B:10A3, 10C5 / 10A4, 10A5 | 0x204A/206A / 0x204B/204C | ARM Thumb image; CH32F20x? [guess] | open case once | M |
| ATK EDGE 60 HE | 373B:1082, 10AF, 10B0, 1114, 115F–1161, 12EB | unknown | 480 MHz main (HPM5300? [guess]) + 12 helpers | impossible for now | XL |
| ATK EDGE 63 HE / 60 RX / RS63 Air | 373B:113B–113D, 1168–116A / 11C5–11C7, 11FC / 126A, 126B | 21BC (63) [likely] | BITYUAN | impossible for now | XL |
| ATK EDGE 75 HE | 373B:108E, 1090, 1206 | 2169 [likely] | 480 MHz + 12 helpers (confirmed count) | impossible for now | XL |
| ATK RS6 / Ultra / + / Air / Cube, 68 V3, 68 RX, Nothing 68 | 373B:109C… (see vxe-atk.md) | 21B8 / 21C6 [likely] | 480 MHz (confirmed clock) + helpers | impossible for now | XL |
| ATK RS7 V2 / Air / Turbo | 373B:1174… / 11E0, 11E1 | 21C9 (Turbo) [likely] | BITYUAN | impossible for now | XL |
| ATK × QK Hex80 | 373B:1176, 1177, 1250 | unknown | 480 MHz + 15 helpers | impossible for now | XL |
| ATK68 / ATK68 L / ATK75 G, L (GTECH) | 1A81:207E / 2083 / 2075, 2082 | unknown | two MCUs, "GTRY52…", Holtek HT32? [guess] | debug probe → impossible | L |
| ATK68 Air (GTECH) | 373B:1005 | unknown | two MCUs | impossible | L |
| Attack Shark K85 (YC rev), X65HE dev 1025 | 3151:502D / 4010 | unknown | YiChip YC3121 / yc500 | impossible | — |
| Attack Shark M36 HE, AK029 | unknown | unknown | unknown (AK029 probably AT32 [guess]) | unknown | ? |
| Sinowealth/BYK 8051 boards | 258A:… | HID ISP | 8051 | impossible (no HE boards found) | — |

---

## What to build into Soul HE (proposed, in order)

1. **Chip fingerprint for stock files (no hardware needed).** Extend the firmware-file check so that any stock image
   it is given reports:
   - the architecture (ARM vector table, a RISC-V `j` at offset 0 with opcode low bits 0x6F, or an HPM boot header);
   - the link base;
   - which known peripheral bases appear as 32-bit literals: AT32/STM32F4/APM32F4 0x40023800 + OTG 0x40040000/0x50000000; APM32E1/STM32F1/CH32 0x40021000 + USBD 0x40005C00 or CH32 USBHS 0x40023400; HPM 0xF0xxxxxx; Sonix 0x40026000/0x4001F000.

   This settles W669 (AT32F405?), Bytech (F4 or E1?), XSYD (CH32V?) and BITYUAN (HPM or H7?) as soon as one stock
   file is on the user's PC. Soul HE's `download-stock` already reaches api-hub-cloud.atk.pro.
2. **Bytech/Geehy target.** After one USBPcap capture of BY_UpgradeTool, add a GEEHY_USB_V2 flasher. If the part is
   APM32F4, it is a Soul V1 variant linked at 0x08010000 with the KB/UUID header and trailer. Soul must answer
   `0x7F AA 55` so the stock updater can always put the board back.
3. **W669 → Soul AT32**, if the fingerprint shows an AT32F405: the AT32 route (ROM DFU BOOT0 pad + key finder) that
   2.10.0 already ships.
4. **CH32V30x HAL** (one port for the XSYD WIN HE PRO/MAX and ATK68 V2): TinyUSB `ch32v307`, xPack RISC-V GCC,
   `wchisp`-style ROM ISP flasher (USB 4348:55E0) for the open-case-once route, plus the XSYD TEA/KB2 flasher for the
   case-free route.
5. **Sonix overlay** (optional): ship selected Soul features as a code-cave overlay on stock SN34F280 firmware,
   following OpenAula-cv, flashed through interface-3 ISP. A full Soul port stays parked.
6. **Park**: BITYUAN (multi-chip), GTECH (two unknown chips), YiChip, Sinowealth 8051, Nuvoton M484.

## Sources

- AULA platforms, Sonix flashing, overlay: https://github.com/cvanelteren/OpenAula (docs/FIRMWARE.md, docs/QMK_SHIM.md, docs/PROTOCOL.md)
- XSYD RISC-V image, Bytech HERO: https://github.com/shizunavn/OpenAula (docs/xsyd_knownstate.md, docs/xsyd-protocol.md, docs/hub-aulacn-protocol.md, docs/re-notes/)
- W669 / Witmod / M484, HERO84, ATK hub facts: https://github.com/PashOK7/HallJoy (docs/protocols/AULA_WIN60HE_STANDARD_PROTOCOL.md, docs/research/REDRAGON_K673_SOFTWARE_STATIC_ANALYSIS_2026-08-10.md, docs/research/IROK_ND75_M484_STATIC_ANALYSIS_2026-08-17.md, docs/research/AULA_HERO84HE_FIRMWARE_2026-08-31.md, docs/research/atk-family-sources/hub-facts.json, docs/SUPPORTED_HARDWARE.md)
- Geehy bootloader, unsigned images: https://github.com/M4vericksm/furycube-m68he-v2-firmware-fix (README.md)
- APM32F407 ROM DFU 314B:0106: https://www.hackster.io/davidlauwei/apm32-uses-opensource-dfu-03384a
- APM32F4 read protection: https://kb.segger.com/Geehy_APM32F4xx
- Sonix ISP IDs: https://github.com/SonixQMK/SonixFlasherC
- ATK68 V2 CH32V claim: https://github.com/rcryan-hniht/atk68v2-mod ; GTECH: https://github.com/bsdrop/atk68 (PROTOCOL.md), https://post.smzdm.com/p/apmld7vw/
- BITYUAN clock and helper chips: https://www.hlplanet.com/atk-edge-75-he-review/ , https://www.bilibili.com/opus/1034894785457946649 , https://www.ithome.com/0/929/417.htm
- WCH HE reference design: https://www.cnblogs.com/wchmcu/p/18517385 ; WCH ISP: https://github.com/ch32-rs/wchisp ; WCH-Link: https://github.com/ch32-rs/wlink ; toolchain: https://github.com/cjacker/opensource-toolchain-ch32v ; PlatformIO: https://github.com/Community-PIO-CH32V/platform-ch32v
- CH32H417 specs (400 MHz): https://www.cnx-software.com/2026/01/03/wch-ch32h417-dual-core-risc-v-mcu-offers-usb-3-0-500mb-s-uhsif-and-fast-ethernet-interfaces/
- HPM5300: https://www.hpmicro.com/en/product-center/microcontroller/hpm5300 ; boot modes: https://doc.hpmicro.com/Public/Uploads/uploadfile/files/20240620/HPM6000BOOTMODEzhinanV10.pdf ; OTP fields: https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__otp__table_8h_source.html ; EXIP/signing: https://hpm-apps.readthedocs.io/en/latest/_downloads/51af743c7528a833b98970a99d84e2ea/HPM_BootROM_OTA%E6%93%8D%E4%BD%9C%E8%AF%B4%E6%98%8E_V2.0.pdf ; ISP tool: https://docs.rs/hpm_isp/0.5.0/hpm_isp/ ; SDK TinyUSB samples: https://hpm-sdk.readthedocs.io/en/latest/samples/tinyusb/index_en.html
- VGN Flash 68 (512 + 2×240 MHz, not ATK): https://m.sohu.com/a/1007999991_122362510/
- BY Tech = Sinowealth 8051: https://github.com/www4lker/Firmware-Backup-for-BY-Tech-Gaming-Keyboard
- Attack Shark M36 HE: https://attackshark.com/products/attack-shark-m36he-one-handed-hall-effect-magnetic-switch-keyboard-5-layer-noise-reducing-8khz-polling-rate-for-pc-mac
- TinyUSB MCU list: local checkout /home/claude/deps/tinyusb/src/tusb_option.h (upstream https://github.com/hathach/tinyusb)

Blocked from here (could not be read): bpcdn.atkgear.com (ATK firmware and hub bundle), hubx.pro (Bytech firmware API).
The YC3121 datasheet links returned empty pages.
