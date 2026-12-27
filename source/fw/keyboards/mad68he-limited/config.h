/*
 * Soul 68 HE: board settings for the MadLions MAD68 HE Limited (373B:105C).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 *
 * Based on keyboards/mad60he/config.h from unmad-firmware (GPL-3).
 */

#pragma once

// Pin, LED and layout tables read out of the stock 105C v1.01 firmware by
// tools/gen_board.py
#include "board_tables.h"
// Neighbours of each key for the neighbour shadow (Soul 2.08), made from
// keyboard.json by tools/gen_neighbours.py
#include "soul_neighbours.h"

// Rescue rules kept from unmad: a crash, 2 boots in a row without USB, a
// watchdog reset after our own boot, or Esc held at plug-in -> the MadLions
// updater (the vendor bootloader), from where the stock file can go back on.
#define BOARD_RESCUE_ON_WATCHDOG 1

// Never replace the MadLions bootloader in sector 0: it is the way back to the
// stock firmware without a debug probe. The unmad bootloader-install commands
// are left out of this build.
#define BOARD_NO_BOOTLOADER_INSTALL 1

// Lighting: 68 WS2812 on PC9 (TIM3_CH4, same as the MAD60 HE V1)
#define RGB_MAX_BRIGHTNESS 255
#define RGB_DEFAULT_EFFECT RGB_EFFECT_RAINBOW_PINWHEELS
#define RGB_DEFAULT_HUE 0
#define RGB_DEFAULT_SAT 255
#define RGB_DEFAULT_VAL 210
#define RGB_DEFAULT_SPEED 70

// Layer indicator colours, layers 1 to 3 (blue, green, red)
#define RGB_DEFAULT_LAYER_HSV                                                  \
  {{170, 255, RGB_DEFAULT_VAL}, {85, 255, RGB_DEFAULT_VAL},                    \
   {0, 255, RGB_DEFAULT_VAL}}

// 4 profiles x 4 layers. The last 4 KB of the 16 KB settings space holds the
// Soul settings (dead zones, Soul Press, Key Print pairs), see src/soul.c.
#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
// A fresh board has no older libhmk settings; same sizes = no migration
#define MIGRATION_OLD_NUM_PROFILES 4
#define MIGRATION_OLD_NUM_LAYERS 4
#define MIGRATION_OLD_NUM_ADVANCED_KEYS 32
#define MIGRATION_OLD_NUM_MACRO_NODES 128
#define WL_LEGACY_VIRTUAL_SIZE 8192

// Bootmagic: hold Esc (key 0) while plugging in -> the MadLions updater.
// The MAD68's sensor levels have not been measured, so instead of a fixed
// level (2600 on the MAD60) Esc counts as held when it reads this much above
// the average rest level of all the other keys. On the MAD60 a full press is
// about 800 above rest; 400 is half way.
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

// Settle time after switching a column (unmad measured 10 us as enough on the
// MAD60 HE V1, which uses the same column drive)
#define ADC_SAMPLE_DELAY 10

// Three ADCs at once: about 290 us a scan instead of 611, with the same
// sample time, settle time and 3 readings averaged per key. Never run on a
// real board yet. So the keyboard proves it: at every start every key must
// read the same as with one ADC, and while it plays one column every 3 ms is
// read both ways and compared; if they differ it goes back to one ADC by
// itself (analog.c, tests/check_r7_parallel_emu.py).
#if !defined(ADC_PARALLEL)
#define ADC_PARALLEL 1
#endif

// Sensor noise (2.10, research/swarm-2026-12-19/sensors.md #1), as on the
// Soul AT32 builds: a reading inside the noise band each key showed at
// calibration (doubled, plus this many counts; or 1.2 x the noise measured
// since) is at rest, so no actuation point, Intent point or Lowest point can
// sit in the noise. 1 count, not the AT32's 2: this board is quieter.
#define MATRIX_NOISE_FLOOR 1
// No common-shift removal (MATRIX_COMMON_MODE) and no rest at the idle
// mean (MATRIX_MEAN_REST) on this board (2.10.2): on the owner's MAD68 the
// two together left every key reading about 1.7 mm deep at rest, stuck
// (2026-12-20; at 1000 Hz the bottom two rows, at 8000 Hz every key;
// Recalibrate did not help). The rest is the low edge of the noise as in
// 2.09, which ran well on this board.
// A Rapid Trigger let-go or re-press also needs the reading to move this
// many ADC counts (more on a noisier key): a key held mid-travel cannot flip
// on noise or finger tremor (2.10, sensors.md #3)
#define MATRIX_RT_GUARD 5
// A key at rest costs a tenth of a moving one, the key filter 2 made for this
// scan time, and a key change goes out in the middle of a scan (3.0; as on
// the MAD Light 60 HE since 2.27). Without the common-shift removal that
// board has, see above.
#if !defined(MATRIX_NO_QUIET_KEYS)
#define MATRIX_QUIET_KEYS 1
#endif
#define MATRIX_CHANGE_HOOK 1
#if ADC_PARALLEL
#define MATRIX_FILTER2 292
// Counted in scans, which are twice as short now: a bottomed-out key has to
// be settled for the same 5 ms as before (a slam's overshoot is not its bottom)
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 17
// "Always reading" (3.1): a key that moves or is held is read again between
// the columns, with its column's full settle time and the same 3 readings
// (analog.c). How many columns between two of them: enough that a key nobody
// has touched yet is not found much later (sa_live_run.sh WIRING=mad68)
#define MATRIX_LIVE 1
#define MATRIX_LIVE_SWITCH 1 // (the program can turn it off)
#if !defined(MATRIX_LIVE_EVERY_MOVING)
#define MATRIX_LIVE_EVERY_MOVING 2
#define MATRIX_LIVE_EVERY_HELD 6
#endif
#define MATRIX_LIVE_TURN_US 10
// Read three times as often, a finger that shakes at the point would find the
// Rapid Trigger distance in the noise more often: a key that hardly moves
// (under 16 mm/s) needs 6 counts and its noise, not 5
#define MATRIX_RT_GUARD_SLOW 6
#else
#define MATRIX_FILTER2 608
#endif
// "Check my keys" sets each key's bottom from its deepest settled press in
// this time after it starts, also lower than before (2.10, sensors.md #7)
#define MATRIX_BOTTOM_CAPTURE_MS 180000

// Soul settings live at this offset in the wear-leveled settings space
#define SOUL_SETTINGS_OFFSET 12288

// Out of the box every key has Rapid Trigger AND Intent Trigger on (Abel,
// 2026-12-15): Intent Trigger decides the press, Rapid Trigger the let-go and
// re-press. 11 units = about 0.17 mm. Key Print is ready on every key too.
#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)
