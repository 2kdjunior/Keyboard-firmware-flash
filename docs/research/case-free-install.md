# Installing Soul without opening the case: research (2026-12-15)

Four research passes, public sources only, nothing run on a keyboard.

## Verdict per keyboard

| Keyboard | Case-free route | Way back to stock | Risk left |
|---|---|---|---|
| MadLions V2 (MAD68 HE V2, MAD60 HE V2) | Yes: MadLions' own updater, same file format as V1 (erase counts 2 KB pages, app at 0x08010000). Leiifa60-HE did stock -> custom -> stock on a real MAD60 HE V2 | Stock file from the MadLions/ATK hub, through the same updater | A Soul build that hangs after USB works, or a damaged first page: needs the BOOT pad. Settings + calibration are wiped by entering the updater (recalibrate) |
| RongYuan boards (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker...) | Yes: RongYuan's own updater 3151:502A, plain image after a 512-byte "AT32F405 8KMKB" header, no signature | Only 34 of 291 models have a stock image on RongYuan's server (MonsGeek FUN60 family yes; most Attack Shark, Ajazz, Epomaker, Akko 5075B no). Others: one-way unless the maker's support sends an updater | A Soul build that hangs before it can re-arm the updater: BOOT pad (a real M1 V5 was bricked this way by someone else's firmware). Needs a "dead man's switch" |
| NuPhy Air75 HE (AT32F405) | Yes: NuPhy's updater 19F5:6F10, proven by open-air75he with a dead man's switch | NuPhy's updater | Same as RongYuan |
| Wooting 80HE / 60HE+ | Yes: Wooting's bootloader, never overwritten, has a key-held-at-plug-in entry. openwoot runs on the 80HE | Wootility | Lowest of all. Needs a GD32 port of Soul |
| Keychron / Lemokey HE | Reset button under the spacebar keycap (keycap off, no case opening) -> chip's own DFU | Keychron's files | Low. Needs an STM32F401 port |
| DrunkDeer A75 Ultra/Master | Probably (NXP ROM updater, plain images) | unknown | Needs an NXP port; unconfirmed |
| AULA HERO HE (Bytech) | Maybe (no signature) but the update protocol is not public | hubx.pro | Needs a capture of one update |
| DrunkDeer A75/G65, AULA W669, ATK BITYUAN/ARBITER, Razer, Corsair, SteelSeries | No (encrypted, unknown chip, or SWD only) | | |

## Safety net to build into Soul (so a bad install goes back to the updater by itself)

- Image check at power-up (CRC over the image, first page), watchdog started before anything else, every fault handler sends to the updater (Leiifa's scheme, proven on MAD60 HE V2).
- "Dead man's switch": the updater request is armed at every start and only cleared once the PC has set the keyboard up over USB. Any hang before that = back in the updater on the next plug-in (NuPhy route, proven).
- Trial start after an install: Soul HE must confirm within 60 s or the next start goes to the updater.
- Never write below the app start; never touch RongYuan calibration (0x08032000) or the MadLions bootloader.
- After Soul starts it can read the whole chip (bootloader, calibration) and save it, and can jump to the chip's own recovery mode from software (no BOOT pad) for a full byte-for-byte restore.

What stays uncovered: a crash in the first few instructions, or a Soul bug that keeps USB alive but stops answering. Those need the BOOT pad.

---

# MadLions V2 (AT32F405) via stock updater — notes (2026-12-15)
L = /tmp/research/Leiifa60-HE @a4d84d9. LB = L/firmware/libhmk/src/hardware/at32f405xx/board.c.

## 1 How Leiifa gets on
- Stock DuckBread bootloader, own hidapi/WebHID flasher (not the hub.f.gg page). Hardware PASS: stock->custom->stock, ROADMAP.md:117-120.
- File = V1 container: 14 B BE hdr + image + BE u32 (0x55555555 - bytesum). Custom file hdr = 373B:1122 / 373B:210D, ver BCD 02 13 (stock app PID is used, not 1123), src/iap.rs:552-593. No signature or encryption (binary-analysis.md:42-46).
- IAP: VID 373B, boot 210D (MAD60 V2 Ultra), HID usage 0xFF/0x01, 64 B reports, byte63 = OR(0..62), iap.rs:1131-1297:
  AA 01 <BE pages> <BE 0x08010000>; AA 02 <BE pages> <base>. This differs from V1: the count is 2 KB pages, not 128 KB sectors.
  Wait pages*20 ms. AA 03 addr idx len last data[<=54] per 2 KB page. ACK: rep[1]==03 && rep[63]==pkt[63]. AA 96 resets.
  Leiifa waits 1.2 s after opening the device.
- App base 0x08010000. Max size: stock 176 KB (to 0x0803BFFF); Leiifa custom 120 KB (WL at 0x0802E000), iap.rs:115-117.
- Boot PIDs: MAD60 V2 1120/1121/1122 -> 210B/210C/210D. The hub JS says 210B for all three; the file header says 210D (hardware-and-gpl-findings.md:21).
  MAD68 V2 1123->210E, 1124->210F, 1125->2110 (OpenMAD devices.py:117-143). 1125/2110 comes from the MAD68HEV2 V103 file header (findings:17).
  Leiifa's custom app uses PID 0x1123, which collides with stock MAD68 HE V2 (keyboard.json:5-9).

## 2 Bootloader entry
- Flag: 0x96969696 at 0x20017FFC. The bootloader checks it after reset.
  Leiifa sets the flag, clears CRM rstfc, then SYSRESETREQ (LB:226-244). Verified on hardware (ROADMAP:118).
- From stock firmware: 32 B report 96 96 96 98 on 0xFF60/0x61 (iap.rs:1197-1201).
  - It wipes all EasyFlash keys and the QMK EEPROM before jumping (binary-analysis.md:199-209).
  - The V1 no-wipe variant 96 96 00 98 probably does not apply on V2: the dispatcher needs 96 96 96 first.
  - 96 96 96 96 jumps to the Artery ROM DFU 0x1FFFA400 (2E3C:DF11). It also wipes. Untested.
- No key-held-at-plug-in entry is known on V2 (findings:38). A broken app that hangs with USB up and keeps feeding the WDT means opening the case (BOOT0 = PF11/R8, or SWD J2; j2-boot0-pinout.md).
- Leiifa safety net (config.h:6-13, linker at32f405xc_mad60.ld:26-30):
  - RAM 0x20017FF0 crash cookie, 0x20017FF4 boot flags, 0x20017FF8 dfu, 0x20017FFC IAP flag. _estack = 0x20017FF0.
  - Page 0 (first 2 KB, ASSERT ld:63) holds: vectors, "MD60" header {magic, app_len, crc32, 0} (LB:208-222), Reset_Handler, and the reboot/CRC/fault code.
  - Reset_Handler (LB:293-324): disable IRQ, clear NVIC, VTOR = 0x08010000, CRC32 of the whole image (len/crc fields zeroed). Bad CRC -> flag+reset to the bootloader. It then restores VTOR after SystemInit.
  - NMI/HardFault/MemManage/Bus/UsageFault -> flag+reset (LB:351-364). main() returning or board_error_handler -> same.
  - board_init (LB:433-443): if cookie == 0xBAD0BEEF or the WDT reset flag is set -> bootloader.
    Otherwise it arms the cookie and starts the WDT (DIV64, reload 4095, ~4.4-6.5 s, LB:328-337).
  - The main loop feeds the WDT. The first tud_mounted() clears the cookie (main.c:104-117).
  - There is no boot counter: the first WDT reset or the first hang before USB mount goes to IAP.
  - The packer patches the CRC (tools/verify_firmware.py:224-268). The verifier rejects handlers outside page 0 and `b .` handlers (iap.rs:614-659).

## 3 What a custom app must keep
- Never write 0x08000000-0x08007FFF (bootloader) or 0x08008000-0x0800FFFF (stock EasyFlash).
  Leiifa's flash.c:28,68 refuses any erase/write below WL_BASE.
- Reserve the top 16 B of RAM (96 KB, not 102). Set VTOR yourself.
- Do not assume reset state: crm_reset, reset OTGHS (LB:27-73, 140-143). Leiifa: 168 MHz @1.2 V, PLL 12*56/4, PLLU /14. Stock: 196 MHz.
- USB = OTGHS internal HS PHY, PB14/PB15, 12 MHz HEXT, `"port":"hs"`. PA11/12 are not wired.

## 4 Stock file / what is lost
- Index: cdn.atk.pro/device/download/verb/firmwareFgg.json. API: api-hub-cloud.atk.pro/firmware/<vid dec 14139>/<boot dec>/<mark>/list. Files: bpcdn.atkgear.com/hub-cloud/file/<md5>.bin.
- MAD60 V2 Ultra: MAD60HEV2_旗舰版_V101.bin (mark mad60, sha 6e7a8ddb…, SHA256SUMS.txt). MAD68 V2 Ultra: MAD68HEV2_旗舰版_V103.bin.
- This sandbox's proxy blocks both hosts, so nothing was downloaded.
- What a flash loses:
  - Entering IAP from stock wipes EasyFlash: calibration (cal_rest/bot in ef_ar_cfg), actuation, switch types, DKS, SOCD, LEDs (binary-analysis.md:332).
  - libhmk's WL store (0x0802E000+) overwrites the stock QMK EEPROM at 0x0803C000 (keymap, macros).
  - Calibration is not factory-only: stock recalibrates. Leiifa restored stock fine from its JSON backup.
- The IAP has no read command, so the bootloader cannot be backed up over USB.

## 5 Wiring (MAD60 V2 only, L keyboards/mad60he-v2/keyboard.json:22-41, hw_map.h:52-65,181-208)
- ADC in B1, C5, A0, A1, A2, A3, A5, A6, A7: 9x NMUX1308 8:1 muxes, select PB3/PB4/PB5, invert_adc.
- Rails: VREFINT, PB0, PA4.
- AW20216S on SPI3 (PC10 SCK, PC11 MISO, PC12 MOSI, AF6), CS PC8, EN PC9. 18 CS x 12 SW.
- MAD68 V2 wiring is not documented anywhere seen.

## 6 Failures
- Cut mid-write -> stays in 210D: claimed (README:160), not tested on hardware. Recoverable with page-0 CRC.
- Bad image that faults or hangs before mount -> auto IAP: recoverable.
- Hang after mount with WDT fed, broken USB without a fault, or erasing the bootloader -> open the case.
- Wrong IDs, or a V1 image on V2 -> app never boots: only recoverable if page 0 has the net. A host-side ID check is a must.

---

# RY5088 vendor-bootloader (3151:502A) route for Soul AT32. Research notes (2026-12-15)
Abbreviations: FL=/tmp/research/ry5088-flasher, EZ=echtzeit monsgeek-akko-linux, MR=PlayerintheBUG/monsgeek-m1v5-recovery, BL=my disassembly of the IAP (EZ firmwares/2679-v402/flash_256k.bin[0:0x5000]; byte-identical to EZ 2949 dfu_dumps/bootloader_20k.bin and full_flash_v405.bin, so one IAP is shared by at least dev_ids 2679/2949/4211. The FUN60 IAP is not verified).

## 1. Image format
- Stream is written from 0x08005000, 64-B chunks, positional, raw (BL 0x80006d0-0x800075c). Last chunk 0xFF-padded.
- Header (512 B): ASCII "AT32F405 8KMKB" + 2 spaces, then zeros up to 0x200 (stock 2679/2949 images). No size, CRC, dev_id, version or signature fields. The IAP compares only the first **14 bytes** with the string at 0x080035F4 (BL 0x80012A0-0x80012BE, memcmp len 14).
- Vector table at 0x08005200 (512-B aligned, fine for 120 vectors).
- Integrity: START [BA C0 cnt16 size24], DATA×cnt, COMPLETE [BA C2 cnt16 sum24]. sum = byte sum of every sent byte incl. padding, &0xFFFFFF (BL 0x800055A-0x80005A4). Each chunk is read back. ACK [AB C2 .. 55|AA]. `size` is ignored.
- **No bounds check**: the write pointer just advances (BL 0x800072E). The host must cap the image at 0x23000 B (0x08005000-0x08027FFF, 140 KiB including the header), or it programs into config/calibration. There is no encryption and no signature. Cloud images are plaintext. Vendor ry_upgrade packages are AES-zip at rest and decrypted on the host (MR docs/09).
- Before jumping, nothing else is checked: no vector-table check, no CRC of the stored image. The mailbox is cleared on checksum OK even if the header is wrong. That is still safe, because a wrong header means the IAP stays in 502A.
- Transfer inactivity timeout: about 2000 ticks of TMR4, a few seconds (BL 0x800044C). It resets with the mailbox still set, so the board comes back in 502A.

## 2. Entry
- Only 2 conditions: mailbox@0x08004800==0x55AA55AA, or the chip-ID does not match (BL 0x8001298-0x80012CC). **No key-held entry, no GPIO read, no boot timeout window.**
- On entry the IAP erases 70 pages 0x08005000-0x08027FFF **before USB init** (BL 0x8000420). Success: erase mailbox page, reset (BL 0x8001322-0x8001336). Failure or timeout: reset with the mailbox kept.
- The IAP never erases its own code (code ends 0x0800371F; page 0x08004800 holds only the mailbox).
- **If an app with a valid header hangs or crashes before servicing 0x7F, only BOOT0 (ROM DFU 2e3c:df11) recovers.** This really happened: MR case-study/2026-12-03 (crash-looping app, case opened, BOOT1 pad + J2 3V3).

## 3. Good-citizen app
- The IAP does NOT set VTOR (no 0xE000ED08 in BL). The app must set VTOR=0x08005200 first. Stock does this too (MR docs/07:37).
- State the IAP leaves: PLL HEXT×72/1/4 = 216 MHz (HEXT assumed 12 MHz), AHB/1, APB2/1, APB1/2, flash wait states set, SysTick off, OTG clock off and reset, PRIMASK untouched, MSP from the app vector (BL 0x80014B0-0x800153E, 0x8001214-0x8001270). The BSP SystemInit (back to HICK, then reconfigure) is fine.
- Re-enter: unlock EFC, erase sector 0x08004800 only if not FF, program 0x55AA55AA, verify, NVIC_SystemReset. Stock does exactly this with 1000 retries, after erasing 0x08028000 and 0x08033800-0x08037000 (stock 2679 app 0x801313C-0x80131CE). The page is safe to erase. Guard the flash driver against any address <0x08005000 other than this one word.
- FL's own custom fw does NOT write the mailbox: the 0x7F handler only resets (FL firmware/common/vendor_proto.c:425-430, main.c:189). Its .bin also has no header, so ry-flash rejects it (FL flasher/src/proto.rs:83-93). It is "bring-up pending" (FL CONTRIBUTING.md:293). Do not copy it as-is.
- Keep out of 0x08032000-0x080337FF (ADC rest/pressed tables + key-class page; MR docs/06:36-40).
- libhmk default wear-leveling region = top 72 KB (0x0802E000-0x0803FFFF; libhmk scripts/make.py:119-122). This overlaps calibration, so move it to 0x08028000-0x08031FFF or 0x08037800-0x0803FFFF.
- Implement the vendor 0x8F GET_INFOR (stock dev_id) and 0xC5/0x7F on VID 3151 usage page 0xFFFF, so that the stock tools can still restore the board.
- PAN1080 has its own flash (MCUBoot + app; EZ docs/HARDWARE.md:35-61). It is an SPI3 slave (PB3/4/5, CS PA15, INT PD2; FL docs/hardware.md:174-192, not verified). No AT32-controlled reset line has been found. For wired-only firmware, keep CS high and the pins idle. Do not touch it.

## 4. Backup
- The IAP has no read command (EZ docs/HARDWARE.md:162). No stock flash-read command is known: EZ added peek/poke only as a patch.
- Cloud: POST api2.rongyuan.tech:3816/api/v2/get_fw_version {dev_id} (FL docs/cloud-api.md). The manifest lists **34 of 291** RY5088 dev_ids. Attack Shark 2/29, Ajazz 0/17, Epomaker 0/9, Akko 2/17 (no 5075B HE), MonsGeek 9/31 (FUN60 yes; M1/M2/M3 V5 no). Newer units (4211, VID 38ee) exist only as encrypted ry_upgrade packages from support, which do reflash from 502A (MR docs/09).
- After flashing, a running custom app can read all 256 KB (FAP=0xA5 on the keyboard; EZ HARDWARE.md:279). It can also jump to the ROM DFU at 0x1FFFA400 (libhmk src/hardware/at32f405xx/board.c:161-198; restore HICK first, because the IAP left the PLL on). Then run dfu-util -U.
- What is lost: the stock app and the 0x08028000 config header + per-key blocks 0x08033800-0x08037FFF (wiped by stock 0x7F). Keymaps 0x08028800+ and calibration survive. Back up before the custom app writes its own storage.

## 5. Hardware
- FUN60 Ultra 2307: one ADC (PA2/ch2), 8:1 mux PC6-8, CD4017-style counter PA4/5/6, 14×6, PF7 enable, WS2812 SPI2 PA10, 61 LEDs (FL profiles/2307.toml; not verified on hardware).
- M1 V5 TMR 2949: 15 ADC channels by DMA (PA0-5, PB0-7, PC0; ch14 = battery), 8-row mux, 82 LEDs, PC13 charger, PB10 (EZ HARDWARE.md:63-75).
- At least 2 front-end topologies. 291 dev_ids, PCB count unknown. Normal PIDs 5029/502D/502F/5030/5033 and other VIDs (374A VKMS, 046A Cherry, 379A, 38EE). Verify that the IAP PID is 502A per model.

## 6. Failure → recovery without opening the case
- Transfer error, unplug or bad checksum: stays in 502A; reflash. OK.
- Image without a valid header: stays in 502A. OK.
- App hangs before USB, or 0x7F is missing or broken: **BOOT0 only**. Mitigations: an early boot-attempt counter in its own flash page (3 failed boots → write mailbox), IWDG enabled in Reset_Handler, HardFault → count/mailbox.
- Watch out on battery boards: unplugging may not reset the MCU.
- App erases or programs below 0x08005000 by bug: **BOOT0 only**. Use a software guard. Do not touch the USD/EPP option bytes (FAP change = mass erase).
- Calibration overwritten: recalibrate. Stock restore is possible only for cloud or vendor-package models. Without a stock image, flashing is one-way except through support packages.

---

# Other HE brands: is there a way to flash without opening the case? (2026-12-15)

This extends `soul68/docs/research/*.md`. RongYuan 502A and MadLions V2 are left to the other agents.
Nothing was run on hardware. Repos were cloned to /tmp/research/oth and /tmp/research/keychron-qmk.
The ATK CDN (bpcdn.atkgear.com) is blocked here (HTTP 403).

| Board | Chip | Updater VID:PID / protocol | Signed? | Entry that survives a bad app | Stock firmware | Open project | Case-free? |
|---|---|---|---|---|---|---|---|
| Wooting 80HE | GD32F425 | 31E3:140F, Wooting factory bootloader (HID: 7-byte feature cmds `DF DB`, 256-byte blocks, CRC-24) | No ("bootloader verifies nothing") | **Yes**: hold top-right key + Right arrow at plug-in (in the bootloader) | Wootility; restore works | Mewski/openwoot (runs on hardware) | **YES, proven** |
| Wooting 60HE+ | GD32F303 | 31E3:132F, same family (64-byte reports, Unlock `0xFFAAFFBB`) | No (a patched image was flashed) | Yes (bootloader reason bit 0 = "restore key combination") | `wootility.io/api/fw/get_update_data?device=9&...` | iris8721/wooting-spoof, openwoot (not on hw) | **YES** |
| NuPhy Air75 HE | AT32F405 | 19F5:6F10, NuPhy IAP (64-byte reports, cmds 80-84) | No | **No key entry.** Flag sector and "valid" marker only. Custom fw uses an "armed boot" dead-man flag | NuPhy updater | androettop/open-air75he (GPL, ships) | **YES** (safety must be built into our fw) |
| Keychron/Lemokey HE (F401) | STM32F401 | 0483:DF11 ROM DFU | No | Esc = QMK bootmagic (**app**). Reset button under the spacebar keycap held at plug-in = ROM DFU (**survives**) | Keychron HE firmware page | Keychron QMK (GPL) | **YES** (keycap off, not the case) |
| Keychron 8K / C-Pro 8K | AT32F405 (C-Pro 8K confirmed; Q HE 8K likely) | 2E3C:DF11 ROM DFU, entered via QMK `at32-dfu` jump | No | Same reset button (likely) | same | Keychron QMK `c3_pro_8k` | likely YES |
| DrunkDeer A75 Ultra / Master | NXP LPC55xx-class (ROM ISP 1FC9:0021) | normal: HID via "DualBankBoot"; fix mode: `blhost -u 0x1FC9,0x0021` erase-all, write 0x0 and 0x10000 | No (plain Cortex-M images) | ROM ISP is in ROM; how "fix mode" is reached is unknown | DrunkDeer updater zip (deerios/DrunkDeerFirmware) | none | **promising** |
| DrunkDeer A75/G65/G60/G75 | RongYuan "RY7203" (part unknown) | 352D:1101, Ry_Online_Update | **Encrypted** (`encryption_en=1`, ECB-style blocks) | unknown | updater zip | none | no (needs key) |
| AULA HERO HE / FURYCUBE M68HE v2 (Bytech) | Geehy APM32 | 314B:03EC "APM32 HID" (flash bootloader, 32 KB), GEEHY_USB_V2 | No signature. UUID password + UUID copy in header and trailer | Bootloader stays if image invalid; key entry unknown | `hubx.pro/api/v1/firmware/fetch?device_uuid=0x…&type=EXE` | furycube fix repo, OpenAula | possible; wire protocol not public |
| AULA W669 / Redragon K673 (2E3C:C365) | likely Artery (VID 2E3C, code 0x0801xxxx) | unknown; Authenticode-signed exe with raw 256 KiB image | image not encrypted | unknown | iLLumiPC/AULA exe | HallJoy (read-only) | unknown |
| ATK68 V2 (ARBITER) | WCH CH32V30x? (RISC-V, unverified) | 373B:2029 | unknown | unknown | api-hub-cloud.atk.pro `ATK68V2` | none | no (RISC-V) |
| ATK BITYUAN (EDGE, RS6, RS7 V2), VGN HE | 480 MHz chip, unidentified | 0x2xxx boot PIDs | unknown | unknown | `RS6`/`EDGE60` marks (CDN blocked here) | none | unknown |
| SteelSeries Apex Pro Mini | STM32L412 | Zephyr port uses SWD (header under spacebar) + RDP wipe | n/a | n/a | n/a | Zephyr board | no (stock lost) |
| Razer, Corsair | ? | vendor exe | no public RE found | ? | ? | none | no |

## Notes per brand

- **Wooting** is the best new find. Flash map: bootloader 0x08000000-0x08007FFF (80HE), app from 0x08008000, completion marker in the last page. Mailbox: RTC backup reg 0 = 0x504.
  - Stock app: feature cmd 2 with arg 0 resets into update mode.
  - Earlier notes said "not possible". That is wrong now.
  - Sources: openwoot docs/flashing.md, docs/hardware.md:30,65,160; wooting-spoof README.md §1-8, 268-270.
- **NuPhy:** bootloader 0x08000000 (20 KB), app 0x08005000. It boots the app only if:
  - the identity block at 0x08020000 = `f5 19 20 61 10 01 f5 08`,
  - the flag at 0x08020800 bit 0 = 0,
  - the marker `BC FA` is at 0x0803F802.

  The app enters IAP on packet `55 06 00 02 01 00 00 00 01`. Source: open-air75he docs/BOOTLOADER.md, TECHNICAL.md:9-44, RECOVERY.md. Air60/Halo HE are probably the same, not checked.
- **Keychron:** `bootmagic: true` (q1_he/info.json:12). The stock fw jump command is commented out (common/factory_test.c:448), so no software path to DFU. The Esc entry dies with a broken app; the spacebar button does not. Keychron's page says to remove the spacebar keycap, hold the reset button and plug in.
- **Software jump to ROM:**
  - QMK at32_dfu.c sets an SRAM magic and jumps to system memory.
  - The MadLions V2 stock fw has `96 96 96 96` → AT32 ROM DFU 0x1FFFA400. This is static analysis only, and it wipes calibration first (Leiifa60-HE research/firmware/binary-analysis.md:28,205).
  - RongYuan bootloader and apps (MonsGeek 2679 v402 and 2949 v405/v408 dumps) contain no 0x1FFFA400 literal, so they have no ROM jump. The MadLions V1 stock 1.01 has none either.
  - Implication: any app we install through 502A can jump to 2E3C:DF11 itself. ROM DFU is then reachable without opening the case for as long as our app runs.
- **Generic:** no commercial HE board with UF2 was found. koendv/at32f405-uf2boot exists, but it needs ROM DFU once to install. The Artery ROM offers USB DFU, not HID.

---

# Soul AT32 behind vendor bootloaders: fail-safe, layout, backup (2026-12-15)

## Facts
- **RongYuan (RY):**
  - The mailbox 0x08004800 is page 9. The bootloader erases that page itself after a good flash, so the page should hold no boot code (still to confirm on a dump: all 0xFF apart from the mailbox).
  - DFU entry erases 0x08005000-0x08027FFF, so **every trip to update mode wipes the app**.
  - Page 10 (0x08005000) holds the header, the vectors (0x08005200) and the first 1.5 KB of code.
- **MadLions V2 (MLv2):**
  - IAP 0x08000000-0x08007FFF, EasyFlash (calibration) 0x08008000-0x0800FFFF, app at 0x08010000, flag 0x96969696 at 0x20017FFC.
  - The stock command 96 96 96 98 **erases the EasyFlash keys before it jumps**. 96 96 96 96 jumps to ROM DFU (Leiifa's static analysis; not checked on hardware).
- **AT32F405:**
  - SRAM is "96+6 KB" (the 6 KB is parity, set by a USD option bit). Both vendors use a 96 KB top, and at32f405-soul.ld links 102K, so **link 96K** for vendor targets.
  - 20 battery-domain BPR registers survive a system reset or WDT reset and are lost at power-off.
  - Reset flags are in CRM_CTRLSTS (POR, NRST, SW, WDT, WWDT, LP); RSTFC clears them.
  - The WDT runs on LICK (~40 kHz, 30-60 kHz) with a 12-bit reload and /4../256. USD bit FLASH->usd[2] can auto-start it.
  - EPP and sLib (code runs but can't be read) show in FLASH->epps and slib_sts.

## 1. Layers (all in Reset_Handler code pinned in the first app page, before .data/SystemInit, like Leiifa)
- **L1, rescue request** in BPR1 (a .noinit word as fallback, because vendor bootloaders may use the RAM). Do the vendor action, then reset:
  - MLv2: write the RAM flag.
  - RY: program the mailbox only if the word reads 0xFFFFFFFF and EPP is clear. **Never erase page 9.** Otherwise erase page 10, so the header is gone and the bootloader stays in DFU. That page is our own and gets erased on DFU entry anyway. Do it with IRQs off, running outside page 10.
- **L2, image CRC** against a header word. A half-written app means rescue (MLv2's IAP check is unknown; RY keeps the mailbox until its sum passes).
- **L3, WDT about 4 s, started before clocks.** WDTRSTF counts only if our BPR "armed" mark is set (the flags are sticky, as in V1).
- **L4, NMI and all faults:** set the BPR request and SYSRESETREQ. No flash work in fault context.
- **L5, failed-boot counter in BPR,** cleared at power-on. A boot counts as failed only if a host was seen (USB bus reset) but no SET_CONFIGURATION within 10 s, so a charger or KVM never triggers it (important on RY). Leave out the 2 s FS/HS port-swap resets; rescue after 2 full port cycles.
- **L6, trial boot after install:** if the PC never sends CONFIRM within 60 s, the next boot is a rescue. Catches an app that enumerates but is broken.
- **L7, manual:**
  - Esc at plug-in, once the wiring block exists.
  - Before a block exists: 3 quick power-on boots (<5 s each, one word logged per boot in a flash page).
  - The existing ROM DFU jump (0x1FFFA400): a case-free path that can write any byte.
- **Not covered:**
  - A crash in the few instructions before the WDT starts.
  - A corrupt vector page on MLv2, where DuckBread jumps to garbage → lockup → BOOT pad. On RY a missing header is caught.
  - A vendor USD WDT auto-start fighting the bootloader.
  - The vendor bootloader clobbering .noinit (why BPR comes first).

## 2. Code changes
- **`_soul` per target:**
  - RY: origin 0x08005200, the 512-byte header (copied from the cloud image at 0x5000) prepended, app below 0x08028000 (139.5 KB; Soul is 55.6 KB).
  - MLv2: origin 0x08010000.
  - Both: flash_kb 256, RAM 96K, stack top 0x20017FF0.
- **Data placement:**
  - RY: WL at 0x08028000-0x080317FF (the stock config, which stock wipes anyway; erase it on "return to stock"). Wiring page at 0x0803F800 if the dump shows 0x08037800+ blank, otherwise 0x08031800. Never touch 0x08032000-0x080377FF (calibration and magnetism).
  - MLv2: WL and the wiring page at the top (0x08034000+; this overwrites the stock QMK EEPROM at 0x0803C000, so back it up first). Never touch below 0x08010000. Whether DuckBread erases the whole slot is untested (check with a marker page).
  - limit_flash() needs wl_base and sa_page overrides. flash.c needs an address guard that refuses vendor ranges.
- **VTOR:** system_at32f402_405.c hard-codes VECT_TAB_OFFSET 0. Patch it like the STM32 template, or set VTOR again after SystemInit.
- **Clocks and USB:** quiesce like V1 first (NVIC ICER/ICPR, SysTick, reset OTGFS1/OTGHS/ADC/SPI/DMA). crm_reset() then leaves a PLL on HEXT safely. Hold D+ off for 20 ms so the PC re-enumerates the new VID:PID. Check 0x1FFFF7E0 against the linked size.
- **board_enter_bootloader:** becomes the vendor action. The ROM jump stays as a separate command.

## 3. Backup
- **RY:**
  - Download the full cloud image (header at 0x5000) **before** flashing.
  - Save keymap, macros, magnetism and LED over the vendor GETs (0x8A, 0x8B, 0xE5, 0x87/0x8C) **before** 0x7F, which wipes the config.
- **MLv2:**
  - 96 96 96 96 → ROM DFU → dfu-util upload of all 256 KB (if FAP is off): a complete copy. Soul can then go in at 0x08010000 from DFU.
  - **Never use 96 96 96 98.**
- **After Soul boots:**
  - Read the bootloader, calibration/EasyFlash, settings, USD, EPP, sLib and UID twice and compare. Save with a SHA.
  - Compare the bootloader against the cloud image's 0x0000-0x4FFF.
- **Restore without opening the case:**
  - Stock app: through the vendor updater.
  - Calibration, settings and bootloader, byte for byte: only through Soul's ROM DFU jump. Never write the bootloader from the app.
- **Not restorable:** sLib-hidden bytes, or anything once both Soul and the vendor updater are gone (BOOT pad only).

---
