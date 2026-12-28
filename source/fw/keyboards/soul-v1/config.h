/*
 * Soul V1 HE: one build for the MadLions V1 family (APM32F405, 128 KB
 * MadLions updater, GPIO column scan into 5 ADC rows, WS2812 on PC9).
 *
 * Nothing board-specific is compiled in. Pins, key order, lights, default
 * keymap and the Esc / Caps / WASD keys come from the board block
 * (include/soul_board.h), which the Soul HE program fills in from the
 * keyboard's own stock firmware and checks before installing. A build whose
 * block is empty, damaged or for another key count goes straight back to the
 * MadLions updater at power-up and never scans a key.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_BOARD_BLOCK 1
#include "soul_board.h"

// Same rescue rules as the MAD68 HE Limited build
#define BOARD_RESCUE_ON_WATCHDOG 1
#define BOARD_NO_BOOTLOADER_INSTALL 1

// One WS2812 per key on PC9 (TIM3_CH4); a board with more LEDs than keys is
// refused by the program
#define RGB_NUM_LEDS NUM_KEYS
#define RGB_MATRIX_ROWS 5
#define RGB_MATRIX_COLS 15
#define RGB_MAX_BRIGHTNESS 255
#define RGB_DEFAULT_EFFECT RGB_EFFECT_RAINBOW_PINWHEELS
#define RGB_DEFAULT_HUE 0
#define RGB_DEFAULT_SAT 255
#define RGB_DEFAULT_VAL 210
#define RGB_DEFAULT_SPEED 70
#define RGB_DEFAULT_LAYER_HSV                                                  \
  {{170, 255, RGB_DEFAULT_VAL}, {85, 255, RGB_DEFAULT_VAL},                    \
   {0, 255, RGB_DEFAULT_VAL}}
#define RGB_CAPS_LOCK_KEY (soul_board.caps_key)

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
#define MIGRATION_OLD_NUM_PROFILES 4
#define MIGRATION_OLD_NUM_LAYERS 4
#define MIGRATION_OLD_NUM_ADVANCED_KEYS 32
#define MIGRATION_OLD_NUM_MACRO_NODES 128
#define WL_LEGACY_VIRTUAL_SIZE 8192

// Bootmagic: hold Esc while plugging in -> the MadLions updater (relative to
// the other keys' rest level, as on the MAD68 HE Limited build)
#define BOOTMAGIC_KEY (soul_board.bootmagic_key)
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#define ADC_SAMPLE_DELAY 10

// 3.0: read and worked on as on the MAD68 HE Limited (its config.h says why):
// three ADCs together, proved against one at every start and while it plays
// (the rows' ADC channels come from the board block: a board whose rows can't
// be shared between the ADCs stays on one), quiet keys, filter 2 for that
// scan time, reports from the middle of a scan
#if !defined(ADC_PARALLEL)
#define ADC_PARALLEL 1
#endif
#define MATRIX_NOISE_FLOOR 1
#define MATRIX_RT_GUARD 5
#if !defined(MATRIX_NO_QUIET_KEYS)
#define MATRIX_QUIET_KEYS 1
#endif
#define MATRIX_CHANGE_HOOK 1
#if ADC_PARALLEL
#define MATRIX_FILTER2 292
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 17
// "Always reading" (3.1), as on the MAD68 HE Limited (its config.h): a key that
// moves or is held is read again between the columns
#define MATRIX_LIVE 1
#define MATRIX_LIVE_SWITCH 1
#define MATRIX_LIVE_EVERY_MOVING 2
#define MATRIX_LIVE_EVERY_HELD 6
#define MATRIX_LIVE_TURN_US 10
#define MATRIX_RT_GUARD_SLOW 6
#else
#define MATRIX_FILTER2 608
#endif

#define SOUL_SETTINGS_OFFSET 12288

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)
