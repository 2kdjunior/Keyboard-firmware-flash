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

#include "layout.h"
#include "soul.h"
#include "soul_events.h"
#include "soul_live.h"

#include "advanced_keys.h"
#include "deferred_actions.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "hid.h"
#include "keycodes.h"
#include "lib/bitmap.h"
#include "matrix.h"
#include "rgb.h"
#include "tusb.h"
#include "wear_leveling.h"
#include "xinput.h"

// Never while a key is on its way to the PC: small rather than fast (the
// MadLions V2 build has next to no flash left)
// (the compact images are Os as a whole: there it only costs)
#if defined(SOUL_LTO)
#define LAYOUT_COLD
#define LAYOUT_SHARED
#else
#define LAYOUT_COLD __attribute__((noinline, optimize("Os")))
#define LAYOUT_SHARED __attribute__((noinline))
#endif

// Layer mask. Each bit represents whether a layer is active or not.
static uint16_t layer_mask;
static uint8_t default_layer;

/**
 * @brief Get the current layer
 *
 * The current layer is the highest layer that is currently active in the layer
 * mask. If no layers are active, the default layer is returned.
 *
 * @return Current layer
 */
__attribute__((always_inline)) static inline uint8_t
layout_get_current_layer(void) {
  return layer_mask ? 31 - __builtin_clz(layer_mask) : default_layer;
}

__attribute__((always_inline)) static inline void
layout_layer_on(uint8_t layer) {
  layer_mask |= (1 << layer);
}

__attribute__((always_inline)) static inline void
layout_layer_off(uint8_t layer) {
  layer_mask &= ~(1 << layer);
}

/**
 * @brief Lock the current layer
 *
 * This function sets the default layer to the current layer if it is not
 * already set. Otherwise, it sets the default layer to 0.
 *
 * @return None
 */
__attribute__((always_inline)) static inline void layout_layer_lock(void) {
  const uint8_t current_layer = layout_get_current_layer();
  default_layer = current_layer == default_layer ? 0 : current_layer;
}

uint8_t layout_current_layer(void) { return layout_get_current_layer(); }

// QMK Tri Layer (this fork): Lower and Upper turn on these layers, both
// together also the adjust layer
#define TRI_LAYER_LOWER 1
#define TRI_LAYER_UPPER 2
#define TRI_LAYER_ADJUST 3

static void layout_update_tri_layer(void) {
  const uint16_t both = (1 << TRI_LAYER_LOWER) | (1 << TRI_LAYER_UPPER);
  if ((layer_mask & both) == both)
    layout_layer_on(TRI_LAYER_ADJUST);
  else
    layout_layer_off(TRI_LAYER_ADJUST);
}

// One Shot keys (this fork, QMK OSM / OSL). A tapped OSM / OSL key arms its
// modifier or layer for the next key: the layer turns off once that key is
// pressed, the modifier once it is released. A key pressed while an OSM / OSL
// key is still held makes them plain held keys instead.
static uint8_t oneshot_mods;   // bit m = OSM(m) armed
static uint8_t oneshot_layers; // bit n = OSL(n) armed
static uint8_t oneshot_held;   // OSM / OSL keys held down
static bool oneshot_interrupted;
// Key whose release ends the armed modifiers (NUM_KEYS: none)
static uint8_t oneshot_trigger_key = NUM_KEYS;

// Only send reports if they changed
static bool should_send_reports;

#if defined(MATRIX_CHANGE_HOOK)
bool layout_key_changed;
// The last whole pass found something to do: the next one is whole too
static bool layout_busy = true;
#endif

/**
 * @brief Let a key press use the armed One Shot modifiers and layers
 *
 * @param key Key index
 *
 * @return None
 */
static void layout_oneshot_consume(uint8_t key) {
  if (oneshot_held) {
    oneshot_interrupted = true;
    return;
  }
  layer_mask &= ~oneshot_layers;
  oneshot_layers = 0;
  if (oneshot_mods && oneshot_trigger_key == NUM_KEYS)
    oneshot_trigger_key = key;
}

LAYOUT_COLD static void layout_oneshot_release_mods(void) {
  for (uint32_t m = 0; m < 8; m++)
    if ((oneshot_mods >> m) & 1)
      hid_keycode_remove(KC_LEFT_CTRL + m);
  oneshot_mods = 0;
  oneshot_trigger_key = NUM_KEYS;
  should_send_reports = true;
}

/**
 * @brief Get the keycode of a key
 *
 * This function returns the keycode of a key in the current layer. If the key
 * is transparent, the function will search for the highest active layer with a
 * non-transparent keycode.
 *
 * @param current_layer Current layer
 * @param key Key index
 *
 * @return Keycode
 */
static uint8_t layout_get_keycode(uint8_t current_layer, uint8_t key) {
  // Find the first active layer with a non-transparent keycode
  for (uint32_t i = (uint32_t)current_layer + 1; i-- > 0;) {
    if (((layer_mask >> i) & 1) == 0)
      // Layer is not active
      continue;

    const uint8_t keycode = CURRENT_PROFILE.keymap[i][key];
    if (keycode != KC_TRANSPARENT)
      return keycode;
  }

  // No keycode found, use the default keycode
  return CURRENT_PROFILE.keymap[default_layer][key];
}

uint8_t layout_current_keycode(uint8_t key) {
  return layout_get_keycode(layout_get_current_layer(), key);
}

/**
 * @brief Swap W/A/S/D with the arrow keys when the stock WASD switch is on
 *
 * @param keycode Keycode
 *
 * @return Keycode to use
 */
static uint8_t layout_wasd_swap(uint8_t keycode) {
  static const uint8_t pairs[][2] = {
      {KC_W, KC_UP}, {KC_A, KC_LEFT}, {KC_S, KC_DOWN}, {KC_D, KC_RIGHT}};

  if (!eeconfig->options.wasd_swap_enabled)
    return keycode;
  for (uint32_t i = 0; i < M_ARRAY_SIZE(pairs); i++) {
    if (keycode == pairs[i][0])
      return pairs[i][1];
    if (keycode == pairs[i][1])
      return pairs[i][0];
  }
  return keycode;
}

/**
 * @brief Toggle one of the stock switches stored in the options
 *
 * @param keycode `SP_WASD_SWAP`, `SP_GUI_LOCK`, `SP_NKRO_TOGGLE` or
 * `SP_MAC_MODE`
 *
 * @return None
 */
static void layout_toggle_option(uint8_t keycode) {
  eeconfig_options_t options = eeconfig->options;

  if (keycode == SP_WASD_SWAP)
    options.wasd_swap_enabled ^= 1;
  else if (keycode == SP_GUI_LOCK)
    options.gui_lock_enabled ^= 1;
  else if (keycode == SP_MAC_MODE)
    options.mac_mode_enabled ^= 1;
  else
    options.nkro_disabled ^= 1;
  EECONFIG_WRITE(options, &options);
}

// Whether the key is disabled by `SP_KEY_LOCK`
static bitmap_t key_disabled[] = MAKE_BITMAP(NUM_KEYS);

// Track whether the key is currently pressed. Used to detect key events.
static bitmap_t key_press_states[] = MAKE_BITMAP(NUM_KEYS);
// Store the keycodes of the currently pressed keys. Layer/profile may change so
// we need to remember the keycodes we pressed to release them correctly.
static uint8_t active_keycodes[NUM_KEYS];

// Store the indices of the advanced keys bind to each key. If no advanced key
// is bind to a key, the index is 0. Otherwise, the index is added by 1.
static uint8_t advanced_key_indices[NUM_LAYERS][NUM_KEYS];
#if defined(MATRIX_CHANGE_HOOK)
// The profile has a Tap-Hold, Toggle, Macro or Tap Dance: the kinds that need
// `advanced_key_tick` and its two questions (r7: asked of all 32 advanced key
// slots before every report)
static bool ak_ticks;
#else
#define ak_ticks true
#endif

/**
 * @brief Get the advanced key bound to a key, found as its keycode is: a
 * transparent key does what the layer below does, its SOCD pair or Tap-Hold
 * too (3.0: holding Fn switched the pairs of the main layer off)
 *
 * @param current_layer Current layer
 * @param key Key index
 *
 * @return Advanced key index + 1, or 0
 */
static uint8_t layout_get_advanced_key(uint8_t current_layer, uint8_t key) {
  for (uint32_t i = (uint32_t)current_layer + 1; i-- > 0;)
    if (((layer_mask >> i) & 1) &&
        (advanced_key_indices[i][key] ||
         CURRENT_PROFILE.keymap[i][key] != KC_TRANSPARENT))
      return advanced_key_indices[i][key];
  return advanced_key_indices[default_layer][key];
}

// Same as `active_keycodes` but for advanced keys
static uint8_t active_advanced_keys[NUM_KEYS];
// Key presses held back while a Tap Dance decides or sends its output, so that
// they reach the host after it. Replayed once the Tap Dance is done.
// ponytail: keys held back together replay in key index order, not press order
static bitmap_t deferred_presses[] = MAKE_BITMAP(NUM_KEYS);

/**
 * @brief Release every key pressed as a plain (not advanced) key
 *
 * Used on a profile switch: the keys stay down, but send nothing until they
 * are pressed again in the new profile.
 *
 * @return None
 */
static void layout_release_active_normal_keys(void) {
  for (uint32_t i = 0; i < NUM_KEYS; i++) {
    const uint8_t keycode = active_keycodes[i];
    if (keycode != KC_NO) {
      active_keycodes[i] = KC_NO;
      layout_unregister(i, keycode);
    }
  }
}

ROOM_COLD void layout_init(void) {
  layout_load_advanced_keys();
#if defined(BOARD_DEFAULT_LAYER)
  // A slide switch on the board picks the default layer (Keychron Mac/Win)
  default_layer = BOARD_DEFAULT_LAYER();
  if (default_layer >= eeconfig->active_layers)
    default_layer = 0;
#endif
}

ROOM_COLD void layout_load_advanced_keys(void) {
  advanced_key_init();

  // The advanced key slots may hold other advanced keys now: held keys no
  // longer send their events to the old ones (they were released by
  // `advanced_key_clear`)
  memset(active_advanced_keys, 0, sizeof(active_advanced_keys));
  memset(advanced_key_indices, 0, sizeof(advanced_key_indices));
#if defined(MATRIX_CHANGE_HOOK)
  ak_ticks = false;
#endif
  for (uint32_t i = 0; i < NUM_ADVANCED_KEYS; i++) {
    const advanced_key_t *ak = &CURRENT_PROFILE.advanced_keys[i];

#if defined(MATRIX_CHANGE_HOOK)
    ak_ticks |= ak->type == AK_TYPE_TAP_HOLD || ak->type == AK_TYPE_TOGGLE ||
                ak->type == AK_TYPE_MACRO || ak->type == AK_TYPE_TAP_DANCE;
#endif
    // An advanced key of a type this firmware does not know (written by a
    // newer configurator, or damaged) is left out
    if (ak->type == AK_TYPE_NONE || ak->type >= AK_TYPE_COUNT ||
        ak->layer >= NUM_LAYERS || ak->key >= NUM_KEYS)
      continue;

    if (ak->type == AK_TYPE_NULL_BIND) {
      if (ak->null_bind.secondary_key >= NUM_KEYS)
        // A Null Bind needs both keys
        continue;
      advanced_key_indices[ak->layer][ak->null_bind.secondary_key] = i + 1;
    }
    advanced_key_indices[ak->layer][ak->key] = i + 1;
  }
}

uint8_t layout_advanced_key_type(uint8_t layer, uint8_t key) {
  if (layer >= NUM_LAYERS || key >= NUM_KEYS ||
      !advanced_key_indices[layer][key])
    return AK_TYPE_NONE;
  return CURRENT_PROFILE.advanced_keys[advanced_key_indices[layer][key] - 1]
      .type;
}

uint8_t layout_key_output(uint8_t key) {
  return layout_wasd_swap(layout_current_keycode(key));
}

uint8_t layout_active_keycode(uint8_t key) {
  return key < NUM_KEYS ? active_keycodes[key] : KC_NO;
}

LAYOUT_SHARED bool layout_keycode_held(uint8_t keycode) {
  if (keycode == KC_NO)
    return false;
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    if (active_keycodes[i] == keycode)
      return true;
  return advanced_key_null_bind_holds(keycode);
}

/**
 * @brief Look at one key's state: press, release or hold event
 *
 * @param i Key index
 * @param current_layer Current layer
 * @param tap_dance_busy A Tap Dance is deciding or sending (updated)
 * @param has_non_tap_hold_press A key other than a Tap-Hold was pressed
 * (updated)
 * @param defer_press Presses of keys that are not Tap-Holds are not handled
 * but left for a second pass (bit set in `later`)
 * @param later Keys left for the second pass
 *
 * @return Whether a Tap-Hold was pressed
 */
static bool layout_process_key(uint32_t i, uint8_t current_layer,
                               bool *tap_dance_busy,
                               bool *has_non_tap_hold_press, bool defer_press,
                               bitmap_t *later) {
  static advanced_key_event_t ak_event = {0};
  const key_state_t *k = &key_matrix[i];
  const bool last_key_press = bitmap_get(key_press_states, i);
  bool is_pressed = k->is_pressed;
  bool replay = false;
  bool tap_hold_pressed = false;

  if (bitmap_get(deferred_presses, i)) {
    if (*tap_dance_busy)
      // Still waiting for the Tap Dance
      return false;
    // Replay the press now. If the key is already up, its release follows
    // in the next scan.
    is_pressed = true;
    replay = true;
  }

  // New presses of this key are ignored. Its release is always processed,
  // so a key pressed before a layer, profile or lock change never sticks.
  bool kb_disabled = false;
  if ((current_layer == 0) & eeconfig->options.xinput_enabled &&
      xinput_is_active()) {
    // XInput key only applies to layer 0, and only once the host has set
    // up the gamepad.
    if (CURRENT_PROFILE.gamepad_buttons[i] != GP_BUTTON_NONE) {
      xinput_process(i);

      if (CURRENT_PROFILE.gamepad_options.gamepad_override)
        // If the key is mapped to a gamepad button, and the gamepad override
        // is enabled, the key is only a gamepad button.
        kb_disabled = true;
    }

    if (!CURRENT_PROFILE.gamepad_options.keyboard_enabled)
      // The keyboard is disabled for this profile
      kb_disabled = true;
  }

  if ((current_layer == 0) & bitmap_get(key_disabled, i))
    // Only keys in layer 0 can be disabled.
    kb_disabled = true;

  if (kb_disabled & is_pressed & !last_key_press) {
    // Not pressed as far as the keyboard goes
    if (replay)
      bitmap_set(deferred_presses, i, false);
    return false;
  }

  if (is_pressed & !last_key_press) {
    // Key press event
    const uint8_t ak_index = layout_get_advanced_key(current_layer, i);
    const uint8_t ak_type =
        ak_index ? CURRENT_PROFILE.advanced_keys[ak_index - 1].type
                 : AK_TYPE_NONE;
    if (defer_press && ak_type != AK_TYPE_TAP_HOLD) {
      // A Tap-Hold is still deciding: it becomes a hold first, then this
      // press is looked up on the layer that hold turns on (second pass)
      bitmap_set(later, i, true);
      return false;
    }
    if (replay)
      bitmap_set(deferred_presses, i, false);
#if defined(SOUL_SETTINGS_OFFSET) && SOUL_LIVE_MENU
    if (soul_live_capture((uint8_t)i)) {
      // Picked to forget what it learned (or Esc to cancel): the press goes
      // to the menu only
      bitmap_set(key_press_states, i, is_pressed);
      return false;
    }
#endif

    const uint8_t keycode =
        layout_wasd_swap(layout_get_keycode(current_layer, i));
    const bool is_tap_dance = ak_type == AK_TYPE_TAP_DANCE;

    if (*tap_dance_busy & !is_tap_dance) {
      // Another key interrupts the Tap Dance, and waits for its output
      advanced_key_tap_dance_interrupt(UINT8_MAX);
      bitmap_set(deferred_presses, i, true);
      return false;
    }
    *tap_dance_busy |= is_tap_dance;

    if (ak_index) {
      active_advanced_keys[i] = ak_index;
      ak_event = (advanced_key_event_t){
          .type = AK_EVENT_TYPE_PRESS,
          .key = i,
          .keycode = keycode,
          .ak_index = ak_index - 1,
      };
      advanced_key_process(&ak_event);
      *has_non_tap_hold_press |= (ak_type != AK_TYPE_TAP_HOLD);
      tap_hold_pressed = ak_type == AK_TYPE_TAP_HOLD;
    } else {
      active_keycodes[i] = keycode;
      layout_register(i, keycode);
      *has_non_tap_hold_press |= (keycode != KC_NO);
    }
    if (ak_index || !(SP_OSL_MIN <= keycode && keycode <= SP_OSM_MAX))
      layout_oneshot_consume(i);
  } else if (!is_pressed & last_key_press) {
    // Key release event
    const uint8_t keycode = active_keycodes[i];
    const uint8_t ak_index = active_advanced_keys[i];

    if (ak_index) {
      active_advanced_keys[i] = 0;
      ak_event = (advanced_key_event_t){
          .type = AK_EVENT_TYPE_RELEASE,
          .key = i,
          .keycode = keycode,
          .ak_index = ak_index - 1,
      };
      advanced_key_process(&ak_event);
    } else {
      active_keycodes[i] = KC_NO;
      layout_unregister(i, keycode);
    }
    if (i == oneshot_trigger_key)
      layout_oneshot_release_mods();
  } else if (is_pressed) {
    if (replay)
      bitmap_set(deferred_presses, i, false);
    // Key hold event
    const uint8_t keycode = active_keycodes[i];
    const uint8_t ak_index = active_advanced_keys[i];

    if (ak_index) {
      ak_event = (advanced_key_event_t){
          .type = AK_EVENT_TYPE_HOLD,
          .key = i,
          .keycode = keycode,
          .ak_index = ak_index - 1,
      };
      advanced_key_process(&ak_event);
    }
  } else if (replay)
    bitmap_set(deferred_presses, i, false);

  // Finally, update the key state
  bitmap_set(key_press_states, i, is_pressed);
  return tap_hold_pressed;
}

/**
 * @brief The keys `layout_process_key` has something to do for this pass
 *
 * A press or release (the matrix state differs from the last one seen), a
 * press left for later (Tap Dance), a held advanced key (DKS, Null Bind,
 * Tap-Hold, Toggle, Macro and Tap Dance get hold events), or every key while
 * the XInput gamepad is on. For any other key the call would change nothing:
 * no branch runs and its state is written back as it was (2.10: the loop
 * over every key each pass was most of a main-loop pass).
 *
 * @param need Bit per key (filled)
 *
 * @return Whether any key needs a call
 */
static bool layout_keys_to_process(bitmap_t *need) {
#if defined(SOUL_LEAN) && !defined(MATRIX_QUIET_KEYS)
  // No room on this build: every key, every pass, as before 2.10. (The lean
  // builds with quiet keys are only short of RAM: soul-ch32v)
  for (uint32_t w = 0; w < M_DIV_CEIL(NUM_KEYS, 32); w++)
    need[w] = M_MIN(32u, NUM_KEYS - w * 32) == 32
                  ? 0xFFFFFFFFu
                  : (1u << (NUM_KEYS - w * 32)) - 1;
  return true;
#elif defined(MATRIX_QUIET_KEYS)
  // The same from the bit per pressed key (r7)
  const bool all = eeconfig->options.xinput_enabled && xinput_is_active();
  bitmap_t any = 0;
  for (uint32_t w = 0; w < M_DIV_CEIL(NUM_KEYS, 32); w++) {
    const uint32_t n = M_MIN(32u, NUM_KEYS - w * 32), pressed = matrix_pressed[w];
    uint32_t held_ak = 0;
    for (uint32_t bits = pressed; bits; bits &= bits - 1)
      if (active_advanced_keys[w * 32 + (uint32_t)__builtin_ctz(bits)])
        held_ak |= bits & -bits;
    need[w] = all ? (n == 32 ? 0xFFFFFFFFu : (1u << n) - 1)
                  : (pressed ^ key_press_states[w]) | deferred_presses[w] |
                        held_ak;
    any |= need[w];
  }
  return any != 0;
#else
  const bool all = eeconfig->options.xinput_enabled && xinput_is_active();
  const key_state_t *k = key_matrix;
  const uint8_t *ak = active_advanced_keys;
  bitmap_t any = 0;
#if defined(ANALOG_HAS_KEY_COUNT) && defined(MATRIX_CHANGE_HOOK)
  // Key slots the board does not have never press (r7)
  const uint32_t keys = M_MIN((uint32_t)NUM_KEYS, analog_num_keys());
#else
  const uint32_t keys = NUM_KEYS;
#endif
  for (uint32_t w = 0; w < M_DIV_CEIL(NUM_KEYS, 32); w++) {
    const uint32_t n = w * 32 < keys ? M_MIN(32u, keys - w * 32) : 0;
    uint32_t pressed = 0, held_ak = 0, bit = 1;
    for (uint32_t j = 0; j < n; j++, bit <<= 1, k++, ak++)
      if (k->is_pressed) {
        pressed |= bit;
        if (*ak)
          held_ak |= bit;
      }
    need[w] = all ? (n == 32 ? 0xFFFFFFFFu : (1u << n) - 1)
                  : (pressed ^ key_press_states[w]) | deferred_presses[w] |
                        held_ak;
    any |= need[w];
  }
  return any != 0;
#endif
}

#if defined(MATRIX_CHANGE_HOOK)
void layout_column_task(void) {
  // The host may have taken the last report since: its callback frees the
  // endpoint, and sends the next one when changes are waiting. With a scan
  // longer than a USB microframe the main loop alone sees it 2 or 3 polls
  // late.
  if (layout_key_changed || hid_report_waiting())
    tud_task();
  // The gamepad's report is built from one whole pass over the keys
  if (layout_key_changed &&
      !(eeconfig->options.xinput_enabled && xinput_is_active()))
    layout_task();
}
#endif

void layout_task(void) {
  static uint32_t last_ak_tick = 0;
#if defined(MATRIX_CHANGE_HOOK)
  // No key changed, nothing is under way (a held advanced key, a press or
  // report left for later) and no new millisecond (every timer in here
  // counts ms): nothing to do
  static uint32_t last_ms;
  const uint32_t now_ms = timer_read();
  if (!layout_key_changed && !layout_busy && !should_send_reports &&
      now_ms == last_ms)
    return;
  last_ms = now_ms;
  layout_key_changed = false;
  layout_busy = false;
#elif defined(SOUL_SETTINGS_OFFSET)
  // Plain layer / menu keys, the menu keys' hold timers (2.10)
  soul_live_task();
#endif

  bool has_non_tap_hold_press = false;
  // Presses left for the second pass
  bitmap_t later[M_DIV_CEIL(NUM_KEYS, 32)] = {0};
  bool any_later = false;

  // First pass: releases, holds, Tap-Hold presses, and every press when no
  // Tap-Hold is deciding. A press while a Tap-Hold with "hold on other key
  // press" decides waits for the second pass, so that LT(1) + J pressed
  // quickly gives J of layer 1 (the layer went on only after the lookup).
  // Only the keys that have something to do are looked at, in key order as
  // before.
  bitmap_t need[M_DIV_CEIL(NUM_KEYS, 32)];
  if (layout_keys_to_process(need)) {
#if defined(MATRIX_CHANGE_HOOK)
    layout_busy = true;
#endif
    bool tap_dance_busy = ak_ticks && advanced_key_tap_dance_busy();
    const uint8_t first_layer = layout_get_current_layer();
    bool waiting = ak_ticks && advanced_key_tap_hold_waiting();
    for (uint32_t w = 0; w < M_DIV_CEIL(NUM_KEYS, 32); w++) {
      uint32_t bits = need[w];
      while (bits) {
        const uint32_t i = w * 32 + (uint32_t)__builtin_ctz(bits);
        bits &= bits - 1;
        if (layout_process_key(i, first_layer, &tap_dance_busy,
                               &has_non_tap_hold_press, waiting, later))
          waiting = advanced_key_tap_hold_waiting();
        any_later |= bitmap_get(later, i);
      }
    }

    if (any_later) {
      // The other key's press makes the deciding Tap-Holds holds, then the
      // presses are looked up on the layer as it is now
      advanced_key_tap_hold_interrupt();
      const uint8_t layer = layout_get_current_layer();
      for (uint32_t i = 0; i < NUM_KEYS; i++)
        if (bitmap_get(later, i))
          (void)layout_process_key(i, layer, &tap_dance_busy,
                                   &has_non_tap_hold_press, false, later);
    }
  }

  if (ak_ticks &&
      (has_non_tap_hold_press || timer_elapsed(last_ak_tick) > 0)) {
    // We only need to tick the advanced keys every 1ms, or when there is a
    // non-Tap-Hold key press event since these are the only cases that
    // the advanced keys might perform an action.
    advanced_key_tick(has_non_tap_hold_press);
    last_ak_tick = timer_read();
  }

#if defined(MATRIX_REPORT_FIRST)
  // (Nothing to add to this report: it does not wait for that)
  const bool soul_later = should_send_reports && soul_layout_idle();
  if (!soul_later && soul_layout_task())
    should_send_reports = true;
#elif defined(SOUL_SETTINGS_OFFSET)
  if (soul_layout_task())
    should_send_reports = true;
#endif

  if (should_send_reports) {
    hid_send_reports();
    should_send_reports = false;
  }
#if defined(MATRIX_REPORT_FIRST)
  if (soul_later && soul_layout_task())
    should_send_reports = true; // (sent below)
#endif

  // Process deferred actions for the next matrix scan
  deferred_action_process();
#if defined(MATRIX_CHANGE_HOOK)
#if defined(SOUL_SETTINGS_OFFSET)
  // Plain layer / menu keys, the menu keys' hold timers (2.10). After the
  // report is on its way (r7: working out the plain keys again held a
  // report up), and with the layer as it is now for the next scan
  soul_live_task();
#endif
  // (r7) What they pressed goes out now, as a second report after the one
  // above (hid.c keeps both apart), not a whole scan later
  if (should_send_reports) {
    should_send_reports = false;
    hid_send_reports();
  }
#endif
}

/**
 * @brief Set the current profile
 *
 * This function also refreshes the advanced keys, and saves the last
 * non-default profile for profile swapping.
 *
 * @param profile Profile index
 *
 * @return true if successful, false otherwise
 */
LAYOUT_COLD static bool layout_set_profile(uint8_t profile) {
  if (profile >= eeconfig->active_profiles)
    return false;
  if (profile == eeconfig->current_profile)
    return true;

  // Everything held is let go: advanced keys, plain keys, and what Quick Stop
  // and Multi-tap are sending. Held keys work again once pressed again.
  advanced_key_clear();
  layout_release_active_normal_keys();
  // One Shot modifiers and layers armed for the next key too
  layer_mask &= ~oneshot_layers;
  oneshot_layers = 0;
  layout_oneshot_release_mods();
#if defined(SOUL_SETTINGS_OFFSET)
  if (soul_layout_reset())
    should_send_reports = true;
#endif
  bool status = EECONFIG_WRITE(current_profile, &profile);
  if (status && profile != 0)
    status = EECONFIG_WRITE(last_non_default_profile, &profile);
  layout_load_advanced_keys();

  return status;
}

bool layout_select_profile(uint8_t profile) {
  return layout_set_profile(profile);
}

LAYOUT_COLD bool layout_set_in_use(uint8_t profiles, uint8_t layers) {
  if (profiles < 1 || profiles > NUM_PROFILES || layers < 1 ||
      layers > NUM_LAYERS)
    return false;

  // Profiles and layers taken out of use are cleared, so adding them back
  // starts fresh: profiles to their defaults, layers to transparent (in every
  // profile) without their advanced keys
  bool status = true;
  for (uint8_t p = profiles; p < eeconfig->active_profiles; p++) {
    status &= eeconfig_reset_profile(p);
#if defined(SOUL_SETTINGS_OFFSET)
    // and their Soul settings (r6: a profile taken out and added back had
    // a default keymap but its old Quick Stop, Lowest point mode and dead
    // zones), as "Reset profile" does
    status &= soul_profile_reset(p);
#endif
  }
  if (layers < eeconfig->active_layers) {
    static const advanced_key_t no_key = {0};
    uint8_t transparent[NUM_KEYS];
    memset(transparent, KC_TRANSPARENT, sizeof(transparent));
    advanced_key_clear();
    for (uint8_t p = 0; p < profiles; p++) {
      for (uint8_t l = layers; l < eeconfig->active_layers; l++)
        status &= EECONFIG_WRITE(profiles[p].keymap[l], &transparent);
      for (uint8_t i = 0; i < NUM_ADVANCED_KEYS; i++)
        if (eeconfig->profiles[p].advanced_keys[i].type != AK_TYPE_NONE &&
            eeconfig->profiles[p].advanced_keys[i].layer >= layers)
          status &= EECONFIG_WRITE(profiles[p].advanced_keys[i], &no_key);
    }
    layout_load_advanced_keys();
    // Nothing stays on a removed layer
    layer_mask &= (1 << layers) - 1;
    if (default_layer >= layers)
      default_layer = 0;
  }

  const uint8_t in_use[2] = {profiles, layers};
  status &= EECONFIG_WRITE_N(active_profiles, in_use, sizeof(in_use));
  if (eeconfig->last_non_default_profile >= profiles) {
    // The Profile Swap key goes to a profile still in use (r6)
    const uint8_t last = M_MIN(1, profiles - 1);
    status &= EECONFIG_WRITE(last_non_default_profile, &last);
  }
  if (eeconfig->current_profile >= profiles)
    status &= layout_set_profile(0);
  return status;
}

void layout_register(uint8_t key, uint8_t keycode) {
  if (keycode == KC_NO)
    return;

  switch (keycode) {
  case HID_KEYCODE_RANGE:
    hid_keycode_add(keycode);
    should_send_reports = true;
    break;

  case MOMENTARY_LAYER_RANGE:
    layout_layer_on(MO_GET_LAYER(keycode));
    break;

  case PROFILE_RANGE:
    soul_profile_cancel_pending();
    layout_set_profile(PF_GET_PROFILE(keycode));
    break;

  case TO_LAYER_RANGE:
    if (LAYER_KEY_GET_LAYER(keycode) < NUM_LAYERS) {
      // Only that layer stays on (over the default layer)
      const uint8_t layer = LAYER_KEY_GET_LAYER(keycode);
      layer_mask = layer == default_layer ? 0 : 1 << layer;
      oneshot_layers = 0;
    }
    break;

  case DEFAULT_LAYER_RANGE:
    if (LAYER_KEY_GET_LAYER(keycode) < NUM_LAYERS)
      default_layer = LAYER_KEY_GET_LAYER(keycode);
    break;

  case ONE_SHOT_LAYER_RANGE:
    oneshot_held++;
    oneshot_interrupted = false;
    if (LAYER_KEY_GET_LAYER(keycode) < NUM_LAYERS) {
      layout_layer_on(LAYER_KEY_GET_LAYER(keycode));
      oneshot_layers |= 1 << LAYER_KEY_GET_LAYER(keycode);
    }
    break;

  case ONE_SHOT_MOD_RANGE:
    oneshot_held++;
    oneshot_interrupted = false;
    oneshot_mods |= 1 << (keycode & 0x07);
    hid_keycode_add(OSM_GET_MODIFIER(keycode));
    should_send_reports = true;
    break;

  case SP_TRI_LAYER_LOWER:
  case SP_TRI_LAYER_UPPER:
    if (TRI_LAYER_ADJUST < NUM_LAYERS) {
      layout_layer_on(keycode == SP_TRI_LAYER_LOWER ? TRI_LAYER_LOWER
                                                    : TRI_LAYER_UPPER);
      layout_update_tri_layer();
    }
    break;

  case SP_KEY_LOCK:
    bitmap_toggle(key_disabled, key);
    break;

  case SP_LAYER_LOCK:
    layout_layer_lock();
    break;

  case SP_PROFILE_SWAP:
    soul_profile_cancel_pending();
    // (0 is stored after a time with one profile in use: then profile 1)
    layout_set_profile(eeconfig->current_profile
                           ? 0
                           : M_MAX(eeconfig->last_non_default_profile, 1));
    break;

  case SP_PROFILE_NEXT:
    soul_profile_cancel_pending();
    layout_set_profile((eeconfig->current_profile + 1) %
                       eeconfig->active_profiles);
    break;

  case SP_BOOT:
#if !defined(SOUL_LEAN)
    // Settings waiting in RAM for an idle clean-up go to the flash first (r6:
    // the key dropped them; the program's update button already flushed)
    wear_leveling_task(true);
#endif
    board_enter_bootloader();
    break;

  case SP_WASD_SWAP:
  case SP_GUI_LOCK:
  case SP_NKRO_TOGGLE:
  case SP_MAC_MODE:
    layout_toggle_option(keycode);
    break;

#if defined(SOUL_SETTINGS_OFFSET)
#if SOUL_LIVE_MENU
  case SP_MISCLICK:
  case SP_MISSED:
  case SP_LEARN ... SP_NOISE_CHECK:
  case SP_RTP_PLUS:
#if SOUL_ONBOARD
  case SP_ACTUATION_DEEPER ... SP_RAPID_TRIGGER_MORE:
#endif
    // The keyboard-only controls (src/soul_live.c): they send nothing
    soul_live_press(key, keycode);
    break;
#else
  case SP_MISCLICK: {
    // The last key that fired early (not this one) one step stricter
    uint8_t kind, value;
    soul_misclick(255, key, &kind, &value);
    break;
  }
#endif
#endif

  case SP_GRAVE_ESCAPE:
    hid_grave_escape_press();
    should_send_reports = true;
    break;

  case SP_REPEAT_KEY:
    hid_repeat_press();
    should_send_reports = true;
    break;

  case SP_CAPS_WORD:
    hid_caps_word_toggle();
    should_send_reports = true;
    break;

#if defined(RGB_NUM_LEDS)
  case SP_RGB_TOGGLE ... SP_RGB_SPEED_DOWN:
    rgb_keycode(keycode, hid_shift_held());
    break;
#endif

  default:
    break;
  }
}

void layout_unregister(uint8_t key, uint8_t keycode) {
  if (keycode == KC_NO)
    return;

#if defined(SOUL_SETTINGS_OFFSET) && SOUL_LIVE_MENU
  // The menu keys' hold is each key's own (any other keycode: nothing)
  soul_live_release(key, keycode);
#endif
  if (SP_OSL_MIN <= keycode && keycode <= SP_OSM_MAX) {
    if (oneshot_held)
      oneshot_held--;
    if (!oneshot_interrupted)
      // Tapped: stays on for the next key
      return;
  }
  // Another key held down does the same (two Fn keys, two Shifts): it goes on
  // until the last of them is let go
  if (layout_keycode_held(keycode))
    return;

  switch (keycode) {
  case HID_KEYCODE_RANGE:
    hid_keycode_remove(keycode);
    should_send_reports = true;
    break;

  case SP_GRAVE_ESCAPE:
    hid_grave_escape_release();
    should_send_reports = true;
    break;

  case SP_REPEAT_KEY:
    hid_repeat_release();
    should_send_reports = true;
    break;

  case MOMENTARY_LAYER_RANGE:
    layout_layer_off(MO_GET_LAYER(keycode));
    break;

  case ONE_SHOT_LAYER_RANGE:
    // Used like MO: off with the key
    layout_layer_off(LAYER_KEY_GET_LAYER(keycode));
    oneshot_layers &= ~(1 << LAYER_KEY_GET_LAYER(keycode));
    break;

  case ONE_SHOT_MOD_RANGE:
    // Used like the plain modifier: released with the key
    hid_keycode_remove(OSM_GET_MODIFIER(keycode));
    oneshot_mods &= ~(1 << (keycode & 0x07));
    should_send_reports = true;
    break;

  case SP_TRI_LAYER_LOWER:
  case SP_TRI_LAYER_UPPER:
    if (TRI_LAYER_ADJUST < NUM_LAYERS) {
      layout_layer_off(keycode == SP_TRI_LAYER_LOWER ? TRI_LAYER_LOWER
                                                     : TRI_LAYER_UPPER);
      layout_update_tri_layer();
    }
    break;

  default:
    break;
  }
}
