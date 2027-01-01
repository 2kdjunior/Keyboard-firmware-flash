/*
 * PC test: false presses, missed presses and delay of one keyboard's build.
 *
 * The keyboard's own config.h and the real key pipeline (src/matrix.c,
 * src/soul.c, src/soul_live.c, src/soul_events.c, src/eeconfig.c,
 * core/soul_core.c) on made-up sensors, read as the board reads them: one
 * column after the other, SCAN_US for all of them. Sensors have noise, a slow
 * drift, fingers that rest on them and light steps. The numbers are a model's,
 * not a keyboard's.
 *
 *   sh fw/tests/boards/run.sh KEYBOARD SCAN_US KEYS COLUMNS [-D...]
 */
#include "common.h"
#include "distance.h"
#include "eeconfig.h"
#include "hardware/hardware.h"
#include "matrix.h"
#include "soul.h"
#include "soul_events.h"
#include "soul_live.h"
#include "wear_leveling.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>

//--------------------------------------------------------------------+
// Stand-ins
//--------------------------------------------------------------------+

static uint64_t now_ns = 1000000000;
#define NOW_US ((uint32_t)(now_ns / 1000))

uint8_t wl_cache[WL_VIRTUAL_SIZE] __attribute__((aligned(8)));
bool wear_leveling_write(uint32_t addr, const void *buf, uint32_t len) {
  if (addr > WL_VIRTUAL_SIZE || len > WL_VIRTUAL_SIZE - addr)
    return false;
  memcpy(&wl_cache[addr], buf, len);
  return true;
}
bool wear_leveling_begin(uint32_t len) { return true; }
bool wear_leveling_commit(void) { return true; }
bool migration_try_migrate(void) { return false; }
uint32_t timer_read(void) { return NOW_US / 1000; }
uint32_t board_cycle_count(void) {
  return (uint32_t)(now_ns * (F_CPU / 1000000) / 1000);
}
void board_enter_bootloader(void) {}
void advanced_key_clear(void) {}
void hid_keycode_add(uint8_t keycode) {}
void hid_keycode_remove(uint8_t keycode) {}
void hid_send_reports(void) {}
void layout_release_all(void) {}
void layout_load_advanced_keys(void) {}
uint8_t layout_current_layer(void) { return 0; }
uint8_t layout_key_output(uint8_t key) { return 0; }
uint8_t layout_advanced_key_type(uint8_t layer, uint8_t key) { return 0; }
uint8_t layout_active_keycode(uint8_t key) { return 0; }
uint8_t layout_current_keycode(uint8_t key) { return 0; }
bool layout_keycode_held(uint8_t keycode) { return false; }
bool layout_select_profile(uint8_t profile) { return true; }
bool layout_key_changed;
void layout_column_task(void) {}

#if defined(SOUL_BOARD_BLOCK)
#include "soul_board.h"
const soul_board_t soul_board = {.num_keys = NUM_KEYS,
                                 .bootmagic_key = SOUL_BOARD_NONE};
bool soul_board_ok(void) { return false; }
#endif

//--------------------------------------------------------------------+
// The board: KEYS sensors in COLUMNS columns, each read once a scan
//--------------------------------------------------------------------+

#define PER_COL ((KEYS + COLUMNS - 1) / COLUMNS)

#if defined(SA_CHAIN)
#define adc sa_values // matrix.c reads the scan's own values
uint16_t sa_values[NUM_KEYS];
#else
static uint16_t adc[NUM_KEYS];
#endif
static uint32_t frames, seq[COLUMNS];
static uint32_t col_next;

static double depth[KEYS]; // finger, 0..1
static double rest_v[KEYS], travel_v[KEYS], noise_sd, drift, light;

static uint32_t prng = 1;
static uint32_t rnd(uint32_t n) {
  prng = prng * 1103515245u + 12345u;
  return (prng >> 8) % n;
}
static double gauss(void) {
  double s = 0;
  for (int i = 0; i < 12; i++)
    s += rnd(65536) / 65536.0;
  return s - 6;
}

// The field grows faster the nearer the magnet (as the real keys)
static double curve(double d) { return d * (0.55 + 0.45 * d); }

static void read_column(uint32_t c) {
  for (uint32_t k = c * PER_COL; k < (c + 1) * PER_COL && k < KEYS; k++) {
    double v = rest_v[k] + travel_v[k] * curve(depth[k]) + drift + light +
               noise_sd * gauss();
    int raw = (int)lround(v);
    raw = raw < 0 ? 0 : raw > 4095 ? 4095 : raw;
#if defined(MATRIX_INVERT_ADC_VALUES)
    raw = 4095 - raw;
#endif
    adc[k] = (uint16_t)raw;
  }
  seq[c]++;
}

void analog_init(void) {}
// matrix_init waits for readings: a whole scan each time it asks
static bool booting;
void analog_task(void) {
  if (!booting)
    return;
  now_ns += SCAN_US * 1000u;
  for (uint32_t c = 0; c < COLUMNS; c++)
    read_column(c);
  frames++;
}
uint16_t analog_read(uint8_t key) { return adc[key]; }
uint32_t analog_num_keys(void) { return KEYS; }
uint32_t analog_frame_count(void) { return frames; }
uint32_t analog_frame_cycles(void) { return SCAN_US * (F_CPU / 1000000); }
bool analog_stalled(void) { return false; }
uint32_t analog_fault_count(void) { return 0; }
uint32_t analog_num_columns(void) { return COLUMNS; }
uint32_t analog_column_keys(uint32_t c, uint8_t *keys) {
  uint32_t n = 0;
  for (uint32_t k = c * PER_COL; k < (c + 1) * PER_COL && k < KEYS; k++)
    keys[n++] = (uint8_t)k;
  return n;
}
uint32_t analog_column_seq(uint32_t c) { return seq[c]; }
#if defined(ANALOG_HAS_PACE)
void analog_column_worked(uint32_t column) { (void)column; }
#endif
#if defined(ANALOG_HAS_LIVE)
// (The live readings are off, and the firmware knows: only the scan. With
// them: keyboards/soul-at32/tests/sa_live_test.c)
void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  (void)keys, (void)n, (void)every;
}
bool analog_live_take(analog_live_t *out) {
  (void)out;
  return false;
}
#if defined(ANALOG_LIVE_FAST)
void analog_live_fast(uint32_t n) { (void)n; }
uint32_t analog_live_columns(void) { return 0; }
#endif
#endif
uint32_t analog_column_cycles(uint32_t c) { return board_cycle_count(); }
uint16_t analog_rest_hint(uint8_t key) { return 0; }
void analog_scan_state(uint8_t *out) { memset(out, 0, 8); }
#if defined(SOUL_AT32_UNIVERSAL)
// (The universal builds: no wiring block, the scan's own time is known)
#include "soul_at32.h"
uint32_t analog_scan_us(void) { return SCAN_US; }
const sa_block_t *sa_block(void) { return NULL; }
const sa_block_t *sa_block_written(void) { return NULL; }
uint8_t sa_key(uint8_t which) { return which; }
bool sa_command(const uint8_t *in, uint8_t *out, bool *handled) { return *handled = false; }
#endif

//--------------------------------------------------------------------+
// Fingers, and what the PC would see
//--------------------------------------------------------------------+

typedef struct {
  double target, per_us;    // depth it goes to, and how fast
  uint64_t start_ns;        // the press left the top (0 = none waiting)
  uint64_t touched_ns;      // a finger was there until then
  bool want;                // the finger holds it down
  bool seen;                // ... and the PC knows
} finger_t;
static finger_t f[KEYS];
static bool was[KEYS];
static struct {
  int phantom, meant, missed, dropped, extra, stuck;
  double lat;
  int lat_n;
} r;

static void fingers(uint32_t dt_ns) {
  for (int k = 0; k < KEYS; k++) {
    const double step = f[k].per_us * dt_ns / 1000;
    if (depth[k] < f[k].target) {
      depth[k] = fmin(f[k].target, depth[k] + step);
    } else if (depth[k] > f[k].target)
      depth[k] = fmax(f[k].target, depth[k] - step);
    if (depth[k] > 0 || f[k].target > 0)
      f[k].touched_ns = now_ns + 30000000;
  }
}

static void press(int k, double mm_s) {
  f[k].want = true;
  f[k].seen = false;
  f[k].start_ns = now_ns;
  f[k].target = 1;
  f[k].per_us = mm_s / 3.4 / 1e6;
  r.meant++;
}
static void let_go(int k, double mm_s) {
  if (!f[k].seen)
    r.missed++;
  f[k].want = false;
  f[k].target = 0;
  f[k].per_us = mm_s / 3.4 / 1e6;
}

static void watch(void) {
  for (int k = 0; k < KEYS; k++) {
    const bool down = key_matrix[k].is_pressed;
    if (down && !was[k]) {
      if (now_ns > f[k].touched_ns || (!f[k].want && f[k].target < 0.1)) {
        r.phantom++;
        if (getenv("BOARDS_DEBUG") && r.phantom < 12)
          printf("  %u ms key %d dist %u adc %u rest %u bottom %u intent %d, "
                 "depth %.3f\n", NOW_US / 1000, k, key_matrix[k].distance,
                 key_matrix[k].adc_filtered, key_matrix[k].adc_rest_value,
                 key_matrix[k].adc_bottom_out_value, intent_state[k].by_intent,
                 depth[k]);
      } else if (f[k].want && !f[k].seen) {
        f[k].seen = true;
        r.lat += (now_ns - f[k].start_ns) / 1000.0, r.lat_n++;
      } else
        r.extra++;
    }
    if (!down && was[k] && f[k].want && depth[k] >= 1)
      r.dropped++;
    if (down && !f[k].want && depth[k] == 0 && now_ns > f[k].touched_ns)
      r.stuck++;
    was[k] = down;
  }
}

// One column's time
static void step(void) {
  const uint32_t dt = SCAN_US * 1000u / COLUMNS;
  now_ns += dt;
  fingers(dt);
  read_column(col_next);
  if (++col_next == COLUMNS) {
    col_next = 0;
    frames++;
  }
#if !defined(ANALOG_HAS_COLUMN_SEQ)
  if (col_next)
    return;
#endif
  matrix_scan();
  watch();
}

static void run_for(uint32_t ms) {
  const uint64_t end = now_ns + ms * 1000000ull;
  while (now_ns < end)
    step();
}

//--------------------------------------------------------------------+
// Settings and cases
//--------------------------------------------------------------------+

typedef struct {
  const char *name;
  uint8_t point, rt_down, rt_up;
  bool continuous;
  uint8_t it_speed, it_point;
} set_t;
static const set_t sets[] = {
    {"defaults", 116, 11, 11, false, 6, 8},
    // The owner's: 0.2 mm point, Rapid Trigger 0.1 mm, Continuous
    {"light and fast", 13, 7, 7, true, 6, 8},
};

static void apply(const set_t *s) {
  eeconfig_t *e = (eeconfig_t *)wl_cache;
  soul_settings_t *ss = (soul_settings_t *)&wl_cache[SOUL_SETTINGS_OFFSET];
#if defined(ANALOG_HAS_LIVE)
  ss->live_off = 1;
#endif
  for (int p = 0; p < NUM_PROFILES; p++)
    for (int k = 0; k < NUM_KEYS; k++) {
      actuation_t *a = &e->profiles[p].actuation_map[k];
      a->actuation_point = s->point;
      a->rt_down = s->rt_down;
      a->rt_up = s->rt_up;
      a->continuous = s->continuous;
      ss->keys[p][k].it_speed = s->it_speed;
      ss->keys[p][k].it_point = s->it_point;
      ss->keys[p][k].it_lift = s->rt_up;
    }
  soul_init();
}

int main(int argc, char **argv) {
  int bad = 0;
  const int secs = argc > 1 ? atoi(argv[1]) : 40;
  for (unsigned s = 0; s < sizeof(sets) / sizeof(sets[0]); s++)
    for (int n = 0; n < 2; n++) {
      noise_sd = n ? NOISE * 1.7 : NOISE;
      prng = 7 + s;
      memset(&r, 0, sizeof(r));
      memset(f, 0, sizeof(f));
      memset(depth, 0, sizeof(depth));
      memset(was, 0, sizeof(was));
      drift = light = 0;
      for (int k = 0; k < KEYS; k++) {
        rest_v[k] = 1500 + rnd(200);
        travel_v[k] = TRAVEL * (0.9 + rnd(200) / 1000.0);
      }
      memset(wl_cache, 0xFF, sizeof(wl_cache));
      eeconfig_init();
      soul_init();
      eeconfig_calibration_t cal = {1500, (uint16_t)TRAVEL};
      memcpy(&((eeconfig_t *)wl_cache)->calibration, &cal, sizeof(cal));
      apply(&sets[s]);
      booting = true;
      matrix_init();
      booting = false;
      for (int k = 0; k < KEYS; k++)
        was[k] = key_matrix[k].is_pressed;
      // Each key once to its bottom (it learns its travel)
      for (int k = 0; k < KEYS; k++)
        f[k].want = true, f[k].seen = true, f[k].target = 1,
        f[k].per_us = 80 / 3.4 / 1e6;
      run_for(120);
      for (int k = 0; k < KEYS; k++)
        f[k].want = false, f[k].target = 0;
      run_for(400);
      memset(&r, 0, sizeof(r));
      // Hands off, slow drift
      for (int i = 0; i < secs * 5; i++) {
        drift += (rnd(3) - 1.0) * 0.3;
        run_for(100);
      }
      const int idle = r.phantom;
      // Playing: 6 keys at random, 4 others under a resting finger (1 %)
      for (int k = 20; k < 24; k++)
        f[k].target = 0.01, f[k].per_us = 5 / 3.4 / 1e6;
      static const int play[6] = {3, 9, 16, 30, 44, KEYS - 1};
      static const double mm_s[3] = {80, 150, 250};
      for (int i = 0; i < secs * 12; i++) {
        const int k = play[rnd(6)];
        const double v = mm_s[rnd(3)];
        if (!f[k].want)
          press(k, v);
        else
          let_go(k, v);
        run_for(45 + rnd(80));
      }
      for (int i = 0; i < 6; i++)
        if (f[play[i]].want)
          let_go(play[i], 80);
      run_for(200);
      printf("%-15s noise %4.1f: %d false at rest, %d false playing, %d "
             "presses, %d missed, %d dropped, %d extra, %d stuck, pressed %.0f us "
             "after the finger moves\n",
             sets[s].name, noise_sd, idle, r.phantom - idle, r.meant, r.missed,
             r.dropped, r.extra, r.stuck, r.lat / (r.lat_n ? r.lat_n : 1));
      // The rougher noise is only shown: no filter has to stand it
      if (!n)
        bad += r.phantom + r.missed + r.dropped + r.extra + r.stuck;
    }
  return bad != 0;
}
