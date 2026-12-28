/*
 * Soul AT32 HE for the NuPhy Air75 HE (19F5:6120), installed through NuPhy's
 * own bootloader (update mode 19F5:6F10): no case opening. See README.md and
 * include/soul_vendor.h for the safety net.
 *
 * A fixed board profile, not the key finder: the keys sit behind two external
 * 12-bit SPI ADCs (ADS795x type) and 8:1 analog multiplexers, which the key
 * finder cannot learn. The wiring comes from open-air75he (androettop,
 * GPL-3.0-or-later): open-air75he/NOTICE.md.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

// Before soul_vendor.h, which declares the vendor-only calls
#define SOUL_AT32_VENDOR SOUL_VENDOR_NUPHY
#include "soul_vendor.h"

// Key wiring, made by tools/gen_nuphy_air75he.py
#include "nuphy_wiring.h"
// Neighbours of each key for the neighbour shadow, made by
// tools/gen_neighbours.py
#include "soul_neighbours.h"

//--------------------------------------------------------------------+
// Key scan: src/hardware/at32f405xx/spi_adc_scan.c
//--------------------------------------------------------------------+

// Two ADS795x-type ADCs: ADC 0 on SPI1 (PA5 SCK, PA6 MISO, PA7 MOSI), ADC 1
// on SPI3 (PB3 SCK, PB4 MISO, PB5 MOSI), one chip-select for both on PC4,
// multiplexer select bits on PA0, PA1, PA3. PA2 is held low and PA11 / PA12
// high, as open-air75he does (sensors.rs).
#define SOUL_SPI_ADC_SCAN 1
// Wait after the multiplexers switch, before the first sample (us)
#define SPI_ADC_SETTLE_US 3
// Each position's keys are worked on while the next one settles (round 9)
#define SPI_ADC_COLUMNS 1

//--------------------------------------------------------------------+
// The keys (src/matrix.c), as on the other Soul builds (round 9)
//--------------------------------------------------------------------+

// The sensor noise each key showed at calibration is at rest, and a Rapid
// Trigger let-go or re-press needs this many counts
#define MATRIX_NOISE_FLOOR 1
#define MATRIX_RT_GUARD 5
#define MATRIX_RT_GUARD_SLOW 6
// A key at rest costs a tenth of a moving one, a key change goes out in the
// middle of a scan, and key filter 2 for this many us a scan
#define MATRIX_QUIET_KEYS 1
#define MATRIX_CHANGE_HOOK 1
#define MATRIX_FILTER2 160
// "Always reading": a key that moves or is held is read again between the four
// positions of the multiplexers. After each of them while one moves; held keys
// once a scan, half way to their next turn
#define MATRIX_LIVE 1
#define MATRIX_LIVE_SWITCH 1 // (the program can turn it off)
#define MATRIX_LIVE_EVERY_MOVING 2
#define MATRIX_LIVE_EVERY_HELD 4
// (Its own turn's reading counts too, unless a live one is as new)
#define MATRIX_LIVE_TURN_US 10
// The report of a key that changed goes out before what is written down about
// it
#define MATRIX_REPORT_FIRST 1

// USB-C goes to the high-speed core's own PHY (PB14/PB15, 12 MHz crystal),
// as in open-air75he (usb_at32.rs): "port": "hs" in keyboard.json

//--------------------------------------------------------------------+
// Settings
//--------------------------------------------------------------------+

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
// A fresh board has no older libhmk settings; same sizes = no migration
#define MIGRATION_OLD_NUM_PROFILES 4
#define MIGRATION_OLD_NUM_LAYERS 4
#define MIGRATION_OLD_NUM_ADVANCED_KEYS 32
#define MIGRATION_OLD_NUM_MACRO_NODES 128

// Soul settings live at this offset in the wear-leveled settings space
#define SOUL_SETTINGS_OFFSET 12288

// Bootmagic: hold Esc (key 0) while plugging in -> NuPhy's bootloader. A full
// press is about 1400 counts on this board; Esc counts as held when it reads
// this much above the other keys' average rest level.
#define BOOTMAGIC_REL_MARGIN 600
#define BOOTMAGIC_MIN_ADC 0

// The program can read the chip (flash, option bytes, IDs)
#define BOARD_HAS_READ_MEMORY

// Out of the box every key has Rapid Trigger and Intent Trigger on, and Key
// Print is ready, as on every Soul board
#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)
