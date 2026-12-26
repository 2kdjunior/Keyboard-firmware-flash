/*
 * Key filter 2 (round 7, W4): as quiet as before at rest, right behind the
 * finger when a key moves.
 *
 * The filter before it (matrix.c: 1/8 of the way per scan, 3/4 once 64 counts
 * behind) has to be up to 64 counts wrong before it hurries. Near the top 64
 * counts are more than 1 mm: on an ordinary press the keyboard sees the key
 * about 1.4 ms late at 4,200 scans/s and 1.8 ms late at 2,400 (core/bench/
 * accuracy_bench.c, a model). Noise goes both ways, a finger only one way. So
 * this one also keeps the average of the last few errors, sign and all (the
 * trend). On a key at rest that average stays near 0 and the filter is the
 * old one, 1/8 a scan. On a moving key every error points the same way, and
 * once the trend is past the key's own noise (2 counts on a quiet key) the
 * filter speeds up, to 7/8 of the way a scan. On every scan its gain is the old
 * filter's or more, so no press is seen later than before.
 *
 * Integers only, no division, 3 bytes a key more than the old filter.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#include <stdint.h>

// All gains in 1/64, all levels in 1/16 counts
typedef struct {
  uint8_t slow;  // gain of a key at rest
  uint8_t fast;  // gain of a key moving
  uint8_t thr;   // least trend that is no longer noise (a quiet key's)
  uint8_t shift; // the trend moves 1/2^shift of the way per scan
  uint8_t spike; // whole counts, see the spike gate
} mf2_cfg_t;

// Per key, 8 bytes with one spare (raw_prev, raw_prev2 and ema_frac, which it
// replaces: 5)
typedef struct {
  uint32_t last; // the last reading (low half) and the one before, 1/16 counts
  int8_t trend;  // average of the last errors, 1/16 counts
  int8_t frac;   // the filtered value's fraction, 1/16 counts (-8..7)
  uint8_t spare; // (free)
  uint8_t calm;  // this key's own noise level for the trend, 1/16 counts
} mf2_key_t;

/**
 * Constants for the time between two readings of one key, in us. A constant
 * expression: with a constant `us` nothing of it is left at run time.
 *
 * The noise of one reading does not depend on how often the key is read, so
 * neither does the number of readings it takes to tell a finger from noise:
 * the constants count scans, and a faster scan makes everything faster in ms.
 * Only on slow boards do a finger's steps get large enough to pay for a
 * higher level.
 */
#define MF2_CFG(us)                                                            \
  ((us) <= 550 ? (mf2_cfg_t){8, 56, 32, 3, 16} : (mf2_cfg_t){8, 56, 40, 3, 16})

// A key's own level (`calm`, one byte a key) at this or anything over 127: the
// trend never gets there, so the filter is the old one. While the keyboard
// calibrates, and on a key with more than about 6 counts (sd) of noise
#define MF2_CALM_OFF 255
// A key whose level comes out over this keeps the old filter (a keyboard's
// config.h: 90 = about 4.5 counts of noise)
#if !defined(MF2_CALM_MOST)
#define MF2_CALM_MOST MF2_CALM_OFF
#endif

// The old filter's rush, kept: an error of 64 counts or more takes at least
// 3/4, trend or no trend (MATRIX_LOOP_FAST_DELTA)
#define MF2_FAR (64 * 16)
#define MF2_FAR_GAIN 48

/**
 * A key's level from the boot calibration: `peak` is the largest trend (either
 * way) it showed at rest with MF2_CALM_OFF. A quiet key gets the least level.
 */
static inline uint8_t mf2_calm_boot(uint32_t peak, const mf2_cfg_t c) {
  const uint32_t v = peak + peak / 2;
  return (uint8_t)(v < c.thr ? c.thr : v > MF2_CALM_MOST ? MF2_CALM_OFF : v);
}

/**
 * ... and from the noise measured at rest since: standard deviation of the
 * raw readings x10 (soul_noise_sd10)
 */
static inline uint8_t mf2_calm_noise(uint32_t sd10, const mf2_cfg_t c) {
  const uint32_t v = 2 * sd10;
  return (uint8_t)(v < c.thr ? c.thr : v > MF2_CALM_MOST ? MF2_CALM_OFF : v);
}

/** Start a key at a reading (whole counts). `calm` is left as it is */
static inline void mf2_seed(mf2_key_t *k, uint16_t *filtered, uint32_t raw) {
  *filtered = (uint16_t)raw;
  k->last = raw << 20 | raw << 4;
  k->trend = 0;
  k->frac = 0;
}

/**
 * One new reading of one key
 *
 * @param filtered The key's filtered value, whole counts (adc_filtered)
 * @param raw16 The reading in 1/16 counts, 0..65520 (so a common shift can be
 * taken off to 1/16 count: `raw * 16 - cm16`, clamped)
 * @param calm k->calm; more while something moves every key at once (see
 * W4-accuracy.md: + half of how far the common shift moved since the last
 * scan, so a lighting step is not taken for a finger)
 * @param still The key has not left its rest (filtered within its noise floor).
 * Then the trend must have been past the level in the last scan too: lights
 * that come on move every key in one scan, and the common shift shows it one
 * scan later (sa_holds_test.c: a 3 ms press on 2 of 80 keys without this)
 *
 * @return The reading let through minus the filtered value, whole counts
 */
__attribute__((always_inline)) static inline int32_t
mf2_step(mf2_key_t *k, uint16_t *filtered, uint32_t raw16, int32_t calm,
         uint32_t still, const mf2_cfg_t c) {
  const uint32_t last = k->last;
  const int32_t p1 = (int32_t)(last & 0xFFFF), p2 = (int32_t)(last >> 16);
  int32_t r = (int32_t)raw16;
  k->last = last << 16 | raw16;
  // Spike gate, as before: off the straight line through the last two by more
  // than this -> the median of the last three. (A lone wild reading that passes does not
  // start the fast gain: spike * 16 / 2^shift is not over `thr`)
  const int32_t gate = c.spike * 16;
  if (__builtin_expect((uint32_t)(r - 2 * p1 + p2 + gate) > 2u * (uint32_t)gate, 0)) {
    const int32_t lo = p1 < p2 ? p1 : p2, hi = p1 < p2 ? p2 : p1;
    r = r < lo ? lo : r > hi ? hi : r;
  }

  const int32_t acc = (int32_t)*filtered * 16 + k->frac;
  const int32_t err = r - acc;
  // The trend, kept within a signed byte (8 counts, one SSAT): a stroke that
  // ended is forgotten soon and a turn is seen sooner
  const int32_t was = k->trend;
  int32_t t = was + ((err - was) >> c.shift);
  t = t > 127 ? 127 : t;
  t = t < -128 ? -128 : t;
  k->trend = (int8_t)t;

  int32_t gain = c.slow;
  // Moving: the trend is past the noise and this error points the same way
  // (so a key that stops is not pushed past its stop)
  const int32_t down = err >> 31; // 0 or -1
  const int32_t along = (t ^ down) - down;
  if (__builtin_expect(along > calm, 0) &&
      (!still || (was ^ down) - down > calm)) {
    gain += along - calm; // 1/64 more for every 1/16 count past the level
    if (gain > c.fast)
      gain = c.fast;
  }
  if (__builtin_expect((uint32_t)(err + MF2_FAR - 1) > 2u * (MF2_FAR - 1), 0) &&
      gain < MF2_FAR_GAIN)
    gain = MF2_FAR_GAIN;
  // Rounded away from zero, as before: it always arrives at its input (>> of
  // a negative number rounds down on every compiler used here)
  const int32_t now = acc + ((err * gain + (63 & ~down)) >> 6);
  const int32_t f = (now + 8) >> 4;
  *filtered = (uint16_t)f;
  k->frac = (int8_t)(now - f * 16);
  return (r >> 4) - f;
}
