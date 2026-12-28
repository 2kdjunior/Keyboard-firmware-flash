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

// A board short of flash sets, in its config.h, SOUL_LIVE_MENU 0: no
// keyboard-only controls (menu keys and their lights); lock, trim, plain
// layer keys and command 0xB5 stay. SOUL_LIVE 0: none of this file (0xB5
// refused, no lock or trim, layer keys as any key).
#if !defined(SOUL_LIVE)
#define SOUL_LIVE 1
#endif
#if !defined(SOUL_LIVE_MENU) || !SOUL_LIVE
#undef SOUL_LIVE_MENU
#define SOUL_LIVE_MENU SOUL_LIVE
#endif
// 2.25: the actuation and Rapid Trigger keys (SP_ACTUATION_DEEPER ..
// SP_RAPID_TRIGGER_MORE) go with the menu keys, but not in a SOUL_LEAN build
// (no room). A board's config.h can set SOUL_ONBOARD 0 to leave them out.
#if !defined(SOUL_ONBOARD)
#if SOUL_LIVE_MENU && !defined(SOUL_LEAN)
#define SOUL_ONBOARD 1
#else
#define SOUL_ONBOARD 0
#endif
#elif !SOUL_LIVE_MENU
#undef SOUL_ONBOARD
#define SOUL_ONBOARD 0
#endif

// settings learn[p]: bit 0 locked, bits 4-7 trim (signed, -4..+4)
#define SOUL_LEARN_LOCKED 0x01
// 4.0, bit 1: every setting adjusts itself in that profile. A key with
// early presses (Intent Trigger, Ultra Click) plays and learns as in Lowest
// point mode; any other key learns its actuation point and its Rapid Trigger
// distances (src/matrix.c matrix_scan_key). Nothing is switched on by it: a
// key without Rapid Trigger stays without. Layer and menu keys never learn.
#define SOUL_LEARN_ALL 0x02
// The shallowest point of a plain layer / menu key (1.0 mm, see below)
#define SOUL_PLAIN_POINT ((255 * 1000 + SOUL_TRAVEL_UM / 2) / SOUL_TRAVEL_UM)

// What Lowest point mode learned (src/soul.c): saved now (only the keys that
// changed), and forgotten for one key (255 = every key; saved later)
bool soul_lp_save(void);
void soul_lp_reset(uint8_t key);

#if SOUL_LIVE

bool soul_learn_locked(uint8_t profile);
int8_t soul_learn_trim(uint8_t profile);
// Refused (false) for a profile that does not exist or a trim past
// LP_TRIM_MAX
bool soul_learn_set(uint8_t profile, bool locked, int32_t trim);
// 4.0: every setting adjusts itself in that profile (SOUL_LEARN_ALL)
bool soul_learn_all(uint8_t profile);
bool soul_learn_all_set(uint8_t profile, bool on);
// Nothing is learned now: the current profile is locked (what was learned is
// still used)
bool soul_lp_frozen(void);

// Layer, profile and menu keys (keycode 0xA0 and up on layer 0 or on the
// layer on now) keep a plain press at their own actuation point, never
// earlier than SOUL_PLAIN_POINT: no Lowest point, Intent Trigger, Ultra Click
// or Rapid Trigger, so a resting finger can never open the Fn layer
extern uint8_t soul_plain_bits[(NUM_KEYS + 7) / 8];
static inline bool soul_plain_key(uint32_t key) {
  return soul_plain_bits[key / 8] >> (key % 8) & 1;
}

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

#else

static inline bool soul_learn_locked(uint8_t profile) {
  (void)profile;
  return false;
}
static inline int8_t soul_learn_trim(uint8_t profile) {
  (void)profile;
  return 0;
}
static inline bool soul_lp_frozen(void) { return false; }
static inline bool soul_learn_all(uint8_t profile) {
  (void)profile;
  return false;
}
static inline bool soul_plain_key(uint32_t key) {
  (void)key;
  return false;
}
static inline void soul_live_init(void) {}
static inline void soul_live_task(void) {}
static inline void soul_live_changed(uint8_t key, int8_t dir) {
  (void)key;
  (void)dir;
}
static inline void soul_live_near(uint8_t key, uint32_t now_us) {
  (void)key;
  (void)now_us;
}
static inline bool soul_live_command(const uint8_t *in, uint8_t *out) {
  (void)in;
  (void)out;
  return false;
}

#endif

// 4.0: the keys of the current profile learn: Lowest point mode is on, or
// every key adjusts itself there
#define SOUL_KEYS_LEARN()                                                      \
  (soul_lowest_on() || soul_learn_all(eeconfig->current_profile))

#if SOUL_LIVE_MENU
// A menu key (SP_LEARN .. SP_NOISE_CHECK, SP_MISCLICK, SP_MISSED, and with
// SOUL_ONBOARD SP_ACTUATION_DEEPER .. SP_RAPID_TRIGGER_MORE) went down / up.
// They send nothing to the computer.
void soul_live_press(uint8_t key, uint8_t keycode);
void soul_live_release(uint8_t key, uint8_t keycode);
// A new key press the menu takes ("reset this key"): true = it is not sent
bool soul_live_capture(uint8_t key);
// The lights: false = nothing to show (the effect plays on). Then per key:
// true and its colour, or false = leave the key to the effect
bool soul_live_lit(void);
bool soul_live_paint(uint8_t key, uint8_t rgb[3]);
// Right after a profile switch: its number does not light up
void soul_live_quiet(void);
#else
static inline void soul_live_quiet(void) {}
#endif

#endif
