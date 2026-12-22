/*
 * Soul: dead zones, Intent Trigger and Key Print for libhmk boards.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "common.h"
#include "soul_core.h"

#if defined(SOUL_SETTINGS_OFFSET)

#define SOUL_MAGIC 0x4C554F53u // "SOUL"
// 2: Lowest point mode (switch per profile + what was learned per key)
// 3: Tournament mode (one switch for the whole keyboard)
// 4: neighbour shadow switch per profile; the learned speed byte is a step on
//    the speed ladder (2.07 stored the speed limit itself)
// 5: live learning per profile (lock, trim), Tournament mode per profile,
//    USB speed, room for later (2.10)
#define SOUL_SETTINGS_VERSION 5

#define SOUL_NUM_MULTI 4
typedef struct __attribute__((packed)) {
  uint8_t key;    // 255 = unused
  uint8_t count;  // presses sent for one press (2-8)
  uint8_t gap_ms; // time between them, down and up each (5-50)
} soul_multi_t;

typedef struct __attribute__((packed)) {
  uint32_t magic;
  uint16_t version;
  uint16_t size;
  soul_key_t keys[NUM_PROFILES][NUM_KEYS];
  uint8_t pairs[SOUL_NUM_PAIRS][2]; // Key Print pairs, 255 = unused
  // Version 2 (a version 1 table is kept and these are added after it)
  uint8_t lowest[NUM_PROFILES]; // 1 = Lowest point mode on in that profile
  // Quick Stop: bit per Key Print pair slot (A/D, W/S, ...) and tap length
  uint8_t qstop[NUM_PROFILES];
  uint8_t qstop_ms[NUM_PROFILES];
  // Multi-tap: one press sends the key `count` times (255 key = unused)
  soul_multi_t multi[NUM_PROFILES][SOUL_NUM_MULTI];
  lp_learned_t learned[NUM_KEYS];
  // Version 3: 1 = Tournament mode: every key sends only its own press and
  // release (no SOCD, Quick Stop, Multi-tap, Full press or macros)
  uint8_t tournament;
  // Version 4: 1 = neighbour shadow on in that profile (a key cannot fire
  // early while a neighbouring key is much faster and deeper)
  uint8_t shadow[NUM_PROFILES];
  // Version 5 (2.10)
  // Live learning per profile (Lowest point mode): bit 0 = locked (what it
  // learned is used, nothing more is learned); bits 4-7 = trim, a signed
  // number of steps (-4..+4, two's complement in 4 bits) added to every key's
  // learned speed step (+ stricter, - looser). 0 = learning, no trim.
  uint8_t learn[NUM_PROFILES];
  // Bit per profile: Tournament mode is on while that profile is active
  uint8_t tourn_profiles;
  // USB speed: 0 = full speed (1000 Hz), 1 = high speed (8000 Hz) on boards
  // that can; falls back to full speed by itself if the PC never sets it up
  uint8_t usb_speed;
  // Echo Guard (2.11): bit per profile where it is OFF (0, the default from
  // the zeros below, = on in every profile)
  uint8_t echo_off;
  // Depth floor (2.11, Proof Recorder): bit per profile where Lowest point
  // mode's early fires are kept at or below floor_units deep (0, the
  // default, = off everywhere); floor_units 0 = SOUL_TRIAL_FLOOR
  uint8_t floor_on;
  uint8_t floor_units;
  // Select settle the keyboard proved for itself (Soul AT32 for MadLions V2,
  // SCAN op 21): bits 0-5 microseconds, bits 6-7 ADC sample time; 0 = default
  uint8_t scan_settle;
  // Kept 0 for later versions
  uint8_t reserved5[20];
} soul_settings_t;

_Static_assert(SOUL_NUM_KEYS == NUM_KEYS, "soul_core.h SOUL_NUM_KEYS");

extern const soul_settings_t *soul_settings;
extern key_print_t soul_kp;
extern soul_bump_t soul_bump;
extern intent_state_t intent_state[NUM_KEYS];
// Lowest point mode: learned values in use (saved now and then) and the
// counts since power-up
extern lp_learned_t soul_lp_learned[NUM_KEYS];
extern lp_key_t soul_lp_keys[NUM_KEYS];
extern bool soul_lp_dirty; // learned values differ from the saved ones

// Neighbour shadow and per-key noise (2.08)
extern soul_shadow_t soul_shadow;
// Keys whose rest noise is measured: all of them, unless a chip with little
// RAM (Soul N32G, 32 KB) lowers it; the others keep the fixed noise floor
// and report 0
#if !defined(SOUL_NOISE_KEYS)
#define SOUL_NOISE_KEYS NUM_KEYS
#endif
extern soul_noise_t soul_noise[SOUL_NOISE_KEYS];
#if SOUL_NOISE_KEYS < NUM_KEYS
#define SOUL_NOISE_MEASURED(key) ((key) < SOUL_NOISE_KEYS)
#else
#define SOUL_NOISE_MEASURED(key) true // every key: the same code as before
#endif
// The neighbour shadow holds this key's early fire back this scan
static inline bool soul_shadow_on(uint32_t key) {
  return soul_shadowed(&soul_shadow, key);
}
// Once per scan before the keys: works out the neighbour shadow
void soul_scan_begin(uint32_t now_us);
// Once per key per scan, after its state is known: `adc` is the reading
// before the filter, `raw` the travel before dead zones, `intent` whether
// Intent Trigger decided the key (its speed is then in intent_state)
void soul_scan_key(uint32_t key, uint16_t adc, uint8_t raw, bool was_pressed,
                   bool intent, uint32_t now_us);
// The misclick key (SP_MISCLICK) and command 0xB1: the key's last early fire
// (Intent Trigger, Ultra Click, Lowest point) was a misclick, so that key
// goes one step stricter. `key` 255 = the last key that fired early in the
// last 2 s other than `except`. Returns the key changed (255 = none); *kind:
// 1 Lowest point step, 2 the key's own Intent speed limit, 3 its Echo Guard
// depth (2.11: the last key that fired while a neighbour's strike was fresh,
// if that was later than the last early fire); *value the new one
uint8_t soul_misclick(uint8_t key, uint8_t except, uint8_t *kind,
                      uint8_t *value);

// Echo Guard (2.11, core/soul_core.h): not in the lean builds (they have no
// room) nor where the core leaves it out
#if !defined(SOUL_LEAN) && SOUL_ECHO
#define SOUL_ECHO_ON 1
extern soul_echo_t soul_echo;
// Before key's step: the least travel its first press needs now (0 = none)
uint8_t soul_echo_min(uint32_t key, uint8_t firm, bool pressed,
                      uint32_t now_us);
#else
#define SOUL_ECHO_ON 0
static inline uint8_t soul_echo_min(uint32_t key, uint8_t firm, bool pressed,
                                    uint32_t now_us) {
  (void)key, (void)firm, (void)pressed, (void)now_us;
  return 0;
}
#endif

// Lowest point mode on in the current profile
bool soul_lowest_on(void);
// Tournament mode (settings version 3)
// Tournament mode flags (the saved byte): bit 0 on, bit 1 SOCD (Null Bind)
// pairs stay on while it is on (Valorant: VCT allows SOCD). Other bits are
// refused and cleared at start. The old value 1 still means on, SOCD off.
#define SOUL_TOURNAMENT_ON 0x01
#define SOUL_TOURNAMENT_KEEP_SOCD 0x02
#define SOUL_TOURNAMENT_FLAGS (SOUL_TOURNAMENT_ON | SOUL_TOURNAMENT_KEEP_SOCD)
bool soul_tournament_on(void);
// Tournament mode on and SOCD kept on
bool soul_tournament_keeps_socd(void);
uint8_t soul_tournament_flags(void);
// Refused (false) for unknown bits
bool soul_tournament_set_flags(uint8_t flags);
bool soul_tournament_set(bool on);
// Profiles that turn Tournament mode on while they are active (2.10, bit per
// profile); set refuses bits past the last profile
uint8_t soul_tournament_profiles(void);
bool soul_tournament_set_profiles(uint8_t bits);
// Once per scan, after every key: saves what Lowest point mode learned once
// the keyboard has been still for a while (`active` = a key is moving)
void soul_lp_task(uint32_t now_us, bool active);
// Quick Stop and Multi-tap, once per layout pass before the reports go out.
// Returns true when they changed the keyboard report.
bool soul_layout_task(void);
// Ends any Quick Stop tap and Multi-tap now and forgets the keys seen down
// (profile switch, profile reset). Returns true when the report changed.
bool soul_layout_reset(void);

// A profile's Soul tables (per-key settings, Lowest point mode switch, Quick
// Stop, Multi-tap) copied to another profile / set to the defaults. Key Print
// pairs and what Lowest point mode learned are for every profile and stay.
bool soul_profile_copy(uint8_t from, uint8_t to);
bool soul_profile_reset(uint8_t profile);

void soul_init(void);
#if defined(SOUL_AT32_UNIVERSAL)
void soul_wiring_loaded(void);
#endif
bool soul_reset(void);
// Microseconds since boot (DWT cycle counter, extended past its 25 s wrap)
uint32_t soul_now_us(void);

// High-speed USB (8000 Hz polling) is up. Weak, false here: the USB speed
// code of a board that can do it gives the real answer (2.10)
bool soul_usb_high_speed(void);

// Main-loop speed counters for STATS (0xB3, 2.10), over 1 s windows. A board
// short of flash can leave them out with SOUL_STATS 0.
#if !defined(SOUL_STATS)
#define SOUL_STATS 1
#endif
#if SOUL_STATS
// Start of a main-loop pass (matrix_scan)
void soul_stats_pass(void);
// Columns worked on in this pass (a whole frame at once counts all of them)
void soul_stats_columns(uint32_t n);
// A full scan of the matrix is done
void soul_stats_frame(void);
// A key changed state in this pass; `us` when its column was read
void soul_stats_change(uint32_t us);
// The keyboard report waiting for the endpoint carries a change
void soul_stats_kb_waiting(void);
// The keyboard report is about to go into the endpoint (just before
// tud_hid_n_report) / went in / the host took it (TinyUSB's callback, in the
// main loop)
void soul_stats_kb_arm(void);
void soul_stats_kb_loaded(void);
void soul_stats_kb_taken(void);
// In the USB interrupt: the keyboard endpoint's transfer is complete (the
// host took the report). A board whose main loop can wait a long time (Soul
// AT32: a pass is one whole scan) calls it there and defines
// SOUL_STATS_KB_IRQ 1: the host wait is then timed to the interrupt, not to
// the main loop's next pass (r6). Reads only the cycle counter.
void soul_stats_kb_taken_irq(void);
#if !defined(SOUL_STATS_KB_IRQ)
#define SOUL_STATS_KB_IRQ 0
#endif
// The polling rate in effect, reports a second in thousands (1, 2, 4, 8)
uint8_t soul_usb_poll_khz(void);
#endif

// Raw HID commands 0xC0..0xD6, 0xB1..0xB3 (see docs/PROTOCOL.md). Returns false when the
// command is not a Soul command or its parameters are wrong.
bool soul_command(const uint8_t *in, uint8_t *out, bool *handled);

#define SOUL_KEY(i) (&soul_settings->keys[eeconfig->current_profile][i])

#endif
