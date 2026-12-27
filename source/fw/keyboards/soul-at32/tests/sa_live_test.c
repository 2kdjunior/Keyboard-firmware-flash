/*
 * Live read (round 8, src/matrix.c MATRIX_LIVE) on the PC: the real key
 * pipeline, fed by a model of the MAD Light 60 HE's self-running scan with
 * its live visits, against the same with them off.
 *
 * The pipeline, the settings and the stand-ins are sa_holds_test.c's (68
 * keys; here on 8 select addresses). The scan, its times (chain_emu.py) and
 * the readings are from here: every conversion has its own white noise, each
 * key its own 1/f noise in time, and the lights pull every sensor by the same
 * step at random moments. Fingers and sensor curve are models too.
 *
 *   sa_live_test [seconds per run] [seed]
 *
 * For each kind of settings, off and on:
 *  rest     nobody touches a key: presses there (none allowed)
 *  hold     keys held at some depth with a small tremor: let-gos an hour
 *  strokes  presses and let-gos that are missing or too many, and how long
 *           after the finger starts to move the press and the let-go come
 * SLOWEST=, FASTEST=: the strokes' speeds, mm/s (40, 400).
 *
 * WIRING=ml2 (the MAD Light), fun60 or x68: the times of those wirings
 * (chain_wiring_emu.py --speed); mad68, soul-v1 or a keychron-... folder: that
 * keyboard's own build, its columns and the times of its scan. SENSOR=k: the
 * magnet's curve (distance.h), 8.488 unless said; SENSOR=old: the bent-the-wrong-way one this test had up
 * to 3.0, on which every key is far too keen near the top.
 */
#if defined(LIVE_BOARD) // (another keyboard's build: sa_live_run.sh WIRING=)
#include "sa_live_board.h"
#else
#define main holds_main
#include "sa_holds_test.c"
#undef main
#endif
#if defined(SA_LIVE_MAIN) // (sa_delay_test.c has its own)
#define main SA_LIVE_MAIN
#endif

#include <math.h>
#include <sys/wait.h>
#include <unistd.h>

#define IN 16
#if defined(LIVE_BOARD)
#define MAX_COLS ANALOG_MAX_COLUMNS
// The STM32F405 driver's scan (src/hardware/stm32f405xx/analog.c): the
// board's own columns; settle, one conversion, what the interrupts add to a
// column (check_r7_parallel_emu.py, tools/check_keychron_quick_emu.py), us
static const uint16_t mux_matrix[][ADC_NUM_MUX_INPUTS] = ADC_MUX_INPUT_MATRIX;
#if ADC_PARALLEL
#define B_ADCS 3
static double b_settle = ADC_SAMPLE_DELAY, b_conv = 40 / 21.0, b_irq = 1.1;
#elif defined(ADC_QUICK_SETTLE)
#define B_ADCS 1
// (2.5 us: with the short edges of the shift register; 4.3 before. A live
// reading takes each key twice, and 8 us to go there and back)
#if !defined(B_IRQ)
#define B_IRQ 2.5
#endif
#if !defined(B_LIVE_EXTRA)
#define B_LIVE_EXTRA 8
#endif
#define B_LIVE_TIMES 2
static double b_settle = 12, b_conv = 40 / 18.0, b_irq = B_IRQ;
#else
#define B_ADCS 1
static double b_settle = ADC_SAMPLE_DELAY, b_conv = 40 / 21.0, b_irq = 2;
#endif
#if !defined(B_LIVE_EXTRA)
#define B_LIVE_EXTRA 0 // (a shift register has to go there and back)
#endif
#if !defined(B_LIVE_TIMES)
#define B_LIVE_TIMES ADC_OVERSAMPLE
#endif
#else
#define MAX_COLS 16
#endif
#define CYC 216.0
static int COLS = 8, live_gap = 1; // (columns between two live reads)
static double SETTLE = 16.5, CONV = 41 / 27.0; // us
static double live_settle = 16.5, sensor = 8.488, led_usual = 25;
static void wiring(void) {
  const char *w = getenv("WIRING"), *c = getenv("SENSOR");
  if (c)
    sensor = strcmp(c, "old") ? atof(c) : 0;
#if defined(LIVE_BOARD)
  // (No common-movement removal here: these boards' lights don't pull the
  // sensors, or there are none. LED= to see what they would do)
  COLS = sizeof(mux_matrix) / sizeof(mux_matrix[0]), led_usual = 0;
  return;
#endif
  if (w && !strcmp(w, "fun60")) {
    // An address a key, 26 us each, four keys a column; a live key is met in
    // each of four sweeps
    COLS = 15, SETTLE = 0, CONV = 26, live_settle = 21, live_gap = 4;
  } else if (w && !strcmp(w, "x68")) {
    COLS = 5, SETTLE = 220, live_settle = 80;
  }
}
static bool live_on;

static uint32_t rs = 1;
static uint32_t rn(uint32_t n) {
  rs ^= rs << 13;
  rs ^= rs >> 17;
  rs ^= rs << 5;
  return rs % n;
}
static double rf(double lo, double hi) {
  return lo + (hi - lo) * rn(1000000) / 1e6;
}
// The noise's own dice, so that both runs get the same fingers and lights
static uint32_t ns = 88172645;
static uint32_t dice(void) {
  ns ^= ns << 13;
  ns ^= ns >> 17;
  ns ^= ns << 5;
  return ns & 65535;
}
static float gauss[65536];
static void gauss_init(void) {
  for (int i = 0; i < 65536; i++)
    gauss[i] = (float)(sqrt(-2 * log(rf(1e-6, 1))) * cos(6.2831853 * rf(0, 1)));
}

//--------------------------------------------------------------------+
// Fingers, sensors, lights
//--------------------------------------------------------------------+

static double t_now; // us, finer than now_us
static double sd = 1.5, pink = 0.3, led_step;
static double led, led_next;

typedef struct {
  double from, to, t0, move, until, trem, ph;
} hand_t;
static hand_t hand[NKEYS];

static double mj(double x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 - 15 * x + 6 * x * x);
}
static double depth_mm(int k, double t) {
  const hand_t *h = &hand[k];
  double d = h->from + (h->to - h->from) * mj((t - h->t0) / h->move);
  if (h->trem > 0 && d > 0.05)
    d += h->trem * sin(t * 6.2831853e-6 * 9 + h->ph);
  return d < 0 ? 0 : d > 4 ? 4 : d;
}
static void go(int k, double to, double mm_s) {
  hand_t *h = &hand[k];
  h->from = h->to;
  h->to = to;
  h->t0 = t_now;
  h->move = 1.875 * fabs(h->to - h->from) / mm_s * 1e6 + 1;
}

static float oct[NKEYS][8];
static uint32_t oct_at[NKEYS];
static double slow_noise(int k, double t) {
  const uint32_t step = (uint32_t)(t / 223);
  while (oct_at[k] != step) {
    oct_at[k]++;
    if (step - oct_at[k] > 512)
      oct_at[k] = step - 512;
    oct[k][__builtin_ctz(oct_at[k] | 128)] = gauss[dice()];
  }
  double s = 0;
  for (int i = 0; i < 8; i++)
    s += oct[k][i];
  return pink * sd * s / sqrt(8);
}
// Temperature: from warm_t0 on, for warm_us
static double warm_t0, warm_us;
static double warmth(int k, double t) {
  const double x = warm_us > 0 ? fmin(1, (t - warm_t0) / warm_us) : 0;
  return x * (40 + (k * 53) % 31 - 15);
}
static uint32_t convert(int k, double t) {
  const double d = depth_mm(k, t);
  const double x = d <= 0       ? 0
                   : sensor > 0 ? expm1(log1p(sensor) * d / 4) / sensor
                                : log1p(2.1 * d / 4) / log1p(2.1);
  const double v = 1300 + (k * 37) % 97 + 700 * x + led + warmth(k, t) +
                   slow_noise(k, t) + sd * gauss[dice()];
  return (uint32_t)lround(v < 0 ? 0 : v);
}

//--------------------------------------------------------------------+
// The scan: the driver's side of hardware/analog_api.h
//--------------------------------------------------------------------+

static uint16_t value[NKEYS];
static uint32_t seq[MAX_COLS], cyc[MAX_COLS], frames, live_visits;
static uint8_t slot_key[3][3], slot_n[3], slots, every_, since, turn;
static int cur, out_live = -1;
static analog_live_t ring[4];
static uint32_t head, tail;

static int col_keys_of(int c, uint8_t *keys) {
  int n = 0;
#if defined(LIVE_BOARD)
  for (int i = 0; i < ADC_NUM_MUX_INPUTS; i++)
    if (mux_matrix[c][i])
      keys[n++] = (uint8_t)(mux_matrix[c][i] - 1);
#if defined(ANALOG_NUM_DIGITAL_KEYS)
  // (The keys on plain pins come with the last column; a sensor here too)
  static const uint8_t plain[] = ANALOG_DIGITAL_KEYS;
  if (c == COLS - 1)
    for (int i = 0; i < ANALOG_NUM_DIGITAL_KEYS; i++)
      keys[n++] = plain[i];
#endif
#else
  for (int k = c; k < NKEYS; k += COLS)
    keys[n++] = (uint8_t)k;
#endif
  return n;
}
static int col_of(int k) {
#if defined(LIVE_BOARD)
  for (int c = 0; c < COLS; c++)
    for (int i = 0; i < ADC_NUM_MUX_INPUTS; i++)
      if (mux_matrix[c][i] == k + 1)
        return c;
#endif
  return k % COLS;
}
uint32_t analog_num_columns(void) { return (uint32_t)COLS; }
uint32_t analog_column_keys(uint32_t c, uint8_t *keys) {
  return (uint32_t)col_keys_of((int)c, keys);
}
uint32_t analog_column_seq(uint32_t c) { return seq[c]; }
uint32_t analog_column_cycles(uint32_t c) { return cyc[c]; }
uint32_t analog_frame_count(void) { return frames; }
uint16_t __wrap_analog_read(uint8_t key) { return key < NKEYS ? value[key] : 0; }

#if defined(ANALOG_LIVE_FAST)
// Of the keys handed over next, the first n move (ANALOG_LIVE_FAST)
static uint32_t fast_n;
static uint8_t fast_slots, held_turn, held_wait;
void analog_live_fast(uint32_t n) { fast_n = n; }
uint32_t analog_live_columns(void) {
  uint32_t mask = 0;
  for (int s = 0; s < slots; s++)
    mask |= 1u << col_of(slot_key[s][0]);
  return mask;
}
void analog_column_worked(uint32_t column) { (void)column; }
#endif
void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  slots = 0;
  every_ = (uint8_t)every;
  if (!live_on)
    return;
  for (uint32_t j = 0; j < n; j++) {
    int s = 0;
    while (s < slots && col_of(slot_key[s][0]) != col_of(keys[j]))
      s++;
    if (s == slots) {
      if (slots == 3)
        continue;
      slots++;
      slot_n[s] = 0;
    }
    if (slot_n[s] < 3)
      slot_key[s][slot_n[s]++] = keys[j];
#if defined(ANALOG_LIVE_FAST)
    if (j + 1 == fast_n)
      fast_slots = slots;
#endif
  }
#if defined(ANALOG_LIVE_FAST)
  if (!fast_n)
    fast_slots = 0;
#endif
}
bool analog_live_take(analog_live_t *out) {
  if (head == tail)
    return false;
  if (head - tail > 3)
    tail = head - 1;
  *out = ring[tail++ % 4];
  return true;
}

#if defined(LIVE_BOARD)
#if !defined(ANALOG_LIVE_FAST)
#define ANALOG_LIVE_FAST 1
static uint8_t fast_slots, held_turn, held_wait;
#endif
// Settle and read some keys of a column; the sum of each one's conversions
static void b_read(const uint8_t *keys, int n, uint32_t *sum, int over) {
  const int most = n * over, per = B_ADCS > 1 ? 3 : 1;
  t_now += b_settle;
  for (int j = 0; j < n; j++)
    sum[j] = 0;
  for (int m = 0; m < most; m++)
    sum[m % n] += convert(keys[m % n], t_now + (m / per + 0.7) * b_conv);
  int slots_used = (most + per - 1) / per;
  if (B_ADCS > 1 && slots_used < over)
    slots_used = over;
  t_now += slots_used * b_conv + b_irq;
  now_us = (uint32_t)t_now;
}
static void visit(void) {
  uint8_t keys[IN];
  uint32_t sum[IN];
  if (out_live >= 0) {
    analog_live_t *r = &ring[head % 4];
    const int s = out_live;
    t_now += B_LIVE_EXTRA;
    b_read(slot_key[s], r->n = slot_n[s], sum, B_LIVE_TIMES);
    for (int j = 0; j < r->n; j++) {
      r->key[j] = slot_key[s][j];
      r->raw16[j] = (uint16_t)(sum[j] * 16 / B_LIVE_TIMES);
    }
    r->cycles = now_us * (uint32_t)(F_CPU / 1000000);
    head++;
    live_visits++;
    out_live = -1;
    return;
  }
  const int n = col_keys_of(cur, keys);
  b_read(keys, n, sum, ADC_OVERSAMPLE);
  for (int j = 0; j < n; j++) {
    const uint32_t v = (sum[j] + ADC_OVERSAMPLE / 2) / ADC_OVERSAMPLE;
#if defined(MATRIX_INVERT_ADC_VALUES)
    value[keys[j]] = (uint16_t)(ADC_MAX_VALUE - v);
#else
    value[keys[j]] = (uint16_t)v;
#endif
  }
  cyc[cur] = now_us * (uint32_t)(F_CPU / 1000000);
  seq[cur]++;
  const int was_col = cur;
  cur = (cur + 1) % COLS;
  if (!cur)
    frames++;
  if (!slots || ++since < every_)
    return;
  // The next live column in turn that is not the one just read or the next:
  // one with a moving key, every ANALOG_LIVE_FASTth time a held one
  const bool hold = fast_slots && fast_slots < slots && ++held_wait >= ANALOG_LIVE_FAST;
  const int first = hold ? fast_slots : 0;
  const int many = hold ? slots - fast_slots : fast_slots ? fast_slots : slots;
  uint8_t *const at = hold ? &held_turn : &turn;
  for (int i = 0; i < many; i++) {
    if (*at >= many)
      *at = 0;
    const int s = first + (*at)++, c = col_of(slot_key[s][0]);
    if (c != was_col && c != cur) {
      out_live = s, since = 0;
      if (hold)
        held_wait = 0;
      return;
    }
  }
}
#else
// The next address, start to end: its readings are in at t_now
static void visit(void) {
  t_now += out_live >= 0 ? live_settle : SETTLE;
  if (out_live >= 0) {
    analog_live_t *r = &ring[head % 4];
    const int s = out_live;
    r->n = slot_n[s];
    for (int j = 0; j < r->n; j++) {
      uint32_t sum = 0;
      for (int i = 0; i < 4; i++, t_now += 41 / 27.0)
        sum += convert(slot_key[s][j], t_now);
      r->key[j] = slot_key[s][j];
      r->raw16[j] = (uint16_t)(sum * 4);
    }
    now_us = (uint32_t)t_now;
    r->cycles = now_us * 216u;
    head++;
    live_visits++;
    out_live = -1;
    return;
  }
  uint8_t keys[IN];
  const int n = col_keys_of(cur, keys);
  for (int j = 0; j < n; j++, t_now += CONV)
    value[keys[j]] = (uint16_t)convert(keys[j], t_now);
  now_us = (uint32_t)t_now;
  cyc[cur] = now_us * 216u;
  seq[cur]++;
  cur = (cur + 1) % COLS;
  if (!cur)
    frames++;
  if (slots && ++since >= every_ * live_gap) {
    since = 0;
    if (turn >= slots)
      turn = 0;
    out_live = turn++;
  }
}
#endif
// (what waits for the ADC in the calibration: a whole scan a call)
static bool playing;
void __wrap_analog_task(void) {
  if (playing)
    return;
  for (int i = 0; i < COLS; i++)
    visit();
}

static int changes[NKEYS];
static double changed_at[NKEYS];
static bool was[NKEYS];
static void look(void) {
  for (int k = 0; k < NKEYS; k++)
    if (key_matrix[k].is_pressed != was[k]) {
      was[k] = !was[k];
      changes[k]++;
      changed_at[k] = t_now;
    }
}
bool layout_key_changed;
void layout_column_task(void) {}

static void step_scan(void) {
  if (led_step > 0 && t_now >= led_next) {
    led = -led_step * rf(0, 1) * (rn(3) != 0);
    led_next = t_now + rf(20e3, 600e3);
  }
  visit();
  matrix_scan();
  look();
}
static void run_ms(double ms) {
  for (const double end = t_now + ms * 1000; t_now < end;)
    step_scan();
}

//--------------------------------------------------------------------+

static const settings_t kinds[] = {
    {"plain 1.0 mm", 64, 0, 0, false, 0, 6, 8, 0, false},
    {"RT 0.05 mm", 32, 3, 3, false, 0, 6, 8, 0, false},
    {"RT 0.1 mm", 64, 6, 6, true, 0, 6, 8, 0, false},
    {"defaults", 116, 11, 11, false, SOUL_KEY_INTENT | SOUL_KEY_PRINT, 6, 8, 0, false},
    {"keen", 12, 4, 4, true, SOUL_KEY_INTENT | SOUL_KEY_PRINT, 3, 6, 0, false},
    {"keen, lowest", 12, 4, 4, true, SOUL_KEY_INTENT | SOUL_KEY_PRINT, 3, 6, 0, true},
};

static void start(const settings_t *s, uint32_t seed) {
  rs = seed * 2654435761u | 1;
  gauss_init();
  playing = false;
#if defined(LIVE_BOARD)
  // (analog_init waits for the first whole scan; 0 is a pressed key here)
  now_us = 1000000;
#endif
  t_now = now_us;
#if defined(LIVE_BOARD)
  __wrap_analog_task();
#endif
  boot(s, 1);
  if (getenv("PICK")) { // the switch picked in the program (0xBD), feel kept
    const uint8_t in[8] = {0xBD, 1, (uint8_t)atoi(getenv("PICK")), 0, 1};
    uint8_t out[8];
    if (!matrix_travel_command(in, out))
      abort();
  }
  t_now = now_us;
  playing = true;
  // Each key's bottom learned, and the noise, as after some minutes' play
  for (int r = 0; r < 3; r++)
    for (int k = 0; k < NKEYS; k += 4) {
      for (int j = k; j < k + 4 && j < NKEYS; j++)
        go(j, 4, 150);
      run_ms(130);
      for (int j = k; j < k + 4 && j < NKEYS; j++)
        go(j, 0, 150);
      run_ms(130);
    }
  run_ms(3000);
  led_step = getenv("LED") ? atof(getenv("LED")) : led_usual;
  memset(changes, 0, sizeof(changes));
}

int main(int argc, char **argv) {
  const double secs = argc > 1 ? atof(argv[1]) : 60;
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  // ONLY=rest|hold|strokes|edge|touch|taps|warm, KIND=number of the settings, SHOW=1
  const char *only = getenv("ONLY"), *kind = getenv("KIND");
  const char *only_on = getenv("ON"); // ON=0 / 1: only without / with
  const double slowest = getenv("SLOWEST") ? atof(getenv("SLOWEST")) : 40;
  const double fastest = getenv("FASTEST") ? atof(getenv("FASTEST")) : 400;
#define PART(name) (!only || !strcmp(only, name))
  if (getenv("SD"))
    sd = atof(getenv("SD"));
  wiring();
  printf("seed %u, noise %.1f counts, %.0f s a run\n", seed, sd, secs);
  printf("%-13s live | rest: presses | hold: let-gos/h | strokes: n wrong, "
         "press ms (worst), let-go ms (worst) | visits/s scans/s\n", "");
  for (size_t i = 0; i < sizeof(kinds) / sizeof(kinds[0]); i++)
    for (int on = 0; on < 2; on++) {
      if ((kind && atoi(kind) != (int)i) || (only_on && atoi(only_on) != on))
        continue;
      fflush(stdout);
      const pid_t pid = fork();
      if (pid) {
        int st = 0;
        waitpid(pid, &st, 0);
        failures += st != 0;
        continue;
      }
      live_on = on;
      const settings_t *s = &kinds[i];
      start(s, seed);
      // Nobody there
      if (PART("rest"))
        run_ms(secs * 1000);
      int rest = 0;
      for (int k = 0; k < NKEYS; k++)
        rest += changes[k];
      // Four keys held, somewhere past every point, with a tremor of 0.01 mm;
      // held a new way every 2 s
      int letgo = 0;
      double held = 0;
      for (double end = t_now + secs * 1e6; PART("hold") && t_now < end;) {
        static const int hk[4] = {17, 31, 32, 33};
        const int n = 1 + (int)rn(4);
        for (int j = 0; j < n; j++) {
          hand[hk[j]].trem = 0.01;
          hand[hk[j]].ph = rf(0, 6.28);
          go(hk[j], rf(2.2, 3.9), 100);
        }
        run_ms(150);
        memset(changes, 0, sizeof(changes));
        run_ms(1800);
        for (int j = 0; j < n; j++) {
          letgo += (changes[hk[j]] + 1) / 2;
          held += 1.8;
          hand[hk[j]].trem = 0;
          go(hk[j], 0, 100);
        }
        run_ms(150);
      }
      // Strokes: one to three keys, 1.5 to 4 mm, 40 to 400 mm/s
      int n = 0, wrong = 0;
      double down = 0, up = 0, dw = 0, uw = 0;
      const uint32_t v0 = live_visits, f0 = frames;
      const double t0 = t_now;
      for (double end = t_now + secs * 1e6; PART("strokes") && t_now < end;) {
        const int k = (int)rn(NKEYS);
        const double v = exp(rf(log(slowest), log(fastest)));
        run_ms(rf(5, 60));
        memset(changes, 0, sizeof(changes));
        double a = t_now;
        go(k, rf(2.2, 4), v);
        run_ms(hand[k].move / 1000 + 10);
        const bool d_ok = changes[k] == 1 && was[k];
        const double d = (changed_at[k] - a) / 1000;
        a = t_now;
        go(k, 0, v);
        run_ms(hand[k].move / 1000 + 10);
        const bool u_ok = changes[k] == 2 && !was[k];
        const double u = (changed_at[k] - a) / 1000;
        int all = 0;
        for (int j = 0; j < NKEYS; j++)
          all += changes[j];
        n++;
        if (!d_ok || !u_ok || all != 2) {
          wrong++;
          if (getenv("SHOW"))
            printf("  wrong at %.1f ms: key %d %.1f mm %.0f mm/s, down ok %d up ok %d, "
                   "%d changes of it, %d of all\n",
                   a / 1000, k, hand[k].from, v, d_ok, u_ok, changes[k], all);
        }
        else {
          down += d, up += u;
          dw = fmax(dw, d), uw = fmax(uw, u);
        }
      }
      // Only when asked for: a finger that stops at the point and shakes, two
      // quick taps, an hour's warming up in a minute, a rest of the finger
      if (PART("edge") && only) {
        int flips = 0, runs = 0;
        const double at = s->actuation * 4.0 / 255;
        for (double end = t_now + secs * 1e6; t_now < end; runs++) {
          const int k = (int)rn(NKEYS);
          hand[k].trem = rf(0.01, 0.04), hand[k].ph = rf(0, 6.28);
          go(k, at + rf(-0.03, 0.03), 60);
          run_ms(hand[k].move / 1000 + 20);
          memset(changes, 0, sizeof(changes));
          run_ms(1500);
          flips += changes[k];
          hand[k].trem = 0;
          go(k, 0, 60);
          run_ms(hand[k].move / 1000 + 60);
        }
        printf("%-13s %s edge: %.2f changes a second at the point\n", s->name,
               on ? "on " : "off", flips / (runs * 1.5));
      }
      if (PART("touch") && only) {
        // Fingers that rest on keys and shift now and then: no press
        for (int k = 0; k < 8; k++)
          hand[20 + k].trem = 0.015, hand[20 + k].ph = rf(0, 6.28);
        memset(changes, 0, sizeof(changes));
        for (double end = t_now + secs * 1e6; t_now < end;) {
          go(20 + (int)rn(8), rf(0.02, 0.11), rf(1, 12));
          run_ms(rf(20, 120));
        }
        int n1 = 0;
        for (int k = 0; k < NKEYS; k++)
          n1 += (changes[k] + 1) / 2;
        printf("%-13s %s touch: %.1f presses a minute under resting fingers\n",
               s->name, on ? "on " : "off", n1 * 60 / secs);
      }
      if (PART("taps") && only)
        for (int m = 0; m < 4; m++) {
          // Up by `lift` and down again
          const double lift = (const double[]){0.12, 0.2, 0.5, 4}[m];
          int miss = 0, extra = 0, runs = 0;
          for (double end = t_now + secs * 0.25e6; t_now < end; runs++) {
            const int k = (int)rn(NKEYS);
            const double v = rf(80, 250), d = rf(2, 4);
            go(k, d, v);
            run_ms(hand[k].move / 1000 + rf(5, 30));
            memset(changes, 0, sizeof(changes));
            go(k, d - lift > 0 ? d - lift : 0, v);
            run_ms(hand[k].move / 1000 + rf(0, 8));
            go(k, d, v);
            run_ms(hand[k].move / 1000 + 10);
            miss += changes[k] < 2 || !was[k];
            extra += changes[k] > 2;
            go(k, 0, v);
            run_ms(hand[k].move / 1000 + 60);
          }
          printf("%-13s %s taps, lift %.2f mm: %d of %d missed, %d with one too many\n",
                 s->name, on ? "on " : "off", lift, miss, runs, extra);
        }
      if (PART("warm") && only) {
        // Every sensor 40 counts up over the run, each up to 15 more or less
        int phantom = 0, late = 0, taps = 0;
        double worst = 0;
        memset(changes, 0, sizeof(changes));
        warm_t0 = t_now, warm_us = secs * 1e6;
        for (double end = t_now + secs * 1e6; t_now < end;)
          run_ms(100);
        for (int k = 0; k < NKEYS; k++)
          phantom += changes[k];
        for (int k = 0; k < NKEYS; k++) {
          const double a = t_now;
          memset(changes, 0, sizeof(changes));
          go(k, 3.5, 150);
          run_ms(60);
          late += !was[k];
          worst = fmax(worst, (changed_at[k] - a) / 1000);
          down += (changed_at[k] - a) / 1000, taps++;
          go(k, 0, 150);
          run_ms(100);
          for (int j = 0; j < NKEYS; j++)
            phantom += j != k && changes[j];
          late += was[k];
        }
        printf("%-13s %s warm: %d false, first press %.2f ms (worst %.1f), %d wrong\n",
               s->name, on ? "on " : "off", phantom, down / taps, worst, late);
        down = 0;
      }
      const double t = (t_now - t0) / 1e6;
      if (!only || !strchr("etw", only[0]))
      printf("%-13s %s  | %6d | %8.1f | %5d %3d  %7.3f (%6.1f) %7.3f (%6.1f) | %6.0f %5.0f\n",
             s->name, on ? "on " : "off", rest, held > 0 ? letgo * 3600 / held : 0, n, wrong,
             n ? down / (n - wrong) : 0, dw, n ? up / (n - wrong) : 0, uw,
             t > 0 ? (live_visits - v0) / t : 0,
             t > 0 ? (frames - f0) / t : 0);
      fflush(stdout);
      _exit(rest || failures ? 1 : 0);
    }
  printf(failures ? "%d runs with a fault\n" : "%d faults\n", failures);
  return failures ? 1 : 0;
}
