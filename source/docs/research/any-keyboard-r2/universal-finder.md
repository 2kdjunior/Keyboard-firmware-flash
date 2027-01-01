# A universal key finder: learning any Hall-effect keyboard's sensor wiring

Research agent, round 2, 2026-12-16. Topic: one key finder for every Soul chip port, so
that Soul can run on a keyboard without anyone knowing in advance how its sensors are wired.

What this is based on:
- Soul AT32's finder (`fw/src/soul_at32.c`, `app/at32finder.mjs`, `docs/AT32-KEY-FINDER.md`).
- Round 1 notes (`universal-route.md` §1 and §5, `keychron.md`, `nuphy-drunkdeer-others.md`,
  `wooting.md`).
- The round 1 port branches (`/tmp/port401` stm32f401xx, `/tmp/wt3/fw-nuphy`
  `spi_adc_scan.c`, `/tmp/wt3/fw-wooting` `keyboards/wooting-80he`).
- Freshly cloned sources:
  - openwoot `docs/hardware.md`
  - open-air75he
  - dot-agi/ry5088-flasher `docs/hardware.md`
  - HallJoy
  - libhmk upstream `keyboards/*/keyboard.json`
  - Leiifa60-HE `research/firmware` (MAD60 HE V2 static analysis)

Nothing ran on a keyboard. Two stock images were run **in an emulator** (see §3). The C
prototype is host-tested only.

Marks: **[guess]** = my inference. **[check]** = must be measured on a real chip before
anyone relies on it.

**Prototype commit:** `e512f2d` on branch `b3-finder` (worktree `/tmp/wt3/finder`). It
passes 871 checks on 8 pretend front ends, with 0 failures. ASan/UBSan are clean.

---

## 0. Short answer

1. **Gaming HE boards use only a few sensor front ends.** All of them can be described as
   **up to 3 nested "select stages" + hold pins + a source**:
   - **Stages**, each one of:
     - **binary** multiplexer address
     - **one-hot** lines
     - **shift chain**
     - **counter**, with or without a reset
   - **Source**: the chip's own ADC channels, or an external SPI ADC.

   Soul AT32's block covers binary + counter and refuses the rest. The new format
   (`SOULWIRE`, 703 bytes, §4.1) covers every topology found in this survey and in round 1.
2. **All of them can be learnt from the board alone with the weak pulls.** The prototype
   finder learns each of these with no key pressed and no pin ever driven against
   something else:
   - RongYuan counter + mux
   - MadLions V2 mux
   - Keychron 74HC164 chain
   - MadLions V1 one-hot columns
   - Wooting 80HE (6 muxes with enables)
   - bank-select muxes
   - a counter with **no** reset pin (phase locked from the keys' rest readings)
   - NuPhy Air75 HE style **two SPI ADCs behind 8:1 muxes**. Chip select, both data-out
     pins, both clock/data-in pairs and the mux lines are all found.

   After that, the existing "press each key" step maps the keys.
3. **The stock firmware can usually tell us the wiring first, without a disassembler.**
   - I ran stock images in the Unicorn emulator with a pretend peripheral bus that logs
     GPIO/ADC/SPI writes (`tools/stock_trace.py`).
   - On the **MadLions V1 (MAD68 HE Limited)** image this gave every column pin and row
     pin in the right order, plus the ADC sequence. It matches the existing pattern reader
     `app/boardread.mjs` exactly.
   - On the **NuPhy Air60 HE** image (wiring unknown until now) it shows:
     - PC0/PC1/PC2 as low outputs (mux select [guess])
     - SPI1 on PA5-PA7 (one SPI ADC [inference])
     - I2C2 LEDs on PF6/PF7
   - This works for vendor SDK images too, where table pattern search fails.
4. **Plan:**
   - One wiring format for every chip port.
   - One C finder core that runs inside Soul (one command) or as a RAM applet over SWD
     before anything is erased.
   - The stock-trace as a hint and cross-check.
   - A shared **board library** keyed by USB ID + stock firmware hash, so each model needs
     the finder only once.

---

## 1. Survey: Hall front ends in gaming HE keyboards

### 1.1 Boards and their front ends

| Board / family | MCU | Sensors reach the ADC through | Inputs | Notes | Source |
|---|---|---|---|---|---|
| RongYuan RY5088 60% reference (Attack Shark, MonsGeek FUN60, many) | AT32F405 | **counter** (CD4017-style, two cascaded for 14 columns; clock PA5, reset/gate PA4, strobe/OE PA6) × **8:1 mux** PC6-8 | 1 (PA2) | mux ch 7 = an auxiliary sensor (slider), not a key; pressed reads lower | ry5088-flasher `docs/hardware.md` §3 |
| RongYuan 75% (MonsGeek M1 V5) | AT32F405 | **8:1 mux** + **15 direct ADC channels** by DMA, no counter | 15 | | ry5088-flasher hardware.md "Analog front-end topology" |
| Epomaker HE75 V2 TMR | RY5088 | RY2608 8-ch muxes | ? | GK8640G / GK8642GW sensors | hwbusters (round 1) |
| MadLions V2 (MAD68/60 HE V2), libhmk he60-v2 / m256-whe | AT32F405 | **8:1 mux** (NMUX1308PW on MAD60 V2), select PC1-3 / PB3-5 / PC0-2 | 9 | MAD60 V2 stock also converts 3 rail-monitor channels; timer-triggered DMA | libhmk `keyboard.json`, Leiifa `binary-analysis.md` |
| libhmk he16 / he60 | AT32F405 / STM32F446 | 8:1 mux, select **PC13 PC14 PC15** | 2 / 9 | **uses the LSE crystal pins as GPIO**: Soul AT32's "never touch PC14/15" rule would block these boards | libhmk `keyboards/he16`, `he60` |
| MadLions V1 (MAD68 HE, ATK68 etc.) | APM32F405 | **one-hot column lines**: 15 GPIOs, set high at start (idle high = off [inference from the trace]) | 5 rows (PA3 PA2 PA1 PA0 PA7) | stock ADC sequence also has ch17 (Vref) and ch9 (PB1, a monitor) | `app/boardread.mjs`; stock trace §3 |
| Keychron Q/K/V/P HE (all 35 variants in source) | STM32F401 | **74HC164 chain** DS PB3, CP PB5, MR PD2 (active low); **sensor power** PC13 | 5-6 rows, one ADC each | 40 µs settle per column; pressed reads lower (~3000 → ~2100) | Keychron QMK, `keychron.md` |
| Keychron Q HE 8K (TMR) | AT32F405 [guess] | unknown | | | round 1 |
| Wooting 80HE | GD32F425 | **6 × 16:1 mux**, shared address PA8-11, **one enable per mux** (active low), **one input per mux** | 6 | **bipolar** sensors at 2048; LED I2C traffic disturbs samples 20-40 counts | openwoot `docs/hardware.md` |
| Wooting 60HE+ | GD32F4 | 4 × 16:1, address PB0 PB1 PB10 PB11, enables PB8 PB9 **PC13 PC14** | 4 + a reference input on ADC1 | reference converted with each sample (ratiometric) | openwoot (from the stock image) |
| Wooting AVR boards (Two HE, 60HE v1) | AVR | TI HC4067 16:1 | | not an ARM target | TechPowerUp (round 1) |
| NuPhy Air75 HE | AT32F405 | **2 × SPI ADC** (ADS795x-type, 16 ch) behind **8:1 muxes** (select PA0 PA1 PA3), shared CS PC4 | 2 × 16 | PA2 held low, PA11/12 held high (purpose unknown) | open-air75he `sensors.rs` |
| NuPhy Air60 HE | AT32F405 [strong inference] | from the stock trace: outputs PC0 PC1 PC2 (low), PA11 PA12 (high); SPI1 on PA5-7; PC4 alternate function | 1 SPI ADC [inference] | needs the finder or a probe to confirm | §3 (new) |
| DrunkDeer A75 Ultra / Master | NXP LPC55xx | external ADC over SPI [inference, round 1] | ? | | round 1 |
| MadLions MAD68 R / Titan68 / others | unknown | unknown | | | round 1 |

### 1.2 Parts

| Role | Parts seen or likely | What the finder sees |
|---|---|---|
| Analog mux 8:1 | CD4051B / 74HC4051 ([guess] generic), Nexperia **NMUX1308**, TI TMUX1208/1308 [guess], RongYuan **RY2608** | 3 address inputs: floating MCU pins whose level changes the live readings |
| Analog mux 16:1 | **74HC4067** (TI HC4067 on Wooting AVR), unknown part on 80HE | 4 address inputs + an active-low **enable**. A disabled output is Hi-Z: the input goes "dead" |
| Column counter | **CD4017** (clock, reset active high, clock-inhibit active high), cascaded pairs | clock = every pulse moves things; reset = back to the same place |
| Shift register | **74HC164** (DS, CP, MR active low); 74HC595 (plus RCLK latch) [guess: no HE board seen with it] | MR idling low hides the whole chain → needs the idle-high pass |
| External ADC | **ADS7953-type** 12-bit 16-ch SPI, manual mode, 2-frame latency (NuPhy); ADS8688 not seen [guess: ±10 V parts make no sense at 3.3 V] | CS held low makes MISO driven; the ADC answers its own channel number in bits 15..12 |
| Hall sensor, linear | SS49E / OH49E / AH49E class (unipolar offset, ~0.5-0.7 VCC rest) [general]; TI DRV5055/5056 ratiometric [general]; Gateron/Kailh in-house; GK8640G/GK8642GW | a driven line between the rails; rest offsets differ by tens of counts from sensor to sensor (the "fingerprint") |
| Bipolar (Wooting) | unknown part | rest ≈ mid-scale (2048); pressing moves it **either way** depending on the magnet → value = \|reading − 2048\| |
| TMR | Keychron 8K / newer K-HE [web], Epomaker TMR, RY "TMR" dev_ids | same analog interface as Hall [guess]; higher signal |
| Digital sensors (TMAG5273, I2C) | not seen in any gaming board here | would need a new source kind |

### 1.3 What the round-1 picture adds up to

- Every topology is **select stages around an analog line**.
  - Muxes, enables, one-hot columns, shift chains and counters only decide *which* sensor
    drives *which* ADC line. The keys are then told apart by pressing them.
- **Only stage 0 ever needs stepping** (counter, shift chain). The inner stages are
  combinational (address, one-hot, enable).
- **Holds** (pins kept at a fixed level) are part of the wiring:
  - sensor power (Keychron PC13)
  - per-input mux enables (Wooting)
  - the LED driver's shutdown pin (Keychron PB7, Wooting PB8)
  - the radio module's reset (Keychron PC4)
- **The forbidden-pin list must be per chip and per board**, not per family:
  - the LSE pins carry mux selects on libhmk he16/he60 and an enable on Wooting 60HE+;
  - PA11/PA12 are GPIO on HS-PHY boards (MadLions V1 columns, NuPhy holds);
  - the 80HE's ULPI pins are forbidden.
  - Rule: the chip descriptor lists what is always forbidden (SWD, the USB pins *in use*).
    "Crystal pins" are only forbidden while that oscillator is on. Probing an LSE pin with
    LSEON clear is a weak pull on a high-impedance crystal: harmless [check: on AT32/STM32
    LSEON survives a system reset in the backup domain; read BDCR/CRM_BPDC first].

---

## 2. Probing safely, per topology

### 2.1 Rules (kept by the finder code, not by the app)

The Soul AT32 rules, all still enforced in the prototype:
- forbidden pins are never touched;
- discovery uses **weak pulls only**;
- a pin is driven push-pull only right after it followed both pulls, and the proof is
  repeated at every power-up;
- an input pin is never driven.

New rules this design adds:

1. **Watched inputs that something drives also get the weak pull during discovery.**
   - Without it, a mux input that is let go (enable off, column off) keeps reading the
     charge left on the pin and looks "live". The 80HE and bank boards were misread in the
     first prototype run for exactly this reason.
   - A 40 kΩ pull on a driven sensor line is harmless and shifts the reading a little,
     the same way at every site.
   - **Liveness = the reading is off the rails.** In the final weak walk it is also
     "pull-up and pull-down readings within 200 counts".
   - [check] that the AT32/STM32/GD32 ADC samples a pin configured as **input with a pull**
     (not analog mode). The pad-to-ADC path bypasses the Schmitt trigger on the F4 family
     [guess from the GPIO block diagrams].
2. **Only floating pins are moved; the observed side is read only.**
   - Pins with a board pull-up (I2C SCL/SDA, many enables with resistors) do not follow
     a 40 kΩ pull, so they are never candidates.
   - This is why I2C traffic to an EEPROM (Keychron's calibration 24Cxx) cannot be
     produced by accident.
3. **SPI discovery only ever sends ADS795x manual-mode frames** (`0x18xx`). A SPI NOR flash
   that sits behind a candidate chip select sees opcode `0x18` (or `0x00`/`0xFF` from a
   wrong pin pair):
   - never `0x06` WRITE ENABLE, so no program or erase is possible.
   - Data-in only changes while the clock is low, so the bit-bang never makes an I2C
     START/STOP either.
4. **Quarantine** [design, not in the prototype]:
   - Before moving a pin, the firmware writes the pin number to a `.noinit` word.
   - If the chip resets during the test (a power latch, a brown-out from LEDs switching
     on), the next start marks that pin "do not touch" and reports it.
5. **Known side effects of weak pulls**, all low-risk:
   - LEDs turn on (LED driver shutdown released)
   - a radio module leaves reset
   - a charger enable toggles
   - a buzzer clicks

   Run the finder in **Cable** mode, so the board is powered from USB.

### 2.2 Per-topology recipe (what the prototype does)

| Topology | Signature (weak pulls, no key pressed) | Learnt as | Pitfalls |
|---|---|---|---|
| Direct ADC inputs | input driven, between the rails | inputs only | an input that never changes across selects (a supply monitor, MAD V1 PB1) is dropped |
| Binary mux address | held: live inputs change level, nothing gates; released: back | BINARY stage (≤ 6 bits; any bit order works, the keys are pressed later) | a pin that disturbs every input a little (LED enable, supply load) looks like an address bit → §4.2 "fake bit" check |
| Per-input mux enable (Wooting) | idle-low pass: moving it kills **one** input | HOLD at the live level | with all address lines high (ch 15 not wired on 80HE) the idle-high pass sees nothing; the idle-low pass wins |
| Sensor power (Keychron PC13) | moving it kills **all** inputs (or brings them alive) | HOLD | invisible until the chain selects something → found in the idle-high pass |
| One-hot columns (MadLions V1) | several pins that each bring the **same** inputs to life | ONE_HOT stage (active level from the pass) | in the idle-low pass all 15 columns are on at once and each one changes the average by less than the noise → that pass is empty; idle-high wins |
| Bank select (muxes sharing one input) | several enables gating the same input; address lines only show while one enable is held on | ONE_HOT stage + BINARY stage | needs the refinement round (hold the first gate on, try the quiet pins again) |
| CD4017 counter + reset | clock: every pulse changes things; reset: from anywhere, back to the same snapshot | COUNTER (states = period) | cascaded counters, clock-inhibit, strobe/OE pin (RY PA6) [check on a real RY board] |
| Counter **without** reset | clock only | COUNTER + SYNC: at power-up walk one period and pick the phase whose readings match the keys' stored rest values best (needs a clear winner: best × 3 < second) | sensors whose rest values drift with temperature by more than their spread [check]; boards whose every step looks alike would refuse |
| 74HC164 chain (Keychron) | idle-high pass: clock, reset (MR), and a "quiet" pin that changes what the clock shifts in = data | SHIFT: restart = MR pulse + one active bit; length = last live position | MR held low in the idle-low pass hides everything; no MR → flush with zeros (`flush`) |
| 74HC595 | as 164 + a latch pin | SHIFT + latch | latch discovery not in the prototype [design] |
| SPI ADC (NuPhy) | no live internal ADC input. A pin that, held low, makes another pin driven = CS → MISO. Then the pin pair that makes the ADC answer its own channel (two different channels, 2-frame latency) = SCK, MOSI. Then the normal passes on the SPI channels | source SPI_ADS795X + stages | 44 s of weak-pull bit-banging over 50 floating pins in the pretend chip. Restricting SCK/MOSI candidates to the chip's SPI alternate-function pins cuts this to well under a second |

---

## 3. What the stock firmware can tell us

### 3.1 Three ways, cheapest first

1. **Table pattern search (no execution).** Works when the firmware keeps the wiring as
   data.
   - ChibiOS/QMK images: `ioline_t` runs (GPIO port base | pin) and the
     `ADCConversionGroup` SQR words. This is what `app/boardread.mjs` already does for
     MadLions V1.
   - It also fits Keychron (QMK), MadLions V2 "DuckBread" (QMK + ChibiOS + Vial, per
     Leiifa's analysis) and most Vial boards [guess for the latter].
   - It fails on vendor-SDK images, where pins are immediates fed to `gpio_init()` calls:
     RongYuan, NuPhy, Geehy/Bytech, GigaDevice-based Wooting.
2. **Peripheral-trace emulation (no disassembler, no per-firmware patterns). New, and
   tested here.**
   - Load the image, run its reset handler in a Cortex-M emulator, and give it a
     pretend bus:
     - registers read back what was written;
     - RCC/CRM clocks report ready;
     - the DWT cycle counter runs;
     - a register polled 3× at the same PC flips its bits (ends wait loops whatever the
       flag's sense).
   - Log every write to GPIO `MODE/PULL/BSRR/CLR`, ADC and SPI registers. Then call each
     interrupt handler once as if it fired.
   - Read off which pins become analog (sensor inputs), which become outputs and **in
     what order** (select lines, columns), the ADC sequence, and which SPI blocks and
     pins (AF) are set up.
   - The tool is `tools/stock_trace.py` (Python, Unicorn 2.1.0), ~220 lines.
3. **Disassembly / static reverse engineering by hand.** openwoot did this for the 60HE+
   and Leiifa did it for MAD60 V2. Too costly per board, and not something an end user can
   do.

### 3.2 Results of the trace (this session)

| Image | Base | What came out | Check |
|---|---|---|---|
| MadLions MAD68 HE Limited (105C) stock v1.01 (`/home/claude/stock/app_0x08020000.bin`, APM32F405, ChibiOS) | 0x08020000 | analog in order A3 A2 A1 A0 A7 B1; outputs (set high) in order A8 A9 A10 A11 A12 A15 C10 C11 C12 D2 B3 B4 B5 B6 B7; ADC1 sequence [17, 9, 3, 2, 1, 0, 7] | **identical** to `boardread.mjs` (cols A8…B7, rows A3 A2 A1 A0 A7); also reveals the Vref (17) and PB1 (9) channels |
| NuPhy Air60 HE v120 (`Air60HE_APP_V120_…bin`, AT32F405-class) | 0x08005000 | outputs PC0 PC1 PC2 (cleared low), PA12 PA11 (set high); SPI1 enabled, PA5 PA6 PA7 alternate function with pulls; PC4 alternate function; PF6/PF7 alternate function (I2C2, LEDs as on Air75) | unknown wiring until now. Read: **one SPI ADC on SPI1 + 8:1 mux select PC0-PC2** [inference]; PC4's role unclear (Air75 drives its CS as GPIO) [check] |

Limits seen:
- The V1 image stops in a loop waiting for USB "configured" (state 4). The Air60 image
  stops in a hot loop before its scan. So the trace gives the **set-up**, not the scan
  sequence.
- That is enough for wiring hints. Getting the scan order would need interrupts and
  ChibiOS threads emulated properly, or a USB-configured state forced, which is more work.

### 3.3 How to use it in the product

- The trace does **not** replace the finder. It feeds it:
  - **Candidate list.** Only pins the stock image sets as outputs are moved. That is fewer
    pins touched, faster, and nothing unexpected woken up.
  - **Topology hint.**
    - SPI block enabled + no analog pins → try the SPI source first.
    - 3-4 outputs + few analog inputs → mux.
    - Many outputs set high + 5-6 analog → one-hot columns.
  - **Cross-check** after the finder: every select pin it found should be a stock output,
    and every input a stock analog pin. A mismatch is shown to the user before anything is
    committed.
- Where it runs:
  - **Option A, preferred.** A small Thumb-2 interpreter in JS inside Soul HE. Init code
    uses a modest instruction subset; VFP instructions can be treated as no-ops for this
    purpose [guess].
    - Estimate: 2-3k lines, 1-2 weeks.
    - License-clean, our own GPL-3.0-or-later code.
  - **Option B.** Unicorn as a separate helper process.
    - Unicorn is GPL-2 [check: whether "or later"].
    - Linking it into the GPL-3.0-or-later Electron app needs a licence check. A separate
      executable is mere aggregation [guess, ask].
- It needs a stock image:
  - from the maker's updater (MadLions, NuPhy, Wooting, DrunkDeer Ultra);
  - from a full-chip backup over ROM DFU / SWD (AT32, Keychron, GD32);
  - not available for encrypted updaters (RongYuan `.enc`, DrunkDeer classic). Those rely
    on the finder alone.

---

## 4. The plan

### 4.1 One wiring format for every chip port: `SOULWIRE` v1

`fw/include/soul_wiring.h` (prototype). One 2 KB flash page per board, chip-neutral:

```
magic "SOULWIRE", size, version, chip (family id), nstages, nhold, value_mode, nkeys,
center (FOLD), travel,
stage[3]: kind (BINARY | ONE_HOT | SHIFT | COUNTER), flags (ACTIVE_LOW, CLOCK_FALLING,
          RESET_LOW, SYNC), states, npins, settle_us, skip (shift start index, Keychron
          SHIFTER_START_INDEX), flush (shift without reset: zeros / counter: period),
          clock, data, reset, latch, pins[16]
hold_pin[8], hold_level (bits)
src: kind (ADC | SPI_ADS795X), ninputs (≤ 32), sample, ref_ch (Wooting 60HE+ reference),
     ch[32] (ADC channel, or bus << 4 | channel), spi[2][sck, mosi, miso], spi_cs
key_site[128]  (mixed radix: stage states outer → inner, then input)
key_rest[128]  (rest readings: phase sync for counters without reset, calibration hints)
name[32], check (FNV-1a)
= 703 bytes
```

Rules enforced by `sw_validate`:
- stepping stages only at stage 0;
- binary ≤ 6 bits;
- a counter without reset must have SYNC;
- no pin used twice;
- no input pin driven;
- every pin usable on this chip;
- ≤ 2048 sites.

Value modes:
- **RAW**: higher when pressed (MadLions V2)
- **INVERT**: lower when pressed (RongYuan, Keychron)
- **FOLD**: |raw − center| (Wooting bipolar)

The finder sets the mode from the key presses: all lower → INVERT, mixed directions → FOLD.

Relation to what exists:
- `SOULAT32` (sa_scan_t) maps 1:1 into SOULWIRE (counter stage + binary/one-hot stage +
  inputs). Soul AT32 firmware can read both; the app converts old blocks.
- Keymaps, key positions and names stay in the board/settings block; SOULWIRE is only
  "where each key's reading comes from".
- **Chip descriptor** (`app/chips/<family>.json`, as round 1 §5 proposed) supplies:
  - pin count and ports
  - the channel → pin map (`sw_hw_adc_pin`)
  - always-forbidden pins
  - SPI alternate-function pins (to narrow the SPI search)
  - flash page for the block
- **One small C file per register style** provides `sw_hw_*`:
  - F4 style: AT32F405, STM32F401/F405, APM32F405, GD32F4 (GD32 ADC registers differ)
  - F1 style
  - NuMicro
  - LPC55, later

JSON mirror for the app and for sharing:

```json
{ "soulwire": 1, "chip": "stm32f401", "name": "Keychron Q1 HE",
  "usb": { "vid": "0x3434", "pid": "0x0B10" }, "stockSha256": "…",
  "stages": [ { "kind": "shift", "clock": "PB5", "data": "PB3", "reset": "PD2",
                "resetLow": true, "states": 15, "settleUs": 40 } ],
  "hold": [ { "pin": "PC13", "level": 1 } ],
  "source": { "kind": "adc", "inputs": [10, 11, 12, 13, 0, 1] },
  "value": "invert",
  "keys": [ { "site": 0, "code": "KC_ESC", "pos": [0, 4, 0] } ],
  "evidence": { "finder": "2026-12-16", "stockTrace": true } }
```

### 4.2 The finder state machine

Implemented in `fw/src/soul_finder.c` up to and including discovery. Key mapping, timing
and commit follow Soul AT32.

```
PROBE        every usable pin, weak pull-up then pull-down, twice
             -> floating (candidates) / driven (never moved)
WATCH        every usable ADC pin is watched (read only)
PASS(idle)   for idle in {low, high}:
  APPLY        all candidates at idle; driven watched inputs get the same weak pull
  NOISE        two snapshots -> threshold = max(12, 3 x noise)
  ROUND x3     try every untried/quiet candidate: S0, move, S1, back, S2
                 quiet   : nothing changes
                 level   : changes while held -> on/off/chg masks per input
                 clock   : leaves a change, and another pulse changes again
                 persist : leaves a change once (a reset, or a toggle)
               gates by input mask: 1 pin -> HOLD (at the live level);
                 >= 2 pins on the same inputs -> ONE_HOT (hold the first on)
               chg-only level pins -> BINARY address bits (<= 6)
               then try the quiet ones again in the new context
  STEPPER      clock found -> reset (back to the same place from anywhere)
               -> data (changes what the clock shifts in; active level = the one
               that brings an empty chain to life) -> SHIFT, else COUNTER
               -> length / period from 66 steps (no reset -> SYNC)
  MEASURE      build the plan, walk every site with the weak pulls; drop inputs
               never live or the same at every select state; count live sites
CHOOSE       the pass with the most live sites
SPI          only if no internal input was ever live: CS->MISO pairs, then
             SCK/MOSI by protocol, then PASS again with SPI channels as inputs
-- (as Soul AT32 from here) --
KEYS         baseline, then per key: the one site that moves >= 250, held, let go.
             "Fake bit" check: a key that moves two sites equally means a select
             line is not one; drop that line and go back to MEASURE [design]
TIMING       push-pull after the pin proof: fastest settle (5..80 us) that reads
             like the weak reference, per stage
COMMIT       key_rest from the baseline, value mode from the press directions,
             seal, firmware validates + proves pins + writes + verifies
POWER-UP     proof of every control pin; SYNC counters lock their phase
```

Measured on the pretend chips:
- **Pin time:** 26-136 ms for internal-ADC boards; 44 s for the SPI board, which is
  mostly the SCK/MOSI pair search.
- **Snapshots:** 700-2000, each 16 channels × 8 samples.
- **In-firmware estimate:** ~0.2-0.5 s of ADC time [guess, 1-2 µs per conversion].
- **Driven from the PC over HID:** one snapshot per round trip (~2-4 ms) → 3-8 s.

### 4.3 Where the finder runs

1. **Inside Soul (every chip port).**
   - The C core is compiled into each port and started by one raw-HID command
     ("FIND", 0xD6 [proposal]).
   - It streams progress and returns the plan. Then the existing JS flow does key presses,
     timing and commit (`at32finder.mjs` → `finder.mjs` with the chip descriptor).
   - Faster and simpler than the current JS-side classification (one round trip per
     snapshot).
   - The JS classifier can stay as a fallback for Soul AT32 1.x firmware.
2. **As a RAM applet over SWD, before anything is erased** (the probe route, round 1 §5-6).
   - The same C file with an `sw_hw_*` that pokes registers directly. It is loaded into
     SRAM while the stock firmware is halted. Results go to a RAM mailbox the probe reads.
   - The user learns whether the board is supported **before** the stock firmware is
     touched, and Soul is built with the right block on the first flash.
3. **Over ROM DFU as a RAM applet**: [guess].
   - Some ROM bootloaders can write and "Go" to SRAM (ST AN3156 documents a RAM
     address range for some parts).
   - Needs checking per chip. The AT32 ROM DFU does not obviously allow it [check].

### 4.4 App UI (Soul HE)

1. **"Learn this keyboard"** (after save-the-chip and install, or in the probe route before
   it). Start with a board library lookup by USB VID:PID + stock hash:
   - If it matches: "This model is known (Keychron Q1 HE, learnt by 3 owners). Check it:
     press W, A, S, D." Four presses verify the block; done.
2. **Hands off (about 10 s).** A checklist:
   - Pins: 43 floating, 21 driven.
   - Sensors: 6 inputs.
   - How they are reached, shown as a little diagram, e.g. "Shift chain, 15 steps →
     6 inputs" or "Counter 16 steps → 8:1 mux → 1 input".
   - If a stock trace exists, a tick when it agrees, and a yellow note when it does not.
3. **Press each key** (existing flow, layout picker). Adds:
   - a live **site heat map** (stage 0 × inner × input grid) so the user sees something
     move;
   - "this key moved two places" → automatic retry without the suspect line.
4. **Check:** Esc, W, A, S, D after the timing tune. Then save.
5. **Share:** "Add this wiring to the Soul board library?" Exports the JSON (§4.1), no
   personal data.
6. **Refusals in plain words**, each with what was found:
   - "an SPI device answered, but not like a known ADC"
   - "7 lines act like address lines; at most 6 are supported"
   - "the counter has no reset and its steps look alike; cannot lock on"

### 4.5 Order of work

| Step | What | Effort [guess] |
|---|---|---|
| 1 | Move the prototype into Soul AT32 behind a FIND command; keep SOULAT32 blocks readable; JS `finder.mjs` with chip descriptors | 1 week |
| 2 | Port `sw_hw_*` to stm32f401 (Keychron branch) and gd32f4 (Wooting branch); the walker replaces their fixed scans when a SOULWIRE block is present | 1 week |
| 3 | Hardware SPI (not bit-bang) for the SPI source on AT32 (reuse `spi_adc_scan.c`), then NuPhy Air60 HE via finder | 1 week + a board |
| 4 | Stock trace in JS (own Thumb interpreter) feeding candidates + cross-check; board library format and share | 2 weeks |
| 5 | SWD applet build of the finder (needs the probe route) | 1 week after the probe route exists |

---

## 5. The prototype (commit `e512f2d`, branch `b3-finder`)

| File | Lines | What |
|---|---|---|
| `fw/include/soul_wiring.h` | 227 | format, HAL (`sw_hw_*`), API |
| `fw/src/soul_wiring.c` | ~510 | validate, sites, pin proof, walker (all four stage kinds, holds, ADC + bit-banged ADS795x source), phase sync, value modes |
| `fw/src/soul_finder.c` | ~730 | discovery (§4.2) incl. SPI ADC discovery |
| `fw/tests/finder/fake.c`, `fake.h`, `finder_test.c`, `run.sh` | ~750 | 8 pretend front ends + checks |
| `tools/stock_trace.py` | ~220 | stock image peripheral trace (§3) |

Run with `sh fw/tests/finder/run.sh`, which prints the plan per board.

Every board must:
- be found with the expected stage kinds, holds and inputs;
- have no contention and no forbidden pin, while finding or scanning;
- pass the push-pull pin proof;
- have **every physical key move exactly one site, a different one per key**;
- produce a sealed block that validates;
- read every key after 3 power cycles, where SYNC boards come up at random phases.

| Board | Found | Keys |
|---|---|---|
| ry (RongYuan counter + 4051) | counter clock PA5 reset PA4, period 16 × binary PC6-8 × PA2 | 112/112 |
| v2 (MadLions V2) | binary PC1-3 × 9 inputs | 72/72 |
| keychron (74HC164) | shift clock PB5 data PB3 reset PD2 (active low), 15 steps; hold PC13=1; 6 inputs | 90/90 |
| v1 (one-hot columns) | one-hot (active low) × 15 columns; 5 inputs; PB1 monitor dropped | 75/75 |
| woot80 (6 muxes + enables) | binary PA8-11; holds PB14 PB15 PC6-9 = 0; 6 inputs; FOLD | 90/90 |
| bank (4 muxes on one input) | one-hot PB0-3 (active low) × binary PC6-9 × PA0 | 64/64 |
| noreset (counter, no reset pin) | counter clock PA5, period 16, SYNC × binary PC6-8 | 112/112, phase locked 3/3 |
| nuphy (2 SPI ADCs + 8:1 mux) | SPI CS PC4; bus 0 PA5/PA7/PA6, bus 1 PB3/PB5/PB4; binary PA0 PA1 PA3; 12 inputs | 96/96 |

Pretend-chip simplifications. These are the things a real board can break:
- instant edges;
- ideal driven lines;
- noise of ±2 counts;
- no LED or supply disturbance;
- floating pins read 0;
- the ADC reads a pin in pull mode;
- one 74HC164 with all 16 outputs;
- no clock-inhibit or OE pins on the counter;
- no cascaded counters.

Not done in the prototype:
- 595 latch discovery
- the fake-bit retry
- per-stage timing tune
- the quarantine word
- hardware SPI
- the FIND command itself
- the chip descriptor files

---

## 6. Open questions and risks

- **[check] ADC readings with a pull enabled** on AT32F405/STM32F401/GD32F4. If the ADC
  does not sample in input mode, liveness needs another trick: switch to analog, read,
  switch to pull, read the digital level.
- **[check] Real noise and LED disturbance.** openwoot measured 20-40 counts while LED
  frames are written. The finder must keep the LED driver shut down (a candidate pin) or
  silent. A disturbing pin would show up as a false address bit; the fake-bit check at key
  time catches it.
- **[check] RongYuan's PA6 "strobe/OE"** and the two cascaded counters. The finder may
  find a period of 20 (2 × 10) with dead steps, which is fine. It may also see PA6 as a
  gate, which makes it a hold [guess].
- **Settle times differ per stage.** Keychron needs 40 µs per column (sensor power-up);
  muxes need 2-4 µs. The format has a per-stage settle; the timing tune must tune them
  separately.
- **Binary trees deeper than 6 bits** (a 16:1 behind an 8:1 = 7 bits) need
  `SW_MAX_BINARY` 7-8, or two binary stages. None seen yet.
- **SPI ADCs other than ADS795x** (different command format, different latency) would need
  one probe recipe each. The protocol check (the ADC answers its own channel number) is
  ADS795x-specific.
- **RISC-V / 8051 boards** (NuPhy Halo/Field, YC3121, Arbiter) are out of reach whatever
  the finder can do (no Soul port).
- **Licensing.** The prototype code is our own (GPL-3.0-or-later). The facts used in the pretend
  boards come from openwoot (MIT), open-air75he (GPL-3), Keychron QMK (GPL-2+) and
  ry5088-flasher; only facts, no code. Unicorn is used only by the research tool.

---

## Sources

- Soul: `docs/AT32-KEY-FINDER.md`, `fw/include/soul_at32.h`, `fw/src/soul_at32.c`,
  `app/at32finder.mjs`, `app/boardread.mjs`, `fw/keyboards/soul-at32/tests/*`
- Round 1: `research/any-keyboard/universal-route.md` (§1.2-1.4, §5),
  `keychron.md`, `nuphy-drunkdeer-others.md`, `wooting.md`; branches `port-f401`,
  `b3-fw-nuphy` (`spi_adc_scan.c`), `b3-fw-wooting` (`keyboards/wooting-80he/config.h`)
- openwoot: https://github.com/Mewski/openwoot, `docs/hardware.md` "Sensor scan", "Lessons
  from the Wooting 80HE"
- open-air75he: https://github.com/androettop/open-air75he (`firmware/src/sensors.rs`)
- ry5088-flasher: https://github.com/dot-agi/ry5088-flasher `docs/hardware.md` §3 and
  "Analog front-end topology"
- libhmk upstream `keyboards/he16`, `he60`, `he60-v2`, `m256-whe` (`keyboard.json`)
- Leiifa60-HE: https://github.com/Leiifa/Leiifa60-HE `research/firmware/binary-analysis.md`,
  `extract_blueprint.py` (MAD60 HE V2: AT32F405, NMUX1308PW, select PB3-5, 9 Hall lines +
  3 rail monitors)
- HallJoy: https://github.com/PashOK7/HallJoy (device groupings)
- Stock images run in the trace: `/home/claude/stock/app_0x08020000.bin` (MAD68 HE Limited
  105C v1.01), `/tmp/research/nd/dl-a60/x/Air60HE_APP_V120_20260127_CSDF80BC9D.bin`
- Unicorn engine 2.1.0 (Python), capstone (only to read the loops the trace got stuck in)
