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

#include "advanced_keys.h"
#include "commands.h"
#include "crc32.h"
#include "deferred_actions.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "hid.h"
#include "layout.h"
#include "matrix.h"
#include "soul.h"
#include "soul_vendor.h"
#if defined(SOUL_BOARD_BLOCK)
#include "soul_board.h"
#endif
#if defined(SOUL_INSTANT)
#include "soul_instant.h"
#endif
#include "tusb.h"
#include "wear_leveling.h"
#include "xinput.h"

// No key pressed for this long counts as idle for a settings clean-up (the
// erase stops the keyboard for 1-2 s: never in a pause between two fights).
// A full settings log waits for it too (wear_leveling_busy): until then the
// writes stay in the cache (round 3, SYNTHESIS-FIXES #3: 2.10 waited only
// 3 s after the last key, so a full log could still erase mid-round)
#define MAIN_SETTINGS_IDLE_MS 30000

// When a key was last seen pressed
static uint32_t last_pressed_ms;

static bool main_key_pressed(void) {
  bool pressed = false;
#if defined(MATRIX_QUIET_KEYS)
  for (uint32_t w = 0; w < M_DIV_CEIL(NUM_KEYS, 32); w++)
    pressed |= matrix_pressed[w] != 0;
#else
#if defined(ANALOG_HAS_KEY_COUNT)
  // Keys past the board's own never press (r6: every main-loop pass)
  const uint32_t keys = M_MIN((uint32_t)NUM_KEYS, analog_num_keys());
#else
  const uint32_t keys = NUM_KEYS;
#endif
  for (uint32_t i = 0; i < keys; i++)
    pressed |= key_matrix[i].is_pressed;
#endif
  if (pressed)
    last_pressed_ms = timer_read();
  return pressed;
}

#if !defined(SOUL_LEAN)
bool wear_leveling_busy(void) {
  return !tud_suspended() &&
         (main_key_pressed() ||
          timer_elapsed(last_pressed_ms) < MAIN_SETTINGS_IDLE_MS);
}
#endif

/**
 * @brief Let the wear leveling clean up (consolidate) its flash when nobody
 * is typing or playing: no key pressed for 30 s while USB is up, or USB
 * suspended
 *
 * @return None
 */
__attribute__((noinline)) void main_settings_task(void) {
#if defined(MATRIX_CHANGE_HOOK)
  // Everything here counts ms: once a millisecond, not every scan (r7)
  static uint32_t last_ms;
  const uint32_t now = timer_read();
  if (now == last_ms)
    return;
  last_ms = now;
#endif
  const bool pressed = main_key_pressed();
#if defined(MATRIX_BOTTOM_CAPTURE_MS)
  // "Check my keys" ends with the program's connection
  if (!tud_mounted() || tud_suspended())
    matrix_bottom_capture(MATRIX_CAPTURE_STOP);
#endif
  wear_leveling_task(tud_suspended() ||
                     (tud_mounted() && !pressed &&
                      timer_elapsed(last_pressed_ms) >= MAIN_SETTINGS_IDLE_MS));
}

int main(void) {
  // Initialize the hardware
  board_init();
  timer_init();
  crc32_init();
  flash_init();

#if defined(SOUL_BOARD_BLOCK)
  // A generic build whose board block is empty, damaged or for another key
  // count never scans anything: straight back to the MadLions updater, where
  // the stock file (or a good build) can go on.
  if (!soul_board_ok())
    board_enter_bootloader();
#endif

  SOUL_STAGE(SOUL_STAGE_SETTINGS);
  // Initialize the persistent configuration
  wear_leveling_init();
  eeconfig_init();
#if defined(SOUL_SETTINGS_OFFSET)
  soul_init();
#endif

  SOUL_STAGE(SOUL_STAGE_SENSORS);
  // Initialize the core modules
  analog_init();
#if defined(SOUL_AT32_UNIVERSAL) && defined(SOUL_SETTINGS_OFFSET)
  soul_wiring_loaded();
#endif
  matrix_init();
#if defined(BOOTMAGIC_KEY)
  matrix_bootmagic();
#endif
  hid_init();
  deferred_action_init();
  advanced_key_init();
  xinput_init();
  layout_init();
  command_init();

  SOUL_STAGE(SOUL_STAGE_USB);
  tud_init(BOARD_TUD_RHPORT);
#if defined(SOUL_INSTANT)
  // Not on the bus before there is one (and not while the other talker is)
  instant_usb_task();
#endif
  SOUL_STAGE(SOUL_STAGE_LOOP);

  while (1) {
    board_task();
    tud_task();
    hid_task();

    command_task();
    analog_task();
    matrix_scan();
    layout_task();
    xinput_task();
    main_settings_task();
  }

  return 0;
}
