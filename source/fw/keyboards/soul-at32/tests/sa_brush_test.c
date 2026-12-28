/*
 * Touches that were not meant (round 9), on the PC: the real key pipeline and
 * the scan and finger models of sa_live_test.c. How many of 1,000 press.
 *
 *   sa_brush_test [touches per line] [seed]
 *
 * For the settings that press early (KIND=3 to 5):
 *  brush     a finger goes down 0.05 to 0.3 mm at 20 to 150 mm/s and stops
 *  dead stop the same, but at full speed until it stops within 0.3 ms
 *  drag      a neighbour pressed for real takes the key with it that far
 *            (it starts 0 to 4 ms after the neighbour, and comes back up)
 *  shift     a finger that already rests 0.02 to 0.08 mm down does that
 *  knock     six keys next to each other go down together (a hand, the desk);
 *            one of them is counted
 * Each touch is judged by where the finger really was: never at the early
 * point; there but never over the speed limit; there and fast enough (the
 * settings ask for a press, meant or not); down to the firm point. The first
 * two are false presses (`wrong` at the end), the third are brushes the
 * keyboard can still tell from a press only by waiting to see them stop.
 * SHOW=1: each press of another key, and when.
 * VMIN=, VMAX=: at other speeds than 20 to 150 mm/s. DEEPEST=: down to that
 * many mm instead of 0.3.
 */
#define SA_LIVE_MAIN live_main
#define SA_DELAY_MAIN delay_main
#include "sa_delay_test.c"
#undef main

enum { BRUSH, DEAD, DRAG, SHIFT, KNOCK, WAYS };
static const char *const ways[WAYS] = {"brush", "dead stop", "drag", "shift",
                                         "knock"};
enum { SHORT, SLOW, FAST, FIRM, CLASSES };

int main(int argc, char **argv) {
  const int touches = argc > 1 ? atoi(argv[1]) : 1000;
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  const char *kind = getenv("KIND"), *way = getenv("WAY");
  if (getenv("SD"))
    sd = atof(getenv("SD"));
  live_on = !getenv("ON") || atoi(getenv("ON"));
  const double vmin = getenv("VMIN") ? atof(getenv("VMIN")) : 20;
  const double vmax = getenv("VMAX") ? atof(getenv("VMAX")) : 150;
  const double deepest = getenv("DEEPEST") ? atof(getenv("DEEPEST")) : 0.3;
  wiring();
  printf("pressed of touches: never at the point | there, too slow | there and "
         "fast | firm point\n");
  for (int i = 3; i < (int)(sizeof(kinds) / sizeof(kinds[0])); i++) {
    if (kind && atoi(kind) != i)
      continue;
    fflush(stdout);
    const pid_t pid = fork();
    if (pid) {
      waitpid(pid, NULL, 0);
      continue;
    }
    settings_t s = kinds[i];
    start(&s, seed);
    learn_strokes(&s);
    // (Lowest point mode learns from 1,000 brushes in a row to fire deeper:
    // each touch meets the key as it was after the strokes)
    static lp_learned_t learned[NUM_KEYS];
    memcpy(learned, soul_lp_learned, sizeof(learned));
    for (int w = 0; w < WAYS; w++) {
      if (way && atoi(way) != w)
        continue;
      int n[CLASSES] = {0}, hit[CLASSES] = {0}, other = 0;
      for (int m = 0; m < touches; m++) {
        const int k = a_key(&s);
        memcpy(soul_lp_learned, learned, sizeof(learned));
        const int nb = k % 15 || k + 1 == NKEYS ? k - 1 : k + 1;
        // (as many slow ones as fast ones)
        const double v = exp(rf(log(vmin), log(vmax)));
        double to = rf(0.05, deepest);
        if (w == SHIFT) {
          go(k, rf(0.02, 0.08), 5);
          run_ms(60);
          to += hand[k].to;
        }
        run_ms(rf(8, 20));
        memset(changes, 0, sizeof(changes));
        const double began = t_now;
        if (w == DRAG) {
          go(nb, rf(2.5, 3.8), rf(100, 350));
          run_ms(rf(0, 4));
        }
        go(k, to, v);
        const int first = k < NKEYS - 6 ? k : k - 5;
        for (int j = first; w == KNOCK && j < first + 6; j++)
          if (j != k) {
            go(j, to * rf(0.7, 1.3), v);
            hand[j].t0 += rf(-500, 500);
          }
        if (w == DEAD) {
          // At v after 0.5 ms, until 0.3 ms before the end
          hand[k].even = v;
          hand[k].move = (to - hand[k].from) / v * 1e6 + 400;
        }
        // Where the finger really goes. (Lowest point mode: the point and the
        // limit it has learnt for this key)
        const early_t e = early_of(k, &s);
        int c = SHORT;
        for (double t = t_now; t < t_now + hand[k].move + 100; t += 10) {
          const int d = true_d(k, t);
          const double sp =
              (depth_mm(k, t + 50) - depth_mm(k, t - 50)) * 255 / 4 / 0.1;
          const int is = d >= e.firm ? FIRM : d < e.point ? SHORT
                         : sp >= e.speed ? FAST : SLOW;
          c = is > c ? is : c;
        }
        run_ms(hand[k].move / 1000 + rf(5, 60));
        n[c]++;
        hit[c] += changes[k] > 0;
        go(k, 0, rf(30, 150));
        hand[k].even = 0;
        if (w == DRAG)
          go(nb, 0, 200);
        for (int j = first; w == KNOCK && j < first + 6; j++)
          go(j, 0, 100);
        run_ms(fmax(hand[k].move, hand[nb].move) / 1000 + 15);
        for (int j = 0; j < NKEYS; j++)
          if (changes[j] && j != k && !(w == DRAG && j == nb) &&
              !(w == KNOCK && j >= first && j < first + 6)) {
            other++;
            if (getenv("SHOW"))
              printf("  key %d at %.1f ms, touch %d of key %d, %.2f mm (from "
                     "%.1f ms on), lights %.0f, rest %+d, reads %+d\n",
                     j, changed_at[j] / 1e3, m, k, to, began / 1e3, led,
                     key_matrix[j].adc_rest_value - 1300 - (j * 37) % 97,
                     key_matrix[j].adc_filtered - key_matrix[j].adc_rest_value);
          }
      }
      printf("%-13s %-9s", s.name, ways[w]);
      for (int c = 0; c < CLASSES; c++)
        printf(" | %4d of %4d", hit[c], n[c]);
      printf(" | all %5.1f, wrong %5.1f per 1,000",
             (hit[SHORT] + hit[SLOW] + hit[FAST]) * 1000.0 / touches,
             (hit[SHORT] + hit[SLOW]) * 1000.0 / touches);
      printf(other ? ", %d OTHER KEYS\n" : "\n", other);
      fflush(stdout);
    }
    _exit(0);
  }
  return 0;
}
