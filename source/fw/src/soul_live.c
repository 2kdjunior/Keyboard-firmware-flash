/*
 * Soul 2.10: live learning from the keyboard alone, with no program open.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 *
 * Lowest point mode (core/soul_core.c lp_*) learns each key while you play.
 * This file lets you run it from the keyboard: on / off, lock, trim, reset,
 * the noise check, and the misclick / missed-it marks, all shown on the key
 * lights (static colours only, and only on a change: a busy LED line adds
 * sensor noise on some boards). See include/soul_live.h.
 *
 * 2.25 (SOUL_ONBOARD): the actuation point and Rapid Trigger of every key
 * a step at a time from the Fn layer, saved once after a pause.
 */
#include "soul_live.h"
#include "soul_floor.h"
#include "soul_rest.h"

#if defined(SOUL_SETTINGS_OFFSET) && SOUL_LIVE

#include "eeconfig.h"
#include "hardware/hardware.h"
#include "keycodes.h"
#include "layout.h"
#include "matrix.h"
#include "wear_leveling.h"

#include <string.h>

#define LIVE_WRITE(field, value, len)                                          \
  wear_leveling_write(SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, field), \
                      value, len)

//--------------------------------------------------------------------+
// Lock and trim (settings learn[p])
//--------------------------------------------------------------------+

bool soul_learn_locked(uint8_t profile) {
  return soul_settings->learn[profile] & SOUL_LEARN_LOCKED;
}

int8_t soul_learn_trim(uint8_t profile) {
  // bits 4-7, two's complement
  return (int8_t)((int8_t)(soul_settings->learn[profile] & 0xF0) / 16);
}

ROOM_COLD bool soul_learn_set(uint8_t profile, bool locked, int32_t trim) {
  if (profile >= NUM_PROFILES || trim < -LP_TRIM_MAX || trim > LP_TRIM_MAX)
    return false;
  // (4.0: "every setting adjusts itself" is not this call's to change)
  const uint8_t v =
      (uint8_t)(((uint32_t)trim & 0x0F) << 4 | (locked ? SOUL_LEARN_LOCKED : 0) |
                (soul_settings->learn[profile] & SOUL_LEARN_ALL));
  if (soul_settings->learn[profile] == v)
    return true;
  return LIVE_WRITE(learn[profile], &v, 1);
}

bool soul_learn_all(uint8_t profile) {
#if defined(SOUL_NO_LOWEST)
  (void)profile;
  return false;
#else
  return soul_settings->learn[profile] & SOUL_LEARN_ALL;
#endif
}

ROOM_COLD bool soul_learn_all_set(uint8_t profile, bool on) {
#if defined(SOUL_NO_LOWEST)
  (void)profile;
  return !on;
#else
  if (profile >= NUM_PROFILES)
    return false;
  const uint8_t v = (uint8_t)((soul_settings->learn[profile] & ~SOUL_LEARN_ALL) |
                              (on ? SOUL_LEARN_ALL : 0));
  if (soul_settings->learn[profile] == v)
    return true;
  return LIVE_WRITE(learn[profile], &v, 1);
#endif
}

bool soul_lp_frozen(void) {
  return soul_learn_locked(eeconfig->current_profile);
}

//--------------------------------------------------------------------+
// Layer and menu keys never fire early
//--------------------------------------------------------------------+

uint8_t soul_plain_bits[(NUM_KEYS + 7) / 8];

// Worked out again when the layer or profile changes (before the next scan)
// and every 50 ms (a keymap written by the app)
static void live_plain_refresh(void) {
  static uint32_t last_ms;
  static uint8_t last_layer = 255, last_profile = 255;
  const uint32_t now = timer_read();
  const uint8_t layer = layout_current_layer();
  if (layer == last_layer && eeconfig->current_profile == last_profile &&
      now - last_ms < 50)
    return;
  last_ms = now;
  last_layer = layer;
  last_profile = eeconfig->current_profile;
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    const uint8_t bit = (uint8_t)(1u << (k % 8));
    if (CURRENT_PROFILE.keymap[0][k] >= SP_TO_MIN ||
        layout_current_keycode((uint8_t)k) >= SP_TO_MIN)
      soul_plain_bits[k / 8] |= bit;
    else
      soul_plain_bits[k / 8] &= (uint8_t)~bit;
  }
}

//--------------------------------------------------------------------+
// Missed it: the opposite of the misclick key
//--------------------------------------------------------------------+

#define LIVE_MISSED_US 2000000u

static uint8_t near_key = 255;
static uint32_t near_us;

void soul_live_near(uint8_t key, uint32_t now_us) {
  near_key = key;
  near_us = now_us;
}

ROOM_COLD uint8_t soul_missed(uint8_t except, uint8_t *value) {
  *value = 0;
#if SOUL_ECHO_ON
  if (!SOUL_KEYS_LEARN()) {
    // Intent Trigger profiles: the newest stroke Echo Guard held back in the
    // last 2 s (r6: only Lowest point mode had a missed-it key, so Echo
    // Guard's depth could only get deeper there)
    uint8_t ek = 255;
    uint16_t best = (uint16_t)(LIVE_MISSED_US >> 10) + 1u;
    const uint16_t now_t = (uint16_t)(soul_now_us() >> 10);
    for (uint32_t i = 0; i < NUM_KEYS; i++)
      if (i != except && SOUL_ECHO_BIT(soul_echo.retry, i) &&
          (uint16_t)(now_t - soul_echo.held_ms[i]) < best) {
        best = (uint16_t)(now_t - soul_echo.held_ms[i]);
        ek = (uint8_t)i;
      }
    if (ek == 255 || soul_lp_frozen() || !soul_echo_missed(&soul_echo, ek))
      return 255;
    soul_live_changed(ek, -1);
    *value = soul_echo_depth(&soul_echo, ek);
    return ek;
  }
#endif
  const uint8_t key = near_key;
  if (key >= NUM_KEYS || key == except ||
      soul_now_us() - near_us > LIVE_MISSED_US || !SOUL_KEYS_LEARN() ||
      soul_lp_frozen())
    return 255;
  near_key = 255; // marked once
  if (lp_mark_missed(&soul_lp_keys[key], &soul_lp_learned[key]))
    soul_lp_dirty = true;
#if SOUL_ECHO_ON
  // Echo Guard held it back: its echo depth a step lower too (2.11)
  soul_echo_missed(&soul_echo, key);
#endif
  soul_live_changed(key, -1);
  *value = soul_lp_learned[key].speed;
  return key;
}

//--------------------------------------------------------------------+
// Command 0xB5 LEARN
//--------------------------------------------------------------------+

ROOM_COLD bool soul_live_command(const uint8_t *in, uint8_t *out) {
  // in [1] 0 = read, 1 = set profile [2]: [3] bit 0 locked, [4] trim
  // (signed, -4..+4), 2 = missed it (the last key that should have fired,
  // as the SP_MISSED key; out [1] the key, 255 = none, [2] its new step).
  // Read and set answer: [1] bit per profile: live learning (Lowest point
  // mode) on [2] bit per profile: locked [3] current profile [4] 1 = nothing
  // is learned now (locked) [5] 1 = this build has the keyboard-only
  // controls [6] profiles [7] bit 0: this build has the
  // actuation and Rapid Trigger keys (2.25), bit 1: every setting can adjust
  // itself (4.0), [8..] trim per profile (signed), [20] bit per profile:
  // every setting adjusts itself (4.0).
  // 4.0: 3 = set "every setting adjusts itself" for profile [2] to [3]
  // (0 or 1); answers as a read.
  if (in[1] == 2) {
    out[1] = soul_missed(255, &out[2]);
    return true;
  }
  if (in[1] == 3) {
    if (in[3] > 1 || !soul_learn_all_set(in[2], in[3]))
      return false;
  } else if (in[1] > 1)
    return false;
  if (in[1] == 1 && (in[3] & ~SOUL_LEARN_LOCKED ||
                     !soul_learn_set(in[2], in[3] & SOUL_LEARN_LOCKED,
                                     (int8_t)in[4])))
    return false;
  uint8_t on = 0, locked = 0, all = 0;
  for (uint32_t p = 0; p < NUM_PROFILES; p++) {
    if (soul_settings->lowest[p] == 1)
      on |= (uint8_t)(1u << p);
    if (soul_learn_locked((uint8_t)p))
      locked |= (uint8_t)(1u << p);
    if (soul_learn_all((uint8_t)p))
      all |= (uint8_t)(1u << p);
    out[8 + p] = (uint8_t)soul_learn_trim((uint8_t)p);
  }
  out[1] = on;
  out[2] = locked;
  out[3] = eeconfig->current_profile;
  out[4] = soul_lp_frozen();
  out[5] = SOUL_LIVE_MENU ? 1 : 0;
  out[6] = NUM_PROFILES;
#if defined(SOUL_NO_LOWEST)
  out[7] = SOUL_ONBOARD ? 1 : 0;
#else
  out[7] = (uint8_t)((SOUL_ONBOARD ? 1 : 0) | 2);
#endif
  out[20] = all;
  return true;
}

#if !SOUL_LIVE_MENU

void soul_live_init(void) {}
void soul_live_task(void) { live_plain_refresh(); }
void soul_live_changed(uint8_t key, int8_t dir) {
  (void)key;
  (void)dir;
}

#else

//--------------------------------------------------------------------+
// The menu keys
//--------------------------------------------------------------------+

#define LIVE_TAP_MS 300       // shorter = a tap
#define LIVE_LOCK_MS 1000     // SP_LEARN held this long: lock / unlock
#define LIVE_RESET_ALL_MS 3000
#define LIVE_PICK_MS 5000     // reset one key: press it within this time
#define LIVE_NOTE_MS 700      // what an action did, on the lights
#define LIVE_PROFILE_MS 1000  // the profile number after a switch
#define LIVE_FLASH_MS 150     // a key that got stricter / looser
#define LIVE_FLASHES 8

enum {
  NOTE_NONE,
  NOTE_ON,
  NOTE_OFF,
  NOTE_LOCK,
  NOTE_UNLOCK,
  NOTE_RESET_ALL,
  NOTE_RESET_KEY,
  NOTE_CANCEL,
  NOTE_NO,
  NOTE_TRIM,
  NOTE_AP, // the number row shows the actuation point (2.25)
  NOTE_RT, // ... the Rapid Trigger distance
};

static struct {
  uint8_t key, code; // the menu key held (code 0 = none)
  bool hold_done;    // its hold action happened
  bool pick;         // waiting for the key to reset
  uint32_t down_ms, pick_ms;
  uint8_t note, note_key; // what the last action did
  uint32_t note_ms;
  uint8_t profile; // shown after a profile switch
  uint32_t profile_ms;
  uint8_t fl_key[LIVE_FLASHES];
  int8_t fl_dir[LIVE_FLASHES];
  uint32_t fl_ms[LIVE_FLASHES];
  uint8_t fl_next;
#if SOUL_ONBOARD
  uint32_t rep_ms; // an actuation key held: its last step
#endif
} ui;

ROOM_COLD void soul_live_init(void) {
  memset(&ui, 0, sizeof(ui));
  ui.note_key = 255;
  memset(ui.fl_key, 255, sizeof(ui.fl_key));
  soul_live_quiet();
  soul_floor_init();
  soul_rest_restart();
}

void soul_live_quiet(void) {
  ui.profile = eeconfig->current_profile;
  ui.profile_ms = timer_read() - LIVE_PROFILE_MS;
  ui.pick = false;
}

static void live_note(uint8_t note, uint8_t key) {
  ui.note = note;
  ui.note_key = key;
  ui.note_ms = timer_read();
}

void soul_live_changed(uint8_t key, int8_t dir) {
  ui.fl_key[ui.fl_next] = key;
  ui.fl_dir[ui.fl_next] = dir;
  ui.fl_ms[ui.fl_next] = timer_read();
  ui.fl_next = (uint8_t)((ui.fl_next + 1) % LIVE_FLASHES);
}

static void live_reset_all(void) {
  soul_lp_reset(255);
  // Saved at once (the next save would only come after a still moment)
  soul_lp_dirty = false;
  soul_lp_save();
}

#if SOUL_ONBOARD
//--------------------------------------------------------------------+
// 2.25: actuation and Rapid Trigger from the keyboard alone
//--------------------------------------------------------------------+

#define OB_SAVE_MS 2000   // saved this long after the last press...
#define OB_REPEAT_MS 400  // ... held this long: a step
#define OB_EVERY_MS 100   // every this often

// Steps waiting to be saved (core ob_*), for profile `profile`. They are
// written once, OB_SAVE_MS after the last press with no key down, so a run
// of presses is one write (2.25)
static struct {
  int8_t ap, rt;
  uint8_t profile;
  uint32_t ms;
} ob;

static inline bool ob_key(uint8_t keycode) {
  return keycode >= SP_ACTUATION_DEEPER && keycode <= SP_RAPID_TRIGGER_MORE;
}

// The key the number row shows: W (layer 0) if it can, else the first key
// that can (`rt`: with Rapid Trigger on). NUM_KEYS = none.
static uint8_t ob_ref(bool rt) {
  uint8_t ref = NUM_KEYS;
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    if (rt && !CURRENT_PROFILE.actuation_map[k].rt_down)
      continue;
    if (CURRENT_PROFILE.keymap[0][k] == KC_W)
      return (uint8_t)k;
    if (ref == NUM_KEYS)
      ref = (uint8_t)k;
  }
  return ref;
}

// A key's actuation with the steps waiting
static bool ob_apply(actuation_t *a) {
  return ob_move(&a->actuation_point, &a->rt_down, &a->rt_up,
                 ob.ap * OB_AP_STEP, ob.rt * OB_RT_STEP);
}

ROOM_COLD static void ob_save(void) {
  const uint8_t p = ob.profile;
  // Every key or none (a power loss halfway leaves the old map)
  const bool tx = wear_leveling_begin(2 * NUM_KEYS * sizeof(actuation_t));
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    actuation_t a = eeconfig->profiles[p].actuation_map[k];
    if (ob_apply(&a))
      EECONFIG_WRITE(profiles[p].actuation_map[k], &a);
  }
  if (tx)
    wear_leveling_commit();
  ob.ap = ob.rt = 0;
}

ROOM_COLD static void ob_step(uint8_t key, uint8_t keycode) {
  const uint8_t p = eeconfig->current_profile;
  const bool rt = keycode >= SP_RAPID_TRIGGER_LESS;
  // Refused while live learning is locked, and Rapid Trigger with no key
  // that has it on
  if (soul_learn_locked(p) || (rt && ob_ref(true) >= NUM_KEYS)) {
    ui.code = 0;
    live_note(NOTE_NO, key);
    return;
  }
  if ((ob.ap || ob.rt) && ob.profile != p)
    ob_save();
  ob.profile = p;
  const int32_t d =
      keycode == SP_ACTUATION_DEEPER || keycode == SP_RAPID_TRIGGER_LESS ? 1
                                                                         : -1;
  if (rt)
    ob.rt = ob_add(ob.rt, d);
  else
    ob.ap = ob_add(ob.ap, d);
  ob.ms = timer_read();
  live_note(rt ? NOTE_RT : NOTE_AP, key);
}

static void ob_task(uint32_t now) {
  if (ui.code && ob_key(ui.code)) {
    // Held: the readout stays, and after a moment a step every 0.1 s
    ui.note_ms = now;
    if (now - ui.down_ms >= OB_REPEAT_MS && now - ui.rep_ms >= OB_EVERY_MS) {
      ui.rep_ms = now;
      ob_step(ui.key, ui.code);
    }
    return;
  }
  if (!(ob.ap || ob.rt) || now - ob.ms < OB_SAVE_MS)
    return;
  for (uint32_t k = 0; k < NUM_KEYS; k++)
    if (key_matrix[k].is_pressed)
      return;
  ob_save();
}

// The digit 0..9 that `key` types on layer 0 (10 = none)
static uint8_t ob_digit(uint8_t key) {
  const uint8_t kc = CURRENT_PROFILE.keymap[0][key];
  return kc >= KC_1 && kc <= KC_9 ? (uint8_t)(kc - KC_1 + 1)
         : kc == KC_0             ? 0
                                  : 10;
}
#endif

void soul_live_press(uint8_t key, uint8_t keycode) {
  const uint8_t p = eeconfig->current_profile;
  ui.code = 0;
  switch (keycode) {
  case SP_MISCLICK: {
    // The last key that fired early (not this one) one step stricter
    uint8_t kind, value;
    soul_misclick(255, key, &kind, &value);
    break;
  }
  case SP_MISSED: {
    uint8_t value;
    soul_missed(key, &value);
    break;
  }
  case SP_STRICTER:
  case SP_LOOSER: {
    // Every key of this profile one step (kept with the profile)
    const int32_t t =
        soul_learn_trim(p) + (keycode == SP_STRICTER ? 1 : -1);
    if (t >= -LP_TRIM_MAX && t <= LP_TRIM_MAX)
      soul_learn_set(p, soul_learn_locked(p), t);
    live_note(NOTE_TRIM, key);
    break;
  }
#if SOUL_ONBOARD
  case SP_ACTUATION_DEEPER ... SP_RAPID_TRIGGER_MORE:
    ui.key = key;
    ui.code = keycode;
    ui.down_ms = ui.rep_ms = timer_read();
    ui.hold_done = false;
    ob_step(key, keycode);
    break;
#endif
  case SP_LEARN_RESET:
    if (ui.pick) {
      // Pressed again while waiting for a key: cancel
      ui.pick = false;
      live_note(NOTE_CANCEL, key);
      break;
    }
    // fall through
  case SP_LEARN:
  case SP_NOISE_CHECK:
    ui.key = key;
    ui.code = keycode;
    ui.down_ms = timer_read();
    ui.hold_done = false;
    if (keycode == SP_NOISE_CHECK)
      // A fresh measurement while it is held (the lights cover the board,
      // so the LED line is quiet meanwhile)
      for (uint32_t i = 0; i < NUM_KEYS; i++)
        soul_noise_reset(&soul_noise[i]);
    break;
  case SP_RTP_PLUS:
    // A reset still waiting for its key must not survive the floor check
    ui.pick = false;
    soul_floor_press(key);
    break;
  default:
    break;
  }
}

void soul_live_release(uint8_t key, uint8_t keycode) {
  if (keycode == SP_RTP_PLUS) {
    soul_floor_release(key);
    return;
  }
  if (!ui.code || keycode != ui.code || key != ui.key)
    return;
  const uint8_t p = eeconfig->current_profile;
  if (!ui.hold_done && timer_read() - ui.down_ms < LIVE_TAP_MS) {
    if (keycode == SP_LEARN) {
      // Live learning on / off in this profile (the lock stays as it is)
      const uint8_t v = soul_lowest_saved() ? 0 : 1;
      wear_leveling_write(SOUL_SETTINGS_OFFSET +
                              offsetof(soul_settings_t, lowest) + p,
                          &v, 1);
      live_note(v ? NOTE_ON : NOTE_OFF, key);
    } else if (keycode == SP_LEARN_RESET) {
      ui.pick = true;
      ui.pick_ms = timer_read();
    }
  }
  ui.code = 0;
}

void soul_live_task(void) {
  live_plain_refresh();
  soul_floor_task();
  soul_rest_task();
  const uint32_t now = timer_read();
#if SOUL_ONBOARD
  ob_task(now);
#endif
  if (eeconfig->current_profile != ui.profile) {
    ui.profile = eeconfig->current_profile;
    ui.profile_ms = now;
    ui.pick = false;
  }
  if (ui.pick && now - ui.pick_ms > LIVE_PICK_MS)
    ui.pick = false;
  if (!ui.code || ui.hold_done)
    return;
  const uint32_t held = now - ui.down_ms;
  const uint8_t p = eeconfig->current_profile;
  if (ui.code == SP_LEARN && held >= LIVE_LOCK_MS && soul_lowest_saved()) {
    // Lock / unlock: keep using what was learned, stop changing it
    const bool lock = !soul_learn_locked(p);
    soul_learn_set(p, lock, soul_learn_trim(p));
    live_note(lock ? NOTE_LOCK : NOTE_UNLOCK, ui.key);
    ui.hold_done = true;
  } else if (ui.code == SP_LEARN_RESET && held >= LIVE_RESET_ALL_MS) {
    live_reset_all();
    live_note(NOTE_RESET_ALL, ui.key);
    ui.hold_done = true;
  }
}

bool soul_live_capture(uint8_t key) {
  // A learn reset waiting for its key runs before the floor check, so the
  // check cannot take that key and leave the reset pending.
  if (ui.pick) {
    const uint8_t kc = layout_current_keycode(key);
    if (kc == KC_ESCAPE) {
      ui.pick = false;
      live_note(NOTE_CANCEL, key);
      return true;
    }
    // Layer and menu keys work as usual (SP_LEARN_RESET itself cancels)
    if (kc < SP_TO_MIN) {
      ui.pick = false;
      soul_lp_reset(key);
      live_note(NOTE_RESET_KEY, key);
      return true;
    }
  }
  if (soul_floor_capture(key))
    return true;
  return false;
}

//--------------------------------------------------------------------+
// Lights
//--------------------------------------------------------------------+

static bool live_flashing(uint8_t key, int8_t *dir) {
  const uint32_t now = timer_read();
  for (uint32_t i = 0; i < LIVE_FLASHES; i++)
    if (ui.fl_key[i] < NUM_KEYS && (key == 255 || ui.fl_key[i] == key)) {
      if (now - ui.fl_ms[i] < LIVE_FLASH_MS) {
        *dir = ui.fl_dir[i];
        return true;
      }
      if (key == 255)
        ui.fl_key[i] = 255; // over
    }
  return false;
}

bool soul_live_lit(void) {
  const uint32_t now = timer_read();
  int8_t dir;
  return ui.code || ui.pick || soul_floor_lit() || soul_rest_lit() ||
         (ui.note && now - ui.note_ms < LIVE_NOTE_MS) ||
         now - ui.profile_ms < LIVE_PROFILE_MS || live_flashing(255, &dir);
}

static bool live_rgb(uint8_t rgb[3], uint8_t r, uint8_t g, uint8_t b) {
  rgb[0] = r;
  rgb[1] = g;
  rgb[2] = b;
  return true;
}

// The digit key 1..9 that `key` sends on layer 0 (0 = none)
static uint8_t live_digit(uint8_t key) {
  const uint8_t kc = CURRENT_PROFILE.keymap[0][key];
  return kc >= KC_1 && kc <= KC_9 ? (uint8_t)(kc - KC_1 + 1) : 0;
}

bool soul_live_paint(uint8_t key, uint8_t rgb[3]) {
  if (soul_floor_paint(key, rgb))
    return true;
  if (soul_rest_paint(key, rgb))
    return true;
  const uint32_t now = timer_read();
  const uint32_t held = now - ui.down_ms;
  const uint8_t p = eeconfig->current_profile;
  const bool on = soul_lowest_saved(), locked = soul_learn_locked(p);
  // 1. Views while a menu key is held
  if (ui.code == SP_LEARN && held >= LIVE_TAP_MS) {
    if (key == ui.key)
      // The key itself: white = learning, yellow = locked, dim red = off
      return !on ? live_rgb(rgb, 60, 0, 0)
             : locked ? live_rgb(rgb, 160, 120, 0)
                      : live_rgb(rgb, 140, 140, 140);
    if (!on)
      return live_rgb(rgb, 12, 12, 12);
    // How strict each key plays now: green (loosest step) .. red
    // (strictest), purple = fires only at its firm point
    const uint8_t s = lp_trim_step(soul_lp_learned[key].speed, soul_learn_trim(p));
    if (s > LP_SPEED_MAX)
      return live_rgb(rgb, 110, 0, 160);
    const uint8_t r = (uint8_t)(s * 160u / LP_SPEED_MAX);
    return live_rgb(rgb, r, (uint8_t)(160 - r), 0);
  }
  if (ui.code == SP_NOISE_CHECK) {
    // Noise at rest, peak-to-peak ADC counts since the key went down: green
    // quiet, yellow, orange, red = can fire at the lowest point
    const uint8_t n = soul_noise_p2p(&soul_noise[key]);
    return n == 0   ? live_rgb(rgb, 10, 10, 10)
           : n < 6  ? live_rgb(rgb, 0, 150, 0)
           : n < 12 ? live_rgb(rgb, 140, 140, 0)
           : n < 20 ? live_rgb(rgb, 170, 60, 0)
                    : live_rgb(rgb, 200, 0, 0);
  }
  if (ui.code == SP_LEARN_RESET && held >= LIVE_TAP_MS)
    // Count-down to reset every key: red, brighter as the time runs
    return live_rgb(rgb, (uint8_t)(40 + 160 * M_MIN(held, LIVE_RESET_ALL_MS) /
                                            LIVE_RESET_ALL_MS),
                    0, 0);
  if (ui.pick)
    return live_rgb(rgb, 30, 30, 30); // press the key to reset
  // 2. What the last action did
  if (ui.note && now - ui.note_ms < LIVE_NOTE_MS) {
    if (ui.note == NOTE_RESET_ALL)
      return live_rgb(rgb, 0, 160, 0); // every key forgot: whole board green
#if SOUL_ONBOARD
    if (ui.note == NOTE_AP || ui.note == NOTE_RT) {
      // The W key's value as it is now (steps waiting included) on the
      // number row, two digits: actuation 1.8 mm = 1 white, 8 blue; Rapid
      // Trigger 0.15 mm = 1 white, 5 blue; one key both = purple
      const uint8_t dg = ob_digit(key);
      if (dg < 10) {
        const bool rt = ui.note == NOTE_RT;
        actuation_t a = CURRENT_PROFILE.actuation_map[ob_ref(rt) % NUM_KEYS];
        ob_apply(&a);
        const uint8_t v = rt ? ob_readout(a.rt_down, 10)
                             : ob_readout(a.actuation_point, 100);
        const bool hi = dg == v / 10, lo = dg == v % 10;
        return hi && lo ? live_rgb(rgb, 120, 0, 200)
               : hi     ? live_rgb(rgb, 140, 140, 140)
               : lo     ? live_rgb(rgb, 0, 60, 220)
                        : live_rgb(rgb, 0, 0, 0);
      }
      return false; // the rest (this key too) as they are
    }
#endif
    if (ui.note == NOTE_TRIM) {
      // Digits 1..9 show the trim: 5 white, stricter red to the right,
      // looser green to the left
      const int32_t pos = (int32_t)live_digit(key) - 5, t = soul_learn_trim(p);
      if (pos >= -4 && pos <= 4)
        return pos == 0                        ? live_rgb(rgb, 120, 120, 120)
               : pos > 0 && pos <= t           ? live_rgb(rgb, 200, 0, 0)
               : pos < 0 && pos >= t           ? live_rgb(rgb, 0, 200, 0)
                                               : live_rgb(rgb, 0, 0, 0);
    } else if (key == ui.note_key) {
      switch (ui.note) {
      case NOTE_ON:
      case NOTE_UNLOCK:
        return live_rgb(rgb, 140, 140, 140);
      case NOTE_OFF:
        return live_rgb(rgb, 60, 0, 0);
      case NOTE_LOCK:
        return live_rgb(rgb, 160, 120, 0);
      case NOTE_RESET_KEY:
        return live_rgb(rgb, 0, 160, 0);
      case NOTE_CANCEL:
        return live_rgb(rgb, 60, 60, 60);
      default: // refused (locked)
        return live_rgb(rgb, 200, 0, 0);
      }
    }
  }
  // 3. The profile number after a switch: white, green while learning,
  // yellow while locked
  if (now - ui.profile_ms < LIVE_PROFILE_MS && live_digit(key) == p + 1)
    return !on ? live_rgb(rgb, 140, 140, 140)
           : locked ? live_rgb(rgb, 160, 120, 0)
                    : live_rgb(rgb, 0, 160, 0);
  // 4. A key that just got stricter (red) or looser (green)
  int8_t dir;
  if (live_flashing(key, &dir))
    return dir > 0 ? live_rgb(rgb, 200, 0, 0) : live_rgb(rgb, 0, 200, 0);
  return false;
}

#endif
#endif
