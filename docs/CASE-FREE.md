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

Nothing here has run on a real keyboard yet.

## Which keyboards

| Maker | Normal ID | Update mode ID | Way back | Case-free |
| --- | --- | --- | --- | --- |
| MadLions V2 (MAD68 HE V2, MAD60 HE V2, ...) | 373B:1120-1125, 11C2 | 373B:210B-2110, 2179 | stock file from MadLions' server, or one the user chooses | yes |
| More MadLions boards on the same Artery updater (below) | 33 more IDs, `app/casefree.mjs` `ML2_MODELS` | MadLions' Artery list | the same, and the stock file must pass the AT32F405 check | yes, once a checked stock file is saved |
| MadLions boards whose stock file can't be found or fails the check | | | none | no (the card says so plainly) |
| RongYuan RY5088 (Attack Shark, MonsGeek, Akko, ...) with a stock image on RongYuan's server (34 of 291 models, `app/ry_models.mjs`) | 3151:5029/502D/502F/5030/5033 | 3151:502A | RongYuan's server (`api2.rongyuan.tech`), sha256 checked against the published list | yes |
| RongYuan models with no stock image on the server | same | same | none through the updater | no: recovery mode (BOOT pad) |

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
| MAD Light 60 HE / 68 HE | 10F6 / 1144 | 2085 / 212D | mad60-light (1144: [guess]) |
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

## The user's steps

1. **Save the stock firmware** (MadLions: downloaded with the update-mode ID;
   RongYuan: downloaded for the model number, unzipped, checked). It is kept in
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

## The firmware builds

| Build | Keyboard folder | Starts at | Size cap | USB port |
| --- | --- | --- | --- | --- |
| Soul-AT32-ML2 | `fw/keyboards/soul-at32-ml2` | 0x08010000 | 176 KB (stock app slot) | high-speed core (PB14/PB15) |
| Soul-AT32-RY | `fw/keyboards/soul-at32-ry` | 0x08005000 (header) / 0x08005200 (app) | 0x23000 (updater limit, ends by 0x08028000) | full-speed core |
| Soul-AT32 (recovery mode) | `fw/keyboards/soul-at32` | 0x08000000 | whole chip | picked at run time |
| Soul-AT32-NUPHY (NuPhy Air75 HE, fixed board, no key finder) | `fw/keyboards/soul-at32-nuphy` | 0x08005000 | 0x1B000 (code ends before NuPhy's identity block at 0x08020000); the file is 0x1B840 bytes with the identity block and flag byte | high-speed core |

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

## Safety net (so a bad start doesn't need the case opened)

`fw/src/hardware/at32f405xx/soul_vendor_hw.c`, logic in `fw/src/soul_rescue.c`:

- Its own `Reset_Handler` checks the image CRC before anything else runs. A
  damaged image goes straight to the maker's updater.
- A failed-start counter (battery-backed ERTC registers, RAM fallback): a
  start that never reaches "USB mounted" counts as failed; after 3 the
  keyboard goes to the maker's updater by itself.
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
  to its updater (that is how MadLions' updater works). Lights are off under
  Soul AT32; they come back with the stock firmware.
- RongYuan: the stock keymaps stored at 0x08028800+ are overwritten by Soul's
  settings area. Calibration is never touched.

## Checks

- `fw/keyboards/soul-at32/tests/sa_host_test.c`: 199 checks (adds rescue
  counter, image CRC, LEAVE).
- `fw/keyboards/soul-at32/tests/check_vendor_emu.py`: the two real vendor
  images in a Unicorn emulator: power-on, damaged image, 3 failed starts,
  watchdog reset, ROM request, every fault, LEAVE 0/1/2, flash guard,
  protected mailbox. MadLions V2 42/42, RongYuan 45/45.
- `app/tests/casefree_check.mjs`: frames, slicing, unzip, verdicts, the V2
  updater packets, the 40 Artery IDs, stock file names, the AT32F405 check:
  76 checks.
- `app/tests/casefree_ui.cjs`: the whole flow with pretend keyboards
  (MAD68 HE V2; MonsGeek FUN60 Ultra with a zipped stock image; MonsGeek M1
  V5 TMR with none; MAD68 R 10A7 end to end; MAD60 Pro with no stock file;
  MAD60 HE RGB (ISO) with an APM32 program): 41 checks, including nothing
  written outside the image area and the stock image back byte for byte.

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
