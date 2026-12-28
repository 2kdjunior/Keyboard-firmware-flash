/*
 * Soul CH58x HS HE: soul-ch58x for the 8000 Hz RongYuan boards ("RY6609",
 * most likely a WCH CH585). The CH585's high-speed USB controller (PB12 /
 * PB13, 125 us polling) or its full-speed one (PB10 / PB11), chosen at
 * start-up (fw/src/hardware/ch58x/board.c, usb_dual.c, dcd_ch58x_hs.c);
 * on a CH584 the full-speed one only, as soul-ch58x. Linked for 96 KB of
 * RAM so the same image runs on both chips. keyboard.json _soul.ch58x.usb
 * "dual" makes build.py build the high-speed driver in.
 *
 * RESEARCH: built and checked in the emulator only, never run on a keyboard.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
#include "soul_at32.h"

// TinyUSB runs on its port 0 whichever controller is in use: usb_dual.c
// passes its calls on (the port can change while Soul runs)
#define BOARD_TUD_RHPORT 0

// 96 KB RAM: 110 keys, 4 profiles, 12 KB of settings (keyboard.json), as
// soul-ch32v-96k
#define DEFAULT_ACTIVE_PROFILES 4
#define DEFAULT_ACTIVE_LAYERS 4
#define SOUL_SETTINGS_OFFSET 12288

// As Soul AT32 HE (fw/keyboards/soul-at32/config.h)
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

// The program can read the chip (flash, IDs): the PC side reads Soul's own
// pages back to carry them into the next image
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

// 3.0: the Rapid Trigger guard, quiet keys and key filter 2 of the other
// universal builds. (The scan itself still waits for each reading: this chip
// has one ADC without a sequence of inputs.)
// The keys are worked on while the next ones settle
#define SA_SETTLE_WORK 1
// Keys that move or are held are read between the columns ("always reading",
// soul_walk_live.h), and a change goes out in the middle of the scan
#define SA_WALK_LIVE 1
#include "soul_chain_config.h"
