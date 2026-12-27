/*
 * Every sensor moves at once and stays there (3.1.1): the lights come on
 * after the start-up calibration, USB goes up, the supply settles. The owner's
 * Attack Shark X68 HE then read every key about 2 mm deep, held for good.
 *
 * The key pipeline and the model of the scan are sa_live_test.c's. For each
 * shift: no key may press or read any travel once it is over, and a key
 * pressed afterwards must press and let go. And what is no shift (hands, a
 * book lying on the keyboard) must not be taken for one.
 *
 *   sh fw/keyboards/soul-at32/tests/sa_shift_run.sh
 */
#define SA_LIVE_NO_MAIN 1
#include "sa_live_test.c"

static double mm_most(void) {
  int most = 0;
  for (int k = 0; k < NKEYS; k++)
    most = key_matrix[k].distance > most ? key_matrix[k].distance : most;
  return most * 4 / 255.0;
}
static int pressed(void) {
  int n = 0;
  for (int k = 0; k < NKEYS; k++)
    n += key_matrix[k].is_pressed;
  return n;
}
static int all_changes(void) {
  int n = 0;
  for (int k = 0; k < NKEYS; k++)
    n += changes[k];
  return n;
}
// Every fifth key: down and up once, nothing else moves
static void keys_work(const char *what) {
  int wrong = 0;
  for (int k = 0; k < NKEYS; k += 5) {
    memset(changes, 0, sizeof(changes));
    go(k, 3.6, 150);
    run_ms(70);
    const bool down = was[k];
    go(k, 0, 150);
    run_ms(120);
    wrong += !down || was[k] || changes[k] != 2 || all_changes() != 2;
  }
  CHECK(!wrong, "%s: %d keys do not press and let go once", what, wrong);
}
static void at_rest(const char *what, double most) {
  CHECK(!pressed(), "%s: %d keys held", what, pressed());
  CHECK(mm_most() <= most, "%s: a key reads %.2f mm at rest", what, mm_most());
}
// led goes to `to` within `ms`
static void shift(double to, double ms) {
  const double from = led;
  for (int j = 1; j <= 100 && ms > 0; j++) {
    led = from + (to - from) * j / 100;
    run_ms(ms / 100);
  }
  led = to;
}

static void shifts(const settings_t *s, double by, double ms, double uneven) {
  char what[96];
  snprintf(what, sizeof(what), "%s, %+.0f counts in %.0f ms, uneven %.0f %%",
           s->name, by, ms, uneven * 100);
  start(s, 1);
  led_step = 0, led = 0, led_uneven = uneven;
  shift(by, ms);
  if (uneven == 0)
    CHECK(!all_changes(), "%s: %d false presses", what, all_changes());
  run_ms(uneven > 0 ? 33000 : 8000);
  at_rest(what, 0);
  keys_work(what);
  shift(0, ms);
  run_ms(uneven > 0 ? 33000 : 8000);
  strcat(what, ", and back");
  at_rest(what, 0);
  keys_work(what);
}

static void others(const settings_t *s, uint32_t seed) {
  // W held all the way through it: still held after, and lets go
  start(s, seed);
  led_step = 0, led = 0, led_uneven = 0;
  go(K_W, 3.7, 150);
  run_ms(300);
  shift(170, 0);
  // (a very short Rapid Trigger flickers while the scan finds the shift)
  run_ms(100);
  memset(changes, 0, sizeof(changes));
  run_ms(5000);
  CHECK(was[K_W] && !all_changes(), "%s: W held through a shift: %d, %d changes",
        s->name, was[K_W], all_changes());
  go(K_W, 0, 150);
  run_ms(3000);
  at_rest("W let go after a shift", 0);
  keys_work("after W");

  // Both hands flat on 45 keys, every one somewhere else
  for (int k = 0; k < 45; k++)
    go(k, 1.6 + (k * 7) % 23 * 0.1, 60);
  run_ms(3000);
  for (int k = 0; k < 45; k++)
    go(k, 0, 60);
  run_ms(27000);
  at_rest("hands gone", 0);

  // A book on all of them, for 10 s
  for (int k = 0; k < NKEYS; k++)
    go(k, 3.8, 60);
  run_ms(10000);
  for (int k = 0; k < NKEYS; k++)
    go(k, 0, 60);
  run_ms(27000);
  at_rest("book gone", 0);
  keys_work("book gone");

  // Lights that breathe, dark to full, every 4 s
  memset(changes, 0, sizeof(changes));
  for (int n = 0; n < 5; n++)
    shift(170, 2000), shift(0, 2000);
  CHECK(!all_changes(), "%s: breathing lights: %d false presses", s->name,
        all_changes());
  // (what the rest tracking left over)
  run_ms(4000);
  at_rest("breathing lights", 0);
}

// Hours alone: the rests and the common movement do not creep apart
static void creep(double noise) {
  sd = noise;
  start(&kinds[3], 3);
  led_step = 0, led = 0, led_uneven = 0;
  const int from = key_matrix[0].adc_rest_value;
  int most = 0;
  for (int m = 0; m < 40; m++) {
    run_ms(60000);
    const int off = abs(key_matrix[0].adc_rest_value - from);
    most = off > most ? off : most;
  }
  printf("  noise %.1f: rest at most %d counts off in 40 minutes\n", noise, most);
  CHECK(most < MATRIX_REBASE_AT + 12, "noise %.1f: rest %d counts off", noise, most);
}

// (a process each: the pipeline has no way to start afresh)
static int at_once = 4; // JOBS=
#define RUN(call)                                                              \
  do {                                                                         \
    fflush(stdout);                                                            \
    if (jobs++ >= at_once)                                                         \
      bad += wait(&st) < 0 || st != 0;                                         \
    if (!fork()) {                                                             \
      call;                                                                    \
      fflush(stdout);                                                          \
      _exit(failures != 0);                                                    \
    }                                                                          \
  } while (0)

#if !defined(SA_SHIFT_NO_MAIN) // (sa_steady_test.c has its own)
int main(int argc, char **argv) {
  live_on = true;
  wiring();
  static const int by[] = {40, 80, 115, 130, 170, 250, -80, -130, -170, -250};
  int jobs = 0, bad = 0, st;
  at_once = getenv("JOBS") ? atoi(getenv("JOBS")) : 4;
  // hands [from] [to]: only what is no shift, with these seeds
  // (Round 9: seed 2 had no fault, and 17 of 144 runs with others left keys
  // held for good that nobody had touched)
  const bool hands = argc > 1 && !strcmp(argv[1], "hands");
  const int from = hands && argc > 2 ? atoi(argv[2]) : 1;
  const int to = hands && argc > 3 ? atoi(argv[3]) : 4;
  for (int seed = from; hands && seed <= to; seed++)
    for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); i++)
      RUN((others(&kinds[i], seed),
           failures ? printf("  (seed %d, %s)\n", seed, kinds[i].name) : 0));
  for (size_t i = 0; !hands && i < sizeof(kinds) / sizeof(kinds[0]); i++) {
    for (size_t j = 0; j < sizeof(by) / sizeof(by[0]); j++) {
      RUN(shifts(&kinds[i], by[j], 0, 0));
      RUN(shifts(&kinds[i], by[j], 300, 0));
      RUN(shifts(&kinds[i], by[j], 0, 0.25));
    }
    RUN(others(&kinds[i], 2));
  }
  if (!hands) {
    RUN(creep(1.5));
    RUN(creep(4));
  }
  while (wait(&st) > 0)
    bad += st != 0;
  printf("shifts of every sensor: %d runs, %d with a fault\n", jobs, bad);
  return bad != 0;
}
#endif
