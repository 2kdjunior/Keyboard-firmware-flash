# Odd chips: the keyboards Soul HE can't take yet (December 2026)

This page covers the keyboards that earlier rounds marked "no" or "needs a capture".
Each one was checked again against public sources. Nothing here was tried on a real
keyboard. Everything below comes from public files, public code and reading firmware
files. Nothing was run on hardware.

Short answer:

| Group | Chip | Today | Could it work later without opening the case? |
|---|---|---|---|
| Older RongYuan HE boards, Glorious GMMK 3 HE ("yc3121", "yc500") | YiChip YC3121: ARM Cortex-M0 | no | Not soon. The maker's updater has no signature check, but nobody has public USB documentation for the chip |
| Newer RongYuan boards ("yc3123") | YiChip YC3123 | no | Same as above |
| 2025-26 RongYuan boards ("ry6602") | **WCH CH584M** with RongYuan's name printed on it | no | **Yes, later.** The maker's updater takes any program with the right chip label. Soul needs a new chip port first |
| 8000 Hz RongYuan boards ("ry6609") | most likely WCH CH585 (a guess) | no | Probably, like ry6602 |
| SteelSeries Apex Pro TKL 2023 / Gen 3 / Mini | STM32L4-class | no | Unknown. SteelSeries' bootloader was never published |
| Pulsar PCMK 2 HE (UF2 drive) | not public | no | Maybe. Needs Pulsar's .uf2 file to see the chip |
| Sinowealth 8051 | 8-bit | no | No. No Hall-effect boards use it, and Soul needs a 32-bit chip |
| DrunkDeer (352D) | encrypted / NXP LPC55 | no | No change |
| Razer, Corsair, Logitech, ASUS | various | no | No change |

## 1. YiChip YC3121 / YC3123 (older RongYuan HE boards, GMMK 3 HE)

**What the chip is.** YC3121 is a 32-bit **ARM Cortex-M0** at 96 MHz with 64 KB RAM,
512 KB or 1 MB flash, full-speed USB and a 10-bit ADC. RT-Thread's public board package
for it says so, and its build settings use `-mcpu=cortex-m0` (Apache-2.0). Its layout is
unusual: flash sits at `0x01000000`, RAM at `0x20000`, and the start table lives in the
chip's own ROM. Programs start with small jump stubs at flash `0x01000200`. YC3123 is the
bigger sibling: a Cortex-M0 plus a RISC-V core, 320 KB RAM, up to 4 MB flash. RongYuan's
keyboard program on it is still Cortex-M0 code at `0x01000000`.

**Is there a public SDK?** Only part of one. RT-Thread has startup code, GPIO, UART and the
ROM call table. There is **no USB driver and no ADC driver**. The datasheets that list
the USB registers are marked "Confidential", so we don't build from them.

**How RongYuan updates it.** The keyboard gets the command `7F 55 AA 55 AA` and restarts
into RongYuan's own boot code. That code sits in the first 20 KB, or 64 KB on "yc500"
boards. The tool then sends `BA C0` (count, length), the program in 64-byte pieces, and
`BA C2` (a plain byte sum). The USB ID in boot mode differs by board (3151:4016 was seen
on a K86 HE). This is the same command style as the RY5088 boards, but **not** the same
boot. Source: sharkfin's `docs/PROTOCOL.md` (it read the boot code from a public image).
A K86 HE owner recovered their board this way.

**Signature?** The boot's write path has none, only the byte sum and a read-back
compare. We don't know if it checks anything before starting the program.

**Can the stock firmware be read back?** No. The boot has no read command.

**Could Soul run on it?** In memory and speed, yes: 64 KB RAM and 512 KB flash is enough.
The problems:
- no public USB documentation and no USB stack with a port for it;
- a coarse ADC: 10-bit, with only 0 to 1.2 V on the input pins;
- the stock file has to be in hand first. RongYuan's server and a few maker downloads
  have them (FEKER K75). Both hosts are blocked from here.

**Verdict: no, for now.** If someone publishes USB documentation, or studies the stock
USB driver clean-room, this becomes "later". The updater itself is not the blocker.

**Round 5:** see `YICHIP.md`. The boot starts the app with no check at all (read from a
public VGN A75 file), about 60 Hall effect models were found, and Soul HE now names and
refuses every YiChip model number it knows.

**What Soul HE can do now:** the firmware-file check names these files. It sees "ARM
Cortex-M0, YiChip layout, flash 0x01000000" and says "keep this file safe". Before this
round, such files came out as "not a layout this check knows".

## 2. RongYuan "ry6602" and "ry6609": new finding, these are WCH chips

A public project (tapir/epomaker-th80-v2-patches) opened an Epomaker TH80 V2. The chip
marked **RY6602** is a **WCH CH584M**: a RISC-V chip with 448 KB flash, 96 KB RAM,
full-speed USB and a 12-bit ADC. WCH's own chip check says CH584, and its firmware
carries WCH's Bluetooth library. The project then built **changed firmware**. It runs
through RongYuan's own updater, so the updater takes programs that RongYuan didn't make.

How the RongYuan updater works on these boards (read from the boot code):
- `7F 55 AA 55 AA` makes the keyboard restart as `3151:5057` "USB Keyboard Boot". It
  **erases the program first**, then waits for `BA C0` / 64-byte pieces / `BA C2`.
- At start-up it runs the program if a 16-byte label at flash `0x5300` reads
  `CH584M 1KKB 1M  `. **No signature and no checksum** beyond that.
- No read command. The chip's own read-out and debug are locked too. **The stock file
  must be in hand before anything is erased.**
- Safety net, case open: a two-pin pad (PB22) starts WCH's ROM loader (1A86:55E0). The
  open tool `wchisp` can then rewrite the whole chip, including the RongYuan boot.

"ry6609" boards are the 8000 Hz ones (R86 Ultra, R96 Ultra, X87 Ultra and others).
CH585 is WCH's version with high-speed USB, so ry6609 is most likely CH585. That is a
guess. No board photo or image was seen.

**Verdict: possible later, without opening the case.** It needs:
1. a Soul port to WCH CH58x. That is a new chip family for Soul (RISC-V, WCH's public
   SDK, a USB driver, ADC and scan code). It is a big job, like the HPMicro and CH32
   work;
2. per board, the stock file from RongYuan's server (by device id), kept before Soul
   HE erases anything;
3. Soul must answer `7F 55 AA 55 AA` the same way. If it didn't, the keyboard could
   never get back into the updater without opening the case.

**What Soul HE can do now:** the file check knows the CH58x layout. It reads the chip
label and the device id. `ryBootPlan()` works out what the maker's tool would send for a
file, as a dry run. It was checked against the public tool on the public CK75SE image:
3694 pieces, sum 0x017090CB, the same result. Soul HE never sends it.

**Round 4:** a Soul CH58x build (point 1) and point 3 now exist, checked in an emulator
only and not offered. See `docs/CH58X.md`.

## 3. SteelSeries Apex Pro TKL 2023 / Gen 3 / 2024 / Mini

What is known (steelseriesgg-rs, fwupd):
- GG carries the firmware as plain files. Gen 3 images are raw programs at
  `0x08009000`, so SteelSeries' bootloader keeps the first 36 KB. Gen 1 uses a 1 MB
  container (`a5 a5 01 00`) holding a keyboard program and a lighting program.
- Updates go through a second USB ID, the bootloader (app ID + 1, e.g. 1038:1629),
  using SteelSeries' "fizz" protocol. On mice and headsets, fwupd marks that protocol
  as unsigned with only a CRC32. Nobody has captured it on a keyboard.
- **The bootloader itself is not in any public file.** So nobody can say whether it
  checks a signature before it starts a program.
- The Apex Pro Mini is an STM32L412RB with read-out protection. The TKL 2023 has the
  same memory sizes (128 KB flash, 40 KB RAM), so it is probably the same family, but no
  board photo confirms it.

**Verdict: no case-free route yet.** A route is plausible, but it isn't credible enough
to build a flasher on. Sending commands nobody has seen on a keyboard breaks the
"never send unknown commands" rule. Owed:
- one USB capture of a real GG update on a TKL 2023 or Gen 3;
- one board photo that names the chip;
- an STM32L4 port.

The Mini can only be done by opening the case (SWD under the space bar). That way is
one-way: the stock firmware can't be read back.

**What Soul HE can do now:** `steelSeriesImage()` reads a GG file. It finds the model
(from the USB names inside), the USB ID, the bootloader ID and the bootloader size. It
also splits the Gen 1 container. Read-only.

## 4. Pulsar PCMK 2 HE and other UF2 boards

The PCMK 2 HE updates by showing a USB drive (`PULSARUF2`) that takes a `.uf2` file.
**The chip is still not public**, and Pulsar's download pages are blocked from here, so
the `.uf2` couldn't be read. Other "UF2" boards: Lamzu Atlantis has no public update
details. ATK boards update with `update.bat`, not UF2.

UF2 loaders usually check only the file's family ID. They usually can't overwrite
themselves, so copying Pulsar's own file back would undo Soul. That is how standard UF2
loaders behave; it is not proven for Pulsar.

**Built anyway, because it is small and safe:** a UF2 maker.
- `app/uf2.mjs` and `tools/uf2pack.py` (byte-for-byte the same).
- `uf2pack.py pack soul.bin out.uf2 --like stock.uf2` takes the family ID and start
  address from the maker's own file. It refuses anything that would write outside that
  file's range, so it can't reach the loader. It also refuses a program that isn't linked
  for the start address.
- No keyboard uses it yet. It waits for Pulsar's file.

## 5. Quick refresh

- **Sinowealth / BYK 8051** (258A): still no Hall-effect board on these chips. An 8-bit
  chip can't run Soul. No.
- **DrunkDeer** (352D): A75 / G65 / G60 / G75 use an encrypted RongYuan update with an
  unknown chip. The A75 Ultra and Master are NXP LPC55 (NXP ROM loader). Nothing new in
  public this round. No.
- **Razer**: LPC55 plus an encrypted helper chip. A read command bricked a Huntsman. Soul
  HE never sends Razer's `0x10 / 0x83`. No.
- **Corsair**: chips hidden on purpose, update format not public. No.
- **Logitech**: signed updates (HID++ "DfuControlSigned"). No.
- **ASUS**: no public teardown found. nRF54H20 parts start through a separate secure core
  (our understanding, not checked on these boards). No.

## Files

- `app/oddchips.mjs`: platform facts, the RongYuan boot dry run, the CH58x, YiChip and
  SteelSeries file readers, and plain-English lines.
- `app/chipid.mjs`: one block added at the end (YiChip and WCH CH58x maps, more UF2
  IDs) and one branch in `fingerprint()` for the YiChip layout. Fixes a wrong
  "HPMicro, high confidence" answer for RongYuan CH584M files.
- `app/uf2.mjs`, `tools/uf2pack.py`: UF2 maker / reader / stock guard.
- `app/routes_oddchips.mjs`: catalogue rows.
- Checks: `node app/tests/oddchips_check.mjs [ch584.bin] [yichip.bin]` and
  `node app/tests/uf2_check.mjs`.

## Sources

- RT-Thread `bsp/yichip/yc3121-pos` and `yc3122-pos` (Apache-2.0):
  https://github.com/RT-Thread/rt-thread/tree/master/bsp/yichip
- sharkfin protocol notes (GPL-3): https://github.com/dniminenn/sharkfin/blob/master/docs/PROTOCOL.md
- TH80 V2 / RY6602 = CH584M: https://github.com/tapir/epomaker-th80-v2-patches
  (README, re/FINDINGS.md)
- K86 revisions: https://github.com/Prog-Vinsu/k86-screen-config
- CH585 / CH584: https://github.com/openwch/ch585
- YC3122 / YC3123 family: https://www.synapsechip.com/en/products/yichip-bt-secure/YC3121
- SteelSeries GG files: https://github.com/Ven0m0/steelseriesgg-rs (docs/development)
- fwupd SteelSeries plugin: https://github.com/fwupd/fwupd/tree/main/plugins/steelseries
- Pulsar update: https://support.pulsar.gg/hc/en-us/articles/58620396369177
- ATK update guide: https://www.atk.store/blogs/news/firmware-update-guide
- UF2 format and family IDs (MIT): https://github.com/microsoft/uf2
