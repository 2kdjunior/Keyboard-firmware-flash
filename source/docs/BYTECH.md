# Soul on Bytech "BY" boards (research)

Boards: AULA HERO HE line (372E:103E), FURYCUBE M68HE v2 / M35HE (10A3), Royal Kludge RK68 HE
(10BF / 10C0), RK-C60 / R75 Pro (1058 / 1042 / 1043), IPI (105C, 106C, 10E0, 10F8 / 10F9),
GravaStar Mercury K98 Pro (10E5 / 10FE), Redragon K709 HE / K767-WL-M (105B), Dareu COOL 68
(1083 / 10E1).
Each one has the maker's bootloader, which shows up as **314B:03EC "APM32 HID"**, below
0x08010000. The maker's updater (BY_UpgradeTool) writes plain, unsigned image files through it.
Soul would install the same way, with no case opening.

**Status: research only. Nothing is offered to owners.** The firmware builds, and the image
wrapper works on made-up files. In the emulator, the build boots, enumerates and answers 7F AA 55.
Two things are still missing before any owner can get a file:

1. **No pin map yet.** The scan wiring is now partly read (see "How the keys are wired" below),
   but which sensor line each key uses is not proven. The build has no board compiled in
   (`SOUL_NO_BOARD`). It reads no keys, and `bytech_image.py` and `app/bytech.mjs` refuse it.
2. **The way back is an inference.** Soul's "leave" (below) has never been seen working on a
   board.

3. **The update protocol is not known.** No public source has the frames that the maker's
   updater sends to 314B:03EC (see "What public sources say" below). Soul HE can now *learn* them
   from one recording of the maker's tool, but nothing has been recorded yet.

The app's device rows for these boards stay "research".

## What is known (stock excerpt + public reports)

Sources: the stock excerpt in OpenAula (HERO 68 HE firmware 0x0320, `rgbFirmware0320.json`,
105,392 bytes from 0x08010000), read statically and traced in Unicorn. Also the FURYCUBE and
HallJoy notes, summarised in the research file `research/any-keyboard-r2/bytech-w669.md`.

| Item | Finding |
|---|---|
| Chip | Geehy APM32F405/F407 class: STM32F405 register map, UID at 0x1FFF7A10. The stock firmware contains Geehy FMC option-byte code, which Soul never uses. |
| Clock | HSE **12 MHz**, PLL M 12, N 336, P 2, Q 7, which gives 168 MHz with 48 MHz USB. Stock PLLCFGR 0x0700540C \| HSE. |
| USB | Stock picks the port by a mode byte (probably the polling rate). **OTG_FS on PA11/PA12** (AF10) for 1 kHz. **OTG_HS on PB14/PB15** (AF12) for higher rates, followed by four writes to the HS PHY (OTG_HS +0x200, +0x204, +0x210 \|= 1, +0x224 \|= 7). Soul uses OTG_HS at full speed on PB14/PB15 (the path proven on MadLions). It is unknown whether PA11/PA12 are wired on every board. |
| 8 kHz | The four PHY writes are behind `SOUL_BYTECH_HS_PHY` (sets flag `HS_PHY`). They are off by default and untested. Soul runs 1 kHz. |
| Analog | ADC on PA0–PA7, PB0, PB1. The scan index follows `(i%6+1) \| (i/6)<<3`, which suggests 18 groups × 6. The ADC sequence is rewritten inside the IRQs, so the key ↔ sensor map is **not** established. |
| Other pins | PC13 / PC14 / PC15 drive the column chain (round 5, below). Outputs PA12, PB2, PB12 and AF on PA8–PA10, PB6–PB8 are LEDs/timers (unresolved). |
| Stock settings | External SPI flash on SPI3 (PB3/PB4/PB5, CS PA15). Soul does not touch it. |
| Watchdog | The stock firmware starts IWDG itself. |
| 7F AA 55 | **Not in 0x0320.** The vendor dispatcher (command byte buf[1], sum of bytes 0..63 = 0xFF) has no 0x7F case. OpenAula lists 0x7F "enterBootloader" for the newer hub.aulacn driver only. The only reset in the excerpt that looks like a bootloader entry is OUT report **0x11 → plain SYSRESETREQ**, with nothing written first (no RAM flag, backup register or flash flag found). |
| Bootloader rules | The UUID password is checked before any erase. The bootloader **won't start an app whose trailer tag is wrong**, and it then stays in update mode across power cycles (FURYCUBE). No CRC or signature is known. |

## How the keys are wired (round 5, from the public HERO 68 HE 0x0320 excerpt)

Read statically from the stock code (ADC interrupt at 0x08010A60, step functions 0x080102E0 /
0x08010406 / 0x08010522 / 0x08010648, scan set-up at 0x08012BC0). Nothing was run.

- **Columns: a shift-register chain on PC13 / PC14 / PC15.** PC14 is the data line, PC13 the
  shift clock and PC15 the latch (74HC595 style). At the start of a frame the firmware shifts in
  two 1s, so two neighbouring columns are powered at once: the one being read and the next one,
  which gets time to settle. Every step shifts in a 0 and latches. There are **15 columns** per
  frame (14 steps plus the last one), and 15 × 6 = 90 scan slots (the set-up fills 90 per-key records).
- **Rows: two banks of sensor lines on the ADC pins.** Even columns read one bank, odd columns the
  other, so the powered neighbour never shares a line with the column being read. Each step sets
  the three ADCs (triple mode, 8 conversions each) to read one channel 4 times and then a second
  channel 4 times; the first sample of each channel is dropped and the other three are added.
  Bank A: ADC1 ch4 / ch6, ADC2 ch7 / ch2, ADC3 ch0. Bank B: ADC1 ch5 / ch8, ADC2 ch9 / ch3,
  ADC3 ch1. So the sensor lines are PA0–PA7, PB0 and PB1, which matches the analog pins set up
  at start.
- **Keys: a 108-entry table** (at 0x08029B9E in 0x0320) turns a key's logical position (Esc = 1,
  `1` = 15, Tab = 28, ...) into a scan slot; slot i is column i / 6, line i % 6. The public
  excerpt stops 18 bytes into it. What it shows: column 0 = Esc, Tab, Caps Lock, Left Shift,
  Left Ctrl on lines 1–5 (line 0 empty); column 1 starts 1, Q. So columns run left to right and
  lines top to bottom, as on the keyboard.
- **Not settled:** which ADC channel each of the 6 lines of a slot reads. Lines 2 and 5 would both
  come from ADC3, which reads only one channel per bank, yet they hold different keys (Tab and
  Left Ctrl). The firmware remaps keys again at run time through a RAM table (0x200168C4), so a
  static read can't close this. A Soul pin map built from this would be a guess, so none is
  compiled in.

`tools/bytech_scanmap.py FILE` prints all of this from a stock file (the owner's `firmware.bin`, a
raw app image, or OpenAula's JSON excerpt) and the whole key table when the file has it. With the
owner's full stock file, the next step is to run the scan code in the emulator with made-up ADC
values per channel and watch which key moves: that settles the line order without a keyboard.

## Layout (update file offset 0 = 0x08008000)

| Address | Content |
|---|---|
| 0x08000000–0x08007FFF | BY bootloader. **Never written.** |
| 0x08008000 | `"KB"` + UUID (6 bytes, starts 0x11/0x12) + VID LE + PID LE |
| 0x0800BFF8, 0x0800C000 | The 8-byte `"KB"`+UUID tag again |
| 0x08010000 | App vector table (Soul's, linked here) |
| ~0x0802FFF1 | Trailer: the tag once more |
| 0x08040000–0x0805FFFF | Soul's settings (sector 6), outside anything the maker's file covers |

## The firmware: `fw/keyboards/soul-bytech`

```
python3 build.py -k soul-bytech --deps ~/deps
```

- **Build:** driver stm32f405xx; linker `fw/linker/stm32f405-bytech.ld`, origin 0x08010000, code
  limited to below 0x0802FF00 (the trailer is at ~0x0802FFF1). The output is `build/soul-bytech/soul-bytech.bin` plus a `.json`.
  build.py prints `RESEARCH BUILD` and refuses any image that contains option-byte keys or code.
- **Image block:** `soul_image` (vendor 4, length and CRC filled in by build.py) is followed by
  `SOULBY01` (flags OFFER/BOARD/HS_PHY). OFFER is never set yet.
- **7F AA 55:** a 64-byte raw HID packet `09 7F AA 55 … sum` (bytes 0..63 sum to 0xFF), or Soul's
  own BOOTLOADER command. Soul disconnects from USB, waits 30 ms and **leaves**.
- **Leave:** finds the trailer, which must be the header's tag exactly once between the end of
  Soul and 0x08040000. It programs those 8 bytes to 0x00 (programming only, no erase) and resets.
  The bootloader should then refuse the app and stay in 314B:03EC. If no single trailer is found,
  it does a plain reset and writes nothing.
- **Safety net.** Each of these goes straight to *leave*:
  - a bad CRC, or a chip with less than 384 KB of flash (sectors 0–6);
  - a HardFault, MemManage, BusFault or UsageFault, or NMI;
  - a watchdog reset after one of Soul's own starts;
  - 2 starts in a row that never got set up over USB;
  - **no USB set-up within 10 s** of a start.

  Caveat: on a charger, a KVM or any port with no host, the board ends up in the BY updater and
  needs the maker's tool (the stock file, or the same Soul file again). After the first USB
  set-up there is no time limit.
- **Never:** writes below 0x08010000, option bytes, or any erase outside sector 6.

## Wrapping an image (owner's own stock file)

```
python3 tools/bytech_image.py info  firmware.bin          # parse the stock file
python3 tools/bytech_image.py check build/soul-bytech/soul-bytech.bin
python3 tools/bytech_image.py wrap  firmware.bin build/soul-bytech/soul-bytech.bin -o soul-by.bin
```

**What it checks:**
- size 0x20000–0x38000;
- `"KB"` + 0x11/0x12 UUID, repeated at 0x3FF8 and 0x4000;
- a sane vector table at 0x8000;
- exactly one trailer, between 0x08028000 and 0x0803FFF8;
- Soul's CRC and SOULBY01;
- Soul ends at least 16 bytes before the trailer.

**What it produces:** the stock bytes 0x0000–0x7FFF, then Soul, then 0xFF up to the trailer, then
the stock trailer and whatever follows it. A `.json` manifest goes next to the output.

**When it refuses:** research builds are refused unless `--research` is given (Python only, for
bench boards). `app/bytech.mjs` (`parseStock`, `parseSoul`, `wrapImage`) has the same checks and
no override.

The stock file is the `firmware.bin` inside the maker's updater package (or the same bytes from
hubx for the board's UUID). It is never committed or shipped.

## What is needed before a board file can exist

1. **Key ↔ sensor map** for one board (start with the HERO 68 HE, UUID 0x110000000003 family),
   with the mux-select pins and order. Ways to get it:
   - a probe-based trace of the stock firmware's scan;
   - the owner's notes from a stock key test;
   - a later stock build that keeps the table static.
2. **The leave seen working on a board:** zero the trailer, reset, and confirm the board stays at
   314B:03EC across a power cycle and takes the stock file back. Until then OFFER stays clear.
3. **One recorded stock update** (below), to confirm the bootloader commands and that it does not
   check more than the UUID and trailer.

## What public sources say about the update protocol (checked 2026-12)

- **The bootloader is built from Geehy's own USB example.** VID 0x314B is Geehy's USB vendor ID,
  and "Geehy" / "APM32 HID" are word for word the strings of the HID examples in Geehy's public
  APM32F4xx SDK (product ID 0x0107 there). The BY bootloader uses product ID 0x03EC, so the
  commands on top are BY's own. Geehy's public IAP examples only cover serial YMODEM and USB
  disk updates, not HID.
- **The maker's tool log** (posted by owners) shows: `_fw_version: "<uuid>"`, then
  `upgrade_send_verify_password done` (or `failed`), the bytes of each answer one per line after
  `res.receive_data:`, and `upgrade done`. Its `config.json` has `packet_time`, `retry_cnt`,
  the HID usage page (FF00/0001, or FF60/61) and a 2.4 GHz dongle ID 0603:1020.
- **No public source has the frames themselves.** Checked: HallJoy, OpenAula (its update page
  is a placeholder; it downloads the maker's EXE), the FURYCUBE notes, ten HERO 68 community
  projects, npm, and web and code search. The maker's updater could not be downloaded from here
  (the hosts were blocked), so it was not read either. A public dump of the bootloader itself
  was not found.

Checked again in round 5 (2026-12-22): GitHub code and repository search (gh), npm, the GravaStar
K98 Pro web-driver notes (sing2293/gravastar: no in-band update at all, the hub only opens the
download link), OpenKey (BY Tech v3 models), BrimDeck, m68he-driver-linux (which read a hubx
package's `firmware.bin` but not the tool) and Geehy's GitHub (USB IAP only as MSC host and
UART). No copy of BY_UpgradeTool or of its frames is public anywhere reachable from here;
hubx.pro, *.aulacn.com, archive.org, rkgaming.com and the Shopify CDN are still blocked.

So the protocol needs **one recording**. The tools below are ready for it.

## Learning the protocol from one recording (research only)

`app/bytech_iap.mjs` reads a USBPcap recording of the maker's tool writing the owner's own
`firmware.bin`, and works out how each frame is built: where the file bytes go, which bytes
count up (address, offset, block or frame number, length), which bytes are a checksum (sums,
XOR, CRC-16 and CRC-32 kinds), which frames get an answer and what the answer must say, and
the fixed frames before and after the data (password, erase, finish). It keeps the result
(a "template") **only if it rebuilds every frame of the recording byte for byte**. Otherwise it
says which byte it could not explain and keeps nothing.

```
node tools/by_learn.mjs update.pcapng firmware.bin -o by-template.json
python3 tools/by_capture.py update.pcapng --stock firmware.bin     # marks which file bytes each frame carries
```

With a template, the same code can build the frames for another file (Soul wrapped by
`wrapImage`, or the stock file again) and check every answer. If an answer before the first
write is wrong, it stops and nothing was written. **This writing path is locked:** it needs
`{ research: true }`, and the app never offers it. It has only been checked against three
made-up bootloaders in `app/fake_bytech.mjs`. Untested on hardware.

**What the one recording must show** before writing could ever be offered:

1. The frames to the normal-mode board that put it into update mode (expected: `7F AA 55`
   or report `0x11`), and that the board then shows up as 314B:03EC.
2. The password frame: that it carries the UUID from the file, and what the answer is when
   it matches.
3. Whether erase is one frame or happens per block, and that the tool never writes below
   0x08008000.
4. How each data frame says where its bytes go (address, offset or nothing), and which
   checksum it uses. The learner must rebuild the whole recording with no exceptions.
5. The finish frame, and whether it carries a size, a CRC or a sum of the file.
6. That the board starts the stock firmware afterwards (it shows up as 372E:103E again).

A second recording of the same tool writing a **different** stock version would show whether
the checksum and size fields were read right. Until then, frames whose value depends on a
whole-file checksum are only sent when the data frames have no checksum, or when the learner
found the checksum kind.

## Getting back to stock from Soul

Soul shows up as 1209:0001, so the maker's tool cannot find it in normal mode. The way back is:
Soul HE's **leave** button (or the raw `09 7F AA 55` frame), or the safety net. Each of these
zeroes the trailer and resets, so the board stays in update mode (314B:03EC), where the maker's
tool, or Soul HE with a template, writes the stock `firmware.bin` back. This has been checked in
the emulator only.

## Recording one update with the maker's tool (Windows)

1. Install Wireshark with the **USBPcap** option ticked, then reboot.
2. Unpack the maker's updater package (the .exe is a self-extracting archive), so that
   `BY_UpgradeTool.exe`, `config.json` and `firmware.bin` are in one folder. Keep a copy of
   `firmware.bin`.
3. Start Wireshark and pick the **USBPcap** interface that the keyboard is on. If unsure, unplug
   and replug the keyboard and watch which one gets traffic. Start the capture **before** the
   next step, so that the device descriptors are recorded.
4. Run the maker's updater and update the keyboard **to the same stock version it already has**.
   Do not unplug anything until it says done.
5. Stop the capture and save it as `update.pcapng`.
6. Print what was sent:
   ```
   python3 tools/by_capture.py update.pcapng                        # the bootloader 314B:03EC
   python3 tools/by_capture.py update.pcapng -d 372E:103E           # plus the board in normal mode
   python3 tools/by_capture.py update.pcapng --devices              # what the capture saw
   ```
   The output has one line per HID report: the time, the VID:PID, the direction, the endpoint or
   SET_REPORT/GET_REPORT, and the bytes. The first reports to the normal-mode board show how the
   tool asks the board to enter update mode. The later reports to 314B:03EC show the password,
   erase and write commands.

The capture contains the board's UUID and the stock image bytes, so keep it private.
`by_capture.py` only reads the file. It never talks to a device.

## Tests

- `python3 fw/keyboards/soul-bytech/tests/check_bytech_emu.py build/soul-bytech/firmware.elf`:
  Unicorn emulator, made-up header and tags, no vendor bytes. Covers boot, enumeration,
  7F AA 55, the safety net, and the "never" rules.
- `cc -DSOUL_BY_HOST_TEST …/tests/by_host_test.c` (command in the file): the frame and trailer
  logic.
- `python3 tools/tests/test_bytech_image.py`, `python3 tools/tests/test_by_capture.py`,
  `node app/tests/bytech_check.mjs`: made-up stock files and captures.
- `python3 tools/tests/test_bytech_scanmap.py`: the wiring reader on a made-up image (set
  `BYTECH_EXCERPT` to OpenAula's `rgbFirmware0320.json` to also check the public excerpt).
- `node app/tests/bytech_iap_check.mjs`: the learner against three made-up bootloaders
  (absolute address + 8-bit sum; Artery-like with no address in data frames and an answer only
  every 1 KB; report ID 9 by SET_REPORT with a CRC-16 and skipped blank blocks). It checks:
  - it learns each one exactly;
  - it writes Soul, then the stock file back;
  - another board's file is stopped at the password with nothing erased;
  - resent frames are handled;
  - a cut or wrong recording is refused;
  - nothing is sent without `research: true`.

## AULA W669 boards (2E3C:C365) for comparison

AULA WIN 60/68 HE Standard and Redragon K673/K686/K552-M use the Witmod W669 updater
(chip most likely Artery AT32F405). Soul HE already supports them **with the case open once**
(the chip's own ROM update mode). A case-free route still needs the AULA updater (its download
host is blocked from here; Soul HE can fetch it on the owner's PC) or one recording. Artery
publishes a USB HID update example (2E3C:AF01, commands 5AA0–5AA7, BSD licence), and the W669
updater may be built on it, but nothing confirms that. The details are in the research file
`research/any-keyboard-r2/bytech-w669.md`. The round-3 note `any-keyboard-r3/bytech.md` is not in this repository.
