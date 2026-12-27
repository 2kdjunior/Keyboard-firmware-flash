/*
 * What the universal builds' scan gives the matrix (hardware/analog_api.h):
 * for the board_def.h of the chips other than the AT32F405, as in its own.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#if defined(SOUL_AT32_UNIVERSAL)
// The wiring block says how many keys the board has
#define ANALOG_HAS_KEY_COUNT 1
#if defined(SA_SETTLE_WORK)
#define ANALOG_HAS_COLUMN_SEQ 1
#define ANALOG_HAS_COLUMN_HOOK 1
#endif
#if defined(SA_WALK_LIVE)
#define ANALOG_HAS_LIVE 1
#define ANALOG_LIVE_FAST 3 // (every third live reading goes to a held key)
#define ANALOG_HAS_SCAN_US 1
#endif
#if defined(SA_CHAIN)
#define ANALOG_HAS_FRAME_COUNT 1
#define ANALOG_HAS_LIVE 1
#if defined(SA_LIVE_EVEN)
#define ANALOG_LIVE_FAST 3 // (every third live reading goes to a held key)
#endif
#define ANALOG_HAS_SCAN_US 1
#endif
#endif
