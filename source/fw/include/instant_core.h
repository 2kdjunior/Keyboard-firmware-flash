/*
 * Soul Instant 68: what the talker does with the readers' frames. Plain C, no
 * hardware: src/hardware/at32f405xx/instant_link.c and the PC tests
 * (keyboards/soul-instant/tests) both use it.
 *
 * The frame is described in ../../instant/common/instant_frame.h; what is
 * taken out of it here is checked against instant_frame_decode by the tests.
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
#define IC_FLIP_TURNS 5
// A key that is not being followed yet is worked on at once when its newest
// reading is this many counts past its filtered one
#if !defined(IC_WAKE_COUNTS)
#define IC_WAKE_COUNTS 6u
#endif

// One input's newest movement, as the sensor gave it
typedef struct {
  uint32_t last; // the newest reading
  uint32_t turn; // 0xFFF for a key whose reading falls when it goes down
  uint32_t wake; // the newest one ^ turn over this: the key has clearly moved
  uint32_t left; // how often the key may still be worked on with `last`
  uint32_t at;   // the driver's count of frames when `last` came
} ic_slot_t;

typedef struct {
  uint16_t value; // what analog_read gives
  uint16_t raw;   // its newest reading, as the sensor gave it
  uint8_t wrong;  // turns in a row on the wrong side of the rest
  uint8_t back;   // turns in a row in which it looks let go upwards
} ic_key_t;

typedef struct {
  uint32_t good, bad, missed, resyncs;
  uint32_t moved; // inputs with movement nobody has looked at yet
  uint32_t flip;    // inputs whose reading falls when the key goes down
  uint16_t build;   // 0 = not told yet
  uint16_t silences;
  uint8_t counter;
  uint8_t bad_run;
  bool counting; // `counter` is known
  bool alive;
  bool checked;      // a frame with a good CRC since the driver last asked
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

// The CRC of a frame with its CRC, 0 when it is good. The driver has the
// chip's CRC unit do it (a third of the whole work otherwise)
#if !defined(IC_FRAME_CRC)
#define IC_FRAME_CRC ic_frame_crc
#define IC_CRC_BEGIN()
#define IC_CRC_END()
#endif
static inline uint32_t ic_frame_crc(uint32_t w0, uint32_t w1, uint32_t w2,
                                    uint32_t w3) {
  uint32_t crc = ic_crc_word(0xFFFFu, w0);
  crc = ic_crc_word(crc, w1);
  crc = ic_crc_word(crc, w2);
  return ic_crc_word(crc, w3);
}

// Three readers send 425 000 frames a second. Nearly all of them say "nothing
// moved" in their first byte, and then that byte (and the counter beside it)
// is all this looks at. What is left is done in two places:
//   ic_walk   every new frame, at once: its movement, when it has any
//   ic_slots   the slots (every key's steady reading, moving or not) of the
//             frames still in the ring, when a part of a reader's keys has its
//             turn in the matrix, a few thousand times a second
// Everything that is used has had its CRC looked at.

/** A frame's movement entries. `n`: how many are real */
__attribute__((noinline)) static void
ic_movement(ic_reader_t *rd, ic_slot_t *slot, const uint32_t *p, uint32_t n) {
  const uint32_t w0 = __builtin_bswap32(p[0]), w1 = __builtin_bswap32(p[1]),
                 w2 = __builtin_bswap32(p[2]), w3 = __builtin_bswap32(p[3]);
  IC_CRC_BEGIN();
  const uint32_t crc = IC_FRAME_CRC(w0, w1, w2, w3);
  IC_CRC_END();
  if (__builtin_expect(crc != 0, 0)) {
    // (What it said comes with the key's slot, or its next movement)
    rd->bad++;
    return;
  }
  rd->checked = true;
  // (Five bits: one of the 32 slots, whatever they say)
  const uint32_t i0 = w0 >> 11 & 31u;
  uint32_t moved = 1u << i0;
  if (n > 1) {
    if (n > 2) {
      // Three or four: a fourth that is not real repeats what is known
      const uint32_t i2 = w1 >> 9 & 31u, i3 = w2 >> 24 & 31u;
      slot[i3].last = w2 >> 12 & 0xFFFu;
      slot[i2].last = (w1 << 3 | w2 >> 29) & 0xFFFu;
      moved |= 1u << i2 | 1u << i3;
    }
    const uint32_t i1 = w1 >> 26 & 31u;
    slot[i1].last = w1 >> 14 & 0xFFFu;
    moved |= 1u << i1;
  }
  slot[i0].last = (w0 << 1 | w1 >> 31) & 0xFFFu;
  rd->moved |= moved & IC_ALL_INPUTS;
}

// A frame whose first byte is not reader r's
__attribute__((noinline)) static void ic_strange(ic_reader_t *rd,
                                                 const uint32_t *p) {
  rd->bad++;
  if ((p[0] & 0xF0u) == 0xA0u && (p[0] & 3u) &&
      ic_frame_crc(__builtin_bswap32(p[0]), __builtin_bswap32(p[1]),
                   __builtin_bswap32(p[2]), __builtin_bswap32(p[3])) == 0)
    // A good frame of another reader: its legs 40/41 or the wires are wrong.
    // Its keys would land on the wrong places: not used
    rd->wrong_reader = true;
  else if (rd->bad_run < 255)
    rd->bad_run++;
}

/**
 * New frames of reader r (0..2), from p to end, one after the other as the
 * DMA stored them (first byte in the low bits of each word)
 */
__attribute__((always_inline)) static inline void
ic_walk(ic_t *c, uint32_t r, const uint32_t *p, const uint32_t *end) {
  ic_reader_t *const rd = &c->reader[r];
  const uint32_t still = 0xA1u + r; // its first byte when nothing moved
  uint32_t good = 0, w = 0;
  for (; p != end; p += 4) {
    const uint32_t x = p[0];
    if (__builtin_expect((x & 0xFFu) != still, 0)) {
      if ((x & 0xF3u) != still) {
        ic_strange(rd, p);
        continue;
      }
      ic_movement(rd, c->slot[r], p, x >> 2 & 3u);
    }
    w = x;
    if (__builtin_expect(!rd->counting, 0)) {
      rd->counting = true;
      rd->counter = (uint8_t)((x >> 8) - 1u);
    }
    good++;
  }
  if (good) {
    // (Frames lost, and the bad ones among these)
    rd->missed += (uint8_t)((w >> 8) - rd->counter - good);
    rd->counter = (uint8_t)(w >> 8);
    rd->good += good;
    rd->bad_run = 0;
    rd->wrong_reader = false;
  }
}

/**
 * The slots of a frame that should carry `pair`: acc[0] and acc[1] add up
 * that pair's readings, sum | number << 16 (15 at most)
 */
__attribute__((always_inline)) static inline void
ic_slots(ic_t *c, uint32_t r, const uint32_t *p, uint32_t pair,
         uint32_t *acc) {
  ic_reader_t *const rd = &c->reader[r];
  const uint32_t w0 = p[0], w2 = __builtin_bswap32(p[2]);
  // (Another first byte: counted by ic_walk)
  if (__builtin_expect((w2 >> 8 & 15u) != pair || (w0 & 0xF3u) != (0xA1u + r),
                       0))
    return;
  const uint32_t w3 = __builtin_bswap32(p[3]);
  if (__builtin_expect(IC_FRAME_CRC(__builtin_bswap32(w0),
                                    __builtin_bswap32(p[1]), w2, w3) != 0,
                       0)) {
    rd->bad++;
    return;
  }
  rd->checked = true;
  const uint32_t s1 = w3 >> 16 & 0xFFFu;
  acc[0] += ((w2 & 0xFFu) << 4 | w3 >> 28) + (1u << 16);
  acc[1] += s1 + (1u << 16);
  if (pair == 11)
    rd->build = (uint16_t)s1;
}

//--------------------------------------------------------------------+
// Readings for the matrix
//--------------------------------------------------------------------+

static inline bool ic_falls(const ic_t *c, uint32_t k) {
  return c->reader[c->reader_of[k]].flip >> c->input_of[k] & 1u;
}

/** The newest steady reading of a key, rising when it is pressed */
static inline uint32_t ic_last(const ic_t *c, uint32_t k) {
  const uint32_t v = c->key[k].raw;
  return ic_falls(c, k) ? 4095u - v : v;
}

/** A key's movement that was not looked at yet is not wanted */
static inline void ic_drop(ic_t *c, uint32_t k) {
  c->reader[c->reader_of[k]].moved &= ~(1u << c->input_of[k]);
}

/**
 * A key's reading for its turn in the matrix: the average of what its slots
 * said, or what it was when they said nothing. (`turn` is 4095 or 0, and
 * v ^ 4095 is 4095 - v)
 */
static inline void ic_turn(ic_key_t *y, const ic_slot_t *q, uint32_t acc) {
  const uint32_t n = acc >> 16, sum = acc & 0xFFFFu;
  if (__builtin_expect(!n, 0))
    return;
  const uint32_t v = n == 2 ? (sum + 1) >> 1 : (sum + n / 2) / n;
  y->raw = (uint16_t)v;
  y->value = (uint16_t)(v ^ q->turn);
}

static inline void ic_set_flip(ic_t *c, uint32_t k, bool falls) {
  if (ic_falls(c, k) == falls)
    return;
  c->reader[c->reader_of[k]].flip ^= 1u << c->input_of[k];
  c->slot[c->reader_of[k]][c->input_of[k]].turn = falls ? 0xFFFu : 0;
  c->key[k].value = (uint16_t)(4095u - c->key[k].value);
  c->key[k].wrong = 0;
  c->key[k].back = 0;
}

/**
 * Whether a key that rests at `rest` has turned out to read the wrong way
 * round. Called on its column's turn, after ic_turn.
 *
 * A pressed key moves its reading by many hundred counts, always the same way,
 * and the matrix only looks for readings that rise. So a key that sits far
 * under its rest for 2 ms is a pressed key that falls: turn it round (the
 * press then counts at once) and remember that. No calibration step is
 * needed, and keys may even differ from each other. (Or its rest was measured
 * while it was down: ic_judge tells the two apart.)
 */
static inline bool ic_wrong_way(ic_key_t *q, uint32_t rest, uint32_t turns) {
  if (rest >= 4095u - 64u || q->value + IC_FLIP_COUNTS >= rest) {
    q->wrong = 0;
    return false;
  }
  // (A turn that comes late, the main loop being busy, counts for the ones it
  // should have been, up to 4)
  q->wrong = (uint8_t)(q->wrong + (turns < 1 ? 1 : turns > 4 ? 4 : turns));
  if (q->wrong < IC_FLIP_TURNS)
    return false;
  q->wrong = IC_FLIP_TURNS; // (asked again every turn until it is settled)
  return true;
}

// The sensor's reading without a magnet: half the supply, and the supply is
// what the readers measure against. A magnet moves it away from there, up or
// down, the further the closer it is
#define IC_NO_FIELD 2048
#define IC_LET_GO_COUNTS 200
#define IC_LET_GO_UP_COUNTS 100 // (with the crowd's word as well)

static inline uint32_t ic_field(uint32_t v) {
  return v > IC_NO_FIELD ? v - IC_NO_FIELD : IC_NO_FIELD - v;
}

/** Whether most other keys read nearer to `v` than to `rest` (key k's way) */
static inline bool ic_crowd(const ic_t *c, uint32_t k, uint32_t v,
                            uint32_t rest) {
  uint32_t near_v = 0, near_rest = 0;
  const uint32_t turn = ic_falls(c, k) ? 0xFFFu : 0;
  for (uint32_t j = 0; j < NUM_KEYS; j++) {
    if (j == k || !c->reader[c->reader_of[j]].alive)
      continue;
    const uint32_t o = c->key[j].raw ^ turn;
    if ((2u * o < v + rest) == (v < rest))
      near_v++;
    else
      near_rest++;
  }
  return near_v > near_rest;
}

typedef enum {
  IC_WAIT,     // cannot be told yet
  IC_TURN,     // pressed, and the other way round
  IC_REST,     // let go: this is where it rests
  IC_TURN_REST // both
} ic_verdict_t;

/**
 * What a key that ic_wrong_way has found far under its rest really is.
 *
 * Pressed, with a sensor that falls? Or was it down (a finger, or the whole
 * keyboard lying on its keys) while the rests were measured, and has been let
 * go now? Then the magnet went away: the reading came back towards the one
 * without a magnet, and to where the other keys are.
 */
static inline ic_verdict_t ic_judge(const ic_t *c, uint32_t k, uint32_t rest) {
  const uint32_t v = c->key[k].value;
  if (ic_field(v) + IC_LET_GO_COUNTS <= ic_field(rest) ||
      ic_crowd(c, k, v, rest))
    return IC_REST;
  return ic_field(v) > ic_field(rest) ? IC_TURN : IC_WAIT;
}

/**
 * The same for a key that falls when nobody knows that yet: let go, it rises
 * far over its rest and would count as pressed until it is touched. Only when
 * both signs say so.
 */
static inline ic_verdict_t ic_judge_up(const ic_t *c, ic_key_t *q, uint32_t k,
                                       uint32_t rest, uint32_t turns) {
  if (__builtin_expect(q->value < rest + IC_FLIP_COUNTS, 1) ||
      ic_field(q->value) + IC_LET_GO_UP_COUNTS > ic_field(rest) ||
      (c->flip_known[0] | c->flip_known[1] | c->flip_known[2])) {
    q->back = 0;
    return IC_WAIT;
  }
  q->back = (uint8_t)(q->back + (turns < 1 ? 1 : turns > 4 ? 4 : turns));
  if (q->back < IC_FLIP_TURNS)
    return IC_WAIT;
  q->back = IC_FLIP_TURNS;
  return ic_crowd(c, k, q->value, rest) ? IC_TURN_REST : IC_WAIT;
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
  rd->moved = 0;
  rd->silences += rd->silences < 0xFFFF;
}
