// Two sessions with identical pooled totals and opposite slow directions.
#include "soul_core.h"
#include <stdio.h>

int main(void) {
  key_print_t k;
  unsigned correct = 0;
  for (unsigned slow = 0; slow < 2; slow++) {
    kp_init(&k);
    kp_set_pair(&k, 0, 1, 2);
    kp_start(&k, 0);
#if SOUL_GAP_STATS
    k.gap_stats = true;
#endif
    uint32_t t = 1000;
    for (unsigned i = 0; i <= 200; i++) {
      const uint8_t key = (uint8_t)(1 + i % 2);
      if (i)
        t += i % 2 == slow ? 40000u : 5000u;
      kp_logical(&k, key, true, false, t);
      t += 10000;
      kp_logical(&k, key, false, false, t);
    }
    kp_stop(&k);
    const kp_pair_t *p = &k.pairs[0];
    if (p->changes != 200 || p->sum_gap_ms != 4500 || p->overlaps)
      return 1;
#if SOUL_GAP_STATS
    correct += p->gap_max_ms[slow] == 40 && p->gap_max_ms[1 - slow] == 5 &&
               p->gap_n[0] == 100 && p->gap_n[1] == 100;
#endif
  }
  printf("Key Print bytes %zu, sessions with both exact directional maxima and counts %u/2\n",
         sizeof(k), correct);
#if SOUL_GAP_STATS
  return correct != 2;
#else
  return 0;
#endif
}
