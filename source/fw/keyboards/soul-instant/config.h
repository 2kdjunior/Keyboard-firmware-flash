/*
 * Soul Instant 68: Soul's own five-processor Hall effect keyboard (three
 * STM32G431 readers, this AT32F405 as the talker; instant/PLAN.md).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

// The safety net of the updater builds (watchdog, failed-start counter, image
// check), with the chip's own USB loader as the updater
#define SOUL_AT32_VENDOR SOUL_VENDOR_INSTANT
#include "soul_vendor.h"

// (reader, input) -> key, made by tools/gen_instant_map.py
#include "instant_map.h"
#include "soul_neighbours.h"

// The analog driver: src/hardware/at32f405xx/instant_link.c
#define SOUL_INSTANT 1
// Every key gets its turn this often (us). A key that moves does not wait for
// it: see analog_live_take
#define INSTANT_SCAN_US 480

//--------------------------------------------------------------------+
// Reading the keys: the fastest set tried on the Soul AT32 boards
// (soul-at32-ml2, rounds 6 to 8)
//--------------------------------------------------------------------+
#define MATRIX_CHANGE_HOOK 1
#define MATRIX_FILTER2 INSTANT_SCAN_US
#define MATRIX_LIVE 1
#define MATRIX_REPORT_FIRST 1
#define MATRIX_LIVE_ROUNDS 4
#define MATRIX_QUIET_KEYS 1
#define MATRIX_COMMON_MODE 120
// No lights on this board, and each reader's sensors have their own quiet
// regulator: the common movement is measured once a scan, not once a column
#define MATRIX_NO_COL_STEP 1
#define MATRIX_NOISE_FLOOR 2
#define MATRIX_RT_GUARD 5
#define MATRIX_BOTTOM_CAPTURE_MS 180000
// A bottom-out reading counts as settled after 6 ms
#define MATRIX_BOTTOM_OUT_SETTLE_FRAMES 13
#define SOUL_EVENTS 64
#define SOUL_TWO_LANES 1
// Every sensor has its own offset (CH604ASR): a key counts as held at plug-in
// only this far from the others
#define MATRIX_BOOT_HELD_MARGIN 250

//--------------------------------------------------------------------+
// Settings
//--------------------------------------------------------------------+
#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
// A fresh board has no older settings; same sizes = no migration
#define MIGRATION_OLD_NUM_PROFILES 4
#define MIGRATION_OLD_NUM_LAYERS 4
#define MIGRATION_OLD_NUM_ADVANCED_KEYS 32
#define MIGRATION_OLD_NUM_MACRO_NODES 128
#define SOUL_SETTINGS_OFFSET 12288

// Esc held while plugging in: the chip's own USB loader
#define BOOTMAGIC_KEY 0 // Esc: the first line of keys.csv
#define BOOTMAGIC_REL_MARGIN 500
#define BOOTMAGIC_MIN_ADC 0

#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)
