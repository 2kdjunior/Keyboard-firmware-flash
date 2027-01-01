/*
 * PC test: phantom key holds on the Attack Shark X68 HE (Soul AT32).
 *
 * The pretend X68 (fw/tests/finder/fake.c "ryrows": five row power switches,
 * 15 shared column inputs, sensors ~2400 at rest and lower pressed) with the
 * real board's imperfections turned on one by one (fake_real_t): the ADC
 * keeping part of the last conversion, rows that rise and fall with a tail,
 * sensor noise, the LED current pulling every sensor down. Soul AT32's own
 * scan (src/soul_at32.c, src/soul_wiring.c) reads it, and the real key
 * pipeline works on it: src/matrix.c (filter, calibration, rest tracking,
 * Rapid Trigger, hold guard), src/soul.c and core/soul_core.c (Intent
 * Trigger, Lowest point mode, Key Print, neighbour shadow, noise), with the
 * settings in src/eeconfig.c. Only the layout, HID and the settings flash
 * are stand-ins (below).
 *
 * A "phantom" is a key that goes down while nobody touches it.
 *
 *   sh fw/keyboards/soul-at32/tests/sa_holds_run.sh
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

#include "sa_universal_board.h"
#include "soul_wiring.h"

#include <stdio.h>
#include <stdlib.h>

void sa_test_reload(void);

//--------------------------------------------------------------------+
// Stand-ins for what the key pipeline calls outside matrix / soul / eeconfig
//--------------------------------------------------------------------+

uint8_t wl_cache[WL_VIRTUAL_SIZE];
bool wear_leveling_write(uint32_t addr, const void *buf, uint32_t len) {
  if (addr > WL_VIRTUAL_SIZE || len > WL_VIRTUAL_SIZE - addr)
    return false;
  memcpy(&wl_cache[addr], buf, len);
  return true;
}
bool wear_leveling_begin(uint32_t len) {
  (void)len;
  return true;
}
bool wear_leveling_commit(void) { return true; }
bool migration_try_migrate(void) { return false; }
uint32_t timer_read(void) { return now_us / 1000; }
uint32_t board_cycle_count(void) { return now_us * (F_CPU / 1000000); }
static int bootloader_calls;
void board_enter_bootloader(void) { bootloader_calls++; }
void advanced_key_clear(void) {}
void hid_keycode_add(uint8_t keycode) { (void)keycode; }
void hid_keycode_remove(uint8_t keycode) { (void)keycode; }
void hid_send_reports(void) {}
void layout_release_all(void) {}
void layout_load_advanced_keys(void) {}
uint8_t layout_current_layer(void) { return 0; }
uint8_t layout_key_output(uint8_t key) {
  (void)key;
  return 0;
}
uint8_t layout_advanced_key_type(uint8_t layer, uint8_t key) {
  (void)layer;
  (void)key;
  return 0;
}
uint8_t layout_active_keycode(uint8_t key) {
  (void)key;
  return 0;
}
uint8_t layout_current_keycode(uint8_t key) {
  (void)key;
  return 0;
}
bool layout_keycode_held(uint8_t keycode) {
  (void)keycode;
  return false;
}
bool layout_select_profile(uint8_t profile) {
  (void)profile;
  return true;
}

//--------------------------------------------------------------------+
// Checks
//--------------------------------------------------------------------+

static int failures, checks;
#define CHECK(cond, ...)                                                       \
  do {                                                                         \
    checks++;                                                                  \
    if (!(cond)) {                                                             \
      failures++;                                                              \
      printf("  FAIL %s:%d: ", __FILE__, __LINE__);                            \
      printf(__VA_ARGS__);                                                     \
      printf("\n");                                                            \
    }                                                                          \
  } while (0)

//--------------------------------------------------------------------+
// The X68 as the finder saves it
//--------------------------------------------------------------------+

#define PIN(port, n) ((uint8_t)((port) * 16 + (n)))
// ryrows' keys: row 0 (PC6) 0..14, row 1 (PC7) 15..29, row 2 (PC8) 30..44,
// row 3 (PC9) 45..58, the bottom row (PA8) 59..67
#define NKEYS 68
#define K_ESC 0
#define K_Q 16
#define K_W 17
#define K_E 18
#define K_CAPS 30
#define K_A 31
#define K_S 32
#define K_D 33
#define K_F 34
#define K_SHIFT 45
#define K_SPACE 63

static const uint8_t rr_ch_list[15] = {0, 1, 2, 3, 4, 5, 6, 7, 8,
                                       10, 11, 12, 13, 14, 15};

// The key at each site: row r's sensors on column c (as fake.c numbers
// them), the stage's states in pin order PA8, PC6, PC7, PC8, PC9
static int site_of_key[NKEYS];
static void key_sites(void) {
  int k = 0;
  for (int r = 0; r < 5; r++)
    for (int c = 0; c < 15; c++) {
      const uint8_t ch = rr_ch_list[c];
      const bool has = r < 3 || (r == 3 && ch != 13) ||
                       (r == 4 && (ch == 2 || (ch >= 6 && ch <= 8) ||
                                   (ch >= 10 && ch <= 12) || ch >= 14));
      if (!has)
        continue;
      const int state = r == 4 ? 0 : r + 1;
      site_of_key[k++] = state * 15 + c;
    }
}

// Write the SOULWIRE and wiring blocks the finder would write; rows settle
// `settle10` x 10 us
static void write_blocks(uint8_t settle10) {
  static sw_wiring_t w;
  memset(&w, 0, sizeof(w));
  memset(w.stage, SW_NONE, sizeof(w.stage));
  memset(w.hold_pin, SW_NONE, sizeof(w.hold_pin));
  w.nstages = 1;
  w.value_mode = SW_VALUE_INVERT;
  w.nkeys = NKEYS;
  w.travel = 700;
  sw_stage_t *s = &w.stage[0];
  memset(s, 0, sizeof(*s));
  s->kind = SW_STAGE_ONE_HOT;
  s->flags = SW_SF_POWER;
  s->states = s->npins = 5;
  s->settle_us = settle10;
  s->clock = s->data = s->reset = s->latch = SW_NONE;
  const uint8_t rows[5] = {PIN(0, 8), PIN(2, 6), PIN(2, 7), PIN(2, 8),
                           PIN(2, 9)};
  memcpy(s->pins, rows, 5);
  memset(&w.src, 0, sizeof(w.src));
  w.src.kind = SW_SRC_ADC;
  w.src.ninputs = 15;
  w.src.ref_ch = SW_NONE;
  memset(w.src.spi, SW_NONE, sizeof(w.src.spi));
  w.src.spi_cs = SW_NONE;
  memcpy(w.src.ch, rr_ch_list, 15);
  for (int k = 0; k < NKEYS; k++) {
    w.key_site[k] = (uint16_t)site_of_key[k];
    w.key_rest[k] = (uint16_t)fake_ryrows_rest(k);
  }
  snprintf(w.name, sizeof(w.name), "ryrows");
  sw_seal(&w);
  memset(ub_wire_page, 0xFF, sizeof(ub_wire_page));
  memcpy(ub_wire_page, &w, sizeof(w));

  static sa_block_t b;
  memset(&b, 0, sizeof(b));
  memcpy(b.magic, SA_MAGIC, 8);
  b.size = sizeof(b);
  b.version = SA_VERSION;
  b.num_keys = NKEYS;
  b.usb_port = SA_USB_HS;
  b.esc_key = K_ESC;
  b.caps_key = K_CAPS;
  b.key_a = K_A;
  b.key_d = K_D;
  b.key_w = K_W;
  b.key_s = K_S;
  b.travel = 700;
  memset(&b.scan, SA_NONE, sizeof(b.scan));
  b.scan.flags = SA_FLAG_WIRE;
  for (int k = 0; k < SA_MAX_KEYS; k++)
    b.key_site[k] = k < NKEYS ? (uint16_t)site_of_key[k] : SA_SITE_NONE;
  for (int k = 0; k < NKEYS; k++) {
    b.keymap[0][k] = 4; // any key code
    b.key_pos[k][0] = (uint8_t)((k % 15) * 4);
    b.key_pos[k][1] = 4;
    b.key_pos[k][2] = (uint8_t)(k / 15);
  }
  snprintf(b.name, sizeof(b.name), "Attack Shark X68 HE");
  b.check = sa_fnv1a(&b, offsetof(sa_block_t, check));
  memset(ub_page, 0xFF, sizeof(ub_page));
  memcpy(ub_page, &b, sizeof(b));
}

//--------------------------------------------------------------------+
// Settings
//--------------------------------------------------------------------+

static eeconfig_t *ee(void) { return (eeconfig_t *)wl_cache; }
static soul_settings_t *ss(void) {
  return (soul_settings_t *)&wl_cache[SOUL_SETTINGS_OFFSET];
}

typedef struct {
  const char *name;
  uint8_t actuation, rt_down, rt_up;
  bool continuous;
  uint8_t flags; // SOUL_KEY_*
  uint8_t it_speed, it_point, top_dz;
  bool lowest; // Lowest point mode in the profile
} settings_t;

// Soul AT32's own defaults (keyboard config.h, eeconfig.c)
static const settings_t set_default = {"defaults", 116, 11, 11, false,
                                       SOUL_KEY_INTENT | SOUL_KEY_PRINT,
                                       6, 8, 0, false};
// What Auto optimise / Key Print writes for a keen player on the MAD68:
// actuation just over the (MAD68's) rest wobble, Rapid Trigger 4 units
// (0.06 mm) both ways, Intent Trigger at 0.1 mm and 3 units/ms
static const settings_t set_owner = {"owner (RT 0.06 mm)", 12, 4, 4, true,
                                     SOUL_KEY_INTENT | SOUL_KEY_PRINT,
                                     3, 6, 0, false};
// ... and Lowest point mode on in the profile
static const settings_t set_owner_lp = {"owner + Lowest point", 12, 4, 4,
                                        true, SOUL_KEY_INTENT | SOUL_KEY_PRINT,
                                        3, 6, 0, true};

static void apply(const settings_t *s) {
  for (int p = 0; p < NUM_PROFILES; p++) {
    for (int k = 0; k < NUM_KEYS; k++) {
      actuation_t *a = &ee()->profiles[p].actuation_map[k];
      a->actuation_point = s->actuation;
      a->rt_down = s->rt_down;
      a->rt_up = s->rt_up;
      a->continuous = s->continuous;
      soul_key_t *sk = &ss()->keys[p][k];
      sk->flags = s->flags;
      sk->it_speed = s->it_speed;
      sk->it_point = s->it_point;
      sk->top_dz = s->top_dz;
      sk->bottom_dz = 0;
      sk->it_lift = s->rt_up ? s->rt_up : 8;
    }
    ss()->lowest[p] = s->lowest ? 1 : 0;
  }
}

//--------------------------------------------------------------------+
// The board, the scan and the pipeline
//--------------------------------------------------------------------+

// The lights: LED current pulls every sensor down by led_counts x level
// (0..1000 per mille), a rainbow drifts it slowly (period led_period_ms)
static int led_counts, led_period_ms = 1500;
static uint32_t led_on_at_ms = 0; // lights come on (from off) at this time

static void led_update(void) {
  if (!led_counts) {
    fake_real.led = 0;
    return;
  }
  const uint32_t ms = now_us / 1000;
  if (ms < led_on_at_ms) {
    fake_real.led = 0;
    return;
  }
  // A triangle 50 %..100 % (the rainbow's colours mix, the current moves)
  const uint32_t ph = ms % (uint32_t)led_period_ms;
  const int half = led_period_ms / 2;
  const int tri = (int)(ph < (uint32_t)half ? ph : (uint32_t)led_period_ms - ph);
  fake_real.led = led_counts / 2 + led_counts * tri / (2 * half);
}

// One main loop pass: the scan, then the keys
static void tick(void) {
  led_update();
  analog_task();
  matrix_scan();
}

// Power-up as on the keyboard: settings, the scan, calibration
static void boot(const settings_t *s, uint8_t settle10) {
  ub_new(&board_ryrows);
  key_sites();
  write_blocks(settle10);
  memset(wl_cache, 0xFF, sizeof(wl_cache));
  eeconfig_init();
  soul_init();
  // What a commit leaves (sa_hw_after_commit): defaults, the finder's travel
  eeconfig_reset();
  const eeconfig_calibration_t cal = {4095, 700};
  memcpy(&ee()->calibration, &cal, sizeof(cal));
  soul_reset();
  soul_init();
  apply(s);
  sa_test_reload();
  CHECK(sa_block_state() == 1, "block running (%u)", sa_block_state());
  led_update();
  matrix_init();
  bootloader_calls = 0;
}


//--------------------------------------------------------------------+
// Fingers and what the PC would see
//--------------------------------------------------------------------+

// Each key's target travel (0..100 %) and how fast the finger moves there
// (% per ms); keys nobody touches stay at 0
static int target[NKEYS];
static int speed_pct_ms[NKEYS];
// A finger was on the key until then (ms): not a phantom
static uint32_t touched_until_ms[NKEYS];

typedef struct {
  int phantoms;     // a key went down with no finger on it
  int holds;        // ... and stayed down 150 ms or more
  uint32_t longest; // ms
  int worst_key;
  int key_phantoms[NKEYS];
  int meant;        // presses (to full travel) the fingers made
  int missed;       // ... that never reached the PC
  int dropped;      // a key let go while its finger held it down
  int extra;        // presses the PC saw beyond those meant (chatter)
  uint32_t lat_sum_us; // finger leaves the top -> pressed, summed
  int lat_n;
} result_t;

static uint32_t down_since_us[NKEYS];
static bool phantom_now[NKEYS];
static bool was_down[NKEYS];
static uint32_t press_start_us[NKEYS]; // 0 = no press under way
static bool press_seen[NKEYS];

static void fingers_step(uint32_t dt_us, result_t *r) {
  const uint32_t ms = now_us / 1000;
  for (int k = 0; k < NKEYS; k++) {
    const int step = (int)((uint32_t)speed_pct_ms[k] * dt_us / 1000) + 1;
    const int before = press[k];
    if (press[k] < target[k])
      press[k] = press[k] + step > target[k] ? target[k] : press[k] + step;
    else if (press[k] > target[k])
      press[k] = press[k] - step < target[k] ? target[k] : press[k] - step;
    if (before == 0 && press[k] > 0 && target[k] == 100) {
      // A press starts
      if (press_start_us[k] && !press_seen[k])
        r->missed++;
      r->meant++;
      press_start_us[k] = now_us;
      press_seen[k] = false;
    }
    if (press[k] || target[k])
      touched_until_ms[k] = ms + 100;
  }
}

static void watch(result_t *r) {
  const uint32_t ms = now_us / 1000;
  for (int k = 0; k < NKEYS; k++) {
    const bool down = key_matrix[k].is_pressed;
    const bool untouched = press[k] == 0 && ms > touched_until_ms[k];
    if (down && !was_down[k]) {
      if (untouched) {
        phantom_now[k] = true;
        r->phantoms++;
        r->key_phantoms[k]++;
        if (getenv("HOLDS_DEBUG"))
          printf("    t=%u ms phantom #%d rest %u filtered %u distance %u\n",
                 ms, k, key_matrix[k].adc_rest_value,
                 key_matrix[k].adc_filtered, key_matrix[k].distance);
      } else if (press_start_us[k] && !press_seen[k]) {
        press_seen[k] = true;
        r->lat_sum_us += now_us - press_start_us[k];
        r->lat_n++;
      } else {
        r->extra++;
      }
      down_since_us[k] = now_us;
    }
    if (!down && was_down[k]) {
      if (target[k] == 100 && press[k] == 100)
        r->dropped++;
      if (phantom_now[k]) {
        const uint32_t held = (now_us - down_since_us[k]) / 1000;
        r->holds += held >= 150;
        if (held > r->longest) {
          r->longest = held;
          r->worst_key = k;
        }
      }
      phantom_now[k] = false;
    }
    was_down[k] = down;
  }
}

static void watch_end(result_t *r) {
  for (int k = 0; k < NKEYS; k++) {
    if (phantom_now[k]) {
      const uint32_t held = (now_us - down_since_us[k]) / 1000;
      r->holds += held >= 150;
      if (held > r->longest) {
        r->longest = held;
        r->worst_key = k;
      }
    }
    if (press_start_us[k] && !press_seen[k])
      r->missed++;
  }
}

static void watch_start(result_t *r) {
  memset(r, 0, sizeof(*r));
  memset(phantom_now, 0, sizeof(phantom_now));
  memset(press_start_us, 0, sizeof(press_start_us));
  memset(press_seen, 0, sizeof(press_seen));
  for (int k = 0; k < NKEYS; k++)
    was_down[k] = key_matrix[k].is_pressed;
}

static void step(result_t *r) {
  const uint32_t t0 = now_us;
  tick();
  fingers_step(now_us - t0, r);
  watch(r);
}

static uint32_t prng;
static uint32_t rnd(uint32_t n) {
  prng = prng * 1103515245u + 12345u;
  return (prng >> 8) % n;
}

// Fingers resting on keys (a little travel, never a press) while playing
static int resting[8], nresting, rest_pct;

// Play for `ms`: W held most of the time, A / D strafing, S now and then,
// Space taps. Presses go down in ~5-8 ms and come up as fast. Everything
// else is never touched. Then hands off for 400 ms.
static void play(uint32_t ms, result_t *r) {
  watch_start(r);
  prng = 12345;
  const uint32_t end = now_us / 1000 + ms;
  uint32_t next_move = 0;
  static const int keys[5] = {K_W, K_A, K_S, K_D, K_SPACE};
  for (int i = 0; i < nresting; i++) {
    target[resting[i]] = rest_pct;
    speed_pct_ms[resting[i]] = 1;
  }
  while (now_us / 1000 < end) {
    const uint32_t t = now_us / 1000;
    if (t >= next_move) {
      next_move = t + 80 + rnd(600);
      const int k = keys[rnd(5)];
      target[k] = target[k] == 100 ? 0 : 100;
      speed_pct_ms[k] = 12 + (int)rnd(10);
      if (k == K_SPACE && target[k])
        next_move = t + 60; // a tap
      // A and D: one at a time (strafing)
      if (k == K_A && target[k])
        target[K_D] = 0;
      if (k == K_D && target[k])
        target[K_A] = 0;
    }
    step(r);
  }
  for (int k = 0; k < NKEYS; k++)
    target[k] = 0;
  const uint32_t settle_end = now_us / 1000 + 400;
  while (now_us / 1000 < settle_end)
    step(r);
  watch_end(r);
}

// Hands off for `ms`
static void idle(uint32_t ms, result_t *r) {
  watch_start(r);
  const uint32_t end = now_us / 1000 + ms;
  while (now_us / 1000 < end)
    step(r);
  watch_end(r);
}

static void report(const char *what, const result_t *r) {
  printf("    %-6s %4d phantoms %3d held %5u ms", what, r->phantoms, r->holds,
         r->longest);
  if (r->phantoms)
    printf(" (#%d)", r->worst_key);
  if (r->meant)
    printf(", %d presses: %d missed, %d dropped, %d extra, %.2f ms", r->meant,
           r->missed, r->dropped, r->extra,
           r->lat_n ? r->lat_sum_us / 1000.0 / r->lat_n : 0.0);
  printf("\n");
}

//--------------------------------------------------------------------+
// Cases
//--------------------------------------------------------------------+

typedef struct {
  const char *name;
  fake_real_t real;
  int led;          // counts at full LED current (lit builds only)
  uint32_t led_on;  // the lights come on (ms after power-up)
  uint8_t settle10; // rows settle x 10 us as saved
  int nrest;        // fingers resting on A S D F J K L ; at 4 %
} case_t;

static void run_case(const case_t *c, const settings_t *s, result_t *ri,
                     result_t *rp) {
  memset(&fake_real, 0, sizeof(fake_real));
  memset(target, 0, sizeof(target));
  memset(touched_until_ms, 0, sizeof(touched_until_ms));
  fake_real = c->real;
  led_counts = c->led;
  led_on_at_ms = c->led_on;
  static const int home[8] = {K_A, K_S, K_D, K_F, 37, 38, 39, 40};
  nresting = c->nrest;
  memcpy(resting, home, sizeof(home));
  rest_pct = 4;
  boot(s, c->settle10);
  idle(3000, ri);
  play(20000, rp);
}

#if defined(MATRIX_COMMON_MODE)
#define LIT 1
#else
#define LIT 0
#endif

static const settings_t *const sets[] = {&set_default, &set_owner,
                                         &set_owner_lp};

static const case_t cases[] = {
    {"ideal board", {0}, 0, 0, 20, 0},
    {"noise sd 6", {.noise_sd = 6}, 0, 0, 20, 0},
    {"noise sd 12", {.noise_sd = 12}, 0, 0, 20, 0},
    {"ADC carry 20 %", {.carry_pct = 20}, 0, 0, 20, 0},
    {"ADC carry 10 %, noise 4", {.carry_pct = 10, .noise_sd = 4}, 0, 0, 20, 0},
    {"rows: tail 40 us, 200 us a row", {.tail_us = 40}, 0, 0, 20, 0},
    // Short enough to pass the program's timing check at 50 us a row (rest
    // readings within 2 %), long enough to carry a held key into the row
    {"rows: tail 12 us, saved 50 us a row", {.tail_us = 12}, 0, 0, 5, 0},
    {"sensors rest +-90 apart", {.spread = 150, .noise_sd = 3}, 0, 0, 20, 0},
    {"travel 400, noise 6", {.travel = 400, .noise_sd = 6}, 0, 0, 20, 0},
    {"fingers resting on 8 keys, noise 4", {.noise_sd = 4}, 0, 0, 20, 8},
    {"LEDs 30..60 counts from power-up", {.noise_sd = 3}, 60, 0, 20, 0},
    {"LEDs off at start, 60 counts at 1.5 s", {.noise_sd = 3}, 60, 1500, 20, 0},
    {"all: carry 20, tail 40, noise 8, LEDs 40",
     {.carry_pct = 20, .tail_us = 40, .noise_sd = 8}, 40, 0, 20, 4},
};

// A key held while the keyboard starts: pressed while held, let go when
// the finger lets go, no other key down
static void test_held_at_plug_in(const settings_t *s) {
  memset(&fake_real, 0, sizeof(fake_real));
  fake_real.noise_sd = 3;
  fake_real.spread = 150;
  led_counts = 0;
  memset(target, 0, sizeof(target));
  ub_new(&board_ryrows);
  press[K_D] = 100;
  // boot() starts from ub_new: hold D through it
  key_sites();
  write_blocks(20);
  memset(wl_cache, 0xFF, sizeof(wl_cache));
  eeconfig_init();
  soul_init();
  eeconfig_reset();
  const eeconfig_calibration_t cal = {4095, 700};
  memcpy(&ee()->calibration, &cal, sizeof(cal));
  soul_reset();
  soul_init();
  apply(s);
  sa_test_reload();
  press[K_D] = 100;
  matrix_init();
  int others = 0;
  bool d_down = false;
  for (int i = 0; i < 500; i++) {
    tick();
    d_down |= key_matrix[K_D].is_pressed;
    for (int k = 0; k < NKEYS; k++)
      others += k != K_D && key_matrix[k].is_pressed;
  }
  CHECK(d_down, "%s: D held at plug-in reads pressed", s->name);
  press[K_D] = 0;
  for (int i = 0; i < 300; i++)
    tick();
  CHECK(!key_matrix[K_D].is_pressed, "%s: D let go", s->name);
  for (int i = 0; i < 4000; i++) {
    tick();
    for (int k = 0; k < NKEYS; k++)
      others += key_matrix[k].is_pressed;
  }
  CHECK(others == 0, "%s: %d key-scans down that nobody pressed", s->name,
        others);
}

// Ten keys held down together for 2 s (a hand on the board): all stay down
// (the common-mode correction counts only keys at rest)
static void test_ten_held(const settings_t *s) {
  memset(&fake_real, 0, sizeof(fake_real));
  fake_real.noise_sd = 4;
  led_counts = LIT ? 40 : 0;
  led_on_at_ms = 0;
  memset(target, 0, sizeof(target));
  boot(s, 20);
  static const int ten[10] = {K_Q, K_W, K_E, K_A, K_S, K_D, K_F, 45, 46, 47};
  for (int i = 0; i < 10; i++)
    press[ten[i]] = 100;
  for (int i = 0; i < 100; i++)
    tick();
  int up = 0;
  for (int i = 0; i < 1800; i++) {
    tick();
    for (int j = 0; j < 10; j++)
      up += !key_matrix[ten[j]].is_pressed;
  }
  CHECK(up == 0, "%s: ten keys held: %d key-scans let go", s->name, up);
}

// Filter lag (round 3, SYNTHESIS-FIXES #1): W pressed from rest at a steady
// `pct_ms` % of travel per ms on the ideal board. Returns the scans from the
// unfiltered reading reaching the actuation point to the key going down
// (-1: never down); *at_pct is where the finger was when it went down.
static int ramp_lag(const settings_t *s, int pct_ms, int *at_pct) {
  memset(&fake_real, 0, sizeof(fake_real));
  memset(target, 0, sizeof(target));
  led_counts = 0;
  boot(s, 20);
  for (int i = 0; i < 300; i++)
    tick();
  const uint32_t t0 = now_us;
  int scans = 0, cross = -1, p = 0;
  while (!key_matrix[K_W].is_pressed && scans < 3000) {
    p = (int)((now_us - t0) * (uint32_t)pct_ms / 1000);
    press[K_W] = p > 100 ? 100 : p;
    tick();
    scans++;
    const uint8_t raw = adc_to_distance(analog_read(K_W),
                                        key_matrix[K_W].adc_rest_value,
                                        key_matrix[K_W].adc_bottom_out_value, distance_curve(0));
    if (cross < 0 && raw >= s->actuation)
      cross = scans;
  }
  *at_pct = press[K_W];
  if (getenv("HOLDS_DEBUG"))
    printf("    (%s %d %%/ms: by_intent %d, distance %u, scan %d)\n", s->name,
           pct_ms, intent_state[K_W].by_intent, key_matrix[K_W].distance,
           scans);
  press[K_W] = 0;
  for (int i = 0; i < 300; i++)
    tick();
  if (!key_matrix[K_W].is_pressed && scans >= 3000)
    return -1;
  return cross < 0 ? 0 : scans - cross;
}

// With 1/16 per scan (before round 3) a deep press went down 5 to 11 scans
// after the reading got there, and Intent Trigger at 1 %/ms missed (fired
// on the firm path at about a third of the travel). Alpha 1/8 with the fast
// path at 64 counts (keyboards/soul-at32/config.h): 0 to 2 scans.
static void test_ramp_lag(void) {
  static const settings_t plain = {"plain 116", 116, 0, 0, false, 0,
                                   6, 8, 0, false};
  static const settings_t plain12 = {"plain 12", 12, 0, 0, false, 0,
                                     6, 8, 0, false};
  static const settings_t rt = {"RT 11/11", 116, 11, 11, false, 0,
                                6, 8, 0, false};
  static const settings_t *const ss_[3] = {&plain, &plain12, &rt};
  static const int speeds[3] = {2, 8, 20};
  printf("  ramp lag (scans after the reading reaches the point):\n");
  for (int i = 0; i < 3; i++) {
    printf("    %-10s", ss_[i]->name);
    for (int j = 0; j < 3; j++) {
      int at;
      const int lag = ramp_lag(ss_[i], speeds[j], &at);
      printf("  %2d%%/ms: %+d", speeds[j], lag);
      CHECK(lag >= 0 && lag <= 3, "%s at %d %%/ms: down %d scans late",
            ss_[i]->name, speeds[j], lag);
    }
    printf("\n");
  }
  // Intent Trigger with the defaults: a slow-ish press. 1/16: down at 32 %
  // and 16 % of the travel. Now 2 %/ms fires early in both builds; 1 %/ms
  // is right at the default speed (the generic build fires early at about
  // 9 %, the lit one takes the firm point, no longer late: about 25 %)
  static const int ispeeds[2] = {1, 2}, imax[2] = {26, 12};
  for (int j = 0; j < 2; j++) {
    int at;
    ramp_lag(&set_default, ispeeds[j], &at);
    printf("    intent defaults %d %%/ms: down at %d %% of travel\n",
           ispeeds[j], at);
    CHECK(at <= imax[j], "intent at %d %%/ms: down at %d %% of travel",
          ispeeds[j], at);
  }
}

// Settings from 2.08 / 2.09 (version 4) already hold learned speed steps:
// the update to version 5 keeps them (it took them for limits: steps 0-4
// became 0, 5-8 became 1-4); from version 3 (2.07, speed limits) it turns
// limits into steps (round 3, SYNTHESIS-FIXES #6)
static void test_migrate_learned(void) {
  for (int from = 3; from <= 4; from++) {
    memset(&fake_real, 0, sizeof(fake_real));
    led_counts = 0;
    boot(&set_default, 20);
    for (int i = 0; i < NUM_KEYS; i++) {
      ss()->learned[i].speed =
          (uint8_t)(from == 4 ? i % LP_SPEED_STEPS : 4 + i % 9);
      ss()->learned[i].firm = 40;
      ss()->learned[i].rest = 3;
    }
    ss()->version = (uint16_t)from;
    ss()->size = (uint16_t)(from == 4 ? offsetof(soul_settings_t, learn)
                                      : offsetof(soul_settings_t, shadow));
    soul_init();
    CHECK(ss()->version == SOUL_SETTINGS_VERSION, "v%d updated (version %u)",
          from, ss()->version);
    int wrong = 0;
    for (int i = 0; i < NUM_KEYS; i++) {
      const uint8_t want = from == 4 ? (uint8_t)(i % LP_SPEED_STEPS)
                                     : lp_step_from_limit((uint8_t)(4 + i % 9));
      wrong += ss()->learned[i].speed != want;
    }
    CHECK(wrong == 0, "v%d update: %d learned speeds changed wrongly", from,
          wrong);
  }
}

// The misclick command (0xB1) on an Intent Trigger key raises its speed one
// step, but not while learning is locked (round 3, SYNTHESIS-FIXES #8)
static void test_misclick_frozen(void) {
  memset(&fake_real, 0, sizeof(fake_real));
  led_counts = 0;
  boot(&set_default, 20);
  uint8_t kind, value;
  const uint8_t before = ss()->keys[0][K_W].it_speed;
  CHECK(soul_misclick(K_W, 255, &kind, &value) == K_W && kind == 2 &&
            ss()->keys[0][K_W].it_speed == before + 1,
        "misclick: Intent speed %u -> %u", before, ss()->keys[0][K_W].it_speed);
  const uint8_t now = ss()->keys[0][K_W].it_speed;
#if SOUL_LIVE
  CHECK(soul_learn_set(0, true, 0), "lock learning");
  CHECK(soul_misclick(K_W, 255, &kind, &value) == 255 &&
            ss()->keys[0][K_W].it_speed == now,
        "misclick while locked: Intent speed %u -> %u", now,
        ss()->keys[0][K_W].it_speed);
  CHECK(soul_learn_set(0, false, 0), "unlock learning");
#endif
}

// Command 0xBD: a picked switch keeps every key's points where the finger
// knows them (the same sensor reading, to one step), and refuses nonsense
static uint32_t travel_reading(distance_curve_t c, uint32_t v) {
  uint32_t n = 0;
  while (n < 1023 && distance_at(c, n) < v)
    n++;
  return n;
}
static void test_travel_command(void) {
  memset(&fake_real, 0, sizeof(fake_real));
  led_counts = 0;
  boot(&set_default, 20);
  uint8_t in[64] = {0xBD, 0}, out[64] = {0};
  CHECK(matrix_travel_command(in, out) && !out[1] && !out[2] && out[3] == 1,
        "switch: %u %u at the start", out[1], out[2]);
  static const uint8_t bad[][3] = {{7, 0, 0}, {0, 99, 0}, {0, 251, 1}};
  for (size_t i = 0; i < 3; i++) {
    memcpy(&in[2], bad[i], 3);
    in[1] = 1;
    CHECK(!matrix_travel_command(in, out) && !ss()->switch_curve &&
              !ss()->switch_travel, "switch: %u %u taken", bad[i][0], bad[i][1]);
  }
  static const uint8_t pick[] = {51, 75, 85, 140, 255};
  for (size_t i = 0; i < sizeof(pick); i++) {
    const distance_curve_t c0 = distance_curve(0), c1 = distance_curve(pick[i]);
    int off = 0, moved = 0;
    for (uint32_t v = 1; v < 256; v++) {
      actuation_t a = eeconfig->profiles[1].actuation_map[K_W];
      a.actuation_point = (uint8_t)v;
      a.rt_down = 6;
      EECONFIG_WRITE(profiles[1].actuation_map[K_W], &a);
      memcpy(in, (uint8_t[]){0xBD, 1, pick[i], 170, 1}, 5);
      CHECK(matrix_travel_command(in, out) && out[1] == pick[i] &&
                out[2] == 170 && soul_travel_um() == 3400, "switch: not taken");
      a = eeconfig->profiles[1].actuation_map[K_W];
      const uint32_t n0 = travel_reading(c0, v),
                     n1 = travel_reading(c1, a.actuation_point);
      // One step on either curve is as near as a whole number can be
      if (abs((int)distance_at(c1, n0) - (int)distance_at(c1, n1)) > 1 ||
          abs((int)distance_at(c0, n1) - (int)distance_at(c0, n0)) > 2)
        off++;
      moved += a.actuation_point != v;
      CHECK(a.rt_down == 6, "switch: Rapid Trigger changed to %u", a.rt_down);
      memcpy(in, (uint8_t[]){0xBD, 1, 0, 0, 0}, 5);
      matrix_travel_command(in, out);
      CHECK(eeconfig->profiles[1].actuation_map[K_W].actuation_point ==
                a.actuation_point, "switch: keep the numbers changed one");
    }
    CHECK(!off && moved > 100, "switch %u: %d of 255 points moved, %d wrong",
          pick[i], moved, off);
  }
}

//--------------------------------------------------------------------+
// Round 6 audits (B1): what a player would notice, on the real pipeline
//--------------------------------------------------------------------+

static void r6_ms(int ms) {
  const uint32_t end = now_us + (uint32_t)ms * 1000u;
  while (now_us < end)
    tick();
}
// Move key k to pct (% of travel) over dur ms
static void r6_mv(int k, int pct, int dur) {
  const int from = press[k];
  const uint32_t t0 = now_us;
  while (now_us - t0 < (uint32_t)dur * 1000u) {
    press[k] = from + (int)((long long)(pct - from) * (now_us - t0) / (dur * 1000));
    tick();
  }
  press[k] = pct;
}
static void r6_fresh(const settings_t *s) {
  memset(&fake_real, 0, sizeof(fake_real));
  led_counts = 0;
  memset(press, 0, sizeof(int) * NKEYS);
  boot(s, 20);
  r6_ms(2000);
}

// B1 #1: a firm point (actuation) shallower than the intent point. One slow
// press typed 9 times with Rapid Trigger; without it a resting finger typed
// the key every scan
static void test_r6_machine_gun(void) {
  settings_t s = set_default;
  s.actuation = 20, s.it_point = 60, s.rt_down = s.rt_up = 0;
  r6_fresh(&s);
  int n = 0;
  bool was = false;
  // A finger resting between the firm point and half the intent point
  int pct = 1;
  for (; pct < 30; pct++) {
    r6_mv(K_D, pct, 20);
    r6_ms(30);
    if (key_matrix[K_D].distance >= 23)
      break;
  }
  const uint32_t t0 = now_us;
  while (now_us - t0 < 1000000) {
    tick();
    n += key_matrix[K_D].is_pressed && !was;
    was = key_matrix[K_D].is_pressed;
  }
  CHECK(n <= 1 && was, "r6 actuation 20, intent point 60, no RT, finger still at %d %%: "
        "%d presses in 1 s (travel %u)", pct, n, key_matrix[K_D].distance);
  s.rt_down = s.rt_up = 11;
  for (int cont = 0; cont <= 1; cont++) {
    s.continuous = cont;
    r6_fresh(&s);
    n = 0;
    was = false;
    const uint32_t a = now_us;
    while (now_us - a < 700000) {
      press[K_D] = (now_us - a) / 4000 > 100 ? 100 : (int)((now_us - a) / 4000);
      tick();
      n += key_matrix[K_D].is_pressed && !was;
      was = key_matrix[K_D].is_pressed;
    }
    CHECK(n == 1 && was, "r6 slow full press, actuation 20 < intent point 60, RT 11 "
          "(Continuous %d): %d presses", cont, n);
  }
}

#if SOUL_EVENTS
static bool r6_cmd(uint8_t c, uint8_t a, uint8_t b, uint8_t d, uint8_t e,
                   uint8_t *out) {
  uint8_t in[64] = {c, a, b, d, e};
  bool h;
  memset(out, 0, 64);
  return soul_command(in, out, &h);
}
// The event log entries of key k
static int r6_events(int k, uint8_t ev[][12], int max) {
  int n = 0;
  uint16_t cur = 0;
  for (;;) {
    uint8_t in[64] = {0xB4, 0, (uint8_t)cur, (uint8_t)(cur >> 8)}, out[64] = {0};
    if (!soul_ev_command(in, out) || !out[3])
      break;
    for (int i = 0; i < out[3]; i++)
      if (out[5 + i * 12] == k && n < max)
        memcpy(ev[n++], &out[5 + i * 12], 12);
    cur = (uint16_t)(out[1] | out[2] << 8);
  }
  return n;
}
static void r6_clear_events(void) {
  uint8_t in[64] = {0xB4, 1}, out[64];
  soul_ev_command(in, out);
}

// B1 #6 (B2 #2): Duplicate profile and Reset profile and the per-profile
// Echo Guard off / depth floor bits
static void test_r6_profile_bits(void) {
  uint8_t out[64];
  r6_fresh(&set_default);
  r6_cmd(0xB8, 0, 1, 0, 0, out); // Echo Guard off in profile 0
  r6_cmd(0xB9, 3, 0, 1, 40, out); // the depth floor on in profile 0
  CHECK(ss()->echo_off == 1 && ss()->floor_on == 1, "r6 profile bits: set up (%u %u)",
        ss()->echo_off, ss()->floor_on);
  soul_profile_copy(0, 1);
  CHECK((ss()->echo_off & 2) && (ss()->floor_on & 2),
        "r6 duplicate profile 0 to 1: Echo Guard off %u, depth floor %u (bit 1 wanted)",
        ss()->echo_off, ss()->floor_on);
  soul_profile_reset(0);
  CHECK(!(ss()->echo_off & 1) && !(ss()->floor_on & 1) && (ss()->echo_off & 2),
        "r6 reset profile 0: Echo Guard off %u, depth floor %u (bit 0 clear wanted)",
        ss()->echo_off, ss()->floor_on);
}

#if SOUL_ECHO_ON && SOUL_LIVE
// B1 #3: "Missed it" undoes Echo Guard outside Lowest point mode too
static void test_r6_missed_intent(void) {
  settings_t s = set_default;
  s.actuation = 30;
  uint8_t kind, val;
  r6_fresh(&s);
  // W strikes, A follows a little past the echo depth: fires, echo fresh
  {
    const uint32_t t0 = now_us;
    while (now_us - t0 < 60000) {
      const uint32_t ms = (now_us - t0) / 1000;
      press[K_W] = ms < 12 ? (int)ms * 8 : 96;
      press[K_A] = ms < 3 ? 0 : (int)(ms - 3) / 2 > 16 ? 16 : (int)(ms - 3) / 2;
      tick();
    }
  }
  r6_mv(K_A, 0, 20);
  r6_mv(K_W, 0, 20);
  r6_ms(100);
  const uint8_t k = soul_misclick(255, 255, &kind, &val);
  CHECK(k == K_A && kind == 3, "r6 missed it: set up, a misclick on an echo fire (%u %u)", k,
        kind);
  const uint8_t deeper = soul_echo_depth(&soul_echo, K_A);
  r6_ms(2500);
  // The same again, shallower: Echo Guard holds A back
  {
    const uint32_t t0 = now_us;
    while (now_us - t0 < 26000) {
      const uint32_t ms = (now_us - t0) / 1000;
      press[K_W] = ms < 12 ? (int)ms * 8 : 96;
      press[K_A] = ms < 3 ? 0 : (int)(ms - 3) / 2 > 9 ? 9 : (int)(ms - 3) / 2;
      tick();
    }
  }
  int fired = key_matrix[K_A].is_pressed;
  press[K_A] = 0;
  const uint32_t t1 = now_us;
  while (now_us - t1 < 100000) {
    tick();
    fired |= key_matrix[K_A].is_pressed;
  }
  CHECK(!fired, "r6 missed it: set up, A held back");
  r6_mv(K_W, 0, 20);
  r6_ms(100);
  const uint8_t r = soul_missed(255, &val);
  CHECK(r == K_A && soul_echo_depth(&soul_echo, K_A) < deeper,
        "r6 missed it outside Lowest point mode: key %u, echo depth %u -> %u", r, deeper,
        soul_echo_depth(&soul_echo, K_A));
  // Once only, and never for a stroke over 2 s old
  CHECK(soul_missed(255, &val) == 255, "r6 missed it: once per held-back stroke");
}
#endif

// B1 #4: the misclick key marks the press that misfired, not the one before
// it, when the finger still rests on the key
static void test_r6_mark(void) {
  settings_t s = set_default;
  s.actuation = 30;
  uint8_t ev[8][12], kind, val;
  r6_fresh(&s);
  r6_clear_events();
  r6_mv(K_D, 60, 10); // a good press
  r6_ms(60);
  r6_mv(K_D, 0, 10);
  r6_ms(3300);
  r6_mv(K_D, 30, 6); // a misfire; the finger keeps resting at 2 %
  r6_ms(5);
  r6_mv(K_D, 2, 6);
  r6_ms(150);
  CHECK(!key_matrix[K_D].is_pressed, "r6 mark: set up, D let go");
  soul_misclick(255, 255, &kind, &val);
  r6_mv(K_D, 0, 5);
  r6_ms(300);
  const int n = r6_events(K_D, ev, 8);
  int old_marked = -1, new_marked = -1, fires = 0;
  for (int i = 0; i < n; i++)
    if ((ev[i][1] & 0x0F) != SOUL_EV_MARK && ev[i][4]) {
      if (fires == 0)
        old_marked = !!(ev[i][1] & 0x80);
      else
        new_marked = !!(ev[i][1] & 0x80);
      fires++;
    }
  CHECK(fires == 2 && old_marked == 0 && new_marked == 1,
        "r6 mark: %d fired events, the good one 3 s before marked %d, the misfire marked %d",
        fires, old_marked, new_marked);
}

// B1 #5: a Rapid Trigger re-press does not clear the Proof Recorder's
// refusal of a shallow early fire; a re-press as deep as the trial wants does
static void test_r6_proof_repress(void) {
  uint8_t out[64], ev[8][12];
  for (int re = 0; re < 3; re++) {
    r6_fresh(&set_default);
    r6_clear_events();
    r6_cmd(0xB9, 1, 100, 0, 0, out); // trial floor 100 units
    r6_mv(K_D, 10, 5);
    r6_ms(20);
    if (re) {
      r6_mv(K_D, 3, 8);
      r6_ms(20);
      r6_mv(K_D, re == 1 ? 10 : 100, 30);
      r6_ms(20);
      CHECK(key_matrix[K_D].is_pressed, "r6 proof: re-pressed");
    }
    r6_mv(K_D, 0, 6);
    r6_ms(300);
    r6_cmd(0xB9, 0, 0, 0, 0, out);
    r6_events(K_D, ev, 8);
    const char *what = re == 0 ? "a shallow press" : re == 1 ? "a shallow press and a shallow "
                       "Rapid Trigger re-press" : "a shallow press and a full re-press";
    CHECK(out[2] == 1 && out[6] == (re < 2),
          "r6 proof, %s: fires %u, refused %u (want %d)", what, out[2], out[6], re < 2);
  }
}

// B1 #7: the event log's hold time saturates instead of wrapping at 4.2 s
static void test_r6_long_hold(void) {
  uint8_t ev[8][12];
  r6_fresh(&set_default);
  r6_clear_events();
  r6_mv(K_W, 80, 10);
  r6_ms(4500);
  r6_mv(K_W, 0, 10);
  r6_ms(300);
  int n = r6_events(K_W, ev, 8);
  CHECK(n == 1 && ev[0][7] == 255, "r6 W held 4.5 s: %d events, held %u ms (255 = 1 s or more)",
        n, ev[0][7] * 4u);
  r6_clear_events();
  r6_mv(K_W, 80, 10);
  r6_ms(400);
  r6_mv(K_W, 0, 10);
  r6_ms(300);
  n = r6_events(K_W, ev, 8);
  CHECK(n == 1 && ev[0][7] >= 95 && ev[0][7] <= 110, "r6 W held 0.4 s: held %u ms",
        ev[0][7] * 4u);
}
#endif

static void test_r6(void) {
  test_r6_machine_gun();
#if SOUL_EVENTS
  test_r6_profile_bits();
#if SOUL_ECHO_ON && SOUL_LIVE
  test_r6_missed_intent();
#endif
  test_r6_mark();
  test_r6_proof_repress();
  test_r6_long_hold();
#endif
}

int main(int argc, char **argv) {
  const bool verbose = argc > 1 && strcmp(argv[1], "-v") == 0;
  printf("== Soul AT32 %s build on the pretend X68 HE\n",
         LIT ? "lit (RongYuan / MadLions V2)" : "generic");
  if (LIT && argc > 1 && strcmp(argv[1], "lights") == 0) {
    // The lights come on (from off) at 40 moments, 5 strengths: presses that
    // nobody made, all settings (r7)
    static const int level[] = {30, 45, 60, 80, 110};
    for (size_t si = 0; si < sizeof(sets) / sizeof(sets[0]); si++)
      for (size_t l = 0; l < sizeof(level) / sizeof(level[0]); l++) {
        int bad = 0;
        for (uint32_t n = 0; n < 40; n++) {
          case_t c = {"lights", {.noise_sd = 3}, level[l], 1200 + n * 37, 20, 0};
          result_t ri, rp;
          run_case(&c, sets[si], &ri, &rp);
          bad += ri.phantoms;
        }
        printf("  %s, lights %d counts: %d phantom presses in 40 starts\n",
               sets[si]->name, level[l], bad);
      }
    return 0;
  }
  test_ramp_lag();
  test_migrate_learned();
  test_misclick_frozen();
  for (size_t si = 0; si < sizeof(sets) / sizeof(sets[0]); si++) {
    const settings_t *s = sets[si];
    printf("  settings: %s\n", s->name);
    for (size_t ci = 0; ci < sizeof(cases) / sizeof(cases[0]); ci++) {
      const case_t *c = &cases[ci];
      if (c->led && !LIT)
        continue; // the generic build has no lights: they stay dark
      result_t ri, rp;
      run_case(c, s, &ri, &rp);
      if (verbose || ri.phantoms || rp.phantoms || rp.missed || rp.dropped) {
        printf("   %s\n", c->name);
        report("idle", &ri);
        report("play", &rp);
      }
      CHECK(ri.phantoms == 0 && rp.phantoms == 0,
            "%s, %s: %d + %d phantom presses (%d + %d held, longest %u ms)",
            s->name, c->name, ri.phantoms, rp.phantoms, ri.holds, rp.holds,
            ri.longest > rp.longest ? ri.longest : rp.longest);
      CHECK(rp.missed == 0 && rp.dropped == 0,
            "%s, %s: of %d presses %d missed, %d let go while held", s->name,
            c->name, rp.meant, rp.missed, rp.dropped);
      CHECK(bootloader_calls == 0, "Esc at rest taken as held at plug-in");
    }
    test_held_at_plug_in(s);
    test_ten_held(s);
  }
  // (last: the cases above keep the times they had)
  test_r6();
  test_travel_command();
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
