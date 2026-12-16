/*
 * SOUL_SPEED_WINDOW 4 gives the same speeds as 8 when frames are 0.5 ms or
 * longer (the Keychron HE builds use 4 to save RAM). `make test-window`
 * builds this twice, once with each window, and compares the two outputs.
 * GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 */
#include "soul_core.h"

#include <stdio.h>

static uint32_t rng = 12345;
static uint32_t next(void) {
  rng = rng * 1103515245u + 12345u;
  return rng >> 8;
}

int main(void) {
  // Frame times of 500-2000 us with jitter (a 5-21 column board with a 40 us
  // settle per column); the distance a random walk with fast strokes
  for (uint32_t run = 0; run < 200; run++) {
    soul_speed_t s = {0};
    uint32_t now = next() & 0xFFFFFF;
    int32_t d = 0;
    const uint32_t frame = 500 + next() % 1501;
    for (uint32_t i = 0; i < 2000; i++) {
      now += frame + next() % 64;
      d += (int32_t)(next() % 61) - 30;
      if (next() % 50 == 0)
        d += (int32_t)(next() % 400) - 200;
      d = d < 0 ? 0 : d > 255 ? 255 : d;
      printf("%ld\n", (long)soul_speed_feed(&s, (uint8_t)d, now));
      // The main loop sometimes looks again before the next frame (ignored,
      // under SOUL_SPEED_MIN_DT_US)
      if (next() % 4 == 0)
        printf("%ld\n", (long)soul_speed_feed(&s, (uint8_t)d, now + 100));
    }
  }
  return 0;
}
