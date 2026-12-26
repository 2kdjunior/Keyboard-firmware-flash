# Soul on Sonix SN34F280 keyboards (beta)

Keyboards on this chip: AULA MINI 60 HE / PRO / MAX, AULA F75 HE, AJAZZ AK820 MAX HE and AK980 MAX HE
(the 0C45 versions), Epomaker HE80, Fantech ATOM HE68, Langtu BOOM68, Red Square Alumix Yotei.

**Status: beta, built and checked in the emulator and with a pretend keyboard. Never run on a real
keyboard.** Owners of an AULA MINI 60 HE PRO with stock firmware V1.53, or an AULA MINI 60 HE MAX with
stock firmware V1.52 (new in round 4), can get Soul features. Every
other Sonix keyboard can be updated and put back to stock from Soul HE, but gets no Soul features
until someone sends one stock file of it.

## In short

- **Case shut.** The update goes through the keyboard's own hidden update channel (USB interface 3),
  the same one the maker's updater uses. Nothing has to be pressed or opened.
- **Not a full Soul firmware.** Soul's features are added **on top of the maker's firmware**. AULA's
  Hall-effect sensing, calibration, Rapid Trigger, its own SOCD / DKS / Mod-tap, 2.4 GHz and lighting
  all keep working, because they are not touched.
- **What is added now:** Soul's **Quick Stop** (A/D and W/S: letting go of one key taps the other for
  a short moment, 1 to 150 ms, default 40) and **Multi-tap** (one press sends the key 2 to 8 times).
- **The way back is the maker's stock file.** The chip can't hand its firmware back. So Soul HE asks
  for the stock file first (the maker's updater .exe or a .bin), checks it is for this keyboard, keeps
  it, and only then offers anything else. "Put the stock firmware back" uses the same channel.
- **Safety switch:** hold **Esc** while plugging in (and 2 s after): the Soul features stay off until
  the next plug-in.
- **Your settings in the maker's app go back to the file's defaults** after any install, Soul or
  stock, because the settings live inside the image. Write them down first.

## Why not the whole Soul firmware?

Three things are missing, and all three are in the chip maker's private datasheet:

1. **The Hall-effect block.** OpenAula mapped what the stock firmware does with it (registers at
   0x4001F000, 0x40027000, 0x40050000, mux lines at 0x40037000-0x4003A000). That is enough to describe
   it, not enough to drive it safely from new code.
2. **USB.** The SN34F280 USB block is not in any public header. (SonixQMK has one for the older
   SN32F2 parts, not this one.)
3. **Saving settings.** The stock firmware writes flash through code in the chip's own ROM; how is
   not known.

There is also a safety reason. The case-free way back lives in the **running** firmware: it is the
stock firmware that answers on interface 3. A new firmware that can't answer there would leave only
the chip's loader, which shows up by itself only after an interrupted update. Where the board's BOOT
pad is, nobody has found. Keeping the stock firmware keeps that door open.

## How an install goes

1. Soul HE sends the 8-byte "update" magic to interface 3. The keyboard keeps running; no new USB
   device appears.
2. It asks the chip which chip it is (command 01). Anything but an SN34F280 with code security off
   is refused, and the keyboard goes straight back to normal (command 07). Nothing was changed.
3. Erase pages 0 to 503 (504 KB). The chip's own loader above that is never addressed.
4. Write 8064 blocks of 64 bytes. The chip answers with a checksum of what is now in flash; it must
   equal the file's.
5. Start the keyboard (command 07).

If anything goes wrong after the erase, Soul HE does **not** start the half-written firmware. The
keyboard stays in update mode, and "Put the stock firmware back" finishes from there. If the cable
was pulled, the keyboard comes back as **0C45:7210** (the chip's own loader), and the stock file goes
back on from there too.

Soul HE never sends the code-security commands (03, 08: that is read-out protection) and never sends
command 06 (the maker's tool doesn't). A guard in `app/sonix.mjs` refuses every frame it doesn't know.

## How the Soul features are added

`tools/sonix_overlay.py` (and the same code in `app/sonix.mjs`) takes **your own** stock file and:

- checks it is exactly the known version (SHA-256), whole (size 0x7E000, vector table, the end mark
  55 55 AA AA at 0x7DFFC), and that the place it changes holds what it should;
- changes **one instruction**: the stock main loop's `bl 0x6090` at 0x13FEC becomes a call to Soul's
  code, which runs and then makes the original call with the same registers;
- puts Soul's code (about 1.3 KB) into flash that is empty in the stock file (0x17200);
- proves that every other byte is the same as the stock file.

Soul's code only reads the stock firmware's millisecond counter and its held-keys table, and adds key
presses through the stock firmware's own event routine. It never writes flash, USB, settings or locks.
Its state lives in RAM above the stock stack (0x20007580-0x2000777F).

The overlay is built with Cortex-M0 instructions only, so it runs whichever core the chip has (OpenAula
first wrote M0, then found M3 instructions in the stock image; M0 code runs on both).

Each stock firmware version needs its own **recipe** (the addresses above). Two have one: V1.53 of the
MINI 60 HE PRO, from OpenAula's public work on that exact file, and V1.52 of the MINI 60 HE MAX (below). For any other
stock version the program makes the recipe itself from the kept stock file (`app/sonixauto.mjs`): it looks
for the main loop, the key code, the held bits, the report builder and the clock by the shape of their code,
checks that each is there exactly once and that they agree, and moves Soul's code to the free flash after the
image. One doubt and it says no; the way back still works. On AULA's public V1.52 file it finds the
hand-written recipe below, number for number, and reads 0C45:80A1 out of the packed USB descriptor
(`app/tests/sonix_auto_check.mjs`). No other maker's file has been seen, so a yes there is not tried yet.

## Second recipe: AULA MINI 60 HE MAX, V1.52 (round 4)

AULA's updater `MINI 60 HE MAX_V1.52.exe` is public (a copy sits in the GitHub project
megablue/mini60he-max-reverse-engineering). Soul took the firmware out of it (read only, never run)
and found every address the overlay needs in the image itself. Each one is the same kind of code
as in V1.53, just at another place:

| What | V1.53 (PRO) | V1.52 (MAX) |
|---|---|---|
| Main loop call that is changed | 0x13FEC `bl 0x6090` | 0x153FC `bl 0x6BCC` |
| Millisecond counter | 0x20000480 | 0x200004A8 |
| Held-keys table | 0x20003512 | 0x2000360E |
| Key event: keycode / down / routine | 0x20000080 / 0x20000084 / 0x11CEC | 0x2000008C / 0x20000090 / 0x127E0 |
| Default key table | 0x14AAC | 0x16B3E |
| Empty flash for Soul's code | 0x17200 | 0x19000 |
| Soul's RAM | 0x20007580 | 0x20007700 |

The MAX image is 61 keys, wired only (USB 0C45:80A1). Its key numbers follow the same plan as the
PRO (Left Shift 4, A 11, Space 53, Right Shift 108). Its USB descriptor is packed, so the image
does not name the keyboard by itself; Soul HE knows the file by its SHA-256 and checks it against
the keyboard's ID instead.

How it was checked (no keyboard): the overlay is built once per recipe. The emulator runs it on AULA's
real V1.52 bytes with AULA's own key event routine really running: a Quick Stop tap of D shows up in
AULA's key report and leaves it again, and a Multi-tap of Left Shift sets and clears AULA's modifier
bit. That test runs only on a PC that has the file (`SONIX_STOCK_MAX152=<file>`), because AULA's file
is never part of Soul. The same behaviour checks as V1.53 also run on a stand-in image laid out like
V1.52. Nobody has run it on a real MAX yet: the V1.53 recipe was used on a real board by OpenAula, this
one was not.

## Checked here

- `python3 tools/tests/test_sonix_overlay.py` (15 checks): the compiled overlay runs in an ARM emulator
  (Unicorn) on a made-up image laid out like V1.53. Quick Stop taps the other key for 40 ms only after
  an 80 ms hold and only when the other key is up, ends early when the key comes back, never lets go
  of a key you hold yourself; Multi-tap sends the right ups and downs 20 ms apart; Esc at plug-in turns
  it off; a restart lets go of a tap in flight. Every pass makes the original call with the same
  registers and an 8-byte aligned stack, gives its return value back, writes only its own RAM and the
  two event bytes, and calls the event routine with interrupts off. Refusals (unknown file, cave not
  empty, wrong hook bytes, wrong key table, missing end mark) and taking the image out of an .exe.
- `node app/tests/sonix_check.mjs` (54 checks): image checks, the frame guard, the stock-file rule,
  same image bytes from Python and JavaScript, installs over WebHID and WebUSB against the pretend
  keyboard, the way back, wrong chip, locked chip, bad write, unclean erase, cable pulled and the
  0C45:7210 loader.
- `PORT=8726 node app/tests/sonix_ui.cjs` (11 checks): the box in the page, end to end.

## Not known yet (risks)

- **Nothing here has run on a real keyboard.** The update steps and their numbers are the ones OpenAula
  recorded from the maker's tool and then used on a MINI 60 HE PRO (stock round trip and modified
  images). The Soul overlay itself is new.
- **WebHID on Windows** is expected to see interface 3 as an HID device with a feature report, because
  the maker's tool reaches it with HidD_SetFeature. Not seen yet. On Linux interface 3 has no driver,
  so WebUSB is used.
- **A Soul overlay that crashed at start** would stop the keyboard answering on interface 3. Then only
  the chip's loader is left, and its BOOT pad is not known. The emulator checks above are there to
  make that unlikely; the overlay is small and calls nothing but the event routine.
- **Held keys:** the stock firmware marks a key as held only while it sends its default key. A key you
  remapped in the maker's app is not seen by Quick Stop / Multi-tap.
- **Other models** (F75 HE, AK820, BOOM68 ...): same chip and channel are expected (the maker's tool is
  the same Sonix ISP tool), but the 504-page geometry is only confirmed on the MINI 60 HE PRO. The chip
  check (command 01) refuses anything that isn't an SN34F280.

## Sources

- cvanelteren/OpenAula (GPL-3.0): `docs/FIRMWARE.md` (captures, geometry, round trip), `docs/QMK_SHIM.md`
  and `docs/HE_ALGORITHM.md` (addresses), `tools/flash_iface3.py`, `tools/patches/` (overlay method).
- SonixQMK/SonixFlasherC (GPL-3.0): command numbers, ACK, checksum, SN34F28X loader 0C45:7210.
- PashOK7/HallJoy (AGPL-3.0, facts only, no code): which keyboards are SN34F280, IDs, and that the
  SN34F280_User.hex inside the updater's skin is a different image (only RCDATA 4000 is used).
- Research write-up: `research/any-keyboard-r3/sonix.md`.
