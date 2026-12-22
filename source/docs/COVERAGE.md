# Which Hall effect keyboards can take Soul? (the master list)

Abel's goal: "I want to be able to upload my firmware to all hall effect keyboards."
This page is the honest scoreboard. It lists every Hall effect, magnetic and TMR keyboard
on sale in 2024 to 2026 that we could find, says how far Soul is with each one, and what
is still missing.

Last full pass: 2026-12-22 (round 5, "coverage"). The list itself lives in
`tools/he_coverage.csv`; the tables at the bottom of this page are made from it.

## How to read it

Every model gets one letter:

| Letter | Meaning |
|---|---|
| **A** | Works today with the case shut: Soul HE offers it through the maker's own updater or the chip's own update mode (beta). |
| **B** | Works today, but you open the case once (hold the chip's BOOT pad while plugging in). |
| **C** | Soul is already built for that chip, but Soul HE does not offer it yet (research only). |
| **D** | No route yet. Sometimes never: the maker signs or encrypts its updates, or the keyboard runs on several chips. |

"What's owed" is the one thing that moves a model up. It is always one of:
**hardware test** (it is built; nobody has run it on a real one yet),
**stock file** (the maker's firmware file for that model),
**usb capture** (one recording of the maker's updater doing an update),
**chip photo** (a clear photo of the main chip, or the stock file, to learn the chip),
**hardware check** (a built research route that needs one real board to confirm a fact),
**port** (the chip is known, Soul is not ported to it),
or **impossible: ...** (signed, encrypted, multi-chip, 8-bit, no way back, not Hall).

Be careful with A: only two keyboards have run Soul on real hardware so far, the
**MadLions MAD68 HE Limited** and the **MadLions MAD Light 60 HE** (case shut). The
**Attack Shark X68 HE** has run Soul AT32 with the key finder after opening the case
once (B). Everything else is built and checked in the emulator and host tests, and is
untested on hardware.

## Where we stand

<!-- coverage:counts -->
**572 models from 148 brands.** A (case shut): **83**. B (open case once): **220**. C (built, research): **96**. D (no route): **173**.
<!-- /coverage:counts -->

In plain words:

- **Most of the market is one chip.** RongYuan's Hall effect board (an Artery AT32F405,
  sold as Attack Shark, MonsGeek, Akko, AJAZZ, Epomaker, VKMS, Hator, Cherry Xtrfy, MSI,
  Lenovo and about 100 other labels) is most of the B column, and some of the A column.
  Soul AT32 already runs on it. The only thing that keeps those boards at B is the way
  back: RongYuan's updater can't read the stock firmware off the keyboard, so Soul HE
  needs a stock copy before it erases anything. RongYuan's own server has that copy for
  only 25 models.
- **The A column is wide but young.** MadLions (V1, V2 and the Artery updater boards),
  Keychron and Lemokey HE (17 models), Wooting 80HE and 60HE+, NuPhy Air75 HE, the
  Witmod W669 boards (AULA WIN 60/68 HE, Redragon K673 / K686 / K617 / K552-M), Everglide
  AE64 Pro and SU75 Pro, Luminkey Magger60 HE, the AULA MINI 60 HE PRO / MAX (Soul features
  added to AULA's firmware), and the RongYuan models whose stock copy is on RongYuan's server.
- **The C column is where the ports are.** Soul CH32V (MadLions Fire / NANO, ATK68 V2,
  MCHOSE, NuPhy Halo65 / Field75, AULA WIN PRO, Royal Kludge C-series), Soul HPM (MelGeek,
  WLMOUSE Ying75, Chilkey Slice75), Soul M480 (IROK ND75 and other Witmod M484 boards),
  Soul N32H / N32G (MCHOSE), Soul CH58x (RongYuan's WCH boards), the Bytech build (AULA
  HERO, IPI, Royal Kludge RK68 HE, FuryCube) and the Sonix overlay (AULA F75 HE, Epomaker
  HE80, Fantech, Langtu, Red Square). Each needs one fact from a real board or one file.
- **The D column is mostly the big brands and the unknowns.** SteelSeries, Razer,
  Corsair, Logitech, ASUS, Glorious, DrunkDeer and the ATK / VXE "BITYUAN" boards are
  locked, multi-chip or use chips Soul has no port for. About 100 models from about 50
  smaller brands (IQUNIX, Varmilo, Endgame Gear, Lamzu, Luminkey Magger68, ...) only need
  someone to look at one stock file or one chip photo.

## The 15 most popular boards with no route (D)

Ranked by how often they show up in 2025-2026 reviews and best-of lists (PC Gamer,
GamesRadar, RTINGS, TechPowerUp), not by sales numbers, which nobody publishes.

| # | Keyboard | Why it is stuck | The one next step |
|---|---|---|---|
| 1 | SteelSeries Apex Pro TKL Gen 3 (and Gen 3 full size, TKL White, Cyber / Steel) | STM32 class chip (not confirmed); GG updates are only CRC-checked | Run one GG update file through `chipid` to name the chip, then decide on a port |
| 2 | Razer Huntsman V3 HE Magnetic 8KHz (TKL, Mini 65%) | Chip not known; Soul HE never sends Razer commands (one bricked a Huntsman) | A teardown photo of the main chip |
| 3 | Wooting 80HE+ / 60HE v2 | Signed updates (secure bootloader) | None: impossible unless Wooting opens it |
| 4 | Logitech G PRO X TKL RAPID / G515 RAPID / PRO X2 RAPID | nRF52833 + a Hall chip per key; signed and encrypted updates | None: impossible |
| 5 | Corsair K70 PRO TKL / Vanguard Pro 96 / Vanguard 96 / MAKR PRO 75 | ARM chip not named; Corsair's images are public and not encrypted | Run one public Corsair image through `chipid` |
| 6 | Glorious GMMK 3 HE / GMMK 3 Pro HE | YiChip YC3121-L + Nordic radio; YiChip USB has no public documents | None practical |
| 7 | DrunkDeer A75 / A75 Pro / G65 / G75 | Updates are AES-encrypted | None while encrypted |
| 8 | ATK (VXE) EDGE 60 HE / RS6 / RS7 V2 / EDGE 60 HE Ultimate | One fast chip plus 12-15 helper chips that read the keys | None: impossible (multi-chip); check new 2026 models with one stock file |
| 9 | ASUS ROG Azoth 96 HE / Falcata | Nordic nRF54H20 with Zephyr, signing likely | None [likely] |
| 10 | Epomaker HE75 V2 / HE75 V2 TMR / HE65 V2 TMR | Not in RongYuan's catalogs yet; older Epomaker HE boards are RY5088 | One owner presses "Check which model it is" (the model number decides) |
| 11 | Corsair K70 MAX | NXP LPC55 [likely] | An LPC55 port of Soul (also opens the DrunkDeer A75 Ultra) |
| 12 | SteelSeries Apex Pro Mini | STM32L412 with read-out protection: stock can't be read back | None: impossible (no way back) |
| 13 | IQUNIX EZ63 / EZ75 / EV63 | Chip not named anywhere | One stock file or chip photo |
| 14 | Luminkey Magger68 HE (Plus / Pro) | Chip not named; the Magger60 HE is a Nations N32H, so probably the same | One stock file through `chipid` (if N32H, it joins the Magger60 route) |
| 15 | Pulsar PCMK 2 HE TKL | Chip not public; updates are UF2 drag-and-drop, usually unsigned | One stock `.uf2` file (its family ID names the chip) |

Close behind: HyperX Origins 2 Pro 65, NZXT Function Elite MiniTKL, Endgame Gear KB65HE,
AULA AG75 and HERO 68 HE PRO (SparkLink, chip unknown), Varmilo Muse65 HE, Lamzu Atlantis Pro.

## The single next step that would unlock the most models

**Let one saved stock copy serve every keyboard of the same model.**

About 190 RongYuan RY5088 models sit at B for one reason only: Soul HE has no stock copy
for them, and RongYuan's updater can't read one off the keyboard. But the B route already
saves the whole chip when someone opens the case once. If Soul HE accepted that saved
copy (from any owner of the same model number, checked by model number, chip ID, size and
the stock layout before anything is erased) as the way back for other owners, then each
model needs one case opening in the whole world instead of one per owner, and the rest go
case-free through RongYuan's updater, exactly like the 25 server models today. The maker's
own offline update package (`ry_upgrade`, which some brands' support send on request) works
the same way and is already accepted.

Caveats: the file is the maker's firmware, so Soul HE should only take a copy the user
brings (never host or download it); and copies taken on a board whose USB ID is not
3151 still need that ID's update mode confirmed (one USB capture).

Other big levers, by how many models they move:

| Step | Moves | Models |
|---|---|---|
| Shared stock copy for RongYuan RY5088 (above) | B to A | about 190 |
| Confirm the WCH chip once (chip photo or the WCH loader's IDENTIFY) on a MadLions FIRE68 / NANO68, an MCHOSE WCH board and a NuPhy Halo65 | C to B | about 33 |
| One USB capture of the Bytech updater (BY_UpgradeTool) on an AULA HERO 68 HE | C to A | about 18 |
| One USB capture of RongYuan's update on a non-3151 ID (Hator, VKMS 374A, Cherry, MSI, 39AB) | B to A where the stock is known | about 25 |
| One look at a Keychron 8K board's update mode (Artery DFU or not) | C to A or B | about 14 |
| One SparkLink ARM stock image (GravaStar Mercury V75 or AULA AG75) through `chipid` | D to "chip known" | about 20 |

## What's owed, in numbers

<!-- coverage:owed -->
| Status | What's owed | Models |
|---|---|---|
| B | stock file | 187 |
| B | usb capture | 24 |
| B | hardware test | 9 |
| C | chip photo | 40 |
| C | usb capture | 25 |
| C | stock file | 23 |
| C | hardware check | 6 |
| C | port | 2 |
| D | stock file | 54 |
| D | chip photo | 47 |
| D | impossible | 39 |
| D | port | 33 |
<!-- /coverage:owed -->

## Keeping this list current

1. Edit `tools/he_coverage.csv` (one row per model; `usb` holds VID:PID pairs separated by spaces).
2. `node app/tests/he_coverage_check.mjs --write` checks every row against the program's own
   catalogue (`app/devices.mjs`) and refills the `catalogue` column. It fails if a row says A
   but the program does not offer that USB ID, or says B where the program says "no".
3. `python3 tools/he_coverage.py` rebuilds the counts and tables on this page
   (`--check` tells you if the page is out of date).

When a model moves up (for example a C row whose route is now offered), change its letter
and its "owed" in the CSV, then run both commands.

## The full list

Grouped by status, then brand. Models of one brand that share chip and next step are on one line.

<!-- coverage:tables -->
### A. Works with the case shut (beta in Soul HE) (83)

Soul HE offers these today through the maker's own updater or the chip's own update mode. Only the MAD68 HE Limited and the MAD Light 60 HE have run Soul on a real keyboard so far; the rest are built and checked in the emulator and host tests, untested on hardware.

| Brand | Models | Chip | What's owed | Next step |
|---|---|---|---|---|
| Akko | MOD007S V3 HE (UK), TAC75 HE | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| AntGamer | AGK75 U2 | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| ATK | ATK68 V2 Pro | Geehy APM32F405 (DUCKBREAD) | hardware test | first run (auto-build checks its stock file) |
| Attack Shark | X65 HE, X68 MAX | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| AULA | KP-TE153, WIN 60 HE (standard), WIN 68 HE (standard) | Artery AT32F405 (W669) | hardware test | first run (stock comes from AULA's updater .exe) |
| AULA | MINI 60 HE MAX, MINI 60 HE PRO | Sonix SN34F280 | hardware test | first run (overlay: Soul features added to AULA's firmware, not full Soul) |
| Everglide | AE64 Pro, SU75 Pro (V1 board) | HPMicro HPM5300 (XS117) | hardware test | first run on a real one |
| G-Tune (Mouse Computer) | GMK-82 | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| GVSTONE | GV10M-8K, GV8M-8K | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| Keychron | K10 HE, K2 HE, K4 HE, K6 HE, K8 HE, Q0 HE, Q1 HE, Q12 HE, Q2 HE, Q3 HE, Q4 HE, Q5 HE, Q6 HE | ST STM32F401 | hardware test | first run on a real one |
| Keydous | NJ81-CP | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| Lemokey | L1 HE, P1 HE, P2 HE, P3 HE | ST STM32F401 | hardware test | first run on a real one |
| Luminkey | Magger60 HE | Nations N32H48x | hardware test | first run on a real one |
| MadLions | FIRE68 (Artery version), FIRE68 Pro (Artery version), FIRE68 Ultra (Artery version), FIRE68 Ultra Limited (Artery version), MAD Light 68 HE, MAD60 HE RGB (ISO), MAD60 HE RGB V2, MAD60 HE V2 (RGB, Ultra), MAD60 Light (Artery version), MAD60 Pro, MAD63 HE, MAD68 HE V2 (RGB, Ultra), MAD68 Light (Artery version), MAD68 Pro, MAD68 R (Artery version), MAG68, NANO68 (Artery version), NANO68 Pro (Artery version), Z60 Ultra, Z68 Ultra | Artery AT32F405 | hardware test | first run on a real one |
| MadLions | MAD Light 60 HE | Artery AT32F405 | nothing | - |
| MadLions | MAD60 HE, MAD60 HE Limited, MAD60 HE RGB, MAD60 HE Ultra, MAD68 HE, MAD68 HE RGB, MAD68 HE Ultra | Geehy APM32F405 | hardware test | first run on a real one (auto-build from its stock file) |
| MadLions | MAD68 HE Limited | Geehy APM32F405 | nothing | - |
| MonsGeek | FUN60, FUN60 MAX, FUN60 Pro, FUN60 Ultra, Verve68 | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| NuPhy | Air75 HE | Artery AT32F405 | hardware test | first run on a real one |
| Nyfter | Nyf HE 82K | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| Redragon | EISA K686 HE, K552-M / Kumara RT Magnetic, K617 HE, K673 HE | Artery AT32F405 (W669) | stock file | Redragon's updater .exe (the stock file Soul HE needs before erasing) |
| Royal Axe | X68 | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| Skyloong | GK75 | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| Titan Nation | Storm68, TITAN60, TITAN68HE | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| VKMS | MAG75 Max | Artery AT32F405 (RY5088) | hardware test | first run on a real one |
| Wooting | 60HE+ | GigaDevice GD32F303 | hardware test | first run on a real one |
| Wooting | 80HE | GigaDevice GD32F425 | hardware test | first run on a real one (openwoot runs this way) |

### B. Works after opening the case once (220)

Soul AT32 goes on through the Artery chip's own recovery mode: open the case once, hold the BOOT pad while plugging in. The whole chip is saved first. Most of these become A when Soul HE has a stock copy (the maker's update file) or knows the maker's update-mode ID.

| Brand | Models | Chip | What's owed | Next step |
|---|---|---|---|---|
| ABKO | NX108 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Acrox | KM9 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| AIM1 | MATATAKI (US) | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| AJAZZ | AK680 MAX, AK680 MC, ALUX60, ALUX68 AIR, ALUX68 PRO, NS67, NS67 PRO, NS87 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| AJAZZ | AK820 MAX HE (wired 8K, Witmod) | Nuvoton M484 (Cortex-M4F, HS USB) | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Akko | 5075 V5 HE, 5075 V5 TMR, 5087 V5 TMR, MOD68 HE | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Akko | 5075B V2 HE, 5075S HE, 5087B V2 HE, 5087S V2 HE, MOD007 V5 HE, MOD007S V3 HE, RAY68 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Ardor Gaming | Radiant | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Astromeda | AMGK80 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Attack Shark | Beat75, K85, K85 Pro HE, R75 Pro HE, R82 HE, R82 Pro HE, R85 Ultra, R86 Pro HE, X60, X65, X65 Pro, X68 HE, X68 Pro HE, X68 Ultra, X82 HE, X82 Pro HE, X85 Ultra, X87 Ultra, X96 HE | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Attack Shark | R68 HE, R98 HE / Pro / GT / Ultra, X63 HE, X65 Ultra, X68 HE BR | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Attack Shark | X68 HE V2, X83 HE, X83 Pro (RY5088 version) | Artery AT32F405 (RY5088) | usb capture | update-mode ID on this VID + the maker's update file |
| Attack Shark x AJAZZ | AK029 V2 (RY5088 version) | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| ATWO | GK7 MX | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Blackstorm | Renegade | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| BOYI | H60Pro | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Cherry Xtrfy | K5 Pro TMR | Artery AT32F405 (RY5088) | usb capture | RongYuan update-mode ID on Cherry's VID + stock file |
| Cherry Xtrfy | MX 8.2 Pro TMR | Artery AT32F405 (RY5088) | usb capture | RongYuan update-mode ID on Cherry's VID (stock is on RongYuan's server) |
| Chilkey | Slice75 HE | HPMicro HPM5300 (XS117) | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Colorful | QY98 Ultra | Artery AT32F405 (RY5088) | stock file | maker's update file |
| Darkforce | Fib(68) | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Delux | RTS1 V2 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| DNS | GP87HE | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| DSPIXEL | DS KEY / Magic 80 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| E-YOOSO | HZ-94 | Nuvoton M484 (Cortex-M4F, HS USB) | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Edra | EK368RT | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Epomaker | 65 (Epomaker 65), G84 HE, HE68 Lite, HE75 Mag, M65 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Epomaker | HE108 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| EvoFox | Ronin HS65 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| EWEADN | DEEP68, DEEP80, K68, SEEK75, SMART 875, ZAP68, ZAP68 Ultra, ZAP87 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| FL Esports | Blend HE, GP75HE, K239, K268, MK870 HE, NX108, NX68 Pro, X80HE | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| FL Esports | Q75HE / T80HE / APEX75 / CMK75 / D75 HE / D98 HE / Flame65S | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Freewolf | F68, F68 PRO | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Fuego | GKB904 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| GamaKay | LK75, NS68, TK75 HE | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| GamaKay | NS75, TK75 HE V2, TK75 TMR | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| GamePower | TIRUS HE80 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Gamepro | MK160B MAX | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| GKX | GKX68 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Hator | GEO65HE, K2405, K2506, Skyfall 80 MAG Ultra 8K | Artery AT32F405 (RY5088) | usb capture | update-mode ID on this VID + the maker's update file |
| Hator | Skyfall 65 MAG Ultima 8K, Skyfall 65 MAG Ultra 8K, Skyfall 80 MAG Ultima 8K | Artery AT32F405 (RY5088) | usb capture | RongYuan update-mode ID on this maker's own VID (stock image is on RongYuan's server) |
| Havit | KB900L / KB904L | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Hawk Gaming | HK610S | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Hudie (蝴蝶) | B75, B87, B98 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| IDEEZ | Swift X85 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| IDJ | H60HE | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| ikbc | MK25069 / CZ-206 | Artery AT32F405 (RY5088) | stock file | maker's update file |
| IROK | ND63 (RY5088 version) | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| IROK | MU68 / NA87 (Witmod), ND75 HE | Nuvoton M484 (Cortex-M4F, HS USB) | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Jingsu | KA67 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Kaiku (凯酷) | KC68 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Keydous | NJ68 Pro-CP, NJ80-CP V3 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Keydous | NJ98-CP | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| KiiBoom | 68C, Cybrix29 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Koda | A68 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Kysona | KM82 HE | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Lenovo | Legion K98 | Artery AT32F405 (RY5088) | stock file | Lenovo's update package (ry_upgrade) makes it case-free |
| Lomz | Lomz 75S | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| MageGee | AIR68 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| MageGee | CAPTAIN87, MK25020, MK25022 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Mambasnake | M82HE, X60HE | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Meetion | Magic A68 / A75 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| MelGeek | MADE68 Air, MADE68 Pro, Real67 | HPMicro HPM5300 family | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Micropack | K-68M | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Mixingren (咪星人) | H60 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| MonsGeek | FUN68, FUN75, M1 V5 HE, M1 V5 TMR, M2 V5 HE, M3 V5 HE, Verve68T | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| MonsGeek | FUN68 ISO, Shine68 | Artery AT32F405 (RY5088) | usb capture | update-mode ID on this VID + the maker's update file |
| MSI | STRIKE 700 HE / STRIKE 700 Wireless 8K HE | Artery AT32F405 (RY5088) | usb capture | RongYuan update-mode ID on MSI's VID + stock file |
| Ninjadog | Varna Atlas | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| NOS | C800 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Nyfter | Nyf HE 61K | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Ousaid | HG68 HE | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| PIIFOX | DEFENDER 68, Defender 75 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| PIIFOX | ER75 Pro | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| PSYCommu | P1 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Rampage | Kaisel | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Rampage | ZENITH PRO | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| RongYuan (white label) | CX68-2, DK82 HE, FF101, FK51D2, FK51H0-B, GK06-61, GM870Pro, K67, KF068, MAG-68 HE, MK-23, MK129, Phantom X68PG, Phantom X68RB, SG8905, SG8992, TK35, X107, X68 Pro | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Royal Kludge | A72 HE 8K | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| SARU | KX69HE / KX78HE | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Savio | Astral | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Skyloong | GK61, GK68 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Spyself | H60 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Sunrose | JK82-1 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Sunsonny | N-J100 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Super68 | SUPER68, SUPER75 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| Syntech | Chronos 68 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| URX | Core 68HE / 75HE | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Veekos | Shine60 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| VGN | Neon75 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| VGN | Neon HE / 8670 / GK8640GW PRO | Artery AT32F405 (RY5088) | usb capture | update-mode ID on this VID + the maker's update file |
| VKMS | Cyber 68 / Pro | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| VKMS | VK99 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| VKMS | NB68, NB68 Max, VK MAG68, VK99 Gaming | Artery AT32F405 (RY5088) | usb capture | update-mode ID on this VID + the maker's update file |
| VKMS | VK MAG75, VK MAG75 Lite, VK MAG75 Pro | Artery AT32F405 (RY5088) | usb capture | RongYuan update-mode ID on this maker's own VID (stock image is on RongYuan's server) |
| Winstar | RK-X44-67 | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| WLMOUSE | Ying75 | HPMicro HPM5300 (XS117) | hardware test | first run on a real one (open the case once: the program saves the whole chip first; a locked chip is refused) |
| Womier | KF305, SK61 HE, SK75 TMR | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Womier | M68 HE Pro | Artery AT32F405 (RY5088) | usb capture | update-mode ID on this VID + the maker's update file |
| XinMeng | Beat65, Beat68, Beat75, K980, K982D | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |
| XinMeng | X87 / X98 V3 / Zero 68 | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Yunzii | B75 Pro | Artery AT32F405 (RY5088) | stock file | the maker's update file makes it case-free |
| Yunzii | RT75 Pro | Artery AT32F405 (RY5088) | stock file | the maker's update file (ry_upgrade) makes it case-free |

### C. Soul is built for the chip, but the route is still research (96)

A Soul build exists for the chip (CH32V, HPM, M480, N32G, N32H, CH58x, Bytech, Sonix overlay, Soul AT32), but Soul HE does not offer it on screen yet. The last column says what is missing.

| Brand | Models | Chip | What's owed | Next step |
|---|---|---|---|---|
| AJAZZ | AK820 MAX HE (Sonix version), AK980 MAX HE | Sonix SN34F280 | stock file | its stock file, to make its overlay recipe (the flasher is done) |
| AJAZZ | AK029 V2 (RY6602 version) | WCH CH584M (RY6602) | hardware check | first run of Soul CH58x |
| Akko | TAC75 HE (Bytech version) | Geehy APM32F405 class, Geehy HS USB | usb capture | one USB recording of the maker's updater (BY_UpgradeTool) |
| ATK | RS7 RGB | Geehy APM32F405 (DUCKBREAD) | port | a 6-row Soul V1 build |
| ATK | ATK68 V2 | WCH CH32V305/307 reported (ARBITER) | chip photo | WCH ISP answer or photo, then Soul CH32V |
| Attack Shark | K86 HE (RY6602 version), M86, X85 (RY6602) | WCH CH584M (RY6602) | hardware check | first run of Soul CH58x (emulator only); stock file kept first |
| Attack Shark | X83 Pro / Air / Ultra (ry66xx) | WCH CH584M or ry6609 (model number tells) | hardware check | model number decides; CH584 -> Soul CH58x |
| AULA | HERO 68 HE, HERO 75 HE, HERO 84 HE, HERO 87 HE, HERO 99 / 108 HE, HERO HE Air / XS / MINI, WIN68 HE Ultra | Geehy APM32F405 class, Geehy HS USB | usb capture | one USB recording of the maker's updater (BY_UpgradeTool) |
| AULA | F75 HE, MINI 60 HE | Sonix SN34F280 | stock file | its stock file, to make its overlay recipe (the flasher is done) |
| AULA | WIN 60 HE PRO / MAX, WIN 68 HE PRO / MAX | XS105 RISC-V, CH32V30x-like [guess] | chip photo | confirm the part, then Soul CH32V through the XSYD loader |
| Chilkey | ND65 CS HE / SF60 HE / Slice68 HE | XS117 [likely] | stock file | one stock file to confirm XS117 |
| Dareu | COOL 68 | Geehy APM32F405 class, Geehy HS USB | usb capture | one USB recording of the maker's updater (BY_UpgradeTool) |
| Epomaker | HE80 | Sonix SN34F280 | stock file | its stock file, to make its overlay recipe (the flasher is done) |
| Fantech | ATOM HE68 / HE68 Pro | Sonix SN34F280 | stock file | its stock file, to make its overlay recipe (the flasher is done) |
| FuryCube | M35HE, M68HE v2 | Geehy APM32F405 class, Geehy HS USB | usb capture | one USB recording of the maker's updater (BY_UpgradeTool) |
| FuryCube | M30HE (keypad) | WCH CH32V30x class (RISC-V) | chip photo | confirm the WCH part |
| GravaStar | K98 Pro | Geehy APM32F405 class, Geehy HS USB | usb capture | one USB recording of the maker's updater (BY_UpgradeTool) |
| IPI | AURORA65+ / AURORA 75 PRO+ / QBZ65+ / flash68+, Flash75 (Deep Ocean / Thunder V2), QBZ65 / AURORA65 / RAIN65, QBZ75 / Aurora 75 / G75 | Geehy APM32F405 class, Geehy HS USB | usb capture | one USB recording of the maker's updater (BY_UpgradeTool) |
| Keychron | Carbon 60 HE 8K, F4 HE 8K keypad, J2 HE 8K, J8 HE 8K, Q1 HE 8K, Q16 HE 8K, Q19 HE 8K, Q2 HE 8K, Q3 HE 8K, Q5 HE 8K, Q6 HE 8K, V6 Ultra 8K (magnetic + mechanical) | not public (Artery AT32F405 [guess], some TMR) | chip photo | reset-button update-mode ID (2E3C:DF11 would mean Artery) or a stock file |
| Keychron | K2 HE / K4 HE / K10 HE / Q1 / Q3 / Q5 / Q6 HE (newer revisions) | probably ST STM32F401 | stock file | press Ask the keyboard which chip it has; wiring by key finder |
| Keychron | Q11 HE (split) | probably ST STM32F401 | stock file | chip answer + split wiring |
| Keychron | K2 HE Special Editions (Wood / Resin / Concrete) | probably as K2 HE | stock file | USB ID from one user; then as K2 HE |
| Langtu | BOOM68 | Sonix SN34F280 | stock file | its stock file, to make its overlay recipe (the flasher is done) |
| Lemokey | L5 HE 8K | not public | chip photo | update-mode ID or stock file |
| MadLions | FIRE68 (WCH version), FIRE68 Pro (WCH version), FIRE68 Pro V2, FIRE68 Ultra / Ultra V2 (WCH version), FIRE68 Ultra Limited (WCH version), FIRE68 V2, MAD 68 Pro R, MAD68 R (WCH version), NANO68 (WCH version), NANO68 Plus, NANO68 Pro (WCH version), NANO68 Ultra | WCH CH32V30x class (RISC-V) | chip photo | confirm the WCH part (chip photo or WCH ISP answer), then offer Soul CH32V (case open once, stock whole-chip file first) |
| MCHOSE | Ace 60 | Nations N32G43x | hardware check | first run of the research build (emulator only so far) |
| MCHOSE | Ace 68 Air 2, Ace 68 Air III, Ace 68 III, Ace 68 Turbo 8K, Ace 68 V2 III, Ace 75 8K, Mix 87 III | Nations N32H48x [likely] | usb capture | update-mode ID + one M HUB update capture (Soul N32H and writer are built) |
| MCHOSE | Ace 60 Pro, Ace 60 Pro Nordic, Ace 60X, Ace 68, Ace 68 Air II, Ace 68 Pro, Jet 75, Mix 87 (first version), Zero75X | WCH RISC-V (CH32V30x class) | chip photo | confirm the WCH part, then Soul CH32V |
| NuPhy | Air60 HE | Artery AT32F405 (from its stock file) | port | board profile (wiring) + NuPhy route for this PID |
| NuPhy | Field75 HE (V1 / V2), Halo65 HE | WCH CH32V30x class (RISC-V) | chip photo | confirm the WCH part, then Soul CH32V |
| Red Square | Alumix 104 Yotei, Alumix 68 Yotei | Sonix SN34F280 | stock file | its stock file, to make its overlay recipe (the flasher is done) |
| Royal Kludge | RK-C60 / R75 Pro (magnetic) / RK_858, RK68 HE | Geehy APM32F405 class, Geehy HS USB | usb capture | one USB recording of the maker's updater (BY_UpgradeTool) |
| Royal Kludge | C68 HE, C84 HE, C87 HE, C96 HE, C98 HE (8 kHz), M75 HE | SparkLink 1CA2, RISC-V XS105 class [guess] | stock file | one stock file to confirm the RISC-V part, then Soul CH32V |
| Wooting | 60HE (ARM), Two HE (ARM), UwU, UwU RGB | ARM, probably GD32F303 class | stock file | one stock file to confirm chip and layout, then the 60HE+ build |

### D. No route yet (173)

No Soul build fits yet, or nothing is known about the chip. "impossible" means the maker locked it (signed or encrypted updates), it is not one chip, or there is no way back to stock.

| Brand | Models | Chip | What's owed | Next step |
|---|---|---|---|---|
| ABKO | AM61 | not known | chip photo | one stock file or a clear photo of the main chip |
| Acer Predator | Aethon 750 TKL (HE) | not known | chip photo | one stock file or a clear photo of the main chip |
| AJAZZ | AK680 MAX (SparkLink version) | ARM Cortex-M + RT-Thread (XS135) | stock file | one stock file through chipid |
| Akko | MOD007B V3 HE | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| AntGamer | AGK75 (YiChip version) | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Arbiter Studio | ARC 65 HE, Polar 65 HE, Polar 75 Pro | not known | chip photo | one stock file or a clear photo of the main chip |
| ASUS ROG | Falcata (split 75%) | Nordic nRF54H class [likely] | impossible: signed | none [likely] |
| ASUS ROG | Azoth 96 HE | Nordic nRF54H20 | impossible: signed | none [likely] |
| ASUS ROG | Falchion Ace 75 HE, Falchion Ace HFX | not known | chip photo | teardown photo or update file |
| ATK | 60 RX, 68 RX, EDGE 60 HE, EDGE 63 HE, EDGE 75 HE, Hex80, RS6, RS6 / 68 V3, RS6 Air, RS6 Cube (68 V4), RS63 Air, RS7 Turbo, RS7 V2 / RS7 Air | BITYUAN: one 480 MHz class chip + 12-15 helper chips | impossible: multi-chip | none (keys are read by helper chips with their own firmware) |
| ATK | ATK68 / ATK68 L / ATK75 (first version), ATK68 Air | GTECH: two chips | impossible: multi-chip | none |
| ATK | EDGE 60 HE Ultimate, RS6 V2, RS8 Air HE | not known (probably BITYUAN [guess]) | stock file | one stock file through chipid (expect BITYUAN multi-chip) |
| Attack Shark | X86 (Panchip version) | Panchip PAN1086 | port | none practical |
| Attack Shark | K85 (YiChip version), K86 HE (YiChip versions), K86 RGB / K75 RGB / K13, M36 HE [guess], X65 HE (first version), X85 Pro / X85 Max, X86 (YiChip version) | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Attack Shark | X98 Pro / X820 | YiChip or WCH CH584M (model number tells) | stock file | model number (Check which model it is) decides |
| Attack Shark | R86 Ultra, R96 Pro / Ultra, X87 Ultra (ry6609 version) | ry6609 (WCH CH585 [likely]) | port | Soul CH58x with the CH585's high-speed USB (8K) |
| AULA | HERO 68 HE PRO, HERO 68 HE ULTRA | not known (SparkLink 1CA5) | stock file | one stock file through chipid |
| AULA | AG75 | not known (SparkLink V2) | stock file | one stock file through chipid |
| CIDOO | C60 HE | not known | chip photo | one stock file or a clear photo of the main chip |
| Corsair | K70 PRO TKL | ARM Cortex-M, part not known | stock file | fingerprint a plain Corsair image (public) through chipid |
| Corsair | K70 MAX | NXP LPC55 [likely] | port | LPC55 port + check whether the ROM ISP is reachable |
| Corsair | Vanguard Pro 96 | large-RAM ARM Cortex-M [guess STM32H5/AT32F435] | stock file | fingerprint the public image |
| Corsair | MAKR PRO 75, Vanguard 96 | not known | stock file | fingerprint the public image |
| CyberLynx | M68HE | not known | chip photo | one stock file or a clear photo of the main chip |
| Dareu | EK60 HE / COOL 60 (TK599) | ARM Cortex-M, part not known | stock file | fingerprint the .dat image |
| Dareu | A75 HE / EK75 RT / EK75 RT 8K / GT87 TMR / Cool68 Pro | not known | stock file | one stock file through chipid |
| Darmoshark | K7 MAX, KT68 MAX, TOP75 | not known | chip photo | one stock file or a clear photo of the main chip |
| DrunkDeer | A75 Ultra / A75 Master | NXP LPC55S2x | port | an LPC55 port of Soul (ROM ISP is reachable) |
| DrunkDeer | A75, A75 Pro, G60, G65, G75 | not known (RongYuan RY72xx class) | impossible: encrypted | none while updates are AES-encrypted |
| Durgod | K100 HE | not known | chip photo | one stock file or a clear photo of the main chip |
| Endgame Gear | KB65HE / KB65HE 8K | not known | chip photo | teardown photo or update file |
| Epomaker | HE30 / HE30 Pro, HE60 / HE60 Lite, HE65 V2 TMR, HE75 V2, HE75 V2 TMR | not known (RY5088 [guess]) | stock file | model number (Check which model it is) or a stock file |
| Everglide | AE68 Max / SU75 (other 30xx boards) | XS117 or XS125 | stock file | one stock file per board ID (SparkLink server) |
| Everglide | SU75 Ultra / SU75 Pro V2 board | XS125 Gemini: main chip + helper chips | impossible: multi-chip | none |
| EWEADN | ZAP68 SE | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| EWEADN | DEEP68 Pro, DEEP80 Max, DK63 HE, DK68 HE, DK75 HE, DK80 HE, ES68 / ES68 EVO / Lite, Gamma75 HE, X87HE | not known | stock file | one stock file through chipid |
| FL Esports | GP75HE UK, GP87HE / FL750 | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| GamaKay | TK75HE (first 2024 units) | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| GamePower | Nexa HE60 | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Glorious | GMMK 3 HE (65 / 75 / 100) | YiChip YC3121-L + Nordic nRF52820 | port | none practical (YiChip USB has no public documents) |
| Glorious | GMMK 3 Pro HE (65 / 75 / 100) | YiChip YC3121-L + Nordic radio | port | none practical |
| GravaStar | Mercury V75 / V75 Pro | ARM Cortex-M + RT-Thread, part not known | stock file | one stock file through chipid |
| GravaStar | Mercury V75 Lite | RISC-V, part not known | stock file | one stock file (if XS105 = CH32V-like, Soul CH32V) |
| Higround | Basecamp 65HE, Default 65HE | not known | chip photo | one stock file or a clear photo of the main chip |
| HyperX | Origins 2 Pro 65 (magnetic) | not known | chip photo | teardown photo or update file |
| IO | Type 68 / 84 Magnetic | not known | chip photo | one stock file or a clear photo of the main chip |
| IPI | Flash75 Pro (Gemini tri-chip) | XS125 Gemini: main chip + helper chips | impossible: multi-chip | none |
| IQUNIX | EV63, EZ60, EZ63, EZ75, EZ80 | not known | chip photo | one stock file or a clear photo of the main chip |
| IROK | MG75 Pro, MG75 V2 | ARM Cortex-M, part not known | stock file | one stock file through chipid |
| IROK | NA87 Pro / ND63 / MU68 Pro / Mercury68 / Mars68 / Mars75 | not known | stock file | one stock file through chipid |
| Jedel | KL166 | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Keyceo | MK221 | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Keychron | K3 HE (slim) | not known | stock file | USB ID + chip answer (Keychron box) |
| Lamzu | Atlantis Pro (HE keyboard) | not known | chip photo | teardown photo or update file |
| Lemokey | L0 HE (one-handed) | not public | chip photo | update-mode ID or stock file |
| Lofree | Hyzen | not known | chip photo | one stock file or a clear photo of the main chip |
| Logitech G | PRO X TKL RAPID | Nordic nRF52833 + Hall chip per key | impossible: signed | none (signed + encrypted) |
| Logitech G | G515 RAPID TKL | Nordic nRF52833 [likely] | impossible: signed | none |
| Logitech G | PRO X2 RAPID | not known (signed like the RAPID [guess]) | impossible: signed | none [likely] |
| Luminkey | Luminkey65 HE Ultra / Luminkey75 V2 HE / Titan75 HE | not known | stock file | one stock file through chipid |
| Luminkey | Magger68 HE (Plus / Pro / Ultra) | not known (Nations N32H [guess]) | stock file | one stock file through chipid |
| Machenike | K500-M61, K500-M81 | not known | chip photo | one stock file or a clear photo of the main chip |
| MadLions | Titan68 Turbo | ARM Cortex-M, maybe GigaDevice GD32 | stock file | one stock file through chipid |
| MadLions | MAD Smart, MAD60 Light (older updater), MAD68 Light (older updater) | not checked | stock file | read its stock file with Check a firmware file |
| MadLions | MAD68 V2 Dual | not known (GigaDevice USB ID) | stock file | one stock file through chipid |
| MageGee | MK-BOX (YiChip) | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| MCHOSE | Ace 68 GT / Ace 68 Turbo 16K | newer WCH core, two programs [guess CH32H417] | port | a dual-core WCH port |
| MCHOSE | Ace 60 Pro ISO / Ace 75 16K / GOD 60 / Jet 75 III / GT75 | not known | stock file | one M HUB image through chipid |
| Meletrix | BOOG75 / Zoom75 HE, Zoom65 V3 HE | GTECH two-MCU [likely] | impossible: multi-chip | none [likely] |
| Monka | MG75S HE / M1W HE | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Monstargear | GUTS | not known | chip photo | one stock file or a clear photo of the main chip |
| Neo | Neo65 Sonic HE+ | not known | chip photo | one stock file or a clear photo of the main chip |
| NOPPOO | HE board (YiChip) | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| NuPhy | BH65 / WH80 / WINMIX (magnetic) | not known | stock file | one stock file through chipid (LOVECHEN/nuphy-firmware archive) |
| NZXT | Function Elite MiniTKL | not known | chip photo | teardown photo or update file |
| PIIFOX | ER75 / Walker 75 (YiChip) | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Pulsar | PCMK 2 HE TKL | not public (UF2 loader) | stock file | one stock .uf2 (family ID tells the chip; UF2 is usually unsigned) |
| Pwnage | Zenblade 65 / Zenblade 65 V2 | not known | chip photo | one stock file or a clear photo of the main chip |
| Rakka | Edge80 | not known | chip photo | one stock file or a clear photo of the main chip |
| Razer | Huntsman V3 Pro / TKL / Mini (analog optical) | NXP LPC5528 + encrypted key chip | impossible: not Hall | none (analog optical switches, encrypted helper) |
| Razer | Huntsman V3 HE Magnetic 8KHz Mini 65% | not known | chip photo | teardown photo |
| Razer | Huntsman V3 HE Magnetic 8KHz TKL | not known | chip photo | teardown photo (never send Razer commands) |
| Salpido | SHOT209 | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| Shortcut Studio | Bridge75 HE | not known | chip photo | one stock file or a clear photo of the main chip |
| Sikakeyb | Castle HM80 HE, FNP75 HE | not known | chip photo | one stock file or a clear photo of the main chip |
| Sony | INZONE KBD-H75 | not known | chip photo | teardown photo |
| SteelSeries | Apex Pro Gen 3 (full size), Apex Pro Gen 3 TKL, Apex Pro Gen 3 TKL Cyber / Steel, Apex Pro TKL (2023), Apex Pro TKL Gen 3 White | ST STM32 (STM32L4 class [guess]) | stock file | one GG update file through chipid, then a port |
| SteelSeries | Apex Pro Mini / Mini (2024) | ST STM32L412RB (read-out protected) | impossible: no way back | none (stock can't be read back) |
| SteelSeries | Apex Pro Mini Gen 3 | not known | stock file | one GG update file |
| SteelSeries | Apex Pro TKL Wireless (2023 / Gen 3) | radio chip + ST STM32 | impossible: multi-chip | none |
| SteelSeries | Apex Pro (2024) | two ST STM32F103 | impossible: multi-chip | none |
| Thunderobot | VIC68 | not known | chip photo | one stock file or a clear photo of the main chip |
| Turtle Beach | Vulcan II TKL Pro | ARM Cortex-M3 (spec sheet) | stock file | one update file through chipid |
| Varmilo | Minilo75 HE, Muse65 HE, Muse75 HE | not known | chip photo | one stock file or a clear photo of the main chip |
| VARO | VM65 / VM75 / VM87 HE | not known | chip photo | one stock file or a clear photo of the main chip |
| VGN | Lightning 68 / Neon75 Turbo | 512 MHz + 2x 240 MHz chips | impossible: multi-chip | none |
| Waizowl | Lightning 60 HE | not known | chip photo | one stock file or a clear photo of the main chip |
| Weikav | EG75 HE | not known | stock file | one stock file through chipid |
| Wobkey | Rainy 75 HE / RT | not known | chip photo | one stock file or a clear photo of the main chip |
| Womier | M68 HE / M68 HE V2 / WD75 HE | not known (RY5088 [guess]) | stock file | model number (Check which model it is) |
| Wooting | 60HE (AVR, 2022), Two HE (AVR), Two Lekker | Atmel ATxmega128A4U (8-bit) | impossible: 8-bit chip | none |
| Wooting | 60HE v2, 80HE+ | not published | impossible: signed | none (signed updates) |
| Yunzii | RT68, RT75, RT80 | YiChip YC3121 / YC3123 | port | none practical (no public YiChip USB documents) |
| ZENAIM | ZENAIM Keyboard | not known | chip photo | one stock file or a clear photo of the main chip |
<!-- /coverage:tables -->

## Sources

- The program's own data: `app/devices.mjs` (catalogue), `app/casefree.mjs` (MadLions
  Artery list), `app/ry_models.mjs` and `app/ry_platforms.mjs` (RongYuan catalogs, from
  dot-agi/ry5088-flasher, MIT, and HallJoy), `app/keychron_models.mjs`, `app/wooting.mjs`,
  `app/nuphy.mjs`, `app/sonix.mjs` / `routes_sonix.mjs`, `app/w669.mjs`, `app/nations.mjs`,
  `app/mchose.mjs`, `app/sparklink.mjs`, `app/routes_identified.mjs`, `app/routes_oddchips.mjs`,
  `app/routes_stockcfg.mjs`.
- Earlier research: `research/any-keyboard-2026-12-16/`, `any-keyboard-r2/` (other-brands.md,
  attackshark-rongyuan.md, bytech-w669.md, steelseries-pulsar-razer.md), `any-keyboard-r3/`,
  `any-keyboard-r4/`.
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
  Each CSV row names its own source.

Not Hall effect, so left out: Ducky One X and Rapoo's magnetic line (inductive), Realforce GX1
(capacitive), Razer Huntsman V3 Pro (analog optical; kept in the list as D so nobody tries).
