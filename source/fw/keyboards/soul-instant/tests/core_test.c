/*
 * Soul Instant 68, PC test of include/instant_core.h: the talker's quick frame
 * decoder against the plain one the readers' side uses, damaged frames, the
 * key map against the board drawing (keys.csv), averages, missed frames, and
 * keys that read the wrong way round. Run by run.sh. GPL-3.0-or-later.
 */
#include <stdio.h>
#include <stdlib.h>

#include "../../../../instant/common/instant_frame.h"
#include "../instant_map.h"
#define NUM_KEYS 68
#include "instant_core.h"

static uint32_t checks;
#define CHECK(c)                                                               \
  do {                                                                         \
    checks++;                                                                  \
    if (!(c)) {                                                                \
      printf("FAILED line %d: %s\n", __LINE__, #c);                            \
      exit(1);                                                                 \
    }                                                                          \
  } while (0)

static ic_t c;
static uint32_t rnd(void) { return (uint32_t)rand() ^ (uint32_t)rand() << 15; }

static void words(const instant_frame_t *f, uint32_t w[4]) {
  uint8_t b[16];
  instant_frame_encode(f, b);
  memcpy(w, b, 16); // the bytes as the DMA stores them
}

static instant_frame_t random_frame(uint32_t reader) {
  instant_frame_t f = {.reader = (uint8_t)reader, .counter = (uint8_t)rnd()};
  for (int i = 0; i < 4; i++) {
    f.moving_input[i] = (uint8_t)(rnd() % 23);
    f.moving_value[i] = rnd() & 0xFFF;
  }
  f.slot_pair = (uint8_t)(rnd() % 12);
  f.slot_value[0] = rnd() & 0xFFF;
  f.slot_value[1] = rnd() & 0xFFF;
  return f;
}

int main(int argc, char **argv) {
  // The map is the drawing's
  FILE *csv = fopen(argc > 1 ? argv[1] : "../keys.csv", "r");
  CHECK(csv);
  static const int legs[23] = {5,  6,  8,  9,  10, 11, 12, 13, 14, 17, 18, 19,
                               20, 21, 22, 23, 24, 25, 26, 33, 34, 36, 37};
  char line[512];
  CHECK(fgets(line, sizeof line, csv));
  int n = 0, used[3] = {0};
  while (fgets(line, sizeof line, csv)) {
    // From the end (a legend can hold a comma): net, sensor, ADC input, port,
    // leg, reader
    char *f[6] = {0};
    for (int k = 0; k < 6; k++) {
      f[k] = strrchr(line, ',');
      CHECK(f[k]);
      *f[k]++ = 0;
    }
    const int num = atoi(line), reader = atoi(f[5]), leg = atoi(f[4]);
    CHECK(num == ++n);
    int in = -1;
    for (int i = 0; i < 23; i++)
      if (legs[i] == leg)
        in = i;
    CHECK(in >= 0 && ic_map[reader - 1][in] == num - 1);
    used[reader - 1]++;
  }
  CHECK(n == 68 && used[0] == 23 && used[1] == 23 && used[2] == 22);
  CHECK(ic_map[2][9] == IC_NONE);

  // Good frames: the same answer as the plain decoder
  ic_init(&c);
  for (int t = 0; t < 2000000; t++) {
    const uint32_t r = rnd() % 3;
    const instant_frame_t f = random_frame(r + 1);
    uint32_t w[4];
    words(&f, w);
    ic_reader_t *const rd = &c.reader[r];
    rd->touched = rd->moved = 0;
    const uint16_t build = rd->build;
    CHECK(ic_frame(&c, r, w));
    CHECK(rd->counter == f.counter);
    // The newest of each: slots, then the moving entries from the last
    uint16_t want[24];
    uint32_t seen = 0, moved = 0;
    want[2 * f.slot_pair] = f.slot_value[0];
    seen |= 1u << (2 * f.slot_pair);
    want[2 * f.slot_pair + 1] = f.slot_value[1];
    seen |= 1u << (2 * f.slot_pair + 1);
    for (int i = 3; i >= 0; i--) {
      want[f.moving_input[i]] = f.moving_value[i];
      seen |= 1u << f.moving_input[i];
      moved |= 1u << f.moving_input[i];
    }
    CHECK(rd->build == (f.slot_pair == 11 ? f.slot_value[1] : build));
    CHECK(rd->moved == moved);
    for (int i = 0; i < 23; i++) {
      const uint32_t k = ic_map[r][i];
      if (k == IC_NONE)
        continue; // (the driver skips it)
      CHECK((rd->touched >> i & 1) == (seen >> i & 1));
      if (seen >> i & 1)
        CHECK(ic_last(&c, k) == want[i]);
      ic_take16(&c, k);
    }
  }
  // Damaged ones: never taken when the plain decoder would not, never more
  uint32_t passed = 0;
  for (int t = 0; t < 2000000; t++) {
    const instant_frame_t f = random_frame(1);
    uint8_t b[16];
    instant_frame_encode(&f, b);
    const int bits = 1 + (int)(rnd() % 6);
    if (t & 1) { // shifted by some bits, as after a bent clock edge
      const int s = 1 + (int)(rnd() % 127);
      uint8_t q[32], z[16];
      memcpy(q, b, 16);
      const instant_frame_t g = random_frame(1);
      instant_frame_encode(&g, q + 16);
      for (int i = 0; i < 16; i++)
        z[i] = (uint8_t)(q[i + s / 8] << (s % 8) |
                         q[i + s / 8 + 1] >> (8 - s % 8));
      memcpy(b, z, 16);
    } else {
      for (int i = 0; i < bits; i++)
        b[rnd() % 16] ^= (uint8_t)(1u << (rnd() % 8));
    }
    uint32_t w[4];
    memcpy(w, b, 16);
    instant_frame_t g;
    const bool plain = instant_frame_decode(b, &g) && g.reader == 1;
    CHECK(ic_frame(&c, 0, w) == plain);
    passed += plain;
  }

  // Missed frames are counted from the counter
  ic_init(&c);
  instant_frame_t f = random_frame(2);
  uint32_t w[4];
  for (uint32_t i = 0; i < 300; i++) {
    f.counter = (uint8_t)(i + (i >= 100 ? 7 : 0));
    words(&f, w);
    CHECK(ic_frame(&c, 1, w));
  }
  CHECK(c.reader[1].missed == 7 && c.reader[1].good == 300);
  // Another reader's frames are refused, and said so
  words(&f, w);
  CHECK(!ic_frame(&c, 0, w) && c.reader[0].wrong_reader);

  // A key that falls: turned round after IC_FLIP_TURNS turns, then rises. The
  // press shows at once, and the rest stays where the matrix mirrors it
  ic_init(&c);
  const uint32_t k = 17, r = c.reader_of[k], in = c.input_of[k];
  uint32_t rest = 0;
  int turned = 0;
  for (int t = 0; t < 40; t++) {
    const uint16_t v = t < 5 ? 2100 : 1200;
    f = (instant_frame_t){.reader = (uint8_t)(r + 1), .counter = (uint8_t)t};
    for (int i = 0; i < 4; i++) {
      f.moving_input[i] = (uint8_t)in;
      f.moving_value[i] = v;
    }
    f.slot_pair = 11;
    words(&f, w);
    ic_frame(&c, r, w);
    ic_take16(&c, k);
    if (t == 4)
      rest = c.key[k].value;
    if (t > 4 && ic_wrong_way(&c, k, rest, 1)) {
      CHECK(!turned);
      ic_set_flip(&c, k, true);
      CHECK(ic_flip_learned(&c, k) && !ic_flip_learned(&c, k + 1));
      rest = 4095 - rest;
      turned = t;
    }
  }
  CHECK(turned == 5 + IC_FLIP_TURNS - 1);
  CHECK(c.key[k].value == 4095 - 1200 && c.key[k].value > rest + 800);
  // A neighbour's magnet (100 counts) never turns a key
  for (int t = 0; t < 1000; t++) {
    c.key[k].value = (uint16_t)(rest - 100);
    CHECK(!ic_wrong_way(&c, k, rest, 1));
  }
  printf("core_test: %u checks passed (%u of 2,000,000 damaged frames looked "
         "good to both decoders)\n",
         checks, passed);
  return 0;
}
