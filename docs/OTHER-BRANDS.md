# Other brands' Hall effect keyboards

Research done on 2026-12-15 from public sources only: open-source projects,
vendor web drivers as others archived them, and reviews. Nothing was run on
any keyboard. The full notes, with every source link, are in `docs/research/`
(`vxe-atk.md`, `attackshark.md`, `aula.md`, `others.md`). The program's list
is `app/devices.mjs` (`KEYBOARDS` for MadLions' USB vendor ID, `OTHER_BOARDS`
for the rest); `app/tests/brands_check.mjs` and `app/tests/brands_ui.cjs`
check it.

> **Soul HE 2.10.0:** Artery AT32F405 boards (RongYuan and MadLions V2) now
> take Soul AT32 through the chip's own recovery mode, with the key finder
> learning the wiring. See `AT32-KEY-FINDER.md`. Not yet run on a real board.

## What the program does with each

Updated 2026-12-16 from the "any keyboard" research (`docs/research/any-keyboard/`:
`big-brands.md`, `chip-families.md`, `melgeek.md`, `nuphy-drunkdeer-others.md`,
`universal-route.md`; the Wooting, NuPhy and Keychron rows have their own reports
there). Each row's reason is the one the program shows on the keyboard's card.

| Board | USB IDs | Chip / platform | What Soul HE says | Source |
|---|---|---|---|---|
| MadLions MAD68 HE Limited | 373B:105C | Geehy APM32F405 (V1) | Supported (bundled Soul 68 HE) | — |
| Other MadLions V1 boards | 373B:1053-105D | APM32F405 (V1) | Auto-build from the board's own stock file | — |
| **MadLions on the Artery updater beyond the V2**: MAD60 HE RGB (ISO) 1202, MAD68 R 10A7, MAD60 / MAD68 Pro, MAD60 Light 10BB / MAD68 Light 10B8, MAD Light 60 / 68 HE, MAG68, Z60 / Z68, MAD63 HE, FIRE68 / NANO68 / NANO68 Pro Artery revisions | 40 boards in `app/casefree.mjs` `ML2_MODELS` (update IDs = MadLions' own Artery list) | Artery AT32 (MadLions' driver lists them as Artery) | **No case opening** (Soul AT32 through MadLions' updater), only once a stock file is saved and checked as AT32F405 | `CASE-FREE.md`, research `any-keyboard-r2/madlions.md` |
| MadLions MAD60 Light 10BA, MAD68 Light 10B9, MAD Smart | 373B:10BA/10B9/107D/107E | not checked (MadLions' older updater) | Needs a closer look | research `any-keyboard-r2/madlions.md` |
| MadLions FIRE68 / Pro / Ultra / V2, NANO68 / Pro / Plus / Ultra, MAD68 R 106E/10A8, MAD 68 Pro R | 373B:1038-11A1 ("Fire" class, 32 IDs in `app/devices.mjs`) | WCH RISC-V | Possible later: needs a new chip port | research `any-keyboard-r2/madlions.md` |
| MadLions Titan68 Turbo, MAD68 V2 Dual | 28E9:31FD, 28E9:3265 | Cortex-M on GigaDevice's USB ID (maybe GD32) | Needs a closer look | [nuphy-drunkdeer-others](research/any-keyboard/nuphy-drunkdeer-others.md) |
| ATK68 V2 Pro | 373B:1048 | MadLions controller (DUCKBREAD) | Auto-build | `vxe-atk.md` |
| ATK RS7 RGB | 373B:1044 | DUCKBREAD, 6 rows x 16 | Possible later: the Soul V1 builds are 5-row | `vxe-atk.md` |
| ATK EDGE / RS6 / RS7 V2 / 68 RX / Hex80 | 373B:10xx-13xx | ATK BITYUAN: 480 MHz main chip + 12-15 helper chips | Not possible: Soul can't drive a dozen helper chips | [chip-families](research/any-keyboard/chip-families.md) §5 |
| ATK68 V2 | 373B:105E, 10C2 (update 2029) | ATK ARBITER (reported WCH CH32V305/307) | Possible later (a WCH CH32V30x port would cover it) | [chip-families](research/any-keyboard/chip-families.md) §4 |
| ATK68 / ATK75 first versions, ATK68 Air | 1A81:207E/2083/2075/2082, 373B:1005 | ATK GTECH (two chips) | Not possible | [chip-families](research/any-keyboard/chip-families.md) §6 |
| RongYuan "RY5088" boards (most Attack Shark HE, MonsGeek, Akko, Ajazz, Epomaker, Gamakay, VKMS, Hator, ...) | 3151:5029/502D/502F/5030, update 502A; 39AB; 38EE, 374A, 379A | Artery AT32F405 | Soul AT32: no case opening (34 models) or recovery mode | `CASE-FREE.md`, `AT32-KEY-FINDER.md` |
| Older RongYuan boards; MonsGeek MG75S HE, M1W HE; Akko MOD007B V3 HE | 3151:4010/4035/502C | YiChip YC3121 | Not possible: no open tools or code for YiChip | [chip-families](research/any-keyboard/chip-families.md) §9 |
| **AULA WIN 60/68 HE (standard), Redragon K673 HE / K686 HE / K617 HE / K552-M** | 2E3C:C365 | **Probably Artery AT32** (2E3C is Artery's USB ID; 256 KiB image at 0x0801xxxx) | **Recovery mode (open the case once)**: Soul AT32 + the key finder; if no recovery card shows up, it isn't that chip | [chip-families](research/any-keyboard/chip-families.md) §7 |
| AULA HERO HE family, FURYCUBE M68HE v2, Royal Kludge RK68 HE, IPI / GravaStar K98 Pro | 372E:103E, 10A3, 10BF/10C0, 105C; update 314B:03EC | Geehy APM32 (Bytech board, part not known: APM32F4 or E103) | Needs a closer look: the updater checks no signature (UUID tags only), but its protocol and the chip part are not known | [chip-families](research/any-keyboard/chip-families.md) §1 |
| AULA WIN 60/68 HE PRO/MAX | 1CA2:1901/1902 | RISC-V "XS105", most likely WCH CH32V30x | Possible later: needs a WCH CH32V30x port | [chip-families](research/any-keyboard/chip-families.md) §3 |
| AULA HERO 68 HE PRO/ULTRA, AG75 | 1CA5:0407/0409, 38A6:28DE-28F2 | not known | Needs a closer look | [chip-families](research/any-keyboard/chip-families.md) |
| AULA MINI 60 HE, F75 HE; AJAZZ AK820/AK980 MAX HE; Epomaker HE80 | 0C45:80A2/80B2/8032/80A1/80B1/8043/8092, 38A6:2729/2742 | Sonix SN34F280 | Not possible: too little memory, no USB code Soul could use, Hall block undocumented | [chip-families](research/any-keyboard/chip-families.md) §2 |
| IROK ND75 HE | 0416:7372 | Nuvoton M484 (Witmod) | Not possible yet: no Nuvoton port | [chip-families](research/any-keyboard/chip-families.md) §8 |
| **MelGeek MADE68 Pro / Air, Real67** (and the rest of the HE line) | 0416:0110, 0114, 0112 | Not known (the USB ID is Nuvoton's; see the warning below) | Not possible: encrypted updates, chip unknown | [melgeek](research/any-keyboard/melgeek.md) |
| DrunkDeer A75 / A75 Pro / G60 / G65 / G75 | 352D:2382/2383/2384/2386/2391, update 1101 | not known | Not possible: encrypted updates | [nuphy-drunkdeer-others](research/any-keyboard/nuphy-drunkdeer-others.md) |
| **DrunkDeer A75 Ultra / A75 Master** | 352D:2387, NXP ROM updater 1FC9:0021 | NXP LPC55 (LPC55S2x class) | Possible later: plain images through the chip's own updater, needs a new LPC55 port | [nuphy-drunkdeer-others](research/any-keyboard/nuphy-drunkdeer-others.md) |
| Newer DrunkDeer boards | 19F5:FB3E/FB5E/FB5C/FB63/FB50/FB42/FB7B | not known | Needs a closer look | [nuphy-drunkdeer-others](research/any-keyboard/nuphy-drunkdeer-others.md) |
| **SteelSeries Apex Pro TKL 2023 / Gen 3** (+ Cyber/Steel) | 1038:1628, 1642, 1660, 1662; update 1629, 1643, 1661, 1663 | ST STM32 (part not public) | Needs a closer look: **maybe through SteelSeries GG's own updater** (plain images, GG can restore); untested, and needs an STM32 port | [big-brands](research/any-keyboard/big-brands.md) |
| SteelSeries Apex Pro (Gen 1, 2024) | 1038:1610, 1640 (update 1641) | two STM32F103 | Needs a closer look (same GG route, untested) | [big-brands](research/any-keyboard/big-brands.md) |
| SteelSeries Apex Pro Mini (wired, 2024) | 1038:161E, 1648 (update 1649) | STM32L412RB | Not possible without losing stock: read-protected, only a debug-probe erase gets in, and GG can't restore the bootloader | [big-brands](research/any-keyboard/big-brands.md) |
| SteelSeries Apex Pro TKL Wireless | 1038:1630/1632/1644/1646 | radio chip + STM32 | Not possible (not known enough; Soul doesn't run on radio chips) | [big-brands](research/any-keyboard/big-brands.md) |
| **Razer Huntsman V3 Pro / TKL / Mini** | 1532:02A6, 02CF, 02A7, 02B0; update 110E | NXP LPC5528 + encrypted analog chip | Not possible yet. **The program never sends Razer keyboards anything** (`FORBIDDEN_COMMANDS` in `app/devices.mjs`, enforced by `app/sendguard.mjs`): the Razer bootloader read command 0x10/0x83 bricked a Huntsman Mini | [big-brands](research/any-keyboard/big-brands.md) |
| Razer Huntsman V2 Analog, Mini Analog, V3 HE Magnetic | 1532:0266, 0282, 02E4, 02EA | not known | Not known (treated as locked) | [big-brands](research/any-keyboard/big-brands.md) |
| Corsair K70 MAX | 1B1C:1BC0 | not public | Not known (treated as locked) | [big-brands](research/any-keyboard/big-brands.md) |
| Logitech G PRO X TKL RAPID, G515 RAPID | 046D:C35B, C363 | not public | Locked: signed updates | [big-brands](research/any-keyboard/big-brands.md) |
| Glorious GMMK 3 HE / Pro HE | 342D:E3D7-E3F4, 3794:B300-B33B | YiChip YC3121-L + nRF52820 | Not possible (YiChip) | [big-brands](research/any-keyboard/big-brands.md) |
| ASUS ROG Falchion Ace HFX; HyperX Origins 2 65 | 0B05:1B7E; 03F0:0CC2 | not public | Not known (treated as locked) | [big-brands](research/any-keyboard/big-brands.md) |
| Endgame Gear KB65HE, Cherry Xtrfy MX 8.2 / K5 Pro TMR, Turtle Beach Vulcan II TKL Pro | not found | not public (Cherry uses TMR sensors, not Hall) | Not in the program's list (no USB IDs); not known | [big-brands](research/any-keyboard/big-brands.md) |
| Pulsar PCMK 2 HE | not found | not public | Not in the program's list yet; research: its updater is a UF2 drive (`PULSARUF2`), the best unknown. The firmware-file check reads `.uf2` files and names their chip family | [big-brands](research/any-keyboard/big-brands.md) |
| Keychron Q0-Q6, Q12, K2-K10 HE; Lemokey L1, P1-P3 HE | 3434:0B00-0BC1, 0E20-0EA1; 362D:0510-0630 | ST STM32F401, ROM DFU 0483:DF11 | Listed, possible later (safest next brand) | [keychron](research/any-keyboard/keychron.md) |
| NuPhy Air75 HE | 19F5:6120 (update 6F10) | see the NuPhy report | Listed, needs a closer look | [nuphy-drunkdeer-others](research/any-keyboard/nuphy-drunkdeer-others.md) |
| Wooting | 31E3:* | GD32 | Listed as not possible | [wooting](research/any-keyboard/wooting.md) |

Main public sources behind these rows (full lists at the end of each report):
Razer: [qmk-razer](https://github.com/Almo7aya/qmk-razer) (bootloader protocol, the 0x10/0x83 brick, V3 Pro Mini
notes), [openrazer](https://github.com/openrazer/openrazer); SteelSeries:
[steelseriesgg-rs](https://github.com/Ven0m0/steelseriesgg-rs) (GG images, update PIDs),
[Zephyr Apex Pro Mini](https://docs.zephyrproject.org/latest/boards/steelseries/apex_pro_mini/doc/index.html) (RDP 1),
[Apex Pro Mini WL ZMK](https://github.com/Ripthulhu/steelseries-apex-pro-mini-wl-zmk); Logitech:
[fwupd logitech-hidpp](https://fwupd.github.io/libfwupdplugin/logitech-hidpp-README.html) (signed DFU); Glorious:
[TechPowerUp GMMK 3 Pro HE](https://techpowerup.com/review/glorious-gmmk-3-pro-he-wireless-keyboard/4.html) (YC3121);
Pulsar: [Pulsar firmware update](https://support.pulsar.gg/support/solutions/articles/67000739353-how-to-update-the-firmware-) (UF2);
AULA / Bytech / Sonix / XSYD: [cvanelteren/OpenAula](https://github.com/cvanelteren/OpenAula),
[shizunavn/OpenAula](https://github.com/shizunavn/OpenAula), [HallJoy](https://github.com/PashOK7/HallJoy),
[furycube-m68he-v2-firmware-fix](https://github.com/M4vericksm/furycube-m68he-v2-firmware-fix) (unsigned Bytech updater);
WCH: [wchisp](https://github.com/ch32-rs/wchisp), [wlink](https://github.com/ch32-rs/wlink); MelGeek:
[HallJoy MELGEEK notes](https://github.com/PashOK7/HallJoy), [MelGeek Hive guide](https://www.melgeek.com/pages/hive-driver-guide);
chip identification: [OpenOCD artery.c](https://openocd.org/doc/doxygen/html/artery_8c_source.html),
[SEGGER APM32F4](https://kb.segger.com/Geehy_APM32F4xx), [SEGGER GD32](https://kb.segger.com/GigaDevice_GD32).

> [!warning] Contradiction (MelGeek chip)
> `melgeek.md` guesses a Nuvoton Cortex-M part from the USB ID 0416 and calls the whole `.mg` payload encrypted.
> The chip fingerprint (`app/chipid.mjs`) run on `DRIVER_MADE68PRO_FW_1.8.4` (2026-12-16) finds the first ~64 KB
> after the 0x450-byte header random (encrypted), but the second half readable: it is **RISC-V code** (528 compressed
> `ret` instructions, no ARM `bx lr`) whose constants fall in **HPMicro's peripheral range** (0xF0xx_xxxx-0xF4xx_xxxx),
> and it holds a USB device descriptor for 0416:0110. The header is XOR 0x44 ("MADE68PRO", "1.8.4", "1.0.1"). So
> the MADE68 Pro is more likely an HPMicro HPM-class RISC-V chip on Nuvoton's USB ID. Not confirmed: the HPM address
> map in the fingerprinter is itself a guess, and part of the file could belong to a helper chip. The verdict is the
> same either way (Soul is ARM-only; updates are encrypted).

The Windows program only asks for access to these vendor IDs, lists only the
products above (so a maker's mice or webcams stay out), and sends nothing to
any keyboard that isn't MadLions or ATK until a button is pressed. Razer
keyboards get nothing at all: every HID report the page sends goes through
`app/sendguard.mjs`, which refuses the commands in `FORBIDDEN_COMMANDS`.

## Chip fingerprint for any maker's file (`app/chipid.mjs`)

Check a firmware file now also says what kind of chip a file was made for,
for any maker. It reads the file only; nothing is installed because of it.

- **Containers it unwraps:** UF2 (and its family ID), DfuSe, Intel HEX, ELF, the
  MadLions/ATK updater header, RongYuan `AT32F405 8KMKB`, the Bytech layout, the
  SteelSeries Gen 1 container; in anything else (an updater `.exe`, an unknown
  blob) it looks for an embedded Cortex-M vector table.
- **Architecture:** ARM Cortex-M (vector table; M0 class vs M3/M4, FPU use),
  RP2040 (boot2 CRC), RISC-V (a jump at 0, WCH no-op table, HPM boot tag, or
  `ret` density), 8051 (LJMP at 0), or encrypted (4 KB blocks near 8 bits/byte).
- **Link address** and so the maker's bootloader size (MadLions V1 128 KB, V2
  64 KB, RongYuan 20.5 KB, NuPhy 20 KB, DrunkDeer A75 Ultra 64 KB).
- **Chip family** by counting peripheral addresses in literal pools, MOVW/MOVT
  pairs (ARM) and LUI/ADDI pairs (RISC-V) against the maps in
  `universal-route.md` 1.3: STM32F1, STM32F4, STM32F0/L4, Nuvoton (new and old),
  Sonix, RP2040, nRF52, NXP LPC55, WCH CH32V, GD32VF103, HPMicro.
- **AT32F405 vs STM32F4:** they share the F4 addresses. A second signal decides:
  the chip ID read at 0x1FFFF7E0 or Artery's user-data register means Artery;
  the ST ID at 0x1FFF7A10 or ST's option keys means ST/APM32/GD32. With neither,
  it says "STM32F4-like or AT32F405, needs a second signal".
- **Vendor hints:** SDK names (`crm_`, `rcm_`, `rcu_`, HAL, MCUXpresso, ...),
  UTF-16 USB strings, and USB device descriptors built into the program (a chip
  maker's VID such as 2E3C or 28E9 names the maker).

Checked on: the MadLions MAD68 HE Limited stock (STM32F4-style, ST-style ID
addresses, at 0x08020000: fits the APM32F405), the bundled Soul builds (APM32
and three AT32 layouts), NuPhy Air60 HE (AT32 at 0x08005000), NuPhy Halo65 HE
(WCH CH32V), DrunkDeer A75 Ultra (NXP LPC55 at 0x10000), DrunkDeer `.enc`
(encrypted). Tests: `app/tests/chipid_check.mjs`.

## Why most of them can't take Soul today

- **RongYuan (Attack Shark and about 60 brands).** Same chip as MadLions V2 and
  the update protocol is documented (dot-agi/ry5088-flasher, MIT) and unsigned,
  but: entering update mode erases the program; the bootloader is only reached
  from the running firmware, so a build that boots without USB needs the case
  opened (BOOT0 pad, Artery ROM DFU 2E3C:DF11); stock images are public for
  only three Attack Shark models; models share USB IDs (the real model is a
  dev_id read with vendor command 0x8F); HE and TMR versions are wired
  differently. Needs: a libhmk AT32F405 target linked at 0x08005200 with the
  512-byte "AT32F405 8KMKB" header, settings kept clear of 0x08028000 and the
  calibration page at 0x08032000, a RongYuan flasher in the app, and one board
  on the desk with a stock dump taken first.
- **Keychron / Lemokey HE.** Safest: the update mode is in the chip's ROM and
  Keychron publishes full GPL QMK source with pins. Needs an STM32F401 port of
  libhmk (full-speed USB, 1000 Hz) and a DFU path (WebUSB) in the program.
- **AULA.** Five different platforms. The Bytech/Geehy HERO boards are the best
  fit (Geehy chip, plain firmware file, app at 0x08010000), but the update
  tool's protocol and the wiring are unknown: one USB capture of an update and
  the stock file would settle it.
- **ATK.** Only the DUCKBREAD boards use the MadLions controller; the newer
  BITYUAN boards use a different, much faster chip.

## No case opening (Soul HE 2.11.0)

MadLions V2 boards and the 34 RongYuan models whose stock firmware is on
RongYuan's server now get Soul AT32 through the maker's own updater, with no
case opening: see `CASE-FREE.md`. Other RongYuan models keep the
recovery-mode route (BOOT pad), because there is no way back to stock
through the updater for them.

Also found while researching (not built): the Wooting 80HE has a proven
case-free route (openwoot through Wooting's own bootloader), and so does the
NuPhy Air75 HE. Keychron HE boards have a reset button under the spacebar
keycap that starts the chip's own recovery mode without opening the case.
