/*
 * Soul: dead zones, Intent Trigger and Key Print for libhmk boards.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "common.h"
#include "soul_core.h"

#if defined(SOUL_SETTINGS_OFFSET)

#define SOUL_MAGIC 0x4C554F53u // "SOUL"
#define SOUL_SETTINGS_VERSION 1

typedef struct __attribute__((packed)) {
  uint32_t magic;
  uint16_t version;
  uint16_t size;
  soul_key_t keys[NUM_PROFILES][NUM_KEYS];
  uint8_t pairs[SOUL_NUM_PAIRS][2]; // Key Print pairs, 255 = unused
} soul_settings_t;

_Static_assert(SOUL_NUM_KEYS == NUM_KEYS, "soul_core.h SOUL_NUM_KEYS");

extern const soul_settings_t *soul_settings;
extern key_print_t soul_kp;
extern soul_bump_t soul_bump;
extern intent_state_t intent_state[NUM_KEYS];

void soul_init(void);
bool soul_reset(void);
// Microseconds since boot (DWT cycle counter, extended past its 25 s wrap)
uint32_t soul_now_us(void);

// Raw HID commands 0xC0..0xC7 (see docs/PROTOCOL.md). Returns false when the
// command is not a Soul command or its parameters are wrong.
bool soul_command(const uint8_t *in, uint8_t *out, bool *handled);

#define SOUL_KEY(i) (&soul_settings->keys[eeconfig->current_profile][i])

#endif
