# Round 5: big-brand Hall effect / magnetic / TMR keyboards (r5-mainstream, 2026-12-22)

Agent r5-mainstream. Public sources only. Nothing was run on any keyboard, no vendor program was run, nobody was
contacted, and nothing was ever sent to a Razer board (desk research only for Razer). `[guess]` marks inference,
`[likely]` strong indirect evidence. This extends and corrects round 1 `big-brands.md`, round 2
`steelseries-pulsar-razer.md` + `other-brands.md` section I, and `source/docs/OTHER-BRANDS.md`; it does not repeat them.

## Bottom line

**No big-brand board gets a new install route this round.** For a route the brief needs a chip Soul already
builds for (AT32F405, STM32F401/F405/F446, APM32F405, GD32F30x/F4xx, CH32V30x, CH58x, HPM5300, M480, N32G/N32H)
AND an unsigned way in with a way back. Every big-brand board fails at least one:

- **SteelSeries**: STM32L412 (TKL 2023 / Gen 3, Mini) or 2x STM32F103 (Gen 1, Gen 3 full size): no Soul port.
  The ROM route on the L412 boards is blocked by factory read protection (erase-only, kills SteelSeries'
  bootloader, GG can't restore it). The GG updater route (CRC32 only) is the one hope but has never been recorded.
- **Corsair**: LPC55 (K70 MAX, likely), unknown ARM + probably a second key chip (K70 PRO TKL), unknown big ARM
  (VANGUARD PRO 96: could be GD32F470 / AT32F437, which would be close to Soul, but the image could not be fetched).
- **Logitech, ASUS Azoth 96 HE / Falcata, SteelSeries wireless**: Nordic radio SoCs; Logitech updates are signed
  and encrypted.
- **Razer**: LPC55 + encrypted analog chip; program sends Razer nothing (unchanged).
- **Glorious**: YiChip. **Cherry Xtrfy TMR**: already covered (RongYuan AT32F405, open case once).
  **Lemokey L1/P1/P2/P3 HE**: already covered (STM32F401 ROM DFU, case-free beta).
- **Endgame Gear, HyperX Origins 2 Pro 65, Turtle Beach Vulcan II TKL Pro, ASUS Falchion Ace HFX / Ace 75 HE,
  Ducky OK HE, Varmilo HE, Corsair MAKR 75**: chip not public, most have no public USB ID.
- **Not Hall**: Ducky One X (inductive), ASUS Falchion RX Low Profile (optical), ASUS Azoth Extreme, Cooler Master
  MK770 / CK721, HyperX Alloy Rise (mechanical), Roccat (no Hall board; Isku+ Force FX has 6 pressure keys),
  Cooler Master MK850 (8 Aimpad keys). Leopold: no Hall board found.

What changed in the program (catalogue only, no install offered): correct chips, the **missing SteelSeries
update-mode IDs**, three missing SteelSeries boards, Logitech PRO X2 RAPID and the RAPID update mode, sharper
Corsair rows, and **Akko TAC75 HE (BY) on 38EE:0016 is now listed as the Bytech board it is** (before, the 38EE
catch-all row called it RongYuan and pointed at the Artery recovery route).

## Per-model table

Verdict scale: case-free / open case once / no (= "no route yet"; the owed column says what would change it).

| Model | USB IDs (normal / update) | MCU | Update path | Signed / encrypted | ROM bootloader | Verdict | Owed |
|---|---|---|---|---|---|---|---|
| SteelSeries Apex Pro TKL (2023) | 1038:1628 / 1629 | **STM32L412 [likely]**: GG image base 0x08009000, SP 0x2000A000 (40 KB RAM), app to 0x08020000 (128 KB flash), settings page erased in 2 KB pages, same image family and dispatcher shape as the Apex Pro Mini (confirmed L412RB) | GG `SSFWFIZZ` (pid, boot pid = pid+1, fs id 1, fs file 2); app has a "... Recovery" USB string | image plaintext; fizz protocol CRC32 only (fwupd `UNSIGNED_PAYLOAD`); bootloader check never recorded | L412 has USB DFU in system memory, but the Mini ships RDP1 + PCROP + WRP: ROM only offers mass erase, which also wipes SteelSeries' bootloader (GG has only the app) | **no** | one USB capture of a GG update on 1628→1629; STM32L4 chip layer; confirm RDP on a TKL |
| SteelSeries Apex Pro TKL Gen 3 (= "TKL 2024") | 1642 / 1643 | as TKL 2023 (identical dispatcher, 1.19.7) | as above | as above | as above | **no** | as above |
| SteelSeries Apex Pro TKL Gen 3 Cyber / Steel | 1660 / 1661, 1662 / 1663 | as above (1.20.00) | as above | as above | as above | **no** | as above |
| SteelSeries Apex Pro (Gen 1) | 1610 / 1611 | **2x STM32F103** (VC 512 KB + RC 256 KB; TechPowerUp teardown) | GG, 1 MB `a5 a5 01 00` container (keyboard-app at 0x0800A000 + lighting-app) | plaintext, CRC trailer; signature none found | F103 system bootloader is **USART only** (no USB DFU): BOOT0 + serial adapter = probe-class | **no** | GG update capture; STM32F1 port (gd32f30x layer is close: same USB FS block, different clock/flash wait states) |
| SteelSeries Apex Pro TKL (first) | 1614 / 1615 (new row) | 2x STM32F103 [likely] (same 4.16.8 family) | as Gen 1 | as Gen 1 | as Gen 1 | **no** | as Gen 1 |
| SteelSeries Apex Pro Gen 3 (full size) | 1640 / 1641 | Gen 1 platform: runs 4.16.8 container firmware (HallJoy family review; OpenRGB `APEX_PRO3`) → 2x STM32F103 [likely] | as Gen 1 | as Gen 1 | as Gen 1 | **no** | as Gen 1 |
| SteelSeries Apex Pro Mini / Mini Gen 3 | 161E / 161F, 1648 / 1649 | STM32L412RB (Zephyr board doc) | GG | plaintext app | RDP1 + PCROP + WRP from factory, SWD only, erase loses SteelSeries bootloader | **no** | - |
| SteelSeries Apex Pro Mini Wireless | 1624 (dongle), 1626 / 1625, 1627 (new rows) | nRF52833 + STM32G0 scanner | GG (Nordic + STM + dongle images) | CRC trailer | nRF APPROTECT on, STM32G0 RDP1; ZMK via SWD only, no restore | **no** | - |
| SteelSeries Apex Pro TKL Wireless 2023 / Gen 3 | 1630/1632, 1644/1646 / +1 (update rows new) | Nordic + STM [likely] (GG ships `-nordic-` + `-stm-` images) | GG | - | - | **no** | - |
| Corsair K70 MAX | 1B1C:1BC0 | **NXP LPC55 class [likely]**: `Aldaris_App_v1.17.96.bin` at 0x10000 (64 KB loader below), SP 0x20030000 (192 KB contiguous SRAM, LPC55 layout), USB code called in on-chip ROM through 0x13001100 | iCUE / Corsair web updater (Bragi) | image plaintext; Corsair check unknown | LPC55 ROM ISP (ISP pin, USB HID 1FC9:0021) exists but CMPA/CFPA can disable it | **no** | chip photo; USB capture of a Corsair update; LPC55 port (none in libhmk/QMK) |
| Corsair K70 PRO TKL | 1B1C:2B14 | ARM Thumb, model unknown; key samples arrive through a receive parser (14-bit samples stored per key, HallJoy) → **second key-reading chip [likely]** | Bragi | plain "Marshall" images | unknown | **no** | chip photos |
| Corsair VANGUARD PRO 96 | 1B1C:2B0E | ARM, image 1,905,760 B at 0x08020000 (≥2 MB flash, 128 KB loader below), sensor table at 0x20051EA0 (≥330 KB SRAM): STM32H5 / U5 / F7 / F469, **GD32F470 or AT32F437** class | Web Hub / iCUE (Bragi 1.5) | plain image; check unknown | unknown | **no** | one look at the image's MMIO (RCC/RCU, USB base) names it; if GD32F4 / AT32F43x, Soul's layers are close; then a capture of Corsair's update |
| Corsair MAKR 75 / MAKR PRO 75 | not public | unknown | Web Hub | - | - | **no** | USB ID, image |
| Logitech G PRO X TKL RAPID / G515 RAPID / PRO X2 RAPID | 046D:C35B / C363 / C364; update **046D:ABDB** | nRF52833 + GTRY52 + GTRY12 per key | G HUB DFU (`U170_D0` wrapper) | DFU body entropy ~8 bits/byte (encrypted); HID++ 0x00C2 signed DFU | Nordic APPROTECT [guess] | **no** | - |
| Razer Huntsman V3 Pro / TKL / Mini / 8KHz | 1532:02A6, 02CF, 02A7, 02B0 / 110E | LPC5528 + encrypted RY7203-class analog chip | Razer updater (plain HEX, read-back verify) | analog chip fw encrypted; bootloader check unverified | LPC55 ISP + CMPA unknown | **no** (desk only; program sends Razer nothing; 0x10/0x83 bricks) | - |
| Razer Huntsman V3 HE Magnetic TKL 8KHz / Mini 65 8KHz | 1532:02EA (openrazer), 02E4 | not public (no teardown found) | Synapse | unknown | - | **no** | - |
| ASUS ROG Azoth 96 HE / Falcata | 0B05:1C10/1C12 (1C11), 1C2F/1C31 (1C30) | nRF54H20 + Zephyr / NCS | Gear Link | likely MCUboot/SUIT-signed [guess] | - | **no** | - |
| ASUS ROG Falchion Ace HFX / Ace 75 HE | 0B05:1B7E / not public | not public (TPU page blocked here) | Armoury Crate / Gear Link | unknown | - | **no** | chip photo, update file |
| ASUS ROG Falchion RX Low Profile, Azoth Extreme, "Strix Scope II 96 HE" | - | - | - | - | - | not Hall / not found | - |
| HyperX Origins 2 Pro 65 (magnetic) | not public (OpenRGB's 03F0:0CC2 is "Origins 2 65") | not public | NGENUITY | unknown | - | **no** | USB ID, chip |
| HyperX "Alloy Rapid HE" | - | no such product found; Alloy Rise is mechanical with magnetic plates | - | - | - | not Hall | - |
| Cooler Master MK770 / CK721 / MK850 | 2516:01D5 / 016D... (OpenRGB) | - | - | - | - | not Hall (MK850: 8 Aimpad keys) | - |
| Endgame Gear KB65HE / 8K | not public | not public | EGG software; firmware posted as GitHub releases (EndgameGear/KB65HE, tag v1.0.19.06232) | unknown | - | **no** | the release asset (GitHub release pages not reachable here) names the chip; USB ID |
| Glorious GMMK 3 HE / Pro HE | 342D:E3D7-E3F4, 3794:B300-B33B | YiChip YC3121-L + nRF52820 | Glorious Core | - | - | **no** | YiChip USB docs |
| Cherry Xtrfy MX 8.2 Pro TMR / K5 Pro TMR | 046A:012D / 0141 | AT32F405 (RongYuan RY5088 dev 2494 / 2626, TMR) | RongYuan IAP (MagCrate) | unsigned | Artery ROM DFU 2E3C:DF11 (BOOT pad) | **open case once** (existing row) | TMR range untested; 046A update-mode PID for case-free |
| Turtle Beach Vulcan II TKL Pro | not public (not in OpenRGB; Vulcan II = 10F5:501B, TKL 5023) | "32-bit ARM Cortex-M3" (spec sheet) | Swarm II | unknown | - | **no** | USB ID, chip |
| Roccat (Vulcan II / Isku+ Force FX) | 1E7D:... | - | - | - | - | not Hall | - |
| Lemokey L1 / P1 / P2 / P3 HE | 362D:0510, 0610-0612, 0620, 0630 | STM32F401 | ROM DFU 0483:DF11 | none | yes, no case opening | **case-free (beta, existing)** | - |
| Lemokey L0 HE, L5 HE 8K | not public | not in Keychron's public source (all branches checked: only L1/P1/P2/P3 HE); 8K probably AT32F405 [guess] | Keychron Launcher | - | - | **no** | USB ID + source or stock file |
| Ducky One X / One X Mini | - | - | - | - | - | not Hall (Cherry inductive) | - |
| Ducky OK HE 65 / 75 / 98 (2026) | not public | not public (wired 8 kHz, Haimu HE switches, Ducky Hub web driver) | web | unknown | - | **no** | USB ID, chip |
| Varmilo Muse65 / Muse75 / Minilo75 HE, Victory65 / 75 | not public | TPU: unidentified USB MCU + analog muxes | own driver | unknown | - | **no** | stock file |
| Leopold | - | no Hall board found | - | - | - | - | - |
| Akko TAC75 HE (BY) | **38EE:0016** | Geehy APM32F405 class (Bytech BY board; HallJoy AKKO_TAC75_HE_BY; MonsGeek/Akko driver lists 38EE:0016 for Akko) | Bytech updater 314B:03EC | unsigned (UUID tags only) | Geehy ROM | **no** (research row added) | one Bytech update capture (see BYTECH.md) |
| Akko 5075 V5 HE, MonsGeek FUN87 HE | 38EE:0001 | RY5088 AT32F405 (HallJoy) | RongYuan | unsigned | Artery ROM | open case once (existing 38EE catch-all) | - |
| MonsGeek MG75S HE, M1W HE; Akko MOD007B V3 HE | 3151:5009 / 4035 ... | YiChip YC3121 | RongYuan | - | - | **no** (existing) | - |

## Notes worth keeping

1. **SteelSeries update-mode IDs**: every GG keyboard has bootloader PID = app PID + 1 (steelseriesgg-rs PID
   table). The catalogue had 1610 and 161E without their update modes and lacked 1614, 1624/1626 and every
   wireless update mode. All are listed now (status unchanged: research for the GG-route candidates, no for
   the locked / radio boards). Listing the update-mode IDs matters: a user who clicked "update" in GG and got
   stuck now sees a named card instead of nothing.
2. **1640 is the Apex Pro Gen 3 full-size**, not a separate "Apex Pro (2024)". OpenRGB calls it `APEX_PRO3`
   and HallJoy found it runs the Gen 1 4.16.8 container firmware, so it inherits the two-STM32F103 verdict.
3. **STM32L412 evidence for the TKL 2023 / Gen 3** (not a photo): 128 KB flash end, 40 KB RAM top
   (0x2000A000 = 32 KB SRAM1 + 8 KB SRAM2 on L41x), 2 KB flash pages, Cortex-M4 code, same firmware family and
   dispatcher layout as the Mini (Zephyr-confirmed STM32L412RB). STM32F103/G431 don't fit 40 KB RAM.
4. **Why the L412 ROM DFU is not a route**: with RDP level 1 the ST system bootloader refuses read and write
   memory; the only way forward is readout-unprotect = mass erase, which takes SteelSeries' 36 KB bootloader
   with it, and GG ships only the app. That breaks the brief's "way back" rule. (Never write option bytes.)
5. **The GG route** remains the best big-brand lead: plaintext images, fizz protocol CRC32 only, a "Recovery"
   interface in the app. It needs (a) one USB capture of a GG update (erase/write/CRC/exit sequence on PID+1),
   (b) proof that the bootloader takes a foreign CRC-correct image, (c) an STM32L4 chip layer + linker at
   0x08009000 that keeps the 0x08008800 settings page. If all three come true the TKL 2023 / Gen 3 would be
   case-free with GG as the way back.
6. **Corsair VANGUARD PRO 96** is the only Corsair board that might land on a Soul-family chip. Its MMIO
   (RCC/RCU base, USB HS base 0x40040000 vs H5 0x40016000, flash controller) in the public image would tell
   GD32F470 / AT32F437 / STM32 apart in minutes. corsair.com is blocked from this sandbox.
7. **Akko TAC75 HE (BY)**: the 38EE catch-all (`MonsGeek keyboard (RongYuan board)`, status recovery) matched
   38EE:0016 before. The new exact row makes it Bytech / research. 38EE:0001 (RY5088) is unchanged.

## What was built

- `source/app/routes_mainstream.mjs`: SteelSeries / Corsair / Logitech rows + `MAINSTREAM_NOTES` (22 boards
  without rows: verdict + owed). Wired into `app/devices.mjs` (one import, two spreads replacing the old
  rows, one 38EE:0016 row).
- `source/app/tests/mainstream_check.mjs`: 148 checks.
- `source/docs/MAINSTREAM.md` (plain English); one pointer paragraph appended to `docs/OTHER-BRANDS.md`.

## Sources

- steelseriesgg-rs `docs/development/firmware-notes.md`, `gg-keyboard-apis.md` — https://github.com/Ven0m0/steelseriesgg-rs (read via raw.githubusercontent.com)
- OpenRGB `Controllers/SteelSeriesController/SteelSeriesDevices.h`, `CoolerMasterController/.../CMKeyboardDevices.h`, `RoccatController/.../RoccatVulcanKeyboardController.h`, `HyperXKeyboardController/...` — https://gitlab.com/CalcProgrammer1/OpenRGB
- openrazer `driver/razerkbd_driver.h` (02A6/02A7/02B0/02CF/02EA) — https://github.com/openrazer/openrazer
- HallJoy docs (PashOK7/HallJoy, cloned): `STEELSERIES_FAMILY_REVIEW_2026-09-25.md`, `STEELSERIES_APEX_PRO_TKL_GEN3_REVERSE_2026-11-06.md`, `STEELSERIES_APEX_PRO_MINI_WIRELESS_ISSUE13_2026-11-25.md`, `IPI_FLASH75_AULA_AG75_CORSAIR_K70MAX_2026-10-12.md`, `CORSAIR_K70_PRO_TKL_2026-11-07.md`, `CORSAIR_VANGUARD_PRO96_2026-11-02.md`, `LOGITECH_RAPID_2026-10-05.md`, `ROG_FALCATA_M703_2026-11-24.md`, `research/ROG_AZOTH_96_HE_M901_FIRMWARE_RECON_2026-09-06.md`, `AKKO_TAC75_HE_BY_2026-11-24.md`, `AKKO_5075_V5_HE_2026-11-24.md`, `MONSGEEK_FUN87_HE_4088_2026-11-28.md`, keyboard-sheet-*.json — https://github.com/PashOK7/HallJoy
- Keychron QMK branches `hall_effect_playground`, `2025q3`, `playground` (Lemokey HE boards present: l1_he, p1_he, p2_he, p3_he) — https://github.com/Keychron/qmk_firmware
- Zephyr Apex Pro Mini board doc — https://docs.zephyrproject.org/latest/boards/steelseries/apex_pro_mini/doc/index.html
- TechPowerUp Apex Pro teardown (STM32F103VC + RC) — https://techpowerup.com/review/steelseries-apex-pro-keyboard/4.html
- Club386 Ducky OK HE 65 review — https://www.club386.com/ducky-ok-he-65-review/ ; KitGuru Ducky OK HE announcement — https://www.kitguru.net/peripherals/keyboards/joao-silva/ducky-introduces-wired-ok-he-gaming-keyboards-in-65-75-and-98-layouts/
- APH Networks Vulcan II TKL Pro review p2 (no chip named) — https://aphnetworks.com/reviews/turtle-beach-vulcan-ii-tkl-pro/2
- Notebookcheck Lemokey L5 HE 8K — https://www.notebookcheck.net/Keychron-s-Lemokey-L5-HE-8K-gaming-keyboard-launches-with-Hall-effect-magnetic-switches-and-CNC-machined-aluminum-build.958640.0.html
- Cooler Master MK770 product page (mechanical) — https://www.coolermaster.com/en-global/products/mk770/

## Blocked from this sandbox (noted, moved on)

steelseries.com and engine.steelseriescdn.com (GG installer), www.corsair.com (firmware storage), www.techpowerup.com
(newer review pages: Falchion Ace HFX, Varmilo), github.com web/release pages (EndgameGear/KB65HE release assets).
Git clones over https (GitHub, GitLab) and raw.githubusercontent.com worked.
