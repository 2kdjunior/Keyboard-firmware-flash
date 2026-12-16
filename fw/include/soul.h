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
#define SOUL_SETTINGS_VERSION 3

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
bool soul_reset(void);
// Microseconds since boot (DWT cycle counter, extended past its 25 s wrap)
uint32_t soul_now_us(void);

// Raw HID commands 0xC0..0xC7 (see docs/PROTOCOL.md). Returns false when the
// command is not a Soul command or its parameters are wrong.
bool soul_command(const uint8_t *in, uint8_t *out, bool *handled);

#define SOUL_KEY(i) (&soul_settings->keys[eeconfig->current_profile][i])

#endif
