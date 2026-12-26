#include <stdlib.h>
/* PC test of reader_pick.h and the frame code together: the talker's picture of the keys is rebuilt from the frames alone. GPL-3.0-or-later. */
#include "../reader_pick.h"
#include <stdio.h>
#include <stdlib.h>

#define CHECK(c) do { if (!(c)) { printf("FAILED line %d: %s\n", __LINE__, #c); exit(1); } } while (0)

static reader_state_t s;
static uint16_t seen[INSTANT_SLOTS]; /* the talker's side */
static int told[INSTANT_SLOTS];
static uint8_t last_counter;

static instant_frame_t step(const uint16_t *in) {
  uint32_t lap[READER_STEPS], w[4];
#define PUT(n, c1, i1, c2, i2) lap[n] = in[i1] | (uint32_t)((i2) == NO_INPUT ? rand() & 0xFFF : in[i2 % 23]) << 16;
  READER_SCAN(PUT)
  reader_lap(&s, 2, lap);
  reader_fill(&s, 2, w);
  instant_frame_t g;
  uint8_t b[INSTANT_FRAME_BYTES], again[INSTANT_FRAME_BYTES];
  for (int i = 0; i < 14; i++) b[i] = (uint8_t)(w[i / 4] >> (24 - 8 * (i % 4)));
  CHECK((w[3] & 0xFFFF) == 0);
  uint16_t crc = instant_crc16(b, 14);
  b[14] = (uint8_t)(crc >> 8);
  b[15] = (uint8_t)crc;
  CHECK(instant_frame_decode(b, &g));
  instant_frame_encode(&g, again); /* the quick way of filling the frame = the plain way in instant_frame.h */
  CHECK(!memcmp(b, again, sizeof b));
  /* a talker that only looks at the entries said to have moved is never more than a band behind on any key it is not told about */
  int m = g.changed == 3 ? 4 : g.changed;
  for (int n = 0; n < m; n++) told[g.moving_input[n]] = g.moving_value[n];
  if (g.changed < 3)
    for (int i = 0; i < INSTANT_INPUTS; i++) CHECK(abs(told[i] - s.value.one[s.place_of[i]]) <= STILL_AT_REST);
  CHECK(g.reader == 2 && (uint8_t)(g.counter - last_counter) == 1);
  last_counter = g.counter;
  for (int n = 0; n < INSTANT_MOVING; n++) {
    seen[g.moving_input[n]] = g.moving_value[n];
  }
  seen[2 * g.slot_pair] = g.slot_value[0];
  seen[2 * g.slot_pair + 1] = g.slot_value[1];
  return g;
}
static void start(uint16_t *in) {
  reader_state_init(&s);
  last_counter = 255;
  memset(seen, 0xFF, sizeof seen);
  memset(told, 0, sizeof told);
  for (int i = 0; i < INSTANT_INPUTS; i++) in[i] = 1000 + 100 * i;
  for (int n = 0; n < 24; n++) step(in);
  for (int i = 0; i < INSTANT_INPUTS; i++) CHECK(seen[i] == in[i]);
  CHECK(seen[INSTANT_SLOT_BUILD] == INSTANT_READER_BUILD);
}

int main(void) {
  uint16_t in[INSTANT_INPUTS];
  /* every set of 1 to 4 keys, at every place of the slot walk: half the step is out in the first frame, all of it in the second */
  long sets = 0;
  for (int phase = 0; phase < 12; phase++)
    for (int m = 1; m < 1 << 23; m++) {
      if (__builtin_popcount(m) > 4) continue;
      static int first = -1;
      if (first != phase) { start(in); for (int n = 0; n < phase; n++) step(in); first = phase; }
      reader_state_t keep = s;
      uint16_t ks[INSTANT_SLOTS]; memcpy(ks, seen, sizeof ks);
      int kt[INSTANT_SLOTS]; memcpy(kt, told, sizeof kt);
      uint8_t kc = last_counter;
      uint16_t now[INSTANT_INPUTS];
      for (int i = 0; i < INSTANT_INPUTS; i++) now[i] = in[i] + ((m >> i & 1) ? ((i & 1) ? -40 : 40) : 0);
      step(now);
      for (int i = 0; i < INSTANT_INPUTS; i++) CHECK(seen[i] == (in[i] + now[i]) / 2);
      step(now);
      for (int i = 0; i < INSTANT_INPUTS; i++) CHECK(seen[i] == now[i]);
      s = keep; memcpy(seen, ks, sizeof ks); memcpy(told, kt, sizeof kt); last_counter = kc;
      sets++;
    }
  /* four moving keys against noise on all others: they still go out in the very next frame */
  start(in);
  for (int t = 0; t < 2000000; t++) {
    uint16_t now[INSTANT_INPUTS];
    int m = 0;
    while (__builtin_popcount(m) < 4) m |= 1 << rand() % 23;
    for (int i = 0; i < INSTANT_INPUTS; i++) now[i] = in[i] + rand() % 9 - 4 + ((m >> i & 1) ? ((rand() & 1) ? 40 : -40) : 0);
    step(now);
    for (int i = 0; i < INSTANT_INPUTS; i++) if (m >> i & 1) CHECK(seen[i] == s.value.one[s.place_of[i]]);
    for (int n = 0; n < 4; n++) step(in); /* back again before the next four */
  }
  /* anything at all, all keys at once: nothing is ever older than 12 frames, and the picture is right once things stand still */
  start(in);
  int age[INSTANT_INPUTS] = {0}, oldest = 0;
  for (int t = 0; t < 3000000; t++) {
    for (int i = 0; i < INSTANT_INPUTS; i++) in[i] = rand() & 0xFFF;
    instant_frame_t g = step(in);
    for (int i = 0; i < INSTANT_INPUTS; i++) age[i]++;
    for (int n = 0; n < 4; n++) age[g.moving_input[n]] = 0;
    for (int n = 0; n < 2; n++) if (2 * g.slot_pair + n < INSTANT_INPUTS) age[2 * g.slot_pair + n] = 0;
    for (int i = 0; i < INSTANT_INPUTS; i++) if (age[i] > oldest) oldest = age[i];
    if (t % 1000 == 999) {
      for (int n = 0; n < 12; n++) step(in);
      for (int i = 0; i < INSTANT_INPUTS; i++) CHECK(seen[i] == in[i]);
      memset(age, 0, sizeof age);
    }
  }
  CHECK(oldest < 12);
  printf("pick test passed: %ld sets of moving keys, 13 million fuzz frames, oldest reading %d frames\n", sets, oldest);
  return 0;
}
