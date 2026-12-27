/*
 * Soul M480 HE: one build for any Nuvoton M480 (M484) Hall effect keyboard,
 * such as Witmod's "M484" boards (USB 0416:7372 under their stock firmware:
 * IROK ND75 HE, E-YOOSO HZ-94, AJAZZ AK820 MAX HE wired 8K, ARDOR Viper).
 * See docs/NUVOTON.md.
 *
 * The same universal key finder and wiring blocks as Soul AT32
 * (src/soul_at32.c, built unchanged, include/soul_at32.h): nothing about the
 * board is compiled in. The M480 chip layer (src/hardware/m480) answers the
 * finder in Soul AT32's pin numbers and turns them into M480 pins with one
 * fixed table (soul_m480_hw.c, app/nuvoton.mjs shows the real names).
 *
 * Runs from APROM 0 (installed through the chip's debug pads, or its LDROM
 * ISP when the board has one). Holding Esc at plug-in, or the program's
 * "update mode" button, restarts into the LDROM, and only when the LDROM
 * holds a program.
 *
 * NOT tried on a keyboard: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
#define SOUL_M480 1
#include "soul_at32.h"

// One USB device: the high-speed HSUSBD (8 kHz needs high speed)
#define BOARD_TUD_RHPORT 0
#define BOARD_TUD_MAX_SPEED OPT_MODE_HIGH_SPEED

#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4

// Bootmagic: hold Esc while plugging in -> the chip's LDROM (if it has one)
#define BOOTMAGIC_KEY (sa_key(0))
#define BOOTMAGIC_REL_MARGIN 400
#define BOOTMAGIC_MIN_ADC 0

#define SOUL_SETTINGS_OFFSET 12288

// The same noise handling as Soul AT32 (keyboards/soul-at32/config.h)
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

// The program can read the chip (APROM, LDROM, CONFIG words, IDs)
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

// 3.0: the scan runs by itself (SysTick, EADC0's sample modules;
// soul_m480_hw.c)
#define SA_CHAIN 1
#include "soul_chain_config.h"

// "Always reading" (round 9, src/matrix.c "Live read"): a key that moves or is
// held is read again between the addresses of the scan. A live reading takes as
// long as an address, so with keys only held there is one in eight addresses:
// the other keys come round about 12 % later, not 40. The live readings are
// compared with the scan's own while you play (sa_live_agree): if they don't
// agree there are none until the next power-up. No lights here that could pull
// at the sensors, so nothing is taken off the readings (MATRIX_COMMON_MODE)
#define MATRIX_LIVE 1
#define MATRIX_REPORT_FIRST 1
#define MATRIX_LIVE_POLL 1
#define SA_LIVE_CHECK 1
#if !defined(SA_LIVE_GAP_MOVING)
#define SA_LIVE_GAP_MOVING 2
#define SA_LIVE_GAP_HELD 8
#endif
// As the other boards whose live keys are read this far apart
// (keyboards/soul-at32-ry)
#define MATRIX_RT_GUARD_SLOW 6
