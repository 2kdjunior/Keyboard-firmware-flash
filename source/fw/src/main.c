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
#if defined(SOUL_BOARD_BLOCK)
#include "soul_board.h"
#endif
#include "tusb.h"
#include "wear_leveling.h"
#include "xinput.h"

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

  // Initialize the persistent configuration
  wear_leveling_init();
  eeconfig_init();
#if defined(SOUL_SETTINGS_OFFSET)
  soul_init();
#endif

  // Initialize the core modules
  analog_init();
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

  tud_init(BOARD_TUD_RHPORT);

  while (1) {
    board_task();
    tud_task();

    command_task();
    analog_task();
    matrix_scan();
    layout_task();
    xinput_task();
  }

  return 0;
}
