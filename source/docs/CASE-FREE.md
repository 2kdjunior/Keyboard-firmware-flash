# Soul AT32 with no case opening (Soul HE 2.11.0)

Soul HE 2.10.0 put Soul AT32 on an Artery AT32F405 keyboard through the
chip's own recovery mode, which needs the case opened once to reach the BOOT
pad. 2.11.0 adds a second route that goes through **the maker's own
updater**, the same way the MadLions V1 install works, so the case stays
shut. The research behind it is in `docs/research/case-free-install.md`.

The rule: the case-free route is offered **only where there is a way back to
the stock firmware through the same updater**. Where there isn't, the card
sends the user to the recovery-mode route, where the whole chip is saved
first.

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). Other keyboards on this page are untried.

## Which keyboards

| Maker | Normal ID | Update mode ID | Way back | Case-free |
| --- | --- | --- | --- | --- |
| MadLions V2 (MAD68 HE V2, MAD60 HE V2, ...) | 373B:1120-1125, 11C2 | 373B:210B-2110, 2179 | stock file from MadLions' server, or one the user chooses | yes |
| More MadLions boards on the same Artery updater (below) | 33 more IDs, `app/casefree.mjs` `ML2_MODELS` | MadLions' Artery list | the same, and the stock file must pass the AT32F405 check | yes, once a checked stock file is saved |
| MadLions boards whose stock file can't be found or fails the check | | | none | no (the card says so plainly) |
| RongYuan RY5088 (Attack Shark, MonsGeek, Akko, ...) with a stock image on RongYuan's server (32 of 291 models in `app/ry_models.mjs`; 23 of them on 3151. Two more, the GVSTONE GV8M-8K and GV10M-8K on 3151:5033, have mechanical keys and get no install) | 3151:5025/5027/5028/5029/502D/502E/502F/5030/5054 | 3151:502A | RongYuan's server (`api2.rongyuan.tech`), sha256 checked against the published list | yes |
| Any other RongYuan model on an Artery chip (by its model number), when the owner has the maker's offline update file (`ry_upgrade` .zip / .exe / x1) | same | same | the stock image read out of that file, matched to the model number | yes, once the file is added |
| RongYuan models with neither | same | same | none through the updater | no: recovery mode (BOOT pad) |
| RongYuan boards on YiChip, ry6602 / ry6609 or Panchip chips (by model number, `app/ry_platforms.mjs`) | 3151:4010/4015/4035/5002/502C/504C/5056, and some on the IDs above | - | - | no: nothing is offered or sent |
| RongYuan boards on newer or brand USB IDs: 39AB:9016/9007/9008 (Attack Shark X68 HE V2, X68 MAX 3796, X83), Cherry Xtrfy MX 8.2 Pro TMR / K5 Pro TMR (046A:012D/0141), MSI STRIKE 700 HE (0DB0:32C0/EBBE), VGN Neon75 (391D:2001), Hator (379A:1803/1809) | as listed | not confirmed to be 502A | - | no, even with a stock copy: recovery mode only, and the card says so |

The RongYuan model number is only read when the user presses **Check which
model it is** (GET_INFOR, feature report 0x8F). Nothing is sent to a keyboard
before a button is pressed.

## More MadLions boards (Soul HE, December 2026)

MadLions' own web driver (a May 2026 copy of hub.f.gg in the public repo
Ahaha0214/mad68-backup, `site/assets/index-bMg6fBH7.js`, sha256 `46ca31a1…`,
read as text only, never run) holds a list of 40 Artery ("Yateli")
update-mode IDs (export `Wl`). Its upgrade code sends those boards down the
page path: app at 0x08010000, 2 KB pages, the same 14-byte file header and
`96 96 96 98` entry as the V2. All 40 are in `ML2_MODELS` with their normal
ID and the name MadLions' server files their stock firmware under
(`firmwareMark` in the driver's registry):

| Keyboards | Normal ID | Update mode | Stock file name |
| --- | --- | --- | --- |
| MAD60 / MAD68 HE V2 (7 boards) | 1120-1125, 11C2 | 210B-2110, 2179 | mad60 / mad68 / Mad60 |
| MAD60 HE RGB (ISO) (was listed as V1) | 1202 | 2195 | Mad60 |
| MAD68 R (Artery revision) | 10A7 | 204E | mad68r |
| MAD68 Pro | 10AE, 10BD, 10D6, 10D7, 1108 | 2054, 2064, 2075, 2076, 2091 | mad68pro |
| MAD60 Pro | 10AD, 1103, 1104, 1105, 110A, 10BC | 2053, 208E-2090, 2101, 2063 | mad60 [guess] |
| MAD60 Light / MAD68 Light | 10BB / 10B8 | 2060 / 2061 | mad60 / mad68 [guess] |
| MAD Light 60 HE / 68 HE | 10F6 / 1144 | 2085 / 212D | mad60-light (1144: [guess]). 10F6 stock 1.03 read 2026-12-22: AT32F405, OTGHS, 12 MHz crystal, app 0x08010000, same 0x96969696 flag at 0x20017FFC; its updater need not echo the command (2.17.3). On a real board (2026-12-22) Soul-AT32-ML2 1.11.0 is written in full and AA 96 answered, but it comes back in update mode; stock starts from the same updater. The Start-up test (2.17.5, Soul-AT32-ML2-test) times the gap to say why: SOUL_DIAG_* in soul_vendor_hw.c, ML2_TEST_REASONS in casefree.mjs. Result (2026-12-22): the updater starts Soul, which hangs until the watchdog (8.2 s away with the normal build, 29.0 s with the test build). Likely cause, unproven: the crystal wait was ~2 ms, after which TinyUSB's core reset waits forever for the PHY clock (stock waits for the crystal with no limit). Fixed in Soul-AT32-ML2 1.11.1 (Soul HE 2.17.6), built from commit 39d7b3b plus the vendor changes, i.e. 1.11.0 without Echo Guard. Confirmed on the real board the same day: it installs and starts. The key finder then got only some keys; 2.17.7 has a ready-made key map (docs/AT32-KEY-FINDER.md) |
| MAG68 | 1139 | 2124 | mag68 [guess] |
| Z60 Ultra / Z68 Ultra | 112A-112C / 1136-1138 | 2115-2117 / 2121-2123 | z60 / z68 [guess] |
| MAD63 HE | 110B | 2102 | mad63 [guess] |
| FIRE68 / Pro / Ultra / Ultra Limited (Artery revisions) | 10A9, 10AA, 10AB, 1077 | 2050-2052, 2031 | fire68-ultra [guess] |
| NANO68 / NANO68 Pro (Artery revisions) | 10A3, 10C5 / 10A4, 10A5 | 204A, 206A / 204B, 204C | nano68 (Pro: [guess]) |

[guess]: the registry gives no stock file name (MadLions' own page offers no
download for that board), so its picture name is tried. Not listed: MAD60
Light 10BA, MAD68 Light 10B9 and MAD Smart (not on the Artery list: MadLions'
older updater) stay "needs a closer look".

**Stock file names.** `download-stock` (desktop/main.js) takes the names from
the page: the exact name, then the other case (`mad60`, then `Mad60`), then
all lower case. Without names (a keyboard not in the table) it guesses
`Mad68` / `Mad60` as before. When nothing usable comes back, the card says so
in one sentence and drops the install button: no stock file, no way back,
no case-free offer. A file the owner already has can still be chosen.

**The chip check** (`checkMl2StockChip` in `app/casefree.mjs`), on every
saved, downloaded or chosen stock file, before Install is offered and again
before it runs:
- initial stack pointer inside the AT32F405's 96 KB of RAM (a V1 APM32F405
  program puts it at 0x20020000), reset vector a Thumb address inside the
  image at 0x08010000;
- the chip fingerprint of `app/chipid.mjs`, used only to refuse: it must look
  like an ARM program, and a program that reads the chip ID where ST / Geehy
  keep it (0x1FFF7A10) or that uses another chip family's addresses is
  refused;
- for the boards beyond the V2 also the high-speed USB block (0x40040000):
  Soul-AT32-ML2 runs USB on the high-speed core, and MadLions does not name
  which Artery part these boards use (an AT32F403A / F415 has none).

A refusal reads: "That stock firmware is not for the chip Soul AT32 is built
for, so Soul AT32 can't go on this keyboard without opening the case.
Nothing was written."

**RISC-V boards** ("Fire" controller, ATK's ARBITER): FIRE68 / Pro / Ultra /
V2, NANO68 / Pro / Plus / Ultra on their RISC-V revisions, MAD68 R 106E /
10A8, MAD 68 Pro R, ATK68 V2. Status "later": "A WCH RISC-V chip: Soul is
built for ARM chips, so it needs a new chip port first." The FIRE68, NANO68
and MAD68 R names exist on both platforms: the USB ID decides.

**28E9 boards** (MAD 68 V2 Dual 28E9:3265, TITAN68 Turbo 28E9:31FD): research,
nothing sent.
## Decided by model number, never by USB ID

RongYuan reuses its product IDs across chips: 3151:502D carries Artery
boards, a YiChip board (K85 1466) and a ry6602 board (X85 4039); 3151:5029
carries the ry6602 AK029 V2 (4244). So the card always asks the model
number first (GET_INFOR 0x8F, `infor_id` LE16) and decides by it
(`app/ry_platforms.mjs`, from the research tables, plus every model in
`app/ry_models.mjs`, all RY5088):

- Artery AT32F405 (RY5088): case-free if a stock copy is saved or on the
  server; otherwise the maker's update file can unlock it; otherwise
  recovery mode.
- YiChip yc500 / yc3121 / yc3123, RongYuan ry6602 / ry6609, Panchip
  pan1086: "not an Artery AT32 chip, so Soul can't go on it". Nothing else
  is sent.
- A model number the program does not know: no case-free install; the
  recovery-mode route stays as before.
- A board on a USB ID other than 3151 (39AB and the brands' own IDs): its
  update mode is not confirmed to be 3151:502A, so no case-free install at
  all, even with the maker's update file. The card says so. The model
  number still tells Artery (recovery mode) from the other chips.

## The maker's update file

When RongYuan's server has no stock image, the maker's support can send
its offline updater (`ry_upgrade.exe` with a `resources/` folder, usually
zipped, e.g. `ID_2949_RY5088_..._V407_20260122`). Its firmware payload `x1`
is compressed, not encrypted (echtzeit-solutions/monsgeek-akko-linux,
UPGRADE_DUMMY.md): `stream = x1[:1] + x1[0xCB:]`, raw DEFLATE, decoding to
bootloader (0x5000) + "AT32F405 8KMKB" header + program from 0x5200 + a
trailer. The card's **I have the maker's update file…** reads it as bytes
only (`app/rypackage.mjs`; no program in it is ever run):

1. Finds the payload: ZIP members (`x1`..`x7`, `firmwareFile.bin`, `.bin`,
   a nested `.zip` or `.exe`; CRC-32 checked, locked members refused), a ZIP
   glued onto an `.exe`, a compressed stream inside an `.exe`, a bare `x1`,
   RongYuan's raw DEFLATE, or a plain image (Soul's own saved copy).
2. Inflates it with a small DEFLATE decoder with limits (256 KB out, 64 MB
   in), then again with the page's own `DecompressionStream('deflate-raw')`:
   both must agree byte for byte. RongYuan's own x1 stops before its last
   block ends (checked on the public 2949 v408 x1): both decoders give what
   zlib's `decompressobj` gives.
3. Checks it: the "AT32F405 8KMKB" header (the receiver's "8K-DGKB" is
   refused), the bootloader's and the program's AT32F405 vector tables
   (stack in SRAM, handlers inside their area), at most the whole chip, and
   the part from 0x08005000 fits RongYuan's updater (`rySlice`).
4. Matches it to the keyboard's model number: the package's name
   (`ID_<n>_RY5088_...`, `..._ID_<n>_upgrade_tool.zip`, Soul's own
   `RongYuan-<n>-stock`), the bundle name inside an `.exe`,
   `tool_config.json` `dev_info.id` (when it is not -1), or the published
   sha256 for that model. A different model, more than one model, a chip tag
   other than RY5088, or no model at all: refused, nothing saved.
5. Keeps the part from 0x08005000 like a server copy (`localStorage` and
   `Documents\Soul HE\stock-backup\RongYuan-<n>-stock-<v>.bin`), marked as
   matched. That unlocks **Install Soul AT32 (no case opening)** and is the
   way back. The package's bootloader is never used or written.

`tools/ry_package.py` is the same reader in Python (`python3 -I`, standard
library only, no program run). `app/tests/make_ry_packages.py` makes the
pretend packages the checks use; no vendor firmware is in the repo.

## The user's steps

1. **Save the stock firmware** (MadLions: downloaded with the update-mode ID;
   RongYuan: downloaded for the model number, unzipped, checked, or read out
   of the maker's update file). It is kept in
   the program and in `Documents\Soul HE\stock-backup`. A file can also be
   chosen by hand; its header IDs must match the keyboard.
2. **Install Soul AT32 (no case opening)**. Locked until step 1 is done.
   - MadLions V2: `96 96 96 98` on usage page 0xFF60 -> the updater
     (373B:210x) -> wait 1.2 s -> the V1 updater protocol with the page count
     in 2 KB pages, app at 0x08010000, 20 ms a page after the erase.
   - RongYuan: ISP_PREPARE `C5 3A`, ENTER `7F 55 AA 55 AA` -> the updater
     (3151:502A, usage page 0xFF01) -> START `BA C0`, 64-byte chunks, COMPLETE
     `BA C2` with the byte sum, ACK `AB .. 55`. The image starts with RongYuan's
     512-byte header "AT32F405 8KMKB" at 0x08005000; the app is at 0x08005200.
3. Soul AT32 starts and the key finder runs (same as 2.10.0).
4. Back to stock from the Soul card: **Put the stock firmware back** (Soul
   wipes its own pages, then goes to the maker's updater, which takes the
   saved stock file).

## A newer Soul AT32 on a keyboard that already runs it (Soul HE 2.20.0)

One press, no stock firmware: **Update now** on the bar, or **Update to Soul AT32 x** on
the Soul card (`soulUpdate` in `casefreeui.mjs`; `update` in `at32ui.mjs` for the
recovery-mode build).

1. The program reads which build is on the keyboard (`at32version.mjs`): the CRC in the
   "SOUL" image header at the vector table + 0x1E0, or two pieces of the program for the
   recovery-mode build. `at32builds.mjs` turns it into a version. `tools/build_all.py`
   adds the files it makes to it (`tests/at32version_check.mjs` checks that). A build that isn't in the table gets no bar, only an Install button
   that asks first.
2. LEAVE `D7 00` (keeps Soul's pages) -> the maker's updater -> the new image -> Soul.
   The updaters only write the program, so the key setup, settings and lights stay. The
   settings moved in 1.5 (they start fresh when coming from before that) and their area
   got 2 KB shorter in 1.10. The recovery-mode build writes 86 KB only, never the pages
   after it.
3. Stopped half way: the update mode's product ID is remembered (`soulhe-cf-soul-modes`),
   so the update-mode card offers **Install Soul AT32 x** without a stock copy. All
   RongYuan boards share 502A, so that one asks which keyboard it is and forgets the ID
   once Soul runs again. The recovery card offers **Finish the update**.

The MAD68 HE Limited and the auto-build boards (their board block is read from the
keyboard and put in the new file) have the same bar. Keychron, NuPhy and Wooting builds
don't: their own boxes install them. Checks: `app/tests/soul_update_ui.cjs`.

## The firmware builds

ML2, the recovery-mode build and W669 have a setup file too, with the key finder in it (`AT32-KEY-FINDER.md`,
"Two files"). It starts at the same place, with the same cap and port.

| Build | Keyboard folder | Starts at | Size cap | USB port |
| --- | --- | --- | --- | --- |
| Soul-AT32-ML2 | `fw/keyboards/soul-at32-ml2` | 0x08010000 | 176 KB (stock app slot) | high-speed core (PB14/PB15) |
| Soul-AT32-RY | `fw/keyboards/soul-at32-ry` | 0x08005000 (header) / 0x08005200 (app) | 0x23000 (updater limit, ends by 0x08028000) | picked at run time (below) |
| Soul-AT32 (recovery mode) | `fw/keyboards/soul-at32` | 0x08000000 | whole chip | picked at run time |
| Soul-AT32-NUPHY (NuPhy Air75 HE, fixed board, no key finder) | `fw/keyboards/soul-at32-nuphy` | 0x08005000 | 0x1B000 (code ends before NuPhy's identity block at 0x08020000); the file is 0x1B840 bytes with the identity block and flag byte | high-speed core |
| Soul-AT32-W669 (Witmod W669: AULA WIN 60/68 HE standard, Redragon K673 HE, ...) | `fw/keyboards/w669-at32` | 0x08004000 | ends by 0x08021800 (Witmod's settings area); code goes around Witmod's header sector at 0x08010000 (see `W669.md`) | high-speed core |

The NuPhy build has its own README (`fw/keyboards/soul-at32-nuphy/README.md`):
NuPhy's bootloader (19F5:6F10) has no key of its own, so that build adds an
armed boot (its flag sector is erased at every start and written back after
3 s of USB), and its keys are read from two external SPI ADCs with a wiring
table from open-air75he (GPL-3).

`build.py` patches the image length and a CRC-32 into a `soul_image` record
and asserts the vector table address, the RongYuan header and the end
address. Nothing below the app start (MadLions: 32 KB updater + 32 KB
EasyFlash; RongYuan: updater + mailbox page) is ever written: `flash.c`
refuses any erase or write below Soul's own first page, and RongYuan's
calibration area (0x08032000-0x080337FF) is outside the image.

## The USB port on RongYuan boards

RongYuan wires USB-C to the full-speed core (PA11/PA12) on some RY5088
boards and to the high-speed core (PB14/PB15, the chip's own PHY, 12 MHz
crystal) on its 8 kHz boards (MonsGeek FUN60 Ultra / FUN60 Ultra TMR, the
M1 V5 family: research/attackshark.md). Neither the model table
(`app/ry_models.mjs`, `app/ry_platforms.mjs`) nor anything left on the chip
says which, so Soul-AT32-RY picks the port at start-up the way the
recovery-mode build does (`fw/src/hardware/at32f405xx/board.c`):

1. First choice: the port the board answered on when the key finder set it
   up (`usb_port` in the wiring block), so a set-up board starts on the right
   port at once. Before that, a guess from the pins: with weak pull-ups on
   both pairs, the PC's 15 kOhm pull-downs hold the wired pair low.
2. No bus activity on that port within 2 s of the main loop starting: the
   keyboard resets itself onto the other port. The try is kept with the
   failed-start counter (battery-domain registers), not in RAM, because
   RongYuan's bootloader runs again in between.
3. The first start counts as a start as always; the swap start is free (it
   neither counts nor is held against the limit), and a mount on either port
   clears the count. So an 8 kHz board is up about 2 s later than a
   full-speed one and never comes near the updater. The 2 s wait is well
   inside the watchdog (about 6.5 s), which the main loop feeds the whole
   time.
4. Neither port talks: the keyboard keeps swapping (about 4.4 s a round). A
   round only counts towards the updater when a PC's pull-downs were seen on
   a pair, and then only every 16th round: with a PC there and USB working on
   neither port, the maker's updater comes after 3 x 16 rounds (97 starts,
   about 3.5 minutes). With no PC there (a charger, a PC that is off or still
   in its start-up screen) it keeps trying for as long as it takes and never
   goes to the updater on its own.
5. Without a 12 MHz crystal the high-speed core can't run: full speed only,
   no swapping.

Polling: on the high-speed core the build has the high-speed descriptors
(`"port": "hs"` in `keyboard.json`): bInterval 1 microframe = 125 us, so
8000 Hz with the high polling rate option on (the default), 1000 Hz with it
off; the program's Settings page picks 8000 / 4000 / 2000 / 1000 Hz
(`poll_slower`, docs/PROTOCOL.md "Soul AT32: polling rate") and the keyboard
reconnects to USB with it, no restart. On the full-speed core bInterval is 1
frame = 1000 Hz (the core can't go faster): the page shows it locked. The
rate is how often the PC asks; how often keys change is the scan rate, which
INFO out[42..43] reports (Attack Shark X68 HE: 5 rows x the row settle the
key finder picked, about 930 a second at 200 us a row). The same code as the recovery-mode build and Soul-AT32-ML2, which
runs on the high-speed core.

Soul-AT32-ML2 keeps its fixed high-speed port (`SOUL_AT32_USB_PORT 1`): it
never guesses or swaps (checked in the emulator with the pins pointing at
full speed).

## Safety net (so a bad start doesn't need the case opened)

`fw/src/hardware/at32f405xx/soul_vendor_hw.c`, logic in `fw/src/soul_rescue.c`:

- Its own `Reset_Handler` checks the image CRC before anything else runs. A
  damaged image goes straight to the maker's updater.
- A failed-start counter (battery-backed ERTC registers, RAM fallback): a
  start that never reaches "USB mounted" counts as failed; after 3 the
  keyboard goes to the maker's updater by itself. A power-on clears it.
  Soul-AT32-RY's USB port swaps don't count (see above).
- A watchdog (about 6.5 s) is fed only by the main loop: a hang resets, and
  the reset counts as a failed start.
- Faults (HardFault, MemManage, BusFault, UsageFault, NMI) and the error
  handler go to the maker's updater.
- LEAVE command 0xD7: 0 = maker's updater, keep settings; 1 = wipe Soul's
  pages, then the updater; 2 = the chip's recovery mode on the next start.
- MadLions V2 leaves through the 0x96969696 flag at 0x20017FFC; RongYuan
  through the 0x55AA55AA mailbox at 0x08004800, and if that page is
  write-protected, by erasing its own header page (the updater then stays in
  update mode).

Still not covered: a hang **after** USB mounts that keeps feeding the
watchdog, or a crash in the very first instructions before the CRC check.
Those need the recovery-mode route (BOOT pad).

## What the user loses

- MadLions V2: the stock settings are wiped when the stock firmware switches
  to its updater (that is how MadLions' updater works). Lights stay off under
  Soul AT32 until the program saves a light block (PROTOCOL.md, "Soul AT32:
  lighting"); they come back with the stock firmware.
- RongYuan: the stock keymaps stored at 0x08028800+ are overwritten by Soul's
  settings area and light page (up to 0x08031FFF). Calibration is never
  touched.

## Checks

- `fw/keyboards/soul-at32/tests/sa_host_test.c`: 334 checks (adds rescue
  counter, image CRC, LEAVE, and the USB port swap played out start by start:
  FS board, HS board found second, dead USB with and without a PC there).
- `fw/keyboards/soul-at32/tests/check_vendor_emu.py`: the two real vendor
  images in a Unicorn emulator: power-on, damaged image, 3 failed starts,
  watchdog reset, ROM request, every fault, LEAVE 0/1/2, flash guard,
  protected mailbox; and the USB port: RongYuan FS-wired board mounts on
  port 0, HS-wired board straight onto port 1 when the pins show it, or port
  0 silent -> swap just after 2 s -> port 1 mounts with no strike burnt (also
  with 2 strikes already on the counter), dead USB on both ports with a PC
  there -> the updater after 97 starts, no PC there -> no strikes; MadLions
  V2 stays on its high-speed port and never swaps. MadLions V2 49/49,
  RongYuan 82/82.
- `app/tests/casefree_check.mjs`: frames, slicing, unzip, verdicts, the V2
  updater packets, the platform gate, and the maker's update file: 17
  pretend packages read by the page's reader and by its Python twin (same
  bytes or the same refusal), the small decoder against zlib (whole and
  cut-short streams), the real public 2949 v408 x1 when the machine has it:
  185 checks, plus
  the 40 Artery IDs, stock file names and the AT32F405 check.
- `app/tests/casefree_ui.cjs`: the whole flow with pretend keyboards
  (MAD68 HE V2; MonsGeek FUN60 Ultra with a zipped stock image; MonsGeek M1
  V5 TMR with none; M1 V5 TMR 2949 with the maker's update file, another
  model's file refused first; a ry6602 board refused after its model number;
  X68 HE V2 on 39AB: recovery only; the maker's file installed from update mode;
  MAD68 R 10A7 end to end; MAD60 Pro with no stock file; MAD60 HE RGB (ISO)
  with an APM32 program): 50 checks, including nothing written
  outside the image area and the stock image back byte for byte.

## Not checked (needs a real board)

- Every 2.10.0 item (USB clock, real sensor noise).
- MadLions V2 update-mode IDs other than the ones in the table.
- The boards beyond the V2: which Artery part each one uses (no stock image
  of them was read; the vendor's servers were not reachable from where this
  was built), whether their updater takes the 0x96969696 flag at 0x20017FFC
  like the V2's, and whether the key finder reads their sensor wiring.
- Whether MadLions' server names are case-sensitive, and the [guess] names.
- Whether RongYuan's mailbox page is write-protected on shipping boards (the
  header-erase fallback covers it).
- RongYuan's server answers (blocked from where this was built); the format
  is from dot-agi/ry5088-flasher.
- A real maker's `ry_upgrade` package: only its public x1 was read; the zip
  layout and names are from the research notes, the exe-embedded case is a
  guess (an x1 inside an .exe that never ends can only be read up to the
  end of the file; one followed by other bytes may pick up a few bytes of
  them after the program).
- The trailer after the program (written as found, as for server copies).
- The update mode behind the 39AB and brand USB IDs.
