/*
 * Soul Instant 68 reader: from one lap of readings to the next frame. Shared by the program and the PC tests.
 * GPL-3.0-or-later.
 *
 * Readings stay in the order the ADCs deliver them, two in a word (place 2n = ADC1 in step n, 2n+1 = ADC2), so the
 * Cortex-M4 averages and compares two keys at a time. Only what goes into the frame is turned into input numbers.
 */
#pragma once
#include "../common/instant_frame.h"
#include "../common/instant_reader_build.h"
#include "reader_scan.h"

#ifdef __arm__
#include <arm_acle.h>
#define average_2(a, b) ((uint32_t)__uhadd16(a, b))
#define less_2(a, b) ((uint32_t)__uqsub16(a, b)) /* each half a - b, not below 0 */
#else
static inline uint32_t average_2(uint32_t a, uint32_t b) {
  return ((a & 0xFFFF) + (b & 0xFFFF)) >> 1 | (((a >> 16) + (b >> 16)) >> 1) << 16;
}
static inline uint32_t less_2(uint32_t a, uint32_t b) {
  uint32_t lo = (a & 0xFFFF) > (b & 0xFFFF) ? (a & 0xFFFF) - (b & 0xFFFF) : 0, hi = (a >> 16) > (b >> 16) ? (a >> 16) - (b >> 16) : 0;
  return lo | hi << 16;
}
#endif
#define swap_bytes(x) __builtin_bswap32(x)

#define PLACES (2 * READER_STEPS)
#define SPARE_PLACE 23 /* step 11 of ADC2 reads no key: this place carries the build number */
#define PLACE_OF_INPUT_9 4
/* A change of this many steps or less is noise: it waits for the key's slot, at most 12 frames. A key at rest has the
 * wide band (three times the noise of a difference: nothing moves, so the talker has nothing to do), a key that was just
 * seen moving the narrow one, until it has stood still for a whole walk through the slots. */
#define STILL_AT_REST 6
#define STILL_MOVING 2
typedef union {
  uint32_t two[READER_STEPS];
  uint16_t one[PLACES];
} readings_t;

typedef struct {
  readings_t last_lap; /* the lap before */
  readings_t value;    /* average of the last two laps */
  readings_t sent;     /* what the last "moving" entry of each said (slots and fillers do not count: the talker may skip them) */
  readings_t still;    /* STILL_AT_REST or STILL_MOVING */
  uint32_t moved;      /* places that went out as movement since their slot's last turn */
  uint32_t counter;
  uint32_t slot_pair;
  uint8_t input_at[PLACES];         /* place -> input number of the frame */
  uint8_t place_of[INSTANT_SLOTS]; /* the other way round */
} reader_state_t;

static inline void reader_state_init(reader_state_t *s) {
#define SCAN_INPUTS(step, c1, i1, c2, i2) i1, (i2) == NO_INPUT ? INSTANT_SLOT_BUILD : (i2),
  static const uint8_t order[PLACES] = {READER_SCAN(SCAN_INPUTS)};
  for (int i = 0; i < PLACES; i++) {
    s->last_lap.one[i] = s->value.one[i] = s->sent.one[i] = 0;
    s->still.one[i] = STILL_AT_REST;
    s->input_at[i] = order[i];
    s->place_of[order[i]] = (uint8_t)i;
  }
  s->sent.one[SPARE_PLACE] = INSTANT_READER_BUILD;
  s->counter = 0;
  s->slot_pair = 0;
  s->moved = 0;
}

static inline __attribute__((always_inline)) void reader_lap(reader_state_t *s, uint32_t reader, const volatile uint32_t *lap) {
#pragma GCC unroll 12
  for (int n = 0; n < READER_STEPS; n++) {
    uint32_t both = lap[n];
    s->value.two[n] = average_2(both, s->last_lap.two[n]);
    s->last_lap.two[n] = both;
  }
  s->value.one[SPARE_PLACE] = INSTANT_READER_BUILD;
  if (reader == 3) s->value.one[PLACE_OF_INPUT_9] = 0; /* no key on this leg of reader 3 */
}

/*
 * The next frame, without its CRC (the low half of out[3], as the wire counts): the two slots whose turn it is, and the
 * four inputs furthest from what was last sent as movement. The words are in reading order, first byte on the wire = top byte.
 */
static inline __attribute__((always_inline)) void reader_fill(reader_state_t *s, uint32_t reader, uint32_t out[4]) {
  uint32_t p = s->slot_pair, a = s->place_of[2 * p], b = s->place_of[2 * p + 1];
  uint32_t slot_a = s->value.one[a], slot_b = s->value.one[b];
  s->slot_pair = p + 1 == INSTANT_SLOTS / 2 ? 0 : p + 1;
  uint32_t moved = s->moved;
  if (!(moved >> a & 1u)) s->still.one[a] = STILL_AT_REST;
  if (!(moved >> b & 1u)) s->still.one[b] = STILL_AT_REST;
  moved &= ~(1u << a | 1u << b);

  /* (change - its band) << 5 | place, largest first. The start values are above any place that stands still. When fewer than
   * four inputs moved, they are left over and stand for places 0..3: the same readings once more, so no harm. */
  uint32_t k0 = 31, k1 = 30, k2 = 29, k3 = 28;
#define OFFER(k)                                                      \
  if ((k) > k3) {                                                     \
    if ((k) <= k2) k3 = (k);                                          \
    else {                                                            \
      k3 = k2;                                                        \
      if ((k) <= k1) k2 = (k);                                        \
      else {                                                          \
        k2 = k1;                                                      \
        if ((k) <= k0) k1 = (k); else { k1 = k0; k0 = (k); }          \
      }                                                               \
    }                                                                 \
  }
#pragma GCC unroll 12
  for (uint32_t n = 0; n < READER_STEPS; n++) {
    uint32_t v = s->value.two[n], t = s->sent.two[n], d = less_2(less_2(v, t) | less_2(t, v), s->still.two[n]);
    if (__builtin_expect(!d, 1)) continue;
    uint32_t lo = (d & 0xFFFFu) << 5 | (2 * n), hi = (d >> 16) << 5 | (2 * n + 1);
    OFFER(lo)
    OFFER(hi)
  }
#undef OFFER
  uint32_t changed = 0;
#define MOVED(k) \
  if ((k) > 31) { uint32_t at = (k) & 31u; changed++; moved |= 1u << at; s->still.one[at] = STILL_MOVING; s->sent.one[at] = s->value.one[at]; }
  if (__builtin_expect(k0 > 31, 0)) { MOVED(k0) MOVED(k1) MOVED(k2) MOVED(k3) }
#undef MOVED
  s->moved = moved;
  if (changed > 3) changed = 3;
#define ENTRY(k) \
  ({ uint32_t at = (k) & ((k) < 32 ? 3u : 31u); (uint32_t)s->input_at[at] << 12 | s->value.one[at]; })
  uint32_t e0 = ENTRY(k0), e1 = ENTRY(k1), e2 = ENTRY(k2), e3 = ENTRY(k3);
#undef ENTRY
  out[0] = (0xA0u | changed << 2 | reader) << 24 | (s->counter++ & 0xFFu) << 16 | e0 >> 1;
  out[1] = e0 << 31 | e1 << 14 | e2 >> 3;
  out[2] = e2 << 29 | e3 << 12 | p << 8 | slot_a >> 4;
  out[3] = slot_a << 28 | slot_b << 16;
}
