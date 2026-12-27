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
  f.changed = rnd() & 3u;
  f.slot_pair = (uint8_t)(rnd() % 12);
  f.slot_value[0] = rnd() & 0xFFF;
  f.slot_value[1] = rnd() & 0xFFF;
  return f;
}

// One frame through both looks at it. Its first byte and counter are looked at
// by ic_walk (its CRC only when it says that something moved), the slots by
// ic_slots
static uint32_t acc[2];
static void take(uint32_t r, const uint32_t w[4]) {
  acc[0] = acc[1] = 0;
  ic_walk(&c, r, w, w + 4);
  ic_slots(&c, r, w, w[2] >> 16 & 15u, acc);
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
    rd->moved = 0;
    rd->checked = false;
    const uint32_t good = rd->good, build = rd->build;
    take(r, w);
    CHECK(rd->good == good + 1 && rd->bad == 0 && rd->checked);
    CHECK(rd->counter == f.counter);
    // What it says moved: the first `changed` entries, all four for 3. Of an
    // input told twice the first entry is the newest
    uint32_t moved = 0;
    uint16_t want[23] = {0};
    for (int i = (f.changed == 3 ? 4 : f.changed) - 1; i >= 0; i--) {
      want[f.moving_input[i]] = f.moving_value[i];
      moved |= 1u << f.moving_input[i];
    }
    CHECK(rd->moved == moved);
    for (int i = 0; i < 23; i++)
      if (moved >> i & 1)
        CHECK(c.slot[r][i].last == want[i]);
    CHECK(acc[0] == (f.slot_value[0] | 1u << 16) &&
          acc[1] == (f.slot_value[1] | 1u << 16));
    CHECK(rd->build == (f.slot_pair == 11 ? f.slot_value[1] : build));
  }
  // Damaged ones: nothing is taken out of a frame with a wrong first byte or
  // CRC. (The plain decoder also refuses inputs and pairs that do not exist;
  // here they fall on places nobody reads. A frame that is damaged and still has the right CRC, one in
  // 65,536 of them, nobody can tell: the matrix' filter needs two readings
  // that agree before it follows a jump)
  uint32_t passed = 0, damaged = 0;
  for (int t = 0; t < 4000000; t++) {
    const instant_frame_t f = random_frame(1);
    uint8_t b[16], was[16];
    instant_frame_encode(&f, b);
    memcpy(was, b, 16);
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
      const int bits = 1 + (int)(rnd() % 6);
      for (int i = 0; i < bits; i++)
        b[rnd() % 16] ^= (uint8_t)(1u << (rnd() % 8));
    }
    // (Two flips of the same bit leave it as it was)
    const bool same = !memcmp(b, was, 16);
    damaged += !same;
    uint32_t w[4];
    memcpy(w, b, 16);
    const bool plain = (b[0] & 0xF3) == 0xA1 &&
                       instant_crc16(b, 14) == (b[14] << 8 | b[15]);
    c.reader[0].moved = 0;
    c.reader[0].checked = false;
    take(0, w);
    CHECK((acc[0] && acc[1]) == plain && !acc[0] == !acc[1]);
    CHECK(c.reader[0].checked == plain);
    CHECK(plain || !c.reader[0].moved);
    CHECK(c.reader[0].moved <= IC_ALL_INPUTS);
    passed += plain && !same;
  }
  CHECK(passed < 120);

  // Missed frames are counted from the counter
  ic_init(&c);
  instant_frame_t f = random_frame(2);
  uint32_t w[4];
  for (uint32_t i = 0; i < 300; i++) {
    f.counter = (uint8_t)(i + (i >= 100 ? 7 : 0));
    words(&f, w);
    ic_walk(&c, 1, w, w + 4);
  }
  CHECK(c.reader[1].missed == 7 && c.reader[1].good == 300);
  // Another reader's frames are refused, and said so
  words(&f, w);
  take(0, w);
  CHECK(c.reader[0].good == 0 && !acc[0] && !acc[1] && !c.reader[0].moved &&
        c.reader[0].wrong_reader);
  // Many at once, two bad ones in the middle: they are the missed ones
  uint32_t many[24 * 4];
  f = random_frame(3);
  for (uint32_t i = 0; i < 24; i++) {
    f.counter = (uint8_t)(250 + i);
    words(&f, &many[i * 4]);
  }
  many[10 * 4] ^= 0x40;
  many[11 * 4] ^= 0x40;
  ic_walk(&c, 2, many, many + 24 * 4);
  CHECK(c.reader[2].good == 22 && c.reader[2].bad == 2 &&
        c.reader[2].missed == 2 && c.reader[2].bad_run == 0);

  // A key that falls: turned round after IC_FLIP_TURNS turns, then rises. The
  // press shows at once, and the rest stays where the matrix mirrors it
  ic_init(&c);
  const uint32_t k = 17, r = c.reader_of[k], in = c.input_of[k];
  uint32_t rest = 0;
  int turned = 0;
  for (int t = 0; t < 40; t++) {
    const uint16_t v = t < 5 ? 2100 : 1200;
    f = (instant_frame_t){.reader = (uint8_t)(r + 1), .counter = (uint8_t)t};
    f.slot_pair = (uint8_t)(in / 2);
    f.slot_value[in % 2] = v;
    words(&f, w);
    take(r, w);
    ic_turn(&c.key[k], &c.slot[r][in], acc[in % 2]);
    if (t == 4)
      rest = c.key[k].value;
    if (t > 4 && ic_wrong_way(&c.key[k], rest, 1)) {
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
    CHECK(!ic_wrong_way(&c.key[k], rest, 1));
  }

  // Far under its rest: pressed the other way round, or let go after its rest
  // was measured with a finger on it? The others rest around 2048 (+-120)
  for (int t = 0; t < 200000; t++) {
    ic_init(&c);
    for (uint32_t r2 = 0; r2 < IC_READERS; r2++)
      c.reader[r2].alive = true;
    for (uint32_t j = 0; j < NUM_KEYS; j++)
      c.key[j].value = c.key[j].raw = (uint16_t)(1928 + rand() % 241);
    const uint32_t q = (uint32_t)rand() % NUM_KEYS, at = c.key[q].raw;
    // All the way down with a sensor that falls: turned
    c.key[q].value = c.key[q].raw = (uint16_t)(at - 700 - rand() % 600);
    CHECK(ic_judge(&c, q, at) == IC_TURN);
    // Held 350 to 1300 counts down at plug-in and let go: rests there
    c.key[q].value = c.key[q].raw = (uint16_t)at;
    CHECK(ic_judge(&c, q, at + 350 + (uint32_t)rand() % 950) == IC_REST);
    // The whole keyboard on its keys, this one is the first let go
    for (uint32_t j = 0; j < NUM_KEYS; j++)
      if (j != q)
        c.key[j].value = c.key[j].raw = (uint16_t)(c.key[j].raw + 1000);
    CHECK(ic_judge(&c, q, at + 1000) == IC_REST);
    // An ordinary press of a sensor that rises is never taken for a let-go
    c.key[q].back = 0;
    c.key[q].value = c.key[q].raw = (uint16_t)(at + 1 + rand() % 1400);
    for (int n = 0; n < 9; n++)
      CHECK(ic_judge_up(&c, &c.key[q], q, at, 1) == IC_WAIT);
  }
  printf("core_test: %u checks passed (%u of %u damaged frames had the right "
         "CRC by chance)\n",
         checks, passed, damaged);
  return 0;
}
