# Soul on WCH CH32V30x keyboards

**Status: built and checked in the emulator and with PC tests. Never run on a real keyboard.**
Nothing here has been tried on hardware. Read "What is not tested" before anyone uses it.
Round 5: the install is on screen as a beta, in the open-the-case box on the Home page
(`app/opencaseui.mjs`). It only goes ahead with a whole-chip stock file, so no keyboard in the
table below is marked as offered yet (their makers' files are app-only).

Soul CH32V is Soul HE for keyboards built on WCH's CH32V303, CH32V305 and CH32V307 chips.
These are RISC-V chips. Inside, they are laid out like an STM32F105/107: same kind of pins,
same ADC, same flash controller.

It is the same "universal" design as Soul AT32 HE (`docs/AT32-KEY-FINDER.md`). Nothing about
the board is compiled in. The Soul HE key finder finds the sensors, the scan and the key order on
the keyboard itself, and writes a wiring block. The firmware reads that block at power-up.
`fw/src/soul_at32.c`, `soul_finder.c` and `soul_wiring.c` are used exactly as they are. Only a
thin chip layer is new. The keyboard answers with the same commands, so the Soul HE program shows
the same key finder screens.

## Which keyboards

| Keyboard | USB IDs | Chip | Way in | Build |
|---|---|---|---|---|
| ATK68 V2 "ARBITER" | 373B:105E, 10C2 (boot 373B:2029) | CH32V305/307 (one public mod repo says so) | ROM ISP, open the case | `soul-ch32v` |
| MadLions "Fire" class: FIRE68 family, NANO68 / Pro / Plus / Ultra, MAD68 R (Fire), MAD 68 Pro R | see the research note `any-keyboard-r2/madlions.md` | WCH RISC-V, confirmed for MAD 68 Pro R and NANO68 Pro (HallJoy); CH32V30x class [likely] | ROM ISP, open the case; maker's bootloader at 0 (see "The way back") | `soul-ch32v` |
| MCHOSE group A (11 boards: Jet 75 I/II, Zero75X, Ace 68 I/Pro/Air II, Ace 60 Pro, Ace 60X I/II, Mix 87 I) | 41E4:2103 ... 2126, 3837:3002 | WCH RISC-V, app at 0x5000 | ROM ISP, open the case; maker's bootloader at 0 (see "The way back") | `soul-ch32v` |
| AULA WIN 60/68 HE PRO/MAX (XSYD) | 1CA2:1901/1902 (boot 1C4F:EE88) | "XS105 / SI2828C", CH32V30x layout [guess] | ROM ISP only if it really is a CH32V | `soul-ch32v` |
| Royal Kludge HE (C61 / C68 / C84 / C87 / C96 / C98 HE, X87, M75 HE) | 1CA2:1601-161B (boot 1C4F:EE88, the XSYD loader, from RK's own web driver) | same loader as the AULA WIN HE PRO/MAX; chip [guess] | as XSYD; RK's stock file kept first (no read-back) | `soul-ch32v-xsyd` [if the chip is confirmed] |
| WCH's own magnetic keyboard reference | - | CH32V305 + CH448 mux, high-speed USB | ROM ISP | `soul-ch32v` |

The chip on most of these boards is not confirmed by a photo. One clear photo of the chip, or one
stock image, settles each one.

Not done: CH32V20x and CH32F20x (the Arm twin). See "Other WCH chips" below.

## The builds

| Build | Where it goes | RAM it needs | Keys / profiles | Offered |
|---|---|---|---|---|
| `soul-ch32v` | 0x08000000 (bottom of flash) | 64 KB | up to 88 keys, 2 profiles | yes, through the ROM ISP |
| `soul-ch32v-96k` | 0x08000000 | 96 KB | up to 110 keys, 4 profiles | yes, only on a chip already set to 96 or 128 KB RAM |
| `soul-ch32v-xsyd` | 0x08004000 (behind the XSYD 16 KB bootloader) | 64 KB | 88 / 2 | **no, research** |
| `soul-ch32v-mchose` | 0x08005000 (behind a 0x5000 bootloader: MCHOSE, MadLions Fire) | 64 KB | 88 / 2 | **no, research** |

Build them with the xPack RISC-V GCC on the PATH:

    python3 build.py -k soul-ch32v --deps /home/claude/deps

The output is `build/<kb>/<kb>.bin` and `build/<kb>/<kb>.json` (see "Image layout").

### Why 88 keys

These chips share one block of fast memory between code and RAM. The option bytes pick the split:
128, 96, 64 or 32 KB of RAM. A CH32V307 usually comes set to 64 KB. Soul AT32 HE needs about
77 KB for 110 keys. So the 64 KB build keeps 88 keys and 2 profiles (enough for 60%, 65%, 75% and
TKL boards). A keyboard with more than 88 keys gets its first 88 keys working and the rest dead.
The key finder does not warn about this yet (see "Still owed").

**Soul never changes the option bytes.** If the chip is set to less RAM than the build needs,
the firmware stops at power-up, before it touches anything. The keyboard then shows nothing on
USB. The ROM ISP (BOOT0) still works, so the stock file can go back on.

## How to install (beta, open the case once)

You need: the keyboard, a small wire or tweezers, and the **maker's whole-chip stock file** for
this exact keyboard. Soul HE erases nothing without it, because this loader can't read the chip back.

1. Unplug the keyboard and open the case.
2. Find the chip (WCH, marked CH32V303 / 305 / 307). Find its **BOOT0** pin. Boards often bring it
   out to a pad or a two-pad spot marked BOOT, B0 or BT. Next to it you need a 3.3 V point
   (a pad marked 3V3 or VCC, or the chip's own 3.3 V pin).
3. Hold BOOT0 to 3.3 V while you plug the keyboard in. Let go after a second.
4. In Soul HE, Home page, "WCH CH32V keyboards" box: press **Find the chip in its loader**.
   The box reads the chip's ID and settings (read only), and stops if the chip is locked.
5. Press **Load the stock file** and pick the whole-chip file. The file must match the chip (size, and not a Soul file).
   Soul HE keeps it and saves a copy to your disk.
6. Press **Install Soul CH32V**. Soul HE picks the build that fits the chip's RAM (96 KB or more: 110 keys;
   64 KB: 88 keys; 32 KB: refused), writes it, checks every byte, and restarts the keyboard.
7. The key finder opens and learns the wiring.

The way back: BOOT0 again, then **Put the stock firmware back** in the same box.

If you can't find the pad: send a sharp photo of the whole board (both sides, chip markings
readable) before you try anything. Don't guess with a wire on a pad you are not sure of.

Round 5 fix: `app/wchisp.mjs` used to guess where an image is linked from its vector table. Soul
CH32V's vector table holds jump instructions, so the guess said "linked at 0x12800" and refused
real Soul builds. It now reads the place from Soul's own info block at 0x1A0.

## The way in: the chip's own ROM ISP (open the case)

Every CH32V30x has WCH's loader in ROM. No program can erase it.

1. Unplug. Open the case. Find the BOOT0 pin or pad of the chip.
2. Hold BOOT0 high (to 3.3 V) while plugging in. BOOT1 must be low.
3. The chip shows up as **USB 4348:55E0** (WCH ISP). Let go of BOOT0.
4. The PC flasher writes the image at 0x08000000 and resets the chip.

The CH32V30x has **no documented way for a running program to start the ROM loader**. Newer WCH
chips have one; these do not. So there is no "hold Esc while plugging in" and no "update mode"
button for this chip. Every update, and the way back to stock, goes through BOOT0 again. In Soul
CH32V, "update mode" is a plain restart.

### The way back to stock

The WCH ISP **cannot read the flash back**. It can only write and compare. So nobody can save the
stock firmware from the keyboard through it.

**Rule: Soul HE must have the maker's stock file for this exact keyboard before it erases
anything.** No stock file, no install. The stock file goes back on the same way (BOOT0, write at
0x08000000).

For boards behind a maker's bootloader (MCHOSE, MadLions Fire, XSYD), the maker's update file
holds only the app, not the bootloader. Writing the whole chip through the ROM ISP erases that
bootloader. Going back to stock then needs a full image (bootloader + app), which only a probe
read (WCH-Link) of a stock keyboard gives. Until such a full image exists for a board, Soul HE
must not offer the ROM ISP route on it. (A flasher that erases only from the app address up keeps
the bootloader. That is the safer way, and the wchflash work decides it.)

### Read protection

Makers often turn on read protection (RDPR). With it on, the WCH ISP refuses to write, and the
only way to turn it off is to rewrite the option bytes, which also wipes the chip. **Soul HE must
never do that.** The flasher reads the chip's config first. If RDPR is not 0xA5 (not protected),
or any write-protect bit is set (WRP not 0xFFFFFFFF), it stops and says the keyboard cannot take
Soul this way.

## Case-free: through the maker's own updater

Not offered. For each maker bootloader the same two things are missing:

- whether it checks the image (CRC, signature, a tag at the end) before it starts it, and
- how a running program gets back into it, so that the maker's updater can put stock back on.

| Bootloader | Known | Missing |
|---|---|---|
| XSYD (AULA WIN HE PRO/MAX), 1C4F:EE88 | 16 KB, app at 0x08004000 with `j` at its first word; TEA keys public; takes offline .bin files (OpenAula, Apache-2.0) | the way back in from an app; whether XS105 is really a CH32V and how much RAM it has (stock RAM use stops near 32 KB, so it may be a 32 KB part: then not even `soul-ch32v` fits) |
| MCHOSE group A | app at 0x5000 | everything about the loader |
| MadLions Fire (FGG hub) | app at 0x5000, settings page at 0x08020100 (NANO68 Pro), `51 00 AA BB` boot command [likely] | signing, the jump into the loader |

The research builds `soul-ch32v-xsyd` and `soul-ch32v-mchose` start at the right address and boot
in the emulator with a stack and registers that are not theirs. Their own settings pages sit at
0x08026000..0x08030000, which on XSYD boards is inside the maker's config area (0x08020000 ..
0x08038000). That is fine only because the way back puts the maker's file back.

## Image layout (for the PC flashers)

Every Soul CH32V image is a plain binary. Byte 0 of the file goes to flash address
`0x08000000 + app_origin`. The chip also shows the flash at address 0, so the code is linked to run
at `app_origin` (low addresses).

| Offset in the file | Size | What |
|---|---|---|
| 0x000 | 4 | `jal x0, reset` (opcode 0x6F in the low 7 bits): the reset entry. Behind a maker's bootloader this is the word the bootloader jumps to |
| 0x004 .. 0x19F | | interrupt vector table (104 entries, 4 bytes each) |
| 0x1A0 | 32 | **info block**, little-endian, below |
| 0x1C0 .. end | | code, then the start values of RAM data |

Info block (`fw/hardware/ch32v30x/ch32v_image.h`):

| Offset | Type | Field |
|---|---|---|
| +0 | char[8] | `SOULCH32` |
| +8 | u8 | version, 1 |
| +9 | u8 | flags: 0x01 bare (app_origin 0, ROM ISP route), 0x02 behind a maker's bootloader, 0x04 offered to owners |
| +10 | u16 | RAM the build needs, KB |
| +12 | u32 | app_origin (flash offset: 0, 0x4000, 0x5000) |
| +16 | u32 | image size in bytes (= file size, a multiple of 4) |
| +20 | u32 | CRC-32 (zlib / IEEE) of the whole file with these 4 bytes set to 0 |
| +24 | u32 | settings_from: first flash offset Soul writes at run time |
| +28 | u32 | settings_end: flash offset after the last one (0x30000) |

Limits a flasher must check (`fw/keyboards/soul-ch32v/tests/check_ch32v_image.py` does them all):

- the file starts with the `jal` and its target is inside the file;
- magic, version 1, size = file size, CRC matches;
- `app_origin + size <= settings_from` (the image never reaches Soul's own pages);
  `soul-ch32v`: at most 155,648 bytes (0x08000000 .. 0x08026000);
- flags bit 0x04 clear = research build: never write it to an owner's keyboard;
- the chip's RAM split (option bytes, USER bits 7:6: 00 = 128 KB, 01 = 96 KB, 10 = 64 KB,
  11 = 32 KB) gives at least the RAM in the block. If not, do not write (the firmware would
  stop at power-up anyway);
- erase whole 4 KB pages from `app_origin` up to `settings_end` (0x30000): this clears stale
  data in Soul's own pages too. Never erase below `app_origin` behind a maker's bootloader;
- never write option bytes, never "unprotect", never mass-erase.

Each build also writes `<kb>.json` beside the `.bin` with the same facts (address, size, max size,
RAM, CRC-32, SHA-256, offered, route).

## Flash map of `soul-ch32v`

| Flash offset | What |
|---|---|
| 0x00000 .. 0x25FFF | the image (152 KB room, about 105 KB used) |
| 0x26000 | wiring block page (key finder) |
| 0x27000 | SOULWIRE page (universal finder) |
| 0x28000 .. 0x2FFFF | settings (wear-levelled, 32 KB) |
| 0x30000 .. | never touched |

The firmware's flash code refuses any erase or write below 0x26000. Erased flash on these chips
reads 0xE339 per half-word, not 0xFFFF: the chip layer and the settings code know this.

## How it runs

- **Clock:** the internal 8 MHz oscillator, PLL x 12 = 96 MHz. Not 144 MHz: WCH says flash
  reads above 120 MHz need extra care, and 96 MHz gives full-speed USB its 48 MHz directly. ADC at
  12 MHz.
- **Crystal:** measured at power-up against the internal 40 kHz oscillator (timer 5). Used only
  to clock the high-speed USB PHY (8, 12, 16, 20, 24, 25, 32 MHz all work).
- **USB:** CH32V305/307 have a high-speed port (PB6/PB7, built-in PHY, up to 8 kHz polling) and
  a full-speed one (PA11/PA12). The firmware tries the port the key finder recorded; else it
  checks whether the PC pulls PA11/PA12 low; if the PC has not talked within 2 s, it restarts on
  the other port. CH32V303 and unknown chips use full speed only.
- **Pins the finder never touches:** PA13/PA14 (debug), the USB pair in use, the crystal pins,
  port E. Soul AT32's own rule also keeps PB14/PB15 out while high-speed USB is in use (they are
  the AT32's USB pins); on a CH32V they are ordinary pins it then cannot use.
- **Lights:** none. No light code is built.

## What was checked

- All four builds compile with `-Wall -Wextra -Werror` (xPack riscv-none-elf-gcc 14.2,
  `rv32imc_zicsr_zifencei`, ilp32).
- `fw/keyboards/soul-ch32v/tests/check_ch32v_emu.py` (Unicorn): 344 checks over the four builds.
  Reset entry; RAM check stops on too-small option-byte splits before touching RAM; clocks (PLL
  x 12, dividers); crystal measured at 8, 12 and 25 MHz, none; high-speed or full-speed port
  picked by chip, crystal and wiring; only that controller set up; main loop runs; watchdog fed;
  erased flash gives "no wiring block"; first boot writes settings only in Soul's own pages, in
  half-words, with the flash unlocked; second boot writes nothing; option-byte key register never
  written; the 2-second USB fallback restarts on the other port and a power cut forgets it;
  builds behind a maker's bootloader start from their own address.
- `fw/keyboards/soul-ch32v/tests/check_ch32v_image.py`: 32 checks of the image layout and `.json`.
- Soul AT32 HE: `soul-at32` and `soul-at32-ry` build byte-identical to before (apart from the
  per-build random USB GUID, gzip time and the vendor CRC over them). Its PC tests pass
  (sa_host_test 915 checks, sa_universal_test 1643 checks).

## What is not tested

Everything on a real chip. In particular:

- USB enumeration on either port (TinyUSB's WCH drivers were not run; the emulator has no USB);
- the ADC readings and timing of a real Hall sensor scan;
- the crystal measurement on a real LSI (the LSI is only good to about 10 %, the measurement
  uses a ratio so this should not matter);
- flash erase and write timing, and that 0xE339 is the erased value on every CH32V30x part;
- the QingKe core settings (`csrw 0xBC0`, `0x804`), which Unicorn cannot run;
- which chip, which RAM split and which pins each keyboard really has.

## Other WCH chips

- **CH32V20x** (CH32V203/208): RV32IMAC, 20-64 KB RAM, full-speed USB only. Soul needs about
  61 KB RAM even at 88 keys, so only the 64 KB parts (CH32V208) could take it. Not built.
- **CH32F20x** (CH32F203/205/207): Cortex-M3 twin of the CH32V20x/30x with the same peripherals.
  The chip layer would mostly carry over with an Arm start-up. Not built.
- **CH32V30x 32 KB parts** (CH32V303CBT6/RBT6, CH32V305RBT6/FBP6 and any chip set to 32 KB): do
  not fit. A smaller Soul (fewer keys, no Key Print history) would be needed.

## Still owed

1. One chip photo or stock image per board, to confirm chip and RAM split.
2. Done in round 4: the key finder now reads the build's real key count (libhmk's own info says 88
   on the 64 KB build, where the finder's info said 110). It says so on the finder screen, stops
   taking keys at 88, and refuses to save more (`app/at32finder.mjs` keyLimit, `app/tests/keylimit_check.mjs`).
3. Done in round 4: "Restart in recovery mode" on a Soul CH32V keyboard no longer restarts and waits
   for an Artery chip. It shows the BOOT0 steps instead. Soul HPM and Soul M480 get their own
   steps too (`app/soulchip.mjs`, `app/tests/soulchip_ui.cjs`).
4. For the maker bootloaders: their image checks and a way back in, before any case-free offer.

## Sources

- WCH register and boot facts: WCH's public EVT examples (openwch/ch32v307, read for facts only,
  no file copied: they carry no licence), ch32fun (MIT), wchisp (GPL-2.0, ISP protocol and the
  option-byte layout), OpenAula (Apache-2.0, XSYD facts).
- USB: TinyUSB 0.20 WCH drivers (MIT), both compiled side by side
  (`fw/src/hardware/ch32v30x/usb_dual.c`).
- Board facts: the project research notes (outside this repository, in the handover folder
  `madlions-68he/research/`): `any-keyboard-2026-12-16/chip-families.md` sections 3-4,
  `any-keyboard-r2/madlions.md`, `any-keyboard-r2/other-brands.md`, and
  `any-keyboard-r3/ch32v.md` (this port's write-up).
