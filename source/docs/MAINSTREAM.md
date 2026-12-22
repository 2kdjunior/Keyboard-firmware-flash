# Big-brand Hall effect keyboards (round 5, 2026-12-22)

Can Soul go on the Hall effect boards from the big gaming brands? Short answer: **not yet, on any of them.**
None of them pairs a chip Soul already builds for with a way in that can be undone. This page says why,
board by board, and what one would need to change that. Nothing here was run on a keyboard.

The rows are in `app/routes_mainstream.mjs` (wired into `app/devices.mjs`), checked by
`app/tests/mainstream_check.mjs`. The full research notes, with sources, are in
`research/any-keyboard-r5/mainstream.md`.

## The verdicts

| Board | USB ID (update mode) | Chip | Verdict | What is owed |
|---|---|---|---|---|
| SteelSeries Apex Pro TKL (2023), TKL Gen 3, Gen 3 Cyber / Steel | 1038:1628 (1629), 1642 (1643), 1660 (1661), 1662 (1663) | most likely ST STM32L412, like the Mini (128 KB program space, 40 KB memory) | **no way in yet** | one USB recording of a GG update; an STM32L4 port |
| SteelSeries Apex Pro, Apex Pro TKL (first), Apex Pro Gen 3 (full size) | 1610 (1611), 1614 (1615), 1640 (1641) | two ST STM32F103 (VC + RC) | **no way in yet** | a GG update recording; an STM32F1 port |
| SteelSeries Apex Pro Mini, Mini Gen 3 | 161E (161F), 1648 (1649) | ST STM32L412RB, locked | **no** (only a probe that erases stock) | - |
| SteelSeries Apex Pro Mini Wireless, TKL Wireless (2023 / Gen 3) | 1624/1626 (1625/1627), 1630/1632/1644/1646 (+1) | Nordic radio + ST key reader | **no** | - |
| Corsair K70 MAX | 1B1C:1BC0 | NXP LPC55 class (likely) | **no way in yet** | chip photo, update recording, LPC55 port |
| Corsair K70 PRO TKL | 1B1C:2B14 | ARM, model not known; most likely a second key-reading chip | **no way in yet** | chip photos |
| Corsair VANGUARD PRO 96 | 1B1C:2B0E | ARM with 2 MB+ program space, 330 KB+ memory | **no way in yet** | one look at its update file (it may be a GD32F470 or AT32F437, which Soul is close to) |
| Logitech PRO X TKL RAPID, G515 RAPID, PRO X2 RAPID | 046D:C35B, C363, C364 (ABDB) | Nordic nRF52833 | **no** (signed and encrypted updates) | - |
| Razer Huntsman V3 Pro family, V3 HE | 1532:... | NXP LPC55 + encrypted key chip | **no** | the program never sends Razer boards anything |
| ASUS ROG Azoth 96 HE, Falcata | 0B05:1C10, 1C2F | Nordic nRF54H20 + Zephyr | **no** | - |
| Glorious GMMK 3 HE | 342D / 3794 | YiChip YC3121 | **no** | - |
| Akko TAC75 HE (BY revision) | 38EE:0016 | Geehy APM32F405 class (Bytech) | **no way in yet** (now listed as Bytech, not RongYuan) | a Bytech update recording |
| Cherry Xtrfy MX 8.2 Pro TMR, K5 Pro TMR | 046A:012D, 0141 | Artery AT32F405 (RongYuan board) | **open case once** (existing Soul AT32 route) | TMR sensor range untested |
| Lemokey L1 / P1 / P2 / P3 HE | 362D:... | ST STM32F401 | **no case opening** (existing Keychron / Lemokey box) | - |

No USB ID in any public source (so no row): ASUS Falchion Ace 75 HE, HyperX Origins 2 Pro 65, Endgame Gear
KB65HE, Turtle Beach Vulcan II TKL Pro, Corsair MAKR 75, Ducky OK HE, Varmilo HE boards, Lemokey L0 HE / L5 HE 8K.
Not Hall at all: Ducky One X (inductive), ASUS Falchion RX Low Profile (optical), Azoth Extreme, Cooler Master
MK770 / CK721, HyperX Alloy Rise, Roccat. No Hall board found: Leopold, Cooler Master, Roccat.

## Why SteelSeries is still "no"

SteelSeries is the nearest. GG ships the firmware unencrypted and checks it with a CRC32 checksum, not a
signature. But:
- The TKL 2023 / Gen 3 chip is most likely the STM32L412 of the Apex Pro Mini. Soul has no port for it.
- On the Mini, SteelSeries locks the chip. The chip's own recovery mode then only offers "erase all", which
  also erases SteelSeries' update mode. GG can't put that back. So that way has no way back, and the program
  won't offer it.
- The one way with a way back is SteelSeries' own update mode (normal ID + 1). How it takes a file has never
  been recorded. One recording of a GG update would settle whether it takes a file SteelSeries didn't make.

## Why Corsair is still "no"

Corsair's update files are plain, but the chips differ per board, and Corsair's download server could not be
reached for this check. The VANGUARD PRO 96 is the one to watch: its file needs a big chip, and if that chip is a
GigaDevice GD32F470 or Artery AT32F437, Soul's existing chip layers are close. One look at its update file names it.
