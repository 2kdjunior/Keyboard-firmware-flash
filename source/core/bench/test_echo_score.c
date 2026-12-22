// Exercise the same attribution code as the host simulator.
#define main simulation_main
#include "echo_bench.c"
#undef main
#include <assert.h>

int main(void) {
  stat_t x = {0};
  const stroke_t model = {.t0 = 5, .Td = 5, .hold = 100, .lt = 10, .lift = 30};
  stroke_t a = model;
  score_edge(&a, 9);
  score_edge(&a, 59); // premature duplicate cannot pay for a missed re-press
  score_repress(&x, &a);
  assert(x.extra == 1 && x.lost == 1 && x.lost_after_hit == 1);

  stroke_t b = model;
  score_edge(&b, 60); // first missed, second present
  score_repress(&x, &b);
  assert(!b.fired && b.refired && x.lost == 1);
  score_repress(&x, &model); // both missed

  stroke_t c = model;
  score_edge(&c, 10);
  score_edge(&c, 70);
  score_edge(&c, 71);
  score_repress(&x, &c);
  assert(x.planned == 4 && x.lost == 2 && x.extra == 2);
  assert(x.first_hits == 2 && x.lost_after_hit == 1);
  stroke_t late = model;
  score_edge(&late, 110);
  assert(!late.refired && late.extra == 1);
  stroke_t single = {0};
  score_edge(&single, 1);
  score_edge(&single, 2);
  score_repress(&x, &single);
  assert(x.extra == 3 && x.planned == 4 && single.fire_t == 1);
  return 0;
}
