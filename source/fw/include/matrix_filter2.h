/*
 * Key filter 2 (round 7 W4, round 9): as quiet as the filter before it at
 * rest, and with the finger, not behind it, when a key moves.
 *
 * The filter before it (matrix.c: 1/8 of the way per scan, 3/4 once 64 counts
 * behind) has to be up to 64 counts wrong before it hurries. Noise goes both
 * ways, a finger only one way. So this one also keeps the average of the last
 * few errors, sign and all (the trend). On a key at rest that average stays
 * near 0 and the filter is the old one, 1/8 a scan. On a moving key every
 * error points the same way, and once the trend is past the key's own noise
 * (its level) two things happen:
 *
 *  - the filter speeds up, to all of the way in one reading
 *  - what it still trails by is added on (the lead). At a steady speed a
 *    filter like this stays behind by the same amount for ever, and that
 *    amount is the trend, so the trend says how much is missing. Never past
 *    the last two readings: a finger that stops is not run over
 *
 * Up to round 8 there was only the first, and it closed the gap no further
 * than to the level: 2 counts, 0.5 ms and more on a slow press. The lead is no
 * look into the future. It is where the key is now, as far as was read.
 *
 * Integers only, no division, 8 bytes a key.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

// Per key, 8 bytes
typedef struct {
  uint32_t last; // the last reading (low half) and the one before, 1/16 counts
  int8_t trend;  // average of the last errors, 1/16 counts
  int8_t frac;   // the filtered value's fraction, 1/16 counts (-8..7)
  int8_t lead;   // how much of the filtered value is lead, 1/16 counts
  uint8_t calm;  // this key's own noise level for the trend, 1/16 counts
} mf2_key_t;

// The spike gate, 1/16 counts (at most 16 counts, as before). A lone wild
// reading that passes moves the trend by a quarter of it: on a slow board not
// past the level, read often to just past it, and there one reading is not
// enough
#define MF2_SPIKE(calm) (3 * ((calm) > 67 ? 67 : (calm)) + 55)
// The lead starts at 3/4 of the level: it comes in softly from there, and it
// is given back as softly when the finger stops
#define MF2_LEAD_FROM(calm) ((calm) - ((calm) >> 2))
// A key with a level over this (more than about 2 counts of noise) is not
// followed all the way: what it then does at a stop is its noise
#define MF2_NOISY 64
// ... and from this level on (about 1.7 counts) a stopped finger's noise alone
// looks like small movements (matrix.c)
#define MF2_LOUD 52
// Gain of a key at rest, 1/64; the trend moves 1/4 of the way a reading
#define MF2_SLOW 8
#define MF2_TREND_SHIFT 2

/**
 * The least level, 1/16 counts (a quiet key's), for the time between two
 * readings of one key, in us
 *
 * The noise of one reading does not depend on how often the key is read, so
 * neither does the number of readings it takes to tell a finger from noise:
 * the constants count scans, and a faster scan makes everything faster in ms.
 *
 * Read often (the first one), a key waits for a second reading that agrees:
 * lights that come on move every key at once, and the common movement
 * (matrix.c) shows it only in the next. On a slow board that would be a whole
 * scan of delay. There a finger's steps are large, and the level is higher.
 */
#define MF2_LEAST_FAST 32
#define MF2_LEAST_SLOW 56
#define MF2_LEAST(us) ((us) <= 550 ? MF2_LEAST_FAST : MF2_LEAST_SLOW)

// A key's own level (`calm`, one byte a key) at this or anything over 127: the
// trend never gets there, so the filter is the old one. While the keyboard
// calibrates, and on a key with more than about 3.7 counts (sd) of noise
#define MF2_CALM_OFF 255
// A key whose level comes out over this keeps the old filter
#define MF2_CALM_MOST 112

// The old filter's rush, kept: an error of 64 counts or more takes at least
// 3/4, trend or no trend (MATRIX_LOOP_FAST_DELTA)
#define MF2_FAR (64 * 16)
#define MF2_FAR_GAIN 48

/**
 * A key's level from the boot calibration: `peak` is the largest trend (either
 * way) it showed at rest with MF2_CALM_OFF. A quiet key gets the least level.
 */
static inline uint8_t mf2_calm_boot(uint32_t peak, int32_t least) {
  const uint32_t v = peak + peak / 2;
  return (uint8_t)(v < (uint32_t)least ? (uint32_t)least
                   : v > MF2_CALM_MOST ? MF2_CALM_OFF
                                       : v);
}

/**
 * ... and from the noise measured at rest since: standard deviation of the
 * raw readings x10 (soul_noise_sd10). (The trend's own is 0.4 of that, so
 * this is 4.7 of them)
 */
static inline uint8_t mf2_calm_noise(uint32_t sd10, int32_t least) {
  const uint32_t v = 3 * sd10;
  return (uint8_t)(v < (uint32_t)least ? (uint32_t)least
                   : v > MF2_CALM_MOST ? MF2_CALM_OFF
                                       : v);
}

/** The level for a reading that is the average of 4: half the noise */
static inline uint32_t mf2_calm_live(uint32_t calm) {
  return calm == MF2_CALM_OFF ? calm : calm / 2;
}

/** Start a key at a reading (whole counts). `calm` is left as it is */
static inline void mf2_seed(mf2_key_t *k, uint16_t *filtered, uint32_t raw) {
  *filtered = (uint16_t)raw;
  k->last = raw << 20 | raw << 4;
  k->trend = 0;
  k->frac = 0;
  k->lead = 0;
}

/**
 * One new reading of a key at rest: mf2_step for nearly every key in every
 * scan, in a third of the time
 *
 * @param off What mf2_step returns
 * @return false: it is more than that (it moves, a spike, lights), nothing is
 * done yet, mf2_step has to do it
 */
__attribute__((always_inline)) static inline bool
mf2_rest(mf2_key_t *k, uint16_t *filtered, uint32_t raw16, int32_t calm,
         int32_t shift, int32_t *off) {
  const uint32_t last = k->last;
  const int32_t r = (int32_t)raw16, gate = MF2_SPIKE(calm);
  if (__builtin_expect(
          (uint32_t)(r - 2 * (int32_t)(last & 0xFFFF) + (int32_t)(last >> 16) +
                     gate) > 2u * (uint32_t)gate, 0))
    return false;
  const int32_t acc = (int32_t)*filtered * 16 + k->frac, err = r - acc;
  int32_t t = k->trend;
  t += (err - t) >> MF2_TREND_SHIFT;
  // (while the common shift moves the level is higher: mf2_step knows)
  const int32_t from = MF2_LEAD_FROM(calm);
  if (__builtin_expect((uint32_t)(t + from) > 2u * (uint32_t)from, 0) ||
      __builtin_expect(((int32_t)k->lead | (shift & ~7)) != 0, 0) ||
      __builtin_expect((uint32_t)(err + MF2_FAR - 1) > 2u * (MF2_FAR - 1), 0))
    return false;
  t = t > 127 ? 127 : t;
  t = t < -128 ? -128 : t;
  k->last = last << 16 | raw16;
  k->trend = (int8_t)t;
  const int32_t now = acc + ((err * MF2_SLOW + (63 & ~(err >> 31))) >> 6);
  const int32_t f = (now + 8) >> 4;
  *filtered = (uint16_t)f;
  k->frac = (int8_t)(now - f * 16);
  *off = (r >> 4) - f;
  return true;
}

/**
 * One new reading of one key
 *
 * @param filtered The key's filtered value, whole counts (adc_filtered)
 * @param raw16 The reading in 1/16 counts, 0..65520 (so a common shift can be
 * taken off to 1/16 count: `raw * 16 - cm16`, clamped)
 * @param calm k->calm, or mf2_calm_live of it
 * @param shift More while something moves every key at once: half of how far
 * the common shift moved since the last scan. The level is that much higher,
 * and after a count of it what the trend has seen is forgotten (a
 * lighting step is not a finger)
 * @param rest, floor The key's rest and its noise floor. A key that has not
 * left it must have had its trend past the level in the last reading too, on
 * a slow board as well (sa_holds_test.c: a 3 ms press on 2 of 80 keys when
 * lights came on without this)
 * @param least MF2_LEAST: how often the key is read
 *
 * @return The reading let through minus the filtered value, whole counts
 */
__attribute__((always_inline)) static inline int32_t
mf2_step(mf2_key_t *k, uint16_t *filtered, uint32_t raw16, int32_t calm,
         int32_t shift, const uint16_t *rest, const uint8_t *floor,
         int32_t least) {
  const uint32_t last = k->last;
  const int32_t p1 = (int32_t)(last & 0xFFFF), p2 = (int32_t)(last >> 16);
  int32_t r = (int32_t)raw16;
  k->last = last << 16 | raw16;
  const int32_t was = k->trend;
  // Spike gate, as before: off the straight line through the last two by more
  // than this -> the median of the last three. On a slow board a finger that
  // speeds up does that as well, and came a whole scan late: not on a key that
  // is known to move that way. (Read often, a finger hardly does, but lights
  // that change do)
#if defined(SA_LIVE_EVEN)
  // (A live reading on a slow board, calm half of k->calm, comes 300 us and more
  // after the one before: as far off the line is no spike there either)
  const int32_t gate =
      MF2_SPIKE(least == MF2_LEAST_FAST || k->calm == MF2_CALM_OFF ? calm : k->calm);
#else
  const int32_t gate = MF2_SPIKE(calm);
#endif
  if (__builtin_expect(
          (uint32_t)(r - 2 * p1 + p2 + gate) > 2u * (uint32_t)gate, 0) &&
      (least == MF2_LEAST_FAST ||
       !(r > p1 ? was > calm && p1 >= p2 : -was > calm && p1 <= p2))) {
    const int32_t lo = p1 < p2 ? p1 : p2, hi = p1 < p2 ? p2 : p1;
    r = r < lo ? lo : r > hi ? hi : r;
  }

  // (When the trend is forgotten, below, the lead it gave stays: taking it
  // back all at once let go of a key that was just pressed)
  const bool forget = shift > 7;
  const int32_t acc =
      (int32_t)*filtered * 16 + k->frac - (forget ? 0 : k->lead);
  const int32_t err = r - acc;
  // The trend, kept within a signed byte (8 counts, one SSAT): a stroke that
  // ended is forgotten soon and a turn is seen sooner
  int32_t t = was + ((err - was) >> MF2_TREND_SHIFT);
  t = t > 127 ? 127 : t;
  t = t < -128 ? -128 : t;
  if (__builtin_expect(forget, 0))
    t = 0;
  k->trend = (int8_t)t;

  int32_t gain = MF2_SLOW, lead = 0;
  const int32_t from = MF2_LEAD_FROM(calm);
  if (__builtin_expect((uint32_t)(t + from) > 2u * (uint32_t)from, 0)) {
    const int32_t back = t >> 31; // 0 or -1
    const int32_t size = ((t ^ back) - back) - shift;
    const int32_t before = ((was ^ back) - back) - shift;
    // Moving: 1/32 more for every 1/16 count past the level, if this error
    // points the same way (a key that stops is not pushed past its stop). It
    // takes two readings that agree, and the smaller of the two counts: a
    // step of the lights during a stroke is not followed at once
    const bool one = least != MF2_LEAST_FAST && *filtered > *rest + *floor;
    const int32_t past = (one || before > size ? size : before) - calm;
    const int32_t most = calm > MF2_NOISY ? 48 : 64;
    if (past > 0 && (err ^ t) >= 0) {
      gain += 2 * past;
      gain = gain > most ? most : gain;
    }
    if (before > from && size > from)
      lead = 2 * (size - from) < size ? 2 * (size - from) : size;
  }
  if (__builtin_expect((uint32_t)(err + MF2_FAR - 1) > 2u * (MF2_FAR - 1), 0) &&
      gain < MF2_FAR_GAIN)
    gain = MF2_FAR_GAIN;
  // Rounded away from zero, as before: it always arrives at its input (>> of
  // a negative number rounds down on every compiler used here)
  int32_t out = acc + ((err * gain + (63 & ~(err >> 31))) >> 6);
  if (__builtin_expect(lead, 0)) {
    // The lead: what is still missing after this step, up to the further of
    // the last two readings (one alone is as often short of the key as past
    // it), or on a noisy key the nearer
    const int32_t back = t >> 31;
    const int32_t to_r = ((r - out) ^ back) - back;
    const int32_t to_p = ((p1 - out) ^ back) - back;
    const int32_t room = (calm > MF2_NOISY) == (to_r > to_p) ? to_p : to_r;
    lead = (lead * (64 - gain)) >> 6;
    lead = lead > room ? room : lead;
    lead = lead < 0 ? 0 : lead;
    lead = (lead ^ back) - back;
    out += lead;
  }
  k->lead = (int8_t)lead;
  const int32_t f = (out + 8) >> 4;
  *filtered = (uint16_t)f;
  k->frac = (int8_t)(out - f * 16);
  return (r >> 4) - f;
}
