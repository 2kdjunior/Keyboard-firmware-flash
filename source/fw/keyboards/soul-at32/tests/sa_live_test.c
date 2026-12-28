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
 * WIRING=ml2 (the MAD Light), fun60, x68, m1v5 (the RongYuan boards with
 * 8,000 Hz and multiplexers), w669, n32h, m480 (those builds), or slow (1.9 ms
 * a scan): the times of
 * those wirings (chain_wiring_emu.py --speed), fun60l and x68l once they have
 * learnt theirs; mad68, soul-v1 or a keychron-... folder: that keyboard's own
 * build, its columns and the times of its scan. SENSOR=k: the magnet's curve
 * (distance.h), 8.488 unless said; SENSOR=old: the bent-the-wrong-way one this test had up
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

#define IN 24 // (keys of a column at most)
#if defined(LIVE_BOARD)
#define MAX_COLS ANALOG_MAX_COLUMNS
// The STM32F405 driver's scan (src/hardware/stm32f405xx/analog.c): the
// board's own columns; settle, one conversion, what the interrupts add to a
// column (check_r7_parallel_emu.py, tools/check_keychron_quick_emu.py), us
#if defined(SPI_ADC_COLUMNS)
// (soul-at32-nuphy: spi_adc_scan.c, two ADCs outside the chip and four
// positions; the scan waits for them and the matrix works in between, so its
// time is part of a position's: check_nuphy_emu.py, 178 us a scan)
static const struct {
  uint8_t adc, pos, ch;
} b_sites[] = SPI_ADC_KEYS;
#undef ADC_OVERSAMPLE
#define ADC_OVERSAMPLE 1
#define B_ADCS 2
#define B_LIVE_TIMES 4
static double b_settle = 3, b_conv = 1.3, b_irq = 24;
#elif defined(SOUL_AT32_UNIVERSAL)
// A universal build: its chip's times (the board's emulator test, speed=1)
static uint16_t mux_matrix[CHAIN_ADDRESSES][ADC_NUM_MUX_INPUTS];
#define B_LIVE_TIMES 4
#if defined(SA_CHAIN_PACK) // (soul-ch32v: ADC1 and ADC2 together, 12 MHz)
#define B_ADCS 2
static double b_settle = 20, b_conv = 26 / 12.0, b_irq = 1.2;
#elif defined(SA_CHAIN) // (soul-hpm: one ADC, 31 clocks of 40 MHz)
#define B_ADCS 1
// (The movable images, any_chain_emu.py: CFLAGS="-DB_CONV=.. -DB_IRQ=..")
#if !defined(B_CONV)
#define B_CONV 31 / 40.0
#define B_IRQ 0.5
#endif
static double b_settle = 20, b_conv = B_CONV, b_irq = B_IRQ;
#else // (soul-ch58x: one reading after the other)
#define B_ADCS 1
#if !defined(B_SETTLE) // (4.5 us a conversion, 780 a scan: check_ch58x_walk_emu.py)
#define B_SETTLE 60
#define B_CONV 4.5
#endif
static double b_settle = B_SETTLE, b_conv = B_CONV, b_irq = 1;
#endif
// The scan's own time decides its constants (matrix_pace)
uint32_t analog_scan_us(void) {
  return (uint32_t)(CHAIN_ADDRESSES *
                    (b_settle + ((ADC_NUM_MUX_INPUTS + B_ADCS - 1) / B_ADCS) * b_conv + b_irq));
}
#else
static const uint16_t mux_matrix[][ADC_NUM_MUX_INPUTS] = ADC_MUX_INPUT_MATRIX;
#endif
#if defined(SPI_ADC_COLUMNS) || defined(SOUL_AT32_UNIVERSAL)
#elif ADC_PARALLEL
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
#elif defined(ANALOG_FOLD_LEVEL) || defined(ADC_REFERENCE_CHANNEL)
// The two Wooting boards: a live reading is a whole address (B_ADDRESS us),
// here with the ADC's own oversampling as conversions
#define B_ADCS 1
#if defined(ADC_REFERENCE_CHANNEL) // (60HE+: five inputs, 4 x 20 clocks of 30 MHz)
#define B_ADDRESS 19.4
#define ADC_OVERSAMPLE 4
#else // (80HE: six inputs twice)
#define B_ADDRESS 13.6
#endif
static double b_settle = ADC_SAMPLE_DELAY, b_conv = 0.67, b_irq = 1.5;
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
static double live_conv = 41 / 27.0;
// An early live reading (the X68, soul_at32.c "Early live reading") is off by
// up to this share of the key's travel (sa_learn_test.c: 2.5 counts of 700)
static double live_err;
// Round 9: rows with switched power (the X68) are followed by a live address
// each, a held key is read as often as a moving one
static bool rows_live, held_too;
// Addresses between two live readings, a key moving / keys only held
// (src/soul_at32.c SA_LIVE_GAP_*; 0: as the matrix asks)
static int gap_moving, gap_held;
static void wiring(void) {
  const char *w = getenv("WIRING"), *c = getenv("SENSOR");
  if (c)
    sensor = strcmp(c, "old") ? atof(c) : 0;
#if defined(LIVE_BOARD)
  // (No common-movement removal here: these boards' lights don't pull the
  // sensors, or there are none. LED= to see what they would do)
#if defined(SPI_ADC_COLUMNS)
  COLS = SPI_ADC_NUM_POSITIONS;
#else
  COLS = sizeof(mux_matrix) / sizeof(mux_matrix[0]);
#endif
  led_usual = 0;
#if defined(SOUL_AT32_UNIVERSAL)
  for (int k = 0; k < NKEYS; k++)
    mux_matrix[k % COLS][k / COLS] = (uint16_t)(k + 1);
  if (getenv("SETTLE")) // (once it has learnt a shorter one)
    b_settle = atof(getenv("SETTLE"));
#endif
  return;
#endif
  // fun60, x68: as they start. fun60l, x68l: once they have learnt their settle
  // (chain_wiring_emu.py --learn, --early). OLD=1: with the live readings of
  // 1.18.0. LIVE=, SETTLE=: other times
  const bool learnt = w && *w && w[strlen(w) - 1] == 'l' && w[0] != 'm';
  if (w && !strncmp(w, "fun60", 5)) {
    // An address a key, 26 us each, four keys a column; a live key is met in
    // each of four sweeps
    COLS = 15, SETTLE = 0, CONV = learnt ? 17.7 : 26, live_settle = learnt ? 11 : 21, live_gap = 4;
    held_too = true;
  } else if (w && !strncmp(w, "x68", 3)) {
    COLS = 5, SETTLE = learnt ? 174 : 200, CONV = live_conv = 84 / 27.0;
    live_settle = learnt ? 65 : SETTLE;
    live_err = learnt ? 0.004 : 0;
    rows_live = held_too = true;
  } else if (w && !strcmp(w, "slow")) {
    COLS = 5, SETTLE = 360; // 1.9 ms a scan (the Keychron boards' order)
  } else if (w && !strcmp(w, "m1v5")) {
    // Eight addresses, up to 15 readings each (290 us a scan)
    SETTLE = live_settle = 20.5, CONV = 1.8;
  } else if (w && !strcmp(w, "w669")) {
    SETTLE = live_settle = 20.5;
  } else if (w && (!strcmp(w, "n32h") || !strcmp(w, "m480"))) {
    // 252 us a scan, a live reading takes 26 (check_n32h_chain_emu.py)
    SETTLE = live_settle = 20.5, CONV = 1.3, live_conv = 1.4;
    gap_moving = 2, gap_held = 8, led_usual = 0;
  }
  if (getenv("GAPS")) // (MOVING,HELD: others)
    sscanf(getenv("GAPS"), "%d,%d", &gap_moving, &gap_held);
  if (getenv("OLD"))
    rows_live = held_too = false, live_err = 0, live_settle = w && w[0] == 'x' ? SETTLE : live_settle;
  if (getenv("SETTLE"))
    live_settle = SETTLE = atof(getenv("SETTLE"));
  if (getenv("LIVE"))
    live_settle = atof(getenv("LIVE"));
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
// How much more or less than the others a key's sensor takes of it (0.25: from
// 3/4 to 5/4)
static double led_uneven;

typedef struct {
  double from, to, t0, move, until, trem, ph;
  double even; // at this speed all the way and stopped dead (sa_brush_test.c)
} hand_t;
static hand_t hand[NKEYS];

static double mj(double x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 - 15 * x + 6 * x * x);
}
#if defined(SA_TRACE) // (sa_tails_test.c: fingers that were set down before)
static bool trace_on;
static double trace_mm(int k, double t);
#endif
static double depth_mm(int k, double t) {
#if defined(SA_TRACE)
  if (trace_on)
    return trace_mm(k, t);
#endif
  const hand_t *h = &hand[k];
  double d = h->from + (h->to - h->from) * mj((t - h->t0) / h->move);
  if (h->even > 0) {
    // Up to speed in 0.5 ms, stopped within 0.3 ms
    const double u = t - h->t0, v = h->even * 1e-6, all = h->to - h->from;
    const double end = all / v + 100; // (us: where the stop starts)
    d = u <= 0 ? 0 : u < 500 && u < end ? v * u * u / 1000 : v * (u - 250);
    if (u > end)
      d = u > end + 300 ? all : v * (end - 250) + v * (u - end) * (1 - (u - end) / 600);
    d = h->from + (d > all ? all : d);
  }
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
  h->even = 0;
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
static double reading_err; // (of the reading being taken)
static double rest_at[NKEYS]; // where a key's sensor rests (0: as below)
static double knock, knock_t0, knock_us; // counts on every key, from .. for
static uint32_t convert(int k, double t) {
  const double d = depth_mm(k, t);
  const double x = d <= 0       ? 0
                   : sensor > 0 ? expm1(log1p(sensor) * d / 4) / sensor
                                : log1p(2.1 * d / 4) / log1p(2.1);
  const double v = (rest_at[k] > 0 ? rest_at[k] : 1300 + (k * 37) % 97) + 700 * x * (1 + reading_err * (k % 3 - 1)) +
                   (knock && t >= knock_t0 && t < knock_t0 + knock_us ? knock : 0) +
                   led * (1 + led_uneven * ((k * 29) % 17 - 8) / 8) + warmth(k, t) +
                   slow_noise(k, t) + sd * gauss[dice()];
  return (uint32_t)lround(v < 0 ? 0 : v);
}

//--------------------------------------------------------------------+
// The scan: the driver's side of hardware/analog_api.h
//--------------------------------------------------------------------+

#if defined(LIVE_BOARD) && defined(SA_CHAIN)
#define value sa_values // (matrix.c reads the scan's own values)
uint16_t sa_values[NUM_KEYS];
#else
static uint16_t value[NKEYS];
#endif
static uint32_t seq[MAX_COLS], cyc[MAX_COLS], frames, live_visits;
static uint8_t slot_key[3][3], slot_n[3], slots, every_, since, turn;
static int cur, out_live = -1, last_at = -1;
static double since_at; // when its select lines changed
static analog_live_t ring[4];
static uint32_t head, tail;

static int col_keys_of(int c, uint8_t *keys) {
  int n = 0;
#if defined(SPI_ADC_COLUMNS)
  for (int k = 0; k < NKEYS; k++)
    if (b_sites[k].pos == c)
      keys[n++] = (uint8_t)k;
#elif defined(LIVE_BOARD)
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
#if defined(SPI_ADC_COLUMNS)
  return b_sites[k].pos;
#elif defined(LIVE_BOARD)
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

#define POLL_US 125.005 // (a PC that asks every 125 us, and 40 ppm)
#if defined(SA_USB_LOCK)
// In step with the PC: the order sa_lock_pick makes of it (src/hardware/
// at32f405xx/soul_at32_hw.c), for a PC that asks every POLL_US
static uint32_t lock_keys;
static int lock_slot = -1;
static bool lock_left, was_live;
static double lock_at, last_settle;
void sa_lock_loaded(void) {}
static void lock_pick(void) {
  const double post = 4 * 41 / 27.0 + 1, other = SETTLE + 10 * CONV + 1;
  const double live = live_settle + post;
  last_settle = 0;
  if (lock_slot < 0)
    return;
  if (t_now > lock_at) {
    while (t_now > lock_at)
      lock_at += POLL_US;
    lock_left = true;
  }
  const double t = lock_at - t_now;
  if (!lock_left) {
    if (slots == 1)
      out_live = -1;
    return;
  }
  if (t < live - 2)
    return;
  if (slots > 1) {
    if (t >= other + 2 * live) {
      out_live = -1;
      return;
    }
    if (t >= 2 * live && !was_live) {
      const int s = turn < slots ? turn : 0;
      out_live = s == lock_slot ? (s + 1) % slots : s;
      turn = (uint8_t)(out_live + 1);
      return;
    }
  } else if (t >= other + live) {
    if (out_live >= 0 && t < other + 2 * live)
      out_live = -1;
    return;
  }
  if (t > live)
    last_settle = t - post;
  lock_left = false;
  out_live = lock_slot;
}
#endif

#if defined(SPI_ADC_COLUMNS)
uint32_t analog_scan_us(void) { return 178; }
#elif defined(ANALOG_HAS_SCAN_US) && !defined(LIVE_BOARD)
uint32_t analog_scan_us(void) {
  return (uint32_t)(COLS * (SETTLE + NKEYS * CONV / COLS));
}
#endif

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
#if defined(SA_USB_LOCK)
  lock_keys = every >> 8;
  lock_slot = -1;
#endif
  slots = 0;
  every_ = (uint8_t)(held_too && (!rows_live || live_settle < SETTLE) ? 1 : every);
  if (gap_moving)
    every_ = (uint8_t)(every_ == 1 ? gap_moving : gap_held);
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
#if defined(SA_USB_LOCK)
    if (lock_keys >> j & 1u)
      lock_slot = lock_slot == -1 || lock_slot == s ? s : -2;
#endif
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
#if defined(B_ADDRESS)
  const double from = t_now;
#endif
  const int most = n * over, per = B_ADCS;
  t_now += b_settle;
  for (int j = 0; j < n; j++)
    sum[j] = 0;
  for (int m = 0; m < most; m++)
    sum[m % n] += convert(keys[m % n], t_now + (m / per + 0.7) * b_conv);
  int slots_used = (most + per - 1) / per;
  if (B_ADCS > 1 && slots_used < over)
    slots_used = over;
#if defined(SA_CHAIN_PACK)
  // (A live key stays on the ADC that reads it in the scan)
  if (over > 1) {
    int on[2] = {0, 0};
    for (int j = 0; j < n; j++)
      on[keys[j] / COLS & 1]++;
    slots_used = over * (on[0] > on[1] ? on[0] : on[1]);
  }
#endif
  t_now += slots_used * b_conv + b_irq;
#if defined(B_ADDRESS)
  t_now = from + B_ADDRESS;
#endif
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
#if defined(SA_LIVE_EVEN)
  // (src/soul_at32.c sa_order_even)
  if (slots) {
    const int moves = every_ == 1 ? fast_slots : 0, n = COLS;
    const bool few = n < 7;
    const int times = (moves || slots > 2) && !few ? 2 : 1, own = col_of(slot_key[0][0]);
    if (few && !moves && (frames & 1))
      return;
    bool due = false;
    for (int j = 0; j < times; j++)
      due |= was_col == (slots == 1 ? own + (j + 1) * n / (times + 1)
                                    : (2 * j + 1) * n / (2 * times)) % n;
    if (!due)
      return;
    const bool slow = !moves || (moves < slots && ++held_wait % 3 == 0);
    const int from = slow ? moves : 0, of = slow ? slots - moves : moves;
    uint8_t *const at = slow ? &held_turn : &turn;
    for (int i = 0; i < of; i++) {
      const int s = from + (*at)++ % of;
      if (col_of(slot_key[s][0]) != was_col) {
        out_live = s;
        break;
      }
    }
    return;
  }
#endif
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
#if defined(SA_USB_LOCK)
  lock_pick();
  was_live = out_live >= 0;
#endif
  const int at = out_live >= 0 ? slot_key[out_live][0] % COLS : cur;
  // (The same address again: only the registers' time)
  // (or what is left of the row's settle after an early live reading)
  const double wait =
#if defined(SA_USB_LOCK)
      was_live && last_settle > 0 ? last_settle :
#endif
      at == last_at ? fmax(3, since_at + SETTLE - t_now)
      : out_live >= 0 ? live_settle : SETTLE;
  if (at != last_at)
    since_at = t_now;
  t_now += wait;
  last_at = at;
  if (out_live >= 0) {
    analog_live_t *r = &ring[head % 4];
    const int s = out_live;
    r->n = slot_n[s];
    for (int j = 0; j < r->n; j++) {
      uint32_t sum = 0;
      reading_err = live_err;
      for (int i = 0; i < 4; i++, t_now += live_conv)
        sum += convert(slot_key[s][j], t_now);
      r->key[j] = slot_key[s][j];
      r->raw16[j] = (uint16_t)(sum * 4);
    }
    reading_err = 0;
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
  if (rows_live && live_settle < SETTLE && slots) {
    int s = turn >= slots ? 0 : turn;
    for (int i = 0; i < slots; i++, s = (s + 1) % slots)
      if (slot_key[s][0] % COLS != at) {
        if (++since >= every_) {
          since = 0;
          out_live = s;
          turn = (uint8_t)(s + 1);
        }
        break;
      }
    return;
  }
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

// (sa_delay_test.c: a key that never stops, up and down)
static int busy_key = -1;
static void step_scan(void) {
  if (busy_key >= 0 && t_now > hand[busy_key].t0 + hand[busy_key].move)
    go(busy_key, hand[busy_key].to > 1 ? 0.3 : 3, 250);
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
  // ("Always reading" in the program: the key filter asks for it too)
  wl_cache[SOUL_SETTINGS_OFFSET + offsetof(soul_settings_t, live_off)] =
      !live_on && !getenv("REFUSED");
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

#if !defined(SA_LIVE_NO_MAIN) // (sa_shift_test.c has its own)
int main(int argc, char **argv) {
  const double secs = argc > 1 ? atof(argv[1]) : 60;
  const uint32_t seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 1;
  // ONLY=rest|hold|strokes|edge|shallow|touch|taps|warm, KIND=number of the settings, SHOW=1,
  // ON=0|1: without or with live readings only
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
      if (PART("shallow") && only) {
        // A finger that stops anywhere on the way, going down or coming back
        // up, and shakes a little (0.01 mm): what changes after that is noise
        int flips = 0;
        double held_s = 0;
        for (double end = t_now + secs * 1e6; t_now < end; held_s += 4 * 0.6) {
          const bool up = rn(2);
          const int first = (int)rn(4);
          for (int k = first; k < 68; k += 17) {
            hand[k].trem = 0.01, hand[k].ph = rf(0, 6.28);
            go(k, up ? 3 : rf(0.25, 2.2), 150);
          }
          run_ms(60);
          for (int k = first; up && k < 68; k += 17)
            go(k, rf(0.25, 2.2), rf(30, 300));
          if (up)
            run_ms(200);
          memset(changes, 0, sizeof(changes));
          run_ms(600);
          for (int k = first; k < 68; k += 17) {
            flips += changes[k];
            if (changes[k] && getenv("SHOW"))
              printf("  key %d at %.2f mm: %d changes, the last at %.1f ms\n", k,
                     hand[k].to, changes[k], changed_at[k] / 1000);
            hand[k].trem = 0;
            go(k, 0, 150);
          }
          run_ms(80);
        }
        printf("%-13s %s shallow: %.2f changes a minute held still\n", s->name,
               on ? "on " : "off", flips * 60 / held_s);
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
      if (!only || (!strchr("etw", only[0]) && strcmp(only, "shallow")))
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
#endif
