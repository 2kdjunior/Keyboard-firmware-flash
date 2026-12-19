# Nuvoton M480 keyboards (Witmod "M484" boards)

**Status: built and checked in an emulator and in host tests. Not tried on a
real keyboard.**

## Which keyboards

Keyboards that show up as USB **0416:7372** use a Witmod board with a
Nuvoton **M484** chip. Known ones:

- IROK ND75 HE, MU68, NA87
- E-YOOSO HZ-94
- AJAZZ AK820 MAX HE (wired 8K)
- ARDOR Viper (sold by DNS)

Inside the keyboard's own firmware there is a text like
`M484,01,KB,...,V1.00.09`. That is how you can tell.

The M484 is a fast ARM chip (Cortex-M4 with floating point, 192 MHz) with
512 KB of program memory, a small 4 KB second program area called the
**LDROM**, and **high-speed USB** (480 Mbit/s, so 8000 Hz polling works).

## Can Soul go on without opening the case?

**Not yet.**

The maker's updater (Witmod's tool, for example `ND75_Firmware_Upgrade_V12.exe`)
talks to the keyboard in its own way. Nobody has published how. Until
someone does, Soul cannot use that route safely.

What would change that:

1. one copy of the maker's update file, to look at Witmod's small loader at
   the start of the chip, and
2. one USB recording of the maker's tool updating a keyboard.

With both, the update protocol could be worked out. The files exist on the
makers' sites, but they could not be downloaded from here.

## The way in today: open the case once

The chip has two debug pads (Nuvoton calls them ICE_DAT and ICE_CLK, the
same as SWD). Any CMSIS-DAP debug probe can use them.

1. Open the case and find the pads near the chip.
2. Connect a probe.
3. **Check the lock.** The chip has a "lock" setting (CONFIG0, bit 1).
   - Not locked: save the whole chip first. Then Soul can go on, and the
     saved copy can always go back.
   - Locked: **stop.** A locked chip cannot be read. The only way to unlock
     it erases everything, including the chip's settings words. Soul never
     does that.
4. Write Soul M480 HE.

Soul HE's built-in probe tool does not have an M480 driver yet (it has
Artery and STM32-style chips). That is still to do.

## Nuvoton's own update mode (only on some boards)

Nuvoton ships a small loader for the LDROM ("ISP-HID", USB **0416:3F00**).
If a board has it, the app can write Soul through it (`app/nuvoton.mjs`).

It has hard rules:

- **The stock file first.** This loader cannot read the chip back. So the
  maker's stock file is the only way back. Without one, nothing is erased.
- **Never a locked chip.** The app reads the lock first and stops if it is
  set.
- **Only safe commands.** The app sends only: connect, sync, read ID, read
  settings, read version, read mode, write program, and restart. It never
  sends "erase all" (that rewrites the settings words) or "write settings".
  Any other packet is refused before it is built.
- **Checked.** After writing, the loader adds up what it wrote and the app
  compares that with the file.

We do not know yet if Witmod boards keep Nuvoton's loader in the LDROM.
Witmod's own loader sits at the start of the main program area instead.

## The Soul build

`fw/keyboards/soul-m480` is the universal Soul build for this chip. It uses
the same key finder as Soul AT32: the app finds which pins the keys and
sensors are on, so one build fits many boards.

- The finder's pin names (A0, B3, ...) are AT32 names. On the M480 they are
  mapped to real pins by a table in `fw/src/hardware/m480/soul_m480_hw.c`.
  The app has the same table (`app/nuvoton.mjs`, `m480PinName`). A test
  checks they match.
- 49 pins are mapped. Pins on port B can be read as analog (the chip's
  EADC). Pins the chip needs for other things are never touched: the debug
  pads (PF0, PF1), the crystal pins (PF2 to PF5), and the slow USB pins
  (PA12 to PA15).
- It needs the 12 MHz crystal for high-speed USB. Without the crystal it
  still starts (on the internal clock) and tells the app so.
- Soul only ever writes its own pages (from 0x34000 up to 256 KB). Never
  the start of the chip, never the LDROM, never the chip's settings words.
- "Go back to the maker's updater" restarts into the LDROM only if a
  program is there. Otherwise it just restarts.

Build it:

```
python3 build.py -k soul-m480 --deps <deps folder>
```

It needs OpenNuvoton's M480BSP (Apache-2.0) in `<deps>/m480bsp` for the
chip's register names.

## What was checked

- `fw/keyboards/soul-m480/tests/check_m480_emu.py` runs the build in an
  emulator (68 checks): start-up, clocks, register lock, flash rules, pins,
  analog reads, the way out to the LDROM, no-crystal start, the 256 KB
  part, and USB: the emulated computer resets the bus, reads the
  descriptors, sets the address and configuration, and gets an answer to a
  key finder command.
- `app/tests/nuvoton_check.mjs` (57 checks): the file checks, the update
  rules, and full writes to a pretend chip, including the way back to
  stock, a locked chip, a missing stock file, a wrong byte and a loader
  that stops answering.

## Still unknown

- Witmod's update protocol (see above).
- Whether Witmod boards have Nuvoton's loader in the LDROM.
- The real pin wiring of each board (the finder works that out).
- The exact chip package. Not every mapped pin exists on every package
  (the finder simply finds nothing on a missing one).
- High-speed USB on the real chip: the USB driver is TinyUSB's NUC505
  driver moved to the M480 (the same USB block). It has only run in the
  emulator.

## Sources

- OpenNuvoton M480BSP (Apache-2.0): register names, ISP-HID loader
  (`SampleCode/ISP/ISP_HID_20`).
- OpenNuvoton ISPTool (Apache-2.0): the PC side of the loader.
- TinyUSB (MIT): the NUC505 USB device driver.
- HallJoy (public docs on Witmod keyboards): the 0416:7372 interface, the
  `M484,...` identity text, Witmod's loader at the start of the chip.
