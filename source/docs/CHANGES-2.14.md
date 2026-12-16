# Soul HE 2.14.0 (any-keyboard release, 2026-12-16)

Firmware for the MAD68 HE Limited and MadLions V1 boards is unchanged (2.09).
Everything below is new support for other keyboards. **None of it has run on
a real keyboard yet**: every new route is tested only with pretend keyboards
in the program and with the firmware running in an emulator.

## New keyboards with no case opening (beta)

| Keyboard | Chip | How Soul goes on | Way back |
|---|---|---|---|
| Wooting 80HE | GigaDevice GD32F425 | Wooting's own bootloader (Pause + Right arrow at plug-in), never written | Wootility's own update |
| NuPhy Air75 HE | Artery AT32F405 + two SPI converters | NuPhy's own update mode, never written | NuPhy's updater with the stock file (archived publicly) |
| Keychron Q0-Q6, Q12, K2-K10 HE; Lemokey L1, P1-P3 HE (35 layouts) | ST STM32F401xC | the chip's own ROM update mode (Esc / reset button at plug-in) | the whole chip is saved twice first and put back on request |
| 33 more MadLions boards (MAD68 R, MAD60/68 Pro, Light, MAG68, Z60/Z68, MAD63 HE, Artery FIRE68/NANO68 revisions, MAD60 HE RGB ISO) | Artery AT32F405 | MadLions' updater, same route as the V2 boards | stock file from MadLions' server, checked to be an AT32F405 program first |
| Any RongYuan Artery model (Attack Shark, MonsGeek, Akko, ...) | Artery AT32F405 | RongYuan's updater | the maker's offline update file (ry_upgrade), read as bytes only and matched to the model number |

Wooting, NuPhy and Keychron builds are wired only, with the lights off.

## Soul AT32 files 1.5: universal key finder

The key finder now also learns boards the old one refused: one-hot columns,
74HC164 / 595 shift-register columns, a CD4017 counter with no reset pin,
and external SPI converters. The wiring is kept in its own flash page
(SOULWIRE). Pins the finder never touches are now set per board, not per
chip family.

## Safer brand handling

- RongYuan boards are now told apart by their model number (0x8F), never by
  USB ID: boards on YiChip or ry6602 / ry6609 chips are refused plainly.
- RongYuan-made boards under other brands' IDs (Cherry Xtrfy TMR, MSI
  STRIKE 700 HE, VGN Neon75, Hator, 39AB) are recovery mode only until their
  update mode is confirmed.
- The program never sends anything to Razer keyboards.
- 37 more boards from other brands are listed with what each one needs;
  MelGeek is an HPMicro RISC-V chip (not Nuvoton).

## Research build (not offered in the program)

- Bytech / Geehy boards (AULA HERO HE, RK68 HE, FURYCUBE): a Soul build at
  0x08010000 with a safety net, a stock-file wrapper and a USB capture reader.
  Blocked on one recording of the maker's updater and the pin map
  (docs/BYTECH.md).

## Debug probe (advanced)

A cheap CMSIS-DAP probe (Raspberry Pi Debugprobe, WCH-Link, DAPLink) wired to a
board's SWD pads can identify its chip, save it and install Soul where there is
no update route (app/probe/). The case has to be opened for this.
