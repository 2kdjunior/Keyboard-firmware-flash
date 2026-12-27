/*
 * The same fingers through two versions of the firmware (round 9), on the PC:
 * what sa_tails.py runs and compares. The key pipeline and the scan are
 * sa_live_test.c's; the fingers are set down before the first reading, each
 * movement with its time, so that every version gets the very same ones
 * (the noise is the same kind, not the same numbers).
 *
 *   sa_tails_test [share of the strokes, 100] [seed]
 *
 * For each kind of settings one line for every change that should come (`E`)
 * and every one that came (`A`): scene, stroke, key, down or up, when, us.
 * When it should come is where the finger truly is at the point (or at the
 * early point and fast enough there), or has truly come up or gone down by the
 * Rapid Trigger distance; from the movement alone, not from what the keyboard
 * makes of it. In Lowest point mode, where the point is the key's own, that
 * is 12 (0.19 mm) as if it were not on: only differences mean something there.
 */
#define SA_TRACE 1
#define SA_DELAY_MAIN delay_main
#include "sa_delay_test.c"
#undef main

typedef struct {
  double t0, from, to, move;
} seg_t;
#define SEGS 1600
static seg_t segs[NKEYS][SEGS];
static int seg_n[NKEYS], seg_at[NKEYS];
static double seg_mm(const seg_t *g, double t) {
  return g->from + (g->to - g->from) * mj((t - g->t0) / g->move);
}
static double at_mm(int k, double t, int *at) {
  while (*at + 1 < seg_n[k] && segs[k][*at + 1].t0 <= t)
    ++*at;
  while (*at > 0 && segs[k][*at].t0 > t)
    --*at;
  return seg_n[k] ? seg_mm(&segs[k][*at], t) : 0;
}
static double trace_mm(int k, double t) { return at_mm(k, t, &seg_at[k]); }

// Set down a movement of key k from t on: to `to` mm in `move` us
static void move(int k, double t, double to, double us) {
  static int at[NKEYS];
  if (seg_n[k] == SEGS)
    fprintf(stderr, "too many movements\n"), exit(1);
  const double from = at_mm(k, t, &at[k]);
  segs[k][seg_n[k]++] = (seg_t){t, from, to, us < 1 ? 1 : us};
}
static double how_long(double mm, double mm_s) { // (at most mm_s on the way)
  return 1.875 * fabs(mm) / mm_s * 1e6;
}

enum { IDLE, SLOW, FAST_, R05, R10, R20, DIAG, STRAFE, STEP, RAMP, ROLL, SCENES };
static const char *const scene_names[SCENES] = {
    "idle",      "taps 60-150", "taps 150-500", "0.05 mm", "0.10 mm", "0.20 mm",
    "diagonals", "strafe",      "light steps",  "light ramps", "rollover"};
static int scene, trial;
static const settings_t *now;

// The first time from t on that the finger is `d` (0 to 255) down or up
static double past(int k, double t, double d, bool down) {
  int at = 0;
  for (const double end = t + 400e3; t < end; t += 1) {
    const double x = at_mm(k, t, &at) * 255 / 4;
    if (down ? x >= d : x <= d)
      return t;
  }
  fprintf(stderr, "scene %d: a change that never comes\n", scene);
  exit(1);
}
static void expect(int k, bool down, double t) {
  printf("E %d %d %d %d %.1f\n", scene, trial, k, down, t);
}
// The press of a stroke that starts at t
static void expect_press(int k, double t) {
  const bool early = now->flags & (SOUL_KEY_INTENT | SOUL_KEY_ULTRA);
  int at = 0;
  for (;; t += 1) {
    const double x = at_mm(k, t, &at) * 255 / 4;
    if (x >= now->actuation ||
        (early && x >= now->it_point &&
         (at_mm(k, t + 50, &at) - at_mm(k, t - 50, &at)) * 255 / 4 / 0.1 >=
             now->it_speed))
      break;
  }
  expect(k, true, t);
}
// The let-go of a key that has been `deep` mm down and goes up from t on; the
// press after it has been `high`
static double rise(void) { // (Intent Trigger lets go one unit later)
  return (now->rt_up ? now->rt_up : now->rt_down) + (now->flags & SOUL_KEY_INTENT ? 1 : 0);
}
static void expect_up(int k, double t, double deep) {
  const double pt = now->actuation;
  expect(k, false, past(k, t, now->rt_down ? deep * 255 / 4 - rise() : pt - fmin(6, pt / 2), false));
}
static void expect_again(int k, double t, double high) {
  expect(k, true, past(k, t, high * 255 / 4 + now->rt_down + (now->flags & SOUL_KEY_INTENT ? 1 : 0), true));
}

// Its keys' changes count from t to `end` (others': none are expected)
static void window(int k, double t, double end) {
  printf("W %d %d %d %.1f %.1f\n", scene, trial, k, t - 500, end);
}

static double tap(int k, double t, double v, double dwell) {
  const double deep = rf(2.2, 4), dn = how_long(deep, v), up = how_long(deep, v);
  move(k, t, deep, dn);
  move(k, t + dn + dwell, 0, up);
  expect_press(k, t);
  expect_up(k, t + dn + dwell, deep);
  const double end = t + dn + dwell + up;
  window(k, t, end + 8e3);
  printf("V %d %d %d %.1f\n", scene, trial, k, v);
  return end;
}

// The lights: a step, or a ramp to a new level
static struct {
  double t, us, from, to;
} lights[4000];
static int light_n, light_at;
static void light(double t, double to, double us) {
  if (light_n < 4000)
    lights[light_n] = (typeof(lights[0])){t, us, light_n ? lights[light_n - 1].to : 0, to}, light_n++;
}
static double light_level(double t) {
  while (light_at + 1 < light_n && lights[light_at + 1].t <= t)
    light_at++;
  if (!light_n || t < lights[light_at].t)
    return 0;
  const double x = (t - lights[light_at].t) / (lights[light_at].us + 1);
  return lights[light_at].from + (lights[light_at].to - lights[light_at].from) * (x > 1 ? 1 : x);
}

static double noisy_until, loud;
static double set_down(double t, int share) {
#define N(n) ((n) * share / 100)
  const double t0 = t;
  int all[NKEYS];
  // Twice the noise and nobody there
  scene = IDLE, trial = 0;
  t += 4e6 * share / 100;
  noisy_until = t;
  t += 500e3;
  printf("T %d %.0f\n", scene, (t - t0) / 1000);
#define SCENE(which)                                                           \
  for (double from = t, once = 1; scene = which, once;                          \
       once = 0, printf("T %d %.0f\n", which, (t - from) / 1000))
  SCENE(SLOW) for (trial = 0; trial < N(200); trial++)
    t = tap(a_key(now), t, exp(rf(log(60), log(150))), rf(3e3, 40e3)) + rf(10e3, 60e3);
  SCENE(FAST_) for (trial = 0; trial < N(200); trial++)
    t = tap(a_key(now), t, exp(rf(log(150), log(500))), rf(1e3, 12e3)) + rf(9e3, 40e3);
  for (int r = 0; r < 3; r++) {
    const double mm = (const double[]){0.05, 0.1, 0.2}[r];
    if (!now->rt_down || mm * 255 / 4 < rise())
      continue; // (less than the distance: nothing should come)
    SCENE(R05 + r) for (trial = 0; trial < N(30); trial++) {
      const int k = a_key(now);
      const double deep = rf(1.5, 3.5), start = t, dn = how_long(deep, 150);
      move(k, t, deep, dn);
      expect_press(k, t);
      t += dn + rf(8e3, 30e3);
      for (int j = 0; j < 6; j++) {
        // Up and down again, 4 to 12 ms each way
        double us = rf(4e3, 12e3);
        move(k, t, deep - mm, us);
        expect_up(k, t, deep);
        t += us + rf(0, 6e3);
        us = rf(4e3, 12e3);
        move(k, t, deep, us);
        expect_again(k, t, deep - mm);
        t += us + rf(0, 6e3);
      }
      const double up = how_long(deep, 150);
      move(k, t, 0, up);
      expect_up(k, t, deep);
      t += up;
      window(k, start, t + 8e3);
      t += rf(10e3, 40e3);
    }
  }
  SCENE(DIAG) for (trial = 0; trial < N(80); trial++) {
    const int k = rn(2) ? K_W : K_S, j = rn(2) ? K_A : K_D;
    const double v = exp(rf(log(100), log(350)));
    const double a = tap(k, t, v, rf(5e3, 40e3));
    const double b = tap(j, t + rf(0, 4e3), v * rf(0.8, 1.2), rf(5e3, 40e3));
    t = fmax(a, b) + rf(10e3, 40e3);
  }
  // One down as the other comes up, 6 ms before to 6 ms after
  SCENE(STRAFE) {
    int k = K_A;
    double deep = 3, start = t, us = how_long(deep, 200);
    trial = 0;
    move(k, t, deep, us);
    expect_press(k, t);
    t += us + 30e3;
    for (int m = 0; m < N(120); m++) {
      const double v = exp(rf(log(100), log(350)));
      const double a = t + rf(0, 6e3), b = t + rf(0, 6e3);
      us = how_long(deep, v);
      move(k, a, 0, us);
      expect_up(k, a, deep);
      window(k, start, a + us + 8e3);
      k = k == K_A ? K_D : K_A;
      trial++;
      deep = rf(2.2, 4), us = how_long(deep, v), start = b;
      move(k, b, deep, us);
      expect_press(k, b);
      t = fmax(a, b) + us + rf(15e3, 60e3);
    }
    us = how_long(deep, 200);
    move(k, t, 0, us);
    expect_up(k, t, deep);
    window(k, start, t + us + 8e3);
    t += us + 30e3;
  }
  // The lights pull every sensor: by up to 25 counts (the MAD Light), at once
  // or over 0.1 to 1 s
  for (int r = 0; r < 2 && led_usual > 0; r++)
    SCENE(STEP + r) {
      const double from = t;
      for (trial = 0; trial < N(80); trial++)
        t = tap(a_key(now), t, exp(rf(log(60), log(400))), rf(3e3, 40e3)) + rf(20e3, 80e3);
      for (double at = from; at < t;) {
        const double us = r ? rf(100e3, 1e6) : 0;
        light(at, -led_usual * rf(0, 1), us);
        at += us + rf(20e3, 300e3);
      }
      light(t, 0, 100e3);
      t += 200e3;
    }
  // Every key within 40 ms, all down for a while, and up again
  SCENE(ROLL) for (trial = 0; trial < N(6); trial++) {
    double last = 0;
    for (int k = 0; k < NKEYS; k++)
      all[k] = k;
    for (int k = NKEYS - 1; k > 0; k--) {
      const int j = (int)rn((uint32_t)k + 1), x = all[k];
      all[k] = all[j], all[j] = x;
    }
    for (int j = 0; j < NKEYS; j++)
      if (!now->lowest || memchr(learners, all[j], sizeof(learners)))
        last = fmax(last, tap(all[j], t + rf(0, 40e3), rf(120, 300), rf(50e3, 90e3)));
    t = last + 150e3;
  }
  return t;
}

int main(int argc, char **argv) {
  const int share = argc > 1 ? atoi(argv[1]) : 100;
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  const char *kind = getenv("KIND");
  if (getenv("SD"))
    sd = atof(getenv("SD"));
  live_on = !getenv("ON") || atoi(getenv("ON"));
  loud = sd;
  wiring();
  for (int i = 0; i < (int)(sizeof(kinds) / sizeof(kinds[0])); i++) {
    if (kind && atoi(kind) != i)
      continue;
    now = &kinds[i];
    start(now, seed);
    setenv("LEARN", "12", 0);
    learn_strokes(now);
    run_ms(1000);
    led_step = 0;
    led = 0;
    run_ms(1500);
    printf("K %s\n", now->name);
    for (int j = 0; j < SCENES; j++)
      printf("S %d %s\n", j, scene_names[j]);
    // The fingers' own dice from here on
    rs = seed * 2654435761u ^ 0x5EED;
    const double t0 = t_now + 10e3, end = set_down(t0, share);
    memset(changes, 0, sizeof(changes));
    trace_on = true;
    double at[NKEYS];
    memcpy(at, changed_at, sizeof(at));
    while (t_now < end) {
      sd = t_now < noisy_until ? 2 * loud : loud;
      led = light_level(t_now);
      visit();
      matrix_scan();
      look();
      for (int k = 0; k < NKEYS; k++)
        if (changed_at[k] != at[k])
          at[k] = changed_at[k], printf("A %d %d %.1f\n", k, was[k], at[k]);
    }
    for (int k = 0; k < NKEYS; k++)
      if (was[k])
        printf("STUCK %d\n", k);
    printf("Z %.1f\n", t0);
    fflush(stdout);
    // (one kind a run: the memory of the last one is not cleared)
    break;
  }
  return 0;
}
