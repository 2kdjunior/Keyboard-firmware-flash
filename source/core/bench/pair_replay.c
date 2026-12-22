// Host replay. Compile against the baseline and candidate soul_core.c.
#include "soul_core.h"
#include <stdio.h>

int main(void) {
  key_print_t k;
  kp_init(&k);
  kp_set_pair(&k, 0, 1, 2);
  kp_start(&k, 0);
  for (unsigned i = 0; i < 1000; i++) {
    unsigned t = 1000 + i * 500000;
    kp_logical(&k, 1, true, false, t);
    kp_logical(&k, 1, false, false, t + 50000);
    for (unsigned j = 0; j < 4; j++) {
      kp_logical(&k, 2, true, false, t + 60000 + j * 40000);
      kp_logical(&k, 2, false, false, t + 80000 + j * 40000);
    }
  }
  const kp_pair_t *p = &k.pairs[0];
  printf("changes %u, gap sum %u, pair bytes %zu\n",
         (unsigned)p->changes, (unsigned)p->sum_gap_ms, sizeof(*p));
  return p->changes != 1000 || p->sum_gap_ms != 10000;
}
