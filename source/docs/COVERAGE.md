# Which Hall effect keyboards can take Soul? (the master list)

Abel's goal: "I want to be able to upload my firmware to all hall effect keyboards."
This page is the honest scoreboard. It lists every Hall effect, magnetic and TMR keyboard
on sale in 2024 to 2026 that we could find, says how far Soul is with each one, and what
is still missing.

Last full pass: 2026-12-27 (Soul HE 3.0). The list was updated on 2026-12-29 for Soul HE 4.1: the MCHOSE Ace 68 Turbo 8K is case shut (beta). The list itself lives in `tools/he_coverage.csv`.
The tables at the bottom of this page, and the list people search in Soul HE
(`app/kblist.mjs`), are made from it.

## How to read it

Every model gets one letter, and the same thing in one word (`way` in the CSV, the
`kind` in `app/route.mjs`):

| Letter | Way | Meaning |
|---|---|---|
| **A** | known | Case shut. Soul HE knows how the keyboard updates and offers the install. |
| **B** | open | Open the case once: the chip's own loader or a small USB probe. The whole chip is saved first. |
| **L** | learn | Case shut. The owner runs the maker's own updater once while Soul HE watches. The recording shows the stock firmware, the chip and how updates are sent. The answer can still be no. |
| **S** | settings | Soul can't go on, but Soul HE can change the maker's own settings (press depth, Rapid Trigger). |
| **X** | never | Can't: signed or scrambled updates, several chips, an 8-bit chip, no way back, or no Soul for the chip. |

`tested` is **real** or **pretend**. Real means Soul has run on a real one. That is three
keyboards: the **MadLions MAD68 HE Limited**, the **MadLions MAD Light 60 HE** (both case
shut) and the **Attack Shark X68 HE** (with the case opened once; its case shut way has not
been tried). Everything else is checked in the emulator and in tests on a PC only, and
people see "Not tried on a real one yet".

`needs` is what the owner must have: a **stock file** (the maker's updater or firmware
file), a **stock copy or one-way** (RongYuan boards: a stock copy from the maker or from
another owner of the same model, or a tick that says stock can't come back), the **maker's
updater**, or the **case** opened.

"What's owed" is what would make us sure: **hardware test**, **stock file**, **recording**,
**port** (Soul has no version for the chip), or **impossible: ...**.

## Where we stand

<!-- coverage:counts -->
**704 models from 182 brands.** A (case shut): **359**. B (open the case once): **69**. L (learn from the maker's updater): **193**. S (settings only): **31**. X (can't): **52**.
<!-- /coverage:counts -->

Before 3.0 the same page had 572 models: 83 case shut, 220 open once, 96 "built but not
offered" and 173 with no route. The first 3.0 list had 694: 326 A, 94 B, 195 L, 31 S, 48 X.

Checked again on 2026-12-27: `app/tests/he_coverage_check.mjs` now puts every USB ID on this
list through the program itself and compares what it offers. That moved these:

- **28 models from B to A.** They are on RongYuan's own USB ID in RongYuan's registry, so the
  case can stay shut. The list had no USB ID for them. Same checks as the other RongYuan boards.
- **3 from A to X**: GVSTONE GV8M-8K and GV10M-8K, and FF101. Same RongYuan board, but
  mechanical keys. The program used to offer an install. The KF109 (optical) is refused too.
- **1 from L to X**: the Apex Pro Mini Gen 3 is the Mini (2024), which was already X.
- **10 more rows**: 5 B rows held two kinds of board and were split (5 A, 5 B), and 5 models
  came from the registry (2 A, 3 B).

In plain words:

- **Most of the market is one board.** RongYuan's Hall effect board (Artery AT32F405, sold
  under more than 100 labels) is most of the A column. RongYuan's updater can't read stock
  firmware back, so Soul HE wants a stock copy first. It can be the maker's file, or a whole
  copy another owner saved: Soul HE checks model, chip, size and layout, and reads in the
  copy how the keyboard shows up in update mode. With no copy, the owner can tick the one-way
  box (RongYuan's own USB ID only). 3.0 also takes about 360 more RongYuan model numbers,
  from RongYuan's own registry, that the program used to turn away.
- **RongYuan boards under a brand's own USB ID** (Hator, VKMS, MonsGeek and Akko on 38EE,
  39AB, Cherry, MSI, VGN, FL Esports, AKETE, strayfe) are A when RongYuan's server has the stock image. Otherwise they
  are B until one whole stock copy of the model exists. The copy names the update mode, and
  nothing is written if the keyboard shows up any other way.
- **Sonix SN34F280 boards** (AULA, AJAZZ, Epomaker HE80, Dark Project Frame 83, IO, ...) are
  A: Soul features go on top of the maker's firmware. Soul finds its places in any stock
  version by itself, or says no. This was checked on one real AULA file plus made-up ones.
- **The L column is where the ports wait.** Soul already has a version for the chip of about
  50 of them (MadLions Fire / NANO, MCHOSE, NuPhy Halo65, AULA HERO, IPI, ...), and one
  recording supplies the stock file and the chip. For the other 140 or so nobody knows the
  chip. For those L means "can be tried", not "will work".
- **S and X** are the big locked brands, the ATK / VXE boards with many chips, and chips with
  no Soul (YiChip, NXP LPC55, Nordic). DrunkDeer and YiChip RongYuan boards get settings.

## Which limits were caution, and which are safety

Dropped in 3.0 (caution only):

- Sonix: "one hand-made recipe per stock version". The program now makes it from the stock
  file, with checks, and refuses when anything is unclear.
- RongYuan on a brand's own USB ID: "never case shut". The whole stock copy proves the
  update mode ID.
- RongYuan stock copies "only from the maker". A copy from another owner of the same model
  number passes the same checks.
- "Chip photo owed" on WCH, Bytech, Nations and SparkLink boards. The recording shows it.

Kept (safety):

- Nothing is erased before a stock copy is saved, or the owner ticks the one-way box.
- The maker's bootloader is never written. The update mode must have exactly the expected ID.
- WCH CH32V boards: the chip's ROM loader can't read stock back, so a full stock file comes
  first (L).
- XS117 SparkLink boards, MCHOSE Ace 60, the other N32H boards, RY6602 / ry6609: the way into update
  mode or the exact chip was never seen on a real one, so no fixed route (L). Luminkey Magger60 HE
  and MCHOSE Ace 68 Turbo 8K are case shut (A).
- Signed, scrambled and read-out locked keyboards are refused. Razer is never sent anything.
- A keyboard is only offered an install on a USB ID that is on record. An unknown product of a
  listed brand, a mouse or a wireless receiver gets none (`app/tests/near_miss_check.mjs`).
- ikbc CZ-206 (2314, 2534) is "ry5008" in RongYuan's own registry, not RY5088. The program
  used to accept it. It is refused now.

## The 20 most popular boards Soul does not reach with a fixed route

Ranked by how often they show up in 2025-2026 reviews and best-of lists (PC Gamer,
GamesRadar, RTINGS, TechPowerUp), not by sales numbers, which nobody publishes. A web pass on
2026-12-26 found no new public chip facts for the ones marked "chip not known".

| # | Keyboard | Way | Why |
|---|---|---|---|
| 1 | SteelSeries Apex Pro TKL Gen 3 family | X | STM32L4 class chip (not confirmed), no Soul for it |
| 2 | Razer Huntsman V3 HE Magnetic 8KHz | X | Soul HE never sends Razer commands (one bricked a Huntsman) |
| 3 | Wooting 80HE+ / 60HE v2 | X | Signed updates |
| 4 | Logitech G PRO X TKL RAPID / G515 RAPID / PRO X2 RAPID | X | Signed and scrambled updates |
| 5 | Corsair K70 PRO TKL / Vanguard Pro 96 / Vanguard 96 / MAKR PRO 75 | L | Chip not named; Corsair's images are public and not scrambled |
| 6 | Glorious GMMK 3 HE / Pro HE | X | YiChip plus a Nordic radio |
| 7 | DrunkDeer A75 / A75 Pro / G60 / G65 / G75 | S | Scrambled updates; settings work |
| 8 | ATK EDGE 60 HE / RS6 / RS6 V2 / RS7 V2 / Hex 80 | X | One fast chip plus 12 to 15 helper chips |
| 9 | ASUS ROG Azoth 96 HE / Falcata | X | Nordic, signing likely |
| 10 | ASUS ROG Falchion Ace HFX / Ace 75 HE | L | Chip not known |
| 11 | Corsair K70 MAX | X | NXP LPC55 [likely], no Soul for it |
| 12 | SteelSeries Apex Pro Mini | X | Read-out locked: stock would be lost |
| 13 | IQUNIX EZ63 / EZ75 / EV63 / EC75 | L | Chip not known |
| 14 | Luminkey Magger68 HE | L | Probably a Nations N32H like the Magger60 HE |
| 15 | Pulsar PCMK 2 HE TKL | L | Updates are a .uf2 file; its family ID names the chip |
| 16 | HyperX Origins 2 Pro 65 | L | Chip not known |
| 17 | NZXT Function Elite MiniTKL | L | Chip not known |
| 18 | Endgame Gear KB65HE | L | Chip not known |
| 19 | Wobkey Rainy 75 HE | L | Chip not known |
| 20 | Varmilo Muse65 HE / Lamzu Atlantis Pro | L | Chip not known |

The Epomaker HE75 V2, HE75 V2 TMR and HE65 V2 TMR left this table: RongYuan's registry names
them as RY5088 boards (3518, 3613, 3417), so they are A.

New since the last pass: 8BitDo Retro 68HE (ships February 2027), ATK Hex 80 V2, Royal Kludge
C61 HE and AS68, IQUNIX EC75 (all L, chip not known), and about 110 rows from RongYuan's
registry and HallJoy's public notes.

## The next steps that would help most

| Step | Helps |
|---|---|
| One owner of each RongYuan model saves the whole chip and shares the copy | Case shut with a way back for every other owner of that model |
| One recording of the Bytech updater on an AULA HERO | about 18 models |
| One recording on a MadLions FIRE68 / NANO68 and an MCHOSE WCH board | about 30 models |
| One run of a Sonix board other than the AULA MINI 60 | proof for 11 models |
| The first real run on any RongYuan board through the updater | trust in about 230 models |

## What's owed, in numbers

<!-- coverage:owed -->
| Status | What's owed | Models |
|---|---|---|
| A | hardware test | 353 |
| A | stock file | 4 |
| A | nothing | 2 |
| B | stock file | 58 |
| B | hardware test | 11 |
| L | recording | 193 |
| S | port | 26 |
| S | impossible | 5 |
| X | impossible | 42 |
| X | port | 10 |
<!-- /coverage:owed -->

## Keeping this list current

1. Edit `tools/he_coverage.csv` (one row per model; `usb` holds VID:PID pairs separated by
   spaces). `status` is the letter of `way`.
2. `node app/tests/he_coverage_check.mjs --write` checks every row against `app/devices.mjs`
   and `app/route.mjs` and refills the `catalogue` column. It fails if a row promises a way
   the program does not have, or if a keyboard is marked real that Soul never ran on.
3. `python3 tools/he_coverage.py` rebuilds the counts and tables on this page and the list in
   `app/kblist.mjs` (`--check` tells you if either is out of date).

## The full list

Grouped by status, then brand. Models of one brand that share chip and next step are on one line.

<!-- coverage:tables -->
### A. Case shut (359)

Soul HE knows how these keyboards update and offers it on screen. Only the MAD68 HE Limited, the MAD Light 60 HE and (after opening the case once) the Attack Shark X68 HE have run Soul on a real one. All others pass in the emulator and in tests on a PC, and are marked "Not tried on a real one yet". "Needs" says what the owner must have. "stock copy or one-way" means: a stock file from the maker or from another owner of the same model, or a tick that says stock firmware can't come back.

| Brand | Models | Chip | Needs | What's owed | Next step |
|---|---|---|---|---|---|
| ABKO | NX108 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Acrox | KM9 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| AIM1 | A75 JIS, MATATAKI (JIS), MATATAKI (US) | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| AJAZZ | AK680 MAX, AK680 MC, ALUX60, ALUX68 AIR, ALUX68 PRO, NS67, NS67 PRO, NS87 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| AJAZZ | AK820 MAX HE (Sonix version), AK980 MAX HE | Sonix SN34F280 | stock file | hardware test | first run on a real one |
| Akko | MOD007S V3 HE (UK), TAC75 HE | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Akko | 5075 V3 HE, 5075 V5 HE, 5075 V5 TMR, 5075B V2 HE, 5075S HE, 5087 V3 HE, 5087 V5 TMR, 5087B V2 HE, 5087S V2 HE, Armor Alice HE, FUN60 / FUN87 KizunaAI, Gem 01 / Gem 02, Mineral 01 / Mineral 02, MOD007 V5 HE, MOD007B V3 HE (RY5088 version), MOD007S V3 HE, MOD68 HE, RAY68, TAC87 HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Angry Shark | Final 75 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| AntGamer | AGK75 U2 | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| AntGamer | AGK75 PRO, AGK87 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Ardor Gaming | Radiant, Viper (RY5088 version) | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Astromeda | AMGK80 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| ATK | ATK68 V2 Pro | Geehy APM32F405 (DUCKBREAD) | stock file | hardware test | first run (auto-build checks its stock file) |
| Attack Shark | X65 HE, X68 MAX | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Attack Shark | Beat75, K85, K85 Pro HE, R68 HE, R75 Pro HE, R82 HE, R82 Pro HE, R85 HE, R85 Ultra, R86 HE / R86 Pro, R86 Pro HE, R98 HE / Pro / GT / Ultra, X60, X63 HE, X65, X65 Pro, X65 Ultra, X68 HE, X68 HE BR, X68 Pro HE, X68 Ultra, X82 HE, X82 Pro HE, X820 Pro (RY5088 version), X85 Ultra, X87 Ultra, X96 HE, X98 HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Attack Shark x AJAZZ | AK029 V2 (RY5088 version) | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| ATWO | GK7 MX | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| AULA | KP-TE153, WIN 60 HE (standard), WIN 68 HE (standard) | Artery AT32F405 (W669) | stock file | hardware test | first run (stock comes from AULA's updater .exe) |
| AULA | F75 HE, MINI 60 HE, MINI 60 HE MAX, MINI 60 HE PRO | Sonix SN34F280 | stock file | hardware test | first run on a real one |
| Blackstorm | Renegade | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| BOYI | H60Pro | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Cherry Xtrfy | MX 8.2 Pro TMR | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Colorful | QY98 Ultra | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Commandion | Aertactil | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Dark Project | Frame 83 Grim / Fable | Sonix SN34F280 | stock file | hardware test | first run on a real one |
| Darkforce | Fib(68) | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Darmoshark | TOP75 (JIS) | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Deadly Input | K1 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Delux | RTS1 V2 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Devo | MS75 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| DNS | GP87HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| DSPIXEL | DS KEY / Magic 80 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| E7 | E7 68 PRO V2 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Eden Jade | Eden Jade keyboard | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Edra | EK368RT | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Epomaker | 65 (Epomaker 65), G84 HE, G84 HE PRO, H60, HE108, HE60, HE65 Mag, HE65 V2 / HE65 V2 TMR, HE68 Lite, HE68 Mag, HE75 Mag, HE75 V2, HE75 V2 TMR, M65 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Epomaker | HE80 | Sonix SN34F280 | stock file | hardware test | first run on a real one |
| Everglide | AE64 Pro, SU75 Pro (V1 board) | HPMicro HPM5300 (XS117) | stock file | hardware test | first run on a real one |
| EvoFox | Ronin HS65 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| EWEADN | DEEP68, DEEP80, K68, SEEK75, SMART 875, ZAP68, ZAP68 Ultra, ZAP87 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Fantech | ATOM HE68 / HE68 Pro | Sonix SN34F280 | stock file | hardware test | first run on a real one |
| FL Esports | Blend HE, GP75HE, K239, K268, MK870 HE, NX108, NX68 Pro, Orion75, X80HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Freewolf | F68, F68 PRO | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Fuego | GKB904 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Funbey (纷贝) | AST V68 / Coke V68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| G-Tune (Mouse Computer) | GMK-82 | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| GamaKay | LK75, NS68, NS75, TK75 HE, TK75 HE V2, TK75 TMR, TK84-V1 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| GameBooster | Rapid HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| GamePower | Nera HE65, TIRUS HE80 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Gamepro | MK160B MAX | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Genesis | Magni 330, Magni XV | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| GKX | GKX68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| GT60 | GT60 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Hator | Skyfall 65 MAG Ultima 8K, Skyfall 65 MAG Ultra 8K, Skyfall 80 MAG Ultima 8K | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Hator | T87 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Havit | KB900L / KB904L | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Hawk Gaming | HK610S | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Hudie (蝴蝶) | B75, B87, B98 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| IDEEZ | Swift X85 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| IDJ | H60HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| ikbc | MK25069 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| IO | Type 68 / 84 Magnetic | Sonix SN34F280 [likely, the stock file proves it] | stock file | hardware test | first run on a real one |
| IROK | Mars68 Pro, ND63 (RY5088 version) | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Jingsu | KA67, KB98 / KE87 / KD82 / KCC04A | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Kaiku (凯酷) | KC68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Keyceo | RT68 / yumi68 / YZ75 Pro-CZ | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Keychron | K10 HE, K2 HE, K4 HE, K6 HE, K8 HE, Q0 HE, Q1 HE, Q12 HE, Q2 HE, Q3 HE, Q4 HE, Q5 HE, Q6 HE | ST STM32F401 |  | hardware test | first run on a real one |
| Keydous | NJ81-CP | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Keydous | NJ68 Pro-CP, NJ80-CP V3, NJ98-CP, NJ98-CP V4 / V4S | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Keyz | Elite 300 HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| KiiBoom | 68C, Cybrix29 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Koda | A68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Kysona | KM82 HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Langtu | BOOM68 | Sonix SN34F280 | stock file | hardware test | first run on a real one |
| Lemokey | L1 HE, P1 HE, P2 HE, P3 HE | ST STM32F401 |  | hardware test | first run on a real one |
| Lenovo | Legion K98 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| LinkerFoo | LF67R1 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Lomz | Lomz 75S | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Luminkey | Magger60 HE | Nations N32H48x |  | hardware test | first run on a real one |
| M4G | MAG 68 HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| MadLions | FIRE68 (Artery version), FIRE68 Pro (Artery version), FIRE68 Ultra (Artery version), FIRE68 Ultra Limited (Artery version), MAD Light 68 HE, MAD60 HE RGB (ISO), MAD60 HE RGB V2, MAD60 HE V2 (RGB, Ultra), MAD60 Light (Artery version), MAD60 Pro, MAD63 HE, MAD68 HE V2 (RGB, Ultra), MAD68 Light (Artery version), MAD68 Pro, MAD68 R (Artery version), MAG68, NANO68 (Artery version), NANO68 Pro (Artery version), Z60 Ultra, Z68 Ultra | Artery AT32F405 |  | hardware test | first run on a real one |
| MadLions | MAD Light 60 HE | Artery AT32F405 |  | nothing | - |
| MadLions | MAD60 HE, MAD60 HE Limited, MAD60 HE RGB, MAD60 HE Ultra, MAD68 HE, MAD68 HE RGB, MAD68 HE Ultra | Geehy APM32F405 |  | hardware test | first run on a real one (auto-build from its stock file) |
| MadLions | MAD68 HE Limited | Geehy APM32F405 |  | nothing | - |
| MageGee | AIR68, CAPTAIN87, MK25020, MK25022 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Mambasnake | M82HE, X60HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| MCHOSE | Ace 68 Turbo 8K | Nations N32H48x |  | hardware test | first run on a real one |
| MechLands | M75 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Meetion | Magic A68 / A75 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Micropack | GK-68M, K-68M | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Mixingren (咪星人) | C84 / K84-CZ, H60, H60 Pro / H64 Pro / Mi60 / MI68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| MonsGeek | FUN60, FUN60 MAX, FUN60 Pro, FUN60 Ultra, Verve68 | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| MonsGeek | FUN68, FUN75, M1 V5 HE, M1 V5 TMR, M2 V5 HE, M3 V5 HE, Verve68T | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| NDIY | N98 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Ninjadog | Varna Atlas | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| NOS | C800, Tigo Muninn | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| NuPhy | Air75 HE | Artery AT32F405 |  | hardware test | first run on a real one |
| Nyfter | Nyf HE 82K | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Nyfter | Nyf HE 61K | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Oniverse | Maegnus | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Ousaid | CN61T, DK82HE / DK968, HE61 / HE68 Pro, HE986 / HE968, HG68 HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| PIIFOX | DEFENDER 68, Defender 75, ER75 Pro, Swift68 HE Lite | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| PSYCommu | P1 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Rakk | Hanan | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Rampage | Fushi / Fushi 75, Kaisel, ZENITH PRO | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Red Square | Alumix 104 Yotei, Alumix 68 Yotei | Sonix SN34F280 | stock file | hardware test | first run on a real one |
| Redragon | K556RGB-M | Artery AT32F405 (W669) | stock file | hardware test |  |
| Redragon | EISA K686 HE, K552-M / Kumara RT Magnetic, K617 HE, K673 HE | Artery AT32F405 (W669) | stock file | stock file | Redragon's updater .exe (the stock file Soul HE needs before erasing) |
| RongYuan (white label) | CNC60 / G1011 / Z68A, CX68-2, DK82 HE, FK51D2, FK51H0-B, GK06-61, GM870Pro, IK75 / IRIS 75 / GK75, K67, KF068, MAG-68 HE, MK-23, MK129, mono60 HE / mono68 HE, Phantom X68PG, Phantom X68RB, SG8905, SG8992, TK35, X107, X68 Pro | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Royal Axe | X68 | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Royal Axe | VK63 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Royal Kludge | A72 HE 8K | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| SARU | KX69HE / KX78HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Savio | Astral | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Skyloong | GK75 | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| Skyloong | GK61, GK68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Spyself | H60 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| strayfe | 75% HE Pro | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Sunrose | JK82-1 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Sunsonny | N-J100 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Super68 | SUPER68, SUPER75 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Syntech | Chronos 68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Titan Nation | Storm68, TITAN60, TITAN68HE | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| UluGames | Howl 75 / Howl 75 V2 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| URX | Core 68HE / 75HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Veekos | Shine60 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Velox | 6701 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| VGN | Neon75 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| VKMS | MAG75 Max, VK MAG75, VK MAG75 Lite, VK MAG75 Pro | Artery AT32F405 (RY5088) |  | hardware test | first run on a real one |
| VKMS | VK99 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Winstar | RK-X44-67, RK-X44-68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Womier | KF305, SK61 HE, SK75 TMR, WD75-HE | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Wooting | 60HE+ | GigaDevice GD32F303 |  | hardware test | first run on a real one |
| Wooting | 80HE | GigaDevice GD32F425 |  | hardware test | first run on a real one (openwoot runs this way) |
| XC-1 | XC-1 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Xeron | MAX K68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| XinMeng | Beat65, Beat68, Beat75, K68 / Zero75, K980, K982D, X87 / X98 V3 / Zero 68 | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |
| Yunzii | B75 Pro, RT75 Pro | Artery AT32F405 (RY5088) | stock copy or one-way | hardware test | first run on a real one |

### B. Open the case once (69)

The chip's own loader or a small USB probe puts Soul on, and the whole chip is saved first. RongYuan boards in this group go case shut as soon as a whole stock copy of the model is at hand.

| Brand | Models | Chip | Needs | What's owed | Next step |
|---|---|---|---|---|---|
| AJAZZ | ALUX68 PLUS (RY5088 version) | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| AJAZZ | AK820 MAX HE (wired 8K, Witmod) | Nuvoton M484 (Cortex-M4F, HS USB) | case | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| AKETE | GT60 / GT64, K808 / K810 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Akko | 5087 V5 HE, 5098 V5 HE / TMR, 5108 V5 HE, KF105 TMR / KF106 TMR, LUX75 HE, MOD007 PC HE, RAID 75 HE | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Ardor Gaming | Viper (Witmod version) | Nuvoton M484 (Cortex-M4F, HS USB) | case | hardware test |  |
| Attack Shark | X68 HE V2, X83 HE, X83 Pro (RY5088 version) | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Aurora | Aurora 80 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Cherry Xtrfy | K5 Pro TMR | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Chilkey | Slice75 HE | HPMicro HPM5300 (XS117) | case | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| CIDOO | C75 | Nuvoton M484 (Cortex-M4F, HS USB) | case | hardware test |  |
| E-YOOSO | HZ-94 | Nuvoton M484 (Cortex-M4F, HS USB) | case | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| FL Esports | Alpha75 / GEO75HE / APEX75 PRO, D75 HE / D98 HE / Flame65S, Q75HE / T80HE / APEX75 / CMK75 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Fury | Kanabo K6 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| GamePower | Lunor HE75 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Hammerwolf | Hammerwolf keyboard | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Hator | GEO65HE, HTK4800 / HTK4880 (model code), K2405, K2506, Skyfall 80 MAG Ultra 8K | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Hawk Gaming | HK560 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| IROK | MU68 / NA87 (Witmod), ND75 HE | Nuvoton M484 (Cortex-M4F, HS USB) | case | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Keydous | NJ81-MAX CP | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Keyz | Elite 400 HE | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| KiiBoom | Cybrix30 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Krux | Morr | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Kysona | KM82 HE Master | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Lomz | MVP | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| MelGeek | MADE68 Air, MADE68 Pro, Real67 | HPMicro HPM5300 family | case | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Micropack | GK-A68MW | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| MonsGeek | FUN68 ISO, FUN87 HE, Shine68 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| MSI | STRIKE 700 HE / STRIKE 700 Wireless 8K HE | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| NDIY | YM75 HE | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Ousaid | HE75 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| Qwertykeys | Neo75 (HE) / Neo98 HE | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| RongYuan (white label) | GK8140G, K1 (68 keys), K114R, RXD 60 Pro HE, Vanta X1 / Vanta X3 | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| strayfe | x PietSmiet 100 HE | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| URX | Core 68HE Pro | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| VGN | Neon HE / 8670 / GK8640GW PRO, Neon68 Turbo / Neon75 Air | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| VKMS | Cyber 68 / Pro, NB68, NB68 Max, VK MAG68, VK MAG68 Max, VK99 Gaming | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |
| WLMOUSE | Ying75 | HPMicro HPM5300 (XS117) | case | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Womier | K75 TMR, M68 HE Pro | Artery AT32F405 (RY5088) | case | stock file | a whole stock copy (the maker's file, or one saved by an owner who opened the case) makes it case shut |

### L. Learn it from the maker's updater (193)

Soul HE has no fixed route for these. The owner runs the maker's own updater once while Soul HE watches. The recording shows the stock firmware, the chip and how updates are sent. Soul is offered only if the chip fits and the stock firmware could be put back first. For keyboards whose chip nobody knows yet, the answer can still be no.

| Brand | Models | Chip | Needs | What's owed | Next step |
|---|---|---|---|---|---|
| 8BitDo | Retro 68HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| ABKO | AM61 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Acer Predator | Aethon 750 TKL (HE) | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| AJAZZ | AK680 MAX (SparkLink version) | ARM Cortex-M + RT-Thread (XS135) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| AJAZZ | AK029 V2 (RY6602 version) | WCH CH584M (RY6602) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| AJAZZ | AK680 V2 HE, AK820 MAX HE (0C45:8033) | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Akko | TAC75 HE (Bytech version) | Geehy APM32F405 class, Geehy HS USB | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Arbiter Studio | ARC 65 HE, Polar 65 HE, Polar 75 Pro | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| ASUS ROG | Falchion Ace 75 HE, Falchion Ace HFX | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| ATK | RS7 RGB | Geehy APM32F405 (DUCKBREAD) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| ATK | ATK68 V2 | WCH CH32V305/307 reported (ARBITER) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| ATK | EDGE 60 HE Ultimate, Hex 80 V2, RS8 Air HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Attack Shark | K86 HE (RY6602 version), M86, X85 (RY6602) | WCH CH584M (RY6602) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Attack Shark | X83 Pro / Air / Ultra (ry66xx) | WCH CH584M or ry6609 (model number tells) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Attack Shark | X98 Pro / X820 | YiChip or WCH CH584M (model number tells) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Attack Shark | R86 Ultra, R96 Pro / Ultra, X87 Ultra (ry6609 version) | ry6609 (WCH CH585 [likely]) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| AULA | HERO 68 HE, HERO 75 HE, HERO 84 HE, HERO 87 HE, HERO 99 / 108 HE, HERO HE Air / XS / MINI, WIN68 HE Ultra | Geehy APM32F405 class, Geehy HS USB | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| AULA | WIN 60 HE PRO / MAX, WIN 68 HE PRO / MAX | XS105 RISC-V, CH32V30x-like [guess] | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| AULA | HERO 68 HE PRO, HERO 68 HE ULTRA | not known (SparkLink 1CA5) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| AULA | AG75 | not known (SparkLink V2) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Chilkey | ND65 CS HE / SF60 HE / Slice68 HE | XS117 [likely] | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| CIDOO | C60 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Corsair | K70 PRO TKL | ARM Cortex-M, part not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Corsair | Vanguard Pro 96 | large-RAM ARM Cortex-M [guess STM32H5/AT32F435] | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Corsair | MAKR PRO 75, Vanguard 96 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| CritHit | C-LAVA 81 PRO | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| CyberLynx | M68HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Dareu | EK60 HE / COOL 60 (TK599) | ARM Cortex-M, part not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Dareu | COOL 68 | Geehy APM32F405 class, Geehy HS USB | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Dareu | A75 HE / EK75 RT / EK75 RT 8K / GT87 TMR / Cool68 Pro | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Dark Project | ALU87B Gamma | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Darmoshark | K7 MAX, KT68 MAX, TOP75 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Durgod | K100 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Endgame Gear | KB65HE / KB65HE 8K | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Epomaker | Magcore 87 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Epomaker | HE30 / HE30 Pro | not known (RY5088 [guess]) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Everglide | AE68 Max / SU75 (other 30xx boards) | XS117 or XS125 | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Everglide | SU66 Max | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| EWEADN | DEEP68 Pro, DEEP80 Max, DK63 HE, DK68 HE, DK75 HE, DK80 HE, ES68 / ES68 EVO / Lite, Gamma75 HE, X87HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Fighting68 | HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Fire Phoenix | BK-X68 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| FuryCube | M35HE, M68HE v2 | Geehy APM32F405 class, Geehy HS USB | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| FuryCube | M30HE (keypad) | WCH CH32V30x class (RISC-V) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| GravaStar | Mercury V75 / V75 Pro | ARM Cortex-M + RT-Thread, part not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| GravaStar | K98 Pro | Geehy APM32F405 class, Geehy HS USB | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| GravaStar | Mercury V75 Lite | RISC-V, part not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Higround | Basecamp 65HE, Default 65HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| HyperX | Origins 2 Pro 65 (magnetic) | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| ikbc | CZ-206 | not known (RongYuan "ry5008") | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| IO | Type 68 / 84 Magnetic Pro | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| IPI | AURORA65+ / AURORA 75 PRO+ / QBZ65+ / flash68+, Flash75 (Deep Ocean / Thunder V2), QBZ65 / AURORA65 / RAIN65, QBZ75 / Aurora 75 / G75 | Geehy APM32F405 class, Geehy HS USB | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| IQUNIX | EC75, EV63, EZ60, EZ63, EZ75, EZ80 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| IROK | MG75 Pro, MG75 V2 | ARM Cortex-M, part not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| IROK | NA87 Pro / ND63 / MU68 Pro / Mercury68 / Mars68 / Mars75 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Keychron | Q1 HE 8K, Q2 HE 8K, Q3 HE 8K, Q5 HE 8K, Q6 HE 8K | HPMicro HPM5321 (RISC-V) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Keychron | K3 HE (slim) | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Keychron | Carbon 60 HE 8K, F4 HE 8K keypad, J2 HE 8K, J8 HE 8K, Q16 HE 8K, Q19 HE 8K, V6 Ultra 8K (magnetic + mechanical) | not public (Artery AT32F405 [guess], some TMR) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Keychron | K2 HE / K4 HE / K10 HE / Q1 / Q3 / Q5 / Q6 HE (newer revisions), Q11 HE (split) | probably ST STM32F401 | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Keychron | K2 HE Special Editions (Wood / Resin / Concrete) | probably as K2 HE | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Lamzu | Atlantis Pro (HE keyboard) | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Lemokey | L0 HE (one-handed), L5 HE 8K | not public | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Lofree | Hyzen | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Luminkey | Luminkey65 HE Ultra / Luminkey75 V2 HE / Titan75 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Luminkey | Magger68 HE (Plus / Pro / Ultra) | not known (Nations N32H [guess]) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Machenike | K500-M61, K500-M81 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MadLions | Titan68 Turbo | ARM Cortex-M, maybe GigaDevice GD32 | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MadLions | FIRE68 (WCH version), FIRE68 Pro (WCH version), FIRE68 Pro V2, FIRE68 Ultra / Ultra V2 (WCH version), FIRE68 Ultra Limited (WCH version), FIRE68 V2, MAD 68 Pro R, MAD68 R (WCH version), NANO68 (WCH version), NANO68 Plus, NANO68 Pro (WCH version), NANO68 Ultra | WCH CH32V30x class (RISC-V) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MadLions | MAD Smart, MAD60 Light (older updater), MAD68 Light (older updater) | not checked | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MadLions | MAD68 V2 Dual | not known (GigaDevice USB ID) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MCHOSE | Ace 60 | Nations N32G43x | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MCHOSE | Ace 68 Air 2, Ace 68 Air III, Ace 68 III, Ace 68 V2 III, Ace 75 8K, Mix 87 III | Nations N32H48x [likely] | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MCHOSE | Ace 60 Pro, Ace 60 Pro Nordic, Ace 60X, Ace 68, Ace 68 Air II, Ace 68 Pro, Jet 75, Mix 87 (first version), Zero75X | WCH RISC-V (CH32V30x class) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| MCHOSE | Ace 60 Pro ISO / Ace 75 16K / GOD 60 / Jet 75 III | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Monstargear | GUTS | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Neo | Neo65 Sonic HE+ | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| NuPhy | Air60 HE | Artery AT32F405 (from its stock file) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| NuPhy | Field75 HE (V1 / V2), Halo65 HE | WCH CH32V30x class (RISC-V) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| NuPhy | BH65 / WH80 / WINMIX (magnetic) | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| NZXT | Function Elite MiniTKL | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Pulsar | PCMK 2 HE TKL | not public (UF2 loader) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Pwnage | Zenblade 65 / Zenblade 65 V2 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Rakka | Edge80 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Redragon | K729 OTIIM | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Royal Kludge | RK-C60 / R75 Pro (magnetic) / RK_858, RK68 HE | Geehy APM32F405 class, Geehy HS USB | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Royal Kludge | C68 HE, C84 HE, C87 HE, C96 HE, C98 HE (8 kHz), M75 HE | SparkLink 1CA2, RISC-V XS105 class [guess] | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Royal Kludge | AS68, C61 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Shortcut Studio | Bridge75 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Sikakeyb | Castle HM80 HE, FNP75 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Sony | INZONE KBD-H75 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| SPAWN | HE keyboard (0C45:8A01) | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Thunderobot | VIC68 | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Turtle Beach | Vulcan II TKL Pro | ARM Cortex-M3 (spec sheet) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Varmilo | Minilo75 HE, Muse65 HE, Muse75 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| VARO | VM65 / VM75 / VM87 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Waizowl | Lightning 60 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Weikav | EG75 HE | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Wobkey | Rainy 75 HE / RT | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Womier | M68 HE / M68 HE V2 | not known (RY5088 [guess]) | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| Wooting | 60HE (ARM), Two HE (ARM), UwU, UwU RGB | ARM, probably GD32F303 class | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |
| ZENAIM | ZENAIM Keyboard | not known | maker's updater | recording | run the maker's updater once while Soul HE watches (it shows the chip and how updates work) |

### S. Settings only (31)

Soul can't go on (no Soul for the chip, or scrambled updates), but Soul HE can change the maker's own settings: press depth and Rapid Trigger. Nothing is installed.

| Brand | Models | Chip | Needs | What's owed | Next step |
|---|---|---|---|---|---|
| Akko | MOD007B V3 HE | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| AntGamer | AGK75 (YiChip version) | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| Attack Shark | K85 (YiChip version), K86 HE (YiChip versions), K86 RGB / K75 RGB / K13, M36 HE [guess], X65 HE (first version), X85 Pro / X85 Max, X86 (YiChip version) | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| DrunkDeer | A75 Ultra / A75 Master | NXP LPC55S2x |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| DrunkDeer | A75, A75 Pro, G60, G65, G75 | not known (RongYuan RY72xx class) |  | impossible: encrypted | settings only: Rapid Trigger, press depth (nothing is installed) |
| Epomaker | HE60 Lite | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| EWEADN | ZAP68 SE | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| FL Esports | GP75HE UK, GP87HE / FL750 | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| GamaKay | TK75HE (first 2024 units) | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| GamePower | Nexa HE60 | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| Jedel | KL166 | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| Keyceo | MK221 | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| MageGee | MK-BOX (YiChip) | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| Monka | MG75S HE / M1W HE | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| NOPPOO | HE board (YiChip) | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| PIIFOX | ER75 / Walker 75 (YiChip) | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| Salpido | SHOT209 | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |
| Yunzii | RT68, RT75, RT80 | YiChip YC3121 / YC3123 |  | port | settings only: Rapid Trigger, press depth (nothing is installed) |

### X. Can't (52)

Signed or scrambled updates, several chips, an 8-bit chip, no way back, or a chip Soul has no version for.

| Brand | Models | Chip | Needs | What's owed | Next step |
|---|---|---|---|---|---|
| ASUS ROG | Falcata (split 75%) | Nordic nRF54H class [likely] |  | impossible: signed | none [likely] |
| ASUS ROG | Azoth 96 HE | Nordic nRF54H20 |  | impossible: signed | none [likely] |
| ATK | RS6 V2 | BITYUAN: one 480 MHz class chip + 12-15 helper chips |  | impossible: multi-chip | none |
| ATK | 60 RX, 68 RX, EDGE 60 HE, EDGE 63 HE, EDGE 75 HE, Hex80, RS6, RS6 / 68 V3, RS6 Air, RS6 Cube (68 V4), RS63 Air, RS7 Turbo, RS7 V2 / RS7 Air | BITYUAN: one 480 MHz class chip + 12-15 helper chips |  | impossible: multi-chip | none (keys are read by helper chips with their own firmware) |
| ATK | ATK68 / ATK68 L / ATK75 (first version), ATK68 Air | GTECH: two chips |  | impossible: multi-chip | none |
| Attack Shark | X86 (Panchip version) | Panchip PAN1086 |  | port | a Soul version for that chip |
| Corsair | K70 MAX | NXP LPC55 [likely] |  | port | a Soul version for that chip |
| Everglide | SU75 Ultra / SU75 Pro V2 board | XS125 Gemini: main chip + helper chips |  | impossible: multi-chip | none |
| Glorious | GMMK 3 HE (65 / 75 / 100) | YiChip YC3121-L + Nordic nRF52820 |  | port | a Soul version for that chip |
| Glorious | GMMK 3 Pro HE (65 / 75 / 100) | YiChip YC3121-L + Nordic radio |  | port | a Soul version for that chip |
| GVSTONE | GV10M-8K, GV8M-8K | Artery AT32F405 (RY5088, mechanical keys) |  | impossible: not Hall effect | none |
| IPI | Flash75 Pro (Gemini tri-chip) | XS125 Gemini: main chip + helper chips |  | impossible: multi-chip | none |
| Logitech G | PRO X TKL RAPID | Nordic nRF52833 + Hall chip per key |  | impossible: signed | none (signed + encrypted) |
| Logitech G | G515 RAPID TKL | Nordic nRF52833 [likely] |  | impossible: signed | none |
| Logitech G | PRO X2 RAPID | not known (signed like the RAPID [guess]) |  | impossible: signed | none [likely] |
| MCHOSE | GT75 | newer WCH core, two programs |  | port | a Soul version for that chip |
| MCHOSE | Ace 68 GT / Ace 68 Turbo 16K | newer WCH core, two programs [likely CH32H417] |  | port | a Soul version for that chip |
| Meletrix | BOOG75 / Zoom75 HE, Zoom65 V3 HE | GTECH two-MCU [likely] |  | impossible: multi-chip | none [likely] |
| Razer | Huntsman V3 Pro / TKL / Mini (analog optical) | NXP LPC5528 + encrypted key chip |  | impossible: not Hall | none (analog optical switches, encrypted helper) |
| Razer | Huntsman V3 HE Magnetic 8KHz Mini 65%, Huntsman V3 HE Magnetic 8KHz TKL | not known |  | impossible: Razer | none: Soul HE never sends a Razer keyboard anything |
| RongYuan (white label) | FF101 | Artery AT32F405 (RY5088, mechanical keys) |  | impossible: not Hall effect | none |
| SteelSeries | Apex Pro Gen 3 TKL, Apex Pro Gen 3 TKL Cyber / Steel, Apex Pro TKL (2023), Apex Pro TKL Gen 3 White | ST STM32 (STM32L4 class [guess]) |  | port | name the chip, then a Soul version for it |
| SteelSeries | Apex Pro Mini / Mini (2024), Apex Pro Mini Gen 3 | ST STM32L412RB (read-out protected) |  | impossible: no way back | none (stock can't be read back) |
| SteelSeries | Apex Pro TKL Wireless (2023 / Gen 3) | radio chip + ST STM32 |  | impossible: multi-chip | none |
| SteelSeries | Apex Pro (2024), Apex Pro Gen 3 (full size) | two ST STM32F103 |  | impossible: multi-chip | none |
| VGN | Lightning 68 / Neon75 Turbo | 512 MHz + 2x 240 MHz chips |  | impossible: multi-chip | none |
| Wooting | 60HE (AVR, 2022), Two HE (AVR), Two Lekker | Atmel ATxmega128A4U (8-bit) |  | impossible: 8-bit chip | none |
| Wooting | 60HE v2, 80HE+ | not published |  | impossible: signed | none (signed updates) |
<!-- /coverage:tables -->

## Sources

- The program's own data: `app/devices.mjs` (catalogue), `app/casefree.mjs` (MadLions
  Artery list), `app/ry_models.mjs` and `app/ry_platforms.mjs` (RongYuan catalogs, from
  dot-agi/ry5088-flasher, MIT, and HallJoy), `app/keychron_models.mjs`, `app/wooting.mjs`,
  `app/nuphy.mjs`, `app/sonix.mjs` / `routes_sonix.mjs`, `app/w669.mjs`, `app/nations.mjs`,
  `app/mchose.mjs`, `app/sparklink.mjs`, `app/routes_identified.mjs`, `app/routes_oddchips.mjs`,
  `app/routes_stockcfg.mjs`.
- RongYuan's own registry of model numbers and firmware names: `app/stockcfg/ry_registry.mjs`
  (from dniminenn/sharkfin, GPL-3.0), compared with PashOK7/HallJoy
  `docs/research/protocol-catalogs/rongyuan-oem-records.json` (facts only): 331 model numbers
  in both, none disagree.
- Settings protocols: OpenMAD (GPL-3.0) for MadLions, RoadSobriety (GPL-3.0-or-later) for
  DrunkDeer, sharkfin for RongYuan, OpenAula for AULA.
- Earlier research in this repository: `research/any-keyboard/`, `research/any-keyboard-r2/`
  (other-brands.md, attackshark-rongyuan.md, bytech-w669.md, steelseries-pulsar-razer.md),
  `research/any-keyboard-r3/`, and `research/any-keyboard-r5/`. The older folders
  `any-keyboard-2026-12-16/` and `any-keyboard-r4/` are not in this repository.
- Web, December 2026: [PC Gamer best Hall effect keyboards](https://www.pcgamer.com/au/hardware/gaming-keyboards/best-hall-effect-keyboards/),
  [GamesRadar 2026 outlook](https://www.gamesradar.com/hardware/gaming-keyboards/2025-may-have-been-the-year-the-hall-effect-keyboard-went-mainstream-but-2026-will-be-the-year-it-flourishes),
  [Tech Insider 2026 list](https://tech-insider.org/best-hall-effect-keyboards-2026/),
  [Keychron magnetic keyboards](https://www.keychron.com/collections/magnetic-keyboards),
  [Akko / MonsGeek 2026](https://akkogear.eu/collections/2026-latest-keyboards),
  [Epomaker HE series](https://epomaker.com/ru/collections/he-series),
  [Royal Kludge HE](https://rkgamingstore.com/pages/2025-holiday-gift-guide),
  [Cherry Xtrfy TMR](https://betanews.com/2026/01/05/cherry-xtrfy-launches-its-first-magnetic-switch-keyboards/),
  [Razer Huntsman V3 HE 8KHz](https://www.razer.com/newsroom/product-news/huntsman-v3-he-magnetic-8khz-line),
  [Logitech PRO X2 RAPID](https://www.guru3d.com/story/logitech-pro-x2-rapid-keyboard-brings-hotswap-magnetic-switches-and-8khz-polling/),
  [SteelSeries Apex Pro Gen 3 lineup](https://steelseries.com/press/steelseries-expands-its-apex-pro-gen-3-series-keyboard-lineup),
  [Corsair MAKR PRO 75](https://www.corsair.com/makr-pro-75),
  [Corsair Vanguard 96](https://pcgamer.com/hardware/gaming-keyboards/corsair-announces-vanguard-96-a-line-of-96-percent-gaming-keyboards-with-hall-effect-switches-and-for-some-reason-stream-deck-integration),
  [ATK EDGE 60 HE Ultimate](https://www.atk.store/blogs/news/recreating-the-pinnacle-atk-edge-60-he-ultimate-officially-launched),
  [ATK RS6 V2 / RS8](https://www.back2gaming.com/news/atk-rs6-v2-and-rs8-keyboards-prices-specs-and-which-model-suits-you/).
  Web pass 2026-12-26: [8BitDo Retro 68HE](https://www.techpowerup.com/355878/8bitdo-launches-retro-68he-8bitdos-first-hall-effect-gaming-keyboard),
  [ATK Hex 80 V2](https://www.techpowerup.com/355229/atk-reveals-hex-80-v2-hall-effect-gaming-keyboard-in-collaboration-with-qwertykeys),
  [ATK RS6 Cube](https://www.igorslab.de/en/atk-rs6-cube-hall-effect-keyboard-aluminum-case-8000-hz-0001-mm-rapid-trigger/),
  [IQUNIX EC75](https://wccftech.com/iqunix-launches-ghost-in-the-shell-ev63-edition-and-showcases-ec75-hall-effect-keyboard/)
  (search results read, the TechPowerUp pages could not be opened from here).
  Each CSV row names its own source.

Not Hall effect, so left out: Ducky One X and Rapoo's magnetic line (inductive), Realforce GX1
(capacitive), Razer Huntsman V3 Pro (analog optical; kept in the list as X so nobody tries).
