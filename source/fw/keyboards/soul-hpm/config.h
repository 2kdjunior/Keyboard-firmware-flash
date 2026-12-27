/*
 * Soul HPM HE: one build for any HPMicro HPM5300 Hall effect keyboard
 * (MelGeek MADE68 Pro / Air and the other MelGeek HE boards that run one).
 * RESEARCH BUILD: built and checked in an emulator, never run on a keyboard.
 *
 * It is the Soul AT32 key finder build on another chip: src/soul_at32.c
 * (unchanged) learns the wiring and keeps it in the wiring block, and
 * src/hardware/hpm5300/soul_hpm_hw.c gives it the HPM5300's pins, ADC and
 * flash. The program's key finder screens work as they are; pin names are
 * translated by app/hpmpins.mjs.
 *
 * Installed and removed through the chip's ROM ISP (BOOT strap PA03 high at
 * power-up, USB HID 34B7:0005), which sits in mask ROM: no firmware can
 * break it. Once Soul runs, "update mode" (and Esc held at plug-in) asks the
 * ROM for its ISP, so later updates need no case opening. See docs/HPM.md.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
#include "soul_at32.h"

// One USB controller with its own high-speed PHY
#define BOARD_TUD_RHPORT 0

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4

// Bootmagic: hold Esc while plugging in -> the chip's ROM ISP
#define BOOTMAGIC_KEY (sa_key(0))
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#define SOUL_SETTINGS_OFFSET 12288

// As Soul AT32: finder wiring can be noisier than fixed boards
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

// The program can read the flash to keep a copy
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

// 3.0: the scan runs by itself (machine timer, ADC0's sequence mode;
// soul_hpm_hw.c)
#define SA_CHAIN 1
// Keys that move or are held are read between the addresses ("always reading")
#define SA_CHAIN_LIVE 1
#include "soul_chain_config.h"
