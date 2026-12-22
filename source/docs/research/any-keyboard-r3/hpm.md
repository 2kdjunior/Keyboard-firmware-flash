# HPMicro HPM5300 (MelGeek HE): ROM recovery route and Soul HPM port

Date: 2026-12-19. Task "hpm" of round 3. Worktree branch `swarm/hpm`.
Public sources only. Nothing was run on hardware. No vendor binary was run.
The `.mg` was not decrypted.

## Verdict

| Chip / brand | No case opening | Open the case once | Why |
|---|---|---|---|
| MelGeek MADE68 Pro (0416:0110), HPMicro RISC-V | **No** | **Maybe (research)** | Hive only takes MelGeek's `.mg`. The ROM recovery mode (BOOT pins) can read and write the flash if MelGeek did not fuse secure boot or block reads. |
| MelGeek MADE68 Air (0416:0114), Real67 (0416:0112), Mojo, CYBER, Pixel HE | **No** | **Maybe**, if same chip | Same updater. The chip is not confirmed per model. |
| ATK BITYUAN | No | Out of scope | Several chips on one board. |
| Other HE boards that might be HPMicro (ATK EDGE 60 HE, the "dual-core RISC-V 16K" board on Zhihu) | not known | not known | Only guesses. Nothing names the chip. |

After the first install, no more case opening. Soul HPM jumps into the ROM
recovery mode itself, through the ROM API `enter_bootloader` with argument
0xEB030200 (USB HID ISP). The emulator checks this.

The honest rule: MelGeek's `.mg` is partly encrypted. So it is **not** a way
back once the whole flash has been replaced: MelGeek's own updater code goes
too. The only way back is a full copy read from the chip. The PC side
therefore refuses to write unless:

- the whole 1 MB reads back twice, identical; and
- the stock image is unsigned and not encrypted.

It is also kept behind a research flag that nothing on screen sets.

## 1. ROM USB ISP protocol

Source: crate `hpm_isp` 0.5.0 (MIT, author tfx2001), crates.io and docs.rs.
It was downloaded as a `.crate` and read as text only.

**USB device**
- HID, VID **0x34B7**. The PID is the chip family:
  - 1 = HPM6700/6400
  - 2 = HPM6300
  - 3 = HPM6200
  - 4 = HPM6800
  - **5 = HPM5300**
  - 6 = HPM6E00
- Note: hpm_isp's code swaps the names `pid()` and `vid()`, but the values are as above.

**Reports**
- Host to device: report ID 1. Device to host: report ID 2.
- Body: `[type u8, length u16 LE, payload 512]`.
- Types: 0xA1 ack, 0xA2 nak, 0xA3 abort, 0xA5 payload.
- Every payload is answered by an ack report, in both directions.

**Packets** (inside the payload)
- Layout: `[cmd, arg_count, cmd_type, 0, data 508]`.
- `cmd_type`: 0 = command + data, 1 = data only, 2 = response only.
- `length` = 4 + the data bytes used.
- A response's first data word is a status. 0 means OK.

**Commands**
- 1 Query runtime environment. hpm_isp leaves it unfinished. *Not used.*
- 2 Configure runtime environment. *Not used.*
- 3 Configure memory `{memory_id, cfg_addr}`.
- 4 Write memory `{start, length, memory_id}`:
  - The first packet carries up to 496 data bytes after the 12-byte command.
  - Then data-only packets of 508 bytes, each acked.
  - Then a status response, which the host acks.
- 5 Read memory `{start, length, memory_id}`:
  - The device acks.
  - Then a status response, which the host acks.
  - Then data packets, each acked by the host.

**Memory IDs**
- ILM 0 (base 0x0)
- DLM 1 (0x80000)
- XRAM 2
- **XPI0 0x10000 (0x80000000)**
- XPI1 0x10001
- HPMicro's knowledge-base pages on their manufacturing tool list OTP as
  0x20000. We never use it.

**Flash set-up**
- hpm_isp writes a 12-byte XPI NOR set-up block to ILM 0x200.
- It then sends Configure memory (XPI0, 0x200).
- The block is the same 3 words the ROM reads from flash 0x400. For the
  HPM5300 EVK (flash inside the package, pin group 2) they are
  `0xFCF90002, 0x00000005, 0x00001000` (hpm_sdk boards/hpm5300evk/board.c).

**Erase**
- hpm_isp has no erase command and writes flash directly. So the ROM most
  likely erases each sector as it writes. **[inferred, not confirmed]**
- Our flasher reads all of the flash back after writing. That catches it if
  the ROM does not erase.

**Readback**
- hpm_isp offers `flash read`, so the ROM reads flash on a blank chip.
- Whether an OTP setting can block ISP reads is not known from public
  sources. The flasher treats any refusal as "stop".

## 2. BOOT straps (HPM5300)

- `BOOT_MODE[1:0]` = `[PA03:PA02]`.
  - 00 = boot from XPI NOR flash.
  - 10 = ISP (USB0 or UART0).
  - 01 = serial boot.
  - Source: HPMicro's HPM5300 DCServo user guide (public PDF). The hpm_sdk
    hpm5300evk README_en.rst has a switch table: "ON, OFF = ISP".
- Mapping the switch bits to PA03/PA02 is our reading. So for ISP: PA03 high,
  PA02 low, then power up.
- The OTP `BOOT_MODE` field defaults to "use the pins" (round 2,
  melgeek-hpm.md, HPM6000 boot-mode guide).
- MelGeek's board: where the pins sit is not known. No public board photo
  names the chip.

## 3. Secure boot and encryption: how we detect them without OTP

The OTP map (hpm_sdk `hpm_otp_table.h` documentation) has:

| Word | What |
|---|---|
| 0 | HARD_LOCK |
| 1 | lifecycle, JTAG_DISABLE, DEBUG_DISABLE |
| 3 | SW_VER |
| 68 | USB VID/PID |
| 88..91 | UUID |
| 96 | EXIP key |

The "secure" lifecycle makes the ROM refuse unsigned images.

We never read or write OTP. Instead we look at the stock flash:

- **Boot header at 0x1000** (hpm_sdk `hpm_bootheader.h`, BSD-3).
  - Fields: tag 0xBF, version 0x10, length, flags, `sw_version`,
    `fuse_version`, `fw_count`, `dc_block_offset`, `sig_block_offset`.
  - Then `fw_info` entries: offset, size, flags (type and hash type), load
    address, entry, hash[64], iv[32].
  - If flags bits 19:16 (signature type) are 0, `sig_block_offset` is 0, and
    the keyboard boots, then the ROM is not enforcing signatures.
  - If the stock image is signed, we stop.
- **EXIP:** under EXIP the XIP program is ciphertext, so it has about 8 bits
  per byte of entropy.
  - Plain RISC-V code sits near 5.5 to 6.8. Our test stock is 5.4.
  - The flasher stops above 7.5.
  - Round 2 already found 98 KB of plaintext RISC-V in the `.mg`, so EXIP is
    very likely off.
- **Anti-rollback:** Soul's header takes the stock `sw_version` and
  `fuse_version`. If OTP SW_VER is set, Soul still starts.
- **VID/PID in OTP:** MelGeek could have changed the ISP USB ID (OTP word 68,
  a manufacturing tool option). In that case our flasher does not see the
  chip and does nothing.

## 4. Soul HPM firmware (built, emulator-checked)

**Chip layer**
- `fw/hardware/hpm5300/board_def.h`
- `fw/linker/hpm5300-soul.ld`
- `fw/src/hardware/hpm5300/{startup,board,timer,flash,soul_hpm_hw}.c`

**Libraries**
- hpm_sdk 1.13.0, commit ccc5ec46, BSD-3. Shallow sparse clone in
  /home/claude/deps/hpm_sdk.
- TinyUSB 0.20.0 has no HPMicro port. We use hpm_sdk's TinyUSB fork driver
  `portable/hpm/dcd_hpm.c` (MIT + BSD-3) with `hpm_usb_device.c` (BSD-3).
  build.py patches out one event that is not in 0.20.0.
- CherryUSB was not needed.

**Image layout**
- Option block at 0x400 and boot header at 0x1000. The program is at
  0x80003000 and runs in place.
- Clocks: 480 MHz CPU, as on the EVK.
- USB: high speed (480 Mbit).
- Flash: through the ROM API (`xpi_nor_erase_sector`, `xpi_nor_program`),
  called from RAM.

**Key finder**
- The Soul AT32 universal key finder is used unchanged. `src/soul_at32.c` is
  compiled with `SOUL_AT32_UNIVERSAL`, and a thin `sa_hw_*` layer maps AT32
  pin ids to HPM pads:
  - 16 ADC ids go to ADC0 channels. Channel c is on PB(8+c) for c<8 and on
    PB(c−8) for c≥8.
  - 17 plain ids go to PA00, PA01 and PA09–PA23.
- The same key finder screen works. `app/hpmpins.mjs` shows real pad names.

**Checks**
- Build: 122,524 B of flash. `soul-hpm.bin` is 124,928 B.
- Emulator (`fw/keyboards/soul-hpm/tests/check_hpm_emu.py`, unicorn RV32):
  **28/28 checks pass**. It boots to the main loop (300 scans, about 30M
  instructions) and checks:
  - flash writes only in Soul's own sectors;
  - writes below them are refused;
  - the pin map for every id and mode;
  - an ADC read;
  - the bootloader argument 0xEB030200;
  - no OTP ROM calls.
- AT32 stays the same:
  - soul-at32, soul-at32-ry and wooting-80he rebuilt from the base give
    identical disassembly.
  - sa_host_test 915/915, sa_universal 1643/1643, finder 1877/1877,
    sa_holds 171/171.

## 5. PC side (built, host-checked)

`app/hpmisp.mjs` uses WebHID with filter 34B7:0005.

**What it sends**
- Only commands 3, 4 and 5.
- Only to ILM (the 12-byte block at 0x200) and XPI0.
- Flash writes are whole 4 KB sectors.
- Guards throw before anything goes out.

**The flow**
1. Identify the chip.
2. Set up the flash. Try pin group 2, then pin group 1. Accept only if the
   option block reads back.
3. Read the whole flash twice, compare, and run the stock checks.
4. Build the install image:
   - the stock first 4 KB;
   - the stock version numbers;
   - 0xFF to the end.
5. Write the whole 1 MB in 64 KB commands, then read it all back.
6. `restoreStock` writes the copy back and reads it all back.

**Tests**
- `app/fake_hpmisp.mjs` is a pretend ROM with knobs for each failure case.
- `node app/tests/hpmisp_check.mjs`: **58/58 checks pass**. They cover:
  - back-up, install, verify and restore;
  - refusals: wrong family, read refused, zeros, two reads differ, signed,
    encrypted, NAK, no answer, a backup from another chip, no erase-on-write,
    write error;
  - the guards;
  - that `index.html` doesn't load the flasher;
  - that the pin names match the C tables.

## 6. Owed / risks

**Still needed**
- A stock flash read or a `.mg` of the MADE68 Air.
- A board photo, to confirm HPM5361/5321 and find PA02/PA03.
- A USB capture of the ROM ISP.
- Any hardware test at all.

**Guesses**
- The ADC channel-to-pad map (from EVK pin notes).
- The pull-resistor field value.
- That the ROM erases on write.

**Known limits**
- D-cache is off.
- JTAG pads (PA04–08) and port Y are not offered to the key finder.

**Unknown**
- Whether MelGeek blocked ISP reads, or moved the ISP USB ID.
- The lifecycle can't be read without OTP, and we don't read OTP.

**Stale text in the app**
- The MelGeek note in `app/devices.mjs` (`MELGEEK_NOTE`) still says "Soul
  runs on ARM chips only". This branch did not change it (shared file). The
  lead should reword it after merging.

## Sources

- hpm_isp 0.5.0, MIT, tfx2001: https://crates.io/crates/hpm_isp and
  https://docs.rs/hpm_isp/0.5.0/hpm_isp/
- hpm_sdk, BSD-3: https://github.com/hpmicro/hpm_sdk
  - boards/hpm5300evk (README_en.rst boot switch table, board.c NOR option)
  - soc/HPM5300/HPM5361/boot/hpm_bootheader.h
  - hpm_romapi.h
  - TinyUSB fork `portable/hpm`
- OTP table:
  https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__otp__table_8h_source.html
- HPMicro HPM5300 DCServo user guide (boot pins PA02/PA03); HPMicro
  knowledge-base pages on the manufacturing tool (OTP memory ID, VID/PID in
  OTP).
- HPM6000 boot-mode guide:
  https://doc.hpmicro.com/Public/Uploads/uploadfile/files/20240620/HPM6000BOOTMODEzhinanV10.pdf
- Round 2: `docs/research/any-keyboard-r2/melgeek-hpm.md` (the chip found from
  the `.mg`, EXIP off).

Blocked by the proxy (HTTP 403): www.hpmicro.com and zlgmcu.com (datasheet
host). So the HPM5300 datasheet pin table was not read directly.
