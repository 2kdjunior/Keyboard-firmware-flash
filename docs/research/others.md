# Other HE keyboards that can take open firmware: research notes (others.md)

Researcher: "others" (VXE/ATK, AULA and Attack Shark are covered by other researchers). Date: 2026-12-14.
Repos cloned for reading only, under a scratch folder (not kept). No vendor software was run.

## Summary

- **libhmk itself supports only 4 boards, all hobby or DIY (no commercial board):** HE16, HE60 (STM32F446), HE60-v2 and M256-WHE (AT32F405). All use VID 0xAB50 and are flashed through the chip's ROM DFU (BOOT button, the `SP_BOOT` key or hmkconf). The `dev` branch and two public forks add nothing new. The only libhmk forks that target a commercial board are MadLions ones: thienanbeou/unmad-firmware (adds `mad60he` and an `stm32f405xx` driver) and Leiifa60-HE.
  - hmkconf does not look for a VID/PID. It filters on the libhmk HID usage page and reads the board's layout from the firmware. So any board we port works with it without changes.
- **Big find 1: RongYuan "RY5088" platform, VID 0x3151.** The chip is an Artery AT32F405 (the same chip as our MadLions V2 and libhmk's main target) paired with a PAN1080 radio. It is the OEM platform behind **291 board entries from about 60 brands**, including:
  - MonsGeek FUN60/FUN68/FUN75 and M1/M2/M3 V5 HE/TMR
  - Akko 5075B/5087B HE, MOD007 V5 HE and TAC75 HE
  - Ajazz AK680 MAX and ALUX
  - Epomaker HE75 Mag, G84 HE and HE68
  - Gamakay TK75-HE, VKMS MAG75/MAG68, Skyloong GK75, Keydous NJ81-CP, IROK ND63, Hator, Yunzii RT75 Pro and Cherry MX8.2/K5 TMR
  - many Attack Shark models (relevant to the Attack Shark researcher)

  The vendor's HID-DFU protocol is fully documented by an MIT project (dot-agi/ry5088-flasher). Vendor updates rewrite only the app slot. Stock images can be downloaded from the vendor cloud, so a board can always be put back to stock.
  - Main caveat: the resident bootloader enters DFU only through a mailbox word that the app writes. A custom build that boots with broken USB needs the BOOT0 pad (case open). This was proven on a FUN60 Ultra.
- **Big find 2: Keychron and Lemokey HE (VID 0x3434 / 0x362D).** These are STM32F401 boards using **ST's ROM DFU (0483:DF11)**, entered by holding Esc or the PCB reset button under the spacebar. Keychron publishes full GPL QMK source for 15 Keychron and 4 Lemokey HE boards (branches `hall_effect_playground` and `2025q3`). This is the safest recovery path of any commercial HE board, because the bootloader is in ROM and cannot be overwritten.
  - A third-party RMK (Rust) firmware already exists for the Q6 HE.
  - The "Q HE 8K" models are **not** in the source. Their MCU is unknown (the F401 cannot do high-speed USB).
- **Keychron MKF** (open "Magnetic Keyboard Firmware", GPL-3, announced 2026-11-12) is **still an empty repo** today: it holds only a LICENSE file. Worth watching.
- **DrunkDeer** (VID 0x352D): firmware updates use `Ry_Online_Update_v1.2.8.exe`, a RongYuan updater, so these boards are very likely RongYuan-built. The MCU is unknown and there is no open firmware.
- **NuPhy HE** (19F5:6120 normal, 19F5:6F10 update mode): closed firmware. NuPhy's QMK source has no HE boards, and the MCU is unknown.
- **No usable information found** for Royal Kludge HE, Redragon HE, Womier HE, MelGeek Made68, Varmilo or Glorious HE: no open firmware, MCU and bootloader not documented. Razer, SteelSeries and Corsair use proprietary vendor-signed update tools, so they are not targets.
- **Older RongYuan HE boards on the YiChip YC3121** (MonsGeek MG75S HE, M1W HE, Akko MOD007B V3 HE, Fuling GP75HE/GP87HE) are not good targets: a BLE SoC, a weak core, and an undocumented bootloader. ry5088-flasher explicitly refuses them.

## Table

Confidence: confirmed = a source states it; likely = strong indirect evidence; guess = inference.

| Brand | Model | Normal VID:PID | Bootloader VID:PID | MCU | Open firmware (link) | Flash/recovery path | Confidence | Source URLs |
|---|---|---|---|---|---|---|---|---|
| ABS0 (peppapighs, DIY) | HE16 | AB50:AB16 | AT32 ROM DFU 2E3C:DF11 | AT32F405 (HS, 8 kHz) | libhmk https://github.com/peppapighs/libhmk | ROM DFU: BOOT button, SP_BOOT key or hmkconf; WebUSB DFU | confirmed | libhmk keyboards/he16 |
| ABS0 (DIY) | HE60 | AB50:AB60 | STM ROM DFU 0483:DF11 | STM32F446 (FS) | libhmk | ROM DFU | confirmed | libhmk keyboards/he60 |
| ABS0 (DIY) | HE60-v2 | AB50:AB60 | 2E3C:DF11 | AT32F405 | libhmk | ROM DFU | confirmed | libhmk keyboards/he60-v2 |
| ABS0 (DIY PCB for Mode SixtyFive/Encore/Envoy cases) | M256-WHE | AB50:AB65 | 2E3C:DF11 | AT32F405 | libhmk | ROM DFU | confirmed | libhmk keyboards/m256-whe |
| Keychron | Q1 HE (ANSI/ISO/JIS) | 3434:0B10 / 0B11 / 0B12 | 0483:DF11 (STM32 ROM DFU) | STM32F401 | GPL QMK https://github.com/Keychron/qmk_firmware (branch hall_effect_playground) | Hold Esc or the PCB reset button under the spacebar while plugging in (mode switch on Cable); Keychron Launcher, QMK Toolbox or dfu-util. ROM bootloader cannot be overwritten. | confirmed | repo info.json and readme; https://www.keychron.com/pages/firmware-and-json-files-of-the-keychron-he-series-keyboards |
| Keychron | Q0 HE | 3434:0B00 | 0483:DF11 | STM32F401 | same (branch 2025q3) | same | confirmed | repo 2025q3 |
| Keychron | Q2 HE | 3434:0B20 | 0483:DF11 | STM32F401 | same (2025q3) | same | confirmed | repo 2025q3 |
| Keychron | Q3 HE | 3434:0B30 / 0B31 / 0B32 | 0483:DF11 | STM32F401 | same | same | confirmed | repo |
| Keychron | Q4 HE | 3434:0B40 | 0483:DF11 | STM32F401 | same (2025q3) | same | confirmed | repo 2025q3 |
| Keychron | Q5 HE | 3434:0B50 | 0483:DF11 | STM32F401 | same | same | confirmed | repo |
| Keychron | Q6 HE | 3434:0B60 / 0B61 / 0B62 | 0483:DF11 | STM32F401 | same; also RMK Rust firmware https://github.com/fuchskurt/keychron_q6_he_rmk | same | confirmed | repo; awesome.ecosyste.ms page for keychron_q6_he_rmk |
| Keychron | Q12 HE | 3434:0BC0 / 0BC1 | 0483:DF11 | STM32F401 | same (2025q3) | same | confirmed | repo 2025q3 |
| Keychron | K2 HE | 3434:0E20 / 0E21 / 0E22 | 0483:DF11 | STM32F401 | same | same | confirmed | repo |
| Keychron | K4 HE | 3434:0E40 / 0E41 | 0483:DF11 | STM32F401 | same | same | confirmed | repo |
| Keychron | K6 HE | 3434:0E60 | 0483:DF11 | STM32F401 | same | same | confirmed | repo |
| Keychron | K8 HE | 3434:0E80 / 0E81 / 0E82 | 0483:DF11 | STM32F401 | same | same | confirmed | repo |
| Keychron | K10 HE | 3434:0EA0 / 0EA1 | 0483:DF11 | STM32F401 | same | same | confirmed | repo |
| Keychron | Q1/Q3/Q6 HE 8K, K3 HE, V1 HE | ? | ? (Keychron's page still names "STM32 DFU device" for the HE series) | unknown (8 kHz needs HS USB, which the F401 lacks) | source not published | Launcher | guess | Keychron HE firmware page |
| Lemokey | L1 HE | 362D:0510 | 0483:DF11 | STM32F401 | Keychron QMK repo, keyboards/lemokey/l1_he | as Keychron | confirmed | repo |
| Lemokey | P1 HE / P2 HE / P3 HE | 362D:0610 / 0620 / 0630 | 0483:DF11 | STM32F401 | repo (P2/P3 in 2025q3) | as Keychron | confirmed | repo |
| MonsGeek (RongYuan) | FUN60 Ultra TMR (dev_id 2307) | 3151:5030 | 3151:502A vendor HID-DFU (app-set mailbox); last resort AT32 ROM DFU 2E3C:DF11 via BOOT0 pad | AT32F405RCT7 ("RY5088"), 12 MHz crystal, HS USB, PAN1080 radio | From-scratch MIT firmware https://github.com/Afterlight0338/re-fun60-ultra-tmr ; flasher https://github.com/dot-agi/ry5088-flasher | ry-flash over USB (no case opening); hold Esc on plug-in **only if the app implements it**; stuck at 502A means re-flash; app with broken USB needs the BOOT0 pad bridged to 3V3 plus dfu-util | confirmed | both READMEs; ry5088-flasher docs/hardware.md, protocol.md, flashing.md |
| MonsGeek | FUN60 / Pro / Max, FUN68, FUN75, M1 V5 HE/TMR, M2 V5 HE, M3 V5 HE, Shine68 | 3151:5030 / 502D / 502F / 5029 (PID shared across models; use dev_id); FUN68 ISO and Shine68 use 38EE:0009 / 0001 | 3151:502A | AT32F405 (RY5088) | flasher only; no full firmware yet (re-fun60 is FUN60 Ultra only) | ry-flash (app slot only), BOOT0 backstop | confirmed for platform; per-board pins unknown | ry5088-flasher docs/models.md and data/ry5088_devices.json |
| Akko (RongYuan) | 5075B V2 HE, 5075S HE, 5087B V2 HE, MOD007 V5 HE, TAC75 HE, MOD007S V3-HE | 3151:50xx | 3151:502A | AT32F405 | flasher only | ry-flash | confirmed (catalog) | ry5088_devices.json |
| Ajazz (RongYuan) | AK680 MAX, AK680MC, ALUX60, ALUX68 PRO/AIR, NS67, NS87 | 3151:502D / 502F / 5029 / 5030 | 3151:502A | AT32F405 | flasher only | ry-flash | confirmed (catalog) | ry5088_devices.json |
| Epomaker (RongYuan) | HE75 Mag, G84 HE, HE68 Lite, Epomaker 65 / M65, Kiiboom 68C | 3151:502F / 5030 / 5029 / 502D | 3151:502A | AT32F405 | flasher only | ry-flash | confirmed (catalog) | ry5088_devices.json |
| Gamakay / VKMS / Skyloong / Keydous / Yunzii / Hator / Fuling / EWEADNV / Mambasnake / Freewolf / Delux / Cherry / IROK etc. (RongYuan OEM) | TK75-HE; MAG75 / MAG68 / NB68; GK75; NJ81-CP; RT75 Pro; GEO65HE; X80HE / Blend HE; ZAP68; M82HE; F68; RTS1 V2; MX8.2 / K5 TMR; IROK ND63 | mostly 3151:5029-5033; VKMS 374A:A2xx; Hator 379A:1803; Cherry 046A:012D / 0141 | 3151:502A for 0x3151 boards; **unknown** for boards with their own VID | AT32F405 | none | ry-flash (dev_id-gated) | confirmed for platform; bootloader PID on non-3151 VIDs is a guess | ry5088_devices.json |
| MonsGeek / Akko / Attack Shark / Fuling (older RongYuan) | MG75S HE, M1W HE, MOD007B V3 HE, K85 (YC3121 build), GP75HE / GP87HE, RxD 60% HE | 3151:4035 / 502C / 502D | unknown | YiChip YC3121 (BLE SoC) | none | vendor RY updater only | confirmed MCU (catalog); everything else unknown | ry5088-flasher docs/models.md |
| DrunkDeer | A75, A75 Pro, A75 ISO, G65, G60, G75 | 352D:2382 / 2383 / 2384 / 2386 / 2387 / 238F / 2390 / 2391 / 2394 / 23B3-23B6 (macOS mode 05AC:024F) | unknown | unknown | none (DeerTune is config only and never flashes) | vendor `Ry_Online_Update_v1.2.8.exe` (RongYuan updater) or Antler web driver | VID/PIDs confirmed; RongYuan OEM likely; MCU unknown | https://github.com/N6l1/deer docs/PROTOCOL.md; https://drunkdeer.com/pages/drunkdeer-firmware-for-a75 |
| NuPhy | Air75 HE (also Air60 HE, Halo HE) | 19F5:6120 | 19F5:6F10 ("firmware update mode") | unknown | none (nuphy-src/qmk_firmware has no HE boards) | NuPhy updater / NuPhy IO | PIDs confirmed for Air75 HE; others guess | https://forum.endeavouros.com/t/nuphy-air75-he-keyboard-fn-layers-recognized-as-a-new-device/76956 ; https://github.com/nuphy-src/qmk_firmware |
| Gamakay | TK75 HE (first version) | ? | ? | YiChip YC3x series | none | vendor tool | confirmed MCU | https://techpowerup.com/review/gamakay-tk75he-hall-effect-wireless-mechanical-keyboard/4.html |
| MadLions (context: covered by us) | MAD60 HE (non-RGB) | 373B:1053 | 373B:201F (stock bootloader) | APM32F4 | mad60he-cfw https://github.com/4xo0/mad60he-cfw ; unmad-firmware (libhmk fork); Leiifa60-HE (V2) ; zhek (replaces the bootloader; avoid) | Hold Esc / web; bad build needs BOOT0 or SWD | confirmed | the READMEs |
| Geonworks | Venom 60 HE | ? | ? | unknown | closed ("Geon" firmware, venom.how web tool) | vendor | guess | https://geon.works/products/venom-60-he |
| IROK | MG75 / ND75 etc. | ? | ? | unknown (ND63 is listed on RY5088) | none ("IROK Keyboard Engine", closed) | vendor | ND63 confirmed RY5088; others unknown | https://kbd.news/Irok-ND75-review-2324.html ; catalog |
| Royal Kludge, Redragon, Womier, MelGeek, Varmilo, Glorious GMMK HE, Razer, SteelSeries, Corsair | various HE | not found | not found | unknown | none | vendor tools only (Razer/SteelSeries/Corsair: signed updates) | guess | none |

## Shared platforms

1. **RongYuan (Shenzhen) "RY5088" = Artery AT32F405 + Panchip PAN1080 radio. VID 0x3151 ("RY").**
   - The vendor config protocol is one protocol shared by every brand, and so is the HID-DFU bootloader (3151:502A, usage page 0xFF01, 64-byte feature reports). The board model is read from `dev_id` (GET_INFOR), because the PID is shared across many models.
   - Flash map: resident bootloader 0x08000000-0x08004FFF; mailbox 0x55AA55AA at 0x08004800; chip-ID header `AT32F405 8KMKB` at 0x08005000; app at 0x08005200; config and calibration at 0x08028000-0x08037800. The bootloader erases 0x08005000-0x08028000 when it enters DFU and runs the new image only after a 24-bit checksum passes.
   - Sensor front end (FUN60 Ultra): column shift register or CD4017-style counter, an 8:1 row mux (74HC4051-class), and one ADC channel (PA2). Sensor power rails are switched by GPIO and need a power-up sequence.
   - The catalog lists 291 RY5088 entries. Brands include MonsGeek, Akko, Attack Shark, Ajazz, Epomaker, Kiiboom, VKMS, Hator, Fuling, EWEADNV, Gamakay, Skyloong, Keydous, Yunzii, Cherry, IROK, Royal Axe, Mambasnake, Delux, Micropack, ABKO, Freewolf and Titanhub.
   - Some brands use their own VID on the same platform: VKMS 0x374A, Hator 0x379A, Cherry 0x046A, MonsGeek 0x38EE.
   - Older and sibling RongYuan platforms: YiChip YC3121 (older HE boards), YC3123/YC500/YC300 (mechanical), PAN1086.
   - DrunkDeer's updater is RongYuan's `Ry_Online_Update`, so DrunkDeer probably sits on a RongYuan platform too (MCU unconfirmed).
   - Sources: ry5088-flasher docs and data/ry5088_devices.json (built from the MonsGeek/RongYuan V4 driver board catalog).
2. **Keychron/Lemokey (in-house design):** STM32F401 with ROM DFU. Each matrix row goes to its own ADC pin (6 rows on Q1 HE: C0-C3, A0, A1). Columns are driven by a 74HC164 shift register (DS B3, CP B5, MR D2 by default). Wireless goes through a Keychron LKBT51 module over SPI, and RGB through an SNLED27351 over SPI. Analog features live in `keyboards/keychron/common/analog_matrix/`.
3. **Artery AT32F405** is the main "8 kHz HE" MCU. It is used by RY5088 (MonsGeek/Akko/Ajazz/Epomaker...), MadLions V2, peppapighs' boards, and Artery's own reference design "High-Speed USB Magnetic Switch Keyboard" (https://gitee.com/arterytek/High-Speed_USB_Magnetic_Switch_Keyboard: 8 kHz polling, 16 kHz scan). That reference design is probably why so many OEMs converged on this chip.
   - ROM DFU is 2E3C:DF11 and cannot be overwritten. Reaching it needs BOOT0 high at power-on, which on these boards means opening the case.
   - The AT32F402/F405 is also being added to QMK (QMK PR #25215 and the qmk-arterytek org).
4. **Geehy APM32F4:** MadLions V1 (known).
5. **YiChip YC3121/YC3x:** older RongYuan HE boards and the first Gamakay TK75HE. A BLE SoC; not a practical target.
6. **WCH CH32, Sonix, GigaDevice GD32, Nations N32:** no HE board found that uses them in any source I could check. Sonix and Sinowealth show up only on older mechanical boards (SonixQMK, sinowealth-kb-tool).
7. **Other open HE firmware (mostly DIY):**
   - libhmk (AT32F405 / STM32F446, GPL-3)
   - unmad-firmware (libhmk fork for MAD60 HE; adds STM32F405)
   - 4xo0/mad60he-cfw (bare-metal C, MAD60 HE; keeps the stock bootloader)
   - Leiifa60-HE (MAD60 HE V2, libhmk-based)
   - JiapengLi/zhek (APM32, MAD60 HE; ships its **own bootloader** at 0x08000000, so it is not "safe" by our rule)
   - zhangqili/oholeo-keyboard-firmware (DIY, STM32F303, CherryUSB, MIT)
   - Afterlight0338/re-fun60-ultra-tmr (RY5088, MIT)
   - dot-agi/ry5088-flasher firmware tree (experimental)
   - fuchskurt/keychron_q6_he_rmk (Rust/RMK, Keychron Q6 HE)
   - Keychron's own HE QMK (GPL-2)
   - Keychron MKF (GPL-3, empty so far)
   - DIY only: heiso/macrolev, Charading/pmk (RP2040), the Silakka54 HE split, Fefe-Nayz/kbhe-monorepo, LE75HE, ZoharGalili/65HE_PCB
   - Not checked: "riskable", "Sim Light", "ws-hall". I found no current commercial-board targets under those names.

## Ranked next targets (easiest and safest first)

1. **Keychron Q/K HE and Lemokey P/L HE (about 20 SKUs, STM32F401).**
   - Why first: this is the safest recovery on the market. The STM32 ROM DFU (0483:DF11) is reached with Esc or the hardware reset button (BOOT0) while plugging in, and nothing we flash can remove it.
   - Every pin is published in GPL source: ADC rows, 74HC164 columns, LED driver, encoder.
   - Work needed: a libhmk `stm32f401xx` driver (close to the existing `stm32f446xx` one; USB is full speed only, so 1 kHz polling), a Keychron analog-matrix scan driver, and a `keyboard.json` per model. Wireless and LED can be left out at first. Flashing is plain DfuSe at 0x08000000. Stock Keychron .bin files are in the repo's `firmware/` folders, so going back to stock is easy.
   - Caveat: Keychron users already have open QMK HE firmware, so our value is the libhmk feature set and our app. Exclude the 8K variants until their MCU is known.
2. **MonsGeek FUN60 Ultra / FUN60 Pro (RY5088, AT32F405).**
   - Why: same MCU and USB-HS path as our MadLions V2 and libhmk's main target, with 8 kHz. The full pin map and sensor power-up sequence are published (re-fun60-ultra-tmr), the flash protocol and dev_id scheme are documented (ry5088-flasher, MIT), and the board can always be put back to stock from the vendor cloud.
   - Work needed:
     - Link libhmk at 0x08005200 with the `AT32F405 8KMKB` header at 0x5000.
     - Write the mailbox (0x55AA55AA at 0x08004800) for "enter bootloader".
     - Add the 502A HID-DFU flasher to our app.
     - Add a scan driver for shift register + 4051 mux + PA2.
     - Keep the 0x08032000 calibration page untouched.
   - Required safety work: a watchdog, plus "no USB host within N s → set the mailbox and reset" (re-fun60 does this). Esc-on-plug must be implemented in our app, because the resident bootloader has no key entry of its own. Without these, a build with broken USB means opening the case for the BOOT0 pad.
3. **The rest of the RY5088 family by dev_id:** M1/M2/M3 V5 HE, Akko 5075B/5087B HE and MOD007 V5 HE, Ajazz AK680 MAX, Epomaker HE75 Mag and G84 HE, Gamakay TK75-HE, VKMS MAG75, Skyloong GK75, IROK ND63, Cherry MX8.2, Attack Shark X/R HE.
   - Why: the same flasher and protocol cover about 290 boards. Each board needs only a pin/matrix profile, which can be worked out from the stock image (downloadable by dev_id) the way re-fun60 did.
   - Risks:
     - HE and TMR variants of one model have different dev_ids and different sensor front ends.
     - Some boards use a non-0x3151 VID (VKMS, Hator, Cherry, MonsGeek 0x38EE), and their bootloader PID is not confirmed.
     - The vendor cloud serves images mainly for the FUN60 family, so for other boards someone must dump the stock image first to be able to go back to stock.
4. **DrunkDeer A75/G65 and NuPhy Air HE:** research only. The VID/PIDs are known (DrunkDeer 0x352D; NuPhy 19F5:6120, update PID 6F10). DrunkDeer probably runs on a RongYuan platform (its updater is RongYuan's), but the MCU and bootloader are unknown. A teardown or USB capture of an update is needed first.
5. **Not recommended now:**
   - YC3121-based HE (MG75S HE, M1W HE, MOD007B V3 HE, GP75HE): weak BLE SoC, undocumented bootloader.
   - Keychron 8K models: MCU unknown.
   - zhek-style approaches that replace the bootloader.
   - Razer, SteelSeries, Corsair, Glorious, RK, Redragon, Womier, MelGeek: no data, closed firmware.
   - Watch Keychron MKF (https://github.com/Keychron/MKF): if it fills in, it may cover the 8K models.
