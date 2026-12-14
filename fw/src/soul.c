/*
 * Soul: dead zones, Intent Trigger and Key Print for libhmk boards.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 *
 * The logic lives in core/soul_core.c (tested on the PC with `make -C core
 * test`); this file stores the settings and answers the control app.
 */
#include "soul.h"

#if defined(SOUL_SETTINGS_OFFSET)

#include "eeconfig.h"
#include "hardware/hardware.h"
#include "matrix.h"
#include "wear_leveling.h"
#include "layout.h"
#include "advanced_keys.h"

#include <string.h>

_Static_assert(sizeof(eeconfig_t) <= SOUL_SETTINGS_OFFSET,
               "libhmk settings run into the Soul settings");
_Static_assert(SOUL_SETTINGS_OFFSET + sizeof(soul_settings_t) <= WL_VIRTUAL_SIZE,
               "Soul settings do not fit the settings space");

const soul_settings_t *soul_settings;
key_print_t soul_kp;
soul_bump_t soul_bump;

#define SOUL_WRITE(field, value, len)                                          \
  wear_leveling_write(SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, field), \
                      value, len)

//--------------------------------------------------------------------+
// Time
//--------------------------------------------------------------------+

uint32_t soul_now_us(void) {
  static uint32_t last_cycles, us, rem;
  const uint32_t cycles = board_cycle_count();
  // Unsigned difference is right across the counter wrap; called every scan,
  // so the gap is always far below 25 s
  rem += cycles - last_cycles;
  last_cycles = cycles;
  const uint32_t per_us = F_CPU / 1000000;
  us += rem / per_us;
  rem %= per_us;
  return us;
}

//--------------------------------------------------------------------+
// Settings
//--------------------------------------------------------------------+

static const uint8_t default_pairs[SOUL_NUM_PAIRS][2] = {
#if defined(SOUL_KEY_A) && defined(SOUL_KEY_D)
    {SOUL_KEY_A, SOUL_KEY_D},
#else
    {255, 255},
#endif
#if defined(SOUL_KEY_W) && defined(SOUL_KEY_S)
    {SOUL_KEY_W, SOUL_KEY_S},
#else
    {255, 255},
#endif
    {255, 255},
    {255, 255},
};

static void soul_load_pairs(void) {
  for (uint8_t p = 0; p < SOUL_NUM_PAIRS; p++)
    kp_set_pair(&soul_kp, p, soul_settings->pairs[p][0],
                soul_settings->pairs[p][1]);
}

bool soul_reset(void) {
  static const soul_key_t def = SOUL_KEY_DEFAULT;
  bool ok = true;
  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    for (uint32_t i = 0; i < NUM_KEYS; i++)
      ok &= SOUL_WRITE(keys[p][i], &def, sizeof(def));
  ok &= SOUL_WRITE(pairs, default_pairs, sizeof(default_pairs));
  const uint16_t size = sizeof(soul_settings_t);
  const uint16_t version = SOUL_SETTINGS_VERSION;
  const uint32_t magic = SOUL_MAGIC;
  ok &= SOUL_WRITE(size, &size, sizeof(size));
  ok &= SOUL_WRITE(version, &version, sizeof(version));
  // Magic last: a reset cut short by a power loss is redone at the next boot
  ok &= SOUL_WRITE(magic, &magic, sizeof(magic));
  soul_load_pairs();
  return ok;
}

void soul_init(void) {
  soul_settings = (const soul_settings_t *)&wl_cache[SOUL_SETTINGS_OFFSET];
  kp_init(&soul_kp);
  if (soul_settings->magic != SOUL_MAGIC ||
      soul_settings->version != SOUL_SETTINGS_VERSION ||
      soul_settings->size != sizeof(soul_settings_t))
    soul_reset();
  else
    soul_load_pairs();
}

//--------------------------------------------------------------------+
// Commands
//--------------------------------------------------------------------+

enum {
  SOUL_CMD_INFO = 0xC0,
  SOUL_CMD_GET_KEYS,
  SOUL_CMD_SET_KEYS,
  SOUL_CMD_KEY_PRINT,
  SOUL_CMD_KP_STATS,
  SOUL_CMD_KP_SUGGEST,
  SOUL_CMD_KP_APPLY,
  SOUL_CMD_PAIRS,
  SOUL_CMD_RESET,
  SOUL_CMD_APPLY_SOCD,
  SOUL_CMD_LIVE,
  SOUL_CMD_SOCD_STATE,
};

#define KEYS_PER_PACKET 10
#define STATS_PER_PACKET 6
#define SUGGEST_PER_PACKET 7
#define LIVE_PER_PACKET 31

static void put16(uint8_t *p, uint32_t v) {
  v = v > 0xFFFF ? 0xFFFF : v;
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

// Write (or remove) a Null Bind (SOCD) advanced key for a Key Print pair, on
// the base layer. Reuses the pair's existing Null Bind, else the first free
// advanced key slot.
static bool soul_apply_socd(uint8_t profile, uint8_t slot, uint8_t mode,
                            uint8_t *written) {
  if (profile >= NUM_PROFILES || slot >= SOUL_NUM_PAIRS)
    return false;
  const uint8_t a = soul_settings->pairs[slot][0];
  const uint8_t b = soul_settings->pairs[slot][1];
  if (a >= NUM_KEYS || b >= NUM_KEYS)
    return false;
  if (mode == KP_SOCD_UNKNOWN) {
    mode = kp_pair_socd(&soul_kp.pairs[slot]);
    if (mode == KP_SOCD_UNKNOWN)
      return false; // not enough recorded yet
  }
  if (mode != KP_SOCD_NONE && mode != KP_SOCD_LAST && mode != KP_SOCD_DEEPER)
    return false;

  const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
  uint32_t idx = NUM_ADVANCED_KEYS, free_idx = NUM_ADVANCED_KEYS;
  for (uint32_t i = 0; i < NUM_ADVANCED_KEYS; i++) {
    if (aks[i].type == AK_TYPE_NULL_BIND && aks[i].layer == 0 &&
        ((aks[i].key == a && aks[i].null_bind.secondary_key == b) ||
         (aks[i].key == b && aks[i].null_bind.secondary_key == a))) {
      idx = i;
      break;
    }
    if (aks[i].type == AK_TYPE_NONE && free_idx == NUM_ADVANCED_KEYS)
      free_idx = i;
  }
  if (idx == NUM_ADVANCED_KEYS) {
    if (mode == KP_SOCD_NONE) {
      *written = KP_SOCD_NONE; // nothing to remove
      return true;
    }
    idx = free_idx;
  }
  if (idx == NUM_ADVANCED_KEYS)
    return false; // every advanced key slot is in use

  advanced_key_t ak;
  memset(&ak, 0, sizeof(ak));
  if (mode != KP_SOCD_NONE) {
    ak.layer = 0;
    ak.key = a;
    ak.type = AK_TYPE_NULL_BIND;
    ak.null_bind.secondary_key = b;
    ak.null_bind.behavior =
        mode == KP_SOCD_DEEPER ? NB_BEHAVIOR_DISTANCE : NB_BEHAVIOR_LAST;
    ak.null_bind.bottom_out_point = 0;
  }
  if (profile == eeconfig->current_profile)
    advanced_key_clear();
  const bool ok = EECONFIG_WRITE_N(profiles[profile].advanced_keys[idx], &ak,
                                   sizeof(ak));
  if (profile == eeconfig->current_profile)
    layout_load_advanced_keys();
  *written = mode;
  return ok;
}

bool soul_command(const uint8_t *in, uint8_t *out, bool *handled) {
  *handled = true;
  switch (in[0]) {
  case SOUL_CMD_INFO: {
    // [1..4] "SOUL" [5] settings version [6] keys [7] profiles [8] pairs
    // [9] Key Print running [10..13] Key Print seconds [14..15] bump guard
    // trips [16] bump guard active [17] Ultra Click point [18..19] travel um
    memcpy(&out[1], "SOUL", 4);
    out[5] = SOUL_SETTINGS_VERSION;
    out[6] = NUM_KEYS;
    out[7] = NUM_PROFILES;
    out[8] = SOUL_NUM_PAIRS;
    out[9] = soul_kp.running;
    const uint32_t secs =
        soul_kp.running ? (soul_now_us() - soul_kp.started_us) / 1000000 : 0;
    memcpy(&out[10], &secs, 4);
    put16(&out[14], soul_bump.trips);
    out[16] = soul_bump.active;
    out[17] = SOUL_ULTRA_POINT;
    put16(&out[18], SOUL_TRAVEL_UM);
    return true;
  }
  case SOUL_CMD_GET_KEYS: {
    // in: [1] profile [2] offset; out: [1..60] up to 10 keys
    const uint8_t profile = in[1], offset = in[2];
    if (profile >= NUM_PROFILES || offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(KEYS_PER_PACKET, NUM_KEYS - offset);
    memcpy(&out[1], &soul_settings->keys[profile][offset],
           n * sizeof(soul_key_t));
    return true;
  }
  case SOUL_CMD_SET_KEYS: {
    // in: [1] profile [2] offset [3] len [4..63] keys
    const uint8_t profile = in[1], offset = in[2], len = in[3];
    if (profile >= NUM_PROFILES || offset >= NUM_KEYS ||
        len > KEYS_PER_PACKET || len > NUM_KEYS - offset)
      return false;
    soul_key_t keys[KEYS_PER_PACKET];
    memcpy(keys, &in[4], len * sizeof(soul_key_t));
    for (uint32_t i = 0; i < len; i++) {
      // Keep the dead zones from covering the whole travel
      if ((uint32_t)keys[i].top_dz + keys[i].bottom_dz > 200)
        return false;
      keys[i].flags &= SOUL_KEY_FLAGS;
    }
    return SOUL_WRITE(keys[profile][offset], keys, len * sizeof(soul_key_t));
  }
  case SOUL_CMD_KEY_PRINT: {
    // in: [1] 0 stop (the numbers stay readable), 1 start a new recording
    if (in[1] == 0)
      kp_stop(&soul_kp);
    else if (in[1] == 1)
      kp_start(&soul_kp, soul_now_us());
    else
      return false;
    out[1] = soul_kp.running;
    return true;
  }
  case SOUL_CMD_KP_STATS: {
    // in: [1] offset; out: [1..60] up to 6 x kp_summary_t
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(STATS_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++)
      kp_summary(&soul_kp, (uint8_t)(offset + i),
                 (kp_summary_t *)&out[1 + i * sizeof(kp_summary_t)]);
    return true;
  }
  case SOUL_CMD_KP_SUGGEST: {
    // in: [1] offset; out: up to 7 x (ok, kp_suggestion_t)
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(SUGGEST_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++) {
      uint8_t *p = &out[1 + i * (1 + sizeof(kp_suggestion_t))];
      p[0] = kp_suggest(&soul_kp, (uint8_t)(offset + i),
                        (kp_suggestion_t *)&p[1]);
    }
    return true;
  }
  case SOUL_CMD_KP_APPLY: {
    // in: [1] profile [2..10] bitmap of keys (68 bits) [11] bit 0: also turn
    // Intent Trigger on; out: [1] keys changed. Writes each picked key's
    // suggested actuation (the firm point), Rapid Trigger and Intent Trigger
    // numbers; keys without enough strokes are left alone.
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES)
      return false;
    uint8_t changed = 0;
    bool ok = true;
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      if (!(in[2 + i / 8] & (1u << (i % 8))))
        continue;
      kp_suggestion_t s;
      if (!kp_suggest(&soul_kp, (uint8_t)i, &s))
        continue;
      actuation_t a = eeconfig->profiles[profile].actuation_map[i];
      a.actuation_point = s.actuation;
      a.rt_down = s.rt_down;
      a.rt_up = s.rt_up;
      ok &= EECONFIG_WRITE(profiles[profile].actuation_map[i], &a);
      soul_key_t k = soul_settings->keys[profile][i];
      k.it_speed = s.it_speed;
      k.it_point = s.it_point;
      k.it_lift = s.it_lift;
      if (in[11] & 1)
        k.flags |= SOUL_KEY_INTENT;
      ok &= SOUL_WRITE(keys[profile][i], &k, sizeof(k));
      changed++;
    }
    out[1] = changed;
    return ok;
  }
  case SOUL_CMD_PAIRS: {
    // in: [1] 0 get, 1 set; [2..9] 4 x (a, b) when setting
    // out: 4 x [a, b, changes(2), overlaps(2), avg overlap ms(2), avg gap ms(2),
    //           SOCD advice (KP_SOCD_*)]
    if (in[1] == 1) {
      uint8_t pairs[SOUL_NUM_PAIRS][2];
      memcpy(pairs, &in[2], sizeof(pairs));
      for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++)
        if ((pairs[p][0] >= NUM_KEYS || pairs[p][1] >= NUM_KEYS ||
             pairs[p][0] == pairs[p][1]) &&
            !(pairs[p][0] == 255 && pairs[p][1] == 255))
          return false;
      if (!SOUL_WRITE(pairs, pairs, sizeof(pairs)))
        return false;
      soul_load_pairs();
    } else if (in[1] != 0)
      return false;
    for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
      const kp_pair_t *pr = &soul_kp.pairs[p];
      uint8_t *o = &out[1 + p * 11];
      o[0] = pr->a;
      o[1] = pr->b;
      put16(&o[2], pr->changes);
      put16(&o[4], pr->overlaps);
      put16(&o[6], pr->overlaps ? pr->sum_overlap_ms / pr->overlaps : 0);
      const uint32_t gaps = pr->changes - pr->overlaps;
      put16(&o[8], gaps ? pr->sum_gap_ms / gaps : 0);
      o[10] = kp_pair_socd(pr);
    }
    return true;
  }
  case SOUL_CMD_RESET:
    return soul_reset();
  case SOUL_CMD_APPLY_SOCD:
    // in: [1] profile [2] pair slot [3] KP_SOCD_NONE / LAST / DEEPER, or
    // KP_SOCD_UNKNOWN = use Key Print's advice; out: [1] what was written
    return soul_apply_socd(in[1], in[2], in[3], &out[1]);
  case SOUL_CMD_SOCD_STATE: {
    // in: [1] profile; out: per pair [2 x key, SOCD on the keyboard now:
    // 0 off, 1 last input wins, 2 deeper key wins, 3 another Null Bind]
    const uint8_t profile = in[1];
    if (profile >= NUM_PROFILES)
      return false;
    const advanced_key_t *aks = eeconfig->profiles[profile].advanced_keys;
    for (uint32_t p = 0; p < SOUL_NUM_PAIRS; p++) {
      const uint8_t a = soul_settings->pairs[p][0];
      const uint8_t b = soul_settings->pairs[p][1];
      uint8_t state = 0;
      for (uint32_t i = 0; a < NUM_KEYS && b < NUM_KEYS && i < NUM_ADVANCED_KEYS; i++)
        if (aks[i].type == AK_TYPE_NULL_BIND && aks[i].layer == 0 &&
            ((aks[i].key == a && aks[i].null_bind.secondary_key == b) ||
             (aks[i].key == b && aks[i].null_bind.secondary_key == a))) {
          state = aks[i].null_bind.behavior == NB_BEHAVIOR_LAST       ? 1
                  : aks[i].null_bind.behavior == NB_BEHAVIOR_DISTANCE ? 2
                                                                      : 3;
          break;
        }
      out[1 + p * 3] = a;
      out[2 + p * 3] = b;
      out[3 + p * 3] = state;
    }
    return true;
  }
  case SOUL_CMD_LIVE: {
    // in: [1] offset; out: up to 31 x [travel after dead zones, state bits:
    // 0 pressed, 1 fired by Intent Trigger, 2 moving fast, 3 bump guard]
    const uint8_t offset = in[1];
    if (offset >= NUM_KEYS)
      return false;
    const uint32_t n = M_MIN(LIVE_PER_PACKET, NUM_KEYS - offset);
    for (uint32_t i = 0; i < n; i++) {
      const uint32_t k = offset + i;
      out[1 + i * 2] = key_matrix[k].distance;
      out[2 + i * 2] = (uint8_t)(key_matrix[k].is_pressed |
                                 (intent_state[k].pressed && intent_state[k].by_intent) << 1 |
                                 intent_state[k].fast << 2 | soul_bump.active << 3);
    }
    return true;
  }
  default:
    *handled = false;
    return false;
  }
}

#endif
