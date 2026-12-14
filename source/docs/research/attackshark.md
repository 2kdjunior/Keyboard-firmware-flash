# Attack Shark Hall-effect keyboards: custom-firmware candidates

Researcher: attackshark swarm agent, 2026-12-14. Nothing was run, installed or flashed. Public repos were cloned for reading only, into a scratch folder (not kept).

## Short summary

- **Nearly every Attack Shark HE keyboard is a RongYuan (rongyuan.tech, also spelled "ROYUAN") "RY5088" board.** RY5088 is RongYuan's name for an **Artery AT32F405** (Cortex-M4F, 256 KB flash, 12 MHz crystal). Wireless boards add a **Panchip PAN1080** BLE/2.4 GHz co-processor. That is the same MCU family as MadLions V2, and libhmk already has an `at32f405xx` driver.
- **The same platform is used by MonsGeek (FUN60/FUN68/M1-M3 V5), Akko HE (5075B/5087B/MOD007/TAC75), AJAZZ (ALUX68, AK680 MAX), Epomaker (HE108, H60), Hator, VGN, Gamakay TK75 V5, Keydous, YUNZII, MSI, Cherry, Womier, Royalaxe, Skyloong and others.** The sharkfin registry has about 900 magnetic `ry5088_*` boards, 50 of them Attack Shark. So one Soul backend for this platform would cover far more than Attack Shark.
- **USB:** VID `0x3151` (a few newer boards use `0x39AB`). Normal-mode PIDs are `502D`, `502F`, `5029` and `5030`, and each PID is shared by many models. The only reliable model ID is the 16-bit **dev_id**, read with vendor command `0x8F` (GET_INFOR). The resident RongYuan bootloader enumerates as **`3151:502A`** with product string "USB KEYBOARD BOOT" and usage page `0xFF01`.
  - That 502A identity is confirmed on MonsGeek M1 V5 and FUN60.
  - For Attack Shark it is "likely": a deskthority user's bricked X68HE shows up as "USB Keyboard Boot", which matches that string.
  - The AT32 ROM DFU (`2e3c:df11`, entered with a BOOT0/BOOT1 pad) is the last-resort recovery.
- **Flash layout (shared across the platform):**
  - `0x08000000–0x08004FFF`: 20 KB RY bootloader.
  - Mailbox at `0x08004800`.
  - `0x08005000`: 512-byte header starting with "AT32F405 8KMKB".
  - `0x08005200`: application vector table.
  - `0x08028000+`: config and keymaps.
  - `0x08032000`: Hall calibration (kept across reflash).
  - Cloud images for Attack Shark X65HE, X68 MAX and X82 Pro HE contain this exact layout. HallJoy found bootloader → jump to `0x08005200` in the X82 Pro v503 image, and the chip-ID at `0x5000` in X65HE v309.
- **Update protocol (HID-DFU over 64-byte Feature reports, report ID 0):**
  1. In normal mode, send `C5 3A` (ISP prepare), then `7F 55 AA 55 AA` (enter bootloader). Bytes 0–7 must sum to `0xFF`. This step wipes config and writes the mailbox.
  2. In bootloader mode (`502A`), send `BA C0 <chunks u16> <size u24>`, then N raw 64-byte chunks starting at image offset `0x5000` (last chunk padded with `0xFF`), then `BA C2 <chunks> <sum24>`.
  3. Read the ACK with GET_REPORT: `AB .. status 0x55` means OK.
- **The update path is not signed or encrypted.** The only checks are a 24-bit byte sum and the "AT32F405 8KMKB" string at `0x08005000`.
  - Arbitrary images are accepted: patched stock firmware (monsgeek-akko-linux) and a from-scratch firmware (Krodity/fun60-custom-firmware, daily-driven on hardware) have both been flashed through it on MonsGeek boards.
  - So **Soul (libhmk) can very likely be flashed onto Attack Shark HE boards with no case opening.** Link it at `0x08005200` with the 512-byte header in front, and add the RY HID-DFU flasher to the Windows program.
- **Biggest risk: getting back to stock.** Entering the bootloader auto-erases the whole app region, and the RY bootloader has no documented read command.
  - Only **3 of about 50** Attack Shark HE dev_ids have a public stock image on the vendor cloud: X65HE 2268 v309, X68 MAX 2755 v504 and X82 Pro HE 2935 v503. The other 34 Attack Shark IDs HallJoy queried, and probably the newer ones too, return "Record not found".
  - Attack Shark support refuses to send firmware dumps (deskthority).
  - So unless the user first dumps flash over ROM DFU (opening the case and bridging the BOOT pad; MonsGeek boards ship unprotected, FAP=0xA5, but Attack Shark is unverified), flashing Soul is one-way for most models.
- **Non-candidates under the same brand:**
  - K85 dev 1466 is a magnetic board on YiChip YC3121, not AT32.
  - X65HE dev 1025 (`3151:4010`) is an old YiChip yc500-family entry.
  - Mechanical X8x/R96/X83 Pro variants use RongYuan RY6602/RY6609 or YiChip YC3123.
  - M36 HE and the AK029 (an Attack Shark x AJAZZ co-brand) are in no catalog I found, so their platform is unknown.
- **Correction to a public claim:** adapt-to-it/he-analog-gamepad calls the chip "Sonix" because of VID 3151. That is wrong. Sonix is VID `0x0C45`, and every firmware-level source says AT32F405.

## Platform facts in detail (from public sources)

| Item | Value | Source |
|---|---|---|
| MCU | Artery AT32F405 (marked "RY5088"), LQFP64, 256 KB flash, ~102 KB SRAM, 12 MHz HEXT, 216 MHz | ry5088-flasher docs/hardware.md; monsgeek-akko-linux docs/HARDWARE.md; Krodity/fun60-custom-firmware README (PCB "FUN60_PRO(5088-1049)-3M-RGB") |
| USB core | OTG_HS (internal HS PHY) on FUN60 Ultra and M1 V5. Note: older docs say OTGFS1, but the hardware-verified repos say HS. Needed for 8 kHz | fun60-custom-firmware README; monsgeek-m1v5-recovery docs/07, docs/08 |
| Radio (tri-mode) | Panchip PAN1080 over SPI3 (PA15 CS, PB3/4/5, PD2 IRQ). 2.4 GHz dongle is a separate AT32F405 board ("8K-DGKB", PID 5038, boot 5039) | ry5088-flasher hardware.md |
| Analog front end (FUN60 Ultra reference only) | 1 ADC channel PA2; row mux PC6/PC7/PC8 (8:1); CD4017 column counter PA4/PA5/PA6; 14x6 matrix. M1 V5 instead uses 15 direct ADC channels + 8-row mux. **Attack Shark pin maps: unknown** (per-board) | ry5088-flasher hardware.md; monsgeek-akko-linux HARDWARE.md |
| RGB | WS2812 via SPI2 MOSI PA10, DMA1 ch1, GRB (FUN60 reference) | ry5088-flasher hardware.md |
| Bootloader | RongYuan IAP, 20 KB @0x08000000, VID:PID 3151:502A "USB KEYBOARD BOOT", usage page FF01. Boot rule: stays in IAP if mailbox@0x08004800==0x55AA55AA or the chip-ID string @0x08005000 is wrong; otherwise VTOR=0x08005200 | ry5088-flasher docs/protocol.md; monsgeek-akko-linux docs/PROTOCOL.md §8; monsgeek-m1v5-recovery docs/02, docs/08 |
| ROM DFU | 2e3c:df11 "Artery-Tech DFU in FS Mode", BOOT pad to 3.3 V at plug-in; dfu-util dump/restore. M1 V5 keyboard FAP=0xA5 (readable) | monsgeek-m1v5-recovery docs/01, docs/04; monsgeek-akko-linux HARDWARE.md |
| Vendor normal-mode protocol | Usage page FFFF/usage 2, 64-byte Feature, report ID 0, byte7 = FF - sum(bytes 0..6). GET = SET \| 0x80. 0x8F = identity/dev_id. E5 FE 01 page = live travel (4 pages x 32 u16) | HallJoy research docs; ry5088-flasher protocol.md; sharkfin docs/PROTOCOL.md |
| Firmware cloud | POST https://api2.rongyuan.tech:3816/api/v2/get_fw_version {"dev_id":N} → GET /download/<file_path>. Raw DEFLATE or ZIP (firmwareFile.bin + optional radio image). No auth. **Port 3816 is blocked from this sandbox**, so not re-verified here | HallJoy ATTACK_SHARK_* docs; ry5088-flasher docs/cloud-api.md |
| Attack Shark driver/software | Web driver https://qmk.top/ (RongYuan iot driver). Desktop Electron "ATTACK_SHARK_V4_Setup" zips at https://download.attackshark.pro/ATTACKSHARK/<MODEL>/ATTACKSHARK<MODEL>.zip (e.g. X68HE, X68PROHE, X82PROHE, R68HE). Both use the same RongYuan firmware API | HallJoy ATTACK_SHARK_X68_HE_RECON / PRO_RECON / R68_PRELOG docs; product pages on attackshark.com |

## Model table

VID `0x3151` unless stated. "Update mode" for every RY5088 row is `3151:502A` (likely: confirmed platform-wide on MonsGeek/Akko, and the "USB Keyboard Boot" string was seen on a stuck X68HE; never captured from an Attack Shark board by a public source). ROM fallback is `2e3c:df11` for all of them.

Short source keys used below:
- [SF] = github.com/dniminenn/sharkfin app/src-tauri/data/devices.json + docs/BOARDS.md
- [RYF] = github.com/dot-agi/ry5088-flasher (flasher/data/ry5088_devices.json, docs/*)
- [HJ] = github.com/PashOK7/HallJoy docs/research/ATTACK_SHARK_FAMILY_2026-09-20.md and related ATTACK_SHARK_* docs
- [HAG] = github.com/adapt-to-it/he-analog-gamepad README.md
- [MAL] = github.com/echtzeit-solutions/monsgeek-akko-linux

| Brand | Model | Normal VID:PID (dev_id) | Update-mode VID:PID | MCU / platform | Update method / file format | Open firmware | Confidence | Source URLs |
|---|---|---|---|---|---|---|---|---|
| Attack Shark | X65 HE | 3151:502D (2268, `ry5088_sg9023_dm_8k_rt002`) | 3151:502A (likely) | AT32F405 RY5088. Cloud image v309 (117,852 B) contains "AT32F405 8KMKB" @0x5000 | qmk.top / V4 desktop → RY HID-DFU; raw-DEFLATE full image, slice @0x5000; unsigned, sum24 | None for this board. Platform: ry5088-flasher (MIT), fun60-custom-firmware, libhmk at32f405 driver | MCU **confirmed** (firmware image analysed); PID confirmed (catalogs) | [HJ] https://github.com/PashOK7/HallJoy ; [SF] https://github.com/dniminenn/sharkfin ; [RYF] firmware sha256 list has 2268 |
| Attack Shark | X65 HE (old entry) | 3151:4010 (1025, `attackshark_x65he`) | unknown | yc500-family (YiChip), not flagged magnetic | unknown | none | guess (catalog only) | [SF] |
| Attack Shark | X65 Pro HE | 3151:502F (2308), 3151:5030 (2938) | 502A (likely) | AT32F405 RY5088 (shared class, no image) | same as above; no public image | none | PID+dev_id 2308 **confirmed on hardware** (HallJoy tester log 26: identity 2308 @502F); MCU likely | [HJ] docs/current/ATTACK_SHARK_BLOCK_LOG26_2026-09-21.md |
| Attack Shark | X65 / X65 Ultra | 3151:5029 (2942); 3151:502F (4328 X65Ultra) | 502A (likely) | RY5088 (magnetic per catalog) | same | none | likely | [SF], [HJ] |
| Attack Shark | X60 HE / X63 HE | 3151:5029 (2929 `ry5088_nbd_mk666v2`); 3151:502D (4436 X63HE) | 502A (likely) | RY5088 | same | none | likely | [SF], [HJ] |
| Attack Shark | X68 HE | 3151:502D (2270, 2472, 2902) | 502A (likely; stuck unit shows "USB Keyboard Boot") | RY5088 (`ry5088_x68rt004_8k_dm`, `ry5088_x682_8k_dm`, `ry5088_x68v2_8k_dm`) | same; **no public image** (API: Record not found for all 3) | none | PID **confirmed** (he-analog-gamepad issue #8, works on 502D); MCU likely | [HAG] https://github.com/adapt-to-it/he-analog-gamepad ; [HJ] ATTACK_SHARK_X68_HE_RECON_2026-09-09.md ; https://deskthority.net/viewtopic.php?p=524385 |
| Attack Shark | X68 HE BR / X68 HE V2 | 3151:5029 (3957 `ry5088_zdm_x68he_1m_16k`); **39AB:9016** (4298 `ry5088_zdm_beat68_x68he_1m_ry1049es_w`) | 502A likely for 3151; unknown for 39AB | RY5088 | same | none | likely (catalog) | [SF] |
| Attack Shark | X68 Pro HE | 3151:502F (2370, 2901). Field unit: 3151:5030, product "X68PRO HE" (revision not in catalogs) | 502A (likely) | RY5088 | same; no public image | none | 5030 field PID **confirmed** by HAG author; catalog PIDs confirmed in vendor client; MCU likely | [HAG] TECHNICAL.md ; [HJ] ATTACK_SHARK_PRO_RECON_2026-09-12.md |
| Attack Shark | X68 MAX | 3151:502D (2755 `ry5088_sg9041_dm_8k`); 39AB:9016 (3796) | 502A (likely) | AT32F405 RY5088. Cloud image v504 (129,312 B) analysed | same; **public image v504** | none | MCU **confirmed** (image) | [HJ] ATTACK_SHARK_FAMILY_2026-09-20.md, ATTACK_SHARK_BANK_INIT_2026-09-20.md ; [RYF] sha256 list has 2755 |
| Attack Shark | X68 Ultra | 3151:5030 (2650, 2833) | 502A (likely) | RY5088 | same | none | likely | [HJ], [SF] |
| Attack Shark | X82 Pro HE | 3151:502F (2356), 3151:5030 (2935) | 502A (likely) | AT32F405 RY5088. v503 image: bootloader @0, app vectors @0x08005200, strings "AT32F405 8KMKB", "X82PROHE-1" | same; **public image v503 (2935 only)** | none | MCU **confirmed** (image) | [HJ] ATTACK_SHARK_PRO_REVIEW_2026-09-19.md, ATTACK_SHARK_BANK_INIT_2026-09-20.md |
| Attack Shark | X82 HE | 3151:5030 (3086), 3151:502D (4327) | 502A (likely) | RY5088 | same | none | likely | [SF], [HJ] |
| Attack Shark | X83 HE / X83 Pro (magnetic rev) | 39AB:9016 (4456 X83HE; 3886 X83PRO `ry5088_..._rt0_005`) | unknown (new VID) | RY5088 | same (assumed) | none | likely platform, update PID guess | [SF] |
| Attack Shark | X85 Ultra / X87 Ultra (magnetic revs) / X96 HE / X98 HE / X820 Pro | 5030 (2769, 2852, 2792, 2964, 3221); 502D (2660). Field X98 HE: 3151:5029 product "Gaming Keyboard" | 502A (likely) | RY5088 (catalog flags magnetic; some retail listings say mechanical) | same | none | likely; X98HE 5029 field PID **confirmed** by HAG #4 (conflicts with catalog 5030, so another revision) | [SF], [HJ], [HAG] |
| Attack Shark | Beat75 / K85 (RY revs) / K85 Pro HE | 5030 (2633); 502D (2552, 3334); 5030 (2978) | 502A (likely) | RY5088 | same | none | likely | [SF], [HJ] |
| Attack Shark | K85 (YiChip rev) | 3151:502D (1466 `yc3121_sg8948_dm_hall`) | unknown | **YiChip YC3121**, not AT32: not a libhmk target | RongYuan driver, different chip | none | likely (catalog) | [SF], [RYF] |
| Attack Shark | R68 HE | 3151:502D (3650 `ry5088_r68he_8k_dm`); field: 3151:5029 product "R68HE" | 502A (likely) | RY5088 | same; no public image | none | likely; PID conflict (catalog 502D vs HAG 5029) | [HJ] ATTACK_SHARK_R68_PRELOG_2026-09-24.md ; [HAG] |
| Attack Shark | R82 HE / R82 Pro HE | 3151:502D (2844); 3151:502F (2798) | 502A (likely) | RY5088 (`ry5088_zdm_r82_*`) | same | none | R82HE PID **confirmed** (HallJoy log 27: Windows "R82HE" 3151:502D) | [HJ] ATTACK_SHARK_R82HE_LOG27_2026-10-31.md |
| Attack Shark | R85 HE / R85 Ultra | 3151:5029 (3123); 3151:5030 (2968) | 502A (likely) | RY5088 (`ry5088_sg9047_*`) | same | none | R85HE PID **confirmed** (HallJoy log 28, HAG #17) | [HJ] ATTACK_SHARK_R85_LOG28_2026-09-24.md ; [HAG] |
| Attack Shark | R86 HE / R86 Pro / R86 Pro HE | 5029 (3909, 3973, 3910, 2982); 5030 (2793) | 502A (likely) | RY5088 | same | none | likely | [SF], [HJ] |
| Attack Shark | R98 HE / Pro / Pro HE / GT / Ultra | 5029 (3743, 3903, 3754, 4068); 5030 (3748, 3737) | 502A (likely) | RY5088 (`ry5088_sg_zyl_sg9097_*`) | same | none | likely | [SF], [HJ] |
| Attack Shark | R75 Pro HE | 3151:502F (2756 `ry5088_sg8995_3m_8k_1k`) | 502A (likely) | RY5088 | same | none | likely (one catalog) | [RYF] |
| Attack Shark | M36 HE (one-handed) | unknown | unknown | unknown ("custom high-frequency chip", 8 kHz) | official driver page only | none | guess | https://attackshark.com/products/attack-shark-m36he-one-handed-hall-effect-magnetic-switch-keyboard-5-layer-noise-reducing-8khz-polling-rate-for-pc-mac |
| Attack Shark x AJAZZ | AK029 | unknown | unknown | unknown (AJAZZ; AJAZZ HE boards in catalog are RY5088) | unknown | none | guess | https://attackshark.com/products/attack-shark-x-ajazz-ak029-wired-one-handed-gaming-keyboard |
| Sibling brands (same platform, for wider Soul coverage) | MonsGeek FUN60/68/75, M1-M3 V5 HE/TMR; Akko 5075B/5087B HE; AJAZZ ALUX68 Pro/Air; Epomaker HE108/H60; Hator; VGN; Gamakay TK75 V5; Keydous; YUNZII | 3151:5030/502D/5029/502F etc. (M1 V5 TMR app seen as 38EE:0040) | 3151:502A (**confirmed** MonsGeek M1 V5 / FUN60) | AT32F405 RY5088 (**confirmed** by teardown/PCB photos) | RY HID-DFU (**confirmed**: custom and patched images flashed on hardware) | ry5088-flasher (MIT, reference fw), Krodity/fun60-custom-firmware (hardware-verified), monsgeek-akko-linux patches | confirmed | https://github.com/dot-agi/ry5088-flasher ; https://github.com/Krodity/fun60-custom-firmware ; https://github.com/echtzeit-solutions/monsgeek-akko-linux ; https://github.com/PlayerintheBUG/monsgeek-m1v5-recovery |

Factory matrices: HallJoy extracted 128-slot (4 bytes each) factory key matrices from the vendor client for 37 Attack Shark dev_ids. These are logical slot↔key maps, useful for keymaps, not GPIO pin maps: HallJoy docs/research/attackshark-family-profiles-20260920.json, attackshark-layout-sources/*.json. W/A/S/D are slots 14/9/15/21, and modifier slots differ between revisions. Travel scale depends on firmware version: 10/mm before v0300, 100/mm from v0300, 200/mm from v0500. Ceilings are 700/730, or 350 for some switch types.

No Vial/VIA JSON exists for any Attack Shark HE board. The only VIA JSON is for AK068 (mechanical): github.com/vzhny/aks068-via. No public teardown photo names the chip on an Attack Shark HE PCB. The platform ID comes from firmware images and catalogs.

## Recovery paths

1. **Flash fails or is interrupted:** the board stays in the IAP bootloader (`3151:502A`) because the mailbox is not cleared. Reflash any valid image over HID-DFU. The dev_id can't be read in this state, so the user or program must choose the image.
2. **Stock image unavailable** (most Attack Shark dev_ids): open the case and bridge the BOOT pad to 3.3 V to get ROM DFU (`2e3c:df11`). With dfu-util you can dump, erase and write. You can only restore stock if a dump was taken *before* the first flash.
3. **IAP bootloader overwritten:** only ROM DFU or SWD (PA13/PA14) will recover it. Never write `0x08000000–0x08004FFF`. The bootloader binary is the first 20 KB of the public 2268/2755/2935 cloud images.

## Concrete next steps

1. **Build a Soul RY5088 target.** Reuse libhmk's `at32f405xx` driver from MadLions V2.
   - Linker FLASH origin `0x08005200`, VTOR offset `0x5200`, keep the app below `0x08025800`/`0x08028000`.
   - Prepend a 512-byte block at `0x08005000`. Copy it byte-for-byte from a stock image's `0x5000..0x51FF` rather than only writing the "AT32F405 8KMKB" string.
   - Put libhmk's wear-levelling/eeconfig at or above `0x08028000`, and stay clear of `0x08032000–0x08033000` (Hall calibration), so stock calibration survives.
   - Use OTG_HS, as the FUN60 hardware notes say.
2. **Make Soul firmware support return-to-stock.** It must implement vendor `C5 3A` + `7F 55AA55AA` (erase and write the mailbox page at `0x08004800`, then reset) and answer `0x8F` with the board's dev_id. That way the same Windows tool, or the vendor app, can reflash it.
3. **Add an "RY HID-DFU" flasher to the Windows program** alongside the MadLions AA-protocol one. Port it from ry5088-flasher (MIT, Rust) or monsgeek-akko-linux.
   - Pick the device by dev_id (`0x8F`), never by PID.
   - Refuse images without "AT32F405 8KMKB" at the header. This also blocks the "8K-DGKB" dongle images.
4. **Get stock images and pin maps.** From a machine that can reach `api2.rongyuan.tech:3816` (blocked here), download the 2268, 2755 and 2935 images.
   - Disassemble them (HallJoy gives handler addresses) to find the ADC channels, mux/counter GPIOs and the WS2812 pin for X65HE, X68 MAX and X82 Pro.
   - For every other model, a tester must do a ROM-DFU dump. That gives both a stock backup and the pin map.
5. **Answer one open question before shipping a one-click flash.** Does stock Attack Shark firmware have any flash-read or memory-read vendor command? If it does, Soul could back up the stock app over USB before the first flash; if not, the UI must warn that most models can't return to stock without opening the case.
6. **Confirm on one physical Attack Shark board** (the X65 Pro HE or R85 HE testers in HallJoy's network exist):
   - the IAP PID 502A and its "USB KEYBOARD BOOT" string;
   - FAP status (ROM DFU readable?);
   - HS vs FS USB;
   - a successful round trip with a public stock image (X68 MAX 2755 or X65HE 2268).
7. **Handle the 39AB-VID boards (X68 MAX 3796, X68 HE V2, X83 HE/Pro) separately** until their IAP PID is known. Exclude the YiChip (YC3121/yc500), RY6602/RY6609 and PAN1086 boards. M36 HE and AK029 need identification (lsusb plus a `0x8F` reply) first.
