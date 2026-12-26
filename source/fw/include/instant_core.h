/*
 * Soul Instant 68: what the talker does with the readers' frames. Plain C, no
 * hardware: src/hardware/at32f405xx/instant_link.c and the PC tests
 * (keyboards/soul-instant/tests) both use it.
 *
 * The frame is described in ../../instant/common/instant_frame.h; the decoder
 * here gives the same answer as instant_frame_decode in a fifth of the time
 * (checked against it by the tests).
 *
 * Which way a key's reading moves when it is pressed (the sensor and the
 * magnet's pole decide that) is found by the keyboard itself, for each key:
 * see instant_wrong_way.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#define IC_READERS 3
#define IC_INPUTS 23
#define IC_NONE 0xFF
#define IC_ALL_INPUTS 0x7FFFFFu

// Bad frames in a row before the stream is lined up again
#define IC_BAD_LIMIT 3
// A key reading this far on the wrong side of its rest for this many columns'
// turns is wired the other way round (a neighbour's magnet moves it by tens)
#define IC_FLIP_COUNTS 220u
#define IC_FLIP_TURNS 9
// A key that is not being followed yet is worked on at once when its newest
// reading is this many counts past its filtered one
#if !defined(IC_WAKE_COUNTS)
#define IC_WAKE_COUNTS 6u
#endif

// One input's readings, as the sensor gave them (ic_reader_t.flip is applied
// when they are used: three readers send 425 000 frames a second, so what is
// done for each of them has to be little)
typedef struct {
  uint32_t acc;  // since it was last used: their sum | their number << 20
  uint32_t last; // the newest one
  uint32_t turn; // 0xFFF for a key whose reading falls when it goes down
  uint32_t wake; // the newest one ^ turn over this: the key has clearly moved
} ic_slot_t;

typedef struct {
  uint16_t value; // what analog_read gives
  uint8_t wrong;  // turns in a row on the wrong side of the rest
} ic_key_t;

typedef struct {
  uint32_t good, bad, missed, resyncs;
  uint32_t touched; // inputs with a new reading since the last look
  uint32_t moved;   // ... in a "moving" entry
  uint32_t flip;    // inputs whose reading falls when the key goes down
  uint16_t build;   // 0 = not told yet
  uint16_t silences;
  uint8_t counter;
  uint8_t bad_run;
  bool counting; // `counter` is known
  bool alive;
  bool wrong_reader; // frames that say they are another reader (wires crossed)
} ic_reader_t;

typedef struct {
  ic_reader_t reader[IC_READERS];
  ic_slot_t slot[IC_READERS][32]; // (32: whatever a frame says fits)
  ic_key_t key[NUM_KEYS];
  uint8_t reader_of[NUM_KEYS], input_of[NUM_KEYS];
  uint32_t flip_known[IC_READERS]; // keys that have shown their way round
  bool flip_new;                   // to be saved
} ic_t;

static const uint8_t ic_map[IC_READERS][24] = INSTANT_KEY_MAP;

//--------------------------------------------------------------------+
// CRC-16/CCITT-FALSE, four bytes at a time
//--------------------------------------------------------------------+

static uint16_t ic_crc_table[4][256]; // [n]: the byte, then n zero bytes

static inline void ic_crc_init(void) {
  for (uint32_t b = 0; b < 256; b++) {
    uint32_t c = b << 8;
    for (uint32_t n = 0; n < 4; n++) {
      for (uint32_t i = 0; i < 8; i++)
        c = c & 0x8000u ? (c << 1 ^ 0x1021u) & 0xFFFFu : c << 1;
      ic_crc_table[n][b] = (uint16_t)c;
    }
  }
}

static inline uint32_t ic_crc_word(uint32_t crc, uint32_t w) {
  w ^= crc << 16;
  return (uint32_t)ic_crc_table[3][w >> 24] ^ ic_crc_table[2][w >> 16 & 0xFF] ^
         ic_crc_table[1][w >> 8 & 0xFF] ^ ic_crc_table[0][w & 0xFF];
}

//--------------------------------------------------------------------+
// Frames
//--------------------------------------------------------------------+

static inline void ic_init(ic_t *c) {
  memset(c, 0, sizeof(*c));
  for (uint32_t r = 0; r < IC_READERS; r++)
    for (uint32_t i = 0; i < 32; i++)
      c->slot[r][i].wake = UINT32_MAX; // (not a key, or not calibrated)
  ic_crc_init();
  for (uint32_t r = 0; r < IC_READERS; r++)
    for (uint32_t i = 0; i < IC_INPUTS; i++)
      if (ic_map[r][i] < NUM_KEYS) {
        c->reader_of[ic_map[r][i]] = (uint8_t)r;
        c->input_of[ic_map[r][i]] = (uint8_t)i;
      }
}

static inline void ic_reading(ic_slot_t *slot, uint32_t input, uint32_t v) {
  ic_slot_t *const q = &slot[input];
  q->acc += v + (1u << 20);
  q->last = v;
}

// The CRC of a frame with its CRC, 0 when it is good. The driver has the
// chip's CRC unit do it (a third of the whole work otherwise)
#if !defined(IC_FRAME_CRC)
#define IC_FRAME_CRC ic_frame_crc
#endif
static inline uint32_t ic_frame_crc(uint32_t w0, uint32_t w1, uint32_t w2,
                                    uint32_t w3) {
  uint32_t crc = ic_crc_word(0xFFFFu, w0);
  crc = ic_crc_word(crc, w1);
  crc = ic_crc_word(crc, w2);
  return ic_crc_word(crc, w3);
}

/**
 * `n` frames of reader r (0..2), one after the other as the DMA stored them
 * (first byte in the low bits of each word). Returns the number of good ones;
 * a bad one changes nothing but the counters.
 */
__attribute__((always_inline)) static inline uint32_t
ic_frames(ic_t *c, uint32_t r, const uint32_t *p, uint32_t n) {
  ic_reader_t *const rd = &c->reader[r];
  ic_slot_t *const slot = c->slot[r];
  uint32_t good = 0, pairs = 0, moved_all = 0, counter = 0;
  for (const uint32_t *const end = p + 4u * n; p != end; p += 4) {
    const uint32_t w0 = __builtin_bswap32(p[0]), w1 = __builtin_bswap32(p[1]),
                   w2 = __builtin_bswap32(p[2]), w3 = __builtin_bswap32(p[3]);
    const uint32_t crc = IC_FRAME_CRC(w0, w1, w2, w3);
    const uint32_t e0 = w0 << 1 | w1 >> 31, e1 = w1 >> 14,
                   e2 = w1 << 3 | w2 >> 29, e3 = w2 >> 12;
    const uint32_t i0 = w0 >> 11 & 31u, i1 = w1 >> 26 & 31u,
                   i2 = w1 >> 9 & 31u, i3 = w2 >> 24 & 31u;
    const uint32_t pair = w2 >> 8 & 15u;
    const uint32_t moved = 1u << i0 | 1u << i1 | 1u << i2 | 1u << i3;
    if (__builtin_expect(crc != 0 || w0 >> 24 != (0xA0u | (r + 1u)) ||
                             pair >= 12 || moved > IC_ALL_INPUTS,
                         0)) {
      rd->bad++;
      if (crc == 0 && w0 >> 26 == 0x28u && pair < 12 && moved <= IC_ALL_INPUTS)
        // A good frame of another reader: its legs 40/41 or the wires are
        // wrong. Its keys would land on the wrong places: not used
        rd->wrong_reader = true;
      else if (rd->bad_run < 255)
        rd->bad_run++;
      continue;
    }
    counter = w0;
    good++;
    rd->bad_run = 0;
    moved_all |= moved;
    pairs |= 1u << pair;

    // (Slot 23 is the build number; it lands in a slot no key uses)
    const uint32_t s0 = (w2 & 0xFFu) << 4 | w3 >> 28, s1 = w3 >> 16 & 0xFFFu;
    ic_slot_t *const q = &slot[2 * pair];
    q[0].acc += s0 + (1u << 20);
    q[0].last = s0;
    q[1].acc += s1 + (1u << 20);
    q[1].last = s1;
    // (Last: `last` keeps the newest, and these are never older)
    ic_reading(slot, i3, e3 & 0xFFFu);
    ic_reading(slot, i2, e2 & 0xFFFu);
    ic_reading(slot, i1, e1 & 0xFFFu);
    ic_reading(slot, i0, e0 & 0xFFFu);
  }
  if (good) {
    // (Frames lost, and the bad ones among these)
    if (rd->counting)
      rd->missed += (uint8_t)((counter >> 16) - rd->counter - good);
    rd->counter = (uint8_t)(counter >> 16);
    rd->counting = true;
    rd->good += good;
    rd->wrong_reader = false;
    rd->moved |= moved_all;
    uint32_t both = 0; // the inputs of the pairs
    for (uint32_t m = pairs; m; m &= m - 1u)
      both |= 3u << (2u * (uint32_t)__builtin_ctz(m));
    rd->touched |= both | moved_all;
    if (pairs >> 11 & 1u)
      rd->build = (uint16_t)slot[23].last;
  }
  return good;
}

/** One frame */
static inline bool ic_frame(ic_t *c, uint32_t r, const uint32_t *p) {
  return ic_frames(c, r, p, 1) != 0;
}

//--------------------------------------------------------------------+
// Readings for the matrix
//--------------------------------------------------------------------+

static inline bool ic_falls(const ic_t *c, uint32_t k) {
  return c->reader[c->reader_of[k]].flip >> c->input_of[k] & 1u;
}

/** The newest reading of a key, rising when it is pressed */
static inline uint32_t ic_last(const ic_t *c, uint32_t k) {
  const uint32_t v = c->slot[c->reader_of[k]][c->input_of[k]].last;
  return ic_falls(c, k) ? 4095u - v : v;
}

/** From which reading on key k, not followed yet, is worked on at once */
static inline void ic_wake_from(ic_t *c, uint32_t k, uint32_t filtered) {
  c->slot[c->reader_of[k]][c->input_of[k]].wake = filtered + IC_WAKE_COUNTS;
}

/** A key's readings since it was last used are not wanted */
static inline void ic_drop(ic_t *c, uint32_t k) {
  c->slot[c->reader_of[k]][c->input_of[k]].acc = 0;
}

/**
 * The average (1/16 counts) of a key's readings since it was last used, or
 * what it was when there are none. The sum has room for 256 readings; a main
 * loop so busy that more came in (1.8 ms) gets the newest one.
 */
static inline uint32_t ic_take16(ic_t *c, uint32_t k) {
  ic_slot_t *const q = &c->slot[c->reader_of[k]][c->input_of[k]];
  const uint32_t n = q->acc >> 20, sum = q->acc & 0xFFFFFu;
  if (!n)
    return (uint32_t)c->key[k].value * 16u;
  q->acc = 0;
  uint32_t v16 = n == 1    ? sum * 16u
                 : n < 256 ? sum * 16u / n
                           : q->last * 16u;
  if (ic_falls(c, k))
    v16 = 4095u * 16u - v16;
  c->key[k].value = (uint16_t)((v16 + 8) >> 4);
  return v16;
}

static inline void ic_set_flip(ic_t *c, uint32_t k, bool falls) {
  if (ic_falls(c, k) == falls)
    return;
  c->reader[c->reader_of[k]].flip ^= 1u << c->input_of[k];
  c->slot[c->reader_of[k]][c->input_of[k]].turn = falls ? 0xFFFu : 0;
  c->key[k].value = (uint16_t)(4095u - c->key[k].value);
  c->key[k].wrong = 0;
}

/**
 * Whether key k, which rests at `rest`, has turned out to read the wrong way
 * round. Called on its column's turn, after ic_take16.
 *
 * A pressed key moves its reading by many hundred counts, always the same way,
 * and the matrix only looks for readings that rise. So a key that sits far
 * under its rest for 2 ms is a pressed key that falls: turn it round (the
 * press then counts at once) and remember that. No calibration step is
 * needed, and keys may even differ from each other.
 */
static inline bool ic_wrong_way(ic_t *c, uint32_t k, uint32_t rest,
                                uint32_t turns) {
  ic_key_t *const q = &c->key[k];
  if (rest >= 4095u - 64u || q->value + IC_FLIP_COUNTS >= rest) {
    q->wrong = 0;
    return false;
  }
  // (A turn that comes late, the main loop being busy, counts for the ones it
  // should have been, up to 4)
  q->wrong = (uint8_t)(q->wrong + (turns < 1 ? 1 : turns > 4 ? 4 : turns));
  return q->wrong >= IC_FLIP_TURNS;
}

/**
 * Key k has shown which way it goes: mark it, and when it is the first of
 * all, take it for every other key (the switches are all the same). Returns
 * true when the others have to be turned as well.
 */
static inline bool ic_flip_learned(ic_t *c, uint32_t k) {
  const bool first =
      !(c->flip_known[0] | c->flip_known[1] | c->flip_known[2]);
  c->flip_known[c->reader_of[k]] |= 1u << c->input_of[k];
  c->flip_new = true;
  return first;
}

/** The reader has stopped: nothing it said counts any more */
static inline void ic_silence(ic_t *c, uint32_t r) {
  ic_reader_t *const rd = &c->reader[r];
  rd->alive = false;
  rd->counting = false;
  rd->touched = rd->moved = 0;
  rd->silences += rd->silences < 0xFFFF;
}
