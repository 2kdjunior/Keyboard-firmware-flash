# Soul HE 2.16.0 (more chips, more brands, 2026-12-19)

The goal of this round: put Soul on as many Hall effect keyboards as possible,
Chinese brands first, Wooting too.

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). Every new build in this release was
checked in an emulator, and every new install route was checked against a
pretend keyboard in the program. A real keyboard may still not start, not show
up on USB, or read keys wrongly. Firmware for the MAD68 HE Limited and the
MadLions V1 boards is unchanged (2.09).

Two words used below:

- **Offered**: the program shows an Install button for it (beta).
- **Research**: a Soul build or flasher exists and passes its checks on the PC,
  but the program does not offer it. The keyboard's card says what is still
  missing.

## Offered now (new, beta, case stays shut)

- **Wooting 60HE+** (GD32F303). Soul goes on through Wooting's own bootloader,
  like the 80HE. Hold Fn + Backspace while plugging in to get back to Wooting's
  update mode at any time. The way back to stock is Wootility. See `WOOTING.md`.
- **AULA MINI 60 HE PRO with stock firmware V1.53** (Sonix SN34F280). This is
  not the whole Soul firmware: Soul's Quick Stop and Multi-tap are added on top
  of AULA's own firmware, so AULA's key sensing, Rapid Trigger, wireless and
  lights stay as they are. The chip can't hand its firmware back, so the
  program asks for AULA's stock file first, keeps it, and only then offers
  anything. That file is the way back, through the same channel. Use the Sonix
  box on the Home page. See `SONIX.md`.
- **Wooting 80HE**: rebuilt with one more of Wooting's own USB fixes (a hang
  when the USB core got confused about its mode).

## New chip ports (research, not offered)

| Port | Chip | Keyboards | How it would go on | What is still owed |
|---|---|---|---|---|
| Soul CH32V | WCH CH32V30x (RISC-V) | MadLions "Fire" boards (FIRE68, NANO68, MAD68 R, MAD 68 Pro R), ATK68 V2, MCHOSE first versions, NuPhy Halo65 / Field75 HE, FuryCube M30HE, maybe AULA WIN 60 / 68 HE PRO | Open the case once, hold BOOT0, WCH's loader in the chip (`WCH-ISP.md`) | The chip confirmed per board (one photo or one stock file), and the maker's **whole-chip** stock file, because the loader can't read the chip back |
| Soul HPM | HPMicro HPM5300 (RISC-V) | MelGeek MADE68 Pro / Air, Real67; SparkLink XS117 boards (Everglide AE64 Pro, SU75 Pro V1, WLMOUSE Ying75, Chilkey Slice75 HE) | MelGeek: open the case once, the chip's ROM recovery mode, only on an unlocked chip (`HPM.md`). XS117: SparkLink's own updater, case shut, later | MelGeek: a board to test on. XS117: a Soul HPM build inside a SparkLink app file and a SparkLink writer (`SPARKLINK.md`) |
| Soul M480 | Nuvoton M484 | IROK ND75 HE / MU68 / NA87, E-YOOSO HZ-94, AJAZZ AK820 MAX HE (wired 8K) | Open the case once, debug probe, only on an unlocked chip (`NUVOTON.md`) | One maker updater and one USB recording of an update, for a way with the case shut |

## What each brand's card says now

- **MadLions Fire boards, ATK68 V2**: research, Soul CH32V (above). Before,
  "possible later".
- **MCHOSE**: the ARM boards are most likely Nations N32 chips. Soul has no
  Nations port yet, so they stay "needs a closer look". Fixed IDs: 41E4:2132 is
  the **Ace 68 Air III** (not the Ace 75 8K), the **Ace 75 8K** is 3837:303C,
  and the **Mix 87 III** (3837:300D) is new on the list. Ace 60 is a Nations
  N32G43x; its update mode 41E4:2102 is known. The WCH first versions are
  research (Soul CH32V). Ace 68 GT / Turbo 16K stay "not possible".
- **SparkLink / XSYD** (AULA, Everglide, IROK, GravaStar, WLMOUSE, Chilkey, ...):
  the XS117 boards are HPMicro (above). The XS125 "Gemini" boards (IPI Flash75
  Pro, Everglide SU75 Ultra) have several chips: not possible. The rest still
  need one stock file each. New on the list: AJAZZ AK680 MAX, IROK MG75 V2,
  Royal Kludge HE C-series (chip only a guess). The SparkLink updater route
  (`app/xsyd.mjs`) stays switched off: its commands are not public.
- **AULA WIN 60 / 68 HE (standard), Redragon K673 / K686 / K552-M** (Witmod
  W669): now confirmed **Artery AT32F405**. Soul AT32 goes on today with the
  case opened once (recovery mode). Witmod's update mode (2E3C:2F00) takes any
  file, so a way with the case shut can come later.
- **AULA WIN 60 / 68 HE PRO / MAX**: research. A Soul CH32V build for its
  layout exists, but the chip is not confirmed and SparkLink's update commands
  are not public.
- **Other Sonix boards** (AULA MINI 60 HE / MAX, F75 HE, AJAZZ AK820 / AK980
  MAX HE, Epomaker HE80, Fantech ATOM HE68, Langtu BOOM68, Red Square Alumix):
  no longer "not possible". The program can update them and put the stock file
  back with the case shut. Soul features need one stock file of each.
- **MelGeek**: research, Soul HPM (above). No longer "ARM only".
- **Nuvoton M484 boards**: research, Soul M480 (above).
- **RongYuan "RY6602" boards** (newer Attack Shark K86 HE, X85, M86, ...): the
  chip is a **WCH CH584M** with RongYuan's name printed on it. RongYuan's
  updater takes any program with the right chip label, so these are "possible
  later" once Soul has a CH58x port. The "ry6609" boards are most likely a
  CH585.
- **RongYuan YiChip boards** (older Attack Shark K86 HE, X85 Pro, Yunzii RT,
  Glorious GMMK 3 HE): still not possible. The chip is an ARM Cortex-M0, but
  its USB part has no public documents.
- **Bytech boards** (AULA HERO HE, FURYCUBE, IPI, RK68 HE, now also Dareu COOL
  68): still research. Soul HE can now learn the update steps from one USB
  recording of the maker's updater (`BYTECH.md`), but no recording exists yet.
- **Luminkey Magger60 HE** (new): a Nations N32H48x. Open firmware already goes
  on through Luminkey's own updater; Soul needs a Nations port first.
- **Dareu EK60 HE** (new): an ARM chip, model not known.
- **Wooting 60HE (ARM), Two HE (ARM)**: not offered (chip only a guess).
  **60HE v2, 80HE+**: not offered, updates reported signed.
- Update modes the program now recognises (it shows a card, writes nothing):
  Witmod W669 2E3C:2F00, HPMicro ROM 34B7:0005, MCHOSE Ace 60 41E4:2102,
  Nuvoton ISP 0416:3F00 / A316.

## Other new pieces (all research)

- Firmware-file check (`app/chipid.mjs`): reads SparkLink app files, the W669
  header and the Nations N32H4 memory map. Same check from the command line:
  `tools/chipid_cli.mjs`.
- Odd chips (`app/oddchips.mjs`, `ODD-CHIPS.md`): reads YiChip and WCH CH58x
  (RY6602) files and SteelSeries GG files. A UF2 maker (`app/uf2.mjs`,
  `tools/uf2pack.py`) for boards that update through a USB drive, with a guard
  that keeps the stock file first.
- Flashers with fakes and tests, none shown on screen: WCH loader
  (`app/wchisp.mjs`), SparkLink (`app/xsyd.mjs`), HPMicro ROM (`app/hpmisp.mjs`),
  Nuvoton ISP (`app/nuvoton.mjs`), Bytech learned from a recording
  (`app/bytech_iap.mjs`).

## Round 4 additions (same release, 2026-12-20)

### Offered now (beta, case stays shut)

- **AULA MINI 60 HE MAX, stock V1.52** (Sonix): the same Soul-on-top-of-stock
  overlay as the PRO, with its own recipe read from AULA's public updater. See
  `SONIX.md`.
- **AULA WIN 68 HE standard** (Witmod W669, Artery AT32F405): Soul AT32 goes on
  through Witmod's own update mode (S + G + C while plugging in), after the stock
  file is taken from AULA's updater (read only, never run). WIN 60 HE, KZ and
  KP-TE153 use the boot keys named in their own stock file (not yet confirmed by
  an owner). Redragon K673 / K686 / K617 / K552-M only if the updater the owner
  gives passes the checks. See `W669.md`.
- **Luminkey Magger60 HE** (Nations N32H48x): new Soul N32H build. The whole chip
  is read twice first and kept; Luminkey's own bootloader puts it back. See
  `NATIONS.md`.
- **Everglide AE64 Pro and SU75 Pro V1** (SparkLink XS117, HPMicro): new Soul HPM
  SparkLink build through SparkLink's own loader. The stock file is kept first,
  and the loader also keeps its own backup copy. See `SPARKLINK.md`.

### Settings with no flashing (beta)

- **Settings for your keyboard (no flashing)** box on Home: for about 700
  RongYuan models (Attack Shark, MonsGeek, Akko, Epomaker, VGN, Hator and more)
  and the AULA MINI 60 HE PRO, Soul HE reads and changes the keyboard's own
  settings (per-key actuation, Rapid Trigger, Snap Tap, polling rate, dead zones,
  profile). Nothing is flashed; every save is read back and Undo puts the old
  values back. Update, boot and erase commands are blocked. See
  `STOCK-SETTINGS.md`.

### New research builds (not offered)

- **Soul N32G** for the MCHOSE Ace 60 (Nations N32G43x), `MCHOSE.md`.
- **Soul CH58x** for RongYuan's RY6602 boards (WCH CH584M), through RongYuan's
  own boot, `CH58X.md`.
- MCHOSE N32H boards (Mix 87 III, Ace 68 III, Ace 75 8K ...) share the Luminkey
  route but their update mode is not confirmed yet.

### Fixes

- Soul CH32V never switched interrupts on (found while building CH58x): fixed.
- The key finder now knows a build's real key limit (88 on 64 KB CH32V chips)
  and stops there.
- "Restart in recovery mode" shows the right steps for CH32V, HPM and M480.
- Wooting 80HE and 60HE+ files rebuilt.

### Still owed

One real-keyboard test for each beta above; MCHOSE update-mode recordings;
Ying75 / Slice75 recordings; Sonix stock files for the other models; RY6602 board
wiring; Redragon updaters.

## What is still owed

- Every new route: one real keyboard, with its stock firmware saved first.
- Soul CH32V boards: the chip confirmed per board, and a whole-chip stock file.
- SparkLink: one USB recording of the maker's updater; one stock file per
  unknown board.
- Bytech: one USB recording of BY_UpgradeTool, and the key wiring.
- W669 with the case shut: a Soul AT32 build at 0x08004000 and a W669 writer.
- MCHOSE ARM and Luminkey: a Nations N32 port.
- RY6602 boards: a WCH CH58x port.
- Nuvoton M484 with the case shut: one maker updater and one USB recording.
- Brands with no chip on record (IQUNIX, Lamzu, Varmilo, Machenike,
  Darmoshark, Durgod, Higround, Endgame Gear, Arbiter, most Dareu): one stock
  file or one chip photo each.

## Checks

All `app/tests/*_check.mjs` pass (flasher_check needs a file and was not run),
including the new `routes_wired_check.mjs`, which checks that every proposed
row is on the list and that no research route is offered as an install. The
page tests (brands, Sonix, Wooting, chip check, case-free, Keychron, NuPhy,
AT32, keyboard identity) pass against pretend keyboards.
