/*
 * Quiet keys (r7, src/matrix.c MATRIX_QUIET_KEYS) against the same key
 * pipeline without them: random settings, fingers, noise and lights, and
 * every press and let-go with the scan it came in. sa_quiet_run.sh builds
 * this twice and compares what the two print.
 *
 * The board, the settings and the stand-ins are sa_holds_test.c's; the
 * readings come from here (analog_read and analog_task are wrapped), so a
 * scan takes the time the case says, whatever the code does.
 *
 *   sa_quiet_test [first case] [cases] [scans a case]
 */
#define main holds_main
#include "sa_holds_test.c"
#undef main

#include <math.h>
#include <sys/wait.h>
#include <unistd.h>

static double depth[NKEYS];       // 0..1
static uint16_t value[NKEYS];     // what the ADC reads (deeper = more)
static double noise_sd, shift;

// xorshift, so both builds and every PC see the same play
static uint32_t rs;
static uint32_t rn(uint32_t n) {
  rs ^= rs << 13;
  rs ^= rs >> 17;
  rs ^= rs << 5;
  return rs % n;
}
static double rf(double lo, double hi) {
  return lo + (hi - lo) * rn(1000000) / 1e6;
}

uint16_t __wrap_analog_read(uint8_t key) {
  return key < NKEYS ? value[key] : 0;
}

static uint32_t scan_us, jitter_us;
void __wrap_analog_task(void) {
  now_us += scan_us + (jitter_us ? rn(jitter_us) : 0);
  for (int k = 0; k < NKEYS; k++) {
    // (the sum of three flat ones: near enough to a sensor's noise)
    const double n = (rf(-1, 1) + rf(-1, 1) + rf(-1, 1)) * noise_sd;
    // A Hall sensor reads the travel steeper near the magnet: the inverse
    // of the board's table is not needed here, only a smooth rise
    const double d = depth[k];
    value[k] = (uint16_t)(1300 + (k * 37) % 97 +
                          (int)lround(700 * (0.45 * d + 0.55 * d * d) + n + shift));
  }
}

// One finger: the way to a depth, then a rest there with a tremor
typedef struct {
  double from, to, trem, phase;
  uint32_t t0, move_us, hold_us;
} finger_t;
static finger_t fin[NKEYS];

static void finger_next(int k, int kind) {
  finger_t *f = &fin[k];
  f->from = f->to;
  f->t0 = now_us;
  f->phase = rf(0, 6.28);
  f->trem = rf(0, 0.004);
  const bool up = f->to > 0 && rn(3) == 0;
  static const double at[] = {0.02, 0.05, 0.1, 0.15, 0.2, 0.35, 0.6, 1.0};
  if (kind == 0) {
    // Nobody there
    f->to = 0;
    f->trem = 0;
  } else if (kind == 1) {
    // Resting on it, shifting its weight now and then
    f->to = rf(0.02, 0.35);
  } else {
    f->to = up ? 0 : at[rn(8)] + rf(-0.015, 0.015);
  }
  if (f->to < 0)
    f->to = 0;
  // 0.02 to 1 mm/ms on a 4 mm switch
  const double mm_ms = exp(rf(log(0.02), log(1.0)));
  f->move_us = (uint32_t)(fabs(f->to - f->from) * 4.0 / mm_ms * 1000) + 1;
  f->hold_us = kind == 2 ? 2000 + rn(rn(4) ? 60000 : 900000) : 200000 + rn(1500000);
}

static void run(uint32_t c, uint32_t scans) {
  rs = 0x9E3779B9u ^ (c * 2654435761u);
  if (!rs)
    rs = 1;
  for (int i = 0; i < 8; i++)
    rn(2);
  noise_sd = rf(0, 1) < 0.2 ? 0 : rf(0.3, 4.5);
  scan_us = 205 + rn(220);
  jitter_us = rn(2) ? 1 + rn(12) : 0;
  shift = 0;
  const double light = rn(2) ? rf(5, 60) : 0;
  const uint32_t light_us = 2000 + rn(400000);
  const bool square = rn(2);
  memset(depth, 0, sizeof(depth));
  memset(fin, 0, sizeof(fin));

  settings_t s = {"random", 116, 11, 11, rn(2), SOUL_KEY_INTENT, 6, 8, 0,
                  rn(3) == 0};
  boot(&s, 1);
  const bool one = rn(2); // every key alike, or each its own
  for (int k = 0; k < NKEYS; k++) {
    if (k && one)
      break;
    actuation_t a = {0};
    a.actuation_point = (uint8_t)(4 + rn(rn(2) ? 40 : 220));
    a.rt_down = rn(3) ? (uint8_t)(1 + rn(30)) : 0;
    a.rt_up = rn(2) ? (uint8_t)(1 + rn(30)) : 0;
    a.continuous = rn(2);
    soul_key_t sk = {0};
    sk.flags = (uint8_t)((rn(4) ? SOUL_KEY_INTENT : rn(2) ? SOUL_KEY_ULTRA : 0) |
                         SOUL_KEY_PRINT);
    sk.it_speed = (uint8_t)(rn(8) ? 3 + rn(10) : 1 + rn(3));
    sk.it_point = (uint8_t)(1 + rn(40));
    sk.it_lift = (uint8_t)(1 + rn(20));
    sk.top_dz = (uint8_t)(rn(3) ? 0 : rn(12));
    sk.bottom_dz = (uint8_t)(rn(3) ? 0 : rn(12));
    for (int j = one ? 0 : k; j < (one ? NKEYS : k + 1); j++) {
      ee()->profiles[0].actuation_map[j] = a;
      ss()->keys[0][j] = sk;
    }
  }
  if (rn(2))
    kp_start(&soul_kp, now_us);

  // Who plays: a few keys hit, some rested on, the others untouched
  int kind[NKEYS];
  for (int k = 0; k < NKEYS; k++) {
    kind[k] = rn(10) < 2 ? 2 : rn(10) < 2 ? 1 : 0;
    fin[k].move_us = 1;
    fin[k].hold_us = rn(300000);
  }
  bool was[NKEYS] = {false};
  // SA_QUIET_SHOW="key first last": that key's state in those scans
  int show = -1;
  uint32_t from = 0, to = 0;
  const char *env = getenv("SA_QUIET_SHOW");
  if (env)
    sscanf(env, "%d %u %u", &show, &from, &to);
  for (uint32_t i = 0; i < scans; i++) {
    for (int k = 0; k < NKEYS; k++) {
      finger_t *f = &fin[k];
      uint32_t t = now_us - f->t0;
      if (t >= f->move_us + f->hold_us) {
        finger_next(k, kind[k]);
        t = 0;
      }
      double d = t < f->move_us ? f->from + (f->to - f->from) * t / f->move_us
                                : f->to;
      if (d > 0)
        d += f->trem * sin(now_us * 1e-6 * 6.28 * 9 + f->phase);
      depth[k] = d < 0 ? 0 : d;
    }
    if (light > 0)
      shift = square ? (now_us / light_us & 1 ? -light : 0)
                     : -light * (0.5 + 0.5 * sin(now_us * 6.28 / (light_us + 20000)));
    analog_task();
    matrix_scan();
    if (show >= 0 && i >= from && i <= to) {
      const intent_state_t *t = &intent_state[show];
      const soul_key_t *sk = SOUL_KEY(show);
      const actuation_t *a = &CURRENT_PROFILE.actuation_map[show];
      if (i == from)
        printf("# scan %u us, lowest %d, kp %d, flags %x speed %u point %u lift "
               "%u dz %u %u, ap %u rt %u %u cont %d\n", scan_us, soul_lowest_on(),
               soul_kp.running, sk->flags, sk->it_speed, sk->it_point,
               sk->it_lift, sk->top_dz, sk->bottom_dz, a->actuation_point,
               a->rt_down, a->rt_up, a->continuous);
      printf("# %u adc %u rest %u raw %u d %u down %d dir %u ext %u | phase %u ext "
             "%u adc %u run %u last %d echo %u by %d rb %d | v %d shadow %d bump %d | lp %u %u %u stroke %d peak %u max %d guard %u\n",
             i, key_matrix[show].adc_filtered, key_matrix[show].adc_rest_value,
             soul_shadow.d[show], key_matrix[show].distance,
             key_matrix[show].is_pressed, key_matrix[show].key_dir,
             key_matrix[show].extremum, t->phase, t->extremum, t->ext_adc,
             t->run, t->speed.last, t->echo_min, t->by_intent,
             t->rebound.armed, soul_shadow.v[show], soul_shadow_on((uint32_t)show),
             soul_bump.active, soul_lp_learned[show].speed,
             soul_lp_learned[show].firm, soul_lp_learned[show].rest,
             soul_lp_keys[show].in_stroke, soul_lp_keys[show].peak,
             (int)soul_lp_keys[show].max_speed, t->rt_guard);
    }
    for (int k = 0; k < NKEYS; k++)
      if (key_matrix[k].is_pressed != was[k]) {
        was[k] = key_matrix[k].is_pressed;
        printf("%u %u %d %d %u\n", c, i, k, was[k], key_matrix[k].distance);
      }
  }
  for (int k = 0; k < NKEYS; k++)
    printf("%u rest %d %u %u\n", c, k, key_matrix[k].adc_rest_value,
           key_matrix[k].adc_bottom_out_value);
}

int main(int argc, char **argv) {
  const uint32_t first = argc > 1 ? (uint32_t)atoi(argv[1]) : 0;
  const uint32_t cases = argc > 2 ? (uint32_t)atoi(argv[2]) : 60;
  const uint32_t scans = argc > 3 ? (uint32_t)atoi(argv[3]) : 20000;
  for (uint32_t c = first; c < first + cases; c++) {
    // Each case from power-up, so it plays the same on its own
    fflush(stdout);
    const pid_t pid = fork();
    if (pid == 0) {
      run(c, scans);
      fflush(stdout);
      _exit(failures ? 1 : 0);
    }
    int status = 0;
    if (pid < 0 || waitpid(pid, &status, 0) != pid || status) {
      printf("case %u did not run\n", c);
      return 1;
    }
  }
  return 0;
}
