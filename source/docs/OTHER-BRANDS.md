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

Updated again on 2026-12-16 from the round-2 reports in `docs/research/any-keyboard-r2/`
(`melgeek-hpm.md`, `bytech-w669.md`, `steelseries-pulsar-razer.md`, `other-brands.md`,
`update-mode-entry.md`, `universal-finder.md`, plus `madlions.md` and `attackshark-rongyuan.md`,
whose rows are handled separately). A board only gets a row in `app/devices.mjs` when a report
gives its exact USB IDs; boards without one are listed below the table. A maker's whole vendor ID
is never listed when it also covers mice, webcams or motherboards (Logitech, ASUS, Corsair,
MCHOSE, WLMOUSE, SiGma 1C4F): only the exact keyboard products are.

Updated again on 2026-12-19 for Soul HE 2.16.0 from the round-3 reports in `docs/research/any-keyboard-r3/`
(`armids.md`, `hpm.md`, `sonix.md`) and the new docs `CH32V.md`, `WCH-ISP.md`, `HPM.md`, `SPARKLINK.md`,
`NUVOTON.md`, `SONIX.md`, `WOOTING.md`, `BYTECH.md`, `ODD-CHIPS.md`. The rows the round-3 agents proposed
(`app/routes_identified.mjs`, `routes_wch.mjs`, `routes_nuvoton.mjs`, `routes_sonix.mjs`, `routes_oddchips.mjs`)
are now in `app/devices.mjs`; `app/tests/routes_wired_check.mjs` checks that. **Research** in this table
means: a Soul build for the chip exists and is checked on the PC, but the program does not offer it, and
nothing has run on a keyboard.

| Board | USB IDs | Chip / platform | What Soul HE says | Source |
|---|---|---|---|---|
| MadLions MAD68 HE Limited | 373B:105C | Geehy APM32F405 (V1) | Supported (bundled Soul 68 HE) | — |
| Other MadLions V1 boards | 373B:1053-105D | APM32F405 (V1) | Auto-build from the board's own stock file | — |
| **MadLions on the Artery updater beyond the V2**: MAD60 HE RGB (ISO) 1202, MAD68 R 10A7, MAD60 / MAD68 Pro, MAD60 Light 10BB / MAD68 Light 10B8, MAD Light 60 / 68 HE, MAG68, Z60 / Z68, MAD63 HE, FIRE68 / NANO68 / NANO68 Pro Artery revisions | 40 boards in `app/casefree.mjs` `ML2_MODELS` (update IDs = MadLions' own Artery list) | Artery AT32 (MadLions' driver lists them as Artery) | **No case opening** (Soul AT32 through MadLions' updater), only once a stock file is saved and checked as AT32F405 | `CASE-FREE.md`, research `any-keyboard-r2/madlions.md` |
| MadLions MAD60 Light 10BA, MAD68 Light 10B9, MAD Smart | 373B:10BA/10B9/107D/107E | not checked (MadLions' older updater) | Needs a closer look | research `any-keyboard-r2/madlions.md` |
| MadLions FIRE68 / Pro / Ultra / V2, NANO68 / Pro / Plus / Ultra, MAD68 R 106E/10A8, MAD 68 Pro R | 373B:1038-11A1 ("Fire" class, 32 IDs in `app/devices.mjs`) | WCH RISC-V (CH32V30x class [likely]), maker's bootloader at 0 | **Research (Soul CH32V)**: the chip's own loader, case opened once, after the maker's whole-chip stock file is loaded (the loader can't read the chip back); not offered until the chip is confirmed | `CH32V.md`, `WCH-ISP.md` |
| MadLions Titan68 Turbo, MAD68 V2 Dual | 28E9:31FD, 28E9:3265 | Cortex-M on GigaDevice's USB ID (maybe GD32) | Needs a closer look | [nuphy-drunkdeer-others](research/any-keyboard/nuphy-drunkdeer-others.md) |
| ATK68 V2 Pro | 373B:1048 | MadLions controller (DUCKBREAD) | Auto-build | `vxe-atk.md` |
| ATK RS7 RGB | 373B:1044 | DUCKBREAD, 6 rows x 16 | Possible later: the Soul V1 builds are 5-row | `vxe-atk.md` |
| ATK EDGE / RS6 / RS7 V2 / 68 RX / Hex80 | 373B:10xx-13xx | ATK BITYUAN: 480 MHz main chip + 12-15 helper chips | Not possible: Soul can't drive a dozen helper chips | [chip-families](research/any-keyboard/chip-families.md) §5 |
| ATK68 V2 | 373B:105E, 10C2 (update 2029) | ATK ARBITER (reported WCH CH32V305/307) | **Research (Soul CH32V)**, same route as the MadLions Fire boards | `CH32V.md`, `WCH-ISP.md` |
| ATK68 / ATK75 first versions, ATK68 Air | 1A81:207E/2083/2075/2082, 373B:1005 | ATK GTECH (two chips) | Not possible | [chip-families](research/any-keyboard/chip-families.md) §6 |
| RongYuan "RY5088" boards (most Attack Shark HE, MonsGeek, Akko, Ajazz, Epomaker, Gamakay, VKMS, Hator, ...) | 3151:5029/502D/502F/5030, update 502A; 39AB; 38EE, 374A, 379A | Artery AT32F405 | Soul AT32: no case opening (32 models) or recovery mode | `CASE-FREE.md`, `AT32-KEY-FINDER.md` |
| RongYuan boards without Hall sensors: GVSTONE GV8M-8K / GV10M-8K, FF101 (mechanical), KF109 (optical) | 3151:5033, 39AB:9005; the model number tells | Artery AT32F405 or not known | Never: nothing for Soul to read. RongYuan's own registry says they have no magnetic switches | `app/ry_platforms.mjs` |
| Older RongYuan boards; MonsGeek MG75S HE, M1W HE; Akko MOD007B V3 HE; Attack Shark K86 HE (first), X85 Pro; Yunzii RT68 | 3151:4010/4015/4035/5002/502C | YiChip YC3121 / YC3123 (ARM Cortex-M0) | Not possible for now: no public USB documents for the chip | `ODD-CHIPS.md` §1 |
| Newer RongYuan boards: Attack Shark K86 HE (dev 4094), X85, M86, R86 / R96 Ultra, X87 Ultra, AK029 | 3151:5056/504C (the model number tells) | **WCH CH584M marked "RY6602"**; ry6609 most likely a CH585 [guess] | Possible later: RongYuan's updater takes any program with the right chip label (case shut), but Soul needs a CH58x port first; stock file kept first | `ODD-CHIPS.md` §2 |
| **AULA WIN 60/68 HE (standard) / KP-TE153, Redragon K673 HE / K686 HE / K617 HE / K552-M** | 2E3C:C365 | **Artery AT32F405** (confirmed on the WIN 68 HE by an open firmware that runs on it). Witmod W669 board | **No case opening, beta**: Soul AT32 (W669 build) + the key finder through Witmod's update mode 2E3C:2F00 (boot keys S + G + C on the WIN 68 HE); the stock program from the maker's updater is kept first and is the way back (Witmod W669 box). The BOOT-pad recovery mode may not reach the PC on this board | `W669.md`, research `any-keyboard-r3/armids.md` §2.1 |
| **Bytech "BY" (BeiYing) boards**: AULA HERO HE family, FURYCUBE M68HE v2 / M35HE, Royal Kludge RK68 HE, IPI QBZ65 / AURORA65 / RAIN65, GravaStar K98 Pro | 372E:103E, 10A3, 10BF/10C0, 105C; update 314B:03EC | **Geehy APM32F405 class with Geehy's high-speed USB PHY** (not an APM32E103; round 2 read the stock HERO 68 HE image) | Needs a closer look: unsigned images (UUID check only), update mode entered with `7F AA 55` on report 09. Very likely no case opening; the missing piece is one recording of the maker's updater | [bytech-w669](research/any-keyboard-r2/bytech-w669.md) |
| Bytech boards, more IDs: IPI QBZ75 / Aurora 75 / G75 (or the AULA 8K receiver), IPI "+" revisions, IPI Flash75, Royal Kludge RK-C60 / R75 Pro / RK_858 | 372E:106C, 10E0, 10F8/10F9, 1058/1042/1043 | same | same | [bytech-w669](research/any-keyboard-r2/bytech-w669.md), [other-brands](research/any-keyboard-r2/other-brands.md) E |
| AULA WIN 60/68 HE PRO/MAX | 1CA2:1901/1902 | RISC-V "XS105", maybe WCH CH32V30x (not confirmed) | **Research**: a Soul CH32V build for its layout exists; SparkLink's V1 loader commands are now known (SparkLink's own MIT packages), but the chip is not confirmed, so nothing is offered | `CH32V.md`, `SPARKLINK.md` |
| AULA HERO 68 HE PRO/ULTRA | 1CA5:0407/0409 | not known (SparkLink board; round 2's "XS105" had no source) | Needs a closer look | research `any-keyboard-r3/armids.md` |
| **AULA MINI 60 HE PRO** (and Red Square Alumix 68 Yotei on 80A2) | 0C45:80A2/80B2 | Sonix SN34F280 | **No case opening, beta**: Soul features (Quick Stop, Multi-tap) added to AULA's own firmware V1.53 through its update channel; the maker's stock file is kept first and is the way back (Sonix box) | `SONIX.md` |
| **AULA MINI 60 HE MAX** (round 4) | 0C45:80A1 | Sonix SN34F280 | **No case opening, beta**: as the PRO, on AULA's own firmware V1.52 (recipe read from AULA's public updater; checked in an emulator, not on a keyboard yet) | `SONIX.md` |
| AULA MINI 60 HE, F75 HE; AJAZZ AK820/AK980 MAX HE; Epomaker HE80; Fantech ATOM HE68; Langtu BOOM68; Red Square Alumix 104 Yotei | 0C45:8032/80B1/8043/8092/80B5/80AC, 38A6:2729/2742, 30FA:1440 | Sonix SN34F280 | Needs a closer look: update and way back to stock work the same way, case shut; Soul features need one stock file of each. A full Soul firmware is not possible (Hall block and USB not documented) | `SONIX.md` |
| IROK ND75 HE / MU68 / NA87, E-YOOSO HZ-94, AJAZZ AK820 MAX HE **wired 8K** | 0416:7372; Nuvoton ISP 0416:3F00/A316 | Nuvoton M484 (Witmod board) | **Research (Soul M480)**: open the case once (debug probe, only on an unlocked chip); Witmod's updater protocol is not public, so no case-free route yet | `NUVOTON.md` |
| **MelGeek MADE68 Pro** (Air and Real67 most likely the same) | 0416:0110 (Air 0114, Real67 0112) | **HPMicro RISC-V, HPM5300 family best fit** (proven from the MADE68 Pro update file; 0416 is a reused vendor ID, not Nuvoton) | **Research (Soul HPM)**: no case-free route (MelGeek's updater only takes MelGeek's own files); open the case once for the chip's ROM recovery mode (34B7:0005), only if MelGeek did not lock the chip; Soul HE reads the whole chip twice first | `HPM.md` |
| DrunkDeer A75 / A75 Pro / G60 / G65 / G75 | 352D:2382/2383/2384/2386/2391, update 1101 | not known (RongYuan RY72xx class) | Not possible: images are AES-encrypted and go on with RongYuan's update tool (`Ry_Online_Update`) | [update-mode-entry](research/any-keyboard-r2/update-mode-entry.md) §1.7, §2 |
| **DrunkDeer A75 Ultra / A75 Master** | 352D:2387, NXP ROM updater 1FC9:0021 | NXP LPC55 (LPC55S2x class) | Possible later: DrunkDeer ships NXP's `blhost` and its own `DualBankBoot`; plain images; how the board reaches 1FC9:0021 without the case is not confirmed; needs a new LPC55 port | [update-mode-entry](research/any-keyboard-r2/update-mode-entry.md) §1.7 |
| Newer DrunkDeer boards | 19F5:FB3E/FB5E/FB5C/FB63/FB50/FB42/FB7B | not known | Needs a closer look | [nuphy-drunkdeer-others](research/any-keyboard/nuphy-drunkdeer-others.md) |
| **SteelSeries Apex Pro TKL 2023 / Gen 3** (+ Cyber/Steel) | 1038:1628, 1642, 1660, 1662; update 1629, 1643, 1661, 1663 | ST STM32 (part not public; probably STM32L4 class) | Needs a closer look: **maybe through SteelSeries GG's own updater** (plain images, GG can restore). One chip reads the keys; SteelSeries' update protocol checks files with CRC32 only (fwupd's fizz plugin, written for mice and headsets). The keyboard's own update sequence is unconfirmed; needs an STM32 port | [big-brands](research/any-keyboard/big-brands.md), [steelseries-pulsar-razer](research/any-keyboard-r2/steelseries-pulsar-razer.md) §1 |
| SteelSeries Apex Pro (Gen 1, 2024) | 1038:1610, 1640 (update 1641) | two STM32F103 | Needs a closer look (same GG route, untested) | [big-brands](research/any-keyboard/big-brands.md) |
| SteelSeries Apex Pro Mini (wired, 2024) | 1038:161E, 1648 (update 1649) | STM32L412RB | Not possible without losing stock: read-protected, only a debug-probe erase gets in, and GG can't restore the bootloader | [big-brands](research/any-keyboard/big-brands.md) |
| SteelSeries Apex Pro TKL Wireless | 1038:1630/1632/1644/1646 | radio chip + STM32 | Not possible (not known enough; Soul doesn't run on radio chips) | [big-brands](research/any-keyboard/big-brands.md) |
| **Razer Huntsman V3 Pro / TKL / Mini** | 1532:02A6, 02CF, 02A7, 02B0; update 110E | NXP LPC5528 + encrypted analog chip | Not possible yet. **The program never sends Razer keyboards anything** (`FORBIDDEN_COMMANDS` in `app/devices.mjs`, enforced by `app/sendguard.mjs`): the Razer bootloader read command 0x10/0x83 bricked a Huntsman Mini. Round 2: the main image is plain Intel HEX, but the bootloader's checks are unverified and the key-reading chip's firmware is encrypted | [big-brands](research/any-keyboard/big-brands.md), [steelseries-pulsar-razer](research/any-keyboard-r2/steelseries-pulsar-razer.md) §3 |
| Razer Huntsman V2 Analog, Mini Analog, V3 HE Magnetic | 1532:0266, 0282, 02E4, 02EA | not known | Not known (treated as locked) | [big-brands](research/any-keyboard/big-brands.md) |
| Corsair K70 MAX | 1B1C:1BC0 | **NXP LPC55 [likely]** (plain image at 0x10000, USB stack in ROM) | Needs a closer look: signing not known, needs an LPC55 port | [other-brands](research/any-keyboard-r2/other-brands.md) I |
| Corsair K70 PRO TKL, VANGUARD PRO 96 | 1B1C:2B14, 2B0E | ARM, part not known (the Vanguard uses ≥330 KB RAM) | Needs a closer look: plain images, signing not known | [other-brands](research/any-keyboard-r2/other-brands.md) I |
| Logitech G PRO X TKL RAPID, G515 RAPID | 046D:C35B, C363 | Nordic nRF52833 + GTRY52 + a GTRY12 Hall chip per key | Locked: signed and encrypted updates, Nordic chip | [big-brands](research/any-keyboard/big-brands.md), [other-brands](research/any-keyboard-r2/other-brands.md) I |
| ASUS ROG Azoth 96 HE, ROG Falcata | 0B05:1C10/1C12 (update 1C11), 0B05:1C2F/1C31 (update 1C30) | Nordic nRF54H20 + Zephyr | Not possible (Nordic chip; updates most likely signed) | [other-brands](research/any-keyboard-r2/other-brands.md) I |
| Glorious GMMK 3 HE / Pro HE | 342D:E3D7-E3F4, 3794:B300-B33B | YiChip YC3121-L + nRF52820 | Not possible (YiChip) | [big-brands](research/any-keyboard/big-brands.md) |
| ASUS ROG Falchion Ace HFX; HyperX Origins 2 65 | 0B05:1B7E; 03F0:0CC2 | not public | Not known (treated as locked) | [big-brands](research/any-keyboard/big-brands.md) |
| Endgame Gear KB65HE, Cherry Xtrfy MX 8.2 / K5 Pro TMR, Turtle Beach Vulcan II TKL Pro | not found | not public (Cherry uses TMR sensors, not Hall) | Not in the program's list (no USB IDs); not known | [big-brands](research/any-keyboard/big-brands.md) |
| Pulsar PCMK 2 HE | not found | not public | Not in the program's list (no USB ID in any report); research: its updater is a UF2 drag-and-drop drive (`PULSARUF2`), standard UF2 checks only the family ID. The firmware-file check reads `.uf2` files and names their chip family, so one stock `.uf2` settles the chip | [big-brands](research/any-keyboard/big-brands.md), [steelseries-pulsar-razer](research/any-keyboard-r2/steelseries-pulsar-razer.md) §2 |
| **SparkLink XS117 boards**: Everglide AE64 Pro, SU75 Pro (V1 board), WLMOUSE Ying75, Chilkey Slice75 HE | 1CA6:300A, 1CA6:3002, 36A7:F887, 1CA3:0701 | **HPMicro HPM5300 family** (RISC-V; confirmed on the AE64 Pro) | **Beta, case shut (AE64 Pro, SU75 Pro V1)**: Soul HPM through SparkLink's own loader, stock file kept first, the loader's backup brings stock back if Soul does not start; not yet run on a real keyboard. **Research (Ying75, Slice75 HE)**: older file head, loader to be checked | `SPARKLINK.md`, research `any-keyboard-r3/armids.md` |
| Other **SparkLink / XSYD boards**: AULA AG75; GravaStar Mercury V75 / V75 Pro; AJAZZ AK680 MAX; Everglide SU75 / AE68 Max (other IDs); Weikav EG75 HE; IROK NA87 Pro / ND63 / MU68 Pro / Mercury68 / Mars68; IROK MG75 V2; EWEADN; Royal Kludge HE C-series | 38A6:28DE-28F2; 1CA5:2201/2202; 1CA4:0601; 1CA6:3001-300F (others); 1CA6:5A01; 1CA2:0401/0402/0406, 1CA5:0806; 2F81:3007; 1CA6:5E01; 1CA2:1601-161B; update mode 1C4F:EE88 | ARM (RT-Thread) part not known, or not known at all; Royal Kludge maybe RISC-V [guess] | Needs a closer look: one stock file each | research `any-keyboard-r3/armids.md` |
| GravaStar Mercury V75 Lite | 1CA2:2201 | RV32 RISC-V, model not known | Needs a closer look (Soul CH32V or HPM might fit) | [other-brands](research/any-keyboard-r2/other-brands.md) F |
| IPI Flash75 Pro, Everglide SU75 Ultra / SU75 Pro V2 board ("Gemini") | 1CA6:1A08/1A0F/1A10/1A11, 1CA6:3007 | XS125: ARM main chip + helper chips | Not possible for now (several chips) | research `any-keyboard-r3/armids.md` |
| **MCHOSE Ace 68 Turbo 8K** | 3837:3028 (update 3837:3029) | Nations N32H48x (from MCHOSE's own update file) | **Beta, case shut**: Soul N32H HE through MCHOSE's own update mode, ready-made key map | `NATIONS.md` |
| **MCHOSE ARM group**: Mix 87 III, Ace 68 III / Air III / Air 2 / V2 III, Ace 75 8K; Ace 60 | 3837:300D/3003/300A/3024/303C, 41E4:2132 (Ace 68 Air III); 41E4:2101 (update 2102) | **Nations N32H48x class [likely]**; Ace 60 Nations N32G43x [likely] | Needs a closer look: no Nations port yet. M HUB's bootloader checks no signature and stock files are public, so case shut is possible once a port exists | research `any-keyboard-r3/armids.md` |
| Luminkey Magger60 HE | 19F5:FB49 | Nations N32H48x (confirmed by open-magger60) | Needs a port (open firmware already goes on through Luminkey's own updater) | research `any-keyboard-r3/armids.md` |
| MCHOSE WCH RISC-V first versions: Jet 75 I/II, Zero75X, Ace 68 I / Pro / Air II, Ace 60 Pro / X, Mix 87 I | 41E4:2103/2112/2114/2116/2118/211A/211C/2120/2122/2126, 3837:3002 | WCH RISC-V (app at 0x5000) | **Research (Soul CH32V)**, as the MadLions Fire boards | `CH32V.md` |
| MCHOSE Ace 68 GT, Ace 68 Turbo 16K, GT75 | 3837:3007/3026/302D | newer WCH RISC-V, two programs (Turbo 16K: CH32H417 class) | Not possible for now | [other-brands](research/any-keyboard-r2/other-brands.md) G |
| MCHOSE Ace 60 Pro ISO FR, Ace 75 16K, GOD 60, Jet 75 III | 3837:3040/301D/3020/3008 | not known (no image checked) | Needs a closer look | [other-brands](research/any-keyboard-r2/other-brands.md) G |
| FuryCube M30HE (29-key pad); NuPhy Halo65 HE / Field75 HE | 19F5:FB28 (update FF8B); 19F5:6112/6113, FE70/FE71 | WCH RISC-V, CH32V30x class | **Research (Soul CH32V)**: case opened once, whole-chip stock file first (NuPhy's own files start after its bootloader, so they can't be the way back) | `CH32V.md`, `WCH-ISP.md` |
| Dareu COOL 68 | 372E:1083 | Geehy APM32F4 class (Bytech board) | Needs a closer look (as the other Bytech boards) | `BYTECH.md` |
| Dareu EK60 HE / COOL 60 | 260D:0117-0229 (8 IDs) | ARM, part not known | Needs a closer look | research `any-keyboard-r3/armids.md` |
| Keychron Q0-Q6, Q12, K2-K10 HE; Lemokey L1, P1-P3 HE | 3434:0B00-0BC1, 0E20-0EA1; 362D:0510-0630 | ST STM32F401, ROM DFU 0483:DF11 | No case opening, beta (Keychron / Lemokey box) | `KEYCHRON.md` |
| NuPhy Air75 HE | 19F5:6120 (update 6F10) | Artery AT32F405 | No case opening, beta (NuPhy box) | `CHANGES-2.14.md` |
| Wooting 80HE, **60HE+** | 31E3:1400-1402 (update 140F), 31E3:1320-1322 (update 132F) | GD32F425, GD32F303 | No case opening, beta (Wooting card); the 60HE+ is new in 2.16.0. 60HE v2 / 80HE+ (signed updates) and the ARM 60HE / Two HE (chip a guess) are not offered | `WOOTING.md` |

### Round 2: boards with no USB ID (not in the program's list)

| Board | What the reports say | Source |
|---|---|---|
| Redragon K709PLB (and the OEM "M68Pro", "FR_7446", "KB901", "KG18+") | Bytech board on 372E, product ID not published; same verdict as the other Bytech rows | [bytech-w669](research/any-keyboard-r2/bytech-w669.md) |
| Akko TAC75 HE (BY revision) | Bytech board on **38EE:0016**, Akko's (RongYuan-shared) vendor ID. On the list with that exact ID, as a Bytech board | [bytech-w669](research/any-keyboard-r2/bytech-w669.md) |
| MelGeek MADE68 Ultra / V2, Cyber01, MADE90 / 84 | HPMicro most likely, like the MADE68 Pro; exact IDs not public | [melgeek-hpm](research/any-keyboard-r2/melgeek-hpm.md) |
| Meletrix Zoom65 V3 HE, BOOG75 / Zoom75 HE | GTECH "KG…_MCU1" two-chip family [likely], like the first ATK68: not possible | [other-brands](research/any-keyboard-r2/other-brands.md) J |
| IROK MG75 Pro | ARM Cortex-M on SparkLink V1 / JingTai (image base 0x08040000); IDs only as "1CA5/1C4F family". (The MG75 V2 is now listed: 2F81:3007, round 3) | [other-brands](research/any-keyboard-r2/other-brands.md) F |
| Pwnage Zenblade 65 / V2 | VIA/QMK-like protocol; V1 3662:1001 (boot 1002), V2 runtime 3662:1002 clashes with V1's update ID, so not listed | [other-brands](research/any-keyboard-r2/other-brands.md) I |
| Corsair MAKR 75, Sony INZONE KBD-H75, Turtle Beach Vulcan II TKL Pro, HyperX Origins 2 Pro 65, Endgame Gear KB65HE | chip or ID not public | [other-brands](research/any-keyboard-r2/other-brands.md) I |
| IQUNIX, Lamzu, Varmilo, Arbiter Polar, Wobkey, Higround, Machenike, Darmoshark, Durgod, Endgame Gear, most Dareu and Luminkey models | no chip identity in public sources (round 3 checked again: still none; one stock file or chip photo each). The Luminkey Magger60 HE and Dareu COOL 68 / EK60 HE are now listed | [other-brands](research/any-keyboard-r2/other-brands.md) K |
| Ducky One X, Rapoo magnetic line | inductive, not Hall: Soul's sensing doesn't apply | [other-brands](research/any-keyboard-r2/other-brands.md) L |

RongYuan-made boards on other brands' IDs (Hator 379A, Cherry Xtrfy 046A, MSI 0DB0, VGN 391D,
Lenovo Legion K98) and the MadLions / ATK IDs from round 2 are handled in the RongYuan and
MadLions catalogue work, not here.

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

> [!note] Settled in round 2 (`melgeek-hpm.md`): HPMicro RISC-V, not Nuvoton. The note below is kept for the record.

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
  fit (an APM32F405-class chip with Geehy's high-speed USB, close to the
  MadLions V1 chip; plain firmware file, app at 0x08010000), but the update
  tool's protocol and the wiring are unknown: one USB capture of an update and
  the stock file would settle it.
- **MelGeek.** An HPMicro RISC-V chip (round 2). Round 3 built Soul HPM for it
  (research, not offered): with no case-free route, the case is opened once
  for the chip's ROM recovery mode, and only an unlocked chip is accepted.
- **ATK.** Only the DUCKBREAD boards use the MadLions controller; the newer
  BITYUAN boards use a different, much faster chip.

## No case opening (Soul HE 2.11.0)

MadLions V2 boards and the 32 RongYuan models whose stock firmware is on
RongYuan's server now get Soul AT32 through the maker's own updater, with no
case opening: see `CASE-FREE.md`. Other RongYuan models keep the
recovery-mode route (BOOT pad), because there is no way back to stock
through the updater for them.

Also found while researching (not built): the Wooting 80HE has a proven
case-free route (openwoot through Wooting's own bootloader), and so does the
NuPhy Air75 HE. Keychron HE boards have a reset button under the spacebar
keycap that starts the chip's own recovery mode without opening the case.

## Round 3 (Soul HE 2.16.0)

New chip ports, all research and none offered: Soul CH32V (WCH CH32V30x, `CH32V.md`), Soul HPM (HPMicro
HPM5300, `HPM.md`), Soul M480 (Nuvoton M484, `NUVOTON.md`). New beta installs with the case shut: Wooting 60HE+
(`WOOTING.md`) and Soul features on the AULA MINI 60 HE PRO V1.53 (`SONIX.md`). What changed in the list and
why: `CHANGES-2.16.md`.

Round 5: the big-brand boards (SteelSeries, Corsair, Logitech, Razer, ASUS, HyperX, Cooler Master, Endgame Gear,
Glorious, Cherry, Turtle Beach, Roccat, Lemokey, Ducky, Varmilo, Leopold, Akko BY) are checked again in
`MAINSTREAM.md`: none has a chip Soul builds for plus a way in that can be undone, so none is offered. It corrects
some rows above (SteelSeries update-mode IDs and chips, the Akko TAC75 HE BY on 38EE:0016 is a Bytech board).
