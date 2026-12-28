/*
 * What a compact build leaves out (docs/ANY-CHIP.md "The compact images"):
 * keyboard.json _soul.defines sets these for every file.
 *   SOUL_NO_GAMEPAD     the XInput gamepad
 *   SOUL_NO_TRICKS      Dynamic Keystroke, macros and Tap Dance (Tap-Hold,
 *                       Toggle and SOCD stay)
 *   SOUL_NO_LOWEST      Lowest point mode
 *   SOUL_NO_NEIGHBOURS  the neighbour shadow
 *   SOUL_NO_EXTRAS      Quick Stop, Multi-tap, the misclick key, the list of
 *                       strokes that never fired
 *   SOUL_ONLY_WIRE      the first key finder, which the program drove pin by
 *                       pin (SOULWIRE boards only: the finder on the keyboard)
 *   SOUL_NO_FINDER      the key finder on the keyboard: it is used once, so where
 *                       the flash is full it has a file of its own (the
 *                       keyboards that end in -setup, docs/AT32-KEY-FINDER.md)
 *   SOUL_NO_LEARN_SETTLE the learnt select-line wait (the default one stays)
 * Lights, the live learning keys, the event log and the main-loop speed
 * counters have their own switches (SOUL_LIGHT, SOUL_LIVE, SOUL_EVENTS,
 * SOUL_STATS). INFO (0xC0) tells the program (docs/PROTOCOL.md).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdint.h>

#define SOUL_LEFT_GAMEPAD 0x01u
#define SOUL_LEFT_TRICKS 0x02u
#define SOUL_LEFT_LOWEST 0x04u
#define SOUL_LEFT_NEIGHBOURS 0x08u
#define SOUL_LEFT_EXTRAS 0x10u
#define SOUL_LEFT_OLD_FINDER 0x20u
#define SOUL_LEFT_FINDER 0x40u

// INFO [58] [59] "SL", then [60] what is left out. (Up to 3.1.1 the
// answer buffer kept old bytes, so an older build may have anything here: the
// two letters say the byte is meant.)
static inline void soul_left_out(uint8_t *out) {
  uint8_t bits = 0;
#if defined(SOUL_NO_GAMEPAD)
  bits |= SOUL_LEFT_GAMEPAD;
#endif
#if defined(SOUL_NO_TRICKS)
  bits |= SOUL_LEFT_TRICKS;
#endif
#if defined(SOUL_NO_LOWEST)
  bits |= SOUL_LEFT_LOWEST;
#endif
#if defined(SOUL_NO_NEIGHBOURS)
  bits |= SOUL_LEFT_NEIGHBOURS;
#endif
#if defined(SOUL_NO_EXTRAS)
  bits |= SOUL_LEFT_EXTRAS;
#endif
#if defined(SOUL_ONLY_WIRE)
  bits |= SOUL_LEFT_OLD_FINDER;
#endif
#if defined(SOUL_NO_FINDER)
  bits |= SOUL_LEFT_FINDER;
#endif
  out[58] = 'S';
  out[59] = 'L';
  out[60] = bits;
}

// The kinds of advanced key this build runs: the others do nothing
#if defined(SOUL_NO_TRICKS)
#define SOUL_AK_KIND(t)                                                        \
  ((t) == AK_TYPE_NULL_BIND || (t) == AK_TYPE_TAP_HOLD ||                      \
           (t) == AK_TYPE_TOGGLE                                               \
       ? (t)                                                                   \
       : AK_TYPE_NONE)
#else
#define SOUL_AK_KIND(t) (t)
#endif
