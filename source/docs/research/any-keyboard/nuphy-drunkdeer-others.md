# NuPhy, DrunkDeer, non-RongYuan Akko/MonsGeek, Epomaker, Ajazz, Redragon, Royal Kludge, other MadLions (2026-12-16)

Research agent 2026-12-16. Public sources only, plus static reading of stock firmware files
(vector tables, address constants, strings). Nothing was run on hardware, nothing downloaded was
executed, nobody was contacted. `[guess]` = inference, not confirmed. Downloads used:
`/tmp/research/nd/` (NuPhy stock images from the LOVECHEN archive) and the earlier clones in
`/tmp/research/oth/` (open-air75he, HallJoy, DrunkDeer updaters).

## Short answer

1. **NuPhy Air75 HE: the case-free route is real and verified.** androettop/open-air75he (GPL-3,
   Rust, v1.11.0 on 2026-12-13, first release 2026-11-29) installs its own firmware through
   NuPhy's own bootloader over USB, from the stock firmware, with a dead-man switch, and goes back
   to stock through nuphy.io. AT32F405, OTG_HS, no signature, no encryption.
2. **NuPhy Air60 HE is almost certainly the same platform** (ARM, app at 0x08005000, the same
   NuPhy identity block layout at 0x08020000 ending `f5 08`, AT32-style register map) [strong
   inference from its stock file]. **NuPhy Halo65 HE and Field75 HE are RISC-V** (WCH
   CH32V30x-class): Soul (ARM-only) can't run there.
3. **DrunkDeer splits in three:** A75 / A75 Pro / G60 / G65 / G75 = encrypted RongYuan updater,
   chip unknown (no route). **A75 Ultra / A75 Master (352D:2387) = NXP LPC55xx** with the chip's ROM
   updater (blhost, 1FC9:0021) and plain stock images: possible, but needs a new chip port.
   Some newer DrunkDeer units appear on **VID 19F5** (A75 Ultra 19F5:FB3E), NuPhy's USB ID: chip
   unknown.
4. **Royal Kludge RK68 HE** and **Akko TAC75 HE (BY version)** are on the Bytech/Geehy board (same
   as AULA HERO HE). **Redragon K673 / K686 / K617 HE / K552-M** are on the AULA W669 board
   (2E3C:C365). Both are the AULA researcher's platforms.
5. **Older MonsGeek/Akko HE (MG75S HE, M1W HE, MOD007B V3 HE) are YiChip YC3121.** Soul can't run
   there (already "not possible" in the catalogue). Every other Akko/MonsGeek/Epomaker/Ajazz/Yunzii/
   Womier/Keydous HE checked here is RY5088 (AT32F405), which Soul AT32 already covers.
6. **MadLions:** MAD68 R (373B:10A7) runs the "DuckBread" firmware like the ATK68 V2 Pro, so the
   existing auto-build may fit it [guess]. NANO68 Pro runs the "Arbiter" firmware (reported WCH
   RISC-V): no. Titan68 Turbo and MAD68 V2 Dual use GigaDevice's USB vendor ID (28E9) with a plain
   Cortex-M image inside the updater: chip unknown, research only.

## Per-model table

Status words: **covered** = Soul AT32 already reaches it; **case-free** = possible without opening
the case; **open once** = needs the chip's recovery mode or a pad; **probe** = needs an SWD debug
probe; **no** = not reachable with Soul as it is (wrong CPU or unknown/encrypted).

| Brand / model | MCU | USB IDs (normal / update) | Update route & protocol | Signed / encrypted | ROM bootloader without opening | SWD | Hall front end | Stock firmware | Community firmware | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| **NuPhy Air75 HE** | Artery **AT32F405**, 256 KB, 12 MHz crystal, 216 MHz (confirmed by open-air75he, SWD IDCODE 0x70053242) | 19F5:6120 / **19F5:6F10** NuPhy IAP | NuPhy bootloader at 0x08000000 (20 KB). Enter: 9-byte report `55 06 00 02 01 00 00 00 01` on interface 1 (**stock firmware accepts it too**). IAP on interface 0, 64-byte reports: 81 ERASE, 80 PROGRAM (≤32 B), 82 VERIFY, 83 END, 84 SUCCESS; offsets from 0x08005000 | **No** signature, no encryption | ROM DFU not needed. The NuPhy bootloader stays put. Boot rules: identity block `f5 19 20 61 10 01 f5 08` at 0x08020000, flag byte 0x08020800 bit0 = 0, marker `BC FA` at 0x0803F802. **No key entry in the bootloader**: safety comes from the "armed boot" flag in your own firmware | Pads next to the MCU (CLK, SWIO; GND at C16). SWD is dead while the bootloader runs | **Two external 12-bit 16-ch SPI ADCs (ADS795x-type)** on SPI1 (PA5-7) and SPI3 (PB3-5), shared CS PC4, 8:1 analog mux select PA0/PA1/PA3. LEDs 2× IS31FL3733 on I2C2 (PF6/PF7). 84 keys, 3-position switch PC8/PC9 | nuphy.io web updater; full images archived (8 versions) at LOVECHEN/nuphy-firmware | **androettop/open-air75he** (GPL-3, ships, web configurator 75he.androetto.dev) | **CASE-FREE, proven by a shipping project** |
| **NuPhy Air60 HE** | ARM Cortex-M, AT32F4-style map (MOVT 0x4002 ×39, OTG_HS 0x4004 ×3, flash keys) → **AT32F405 like Air75 HE [strong inference]** | 19F5:**FEE0** (from its identity block; HallJoy uses the same data format for 6120 and FEE0) / update 19F5:6F10 [guess] | Same NuPhy layout: app 0x08005000, identity block `f5 19 e0 fe 20 01 f5 08` at 0x08020000 → same NuPhy bootloader family [strong inference]; entry packet probably the same [guess] | No signature in the file (plain Thumb code, entropy 4.4) | As Air75 HE [guess] | unknown | unknown (Air75 HE's SPI-ADC design is likely [guess]) | 12 versions archived (v105-v120), e.g. `Air60HE_APP_V120_20260127_CSDF80BC9D.bin` 159,704 B | none | **CASE-FREE likely**; needs pin map (one SWD/teardown or static RE of the stock file) |
| NuPhy Halo65 HE | **WCH CH32V30x-class RISC-V** (vector table = `jal` + `0x00000013` NOP words = WCH startup; SysTick at 0xE000F000, USBHS 0x40023xxx, flash keys 0x45670123) [inference from file] | 19F5:6112 (identity block) / 6113 (HallJoy) | NuPhy IAP style (identity block `f5 19 12 61 19 01` at file offset 0x1B000) | none seen | n/a | unknown | unknown | 10 versions archived (v108-v119) | none | **NO** (Soul is ARM-only) |
| NuPhy Field75 HE (V1; V2 too) | **WCH CH32V30x-class RISC-V** (same markers) | 19F5:FE70 (identity) / FE71 (HallJoy) | as above | none seen | n/a | unknown | unknown | 12 versions (v095-v211); V2: 4 | none | **NO** |
| NuPhy BH65, WH80, WINMIX Type 2nd (NuPhy's "magnetic" list) | not checked [guess: one of the two above] | BH65 19F5:6135, WH80 19F5:6139, WINMIX 19F5:6131 (HallJoy) | NuPhy | ? | ? | ? | ? | archived | none | research (one stock file each tells ARM vs RISC-V) |
| **DrunkDeer A75, A75 Pro, A75 ISO, G60, G65, G75** | **unknown** (RongYuan project code "RY7203" in update_config.ini; that is a project id, not a part number) | 352D:2382 (G65/KG650), 2383 (A75/A75 Pro), 2384 (G60/KG645), 2386 (G75), 2391 (G75 JP); macOS mode 05AC:024F / **boot 352D:1101** | RongYuan `Ry_Online_Update` / DrunkdeerUpdater 2.3.4 → app HID command, then boot device 352D:1101 | **Encrypted** (`encryption_en=1`, `.enc` images, entropy 7.7, no vector table) | unknown | unknown | unknown ("Hall effect" sensors) | Updater zips: deerios/DrunkDeerFirmware (V1.4.9 … V2.3.4) | none (DeerTune / N6l1/deer is config-only) | **NO** without a teardown photo; the update path is closed |
| **DrunkDeer A75 Ultra / A75 Master** (352D:2387 build) | **NXP LPC55xx** (MCUXpresso SDK strings; USB1 HS + on-chip PHY at 0x40094000/0x40038000; ROM at 0x03000000/0x13000000; SP 0x20030000 = 192 KB SRAM, fits LPC55S2x [guess on exact part]) | 352D:2387 / **1FC9:0021 = NXP ROM ISP** | DrunkdeerUpdater runs `chipGoToBootFirmware` (HID), then **blhost** `-u 0x1FC9,0x0021`: `flash-erase-all`, `write-memory 0x0 DualBankBoot.bin` (8,496 B), `write-memory 0x010000 A75Ultra.bin` (134,232 B), `reset` | **No** (plain Cortex-M images, vectors at 0x0 and 0x10000) | ROM ISP is in the chip; the only known way in is the app's HID command. A dead app needs the ISP pin [guess: case open] | unknown | No internal-ADC constants in the image → external ADC over SPI (Flexcomm / HS-SPI 0x4009F000) [inference]; marketing: "Gen-2 Hall chip" | Full images (boot + app) inside DrunkdeerUpdater V2.3.4 | none | **possible, case-free in principle**, but needs a new LPC55 port + pin map. One-way risk is small (stock images are public) |
| DrunkDeer on VID 19F5 (A75 Ultra 19F5:FB3E, also FB5E, FB5C, FB63, FB50, FB42, FB7B) | **unknown** (same USB vendor ID as NuPhy; NuPhy's ODM also builds both AT32 and CH32V boards [guess]) | 19F5:FBxx / ? | web driver (drunkdeer-antler.com "Keyboard 2.0"; HallJoy saw driver host drunkdeer.keybord.net.cn) | ? | ? | ? | A0 travel stream in 0.01 mm, like NuPhy | ? | none | research: if it turns out to be the NuPhy bootloader (6F10-like) on AT32, it joins the NuPhy route |
| **Akko / MonsGeek, not RY5088**: MonsGeek **MG75S HE** (dev 1674), **M1W HE** (1604), Akko **MOD007B V3 HE** (1637); also Attack Shark K85, AIM1 Matataki, RxD 60% HE, MageGee MK-BOX | **YiChip YC3121** (RongYuan catalogue `platform: yc3121`) | 3151:4035 (MK-BOX 502C, K85 502D) / RongYuan updater | RongYuan | (not looked at) | no | unknown | ? | some on RongYuan cloud | none | **NO** (already "not possible" in Soul HE) |
| Akko MOD007 V5 HE, MOD007S V3 HE, MOD68 HE, 5075B/5087 HE, TAC75 HE (RY version 3151:502D) | AT32F405 (RY5088) | 3151:5029/502D/502F/5030 / 502A | RongYuan | no | BOOT pad | – | – | some on cloud | ry5088 projects | **covered** (Soul AT32) |
| **Akko TAC75 HE (BY version)** | Geehy APM32 (Bytech board) [inference: same platform as AULA HERO HE] | 372E:105C/106C class (IPI "BY" UUID protocol) | Bytech/hubx updater (314B:03EC) | no signature, UUID check | unknown | ? | ? | hubx.pro | none | research (AULA/Bytech route) |
| Epomaker HE75 V2 / HE75 V2 TMR | **RY5088** + PAN1080, 12 MHz crystal (hwbusters teardown); TMR uses RY2608 8-ch muxes | 3151 family | RongYuan | no | BOOT pad | – | GK8640G / GK8642GW sensors | – | – | **covered** |
| Epomaker HE68 / HE68 Lite / HE75 Mag / G84 HE / HE60 / HE65 Mag/V2, HE108 | RY5088 | 3151 | RongYuan | – | – | – | – | – | – | **covered** |
| Epomaker HE80 | Sonix SN34F280 | 0C45:8092 | Sonix ISP | – | – | – | – | – | – | no (already listed) |
| Epomaker Win60 HE / Win68 HE / Hero 68 HE / "HE68 (AULA)" | AULA platforms | – | – | – | – | – | – | – | – | see AULA research |
| Epomaker MagCore65 Lite | **Azoteq IQS9320 inductive sensing** (hwbusters), MCU not named | ? | ? | ? | ? | ? | **not Hall** | ? | none | **NO** (different sensing; Soul's Hall code doesn't apply) |
| Epomaker "TH80 HE" | no such HE model found (TH80 / TH80 Pro / TH80 X are mechanical) | – | – | – | – | – | – | – | – | n/a |
| Ajazz AK680 MAX, AK680MC, ALUX60/68, NS67/87 | RY5088 | 3151 | RongYuan | – | – | – | – | – | – | **covered** |
| Ajazz AK820 MAX HE / AK980 MAX HE | Sonix SN34F280 | 0C45:80B1/8043 | – | – | – | – | – | – | – | no (already listed) |
| **Royal Kludge RK68 HE** (ANSI / UK) | Geehy APM32, **Bytech board** [inference: same "BY" UUID protocol and VID as AULA HERO HE] | **372E:10BF / 10C0** | Bytech (hubx) updater [guess] | – | ? | ? | ? | ? | none | research (AULA/Bytech route) |
| Royal Kludge A72HE | not checked | ? | ? | – | – | – | – | – | – | research |
| Royal Kludge C68 / C84 / C87 / C96 / C98 magnetic (8 kHz) | **unknown** | ? | web driver drive.rkgaming.com / drive2.rkgaming.com (blocked from this container) | ? | ? | ? | ? | ? | none | research (need USB IDs + driver JS) |
| **Redragon** K673 (WB)-RGB-M, K686 (BG) RGB-M, K617 HE, K552-M (Kumara RT) | **AULA W669 platform** (HallJoy identity ids `7272…K673`, `7431…K686`, `7153…`, `7295…K552`) → likely Artery [guess, see aula.md] | 2E3C:C365 | AULA/iLLumiPC Authenticode-signed exe with raw 256 KiB image | image plain, exe signed | unknown | ? | ? | AULA exe | HallJoy (read-only) | research (AULA researcher). VATA K580 HE, Dharma K556 HE, K683WB FIDD: not checked |
| **MadLions MAD68 R** (373B:10A7; other revisions 106E/10A8) | **MadLions "DuckBread" controller** (HallJoy: the FGG hub catalogue binds 10A7 to DuckBread), the same class as ATK68 V2 Pro | 373B:10A7 / 204E (from the Soul catalogue) | MadLions/FGG hub, MadLions V1-style | no | – | – | – | FGG/ATK CDN | none | **possible via the existing auto-build** [guess]: check one stock file |
| MadLions MAD 68 Pro R | "Fire" family firmware (FGG hub), chip unknown | **373B:1109** (not in Soul's catalogue) | FGG hub | ? | ? | ? | 0..1600 travel, 72 scanner slots | FGG/ATK CDN | none | research |
| MadLions NANO68 Pro | **"Arbiter" firmware** (= the ATK ARBITER class, reported WCH RISC-V) | 373B:106D, 106B, 110C / update 373B:202E | FGG hub | plain image (124,656 B v1.08) | ? | ? | ? | cdn.atk.pro `Nano68Pro_磁皇轴_V108.bin` | none | **NO** (RISC-V) |
| MadLions Titan68 Turbo | Cortex-M (SP 0x20017068, reset 0x0800822D), chip unknown | **28E9:31FD** (GigaDevice's USB vendor ID) | updater exe with the image as an overlay at 0x391E80 | **plain** image inside the exe | ? | ? | ? | normal + carbon updaters | none | research |
| MadLions MAD68 V2 Dual (Limited) | unknown (VID 28E9 = GigaDevice [guess: a GD32]) | 28E9:3265 | ? | ? | ? | ? | ? | ? | none | research |
| Other MadLions still "not checked" in Soul (MAD68 Pro, MAD68 Light, MAD Light 68/60 HE, MAG68, Z68/Z60, FIRE68 family, MAD60 Pro/Light, MAD63 HE, MAD Smart) | unknown; the FGG hub groups them as DuckBread / Fire / Arbiter / BITYUAN | see `app/devices.mjs` | FGG hub | – | – | – | – | FGG/ATK CDN (blocked here) | – | research: one manifest read (firmwareFgg.json) would sort them all by family |
| Yunzii RT75 Pro, Womier SK61 HE / SK75 TMR / M68 HE Pro, Keydous NJ80/NJ81-CP V3 HE, IROK Mars68 Pro, GamaKay TK75 TMR, URX Core 75HE (39AB:9016) | RY5088 | 3151:5029/5030, 39AB:9016 | RongYuan | – | – | – | – | – | – | **covered** |

## What Soul would need (most owners reached per unit of work first)

1. **NuPhy Air75 HE, then Air60 HE: a "Soul AT32 behind the NuPhy bootloader" target. Case-free,
   ~1 board family, popular brand. Best value.**
   - Link at **0x08005000**, end code before 0x08020000 (max 0x1B000 = 108 KB). Put the identity
     block `f5 19 20 61 10 01 f5 08` at 0x08020000 and flag byte 0x50 at 0x08020800 in the image.
     Never write 0x08000000-0x08004FFF, 0x08020000, the flag sector except to arm it, or the last
     sector 0x0803F800 (the "application valid" marker). Settings go above 0x08021000 and below
     0x0803F800 (open-air75he uses 0x08037000-0x0803F7FF).
   - **Armed boot (dead-man switch), copied from open-air75he `safety.rs`:** erase the flag sector
     first thing at boot; write 0x50 after USB has been configured for 3 s; on hard fault, panic,
     clock failure or no USB within 10 s, erase the flag sector and reset → NuPhy bootloader. This
     is the only safety net (the bootloader has no key entry). The app starts on HICK ~8 MHz with
     the watchdog off.
   - **New sensor driver: two SPI ADCs (ADS795x manual mode, command `0x1800 | ch << 7`, 2 frames
     of latency) behind 8:1 muxes.** Soul AT32's key finder only learns internal-ADC + mux/counter
     boards, so it can't learn this board. Use a fixed board profile from open-air75he
     `firmware/keymap.json` (GPL-3, compatible with Soul's GPL-3.0-or-later) instead of the finder.
     OTG_HS with the built-in PHY → 8 kHz is possible. Lighting: IS31FL3733 ×2 on I2C2
     (optional).
   - **Flasher in the Windows program:** send the 9-byte entry report to 19F5:6120 interface 1
     (stock firmware accepts it), wait for 19F5:6F10, then ERASE(flag 0) → PROGRAM 32-byte chunks
     → VERIFY → END → SUCCESS. Flash without unplugging (the flag is one-shot). Reuse
     open-air75he's image checks (SP in RAM, Thumb reset vector inside the image, identity block
     present, flag bit0 = 0).
   - **Way back to stock:** the program can flash an archived NuPhy stock .bin through the same IAP
     (images in LOVECHEN/nuphy-firmware include the identity block at file offset 0x1B000), or send
     the user to nuphy.io while the keyboard is at 6F10.
   - **Air60 HE:** same steps once its pin map is known. One owner with an SWD probe, or static
     reading of `Air60HE_APP_V120` (find the SPI/ADC/mux setup), gives it. Its identity block is
     `f5 19 e0 fe 20 01 f5 08` (PID FEE0).
   - Catalogue fixes now: `app/devices.mjs` lists NuPhy as "chip not known". Change to AT32F405
     for 19F5:6120/6F10. Add 19F5:FEE0 (Air60 HE, research→likely). Mark 19F5:6112/6113/FE70/FE71
     (Halo65 HE, Field75 HE) "no: RISC-V". **Don't treat all of 19F5 as NuPhy AT32**: DrunkDeer
     (FBxx) and FuryCube M30HE (FB28) share the VID.
2. **MadLions MAD68 R (373B:10A7): try the existing DuckBread auto-build.** This is cheap if one
   stock file shows the V1 layout and the 0x2001FFFC update-mode flag, as the ATK68 V2 Pro check
   already requires. Reading FGG's `firmwareFgg.json` manifest (cdn.atk.pro, blocked here) would
   sort every unchecked MadLions PID into DuckBread / Fire / Arbiter / BITYUAN in one go.
3. **RK68 HE, Akko TAC75 HE (BY), IPI boards → wait for the Bytech/Geehy (AULA HERO HE) route.**
   They share one platform (VID 372E, UUID protocol, hubx updater 314B:03EC). Once Soul can do
   AULA HERO HE, these are profiles, not new work. Redragon K673/K686/K617 HE/K552-M likewise ride
   on the AULA W669 work.
4. **DrunkDeer A75 Ultra / Master (LPC55): a new chip port.** This is a large job, for a newer and
   smaller owner base than the classic A75.
   - New HAL: LPC55 USB1 HS, Flexcomm SPI, flash through the ROM API.
   - A ROM-ISP flasher: NXP "MCU boot" HID protocol, open spec; NXP SPSDK is BSD-3.
   - The HID command that drops the stock app into ISP (needs one USB capture, or static reading of
     `DrunkdeerUpdater.exe`, which has "chipGoToBootFirmware").
   - The sensor wiring, unknown.
   - Dead-man: Soul would call the ROM `runBootloader` API on failure, otherwise a hang means the ISP
     pin.
   - Restore is easy: the updater ships both DualBankBoot.bin and the app.
5. **No route today:**
   - DrunkDeer A75 / A75 Pro / G60 / G65 / G75: encrypted RongYuan update, chip unknown. Needs a
     PCB chip photo before anything else; if it turns out to be AT32 with a BOOT pad, it becomes
     "open once".
   - NuPhy Halo65 HE / Field75 HE (V1, V2) and NANO68 Pro: RISC-V. Soul would need a RISC-V port;
     Arbiter/WCH also blocks ATK68 V2.
   - YC3121 boards (MG75S HE, M1W HE, MOD007B V3 HE, K85, Matataki, MK-BOX).
   - Epomaker MagCore65 Lite: inductive, not Hall.
   - RK C-series magnetic: unknown.

## Notes on the "proven case-free" claim (memory check)

Project memory (`he-brands-research.md`, `docs/OTHER-BRANDS.md`) said "NuPhy Air75 HE has a proven
case-free route". Verified on 2026-12-16 against open-air75he at commit 53a5af8 (2026-12-15):

- **Shipping:** releases v1.0 → v1.11.0 (2026-11-29 → 2026-12-13), with a hosted web flasher.
- **Install from stock:** the configurator sends the entry packet "to open-air75he or stock
  firmware" (`packages/protocol/src/device.ts` `requestBootloader`), so installing from stock
  needs no keys and no case.
- **Bootloader facts:** "found by trial and error and with an SWD debug probe" (the author's
  words). The project never touches the bootloader.
- **Recovery without hardware:** unplug/replug after a hang (armed boot). If the firmware
  enumerates but is stuck, a Linux script blocks USB configuration so the 10 s fallback fires.
  SWD is the last resort, and the doc warns never to erase flash over a noisy bit-banged link,
  because that once erased sector 0 (the bootloader).
- **Caveat:** the safety comes from your own firmware. A build that hangs **before** it erases the
  flag sector, or that corrupts the flag/marker logic, needs SWD.

## Sources

- open-air75he: https://github.com/androettop/open-air75he. Read: docs/TECHNICAL.md,
  docs/BOOTLOADER.md, docs/RECOVERY.md, firmware/src/sensors.rs, firmware/src/usb_at32.rs,
  packages/protocol/src/iap.ts, packages/protocol/src/device.ts, CHANGELOG.md. Configurator:
  https://75he.androetto.dev
- NuPhy stock firmware archive: https://github.com/LOVECHEN/nuphy-firmware. Release pages:
  - official-air60-he (Air60HE_APP_V120…bin: ARM, identity FEE0)
  - official-halo65-he (Halo65HE_V119…bin: RISC-V, identity 6112)
  - official-field75-he (Feild75HE_V211…bin: RISC-V, identity FE70)
  - official-air75-he, official-field75-he-v2
- NuPhy IO update history (HE models list; Air60 HE "firmware below 110 can become unusable when
  writing data"): https://www.nuphy.io/en-US/firmwareUpdate
- TechPowerUp Air60 HE teardown ("a USB microcontroller … customized and named as its own part"):
  https://techpowerup.com/review/nuphy-air60-he-low-profile-magnetic-keyboard/4.html
- DrunkDeer updaters: https://github.com/deerios/DrunkDeerFirmware (DrunkdeerUpdater V2.3.4:
  config/config.ini device table, per-model update_config.ini, A75_ultra/ and A75_master/ with
  blhost.exe, DualBankBoot.bin, app .bin; strings in DrunkdeerUpdater.exe give the blhost command
  lines)
- DrunkDeer firmware pages: https://drunkdeer.com/pages/drunkdeer-firmware-for-a75 ,
  https://drunkdeer.com/pages/drunkdeer-firmware-for-a75-pro. Web drivers:
  https://drunkdeer-antler.com/ (lists X60 Future, X60 HE, A75 Ultra, A75 Master, A75 Pro, A75,
  G75, G65, G60), https://drunkdeer.com/blogs/news/tagged/web-driver
- NXP LPC55 ISP (blhost, 1FC9:0021):
  https://community.nxp.com/t5/LPC-Microcontrollers-Knowledge/LPC55-Update-Firmware-in-USB-UART-SPI-I2C-ISP-Mode/ta-p/1701814
- HallJoy (USB IDs and platform groupings): https://github.com/PashOK7/HallJoy. Read:
  - README.md
  - src/HallJoyProject/HallJoy/nuphy_gamepad_mode.h, keyboard_support_status.h,
    first_run_layout.h, drunkdeer_nuphy_probe.cpp
  - tests/drunkdeer_identity_test.cpp
  - addressed_analog_backend.cpp (372E:10BF/10C0 = RK68 HE on the BY platform),
    generated/ipi_models.h
  - generated/layout_pipeline/identities.h (Redragon on aula-w669)
  - rongyuan_stream_protocol.h, rongyuan_snapshot_protocol.h
  - mad68pr_protocol.h (373B:1109), mad68_dual_trial_protocol.h (28E9:3265)
  - docs/current/MADLIONS_NANO68_PRO_2026-11-25.md, docs/current/MADLIONS_LAYOUTS.md,
    docs/firmware/madlions-titan68-turbo/STATIC_AUDIT.md
- RongYuan catalogue with platform per dev_id: https://github.com/dot-agi/ry5088-flasher
  (flasher/data/ry5088_devices.json: 291 ry5088, 31 yc3121, 53 yc3123 …)
- Epomaker HE75 V2 / TMR teardown (RY5088, PAN1080, RY2608 mux, GK8640/GK8642 sensors):
  https://hwbusters.com/peripherals/epomaker-he75-v2-tmr-review/4/
- Epomaker MagCore65 Lite teardown (Azoteq IQS9320 inductive):
  https://hwbusters.com/peripherals/epomaker-magcore65-lite-keyboard-review/4/
- Royal Kludge C96 HE review (web driver drive.rkgaming.com, 8 kHz): https://www.hlplanet.com/?p=7538
- Redragon K617M teardown (no chip named):
  https://gadgetoid.com/2025/11/03/redragon-fizz-black-k617m-60-hall-effect-mechanical-keyboard
- Existing Soul notes: docs/OTHER-BRANDS.md, CASE-FREE.md, AT32-KEY-FINDER.md,
  research/others.md, research/case-free-install.md, research/aula.md, research/attackshark.md

Not reachable from this container: drunkdeer-antler.com, drive.rkgaming.com, cdn.atk.pro,
bpcdn.atkgear.com (proxy 403), the GitHub API for LOVECHEN/nuphy-firmware (release pages and
downloads did work).
