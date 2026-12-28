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

// Readings further apart than this are too few to go by, us; how long a speed
// right at the limit takes is the filter's rule for that times the key's noise
// level (`calm`) / 256 times this, for so many live keys; and the filter's rule
// for a key that is not followed is MT_OTHERS times as long. That rule is only
// for a key that the filter sees go down: one that had stopped was still fast
// for 1.5 ms, by its speed over that time. Its trend is at least MT_MOVING, 1/16
// counts
#if defined(MATRIX_FILTER2) && MATRIX_FILTER2 > 550
// (A slow scan, 250 to 800 us between two readings of a moving key: longer,
// or a finger that brushed two or three keys pressed one; and four times as long
// for a key that is not followed: next to a struck one, with six keys up, some
// pressed)
#if defined(SA_LIVE_EVEN)
// (The universal builds on the other chips: a scan of up to 550 us, a moving key
// is read every 100 us or so, as on the Keychron boards. How slow one is they do
// not know until the wiring is learnt, matrix_pace. On a slower one, 300 to 700
// us between two readings, a key's level is higher as well, so 7 is as long there
// as 12 is here)
static bool mt_slow = true;
#define MT_GAP_US 1600u
// (`keys`: those that are not down. With more than two on their way each is
// read so seldom that one that slows down still looks fast: of five or six keys
// knocked together one in 30 pressed)
#define MT_HOLD(keys)                                                          \
  ((mt_slow ? 7u : 6u) + ((keys) > 2 ? ((keys) - 2) * 16u : 0u))
#define MT_OTHERS (mt_slow ? 4 : 2)
#else
#define MT_GAP_US 800u
#define MT_HOLD(keys) 8u
#define MT_OTHERS 4
#endif
#define MT_MOVING 40
#define MT_DEEPER 32
#else
// (Three addresses with live keys: each is read every 161 us)
#define MT_GAP_US 180u
#if defined(MATRIX_LIVE_TURN_US)
// (The MAD68 HE and Keychron boards: a key is read less often than on the 8000
// Hz ones, and their filter is closer to the finger near the top: as long as on
// a slow scan, nearly, and the whole floor)
#define MT_HOLD(keys) 6u
#define MT_OTHERS 2
#define MT_MOVING 40
#define MT_DEEPER 32
#define MT_QUIET 0
#if defined(ADC_QUICK_SETTLE) // (Keychron)
#define MT_ALONE(calm) (52 + ((calm) & 127) / 2)
#else
#define MT_ALONE(calm) (21 + ((calm) & 127) * 3 / 4)
#endif
// (... and 3 counts more: when the noise doubled at once, 10 keys that nobody
// touched pressed in 23 s with a point of 0.1 mm, before the floor had learnt
// it, and with 2 more still 4 in half an hour. 3.1.1: none. It costs 100 us
// there: sa_guard.py noise)
#define MT_SPARE 3
#else
#define MT_HOLD(keys) (keys)
#define MT_OTHERS 2
#define MT_MOVING 24
#define MT_ALONE(calm) (24 + ((calm) & 127) / 2)
#endif
#endif
// No key is read live at all (always reading switched off, or the driver found
// its live readings wrong): every key goes by the filter then, and waiting
// MT_OTHERS times as long was up to 0.8 ms later than 3.1.1 at 200 mm/s, with a
// tenth of its accidental touches. So: the time of 3.1.1, and a trend of
// MT_ALONE at least (more on a noisy key, by its level), which costs a real press
// next to nothing and leaves many of those touches out. Not in Lowest point
// mode, which is as early as 3.1.1 without it. (Not set on a slow scan: it has
// nothing to win there)
#if defined(MT_ALONE)
#define MT_ALONE_US 2000u
#endif
// A key this deep (0.38 mm) and over its limit by the filter's speed is a
// stroke, whatever is still being waited for: a finger that brushes a key or
// slips onto it goes less deep. (Without this, with the default settings, a
// real stroke waited 1 to 8 ms longer than in 3.1.1 wherever the wait had been
// made longer, two keys at once above all: sa_tails.py)
#define MT_DEEP 24
// ... and from MT_DEEPER on (0.5 mm, only where it is set above: a slow scan,
// the MAD68 HE and Keychron), 7/8 of the limit is over it. 3.1.1 pressed a
// stroke of 94 to 150 mm/s there up to 4 ms before the finger was at the limit;
// after waiting for the limit itself they came that much later than before
#if !defined(MT_SPARE)
#define MT_SPARE 0
#endif
#if !defined(MT_QUIET)
// A key with a level over this keeps the whole floor (matrix.c matrix_live_sure)
#define MT_QUIET MF2_NOISY
#endif
// What matrix_live_sure returns for a key that is over its limit right now: as
// good as for ever, for how long a speed has to stay
#define MT_OVER (UINT32_MAX - 1u)
// A reading is at most this much deeper than expected: lights that come on
// are no finger. 1/256 counts
#define MT_JUMP 768
// The most trend a key starts with, 1/16 counts: about 45 mm/s
#define MT_START 16

/**
 * Start from the filter: its value and its trend (matrix_filter2.h), 1/16
 * counts over rest. The trend was halved when the key went live: a key that
 * sets off goes about half of that further every 256 us. (Not more than
 * MT_START for a start: a key next to one that is struck, read again after a
 * gap, was taken for a fast one by the trend it still had)
 */
static inline void mt_start(track_t *k, int32_t at, int32_t trend) {
  k->x = (at + trend) * 16;
  k->w = (trend > MT_START ? MT_START : trend) * 8;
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
  // (180: about where that is most, for one that was read late)
  const int32_t c = p > 180 ? 180 : p;
  e = e * (c * (1024 - 3 * c) >> 9) >> 8;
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
