/*
 * Where the delay is (round 9), on the PC: how long after the finger is
 * really at the point (press), or has really come up / gone down by the Rapid
 * Trigger distance, the keyboard decides. The real key pipeline and the scan
 * and finger models of sa_live_test.c; the point is found on the same model
 * without its noise, so only the keyboard's own delay is left.
 *
 *   sa_delay_test [strokes per line] [seed]
 *
 * For each kind of settings and speed: press, let-go and re-press, us after the
 * true crossing: mean, half, 95 of 100, worst; in between, when the filtered
 * reading was there, and `PC`: when a PC that asks every 125 us has it (its
 * report is in the endpoint 17 us after the reading; the asking is the one
 * sa_live_test.c's reading in step goes by). `early`: decided before the crossing (noise). `wrong`:
 * missing or one too many. ON=0: without live readings. JSON=1: one line of
 * JSON a row. LEARN=n: Lowest point mode plays n strokes a key first. WAD=1:
 * W, A and D are held all the while (the live readings are then further apart).
 * OTHER=1: another key is held down meanwhile, OTHER=2: goes up and down all
 * the time at 250 mm/s.
 * HELD=n: n other keys are held down meanwhile; BUSY=1: another key is tapped
 * all the time; HOLD=ms: how long each key is held (3 to 20 ms).
 */
#if !defined(SA_LIVE_MAIN)
#define SA_LIVE_MAIN live_main
#endif
#include "sa_live_test.c"
#undef main
#if defined(SA_DELAY_MAIN) // (sa_brush_test.c has its own)
#define main SA_DELAY_MAIN
#endif

#include "distance.h"

// (the switch's curve the keyboard goes by: the standard one, or the picked)
static distance_curve_t curve_of_test(void) {
  static distance_curve_t c;
  static bool made;
  if (!made)
    c = distance_curve(getenv("PICK") ? (uint8_t)atoi(getenv("PICK")) : 0);
  made = true;
  return c;
}

// The travel (0-255) the keyboard would show at t without any noise
static int true_d(int k, double t) {
  const double d = depth_mm(k, t);
  const double x = sensor > 0 ? expm1(log1p(sensor) * d / 4) / sensor
                              : log1p(2.1 * d / 4) / log1p(2.1);
  const double v = key_matrix[k].adc_rest_value +
                   (key_matrix[k].adc_bottom_out_value -
                    key_matrix[k].adc_rest_value) * x;
  return adc_to_distance((uint16_t)lround(v), key_matrix[k].adc_rest_value,
                         key_matrix[k].adc_bottom_out_value, curve_of_test());
}
// ... first at or past `d` (down) or at or under it (up), from t on
static double cross(int k, double t, int d, bool down) {
  for (const double end = t + 400e3; t < end; t += 2)
    if (down ? true_d(k, t) >= d : true_d(k, t) <= d)
      return t;
  return -1;
}

// Where a key fires: the settings' points and speed limit, or in Lowest point
// mode the key's own as it has learnt them (the point sits just past the
// movement at rest)
typedef struct {
  int point, firm;
  double speed;
} early_t;
static early_t early_of(int k, const settings_t *s) {
  if (!s->lowest)
    return (early_t){s->it_point, s->actuation, s->it_speed};
  soul_key_t lk;
  uint8_t firm;
  lp_effective(SOUL_KEY(k), &soul_lp_learned[k], s->actuation, &lk, &firm);
  return (early_t){lk.it_point, firm, lk.it_speed};
}

// A press: at the point if the finger is over the speed limit there, at the
// firm point otherwise
static double cross_press(int k, double t, const settings_t *s, bool early) {
  const early_t e = early_of(k, s);
  for (const double end = t + 400e3; t < end; t += 2) {
    const int d = true_d(k, t);
    if (d >= e.firm)
      return t;
    if (early && d >= e.point &&
        (depth_mm(k, t + 50) - depth_mm(k, t - 50)) * 255 / 4 / 0.1 >= e.speed)
      return t;
  }
  return -1;
}

// Lowest point mode is strict until it has learnt: LEARN strokes (0, as new)
// on each of these keys first, home keys and others, 60 to 350 mm/s to 2 to 4
// mm deep, a brush after BRUSHES (5) of 100. Only these are played then.
// STEP: at this step of the speed ladder
static const uint8_t learners[] = {K_W, K_A, K_S, K_D, K_Q, K_E, K_F, 40};
static void learn_strokes(const settings_t *s) {
  const int each = getenv("LEARN") ? atoi(getenv("LEARN")) : 0;
  const uint32_t brushes = getenv("BRUSHES") ? (uint32_t)atoi(getenv("BRUSHES")) : 5;
  if (!s->lowest)
    return;
  const int all = (int)sizeof(learners);
  for (int n = 0; n < each * all; n++) {
    const int k = learners[n % all];
    const double v = exp(rf(log(60), log(350)));
    go(k, rf(2, 4), v);
    run_ms(hand[k].move / 1000 + rf(5, 40));
    go(k, 0, v);
    run_ms(hand[k].move / 1000 + 5);
    if (rn(100) < brushes) {
      go(k, rf(0.05, 0.2), rf(20, 100));
      run_ms(hand[k].move / 1000 + 5);
      go(k, 0, 60);
      run_ms(hand[k].move / 1000 + 5);
    }
  }
  for (int j = 0; j < all && getenv("STEP"); j++)
    soul_lp_learned[learners[j]].speed = (uint8_t)atoi(getenv("STEP"));
  if (getenv("SHOW"))
    for (int j = 0; j < all; j++)
      printf("  key %d: step %d, point %d, firm %d, rest %d, let-go %+d (rise seen %d)\n", learners[j],
             soul_lp_learned[learners[j]].speed, lp_point(&soul_lp_learned[learners[j]]),
             soul_lp_learned[learners[j]].firm, soul_lp_learned[learners[j]].rest,
             soul_lp_keys[learners[j]].more.rt, soul_lp_keys[learners[j]].more.ev[LP_K_RT]);
}
static bool wad_held;
// GAME=1: the keys of a game, as often as they are pressed there. GAME=2: any
// key, right after some of those (one that is not played with)
static int game;
static int game_key(void) {
  static const uint8_t keys[] = {K_W, K_A, K_A, K_A, K_D, K_D, K_D, K_S, K_W, K_E, 40};
  return keys[rn(sizeof(keys))];
}
static int a_key(const settings_t *s) {
  if (game == 1)
    return game_key();
  for (;;) {
    const int k = s->lowest ? learners[rn(sizeof(learners))] : (int)rn(NKEYS);
    if (!wad_held || (k != K_W && k != K_A && k != K_D))
      return k;
  }
}

#define MOST 4000
typedef struct {
  double v[MOST], f[MOST], pc;
  int n, fn, early, wrong;
} set_t;
static int cmp(const void *a, const void *b) {
  const double d = *(const double *)a - *(const double *)b;
  return (d > 0) - (d < 0);
}
static double to_pc(double t) { // (sa_live_test.c: lock_at + 28 us)
  return ceil((t + 17 - 28) / POLL_US) * POLL_US + 28 - t;
}
static void add(set_t *s, double us, double filt, double t) {
  s->pc += us + to_pc(t);
  if (s->n < MOST)
    s->v[s->n++] = us;
  if (filt > -1e8 && s->fn < MOST)
    s->f[s->fn++] = filt;
  s->early += us < 0;
}
static double mean(const double *v, int n) {
  double t = 0;
  for (int i = 0; i < n; i++)
    t += v[i];
  return n ? t / n : 0;
}
static void show(const char *what, set_t *s) {
  qsort(s->v, (size_t)s->n, sizeof(double), cmp);
  const int n = s->n;
  // (well before the crossing: a slow press that went by the early point)
  int soon = 0;
  for (int i = 0; i < n; i++)
    soon += s->v[i] < -2000;
  if (getenv("JSON"))
    printf("{\"what\":\"%s\",\"n\":%d,\"mean\":%.1f,\"p50\":%.1f,\"p95\":%.1f,"
           "\"max\":%.1f,\"pc\":%.1f,\"early\":%d,\"wrong\":%d,\"filter\":%.1f,\"soon\":%d}\n",
           what, n, mean(s->v, n), n ? s->v[n / 2] : 0, n ? s->v[n * 95 / 100] : 0,
           n ? s->v[n - 1] : 0, n ? s->pc / n : 0, s->early, s->wrong,
           mean(s->f, s->fn), soon);
  else
    printf("  %-8s %6.0f (half %5.0f, 95%% %5.0f, worst %6.0f) | filter there %5.0f | PC %6.1f | "
           "early %3d wrong %3d of %d\n",
           what, mean(s->v, n), n ? s->v[n / 2] : 0, n ? s->v[n * 95 / 100] : 0,
           n ? s->v[n - 1] : 0, mean(s->f, s->fn), n ? s->pc / n : 0,
           s->early, s->wrong, n + s->wrong);
}

// The others: held, or one that goes up and down
#define HELD_MOST 4
static const uint8_t others[HELD_MOST] = {17, 31, 45, 60};
static int held;
static bool busy;
static void others_move(void) {
  if (busy && t_now > hand[30].t0 + hand[30].move + 20e3)
    go(30, hand[30].to > 1 ? 0.2 : 3, 120);
}
static bool taken(int k) {
  bool other = busy && k == 30;
  for (int i = 0; i < held; i++)
    other |= k == others[i];
  return other;
}

// Runs until key k's state changed or `ms` have passed. *filt: when the
// filtered travel was first at `d`
static double until_change(int k, double ms, int d, bool down, double *filt) {
  *filt = -1e9;
  memset(changes, 0, sizeof(changes));
  for (const double end = t_now + ms * 1000; t_now < end;) {
    others_move();
    step_scan();
    const int f = adc_to_distance(key_matrix[k].adc_filtered,
                                  key_matrix[k].adc_rest_value,
                                  key_matrix[k].adc_bottom_out_value,
                                  curve_of_test());
    if (*filt < 0 && (down ? f >= d : f <= d))
      *filt = t_now;
    if (changes[k])
      return changed_at[k];
  }
  return -1;
}

int main(int argc, char **argv) {
  const int strokes = argc > 1 ? atoi(argv[1]) : 300;
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  const char *kind = getenv("KIND");
  if (getenv("SD"))
    sd = atof(getenv("SD"));
  live_on = !getenv("ON") || atoi(getenv("ON"));
  wiring();
  // (SPEEDS=50,150,350: others than these)
  double speeds[12] = {50, 150, 200, 250, 350, 500};
  size_t many = 6;
  if (getenv("SPEEDS")) {
    char *at = getenv("SPEEDS");
    for (many = 0; *at && many < 12; at += *at == ',')
      speeds[many++] = strtod(at, &at);
  }
  for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); i++) {
    if (kind && atoi(kind) != (int)i)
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
    game = getenv("GAME") ? atoi(getenv("GAME")) : 0;
    wad_held = getenv("WAD");
    if (wad_held) {
      go(K_W, 3, 200), go(K_A, 3.2, 200), go(K_D, 2.9, 200);
      run_ms(80);
    }
    const int other = getenv("OTHER") ? atoi(getenv("OTHER")) : 0;
    if (other) {
      go(1, 3, 150);
      run_ms(60);
      busy_key = other == 2 ? 1 : -1;
    }
    held = getenv("HELD") ? atoi(getenv("HELD")) : 0;
    busy = getenv("BUSY") != NULL;
    const double hold = getenv("HOLD") ? atof(getenv("HOLD")) : 0;
    for (int j = 0; j < held && j < HELD_MOST; j++) {
      hand[others[j]].trem = 0.01;
      go(others[j], 3, 100);
    }
    if (held)
      run_ms(200);
    const int up = s->rt_up ? s->rt_up : s->rt_down;
    const bool early = s->flags & (SOUL_KEY_INTENT | SOUL_KEY_ULTRA);
    for (size_t q = 0; q < many; q++) {
      static set_t press, letgo, again;
      memset(&press, 0, sizeof press), memset(&letgo, 0, sizeof letgo);
      memset(&again, 0, sizeof again);
      const double v = speeds[q];
      for (int n = 0; n < strokes; n++) {
        int k = a_key(s);
        while ((other && k % COLS == 1) || taken(k)) // (its address)
          k = a_key(s);
        double filt;
        for (int g = 0; g < 4 && game == 2; g++) {
          const int o = game_key();
          if (o == k || taken(o))
            continue;
          go(o, 3, 250);
          run_ms(hand[o].move / 1000 + 5);
          go(o, 0, 250);
          run_ms(hand[o].move / 1000 + 5);
        }
        run_ms(rf(5, 30));
        // Down
        const double a = t_now;
        go(k, rf(2.6, 3.6), v);
        const double x = cross_press(k, a, s, early);
        const int pt = true_d(k, x);
        const double c = until_change(k, hand[k].move / 1000 + 10, pt, true, &filt);
        if (c < 0 || x < 0)
          press.wrong++;
        else
          add(&press, c - x, filt > 0 ? filt - x : -1e9, c);
        while (t_now < hand[k].t0 + hand[k].move)
          step_scan();
        run_ms(hold > 0 ? hold : rf(3, 20));
        if (!up) {
          go(k, 0, v);
          const int off = pt - (pt / 2 < 6 ? pt / 2 : 6);
          const double b = cross(k, t_now, off, false);
          const double e = until_change(k, hand[k].move / 1000 + 10, off, false, &filt);
          if (e < 0)
            letgo.wrong++;
          else
            add(&letgo, e - b, filt > 0 ? filt - b : -1e9, e);
          run_ms(hand[k].move / 1000);
          continue;
        }
        // Up by 0.7 to 1.2 mm, and down again
        const int deep = true_d(k, t_now);
        go(k, hand[k].to - rf(0.7, 1.2), v);
        const int off = deep - up - (early ? 1 : 0);
        const double b = cross(k, t_now, off, false);
        double e = until_change(k, hand[k].move / 1000 + 10, off, false, &filt);
        if (e < 0 || changes[k] != 1)
          letgo.wrong++;
        else
          add(&letgo, e - b, filt > 0 ? filt - b : -1e9, e);
        while (t_now < hand[k].t0 + hand[k].move)
          step_scan();
        const int high = true_d(k, t_now);
        go(k, hand[k].to + 0.8, v);
        const int on = high + s->rt_down + (early ? 1 : 0);
        const double g = cross(k, t_now, on, true);
        e = until_change(k, hand[k].move / 1000 + 10, on, true, &filt);
        if (e < 0 || changes[k] != 1)
          again.wrong++;
        else
          add(&again, e - g, filt > 0 ? filt - g : -1e9, e);
        run_ms(hand[k].move / 1000 + 3);
        go(k, 0, v);
        run_ms(hand[k].move / 1000 + 40);
      }
      printf("%s, %.0f mm/s\n", s->name, v);
      show("press", &press);
      show("let-go", &letgo);
      if (up)
        show("again", &again);
      if (getenv("SHOW") && s->lowest)
        for (size_t j = 0; j < sizeof(learners); j++)
          printf("  key %d: let-go %+d (rise seen %d), in use %d\n", learners[j],
                 soul_lp_keys[learners[j]].more.rt, soul_lp_keys[learners[j]].more.ev[LP_K_RT],
                 lp_rt(&soul_lp_keys[learners[j]], (uint8_t)up));
      fflush(stdout);
    }
    _exit(0);
  }
  return 0;
}
