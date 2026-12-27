/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

#include "eeconfig.h"

#include "hardware/hardware.h"
#include "keycodes.h"
#include "migration.h"
#if defined(EECONFIG_SCRATCH_NOISE)
#include "soul.h"
#endif

const eeconfig_t *eeconfig;

// Default configuration values
static eeconfig_options_t default_options = DEFAULT_OPTIONS;
static eeconfig_calibration_t default_calibration = DEFAULT_CALIBRATION;
#if defined(RGB_NUM_LEDS)
static const eeconfig_rgb_t default_rgb = DEFAULT_RGB;
#endif
#if defined(SOUL_AT32_UNIVERSAL)
// The default keymap comes from the wiring block the key finder wrote
#include "soul_at32.h"
#elif defined(SOUL_BOARD_BLOCK)
// The default keymap comes from the board block the Soul HE program filled in
#include "soul_board.h"
_Static_assert(NUM_LAYERS <= SOUL_BOARD_LAYERS, "board block layers");
#elif defined(DEFAULT_KEYMAP)
// The same keymap for every profile
static const uint8_t default_keymap[NUM_LAYERS][NUM_KEYS] = DEFAULT_KEYMAP;
#else
static const uint8_t default_keymaps[NUM_PROFILES][NUM_LAYERS][NUM_KEYS] =
    DEFAULT_KEYMAPS;
#endif
static const macro_node_t default_macro = {
    .keycode = KC_NO,
    .action = MACRO_ACTION_NONE,
    .delay = 0,
    .next = MACRO_NODE_NONE,
};
// (Filled in by eeconfig_default_profile: with values here, all of it, nearly
// 2 KB of zeros, would sit in flash as well)
#if defined(SA_RAM_SHARED)
// (Short of RAM: in memory the scan does not need, src/soul_at32.c. Made anew
// each time it is asked for)
#define default_profile (*(eeconfig_profile_t *)sa_scratch())
#elif defined(EECONFIG_SCRATCH_NOISE)
// (Short of RAM: in the memory of the measured noise, which starts again after
// it. Made anew each time it is asked for, only from the main loop)
_Static_assert(sizeof(soul_noise) >= sizeof(eeconfig_profile_t), "too small");
#define default_profile (*(eeconfig_profile_t *)(void *)soul_noise)
#else
static eeconfig_profile_t default_profile;
#endif

// Optional default macros and advanced keys from keyboard.json (scripts/make.py)
#if defined(DEFAULT_MACRO_NODES)
static const macro_node_t default_macro_nodes[] = DEFAULT_MACRO_NODES;
_Static_assert(M_ARRAY_SIZE(default_macro_nodes) <= NUM_MACRO_NODES,
               "Too many default macro nodes");
#endif
#if defined(DEFAULT_ADVANCED_KEYS)
static const advanced_key_t default_advanced_keys[] = DEFAULT_ADVANCED_KEYS;
_Static_assert(M_ARRAY_SIZE(default_advanced_keys) <= NUM_ADVANCED_KEYS,
               "Too many default advanced keys");
#endif

static void eeconfig_default_actuations(void) {
  // Update default profile with its default values
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    default_profile.actuation_map[i].actuation_point = DEFAULT_ACTUATION_POINT;
#if defined(DEFAULT_RT_DOWN)
    // Rapid Trigger on every key out of the box
    default_profile.actuation_map[i].rt_down = DEFAULT_RT_DOWN;
    default_profile.actuation_map[i].rt_up = DEFAULT_RT_UP;
#endif
  }
#if defined(DEFAULT_KEY_ACTUATIONS)
  // Per-key actuation and Rapid Trigger from keyboard.json (scripts/make.py)
  static const struct {
    uint8_t key;
    actuation_t actuation;
  } key_actuations[] = DEFAULT_KEY_ACTUATIONS;
  for (uint32_t i = 0; i < M_ARRAY_SIZE(key_actuations); i++)
    default_profile.actuation_map[key_actuations[i].key] =
        key_actuations[i].actuation;
#endif
}

const eeconfig_profile_t *eeconfig_default_profile(uint8_t profile) {
#if defined(SA_RAM_SHARED) || defined(EECONFIG_SCRATCH_NOISE)
  memset(&default_profile, 0, sizeof(default_profile));
  eeconfig_default_actuations();
#endif
  default_profile.gamepad_options =
      (gamepad_options_t)DEFAULT_GAMEPAD_OPTIONS;
  default_profile.tick_rate = DEFAULT_TICK_RATE;
#if defined(SOUL_AT32_UNIVERSAL)
  (void)profile;
  {
    // Layers 0 and 1 from the block, the rest pass through; nothing at all
    // before the wiring is known
    const sa_block_t *b = sa_block_written();
    for (uint32_t l = 0; l < NUM_LAYERS; l++)
      for (uint32_t k = 0; k < NUM_KEYS; k++)
        default_profile.keymap[l][k] =
            !b || k >= b->num_keys ? KC_NO
            : l < SA_LAYERS        ? b->keymap[l][k]
                                   : KC_TRANSPARENT;
  }
#elif defined(SOUL_BOARD_BLOCK)
  (void)profile;
  for (uint32_t l = 0; l < NUM_LAYERS; l++)
    memcpy(default_profile.keymap[l], soul_board.keymap[l], NUM_KEYS);
#elif defined(DEFAULT_KEYMAP)
  (void)profile;
  memcpy(default_profile.keymap, default_keymap, sizeof(default_profile.keymap));
#else
  memcpy(default_profile.keymap, default_keymaps[profile],
         sizeof(default_profile.keymap));
#endif
  for (uint32_t i = 0; i < NUM_MACRO_NODES; i++)
    default_profile.macros[i] = default_macro;
#if defined(DEFAULT_MACRO_NODES)
  memcpy(default_profile.macros, default_macro_nodes,
         sizeof(default_macro_nodes));
#endif
#if defined(DEFAULT_ADVANCED_KEYS)
  memcpy(default_profile.advanced_keys, default_advanced_keys,
         sizeof(default_advanced_keys));
#endif
  return &default_profile;
}

static bool eeconfig_write_default_profile(uint8_t profile) {
  if (profile >= NUM_PROFILES)
    return false;

#if defined(EECONFIG_SCRATCH_NOISE)
  const bool ok =
      EECONFIG_WRITE(profiles[profile], eeconfig_default_profile(profile));
  for (uint32_t i = 0; i < SOUL_NOISE_KEYS; i++)
    soul_noise_reset(&soul_noise[i]);
  return ok;
#else
  return EECONFIG_WRITE(profiles[profile], eeconfig_default_profile(profile));
#endif
}

static bool eeconfig_is_latest_version(void) {
  return eeconfig->magic_start == EECONFIG_MAGIC_START &&
         eeconfig->magic_end == EECONFIG_MAGIC_END &&
         eeconfig->version == EECONFIG_VERSION;
}

bool eeconfig_actuation_fix(actuation_t *a) {
  const actuation_t before = *a;
  // Read as a byte: a `bool` holding anything but 0 or 1 is not one
  const uint8_t continuous =
      ((const uint8_t *)a)[offsetof(actuation_t, continuous)];
  a->actuation_point = M_MIN(M_MAX(a->actuation_point, EECONFIG_ACTUATION_MIN),
                             EECONFIG_ACTUATION_MAX);
  ((uint8_t *)a)[offsetof(actuation_t, continuous)] = continuous != 0;
  return memcmp(&before, a, sizeof(before)) != 0;
}

bool eeconfig_calibration_ok(const eeconfig_calibration_t *c) {
  return c->initial_rest_value <= ADC_MAX_VALUE &&
         c->initial_bottom_out_threshold >= EECONFIG_CALIBRATION_MIN_THRESHOLD &&
         c->initial_bottom_out_threshold <= ADC_MAX_VALUE;
}

/**
 * @brief Put right the values a damaged entry (a power loss in the middle of
 * a write on an older build, a bad value from an older configurator) left
 * out of range
 *
 * Only what is wrong is rewritten, each value on its own: a damaged
 * actuation (Continuous neither 0 nor 1, as when its last bytes read 0xFF)
 * goes back to the key's default, the rest is clamped into range. Nothing is
 * written when all is well.
 *
 * @return None
 */
static void eeconfig_repair(void) {
  if (!eeconfig_calibration_ok(&eeconfig->calibration))
    EECONFIG_WRITE(calibration, &default_calibration);
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (eeconfig->bottom_out_threshold[i] > ADC_MAX_VALUE) {
      // A key that could never reach its bottom-out: learned again
      const uint16_t none = 0;
      EECONFIG_WRITE(bottom_out_threshold[i], &none);
    }

  if (eeconfig->active_profiles < 1 || eeconfig->active_profiles > NUM_PROFILES) {
    const uint8_t n = DEFAULT_ACTIVE_PROFILES;
    EECONFIG_WRITE(active_profiles, &n);
  }
  if (eeconfig->active_layers < 1 || eeconfig->active_layers > NUM_LAYERS) {
    const uint8_t n = DEFAULT_ACTIVE_LAYERS;
    EECONFIG_WRITE(active_layers, &n);
  }
  if (eeconfig->current_profile >= eeconfig->active_profiles) {
    const uint8_t p = 0;
    EECONFIG_WRITE(current_profile, &p);
  }
  if (eeconfig->last_non_default_profile >= NUM_PROFILES) {
    const uint8_t p = M_MIN(1, NUM_PROFILES - 1);
    EECONFIG_WRITE(last_non_default_profile, &p);
  }

  for (uint32_t p = 0; p < NUM_PROFILES; p++)
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const actuation_t *now = &eeconfig->profiles[p].actuation_map[i];
      actuation_t a = *now;
      const uint8_t continuous =
          ((const uint8_t *)now)[offsetof(actuation_t, continuous)];
      if (continuous > 1)
        // Nothing writes anything but 0 or 1 there: the entry is damaged (all
        // 0xFF when its last bytes never reached the flash)
#if defined(EECONFIG_SCRATCH_NOISE)
        a = eeconfig_default_profile(p)->actuation_map[i]; // (made anew)
#else
        a = default_profile.actuation_map[i];
#endif
      eeconfig_actuation_fix(&a);
      if (memcmp(&a, now, sizeof(a)) != 0)
        EECONFIG_WRITE(profiles[p].actuation_map[i], &a);
    }
}

void eeconfig_init(void) {
  eeconfig_default_actuations();

  eeconfig = (const eeconfig_t *)wl_cache;
  if (eeconfig->magic_start == EECONFIG_MAGIC_START &&
      (eeconfig->version >> 8) != 0x01) {
    // Every version is 0x01xx: a v1.4 install could lose the high byte (see
    // WL_FIRST_WORD_BYTES), which would skip every migration
    const uint16_t version = 0x0100 | (eeconfig->version & 0xFF);
    EECONFIG_WRITE(version, &version);
  }
#if defined(EECONFIG_NO_MIGRATION)
  // A migration holds two copies of the settings on the stack (2 x
  // sizeof(eeconfig_t), 16 KB on a 113-key board), more than a 64 KB chip has
  // left: settings from another version start over from the defaults instead
  if (!eeconfig_is_latest_version())
#else
  if (!eeconfig_is_latest_version() && !migration_try_migrate())
#endif
    eeconfig_reset();
  eeconfig_repair();
#if defined(EECONFIG_RGB_AT_END)
  if (eeconfig->rgb_saved != EECONFIG_RGB_SAVED) {
    // The lighting settings were never written (the first start after the
    // update from a build without lighting): the defaults, then the mark
    const uint8_t idle = 0, saved = EECONFIG_RGB_SAVED;
    EECONFIG_WRITE(rgb, &default_rgb);
    EECONFIG_WRITE(rgb_idle_minutes, &idle);
    EECONFIG_WRITE(rgb_saved, &saved);
  }
#endif
}

// Helper macro for writing rvalue
#define EECONFIG_WRITE_LOCAL(field, value)                                     \
  do {                                                                         \
    typeof(((eeconfig_t *)0)->field) _value = value;                           \
    status &= EECONFIG_WRITE(field, &_value);                                  \
  } while (0)

bool eeconfig_reset(void) {
  uint16_t bottom_out_threshold[NUM_KEYS] = {0};

  // We must not perform any action here that requires reading from
  // the configuration as it may be in an invalid state.
  bool status = true;
  // All of it or nothing: a reset cut short by a power loss is left out at
  // the next start, so the settings are never half old and half default
  // (room for every field, each split into entries on its own)
  const bool transaction = wear_leveling_begin(sizeof(eeconfig_t) + 256);
  EECONFIG_WRITE_LOCAL(magic_start, EECONFIG_MAGIC_START);
  EECONFIG_WRITE_LOCAL(version, EECONFIG_VERSION);
  status &= EECONFIG_WRITE(calibration, &default_calibration);
  status &= EECONFIG_WRITE(bottom_out_threshold, bottom_out_threshold);
  status &= EECONFIG_WRITE(options, &default_options);
  EECONFIG_WRITE_LOCAL(current_profile, 0);
  EECONFIG_WRITE_LOCAL(last_non_default_profile, M_MIN(1, NUM_PROFILES - 1));
#if defined(RGB_NUM_LEDS)
  status &= EECONFIG_WRITE(rgb, &default_rgb);
#endif
  EECONFIG_WRITE_LOCAL(active_profiles, DEFAULT_ACTIVE_PROFILES);
  EECONFIG_WRITE_LOCAL(active_layers, DEFAULT_ACTIVE_LAYERS);
#if defined(RGB_NUM_LEDS)
  EECONFIG_WRITE_LOCAL(rgb_idle_minutes, 0);
#endif
  for (uint32_t i = 0; i < NUM_PROFILES; i++)
    status &= eeconfig_write_default_profile(i);
  EECONFIG_WRITE_LOCAL(magic_end, EECONFIG_MAGIC_END);
#if defined(EECONFIG_RGB_AT_END)
  EECONFIG_WRITE_LOCAL(rgb_saved, EECONFIG_RGB_SAVED);
#endif
  if (transaction)
    status &= wear_leveling_commit();

  return status;
}

#undef EECONFIG_WRITE_LOCAL

bool eeconfig_reset_profile(uint8_t profile) {
  if (profile >= NUM_PROFILES)
    return false;

  return eeconfig_write_default_profile(profile);
}
