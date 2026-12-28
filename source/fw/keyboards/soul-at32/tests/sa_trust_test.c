/*
 * How surely a key is pressed (matrix.c, 4.0), on the PC: somebody plays, and
 * now and then a finger only brushes a key. The real key pipeline and the scan
 * and finger models of sa_live_test.c.
 *
 *   sa_trust_test [strokes per line] [seed]
 *
 * For the settings that press early (KIND=3 to 5) and one brush in 0, 200,
 * 50, 10 and 3 strokes (RATE=n: only that): the delay of a press after the true
 * crossing (sa_delay_test.c), the first quarter of the strokes and the last, at
 * 120 to 350 mm/s, 2 to 3.6 mm down, and how many of the brushes (0.05 to 0.3 mm
 * at 20 to 150 mm/s) pressed the key.
 */
#define SA_LIVE_MAIN live_main
#define SA_DELAY_MAIN delay_main
#include "sa_delay_test.c"
#undef main

int main(int argc, char **argv) {
  const int strokes = argc > 1 ? atoi(argv[1]) : 1200;
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  static const int rates[] = {0, 200, 50, 10, 3};
  static const uint8_t keys[] = {K_W, K_A, K_A, K_D, K_D, K_S};
  const char *kind = getenv("KIND"), *rate = getenv("RATE");
  live_on = !getenv("ON") || atoi(getenv("ON"));
  wiring();
  for (int i = 3; i < (int)(sizeof(kinds) / sizeof(kinds[0])); i++)
    for (size_t r = 0; r < sizeof(rates) / sizeof(rates[0]); r++) {
      if ((kind && atoi(kind) != i) || (rate && atoi(rate) != rates[r]))
        continue;
      fflush(stdout);
      const pid_t pid = fork();
      if (pid) {
        waitpid(pid, NULL, 0);
        continue;
      }
      const settings_t *s = &kinds[i];
      start(s, seed);
      learn_strokes(s);
      double sum[4] = {0};
      int n[4] = {0}, brushes = 0, pressed = 0, wrong = 0;
      for (int m = 0; m < strokes; m++) {
        const int k = keys[rn(sizeof(keys))];
        double filt;
        run_ms(rf(5, 30));
        if (rates[r] && rn((uint32_t)rates[r]) == 0) {
          memset(changes, 0, sizeof(changes));
          go(k, rf(0.05, 0.3), rf(20, 150));
          run_ms(hand[k].move / 1000 + rf(2, 20));
          go(k, 0, rf(40, 150));
          run_ms(hand[k].move / 1000 + 15);
          brushes++;
          pressed += changes[k] > 0;
        }
        const double a = t_now, v = rf(120, 350);
        go(k, rf(2, 3.6), v);
        const double x = cross_press(k, a, s, true);
        const double c =
            until_change(k, hand[k].move / 1000 + 10, true_d(k, x), true, &filt);
        if (c < 0 || x < 0)
          wrong++;
        else
          sum[4 * m / strokes] += c - x, n[4 * m / strokes]++;
        while (t_now < hand[k].t0 + hand[k].move)
          step_scan();
        run_ms(rf(3, 40));
        go(k, 0, v);
        run_ms(hand[k].move / 1000 + 5);
      }
      printf("%-13s 1 in %3d | %5.0f us, at the end %5.0f | %3d of %4d brushes "
             "pressed | wrong %d\n",
             s->name, rates[r], n[0] ? sum[0] / n[0] : 0, n[3] ? sum[3] / n[3] : 0,
             pressed, brushes, wrong);
      return 0;
    }
  return 0;
}
