# Wooting keyboards: can Soul go on them? (research 2026-12-16)

Public sources only. Nothing was run on any keyboard, nobody was contacted, and nothing was downloaded
and run. Two open projects were read from source: **Mewski/openwoot** (MIT, commit 0a2e4d0,
2026-11-28) and **iris8721/wooting-spoof** (commit 977f9c4, 2026-11-09). Wooting's own SDKs were read
too: **WootingKb/wooting-rgb-sdk** (b969abe, 2026-12-04) and **wooting-analog-sdk**.

The Wootility firmware API (`wootility.io`) is **blocked by this container's proxy** (HTTP 403), so
no stock file was opened here. Anything marked **[guess]** is an inference, not a published fact.

This builds on `soul68/docs/research/case-free-install.md` (Wooting rows at lines 152-171) and
`docs/OTHER-BRANDS.md`. Those docs are confirmed below, with these corrections:

- 60HE+ flashing is **proven on hardware by wooting-spoof**, even though openwoot still calls its
  update mode "unknown".
- 60HE v2 and 80HE+ are a separate, probably locked, class.
- The old AVR boards are out of reach.

---

## 1. Per-model table

All Wooting boards from the Lekker generation on use **VID 31E3**:

- The normal PID is a base plus a low-nibble "mode" (0, 1, 2 = keyboard / gamepad / XInput driver
  variants). Mask: `0xFFF0`.
- The update-mode (factory bootloader) PID is **base | 0x0F**.
- Sources: [S3], [S4], [S2 §1], [S1 flashing.md].

| Model | MCU | Normal ID | Update-mode ID | Update route (protocol) | Signed / encrypted? | Recovery route | Way back to stock | Verdict |
|---|---|---|---|---|---|---|---|---|
| **80HE** (2023-2026, incl. TenZ edition) | **GigaDevice GD32F425** (Cortex-M4F, 192 KB RAM, ≥1 MB flash) [S1 hardware.md]. TechPowerUp: "Gigadevice" MCU, SMSC USB3300-class ULPI PHY, Winbond W25Q64JV NOR [S6] | 31E3:1400 (1401/1402 alt modes) | **31E3:140F**, "Wooting Restore (80HE)" (bootloader 2.3) or "Wooting Restore" (2.0) | Wooting factory bootloader over HID: 7-byte feature cmds `DF DB`, 256-byte blocks, CRC-24. Stock app enters it on feature cmd 2 arg 0 [S1] | **No.** "The bootloader verifies nothing itself"; the host-side CRC is the only check [S1 flashing.md] | **Key combo read by the bootloader before it looks at the app**: hold top-right key (Pause) + Right arrow, then plug in [S1], [S9]. Works whatever the app does | Wootility: it sees the board as needing an update and reinstalls stock. **Confirmed on hardware with openwoot installed** [S1 flashing.md] | **CASE-FREE (proven)**: openwoot runs daily on two units |
| **60HE+** | **GigaDevice GD32F303** (Cortex-M4F, 96 KB RAM). Chip photo: "GD32F303VET6" [S7]. The flash map uses pages up to 0x080FFFFF, which is more than the VE's rated 512 KB: see note A | 31E3:1320-1322 | **31E3:132F**, usage page 0xFFFF, bootloader 2.0.0 | Same family as the 80HE: Ping, Version, EraseApp/StartUpload(n), WriteAppPage, GetAppCrc, ResetCpu(1), Unlock `0xFFAAFFBB`. Blocks are 256 B, sent as 4 × 64-byte reports [S2 §3-8] | **No.** wooting-spoof flashed a **modified** stock image (patched code), ran it, then restored stock on a real 60HE+ [S2 §11] | Key combo **Fn + Backspace** at plug-in ("60HE all variants") [S9]. Bootloader Ping flag bit 0 = "restore key combination pressed" [S2 §4] | Wootility, or the stock Intel HEX from Wootility's API (device id 9; 2.14.2 sha256 `087cf384…33be3`) [S2 §10] | **CASE-FREE (route proven by wooting-spoof; no custom firmware has run on it yet).** openwoot builds for it but refuses to flash it |
| **60HE (ARM)** (2023 on) | ARM, **chip not published**. Wooting's posts say only "ARM MCU" [S10], [S11]. **[guess] GD32F303-class**: the SDK puts it in the same 64-byte "small packets" class as the 60HE+ and Two HE ARM [S3] | 31E3:1310-1312 | **[guess] 31E3:131F** (base\|0x0F rule) | **[guess]** the same factory bootloader family | **[guess] no** (the 60HE+ successor is unsigned) | Fn + Backspace ("all variants") [S9] | Wootility | **Probably case-free; unverified.** Needs one look at its stock file (chip, app start) |
| **Two HE (ARM)** (2023 on) | ARM, chip not published [S12]. **[guess]** GD32F303-class (small packets) [S3] | 31E3:1230-1232 | **[guess] 31E3:123F** | **[guess]** same | **[guess] no** | Mode + Numpad Enter ("Wooting Two, all variants") [S9] | Wootility | **Probably case-free; unverified** |
| **UwU / UwU RGB** (3-key pads) | Not published. **[guess]** ARM, small packets [S3] | 31E3:1500 / 1510 | **[guess]** 150F / 151F | **[guess]** same | **[guess] no** | Right analog switch + right digital button [S9] | Wootility | Not worth a port (3 keys). Same route if ever wanted |
| **60HE v2** (pre-order Nov 2025, 8 kHz) | **Not published.** 8 kHz needs a high-speed USB chip; the SDK puts it in the big-packet class with the 80HE [S3]. **[guess]** GD32F4-class + ULPI like the 80HE | 31E3:1340-1342 | unknown | Wootility | **Claimed locked**: wooting-spoof says "the 60HE v2 and 80HE+ use … a secure bootloader with certificate attestation" [S2 §13]. Not independently checked | unknown | Wootility | **Do not offer.** Probably blocked (signed). Needs its update file examined first |
| **80HE+** (pre-order Sep 2026) | Not published. Wooting's comparison lists only plate/case/daughterboard changes [S13], [S14] | 31E3:1410-1412 | unknown | Wootility 5.4.2+ [S15] | **Claimed locked**, same source [S2 §13] | Probably Pause + Right arrow (not documented) | Wootility | **Do not offer** (as 60HE v2) |
| **60HE (AVR)** (2022), **Two HE (AVR)** (2021-22) | **Atmel ATxmega128A4U** on the Two HE (TechPowerUp photo) [S8]. 60HE AVR **[guess]** same: the "standard" 60HE option was the AVR [S16], and its chip was the shortage part [S10] | 31E3:1300-1302 / 1220-1222 | legacy bootloader, 128-byte transport [S2 §13], [S3] | Wootility | unknown | combos as above | Wootility | **IMPOSSIBLE**: 8-bit AVR, 8 KB RAM. Soul/libhmk is ARM-only |
| Wooting One / Two / Two Lekker (optical / Lekker, not Hall) | ATxmega128A4U (One) [S17] | 03EB:FF01 / FF02; 31E3:1100, 1200, 1210 | legacy | | | | | **IMPOSSIBLE** (AVR, and not Hall effect) |

**Note A (60HE+ flash size).** The chip photo says GD32F303**VE** (512 KB). The firmware and openwoot
use a serial page at 0x080FF000 and say "at least 1024 KiB" [S1], [S2 §5]. So either the
unit had a VG part, or GD32's extra (slow, not zero-wait) flash is in use. The rule is the same
either way: keep all code below 0x08040000. [guess]

### Readout protection, ROM bootloader, SWD

- **Readout protection (GD32 "SPC").** No public source says whether it is set.
  - openwoot reports a stock field "byte 4 `0x11` (flash read-out allowed)" in device settings
    (cmd 19) [S1 protocol.md:242]. What it means is not documented. [guess: a Wooting flag, not the
    option byte]
  - It hardly matters. Code running from the chip's own flash can read the whole flash, the
    bootloader included, whatever the SPC setting. openwoot's HAL reads the serial and info pages
    in place [S1 hardware.md]. So Soul, once installed, can back up the bootloader itself.
- **ROM bootloader (GD32 system memory, BOOT0).**
  - It exists on every GD32F3/F4. GD32F303's ROM speaks USART only, and GD32F4's ROM adds USB DFU
    (GigaDevice datasheets).
  - Nobody has documented a BOOT0 pad or test point on a Wooting PCB. It is **not needed**: Wooting's
    own bootloader is never written by an update [S1 flashing.md] and has the key-combo entry.
- **SWD.**
  - No public teardown shows SWD pads.
  - openwoot keeps PA13/PA14 (SWD) enabled on the 60HE+ ("freed from JTAG (serial-wire debug
    stays)") [S1 hardware.md].
  - A debug probe is not needed for any route here.

### Hall-sensor front end (published by openwoot from the stock firmware and the 80HE hardware)

| | 80HE (verified on hardware) | 60HE+ (taken from stock firmware, not verified) |
|---|---|---|
| Muxes | 6 × 16:1, addresses 0-14 | 4 × 16:1, addresses 0-15 |
| Address lines (bit 0-3) | PA8, PA9, PA10, PA11 | PB0, PB1, PB10, PB11 |
| Mux enables (active low) | PB14, PB15, PC6, PC7, PC8, PC9 | PB8, PB9, PC13, PC14 |
| ADC inputs | PA0 ch0, PA1 ch1, PA2 ch2, PC1 ch11, PC5 ch15, PC4 ch14 (ADC0) | PA0-PA3 ch0-3 (ADC0); reference PA4 on ADC1, converted with every sample |
| Rest level / sampling | fixed 2048; 3-cycle sample, 0.375 µs; inputs 3-5 converted twice | reference-based (2482 at 0); 1.5-cycle sample, 8× oversampling |
| Clock | 25 MHz crystal, 200 MHz | IRC8M only (no crystal used), 120 MHz |
| USB | USBHS (DWC2) + external ULPI PHY: CLK PA5, DIR PC2, NXT PC3, STP PC0, D0-7 PA3 PB0 PB1 PB10 PB11 PB12 PB13 PB5, PC10 = PHY reset. 480 Mbit/s | USBD full speed, PA11/PA12, D+ pull-up switched by PA15 |
| LEDs | IS31FL3741 at I2C 0x30, PB6/PB7, enable PB8. **LED I2C traffic disturbs the hall samples**: transfers must happen between scan cycles | IS31FL3741, PB6/PB7, enable PB5 |
| Settings flash | W25Q64-class NOR on SPI0: PB3/PA7/PB4, CS PD2 | NOR on SPI1: PB13/PB15/PB14, CS PB12 |
| Layout variant | device-information record | bit 0 of the user option byte |

Source for the whole table: [S1 hardware.md "Sensor scan", "USB", "LED bus", "NOR flash bus",
"Lessons from the Wooting 80HE"]. Sensor and mux part numbers are not determined. TechPowerUp
saw a TI HC4067 16:1 mux on the AVR boards [S8], [S17].

### Flash maps

| | 80HE | 60HE+ |
|---|---|---|
| Factory bootloader (never written by updates) | 0x08000000-0x08007FFF (32 KB) | 0x08000000-0x08006FFF (28 KB) |
| App (block 0 lands here) | 0x08008000, up to 0x080FDFFF (3936 blocks) | 0x08007000; stock 2.14.2 = 483,820 B |
| Must never touch | serial page 0x080FE000; completion marker 0x080FF000 | serial page 0x080FF000 (+ PID word 0x080FFFFC); device info 0x080FF000 page |
| Zero-wait limit (code must sit below it) | 0x08080000 (code past it ran ~20× slower) | 0x08040000 |
| Mailbox (survives reset) | RTC backup reg 0 = `0x504` (stay in update mode once); reg 1 = `0x420` (format settings); reg 2 = option byte (bit 0 high speed, **bit 1 ignore the key combo**, bit 2 no lighting) | BKP data regs 0-2, same meaning |

Sources: [S1 hardware.md "Memory map", "Bootloader mailbox"; protocol.md:236], [S2 §5].

---

## 2. The update protocol, as Soul HE would implement it (80HE and 60HE+)

1. Find VID 31E3, PID & 0xFFF0 ∈ {0x1400, 0x1320}, interface 2, usage page **0xFF55**.
2. Enter update mode: feature report id 1, `01 D1 DA 02 00 00 00 00` (cmd 2, arg 0).
   - The keyboard does not reply. It writes `0x504` to backup reg 0 and resets.
   - Never send arg bit 1: it switches the recovery key combo off for one start.
3. Wait for **base|0x0F** on usage page **0xFFFF**, up to 20 s. Wootility, and any browser tab
   running Wootility, must be closed.
4. Bootloader commands: feature report id 0, 8 bytes `00 DF DB <cmd> <u32 LE>`.
   - Each reply is a 256-byte packet `DF DB <echo|FF> <status 0x88=ok> <len> <body>`, sent as one
     256-byte input report (bootloader 2.3) or **four 64-byte reports** (2.0 / 60HE+).
   - **All four must be read** or the bootloader drops the next command.
   - Take the report size from the Ping reply.
5. Sequence:
   1. `Ping(0)`, `Version(0)`.
   2. `Unlock(0xFFAAFFBB)`.
   3. `StartUpload/EraseApp(nBlocks)`. From here the old app counts as invalid until the upload
      completes, so the board stays in update mode across replugs: safe.
   4. For each 256-byte block: 1 or 4 output reports (report id 0), then `WriteBlock(i)` (~13 ms
      a block).
   5. `GetAppCrc` (+ `LastBlock`, cmd 8, on 80HE): compare with the CRC-24.
   6. Only if they match: `Reboot/ResetCpu(1)` = mark complete.
6. CRC-24 (XMEGA NVM style) over 16-bit LE words of the 0xFF-padded image:
   `crc = ((crc<<1)&0xFFFFFE) ^ w ^ (0x80001B if crc&0x800000 else 0)`, masked to 24 bits.
   - Test vectors: [1,2,3,4] → 0x000001; bytes 0..255 → 0xEF3F62.
   - It is weak, but it is the only check. There is no read-back command.

Sources: [S1 flashing.md; crates/openwoot-host/src/bootloader/{command,port,session,upload}.rs],
[S2 §2-8].

**Stock file format.**

- `GET https://wootility.io/api/fw/get_update_data?device=<backend id>&wversion=5.4.2&fversion=<x.y.z>&update_channel=stable`
  returns JSON. Its `result` is an **Intel HEX text** (`.fwr`): plain, not encrypted, no signature
  records.
- 60HE+ backend id = 9 [S2 §6, §10]. The 80HE's backend id is not published.
- Blocked from this container, so no header was read here.

---

## 3. What Soul would need

**Order: 80HE first, then 60HE+ (and probably 60HE ARM / Two HE ARM). Skip 60HE v2 / 80HE+ / AVR.**

1. **Soul GD32F425 target (80HE).**
   - Start from libhmk's `stm32f405xx` target. GD32F4 is close to STM32F4, but the RCU,
     flash-controller and USBHS quirks differ.
   - Link at 0x08008000 and set VTOR. RAM is 0x20000000-0x2002FFFF.
   - Clocks: 25 MHz crystal → 200 MHz.
   - TinyUSB dwc2 in high speed with the ULPI PHY. Copy openwoot's fixes: re-arm EP0 / OUT
     endpoints every packet, end "suspended" on bus reset.
   - ADC0 + 6 muxes as in the table.
   - IS31FL3741 over I2C, **only between scan cycles**.
   - Settings in the W25Q64 NOR, or in internal flash above the image but below 0x080FE000.
   - All code below 0x08080000.
   - openwoot is MIT, so its board facts and HAL logic can be reused in GPL-3 Soul with credit.
2. **Soul GD32F303 target (60HE+, likely the 60HE ARM / Two HE ARM).**
   - A new Cortex-M4 target, linked at 0x08007000. RAM 96 KB.
   - Full-speed USBD (TinyUSB `stm32_fsdev`-compatible), so **1 kHz only**.
   - IRC8M clock, as stock. Code below 0x08040000.
   - Lower value: full-speed USB, and nothing has run on it yet.
3. **"Wooting" updater in Soul HE (WebHID).** Section 2, as is. Plus:
   - Refuse any PID other than 0x1400/0x1320 bases.
   - Refuse any image whose vector table / start is not 0x08008000 / 0x08007000, or that is over
     3936 blocks.
   - Only one Wooting board may be plugged in.
   - Warn to close Wootility.
4. **Stock identification responder in Soul** (as openwoot does), so the return to stock is plain
   Wootility:
   - answer cmds 0, 1 (report an **old** version such as 2.1.2, so Wootility forces the update),
     2, 3 (selectors 0/1/2 from the serial page), 19;
   - on interface 2, usage page 0xFF55, feature report 1, magic `D1 DA`.
   - Soul HE can also download the stock HEX from the API itself and flash it (hash-pinned).
5. **Back up before the first install, from inside Soul on its first start:**
   - read the whole internal flash (bootloader, serial page 0x080FE000/0x080FF000, last page);
   - read the whole NOR;
   - save all of it with SHA-256.

   Reason: since **Oct 2025 Wootility checks keyboards for counterfeits** [S5]. The 2.14.2 firmware
   has `SecuritySetPrivateKey/Certificate/Challenge/Handshake` commands [S2 doc §2]. Where the
   per-unit key or certificate is stored is **unknown**:
   - if it is in the NOR, Soul's settings store could wipe it;
   - after a return to stock, Wootility might then flag the board as counterfeit (a warning only,
     per Wooting).

   openwoot erases 128 NOR sectors on first start: check what it destroys before copying that.
6. **Program catalogue** (`app/devices.mjs` line 128 note is now out of date). Split VID 31E3 into:
   - 1400 + 140F: "case-free" (once the port exists);
   - 1320 + 132F: "case-free, port untested";
   - 1310 / 1230 / 1500 / 1510: "needs a look";
   - 1340 / 1410: "not possible (signed bootloader, reported)";
   - 1300 / 1220 / 03EB:*: "not possible (AVR)".

**Risks.**

- The bootloader starts any image marked complete. It has no watchdog, no validity test and no
  time-out [S1 flashing.md]. A Soul build that panics loops until the user does the key combo.
  - The combo is the net, and it works whatever the app does.
  - Soul must never write the option byte with bit 1 set, and never erase or program
    0x08000000-0x08007FFF (80HE) / 0x08006FFF (60HE+). Firmware *can* destroy the bootloader;
    updates cannot.
- An LED driver left holding SDA low across a reset kept the 80HE's bootloader off USB until a
  replug with the combo held [S1 hardware.md]. End I2C transfers before every reset.
- Bootloader versions differ (2.0 = 64-byte reports, 2.3 = 256-byte). There is an older 128-byte
  protocol, not implemented anywhere open.
- A Wootility update overwrites Soul. That is fine, because it is the way back.
- Firmware not from Wooting may affect warranty. [guess]
- 60HE v2 / 80HE+: the "secure bootloader" claim comes from one README. If it is wrong they may be
  open, but nobody should try until their update file has been looked at.

### TinyUSB fixes from Wooting (ported 2026-12-16)

Wooting keeps its own TinyUSB, [S8] `WootingKb/tinyusb`, branch `feature/gd32f4-improved` (MIT, the
same licence file as TinyUSB 0.20.0), read at `c66f00e3c5ed`. It forked from upstream `d23c9b7cd681`
(May 2022, between 0.13.0 and 0.14.0) and carries 48 commits of Wooting's own. Soul builds against
TinyUSB 0.20.0, whose DWC2 driver was rewritten since, so no file can be copied: the fixes that
matter are rewritten for 0.20.0 in `fw/hardware/gd32f4xx/tinyusb_wooting.py` (MIT text, source and
commit per fix). `build.py` applies them only to its per-build copy of `dcd_dwc2.c` for the
`gd32f4xx` driver; `deps/` is untouched and every other target builds byte-identical (checked with
a fixed GUID and gzip time: mad68he-limited, soul-at32, -ml2, -ry, -nuphy, keychron-q1he-ansi,
keychron-k2he-ansi). Checked only in the emulator (`check_80he_emu.py` part 5), not on a keyboard.

Ported:

| Wooting commit | What it fixes | In Soul |
|---|---|---|
| `058624043` | GD32F4 hardware bug: with DCFG.NZLSOHSK set, an OUT on a non-control endpoint right after a once-NAKed EP0 status OUT is taken for the status stage and STALLed (stuck endpoint / keys) | NZLSOHSK left clear |
| `7c2565e42` | EP0 OUT completion and SETUP in one interrupt handled SETUP first (dead lock) | OUT completion reported first. 0.20.0 dropped it instead of misordering |
| `3bf09cc8c` | bus reset only seen at its end; a long reset left the stack "configured" on dead endpoints | reset reported at USBRST too |
| `db2002e4b` + `a7c8b8c91` | wake-up interrupt reported RESUME at once; a wake signal not lifted, or a suspend racing it, left the board awake on a sleeping bus or asleep on a running one | wake-up turns on SOF; the first SOF ends the suspend (backup SOF signal). Soul's scan does not use SOF, but its reports and remote wake-up go by `tud_suspended()` |
| (FIFO layout) | Wooting: 4096-byte FIFO RAM, 6 endpoints (Soul's guess was right), RX FIFO sized for 512-byte packets | GRXFSIZ 284 words (was 60), TX FIFOs unchanged: EP0 and each IN endpoint 16 words |

Already in 0.20.0 (or Soul's port header): GD32F4 IDs/PHY/endpoint count and ULPI turnaround
(`e18e736d4`, `b743b4b52`, `f6ac03ed1`, `fe7dc1856`, `8e2a3d718`, `5bbb6e007`, `83bc77074`,
`b5f352e2b`); FIFO flushes on reset/open/disable written with `=` (`0bd4978c2`, `c2ca503ed`,
`20db790a2`, `4e5b66f67`); RXFLVL loop on GINTSTS and every endpoint interrupt cleared (`173b3f87d`,
`c66f00e3c`); test mode (`1a0128a3e`); HID: OUTPUT type and failed-transfer re-arm on the OUT
endpoint (`106d433ac`), control SET_REPORT in its own buffer (`8c57bf89a`, `f715fc9de`), 16-bit
report length (`233354a7f`, `d6cc67f71`, `e22d42db7`).

Not ported: features Soul does not use (speed switch `d34e062c0`, OS fingerprinting `37ed870c8`,
`d1386c3bf`, HID instance/itf lookups `6c2013756`, `3e9241624`, OUT re-arm API `6a2de82ae`);
`e90a40975` (bounds checks in `tud_hid_n_get_protocol`/`_interface_protocol`; Soul never calls
them with a variable instance); usbd.c callback and queue changes (`bff9440d9`, `ca9aaaa6b`,
`05a34347e`, `60560925f`; Soul has no mount/umount/resume callbacks and polls `tud_mounted()` /
`tud_suspended()`, and usbd.c is shared by every target); other chips (GD32F303 FSDEV, STM32U5,
`f8708f08b` per-port IRQs: Soul uses USBHS only); examples and CI. No Wooting commit names an
80HE-only freeze: the GD32F4-specific ones are `058624043` (ported) and `e90a40975` (a hard fault
Soul cannot reach). WootingKb/GD32Firmware `patched` only drops two unused variables in the FMC
library, which Soul does not build.

---

## 4. Sources

- **[S1]** Mewski/openwoot, https://github.com/Mewski/openwoot (MIT, commit 0a2e4d0):
  - `README.md`;
  - `docs/flashing.md`: protocol, two bootloader versions, key combo, back to stock confirmed,
    risks;
  - `docs/hardware.md`: MCUs, clocks, memory map, pins, mailbox, lessons, unverified 60HE+ list;
  - `docs/protocol.md:222-256`: stock responder, cmd 2 option bits, cmd 19 byte 4;
  - `boards/wooting-80he/README.md`, `boards/wooting-60he-plus/README.md`;
  - `crates/openwoot-host/src/bootloader/*.rs`: command numbers, unlock key, CRC test vectors.
- **[S2]** iris8721/wooting-spoof, https://github.com/iris8721/wooting-spoof:
  - `README.md` §1-13: 60HE+ IDs, bootloader commands, flash map, `.fwr` = Intel HEX, CRC-24,
    API URL, verified patched flash + restore, "60HE v2 and 80HE+ … secure bootloader with
    certificate attestation", "AVR boards … legacy 128-byte transport";
  - `docs/wooting-60he-plus-firmware-interface.md`: command and report ids incl. Security*;
  - `tools/wooting.py:14-40, 290-317`.

  Note: this is a serial-number spoofing tool. It is used here only as protocol documentation.
- **[S3]** WootingKb/wooting-rgb-sdk `src/wooting-usb.c:22-58, 95-260, 341-412`: every PID and
  the small/large packet class per model.
  https://github.com/WootingKb/wooting-rgb-sdk/blob/master/src/wooting-usb.c
- **[S4]** WootingKb/wooting-analog-sdk `wooting-analog-sdk/src/plugin/wooting.rs:33-38`: VID 31E3,
  PID mode mask 0xFFF0. https://github.com/WootingKb/wooting-analog-sdk
- **[S5]** Wooting, "Counterfeit Wooting PCBAs found in China" (2025-10-02): Wootility warns on
  counterfeit PCBAs. https://wooting.io/post/counterfeit-wooting-pcbas-found-in-china
- **[S6]** TechPowerUp 80HE review p.4: Gigadevice MCU, SMSC 3300 transceiver, W25Q64JV.
  https://techpowerup.com/review/wooting-80he-hall-effect-analog-gaming-keyboard/4.html
- **[S7]** modding.fr Wooting 60HE+ test p.5: GD32F303VET6.
  https://www.modding.fr/test-clavier-wooting-60he/5/
- **[S8]** WootingKb/tinyusb, branch `feature/gd32f4-improved` at `c66f00e3c5ed` (MIT):
  `src/portable/synopsys/dwc2/dcd_dwc2.c`, `dwc2_gd32f.h`, `src/device/usbd.c`,
  `src/class/hid/hid_device.c`. https://github.com/WootingKb/tinyusb/tree/feature/gd32f4-improved
- **[S8]** TechPowerUp Two HE review p.4: Atmel XMEGA 128A4U, W25Q128JV, 16-ch mux.
  https://techpowerup.com/review/wooting-two-he/4.html
- **[S9]** Wooting help, "How to reset, recover or restore my Wooting": restore key combos per
  model. https://help.wooting.io/en/article/troubleshoot-wooting-keyboard-guide-17se6t5
- **[S10]** Wooting, "We have a proposal for you": 60HE MCU shortage, move to an ARM MCU.
  https://wooting.io/post/we-have-a-proposal-for-you
- **[S11]** Wooting, "Seafreight almost here & big ARM update": ARM bootloader "written in stone"
  once flashed in production. https://wooting.io/post/seafreight-almost-here-big-arm-update
- **[S12]** Wooting, "Wooting two HE update: ready for our first ARM production" (2023-02-13).
  https://wooting.io/post/wooting-two-he-update-ready-for-our-first-arm-production
- **[S13]** Wooting, "80HE vs 80HE+, what actually changed" (2026-09-30).
  https://wooting.io/post/wooting-80he-vs-80he-and-what-actually-changed
- **[S14]** Wooting, "Where did the Wooting 80HE go?" (2026-09-08).
  https://wooting.io/post/where-did-the-wooting-80he-go
- **[S15]** Wootility changelog 5.4.0-beta.2 (Guided Restore; 60HE V2 fixes; 80HE+ support in
  5.4.2). https://wooting.io/wootility/changelogs/5.4.0-beta.2
- **[S16]** LanOC 60HE review p.4: AVR standard, ARM option after Sept 2022.
  https://lanoc.org/review/input-devices/wooting-60he?start=3
- **[S17]** TechPowerUp Wooting One review p.4: Atmel XMEGA 128A4U, TI HC4067.
  https://techpowerup.com/review/wooting-one/4.html
- Blocked here: `wootility.io` (proxy 403), so the stock 80HE / 60HE ARM files were not opened.
