# Big-brand analog keyboards: can they take Soul? (2026-12-16)

Scope: Razer, SteelSeries, Corsair, Logitech, Glorious, ASUS ROG, Endgame Gear, Cherry Xtrfy, HyperX, Pulsar,
Turtle Beach, Wooting (for comparison). Public sources only: open-source repos (cloned read-only to /tmp),
reviews, vendor pages. Nothing was run on any keyboard. No vendor binaries were run.
`[guess]` marks inference. "Not public" means no source was found, not that it is impossible.

Soul today builds for AT32F405, STM32F405 and STM32F446 (`soul68/fw/hardware/`). Every board below needs a new
chip port first, except where noted.

## Summary table

| Board | USB IDs (VID:PID) | Main MCU | Analog front end | Update route | Signed / encrypted? | Debug / readout lock | Way back to stock | Verdict |
|---|---|---|---|---|---|---|---|---|
| Razer Huntsman V3 Pro TKL | 1532:02A7 (8 kHz TKL: 1532:02EA is V3 HE Magnetic TKL 8K, see below) | **NXP LPC5528JBD64** (Cortex-M33, USB HS on-chip PHY) [R3] | Separate chip, "Talia T1 7203", **encrypted** firmware [R2] `[guess: same for TKL]` | Razer updater exe -> Razer bootloader 1532:110E (BLVER 2.0) [R2] | Main fw: plaintext Intel HEX, no signature found in the updater (Huntsman Mini, same bootloader family) [R2][R4]. Analog chip: encrypted (AES-ECB-like) [R2] | Not known. LPC55 CMPA/CFPA can permanently disable SWD and ISP [R2] | Razer's own updater, while Razer's bootloader is intact | Research project. Debug probe for development; case-free only in theory |
| Razer Huntsman V3 Pro (full) | 1532:02A6; 8 kHz: 02CF [R1] | `[guess]` LPC5528 as TKL | `[guess]` same | same | same | unknown | same | same |
| Razer Huntsman V3 Pro Mini | 1532:02B0, bootloader 1532:110E [R2] | NXP LPC55xx, "most likely LPC5528-class" (from firmware) [R2] | "Talia T1 60% 7203 App FW", 37 KB, encrypted; updated through `Ry_Online_Update_Dll` [R2] | as above | as above | unknown until opened [R2] | as above | same |
| Razer Huntsman V2 Analog / Mini Analog | 1532:0266 / 0282 [R1] | not public | not public | Razer updater | not known | not known | Razer updater | No data |
| Razer Huntsman V3 HE Magnetic (Mini / TKL 8K) | 1532:02E4 / 02EA [R1][R5] | not public | Hall, chip not public | Razer updater | not known | not known | Razer updater | No data (newest Razer, 2026) |
| SteelSeries Apex Pro (Gen 1, 2019) | 1038:1610 [R6] | **2x STM32F103** (VC + RC) [R7] | Hall via MCU ADC `[guess]` | SteelSeries GG, bootloader PID = app PID + 1 [R8] | GG ships **plaintext** 1 MB container (keyboard-app + lighting-app) [R9]. Signature: none found; CRC [R9][R10] | not checked | GG reinstalls (images ship inside GG) [R9] | Case-free **possible in theory**; needs STM32F103 port + GG update-protocol capture |
| SteelSeries Apex Pro 2024 (full, "Gen 3") | 1038:1640 / boot 1641 [R8] | `[guess]` same two-chip Gen 1 layout ("Gen 1 plus Gen 1 analog") [R8][R9] | same | GG | as Gen 1 | not checked | GG | As Gen 1 |
| SteelSeries Apex Pro TKL 2023 | 1038:1628 / boot 1629 [R8] | STM32 family (STM32 hardware CRC in profiles; exact part not public) [R8][R11] | Hall, OLED | GG, protocol `SSFWFIZZ`; firmware has a "Recovery" USB interface [R9] | Raw plaintext ARM image, app at 0x08009000 (36 KB bootloader below) [R9]. No signature found | not checked | GG | **Best SteelSeries candidate**: case-free if the GG bootloader takes any CRC-correct image (unverified) |
| SteelSeries Apex Pro TKL Gen 3 / 2024 | 1038:1642 (boot 1643), Cyber/Steel 1660/1662 (boot 1661/1663) [R8] | as TKL 2023 `[guess]` | Hall, OLED | GG `SSFWFIZZ` | plaintext raw image [R9] | not checked | GG | As TKL 2023 |
| SteelSeries Apex Pro Mini (wired) / Mini 2024 | 1038:161E / 1648 (boot 1649) [R8][R9] | **STM32L412RB** (128 KB flash, 40 KB RAM, FS USB) [R12] | Hall; IS31FL3743B LEDs; FM25Q128 SPI flash [R12] | GG | plaintext app image in GG [R9] | **RDP level 1 + PCROP + WRP** set at factory [R12]. SWD header under the space bar: 3V3, SWDIO, SWCLK, nRST, GND [R12] | **None after SWD route**: lowering RDP mass-erases; GG has only the app, not the bootloader [R12][R13] | Debug probe, keycap off (case stays shut). One-way. Or GG bootloader (untested) |
| SteelSeries Apex Pro Mini Wireless (Gen 1) | not in sources | **nRF52833** (USB, BT, keymap, LEDs) + **STM32G0** Hall scanner over SPI [R13] | STM32G0 keeps SteelSeries firmware + calibration [R13] | GG; nRF via SteelSeries update protocol [R13] | image has a SteelSeries CRC trailer; no signature found [R13] | nRF APPROTECT on; STM32G0 RDP 1 [R13] | **None** for the nRF (factory bootloader not in GG files) [R13] | Debug probe, keycap off. **Proven by a community ZMK port** (USB, BT, RT, RGB work) [R13] |
| SteelSeries Apex Pro TKL Wireless 2023 / Gen 3 | 1038:1630/1632, 1644/1646 [R6] | `[guess]` Nordic + STM32 like Mini WL (GG ships `-nordic-` and `-stm-` images) [R9] | | GG | plaintext images [R9] | unknown | GG | Unknown; follow Mini WL |
| Corsair K70 MAX (MGX) | 1B1C:1BC0 [R14] | **not public**. AXON "special microcontroller with 8MB of storage" [R15]. Related: K70 TKL CS = NXP LPC54605 [R16]; K65 Plus main MCU deliberately hard to identify [R17] | MGX Hall, chip not public | iCUE, or Corsair's browser Firmware Update Utility [R18] | not known (no public RE found) | not known | Corsair updater | Unknown today. Needs a PCB photo + an update capture |
| Corsair K70 PRO TKL / other MGX | not found | not public | | iCUE | not known | | | No data |
| Logitech G PRO X TKL RAPID | 046D:C35B [R6][R19] | not public | Hall, chip not public | G HUB, HID++ DFU | **Likely signed**: G HUB uses HID++ feature 0x00C2 "DfuControlSigned" [R20]; fwupd has a "requires signed firmware" class for Logitech [R21] | not known | G HUB | Impossible through the updater `[guess]`; no community work. Configure stock fw only |
| Logitech G515 RAPID TKL, PRO X2 RAPID | 046D:C363 (G515) [R19] | not public | | G HUB | likely signed | | | As above |
| Glorious GMMK 3 HE / Pro HE | 342D:E3D7-E3F4, 3794:B300-B33B [R22][R23] | **YiChip YC3121-L** + Nordic nRF52820 radio [R24] | Hall | Separate Glorious updater; HE boards' bootloader ID not in CORE [R23] | not known | not known | Glorious updater | Not possible: YC3121 is already "not possible" in Soul HE (OTHER-BRANDS.md); likely a RongYuan-family OEM `[guess]` |
| ASUS ROG Falchion Ace HFX | 0B05:1B7E [R25] | not public (Hall sensor on top of the PCB) [R26] | Hall | Armoury Crate; "Gear Link" web app [R27] | not known | not known | ASUS | No data |
| ASUS ROG Falchion Ace 75 HE | not found | not public [R27] | Hall | Gear Link | not known | | | No data |
| Endgame Gear KB65HE (+ 8k) | not found | not public | Gateron KS-37B magnetic | EGG software + fw on GitHub (fw 3.28) [R28] | not known | | | No data |
| Cherry Xtrfy MX 8.2 Pro TMR, K5 Pro TMR | not found | not public [R29] | **TMR** sensors (not Hall) [R29] | MagCrate | not known | | | No data; TMR needs different calibration |
| HyperX Origins 2 65 | 03F0:0CC2 (HP VID) [R30] | not public | magnetic in some versions `[guess]` | NGENUITY | not known | | | No data. HyperX Alloy Rise is a mechanical board with magnetic swap-plates, not analog `[guess]` |
| Pulsar PCMK 2 HE TKL | not found | not public | Hall | **UF2 drag-and-drop**: WebDRV opens drive `PULSARUF2`, copy a `.uf2` [R31] | not known; UF2 loaders are often unchecked `[guess]` | not known | Pulsar's `.uf2` from its site [R31] | **Promising, case-free** if the UF2 loader is unchecked. Needs one board + the stock `.uf2` |
| Turtle Beach Vulcan II TKL Pro | not found | "32-bit ARM Cortex M3" (spec sheet only) [R32] | Hall | Swarm II | not known | | | No data |
| Lamzu / Wooblade HE | — | — | — | — | — | — | — | Nothing public found |
| Wooting 80HE (reference) | 31E3:140x | **GD32F425** + USB3300 HS PHY [R33][R34] | Hall on 16:1 muxes into ADC0 [R34] | Wootility; bootloader 0x08000000-0x08007FFF, never overwritten; key-combo entry at plug-in [R34] | **No** (bootloader verifies nothing) | n/a | Wootility reinstalls | **Case-free, proven** (openwoot runs daily) [R34] |

## Per brand

### Razer

- **Chips.** Huntsman V3 Pro TKL main MCU: NXP LPC5528JBD64, on a daughter board with the USB port. The review names
  an "IR sensor" for depth (analog optical, not Hall) [R3]. The V3 Pro Mini firmware is NXP MCUXpresso SDK 2.8.2 code,
  using LPC55-only blocks: USB1 HS device, HS PHY, ANACTRL, PMC [R2].
- **Analog.** On the Mini, the switches are read by a second chip. Its firmware is
  `Talia_T1_60%_7203_App_FW_v2.1.0_E888780F.enc`: 37 KB, encrypted, updated by `Ry_Online_Update_Dll_ouput_v1.0.1.dll`
  [R2].
  - `[guess]` "7203" + "Ry_Online_Update" point to a RongYuan RY7203-class part, the same family DrunkDeer uses
    (encrypted, see `case-free-install.md`).
  - A Soul port would keep that chip on Razer's firmware and talk to it over SPI/I2C as Razer's code does. That
    protocol is not reverse-engineered [R2].
- **Update path.** Razer `CustomerFWU2Point5` updater. Main firmware ships as plaintext Intel HEX; the reports use an
  XOR checksum; no signature, encryption or CRC was found in the updater. Whether the bootloader checks anything is
  unknown [R2][R4].
  - The V3 Pro Mini app is linked to run from SRAM at 0x20000000, apparently copied there by Razer's bootloader [R2].
- **Danger.** On the Huntsman Mini, the Razer bootloader read command `0x10/0x83`, sent outside an update, made the
  bootloader erase its own vector table. The board was dead until SWD [R4]. Never send it.
- **Community.** Almo7aya/qmk-razer runs QMK on the older Huntsman Mini (STM32L151) [R4]:
  - SWD first install through the unpopulated J1 pads; RDP was 0 on that unit.
  - The SWD backup is the only way back to stock.
  - Razer's bootloader is replaced by a shim that jumps to ST ROM DFU.
  - The V3 Pro Mini is "not supported, no port planned" [R2].
- **What a Soul port needs.**
  - An LPC55 port: TinyUSB has LPC55 HS `[guess: libhmk would need the IP3511 HS driver]`.
  - Reverse-engineering of the analog-chip link.
  - Opening the case to look for SWD and check the CMPA lock.
  - Losses until done: 8 kHz, Razer analog/gamepad modes [R2].
- **Verdict:** research project, not a product feature.

### SteelSeries

- **GG ships plaintext firmware.** 313 `.bin` files live in `GG\apps\engine\firmware\<id>\` [R9]:
  - Apex Pro TKL 2023/2024 and Apex Pro Mini: raw Thumb images.
  - Gen 1 Apex Pro: a flat 1 MB container (`a5 a5 01 00` header) holding `keyboard-app.bin` and `lighting-app.bin`.
  - "Not a compressed or encrypted format" [R9].
- **Bootloader.** Each keyboard has a bootloader PID = app PID + 1 (1629, 1641, 1643, 1649, ...) and an update
  transport (`SSFW`, `SSFWFIZZ`, `SSFWLEGACY`) [R8].
  - SteelSeries mouse firmware "checks firmware integrity with CRC32, but no cryptographic firmware signature check
    was found"; steelpatcher flashes modified images [R10].
  - Keyboards were not tested the same way: unverified.
- **Apex Pro Mini (wired):** STM32L412RB.
  - SWD 2.54 mm through-hole header under the space bar.
  - Factory RDP level 1 ("BB") plus PCROP and WRP. Zephyr's procedure clears them, which wipes the chip [R12].
  - The Zephyr board is "not actively maintained" and has no LED driver [R12].
- **Apex Pro Mini Wireless:** a community ZMK port replaces only the nRF52833 [R13]:
  - The SteelSeries STM32G0 Hall scanner keeps its firmware and factory calibration; its SPI protocol is documented.
  - USB, Bluetooth, adjustable actuation, rapid trigger, RGB and gamepad work.
  - The first install uses the Nordic SWD pads under the space bar (keycap off only).
  - Stock cannot be restored: APPROTECT, and the factory loader is not in GG's files. The scanner's RDP 1 means a
    mass erase if touched.
  - An experimental USB installer goes through the stock SteelSeries update protocol (SteelSeries CRC trailer, no
    signature step). It has never been run end-to-end [R13].
- **Verdict:**
  - TKL 2023/Gen 3 is the most promising big-brand target. Plaintext images and a separate bootloader that GG can
    always restore (as long as it is not overwritten) give a Wooting-style case-free route **if** the bootloader
    accepts a CRC-correct foreign image.
  - Next steps: a USB capture of a GG update, the exact MCU from a PCB photo, and an STM32 port of Soul for that part.
  - The Mini is a keycap-off debug-probe job and one-way.
  - "Keep the scanner, replace the main chip" (the ZMK pattern) is the model for any two-chip board.

### Corsair (K70 MAX, MGX)

- PID 1B1C:1BC0 [R14].
- The MCU is not public. Tom's Hardware only says AXON uses "a special microcontroller with 8MB of storage" [R15].
- Corsair's other recent boards use NXP: the K70 RGB TKL CS uses an LPC54605 [R16]. On the K65 Plus the main MCU was
  "hard to identify" [R17].
- Updates go through iCUE or Corsair's browser updater [R18]. No public reverse-engineering of the update format or
  signing was found.
- **Verdict:** unknown. Treat as not possible until someone posts a PCB photo and an update capture.

### Logitech (PRO X TKL RAPID, G515 RAPID, PRO X2 RAPID)

- PIDs 046D:C35B and C363 [R19].
- The MCU is not public. Firmware goes through G HUB over HID++ DFU. G HUB has feature 0x00C2 "DfuControlSigned"
  [R20], and fwupd tracks a Logitech class that "requires signed firmware" [R21].
- `[guess]` These boards use signed DFU.
- **Verdict:** impossible through the updater; unknown with a probe; no community work.
- The analog settings are reachable on stock firmware over HID++ feature 0x1B08 (OpenMouse) [R19].

### Glorious GMMK 3 HE

- TechPowerUp names a YiChip YC3121-L main MCU with a Nordic nRF52820 radio [R24]. Soul HE already lists YC3121 as
  not possible.
- The HE update tool is separate from CORE; its bootloader ID is not in CORE [R23].
- **Verdict:** not possible.

### ASUS ROG, Endgame Gear, Cherry Xtrfy, HyperX, Turtle Beach, Lamzu, Wooblade

- No MCU or update-format data was found [R25-R32].
- Cherry's boards use TMR sensors, not Hall [R29]: a different signal and different calibration.

### Pulsar PCMK 2 HE

- Updates are a UF2 drag-and-drop: WebDRV makes the board show a `PULSARUF2` drive and the user copies a `.uf2` from
  Pulsar's site [R31].
- `[guess]` If that loader checks only the UF2 family ID, this is case-free, and stock comes back by copying Pulsar's
  file.
- **Verdict:** the best unknown. Needs the stock `.uf2` (its family ID names the chip family) and one board.

## What "locked" means per chip, and the cost of the probe route

| Lock | Effect of the debug-probe route |
|---|---|
| STM32 RDP level 1 (Apex Pro Mini, Apex scanner) | Lowering it to 0 mass-erases flash: the bootloader, the app and the factory calibration are lost. Stock comes back only if the vendor's file covers the whole flash; GG's do not include the bootloader [R12][R13] |
| STM32 RDP level 2 | Permanent; no route. Not seen on these boards |
| nRF52 APPROTECT (Apex Mini WL) | ERASEALL through CTRL-AP wipes everything, then the chip is open. The stock bootloader is gone for good [R13] |
| NXP LPC55 CMPA/CFPA (Razer) | Can disable debug and ISP permanently; status unknown until opened [R2] |
| Encrypted helper chip (Razer analog chip, RongYuan RY7203) | Leave it on vendor firmware and drive it from the main MCU; Soul must speak its protocol |

**What is lost on each route:**

| Route | Lost |
|---|---|
| Case-free through the vendor bootloader | Nothing; the vendor updater restores stock |
| Probe route | Stock firmware (permanently unless the vendor publishes a full image), factory per-key calibration (re-calibrate), vendor-software control |
| Until Soul has drivers | Wireless (Nordic radios: Apex WL, GMMK 3, K65 Plus), OLED screens (Apex TKL), 8 kHz HS USB (Razer, Wooting) |

## Anti-cheat, warranty, tournaments

- **Warranty.** Replacing the firmware voids it (stated outright by qmk-razer [R4]). Opening the case or erasing an
  RDP/APPROTECT chip is visible to the vendor: the vendor updater stops recognising the board.
- **Vendor updaters can brick custom firmware.**
  - qmk-razer tells users not to accept Synapse updates [R4].
  - On SteelSeries, GG would try to "update" a board that still shows its PID.
  - Soul should not reuse a vendor's VID:PID unless it must, for the vendor's restore path.
- **Game rules.** Valve bans "Snap Tap"-style automation (SOCD / null binds) in CS2 on official servers (Aug 2024), and
  ESL followed [R35][R36]. This applies to Soul's features on any brand, stock or custom. It is a feature toggle
  question, not a firmware-brand one.
- **Anti-cheat.** No anti-cheat was found that inspects keyboard firmware. A board is seen as a USB HID device by its
  VID:PID `[guess]`.

## Recommended order for Soul (big brands)

1. **Wooting 80HE / 60HE+**: proven case-free (GD32 port). Prior notes are in `soul68/docs/research/case-free-install.md`.
2. **SteelSeries Apex Pro TKL 2023 / Gen 3**:
   - Capture one GG update (bootloader PID +1, `SSFWFIZZ`) and get the exact STM32 from a PCB photo.
   - If the bootloader takes a CRC-correct image, this is case-free with GG as the way back.
3. **Pulsar PCMK 2 HE**: inspect the public `.uf2` (family ID, base address) before buying a board.
4. **SteelSeries Apex Pro Mini (wired)**: keycap-off SWD, one-way. Only for owners who accept losing stock.
5. **Razer V3 Pro family**: LPC55 port plus reverse-engineering of the encrypted analog chip's link. Not now.
6. Corsair, Logitech, ASUS, Endgame, Cherry, HyperX, Turtle Beach: no data, or signed. Offer configuration of the stock
   firmware instead. Open protocol codecs exist for Razer, SteelSeries, Logitech, Glorious and Wooting in
   OpenMouse-Project/keyboard-protocol [R37].

## Sources

- [R1] OpenRGB RazerDevices.h; openrazer `driver/razerkbd_driver.h` — https://github.com/openrazer/openrazer/blob/master/driver/razerkbd_driver.h ; https://gitlab.com/CalcProgrammer1/OpenRGB
- [R2] qmk-razer, `huntsman-v3-pro-mini/NOTES.md` — https://github.com/Almo7aya/qmk-razer
- [R3] Quasarzone Huntsman V3 Pro TKL review ("[MCU] NXP LPC5528JBD64") — https://quasarzone.com/bbs/qc_qsz/views/1616628
- [R4] qmk-razer README and `huntsman-mini/docs/razer_bootloader_protocol.md` — https://github.com/Almo7aya/qmk-razer
- [R5] OpenRGB `RAZER_HUNTSMAN_V3_HE_MAGNETIC_MINI_PID 0x02E4`; openrazer `HUNTSMAN_V3_HE_MAGNETIC_TKL_8KHZ 0x02EA` (as R1)
- [R6] OpenRGB `SteelSeriesDevices.h` (VID 0x1038, Apex Pro PIDs); OpenRGB Logitech HID++ 2.0 controller (0xC35B) — https://gitlab.com/CalcProgrammer1/OpenRGB
- [R7] TechPowerUp, SteelSeries Apex Pro review, page 4 (STM32F103VC + STM32F103RC) — https://techpowerup.com/review/steelseries-apex-pro-keyboard/4.html
- [R8] steelseriesgg-rs `docs/development/gg-keyboard-apis.md` (fw_update transports, bootloader PIDs) — https://github.com/Ven0m0/steelseriesgg-rs
- [R9] steelseriesgg-rs `docs/development/firmware-notes.md` (GG firmware images, load bases, Gen 1 container) — https://github.com/Ven0m0/steelseriesgg-rs
- [R10] steelpatcher README (CRC32 only, no signature, on a SteelSeries mouse) — https://github.com/hurryman2212/steelpatcher
- [R11] OpenMouse `docs/steelseries-support.md` (STM32 CRC in the 0x1628 profile) — https://github.com/OpenMouse-Project/keyboard-protocol
- [R12] Zephyr board doc, SteelSeries Apex Pro Mini — https://docs.zephyrproject.org/latest/boards/steelseries/apex_pro_mini/doc/index.html
- [R13] Ripthulhu/steelseries-apex-pro-mini-wl-zmk README, `docs/HARDWARE.md`, `docs/BOOTLOADER.md`, `installer/README.md` — https://github.com/Ripthulhu/steelseries-apex-pro-mini-wl-zmk
- [R14] OpenRGB issue #3783 "CORSAIR K70 MAX RGB" (1b1c:1bc0) — https://gitlab.com/CalcProgrammer1/OpenRGB/-/issues/3783 ; ckb-next #1090 — https://github.com/ckb-next/ckb-next/issues/1090
- [R15] Tom's Hardware K70 MAX review — https://www.tomshardware.com/reviews/corsair-k70-max-rgb
- [R16] TechPowerUp K70 RGB TKL Champion review p5 (NXP LPC54605) — https://techpowerup.com/review/corsair-k70-rgb-tkl-champion-series-keyboard/5.html
- [R17] TechPowerUp K65 Plus Wireless review p4 — https://techpowerup.com/review/corsair-k65-plus-wireless-mechanical-keyboard/4.html
- [R18] Corsair Firmware Update Utility article — https://corsair.com/explorer/gamer/accessories/corsair-firmware-update-utility-everything-you-need-to-know
- [R19] OpenMouse `src/logitech/index.ts`, `docs/logitech-support.md` (C35B, C363, feature 0x1B08) — https://github.com/OpenMouse-Project/keyboard-protocol
- [R20] OpenLogi, HID++ feature 0x00C2 DfuControlSigned — https://openlogi.org/hidpp/features/x00c2-dfu-control-signed
- [R21] fwupd logitech-hidpp plugin README (`is-signed`: "Device requires signed firmware") — https://fwupd.github.io/libfwupdplugin/logitech-hidpp-README.html
- [R22] OpenMouse `docs/glorious-support.md` — https://github.com/OpenMouse-Project/keyboard-protocol
- [R23] Wheelguard `docs/gmmk-protocol.md` (bootloader IDs, HE updated by a separate tool) — https://github.com/djshiye/wheelguard
- [R24] TechPowerUp GMMK 3 Pro HE Wireless review p4 (YiChip YC3121-L, nRF52820) — https://techpowerup.com/review/glorious-gmmk-3-pro-he-wireless-keyboard/4.html
- [R25] g-helper issue #3600 (0B05:1B7E) — https://github.com/seerge/g-helper/issues/3600
- [R26] TechPowerUp Falchion Ace HFX review p3 — https://techpowerup.com/review/asus-rog-falchion-ace-hfx-hall-effect-keyboard/3.html
- [R27] Profesional Review, Falchion Ace 75 HE — https://www.profesionalreview.com/2026/02/19/asus-rog-falchion-ace-75-he-review/
- [R28] EndgameGear/KB65HE releases — https://github.com/EndgameGear/KB65HE/releases
- [R29] TechSpot Cherry Xtrfy MX 8.2 Pro TMR review — https://www.techspot.com/review/3083-cherry-xtrfy-mx-pro-tmr/
- [R30] OpenRGB HyperX Origins 2 65 detector (HP VID 0x03F0, PID 0x0CC2) — https://gitlab.com/CalcProgrammer1/OpenRGB
- [R31] Pulsar support, PCMK 2 HE TKL firmware update — https://support.pulsar.gg/support/solutions/articles/67000739353-how-to-update-the-firmware-
- [R32] APH Networks, Turtle Beach Vulcan II TKL Pro — https://aphnetworks.com/index.php/reviews/turtle-beach-vulcan-ii-tkl-pro
- [R33] TechPowerUp Wooting 80HE review p4 (GigaDevice MCU, W25Q64JV, SMSC 3300 HS PHY) — https://techpowerup.com/review/wooting-80he-hall-effect-analog-gaming-keyboard/4.html
- [R34] Mewski/openwoot README and `docs/hardware.md` — https://github.com/Mewski/openwoot
- [R35] PC Gamer, Valve bans Snap Tap in CS2 — https://pcgamer.com/games/fps/valve-says-weve-decided-to-draw-a-clear-line-and-bans-snap-tap-keyboard-automation-from-counter-strike-2
- [R36] Sportskeeda, CS2 and ESL ban — https://www.sportskeeda.com/esports/what-snap-tap-cs2-esl-ban-it
- [R37] OpenMouse-Project/keyboard-protocol README — https://github.com/OpenMouse-Project/keyboard-protocol

Not read (fetch limits): the GMMK 3 Pro HE TechPowerUp page on www (robots), so the non-www copy was used; the
Overclockers Club K70 MAX pages (robots); fwupd discussion #10308 on the SteelSeries updater (GitHub API not enabled
here).
