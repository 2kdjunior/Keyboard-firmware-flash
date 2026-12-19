/*
 * Soul 2.10: live learning from the keyboard alone, with no program open.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 *
 * Lowest point mode already learns every key while you play (core lp_*).
 * This adds what is needed to run it from the keyboard: a lock and a
 * stricter / looser trim per profile (settings learn[p]), the menu keys
 * (SP_LEARN .. SP_NOISE_CHECK, SP_MISSED), their lights, layer and menu keys
 * that never fire early, and command 0xB5 LEARN.
 */
#pragma once

#include "soul.h"

#if defined(SOUL_SETTINGS_OFFSET)

// The keyboard-only controls (menu keys and their lights). A board short of
// flash sets SOUL_LIVE_MENU 0 in its config.h: lock, trim and command 0xB5
// stay, the menu keys then do nothing.
#if !defined(SOUL_LIVE_MENU)
#define SOUL_LIVE_MENU 1
#endif

// settings learn[p]: bit 0 locked, bits 4-7 trim (signed, -4..+4)
#define SOUL_LEARN_LOCKED 0x01

bool soul_learn_locked(uint8_t profile);
int8_t soul_learn_trim(uint8_t profile);
// Refused (false) for a profile that does not exist or a trim past
// LP_TRIM_MAX
bool soul_learn_set(uint8_t profile, bool locked, int32_t trim);
// Nothing is learned now: the current profile is locked, or Tournament mode
// is on (what was learned is still used)
bool soul_lp_frozen(void);

// Layer, profile and menu keys (keycode 0xA0 and up on layer 0 or on the
// layer on now) keep a plain press at their own actuation point, never
// earlier than SOUL_PLAIN_POINT: no Lowest point, Intent Trigger, Ultra Click
// or Rapid Trigger, so a resting finger can never open the Fn layer
#define SOUL_PLAIN_POINT ((255 * 1000 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)
extern uint8_t soul_plain_bits[(NUM_KEYS + 7) / 8];
static inline bool soul_plain_key(uint32_t key) {
  return soul_plain_bits[key / 8] >> (key % 8) & 1;
}

// What Lowest point mode learned (src/soul.c): saved now (only the keys that
// changed), and forgotten for one key (255 = every key; saved later)
bool soul_lp_save(void);
void soul_lp_reset(uint8_t key);

// Start-up, after soul_init's settings are there
void soul_live_init(void);
// Once per layout pass (layout_task): plain keys, hold timers
void soul_live_task(void);
// A key's learned values changed in play or by a mark: +1 stricter, -1
// looser (its light flashes red / green)
void soul_live_changed(uint8_t key, int8_t dir);
// A stroke of `key` ended without firing though it may have been meant
// (lp_key_t.near): the missed-it key's pick for 2 s
void soul_live_near(uint8_t key, uint32_t now_us);
// The missed-it key and command: the last such key (not `except`), in
// Lowest point mode and not frozen, one step looser. Returns the key (255 =
// none); *value its new speed step.
uint8_t soul_missed(uint8_t except, uint8_t *value);
// Command 0xB5 LEARN (docs/PROTOCOL.md)
bool soul_live_command(const uint8_t *in, uint8_t *out);

#if SOUL_LIVE_MENU
// A menu key (SP_LEARN .. SP_NOISE_CHECK, SP_MISCLICK, SP_MISSED) went down
// / up. They send nothing to the computer. In Tournament mode they do
// nothing (the key flashes red).
void soul_live_press(uint8_t key, uint8_t keycode);
void soul_live_release(uint8_t key, uint8_t keycode);
// A new key press the menu takes ("reset this key"): true = it is not sent
bool soul_live_capture(uint8_t key);
// The lights: false = nothing to show (the effect plays on). Then per key:
// true and its colour, or false = leave the key to the effect
bool soul_live_lit(void);
bool soul_live_paint(uint8_t key, uint8_t rgb[3]);
#endif

#endif
