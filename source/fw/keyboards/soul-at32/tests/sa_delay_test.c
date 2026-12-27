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
 * reading was there. `early`: decided before the crossing (noise). `wrong`:
 * missing or one too many. ON=0: without live readings. HELD=n: n other keys
 * are held down meanwhile; BUSY=1: another key is tapped all the time. JSON=1:
 * one line of JSON a row.
 */
#define SA_LIVE_MAIN live_main
#include "sa_live_test.c"
#undef main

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

// A press: at the point if the finger is over the speed limit there, at the
// firm point otherwise
static double cross_press(int k, double t, const settings_t *s, bool early) {
  for (const double end = t + 400e3; t < end; t += 2) {
    const int d = true_d(k, t);
    if (d >= s->actuation)
      return t;
    if (early && d >= s->it_point &&
        (depth_mm(k, t + 50) - depth_mm(k, t - 50)) * 255 / 4 / 0.1 >= s->it_speed)
      return t;
  }
  return -1;
}

#define MOST 4000
typedef struct {
  double v[MOST], f[MOST];
  int n, fn, early, wrong;
} set_t;
static int cmp(const void *a, const void *b) {
  const double d = *(const double *)a - *(const double *)b;
  return (d > 0) - (d < 0);
}
static void add(set_t *s, double us, double filt) {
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
  if (getenv("JSON"))
    printf("{\"what\":\"%s\",\"n\":%d,\"mean\":%.1f,\"p50\":%.1f,\"p95\":%.1f,"
           "\"max\":%.1f,\"early\":%d,\"wrong\":%d,\"filter\":%.1f}\n",
           what, n, mean(s->v, n), n ? s->v[n / 2] : 0, n ? s->v[n * 95 / 100] : 0,
           n ? s->v[n - 1] : 0, s->early, s->wrong, mean(s->f, s->fn));
  else
    printf("  %-8s %6.0f (half %5.0f, 95%% %5.0f, worst %6.0f) | filter there %5.0f | "
           "early %3d wrong %3d of %d\n",
           what, mean(s->v, n), n ? s->v[n / 2] : 0, n ? s->v[n * 95 / 100] : 0,
           n ? s->v[n - 1] : 0, mean(s->f, s->fn), s->early, s->wrong,
           n + s->wrong);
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
static int pick(void) {
  for (;;) {
    const int k = (int)rn(NKEYS);
    bool other = busy && k == 30;
    for (int i = 0; i < held; i++)
      other |= k == others[i];
    if (!other)
      return k;
  }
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
  static const double speeds[] = {50, 150, 350};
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
    held = getenv("HELD") ? atoi(getenv("HELD")) : 0;
    busy = getenv("BUSY") != NULL;
    for (int j = 0; j < held && j < HELD_MOST; j++) {
      hand[others[j]].trem = 0.01;
      go(others[j], 3, 100);
    }
    if (held)
      run_ms(200);
    const int up = s->rt_up ? s->rt_up : s->rt_down;
    const bool early = s->flags & (SOUL_KEY_INTENT | SOUL_KEY_ULTRA);
    for (size_t q = 0; q < sizeof(speeds) / sizeof(speeds[0]); q++) {
      static set_t press, letgo, again;
      memset(&press, 0, sizeof press), memset(&letgo, 0, sizeof letgo);
      memset(&again, 0, sizeof again);
      const double v = speeds[q];
      for (int n = 0; n < strokes; n++) {
        const int k = pick();
        double filt;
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
          add(&press, c - x, filt > 0 ? filt - x : -1e9);
        while (t_now < hand[k].t0 + hand[k].move)
          step_scan();
        run_ms(rf(3, 20));
        if (!up) {
          go(k, 0, v);
          const int off = pt - (pt / 2 < 6 ? pt / 2 : 6);
          const double b = cross(k, t_now, off, false);
          const double e = until_change(k, hand[k].move / 1000 + 10, off, false, &filt);
          if (e < 0)
            letgo.wrong++;
          else
            add(&letgo, e - b, filt > 0 ? filt - b : -1e9);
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
          add(&letgo, e - b, filt > 0 ? filt - b : -1e9);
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
          add(&again, e - g, filt > 0 ? filt - g : -1e9);
        run_ms(hand[k].move / 1000 + 3);
        go(k, 0, v);
        run_ms(hand[k].move / 1000 + 40);
      }
      printf("%s, %.0f mm/s\n", s->name, v);
      show("press", &press);
      show("let-go", &letgo);
      if (up)
        show("again", &again);
      fflush(stdout);
    }
    _exit(0);
  }
  return 0;
}
