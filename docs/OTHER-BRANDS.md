# Other brands' Hall effect keyboards (Soul HE 2.9.0)

Research done on 2026-12-15 from public sources only: open-source projects,
vendor web drivers as others archived them, and reviews. Nothing was run on
any keyboard. The full notes, with every source link, are in `docs/research/`
(`vxe-atk.md`, `attackshark.md`, `aula.md`, `others.md`). The program's list
is `app/devices.mjs` (`KEYBOARDS` for MadLions' USB vendor ID, `OTHER_BOARDS`
for the rest); `app/tests/brands_check.mjs` and `app/tests/brands_ui.cjs`
check it.

> **Soul HE 2.10.0:** Artery AT32F405 boards (RongYuan and MadLions V2) now
> take Soul AT32 through the chip's own recovery mode, with the key finder
> learning the wiring. See `AT32-KEY-FINDER.md`. Not yet run on a real board.

## What the program does with each

| Board | USB IDs | Chip / platform | In Soul HE 2.9.0 |
|---|---|---|---|
| MadLions MAD68 HE Limited | 373B:105C | Geehy APM32F405 (V1) | Supported (bundled Soul 68 HE) |
| Other MadLions V1 boards | 373B:1053-105D, 1202 | APM32F405 (V1) | Auto-build from the board's own stock file |
| **ATK68 V2 Pro** | 373B:1048 | MadLions controller (ATK "DUCKBREAD") | **New: auto-build.** Update-mode ID is taken from the stock file's own header (not public); refused unless the file is the V1 layout, the wiring reads cleanly, and the 0x2001FFFC update-mode flag is in it |
| ATK RS7 RGB | 373B:1044 | MadLions controller, 6 rows x 16 | Listed, possible later: the Soul V1 builds are 5-row |
| ATK EDGE / RS6 / RS7 V2 / 68 RX / Hex80 | 373B:10xx-13xx | ATK "BITYUAN" (480 MHz class chip, model not public) | Listed as not possible |
| ATK68 V2 | 373B:105E, 10C2 (update 2029) | ATK "ARBITER" (reported WCH RISC-V) | Listed as not possible |
| ATK68 / ATK75 first versions, ATK68 Air | 1A81:207E/2083/2075/2082, 373B:1005 | ATK "GTECH" (two chips) | Listed as not possible |
| RongYuan "RY5088" boards: most Attack Shark HE, MonsGeek FUN60 / M1-M3 V5 HE, Akko, Ajazz, Epomaker, Gamakay, VKMS, Hator, ... | 3151:5029/502D/502F/5030, update 3151:502A; newer 39AB:9016; own IDs 38EE, 374A, 379A | Artery AT32F405 (+ PAN1080 radio) | **Since 2.10.0: Soul AT32** through the chip's own recovery mode (BOOT pad) and the key finder, see `AT32-KEY-FINDER.md`. Firmware-file check recognises their images |
| Older RongYuan boards | 3151:4010/4035/502C | YiChip YC3121 | Listed as not possible |
| Keychron Q0-Q6, Q12, K2-K10 HE; Lemokey L1, P1-P3 HE | 3434:0B00-0BC1, 0E20-0EA1; 362D:0510-0630 | ST STM32F401, ROM DFU 0483:DF11 | **Soul builds for all 35 layout variants** (wired only, no lighting), generated from Keychron's GPL source; not yet run on a keyboard. See `KEYCHRON.md` |
| AULA HERO HE family | 372E:103E, update 314B:03EC | Geehy APM32 (Bytech board) | Listed, needs a closer look. Firmware-file check recognises the Bytech layout |
| AULA MINI 60 HE, F75 HE; AJAZZ AK820/AK980 MAX HE; Epomaker HE80 | 0C45:80A2/80B2/8032/80A1/80B1/8043/8092, 38A6:2729/2742 | Sonix SN34F280 | Listed as not possible (no open Hall-key code for this chip) |
| AULA WIN 60/68 HE PRO/MAX | 1CA2:1901/1902 | RISC-V | Listed as not possible (Soul is ARM-only) |
| AULA WIN 60/68 HE (standard), HERO 68 HE PRO/ULTRA, AG75 | 2E3C:C365, 1CA5:0407/0409, 38A6:28DE-28F2 | not known | Listed, needs a closer look |
| DrunkDeer, NuPhy Air75 HE | 352D:*, 19F5:6120 (update 6F10) | not known | Listed, needs a closer look |
| Wooting | 31E3:* | GD32 | Listed as not possible |

The Windows program only asks for access to these vendor IDs, lists only the
products above (so a maker's mice or webcams stay out), and sends nothing to
any keyboard that isn't MadLions or ATK until a button is pressed.

## Why most of them can't take Soul today

- **RongYuan (Attack Shark and about 60 brands).** Same chip as MadLions V2 and
  the update protocol is documented (dot-agi/ry5088-flasher, MIT) and unsigned,
  but: entering update mode erases the program; the bootloader is only reached
  from the running firmware, so a build that boots without USB needs the case
  opened (BOOT0 pad, Artery ROM DFU 2E3C:DF11); stock images are public for
  only three Attack Shark models; models share USB IDs (the real model is a
  dev_id read with vendor command 0x8F); HE and TMR versions are wired
  differently. Needs: a libhmk AT32F405 target linked at 0x08005200 with the
  512-byte "AT32F405 8KMKB" header, settings kept clear of 0x08028000 and the
  calibration page at 0x08032000, a RongYuan flasher in the app, and one board
  on the desk with a stock dump taken first.
- **Keychron / Lemokey HE.** Safest: the update mode is in the chip's ROM and
  Keychron publishes full GPL QMK source with pins. The STM32F401 port and a
  build per layout variant exist (`KEYCHRON.md`); the program still needs the
  DFU path (WebUSB) to install them.
- **AULA.** Five different platforms. The Bytech/Geehy HERO boards are the best
  fit (Geehy chip, plain firmware file, app at 0x08010000), but the update
  tool's protocol and the wiring are unknown: one USB capture of an update and
  the stock file would settle it.
- **ATK.** Only the DUCKBREAD boards use the MadLions controller; the newer
  BITYUAN boards use a different, much faster chip.

## No case opening (Soul HE 2.11.0)

MadLions V2 boards and the 34 RongYuan models whose stock firmware is on
RongYuan's server now get Soul AT32 through the maker's own updater, with no
case opening: see `CASE-FREE.md`. Other RongYuan models keep the
recovery-mode route (BOOT pad), because there is no way back to stock
through the updater for them.

Also found while researching (not built): the Wooting 80HE has a proven
case-free route (openwoot through Wooting's own bootloader), and so does the
NuPhy Air75 HE. Keychron HE boards have a reset button under the spacebar
keycap that starts the chip's own recovery mode without opening the case.
