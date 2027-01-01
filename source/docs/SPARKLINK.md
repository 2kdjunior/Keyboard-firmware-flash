# SparkLink boards: Soul through SparkLink's own updater

SparkLink ("XSYD", "PlayJoy") is a keyboard platform behind hundreds of USB
IDs: Everglide, AULA, IROK, EWEADN, Weikav, Chilkey, WLMOUSE, GravaStar and
more. SparkLink uses several chips. This page covers two of its update
channels.

| Boards | Chip | Update channel | Soul HE |
| --- | --- | --- | --- |
| Everglide AE64 Pro (1CA6:300A), Everglide SU75 Pro V1 board (1CA6:3002) | XS117 = HPMicro HPM5300 (RISC-V) | SparkLink V2 loader, usage page 0xFFB0 | **Beta, case shut.** Soul HPM through SparkLink's loader. Built and checked in the emulator and host tests; not yet run on a real keyboard. |
| WLMOUSE Ying75 (36A7:F887), Chilkey Slice75 HE (1CA3:0701) | XS117 (HPM5300) | older SparkLink file head | Research. Same chip, but their stock files use an older head, so their loader must be checked first. |
| AULA WIN 60/68 HE PRO/MAX (1CA2:1901/1902) | XS105 (RISC-V, maybe WCH CH32V30x) | SparkLink V1 loader 1C4F:EE88, usage page 0xFFA0 | Not offered. The wire is now known; the chip and a Soul build for it are not. |

## XS117 boards (beta)

### What happens when you install

1. **Keep the stock file.** SparkLink's loader cannot send the firmware back.
   So the maker's stock file for this board (a SparkLink `.bin`) is checked
   and saved on the PC first. Soul HE checks it: the SparkLink head, the
   board ID from the keyboard, the CRC-32, that the program runs at
   0x80021000, and that it is not Soul. SparkLink's six AE64 Pro files are
   known by their SHA-256. Any other file must be confirmed by you.
2. **The stock firmware stages itself.** Soul HE sends `08 01` to the running
   stock firmware. The stock firmware copies itself into the loader's backup
   bank (0x80060000), marks its own bank and restarts into the loader.
3. **Soul is written.** Soul HE wraps `soul-hpm-sparklink.bin` in a SparkLink
   file for the keyboard's board ID. It writes it in 56-byte pieces (`08 02`),
   asks the loader to check it (`08 03`) and restarts (`08 04`).
4. **Probation.** Soul's first three starts erase the bank's head first. Soul
   only writes the head back after USB has run for 1.5 seconds. If Soul does
   not come up, the head stays erased. On the next start the loader sees no
   valid program and copies the stock backup back by itself.

### The way back

- **With the stock file:** in Soul, press Update mode (or the LEAVE command).
  Soul restarts into SparkLink's loader. Then press "Put the stock firmware
  back" in the SparkLink box. The loader checks the file before it starts it.
- **With no file:** while Soul runs, press "Check the backup copy". Soul reads
  the loader's backup bank and Soul HE compares it with the kept stock file.
  A copy is saved too. After that, the box offers "Use the backup copy" in the
  loader: it sends only `08 04`, and the loader puts the backup back.
- **If anything goes wrong during a write:** unplug the keyboard and plug it
  back in. A half-written or rejected program fails the loader's check, and
  the loader restores its backup (the stock firmware).
- **Soul's LEAVE 2** starts the HPM chip's own ROM loader instead. That is
  for experts; the SparkLink box does not use it.

### What Soul HE never does

- It never writes the loader (0x80000000-0x8001FFFF), its record at
  0x8001F000, or the stock settings (0x800A0000-0x800BFFFF).
- Soul never copies itself into the backup bank. The backup stays the stock
  firmware that the stock firmware put there.
- It sends only `01 02`, `08 01`, `08 02` (in order, from offset 0, at most 56
  bytes, inside 256 KB), `08 03` and `08 04`. A guard checks every report.
- It never touches option bytes, OTP or fuses. There is no erase or read
  command on this channel.
- It refuses to start Soul from a keyboard that is already sitting in its
  loader. Then the backup bank may not be the stock firmware. Put stock back
  first, then install from the running stock firmware.

### The wire

64-byte HID output reports, report ID 0, zero padded, on the vendor
collection (usage page 0xFFB0, usage 1). The answer starts with the same two
bytes.

| Report | Meaning |
| --- | --- |
| `01 02` | DeviceInfo. Answer: board ID at 4..7 (big-endian), app version 8..11, run mode at 16 (0 = app, 255 = loader), serial 17..28 (zeros in the loader). |
| `08 01` | App: stage itself and restart into the loader. |
| `08 02` off(LE32) len(LE16) data | Loader: write the file, in order from offset 0, up to 56 bytes. |
| `08 03` | Loader: check the whole file. Answer byte 2 = 1 means good. |
| `08 04` | Loader: restart. |

The SparkLink file: `A5 5A AF BE` (0xBEAF5AA5), board ID, `0x1000`, program
length, zlib CRC-32 of the program, zeros up to 4096 bytes, then the program.
At most 256 KB. The program must end before 0x80060000 (252 KB).

The loader at start: the marker 0xA9B8C7D6 in its bank means "wait for an
update" (it erases the head and waits). A valid bank (magic, board ID, CRC)
starts at 0x80021000. Otherwise a valid backup is copied back and started.
Otherwise it waits.

### Tools

- `python3 -I tools/sparklink_pack.py inspect FILE` shows a SparkLink file's
  head and checks it.
- `python3 -I tools/sparklink_pack.py pack soul-hpm-sparklink.bin --like STOCK.bin OUT.bin`
  wraps Soul for the stock file's board. `unpack` takes the program out.
  The app does the same in the browser, so this is only for checking.
- A USB recording (USBPcap) of the maker's own update gives the stock file
  back, byte for byte: `app/usbcap.mjs` rebuilds SparkLink `08 02` writes.

### Build

`python3 build.py -k soul-hpm-sparklink --deps ~/deps` builds
`soul-hpm-sparklink.bin`, the program for 0x80021000 (no 4 KB head: the PC
adds it with the keyboard's board ID). The build checks the start address,
the Soul info block at +0x40, the end before the backup bank and that Soul's
own pages are above the stock settings. `soul-hpm` (the ROM-loader build for
MelGeek boards) is not changed by this.

### Checks

- `node app/tests/sparklink_check.mjs`: the file format, the link check, the
  guard, whole installs, both ways back and the failure cases on a pretend
  keyboard (`app/fake_sparklink.mjs`). With `SPARKLINK_FILES=<dir>` it also
  unpacks and repacks SparkLink's own AE64 Pro files byte for byte.
- `PORT=8745 node app/tests/sparklink_ui.cjs`: the SparkLink box in the page.
- `python3 fw/keyboards/soul-hpm-sparklink/tests/check_sparklink_emu.py build/soul-hpm-sparklink/firmware.elf`:
  the built Soul in an emulator: the probation start, the head written back,
  update mode and faults.

### Still owed

- One run on a real AE64 Pro or SU75 Pro V1.
- The SU75 Pro's layout is checked from its stock file at install time. Only
  the AE64 Pro's whole flash has been read.
- The Ying75 / Slice75 older file head: one USB recording of their maker's
  update would show whether their loader is the same.

## SparkLink V1 loader (1C4F:EE88): wire known, not offered

`app/xsyd.mjs` now follows SparkLink's own code. It is still switched off
(`XSYD_OFFERED` is false), because the boards' chip is not confirmed and there
is no Soul build for it.

- Frames: `5C LEN OP CK payload`, CK = (0x35 + 0x5C + LEN + OP + last payload
  byte) & 0xFF, in 64-byte reports. The answer has OP | 0x80; 0xFF means
  refused. OpenAula's "ping" `5C 02 0A 9C FF FF` is exactly BL_REBOOT.
- Ops: SYNC 01, BL_SIGN 08, BL_ERASE 09, BL_REBOOT 0A, BL_TOAPP 0B, BL_WRITE
  0C, BL_READ 0D (never sent), BL_RCRC 0E.
- Unlock: each step first asks sign(2, serial) for a value, then sign(code,
  value). Codes: 3 erase, 4 reboot, 5 start the app, 6 write. The signature is
  a 16-round TEA chain with the two keys OpenAula found in the maker's updater.
- Writes of 244 bytes at addresses from 0. The image is padded with FF to 512.
  BL_RCRC returns CRC-16 KERMIT.
- `node app/tests/xsyd_check.mjs` checks all of it on a pretend keyboard
  (`app/fake_xsyd.mjs`).

**Royal Kludge HE boards use this same loader (round 5).** RK's own web driver
(drive2.rkgaming.com; a public offline copy is Flalal/RKGaming-offline) lists
the RK HE boards as 1CA2:1601-161A on usage page FFA0, and its update page
talks to 1C4F:EE88 with exactly the steps above (sign 2, sign 3, erase, sign
2, sign 6, 244-byte writes, RCRC, sign 5, TOAPP), with the same TEA keys. It
gets the stock file from `update.json` (matched by VID:PID) and `/fw/<name>`.
The loader has an op for reading (BL_READ 0D) but no unlock code for it, so
the stock file must be kept before anything is erased. Some of these IDs are
also used by Epomaker MagForce 68 / 75 / 33, Gateron GT60 / GT60 Pro and
Zynoo75 boards: RK's driver tells them apart by the USB product name. Still
missing before RK boards can be offered: the chip confirmed from one RK stock
file (the AULA WIN 68 HE MAX on this loader reads as a WCH QingKe V4 RISC-V
chip in OpenAula's notes), and each board's key wiring.

## Sources

- SparkLink's own web updater (xsyd.top v2 app, the device bundle's
  `upgrade()`; read as text from a public HAR). Its HID list includes
  1CA6:3002 on usage page 0xFFB0.
- tuk3kCS/everglide-ae64-pro-webdriver: `js/firmware/flasher.js` (used on AE64
  Pro keyboards), `docs/firmware-research/protocol/FLASH_PROTOCOL.md`,
  `BOOTLOADER_READBACK.md`, `bootloader_reference.c`, and SparkLink's six
  stock AE64 Pro files. Facts only; no code copied.
- SparkLink's npm packages (MIT): `@sparklinkplayjoy/protocol-keyboard` 1.0.8
  and `@sparklinkplayjoy/sdk-keyboard` 1.0.25 (the V1 loader). Read as text,
  not run.
- shizunavn/OpenAula (Apache-2.0): the 0x5C frame, the keys, 1C4F:EE88, usage
  page 0xFFA0.
- hpmicro/hpm_apps (BSD-3): the same 0xBEAF5AA5 magic in its OTA head (the
  fields differ).
- Soul's research: `research/any-keyboard-r3/armids.md`, `research/any-keyboard-r3/hpm.md`.
  The round-4 note `any-keyboard-r4/sparkhpm.md` is not in this repository.
