/*
 * Where a key is and how fast it goes, from its readings (round 9): what the
 * early press (Intent Trigger, Ultra Click, Lowest point mode) goes by on a
 * key that is always read (MATRIX_LIVE).
 *
 * The filtered reading is behind a moving finger, a speed taken over the last
 * 1.5 ms of it is 0.75 ms behind that, and the speed then had to stay over the
 * limit for 0.5 ms: 1 to 2 ms in all, however often the key is read. This
 * follows place and speed together, on the readings themselves, looking back
 * about a quarter of a millisecond: a key at a steady speed is where this says
 * it is, with no lag. (It never looks ahead: a key that stops is seen to stop.)
 * How long the speed must be over the limit goes by how far it is over it.
 *
 * What it takes was picked by false presses (sa_brush_test.c), the delay after
 * that (sa_delay_test.c): research round 9, A-early-press.md.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

typedef struct {
  int32_t x;        // where it is, 1/256 counts over its rest
  int32_t w;        // how far it goes in 256 us, 1/256 counts
  int32_t low;      // the highest up it was since it set off, 1/256 counts
  uint32_t over_us; // since when it is over its limit at its point
  bool on;          // followed (false: starts afresh at the next reading)
  bool over;
} track_t;

// Readings further apart than this are too few to go by: us (three addresses
// with live keys: each is read every 161 us)
#define MT_GAP_US 180u
// A reading is at most this much deeper than expected: lights that come on
// are no finger. 1/256 counts
#define MT_JUMP 768

/**
 * Start from the filter: its value and its trend (matrix_filter2.h), 1/16
 * counts over rest. A key that sets off goes about half the trend further every
 * 256 us; a quarter here, as part of the trend that woke it is noise
 */
static inline void mt_start(track_t *k, int32_t at, int32_t trend) {
  k->x = (at + trend) * 16;
  k->w = trend * 4;
  k->low = at * 16;
  k->over = false;
  k->on = true;
}

/** A new reading, 1/256 counts over rest, dt us (MT_GAP_US at most) later */
static inline void mt_step(track_t *k, int32_t z, uint32_t dt) {
  // (With p = dt / 256 us these are the gains of a critically damped tracker,
  // 1 - exp(-2p) for the place and (1 - exp(-p))^2 for the speed)
  const int32_t p = (int32_t)dt;
  const int32_t was = k->x + (k->w * p >> 8);
  int32_t e = z - was;
  if (e > MT_JUMP)
    e = MT_JUMP;
  e = e * (p * (1024 - 3 * p) >> 9) >> 8;
  k->x = was + e;
  k->w += e >> 1;
  if (k->x < k->low)
    k->low = k->x;
}

/**
 * Over its limit for long enough? (Call it on every reading that is over it,
 * and clear `over` on one that is not.)
 *
 * @param speed, limit In the same unit, a fine one: well over 2^12, under 2^29
 * @param us How long a speed right at the limit takes, up to about 1000. At
 * twice the limit: no time, in between in proportion
 */
static inline bool mt_sure(track_t *k, uint32_t speed, uint32_t limit,
                           uint32_t us, uint32_t now_us) {
  if (!k->over) {
    k->over = true;
    k->over_us = now_us;
  }
  return (int32_t)((now_us - k->over_us) * (limit >> 12)) >=
         (int32_t)us * ((int32_t)(2 * limit - speed) >> 12);
}
