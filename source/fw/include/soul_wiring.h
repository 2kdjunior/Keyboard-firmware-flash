/*
 * Soul wiring v2 ("SOULWIRE"): one chip-neutral description of how a Hall
 * effect keyboard's sensors are reached, and the universal key finder that
 * learns it from the board itself. PROTOTYPE (host-tested only).
 *
 * It generalises the Soul AT32 block (include/soul_at32.h, which stays as
 * it is): instead of "binary address + one counter", the scan is up to three
 * nested select STAGES, outermost first, each one of:
 *
 *   BINARY   1..6 address pins of analog multiplexers (4051 / 4067 / NMUX1308
 *            / RY2608 / TMUX1208 ...)
 *   ONE_HOT  1..16 lines of which exactly one is active: column drives
 *            (MadLions V1), multiplexer enables sharing one ADC input (bank
 *            select), row power switches (SW_SF_POWER: one switched supply
 *            per row of sensors, their outputs shared per column)
 *   SHIFT    a shift-register chain (74HC164 / 74HC595) walking one active
 *            bit: data, clock, optional reset (MR) and latch (595 RCLK)
 *   COUNTER  a CD4017-style counter: clock, optional reset; without a reset
 *            the phase is found at power-up from the keys' rest readings
 *
 * plus HOLD pins kept at a fixed level (sensor power, per-input multiplexer
 * enables, LED driver shutdown, radio module reset) and a SOURCE: the chip's
 * own ADC channels, or an external SPI ADC (format only in this prototype).
 *
 * A key's site is a mixed-radix number: stage states outer to inner, then the
 * input. Stepping stages (SHIFT / COUNTER) are only allowed as stage 0.
 *
 * Safety rules are the Soul AT32 ones, kept by this code and not by the app:
 *  - pins the chip port marks unusable (USB, SWD, crystal) are never touched;
 *  - the finder moves pins with the weak pulls only;
 *  - a pin is driven push-pull only right after it followed both weak pulls
 *    (or, when the owner allows driving, passed sw_drive_ok), at every
 *    power-up again;
 *  - an input (a sensor's ADC pin) is never driven at all; a pin with an ADC
 *    channel is driven only if it reads quietly near a rail (sw_drive_ok).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#define SW_MAGIC "SOULWIRE"
#define SW_VERSION 1
#define SW_NONE 0xFF
#define SW_MAX_PINS 112 // port * 16 + pin, ports A..G
#define SW_MAX_STAGES 3
#define SW_MAX_STAGE_PINS 16
#define SW_MAX_BINARY 6
#define SW_MAX_HOLD 8
#define SW_MAX_INPUTS 32
#define SW_MAX_KEYS 128
#define SW_MAX_STATES 64
#define SW_MAX_SITES 2048
#define SW_ADC_MAX 4095

enum {
  SW_MODE_FLOAT = 0,
  SW_MODE_PULL_UP = 1,
  SW_MODE_PULL_DOWN = 2,
  SW_MODE_ANALOG = 3,
  SW_MODE_LOW = 4,
  SW_MODE_HIGH = 5,
};

enum {
  SW_STAGE_NONE = 0,
  SW_STAGE_BINARY = 1,
  SW_STAGE_ONE_HOT = 2,
  SW_STAGE_SHIFT = 3,
  SW_STAGE_COUNTER = 4,
};

// stage flags
#define SW_SF_ACTIVE_LOW 0x01   // one-hot: the selected line is low; shift: data active low
#define SW_SF_CLOCK_FALLING 0x02 // steps on a falling clock edge
#define SW_SF_RESET_LOW 0x04    // reset is active low (74HC164 MR)
#define SW_SF_SYNC 0x08         // counter without reset: phase from rest readings
// one-hot: each line switches one row of sensors' power (through a
// transistor, as on the Attack Shark X68 HE): moved with the weak pulls
// only, never driven (so no proof); settle_us counts 10 us steps (the
// switch and the sensors take far longer than a select line)
#define SW_SF_POWER 0x10

enum {
  SW_SRC_ADC = 1,         // the chip's own ADC, ch[] = channel numbers
  SW_SRC_SPI_ADS795X = 2, // external ADS7953-type 16-ch ADC(s), ch[] = bus << 4 | channel
};

enum {
  SW_VALUE_RAW = 0,    // pressed reads higher
  SW_VALUE_INVERT = 1, // pressed reads lower
  SW_VALUE_FOLD = 2,   // |reading - center| (bipolar sensors, Wooting)
};

typedef struct __attribute__((packed)) {
  uint8_t kind;      // SW_STAGE_*
  uint8_t flags;     // SW_SF_*
  uint8_t states;    // states in use (binary: <= 1 << npins; one-hot: npins)
  uint8_t npins;     // binary / one-hot pins
  uint8_t settle_us; // wait after this stage changes (1..200)
  uint8_t skip;      // shift: clocks after the restart before state 0
  uint8_t flush;     // shift without reset: zeros clocked in to empty it;
                     // counter: its full period (clocks until it repeats)
  uint8_t clock, data, reset, latch; // SW_NONE = not used
  uint8_t pins[SW_MAX_STAGE_PINS];
} sw_stage_t;

typedef struct __attribute__((packed)) {
  uint8_t kind; // SW_SRC_*
  uint8_t ninputs;
  uint8_t sample;  // chip-specific sample time code / SPI clock divider
  uint8_t ref_ch;  // a reference channel converted with each sample, SW_NONE
  uint8_t ch[SW_MAX_INPUTS];
  uint8_t spi[2][3]; // SPI ADC buses: sck, mosi, miso (SW_NONE = unused)
  uint8_t spi_cs;    // shared chip select (active low)
  uint8_t flags;     // SW_SRCF_* (0 in old blocks)
} sw_source_t;

// The scan uses pins that only follow a push-pull drive (held by a resistor,
// so the weak pulls lose): it is always walked push-pull, and at start every
// such pin must pass sw_drive_ok (driven ~1 us each way and read back)
#define SW_SRCF_DRIVEN 0x01
#define SW_DRIVEN_MIN_SETTLE_US 30
// A row power stage (SW_SF_POWER) settles at least this long (us) a row
#define SW_POWER_MIN_SETTLE_US 100

typedef struct __attribute__((packed)) {
  char magic[8]; // "SOULWIRE"
  uint16_t size;
  uint8_t version;
  uint8_t chip;       // chip family id (app/chips/*.json)
  uint8_t nstages;
  uint8_t nhold;
  uint8_t value_mode; // SW_VALUE_*
  uint8_t nkeys;
  uint16_t center;    // SW_VALUE_FOLD
  uint16_t travel;    // smallest full press seen while finding
  sw_stage_t stage[SW_MAX_STAGES];
  uint8_t hold_pin[SW_MAX_HOLD];
  uint8_t hold_level; // bit i = level of hold_pin[i]
  uint8_t hold_weak;  // bit i: hold_pin[i] keeps its weak pull for good and is
                      // never driven (a sensor power switch; 0 in old files)
  sw_source_t src;
  uint16_t key_site[SW_MAX_KEYS];
  uint16_t key_rest[SW_MAX_KEYS]; // rest reading of each key (phase sync, hints)
  char name[32];
  uint32_t check; // FNV-1a of everything above
} sw_wiring_t;

_Static_assert(sizeof(sw_stage_t) == 27, "sw_stage_t layout");
_Static_assert(sizeof(sw_source_t) == 44, "sw_source_t layout");
_Static_assert(sizeof(sw_wiring_t) <= 2048, "fits one 2 KB page");

// Reasons
enum {
  SW_OK = 0,
  SW_E_MAGIC,
  SW_E_COUNTS,
  SW_E_STAGE,
  SW_E_PINS,
  SW_E_INPUTS,
  SW_E_SITES,
  SW_E_KEYS,
  SW_E_PROOF,
  SW_E_SYNC,
  SW_E_CHECK,
  SW_E_TIMING,
};

//--------------------------------------------------------------------+
// What the chip port provides (one C file per register style)
//--------------------------------------------------------------------+
void sw_hw_pin_mode(uint8_t pin, uint8_t mode);
void sw_hw_pin_write(uint8_t pin, bool level); // push-pull pins only
bool sw_hw_pin_read(uint8_t pin);
// Drive the pin push-pull at `level` for about a microsecond, read it back,
// leave it floating: true if it followed (nothing stronger holds it)
bool sw_hw_drive_test(uint8_t pin, bool level);
// The same for a pin with an ADC channel: drive it push-pull at `level` for a
// few microseconds, read channel ch (its own) while it is driven, leave it
// floating. The reading, or SW_DRIVE_ADC_NO if the pin did not follow.
uint16_t sw_hw_drive_adc(uint8_t pin, bool level, uint8_t ch);
#define SW_DRIVE_ADC_NO 0xFFFF
uint16_t sw_hw_adc(uint8_t channel);
void sw_hw_delay_us(uint32_t us);
bool sw_hw_pin_usable(uint8_t pin);    // not USB / SWD / crystal / BOOT
uint8_t sw_hw_adc_pin(uint8_t channel); // SW_NONE = no such channel
uint8_t sw_hw_adc_channels(void);
// Called often while the finder runs (every snapshot): a chip port keeps USB
// and its watchdog going from here. sw_progress says how far it is.
void sw_hw_poll(void);
// The finder's working memory (SW_FIND_RAM_BYTES, word aligned). A chip port
// can share it with buffers that are idle while the finder runs.
void *sw_hw_find_ram(void);

//--------------------------------------------------------------------+
// Wiring and scan
//--------------------------------------------------------------------+
uint32_t sw_fnv1a(const void *data, uint32_t len);
void sw_seal(sw_wiring_t *w);
uint8_t sw_validate_scan(const sw_wiring_t *w, uint32_t *num_sites);
uint8_t sw_validate(const sw_wiring_t *w);
// Every pin the scan drives (out: SW_MAX_CONTROL entries)
#define SW_MAX_CONTROL (SW_MAX_STAGES * (SW_MAX_STAGE_PINS + 4) + SW_MAX_HOLD + 5)
uint32_t sw_control_pins(const sw_wiring_t *w, uint8_t *out);
uint32_t sw_stage_states(const sw_wiring_t *w, uint8_t stage);
uint32_t sw_num_sites(const sw_wiring_t *w);
uint16_t sw_site(const sw_wiring_t *w, const uint8_t *state, uint8_t input);
void sw_site_split(const sw_wiring_t *w, uint16_t site, uint8_t *state,
                   uint8_t *input);

// Weak pull-up, read, weak pull-down, read, float. bit0 high with pull-up,
// bit1 high with pull-down, bit2 followed both (nothing else drives it).
uint8_t sw_probe(uint8_t pin);

typedef struct {
  const sw_wiring_t *w;
  bool weak;      // drive with the weak pulls (finder) or push-pull
  int16_t pos;    // stepping stage position, -1 = unknown
  uint8_t cur[SW_MAX_STAGES];
  bool cur_valid;
} sw_walk_t;

// Turn on the weak holds (sensor power) and let them settle, prove every
// other control pin (unless weak), then put the pins in their start state.
// SW_OK or SW_E_PROOF (nothing was driven push-pull).
uint8_t sw_prepare(sw_walk_t *k, const sw_wiring_t *w, bool weak);
// The pin is only ever moved with its weak pulls (never driven, no proof):
// a weak hold, or a line of a row power stage (SW_SF_POWER)
bool sw_weak_hold(const sw_wiring_t *w, uint8_t pin);
// Put the weak holds (sensor power) on and wait for the supply
void sw_power_on(const sw_wiring_t *w);
// The pin follows a brief push-pull drive both ways (from its own level to
// the other one and back): a resistor may hold it, nothing stronger.
// A pin with an ADC channel must first read quietly near the rail it rests
// on (SW_QUIET_*: floating and with each weak pull, sensor power on), so it
// is no sensor or multiplexer output (those read between the rails, or
// float) and nothing else toggles it; and while driven its own channel must
// read within a quarter of the scale of the driven rail.
bool sw_drive_ok(uint8_t pin);
#define SW_QUIET_RAIL 300   // median at most this far from the rail
#define SW_QUIET_SPREAD 150 // spread of 8 readings (one outlier left out)
// Steady readings of one ADC channel: wait SW_ADC_SETTLE_US (after a pin
// mode change), throw away SW_ADC_DISCARD conversions (the ADC's sampling
// capacitor still holds part of the last channel's charge: on the Attack
// Shark X68 HE a ~100 count input read ~590 right after a ~2400 sensor),
// then n (1..32) readings into raw[] (may be NULL). Returns their median;
// *spread = highest - lowest with the single highest and lowest left out
// (n >= 4: one stray reading is no toggling line).
#define SW_ADC_SETTLE_US 25
#define SW_ADC_DISCARD 2
uint16_t sw_adc_steady(uint8_t ch, uint8_t n, uint16_t *spread, uint16_t *raw);
// The ADC channel of a pin (SW_NONE: none)
uint8_t sw_pin_channel(uint8_t pin);
// Prove every control pin of w (weak holds need none; a DRIVEN scan's pins
// may pass sw_drive_ok instead of the weak-pull probe). SW_OK / SW_E_PROOF
uint8_t sw_prove(const sw_wiring_t *w);
// The wait after a stage changes (row power stages: settle_us x 10; DRIVEN
// scans: at least SW_DRIVEN_MIN_SETTLE_US)
uint32_t sw_settle_us(const sw_wiring_t *w, const sw_stage_t *s);
// Go to a site for the next sw_read. @return how long to wait before that (us)
uint32_t sw_goto(sw_walk_t *k, uint16_t site);
// Read the given sites (ascending) into out[] (raw readings)
void sw_read(sw_walk_t *k, const uint16_t *sites, uint32_t n, uint16_t *out);
// Counter without reset: find the phase from w->key_rest. SW_OK / SW_E_SYNC.
uint8_t sw_sync(sw_walk_t *k);
// External SPI ADC (ADS7953 type), bit-banged on the given pins
void sw_spi_drive(uint8_t pin, bool level, bool weak);
uint16_t sw_spi_frame(uint8_t sck, uint8_t mosi, uint8_t miso, uint8_t cs,
                      uint16_t cmd, bool weak);
uint16_t sw_spi_read(const uint8_t bus_pins[3], uint8_t cs, uint8_t ch,
                     bool weak);
// Reading -> value that rises with the press (SW_VALUE_*)
uint16_t sw_value(const sw_wiring_t *w, uint16_t raw);

//--------------------------------------------------------------------+
// Universal key finder (discovery part: everything before key presses)
//--------------------------------------------------------------------+
// Finder notes: what a pin or input was refused for. Up to SW_MAX_NOTES (a
// 64-byte answer holds 10 of 6 bytes).
#define SW_MAX_NOTES 10
enum {
  SW_NOTE_NOISY = 1,      // 1a: an input left unwatched (a median, b spread)
  SW_NOTE_QUIET_FLOAT,    // sw_quiet failed floating (a median, b spread)
  SW_NOTE_QUIET_UP,       // ... with the weak pull-up
  SW_NOTE_QUIET_DOWN,     // ... with the weak pull-down
  SW_NOTE_DRIVE,          // the drive test failed (a level tried)
  SW_NOTE_DRIVE_ADC,      // its own ADC while driven (a level, b reading)
  SW_NOTE_ADC_OK,         // ADC pin accepted for driving (a median at rest)
  SW_NOTE_RAIL,           // measure(): never 300..3795 (a lo, b hi)
};
typedef struct {
  uint8_t pin, code;
  uint16_t a, b;
} sw_note_t;

typedef struct {
  uint8_t reason;    // SW_OK or why nothing was found
  char why[96];      // human-readable
  uint8_t floating[SW_MAX_PINS / 8]; // pins that followed both pulls
  uint8_t ninputs_seen;
  uint16_t noise;    // threshold used
  uint32_t snapshots; // cost: ADC snapshots taken
  bool idle_high;    // the pass that won
  bool spi;          // the sensors sit behind an external SPI ADC
  uint8_t power;     // the sensor power switch held on (SW_NONE: none)
  uint8_t ndriven;   // drive-checked pins the scan uses
  // Why pins and inputs were left out (SCAN op 12, the finder report)
  uint8_t nnotes;
  sw_note_t note[SW_MAX_NOTES];
} sw_find_report_t;

// Add a note to the running finder's report (nothing outside a finder run).
// The same pin and code again updates its note; when full, a drive-test
// note (SW_NOTE_DRIVE) makes room for any other.
void sw_note(uint8_t pin, uint8_t code, uint16_t a, uint16_t b);

// The owner allowed the finder to drive pins that pass sw_drive_ok (set
// before sw_find; the finder only uses them if the weak pulls can't move a pin)
extern bool sw_find_drive;

// Sensor power search: an input counts as awake this far inside the rails
// (an unpowered Hall sensor reads within ~3 % of ground), after this long
// for the supply to come up. The search runs only with no input awake and
// at least SW_POWER_ASLEEP inputs held near ground.
#define SW_POWER_AWAKE 300
#define SW_POWER_ASLEEP 3
#define SW_POWER_SETTLE_US 2000
// Several pins that each wake sensors from nothing are row power switches
// (SW_SF_POWER): the finder walks them with this settle (x 10 us: 1 ms);
// the program's timing check makes it shorter
#define SW_ROW_SETTLE 100

// Learn the select stages, holds and inputs. On success *out holds a scan
// (nkeys = 0) that sw_prepare(weak) can walk; key sites come from presses.
uint8_t sw_find(sw_wiring_t *out, sw_find_report_t *rep);

// How far sw_find is (for a progress bar while it runs)
enum {
  SW_PH_IDLE = 0,
  SW_PH_PINS = 1,      // probing every pin
  SW_PH_PASS_LOW = 2,  // trying each floating pin, idling low
  SW_PH_PASS_HIGH = 3, // ... idling high
  SW_PH_SPI = 4,       // looking for an external SPI ADC
  SW_PH_MEASURE = 5,   // walking a plan to count live sites
  SW_PH_DONE = 6,
};
typedef struct {
  uint8_t phase; // SW_PH_*
  uint8_t pin;   // the pin being tried (SW_NONE = none)
  uint8_t done, total;
} sw_progress_t;
extern volatile sw_progress_t sw_progress;

// Bytes of working memory sw_find needs from sw_hw_find_ram()
#define SW_FIND_RAM_BYTES 8192
