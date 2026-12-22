# YiChip keyboards (December 2026, round 5)

Some RongYuan Hall effect keyboards run on a **YiChip** chip instead of the Artery
AT32 chip that Soul AT32 runs on. This page says which ones, what was found, and why
Soul can't go on them yet. Nothing here was tried on a real keyboard. Everything
comes from public files, public code, and reading public update files. Nothing was
run on hardware.

## Short answer

| Question | Answer |
|---|---|
| Can Soul go on a YiChip keyboard today? | **No.** |
| Why? | YiChip never published how the chip's USB part and key-reading part work. No open firmware runs on it. There is nothing to build Soul from. |
| Would the maker's updater stop Soul? | **No.** It checks nothing: no signature, no checksum before start. So a YiChip Soul could go on **without opening the case**, once it exists. |
| Is opening the case a way in? | Not that we know. No USB rescue mode is known for the chip, and its own serial loader is not public. |
| What should owners do now? | Keep the maker's update file for their keyboard. It is the only way back. |

## Which keyboards

Soul HE now knows about 700 RongYuan model numbers that are **not** AT32 boards
(`app/ry_platforms_more.mjs`, from sharkfin's public catalogue). When such a
keyboard is asked its model number, Soul HE names the chip and says no. Before this
round, many YiChip models came out as "not on the list", and the case-free screen
then pointed at the AT32 recovery mode, which YiChip boards don't have.

About 60 YiChip models are Hall effect boards. Most are from 2022 to 2025:

- FL Esports GP87HE, FL750, D75HE, D98HE, Alpha75HE, Flame65S, GP75HE, K2516
- Yunzii RT68, RT75, RT80, AL75 Pro
- MonsGeek MG75S HE, M1W HE; Akko MOD007B HE; rongyuan K261 / K262 Ditto HE, K264 / K265
- VGN A75; Epomaker HE75 Mag (one version) and HE60 Lite; Hawkgaming HK440 / HK550
- KiiBoom Cybrix 29 (one version), AIM1Keys Matataki, Vortex Swift 82, Redragon K736 Pro M
- Attack Shark K85 (dev 1466) and K13 (dev 3733, maybe sold as M36 HE)
- Keydous NJ80 / NJ81 (first versions, "yc500")

USB IDs: most use `3151:4015`, `3151:4035`, `3151:5002` or `3151:502C`. Some share
`3151:502E` with AT32 boards, so only the model number tells them apart.

**Correction to earlier notes:** most Attack Shark YiChip boards (K86, X85 Pro / Max,
X98 Pro, X820) are **mechanical**, not Hall effect. The 2025-26 Attack Shark Hall
effect boards that left the AT32 chip went to WCH chips ("RY6602" = CH584M), not to
YiChip (see `CH58X.md`). Earlier pages called the K86 a "K86 HE"; sharkfin's catalogue
says it is not a magnetic board.

## The chip

- **YC3121**: ARM Cortex-M0, 96 MHz, 64 KB RAM, 512 KB or 1 MB flash at `0x01000000`,
  full-speed USB (1000 Hz), 10-bit ADC with 0 to 1.2 V inputs. Most boards use this.
- **YC3123** (YC3122 family): Cortex-M0 plus a RISC-V core, 320 KB RAM. Only two
  Hall effect boards use it.
- Public code: RT-Thread's board packages (Apache-2.0). For YC3121 they have start-up
  code, GPIO, UART, and the list of ROM functions (including flash write). They
  **name** the USB registers but don't say what their bits do, and have no USB or
  ADC driver. For YC3122 there is a full register file (SVD) with a documented ADC,
  but its USB block is a different design from YC3121's, and there is still no
  driver. The full datasheets are marked "Confidential", so we don't use them.

So the public material is **not enough** to write USB and ADC code. No chip layer
was started (the rule for this round: only with a public SDK that covers USB, flash
and ADC).

## How the maker's update works (read from a public file)

A VGN A75 update file (v1.12, model 1478) is public in an MIT project
(HabibAlShaikh/A75Keyboard). Reading it, with the same result as a MonsGeek M1W
study (sherlockholmese/monsgeek-linux):

1. File offset 0 is flash `0x01000200`. The first 64 KB are RongYuan's boot. The app
   starts at file offset 64 KB, flash `0x01010200`.
2. At power-on the boot reads 4 bytes at flash `0x01000120`. If they are blank (FF),
   it starts the app **right away, with no check of any kind**. Otherwise it starts
   its USB update mode (`3151:4016`).
3. The app's command `7F 55 AA 55 AA` writes that flag and restarts.
4. The update tool skips the first 64 KB and sends the rest: `BA C0`, 64-byte pieces,
   `BA C2` with a plain byte sum. The boot writes them at `0x01010200` and reads each
   piece back. There is no read command.
5. The files are plain ARM code. Not encrypted, not signed. The chip itself scrambles
   flash when its ROM writes it ("secure flash"). On an 8BitDo pad with the same chip,
   reading the flash back from outside gave only FF.

The important part for any future Soul on these boards: **only the app can set the
update flag.** If a new firmware didn't answer `7F 55 AA 55 AA` the same way, the
keyboard could never get back to the updater. There is no known way in with the case
open either.

`app/yichip.mjs` reads such a file and shows these facts ("keep this file safe").

## What is owed

- Public USB documentation for YC3121 (or YC3123), or a careful study of the stock
  USB driver in a public update file. This is the real blocker.
- How the Hall sensors are read on these boards (the chip's 10-bit ADC through analog
  switches, or an extra chip). Not known.
- Per keyboard: the maker's update file, kept before anything is erased.
- A Soul port that answers `7F 55 AA 55 AA` exactly like the stock app.

## Files

- `app/ry_platforms_more.mjs` (generated by `tools/gen_ry_platforms_more.py` from
  sharkfin's catalogue): about 700 non-AT32 model numbers, by chip.
- `app/ry_platforms.mjs`: one small block that adds them, and a YiChip note.
- `app/casefree.mjs`: the refusal adds the chip's note.
- `app/devices.mjs`: the YiChip row lists real Hall effect boards; a new row for
  RongYuan's YiChip update mode `3151:4016` (nothing is sent to it).
- `app/yichip.mjs`: the update-file reader and the plain-English lines.
- Check: `node app/tests/yichip_check.mjs [firmwareFile.bin]`.

## Sources

- dniminenn/sharkfin (GPL-3.0): device catalogue, docs/PROTOCOL.md "Flashing"
- HabibAlShaikh/A75Keyboard (MIT): VGN A75 update file and notes
- sherlockholmese/monsgeek-linux (MIT): docs/QMK-VIA-RESEARCH.md (MonsGeek M1W, YC3121)
- RT-Thread bsp/yichip yc3121-pos and yc3122-pos (Apache-2.0): headers, ROM list, YC3122 SVD
- ClosetPie107/8bitdo-u2w-custom-firmware (MIT) and carterworks/slop 8BitDo notes:
  a patched program runs on a YC3121-L game pad; reads from outside are masked
- TechPowerUp GamaKay TK75HE and Glorious GMMK 3 HE teardowns (YiChip YC3x, YC3121-L)
