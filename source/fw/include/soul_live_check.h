/*
 * "Always reading" on boards nobody has tried it on (SA_LIVE_PROVED,
 * src/soul_at32.c, soul_walk_live.h): does a live reading say the same as the
 * scan's own of that key?
 *
 * One key after the other: the scan's reading must lie between the live ones
 * before and after it. Off by LC_MOST counts on average over 16 of them, twice in
 * a row, or by far more once: no more live readings until the next power-up. (A
 * key too fast for the main loop is off by a few counts too, but never 32 times)
 * What is that far off counts on with the next key: a key whose readings jump
 * comes and goes, and starting again each time took up to 190 ms (round 9).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "common.h"

#define LC_READINGS 16
#define LC_MOST 8 // counts
#define LC_FAR 40
#define LC_NONE 0xFF

typedef struct {
  uint32_t seq, sum; // the scan of the reading before; 1/16 counts
  int32_t was;
  uint8_t key, n; // (LC_NONE: the next one read)
  bool again;
} live_check_t;

// The keys read live now (it goes on with its key when others come and go)
static inline void live_check_keys(live_check_t *c, const uint8_t *keys,
                                   uint32_t n) {
  if (c->key != LC_NONE && !memchr(keys, c->key, n))
    c->key = LC_NONE;
}

/**
 * A live reading of `key`
 *
 * @param seq How many times the scan has read it so far
 * @param own16, raw16 The scan's newest reading of it, and this one, 1/16 counts
 * @return true: live readings can not be trusted on this board
 */
static bool live_check(live_check_t *c, uint8_t key, uint32_t seq,
                       int32_t own16, int32_t raw16) {
  if (c->key == LC_NONE) {
    if (c->sum <= LC_FAR * 16 * c->n)
      memset(c, 0, sizeof(*c));
    c->seq = 0;
    c->key = key;
  }
  if (key != c->key)
    return false;
  if (c->seq && seq != c->seq) {
    const int32_t lo = raw16 < c->was ? raw16 : c->was;
    const int32_t hi = raw16 < c->was ? c->was : raw16;
    c->sum += (uint32_t)(own16 < lo ? lo - own16 : own16 > hi ? own16 - hi : 0);
    if (++c->n == LC_READINGS) {
      const bool off = c->sum > LC_MOST * 16 * LC_READINGS;
      const bool bad =
          off && (c->again || c->sum > LC_FAR * 16 * LC_READINGS);
      c->again = off;
      c->n = 0;
      c->sum = 0;
      if (bad)
        return true;
      if (!off) {
        c->key = LC_NONE;
        return false;
      }
    }
  }
  c->seq = seq;
  c->was = raw16;
  return false;
}
