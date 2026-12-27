# WCH chip loader (CH32V30x, CH32V20x, CH32F20x)

Some keyboards use a WCH chip: the ATK68 V2 "ARBITER" board is reported as a
CH32V305/307, and WCH sells a Hall effect reference design on the CH32V305.
NuPhy's Halo65 HE and Field75 HE look like the same family (a guess).

Every one of these chips has a loader built into the chip itself. Soul HE can
talk to it from `app/wchisp.mjs`. Nothing here has run on a real keyboard yet:
it is built and checked in host tests only.

## How it works

1. Open the case once. Hold the chip's BOOT0 pin high while you plug the
   keyboard in. The chip starts its own loader and shows up as USB
   **4348:55E0** (newer chips: **1A86:55E0**).
2. Soul HE asks the loader which chip it is and reads its settings. It only
   reads them; it never changes them.
3. Soul HE erases the start of the flash, writes the Soul file, checks every
   piece, and restarts the keyboard.

The loader lives in the chip, not in the flash, so it can't be erased. If a
write stops half way (unplugged cable, closed program), the keyboard is not
lost: hold BOOT0 again and write again.

## The one big rule: the stock file comes first

WCH's loader **cannot read the chip back**. So, unlike the Artery and STM32
recovery modes, Soul HE can't save the keyboard's own firmware before it
writes. The only way back is the maker's own firmware file.

So Soul HE **refuses to erase anything** until you load the maker's stock file
for that keyboard and it passes these checks:

- it is a program for this chip (RISC-V for CH32V, Arm for CH32F);
- it fits in the chip;
- it is a copy of the **whole chip**, starting at address 0. Many makers only
  publish an update file for the part behind their own bootloader (it starts
  at 0x4000 or 0x5000). Such a file would leave the keyboard without its
  bootloader, so it is refused as the way back;
- it is not a Soul file.

Before the erase, Soul HE saves a small record: the chip, its unique ID, its
settings bytes and the SHA-256 of the stock file. To go back, use **Put the
stock firmware back** (`restoreStock`) or WCH's own tool, with BOOT0 held high.

## What Soul HE refuses

- A chip that is not in its list (`WCH_CHIPS`: CH32V303/305/307, CH32V203/208,
  CH32F203/205/207/208). Anything else stops right after the chip says its ID.
- A chip with **read protection** on (RDPR is not A5), or any part of the flash
  **write-protected**. Turning that off wipes the chip and is the maker's lock.
  Soul HE leaves it alone.
- Any command that changes the chip's settings, protection, OTP or data flash.
  There is no code for them, and a guard stops them before they are sent.
- A file that is not a Soul build (it must carry Soul's USB ID 1209:0001).

## Windows driver

Windows needs its own WinUSB driver on 4348:55E0 before a browser or Soul HE
can reach the loader. `desktop/drivers/drivers.txt` (for QMK's driver
installer) lists 4348:55E0 and 1A86:55E0 too, but the program's driver button
installs only the line of the chip it stands next to, and no card for these
has one yet. If WCH's WCHISPTool put its own CH375 driver there, WinUSB replaces it.

## What is still needed

- A Soul build for the CH32V30x (the ch32v port, a separate job).
- One whole-chip stock file per keyboard model, and where BOOT0 is on the board.
- A first test on a real keyboard.

## Where the facts come from

The protocol is the one the open tool **wchisp** documents
(https://github.com/ch32-rs/wchisp, GPL-2.0). `app/wchisp.mjs` is a new
implementation written from those facts; no code was copied. The other open
tool, wch-isp (sourcehut), could not be reached from here.

## Files

- `app/wchisp.mjs`: the loader protocol, checks and install.
- `app/fake_wchisp.mjs`: a pretend chip for tests.
- `app/tests/wchisp_check.mjs`: `node app/tests/wchisp_check.mjs`.
- `app/usbcap.mjs`: reads a USB recording of a WCH write back in the clear.
- `app/routes_wch.mjs`: proposed catalogue rows (not wired in yet).
