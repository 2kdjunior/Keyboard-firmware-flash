/*
 * A key held steady stays held, for as long as the finger is on it, and lets
 * go once, when it is let go (round 9, the outside audit's S1: W at 1.5 to
 * 2.6 mm, held right after a start with no shift of the sensors at all, was
 * let go at 25 s: 3.1.1 took where it stood for its rest).
 *
 * The key pipeline and the model of the scan are sa_live_test.c's, the shifts
 * sa_shift_test.c's. For every hold: one press, nothing for as long as it
 * lasts, one let-go, and the next press comes. A key that never was pressed by
 * a finger and stands off its rest after a shift must still find it
 * (sa_shift_test.c has the most of that).
 *
 *   sh fw/keyboards/soul-at32/tests/sa_steady_run.sh   (LONG=1: all of it)
 */
#define SA_SHIFT_NO_MAIN 1
#include "sa_shift_test.c"

#define K_2 (K_W + 9) // (another column and another row of the scan)

typedef struct {
  double mm, trem;  // how deep, and how much the finger shakes (+-mm)
  double wait_s;    // from the end of the warm-up to the press
  double hold_s;
  double shift, shift_ms, uneven; // every sensor, half way through the hold
  double before;    // ... or this much, this long before the press (ms)
  double before_ms;
  bool boot;        // the key is down while the keyboard starts
  bool two;         // a second key too, a little deeper
  double noise;
} hold_t;

static char what[160];
static int count(int k, int want, bool down, const char *when) {
  CHECK(changes[k] == want && was[k] == down, "%s: key %d %s: %s, %d changes",
        what, k, when, was[k] ? "down" : "up", changes[k]);
  return changes[k];
}
static void hold(const settings_t *s, uint32_t seed, const hold_t *h) {
  snprintf(what, sizeof(what),
           "%s, seed %u, %.2f mm +-%.3f, noise %.1f, %.0f s after the start%s%s"
           ", shift %.0f in %.0f ms%s",
           s->name, seed, h->mm, h->trem, h->noise, h->wait_s,
           h->boot ? ", down at the start" : "", h->two ? ", two keys" : "",
           h->shift ? h->shift : h->before, h->shift_ms,
           h->before ? " just before it" : "");
  const int keys[2] = {K_W, K_2}, n = h->two ? 2 : 1;
  bool lifted[2] = {false, false};
  sd = h->noise;
  led_step = 0, led = 0, led_uneven = h->uneven;
  for (int j = 0; j < n; j++) {
    hand[keys[j]].trem = h->trem, hand[keys[j]].ph = seed + j;
  }
  if (h->boot) {
    rs = seed * 2654435761u | 1;
    gauss_init();
    for (int j = 0; j < n; j++)
      hand[keys[j]].from = hand[keys[j]].to = h->mm + 0.3 * j;
    hand[K_W].move = hand[K_2].move = 1;
    t_now = now_us;
    boot(s, 1);
    // (once more, with the sensors where the key finder's reading had them)
    for (int k = 0; k < NKEYS; k++)
      rest_at[k] = analog_rest_hint((uint8_t)k);
    matrix_init();
    wl_cache[SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, live_off)] = 0;
    t_now = now_us;
    playing = true;
  } else {
    start(s, seed);
    led_step = 0;
    run_ms(h->wait_s * 1000);
  }
  if (h->before)
    shift(h->before, h->shift_ms), run_ms(h->before_ms);
  if (h->before)
    memset(changes, 0, sizeof(changes));
  for (int j = 0; j < n && !h->boot; j++)
    go(keys[j], h->mm + 0.3 * j, 150);
  run_ms(300);
  for (int j = 0; j < n; j++)
    count(keys[j], 1, true, "after its press");
  run_ms(h->hold_s * 500);
  for (int j = 0; j < n; j++)
    count(keys[j], 1, true, "half way");
  if (h->shift) {
    shift(h->shift, h->shift_ms);
    run_ms(200); // (what happens during it: sa_shift_test.c)
    memset(changes, 0, sizeof(changes));
    for (int j = 0; j < n; j++) {
      // (The shift itself may let go of a light hold when it goes upwards, and
      // of a keen one where this sensor went less far than the others: not
      // this test's. The key then stays up, and its rest is still right)
      const double own = h->shift * h->uneven * ((keys[j] * 29) % 17 - 8) / 8;
      lifted[j] = !was[keys[j]] && ((h->shift < 0 && h->mm < 2) ||
                                    (own < -30 && s->rt_up && s->rt_up <= 4));
      if (lifted[j])
        printf("  (%s: key %d let go by the shift itself)\n", what, keys[j]);
      changes[keys[j]] = 1 + lifted[j];
    }
  }
  run_ms(h->hold_s * 500);
  for (int j = 0; j < n; j++) {
    count(keys[j], 1 + lifted[j], !lifted[j], "at the end");
    go(keys[j], 0, 150);
  }
  run_ms(h->boot ? 3000 : h->shift || h->before ? 27000 : 400);
  for (int j = 0; j < n; j++) {
    count(keys[j], 2, false, "let go");
    go(keys[j], 2.2, 150);
  }
  run_ms(150);
  for (int j = 0; j < n; j++) {
    count(keys[j], 3, true, "pressed again");
    go(keys[j], 0, 150);
  }
  run_ms(300);
  for (int j = 0; j < n; j++)
    count(keys[j], 4, false, "let go again");
  // (Sensors that don't move alike: the other keys are sa_shift_test.c's)
  CHECK(h->uneven > 0 || all_changes() == 4 * n, "%s: %d changes of other keys", what,
        all_changes() - 4 * n);
}

// Someone knocks on the desk while the keyboard starts (the audit's C3): `ms`
// after it began to measure its rests, every sensor goes `by` up for `us`. A
// light press afterwards still presses, and nothing does by itself
static void knocked(uint32_t seed, double noise, double by, double ms, double us) {
  sd = noise, led_step = 0, led = 0;
  rs = seed * 2654435761u | 1;
  gauss_init();
  t_now = now_us;
  // (keen: fires at 0.19 mm)
  knock = by, knock_t0 = t_now + ms * 1000, knock_us = us;
  boot(&kinds[4], 1);
  wl_cache[SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, live_off)] = 0;
  t_now = now_us;
  playing = true;
  run_ms(3000);
  int missed = 0;
  CHECK(!all_changes(), "knock %.0f at %.0f ms, noise %.1f: %d changes with nobody there",
        by, ms, noise, all_changes());
  for (int k = 0; k < NKEYS; k += 4) {
    go(k, 0.42, 20);
    run_ms(120);
    missed += !was[k];
    go(k, 0, 20);
    run_ms(150);
    CHECK(!was[k], "knock: key %d not let go", k);
  }
  CHECK(!missed, "knock %.0f at %.0f ms, noise %.1f: %d light presses of %d not seen", by,
        ms, noise, missed, (NKEYS + 3) / 4);
}

// How much each kind may shake without a let-go being right, +-mm
static const double most[] = {0.03, 0.005, 0.03, 0.03, 0.01, 0.01};

int main(void) {
  live_on = true;
  wiring();
  const char *l = getenv("LONG"), *only = getenv("CASE");
  const bool all = l && atoi(l);
  int jobs = 0, bad = 0, st, at = 0;
  at_once = getenv("JOBS") ? atoi(getenv("JOBS")) : 4;
  // (The MAD Light's scan takes four times as long here: a third of them)
#define HOLD(kind, seed, ...)                                                  \
  do {                                                                         \
    if (only ? atoi(only) == at : all || COLS < 8 || at % 3 == 2)              \
      RUN(hold(&kinds[kind], seed, &(const hold_t){__VA_ARGS__}));             \
    at++;                                                                      \
  } while (0)
  // The audit's: the defaults, seed 2, right after the warm-up
  static const double mm[] = {1.5, 2.1, 2.6, 3.7};
  for (int m = 0; m < 4; m++) {
    HOLD(3, 2, .mm = mm[m], .hold_s = 90, .noise = 1.5);
    HOLD(3, 2, .mm = mm[m], .hold_s = 90, .noise = 1.5, .trem = 0.01);
  }
  HOLD(3, 2, .mm = 2.6, .hold_s = 40, .noise = 1.5, .wait_s = 65);
  // Every kind of settings, two keys; a noisy sensor; a quiet one
  for (int k = 0; k < 6; k++)
    HOLD(k, 3 + (unsigned)k, .mm = 1.6, .hold_s = 40, .noise = 1.5,
         .trem = most[k], .two = true);
  HOLD(3, 9, .mm = 2.2, .hold_s = 40, .noise = 3, .trem = 0.005);
  HOLD(3, 9, .mm = 2.2, .hold_s = 40, .noise = 0.8);
  // Every sensor moves while it is held, or just before
  static const double by[] = {170, -170, 80, 40};
  for (int k = 0; k < 6; k += k == 0 ? 3 : 1)
    for (int b = 0; b < 4; b++)
      HOLD(k, 20 + (unsigned)b, .mm = b & 1 ? 1.6 : 2.3, .hold_s = 60, .noise = 1.5,
           .trem = most[k] / 2, .shift = by[b], .shift_ms = b == 2 ? 300 : 0,
           .uneven = b == 3 ? 0 : 0.25);
  for (int b = 0; b < 4; b++)
    HOLD(3, 30 + (unsigned)b, .mm = b & 1 ? 1.6 : 2.3, .hold_s = 35, .noise = 1.5,
         .before = by[b], .before_ms = b < 2 ? 1500 : 200, .shift_ms = 300);
  // Down while the keyboard starts
  for (int k = 0; k < 6; k += 3)
    for (int m = 1; m < 4; m++)
      HOLD(k, 40, .mm = mm[m], .hold_s = 20, .noise = 1.5, .trem = 0.02, .boot = true);
  for (int n = 0; n < 2 && !only; n++) {
    const double noise = n ? 1.5 : 0.8;
    RUN(knocked(50, noise, 0, 200, 0));
    RUN(knocked(51, noise, 40, 190, 4000));
    RUN(knocked(52, noise, 60, 300, 15000));
    RUN(knocked(53, noise, -40, 420, 4000));
  }
  if (all)
    for (unsigned seed = 11; seed < 14; seed++)
      for (int k = 0; k < 6; k++)
        for (int m = 0; m < 4; m++)
          for (int t = 0; t < 3; t++)
            HOLD(k, seed, .mm = mm[m], .hold_s = 95, .noise = seed == 13 ? 3 : 1.5,
                 .trem = most[k] * t / 2, .two = seed == 12,
                 .wait_s = seed == 12 ? 65 : 0);
  while (wait(&st) > 0)
    bad += st != 0;
  printf("steady holds: %d runs, %d with a fault\n", jobs, bad);
  return bad != 0;
}
