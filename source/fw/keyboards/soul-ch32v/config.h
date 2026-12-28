/*
 * Soul CH32V HE: one build for any WCH CH32V303/305/307 Hall effect keyboard
 * (docs/CH32V.md). The same universal design as Soul AT32 HE: soul_at32.c
 * is compiled unchanged on top of a CH32V chip layer
 * (fw/src/hardware/ch32v30x/soul_ch32v_hw.c), so the Soul HE key finder
 * works the same way.
 *
 * Nothing board-specific is compiled in. The scan, key order, default keymap
 * and Esc / Caps / WASD keys come from the wiring block the Soul HE key
 * finder writes on the keyboard. Without a block the keyboard still comes up
 * on USB (scanning nothing) so the key finder can run.
 *
 * Installed and removed through the chip's own ROM ISP (BOOT0 held high at
 * plug-in, USB 4348:55E0). The CH32V30x has no documented way for a program
 * to start that ROM, so there is no "hold Esc" update key: the case is
 * opened for every update. Untested on hardware.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#define SOUL_AT32_UNIVERSAL 1
// As the generic Soul AT32 build (keyboards/soul-at32/config.h): the lean
// build. With main's Echo Guard (2.11) the full one needs ~0.2 KB more RAM
// than the 64 KB chips have. -xsyd and -mchose take this too
#define SOUL_LEAN 1
// Scan plan: 816 places at most (8 KB of buffers, the same RAM as the key
// finder's; 16 select states x 51 inputs). The full 1024 needs 2 KB more
// than a 64 KB chip has left with the 2.12 core
#define SA_MAX_SITES 816
#include "soul_at32.h"

// The USB port (USBHS or USBFS) is chosen at power-up (board.c)
#define BOARD_TUD_RHPORT (board_usb_rhport())

// 64 KB RAM builds: 88 keys, 2 profiles, 8 KB of settings (keyboard.json).
// soul-ch32v-96k sets these for 110 keys and 4 profiles first
#ifndef DEFAULT_ACTIVE_PROFILES
#define DEFAULT_ACTIVE_PROFILES 2
#endif
#define DEFAULT_ACTIVE_LAYERS 4

#ifndef SOUL_SETTINGS_OFFSET
#define SOUL_SETTINGS_OFFSET 6144
#endif

// As Soul AT32 HE (fw/keyboards/soul-at32/config.h)
#define MATRIX_NOISE_FLOOR 2
#define ANALOG_HAS_REST_HINT 1

// The program can read the chip (flash, IDs) to keep a copy
#define BOARD_HAS_READ_MEMORY

#define DEFAULT_RT_DOWN 11
#define DEFAULT_RT_UP 11
#define SOUL_DEFAULT_FLAGS (SOUL_KEY_INTENT | SOUL_KEY_PRINT)

// 3.0: the scan runs by itself (TIM3, both ADCs, DMA1; soul_ch32v_hw.c)
#define SA_CHAIN 1
// A visit's sequences are worked out beforehand, not in the interrupt
#define SA_CHAIN_PACK 1
// Keys that move or are held are read between the addresses ("always reading")
#define SA_CHAIN_LIVE 1
// (Short of RAM: the default profile, only needed while one is reset, is made
// in the memory of the measured noise, src/eeconfig.c)
#define EECONFIG_SCRATCH_NOISE 1
#include "soul_chain_config.h"
