/*
 * PC test: the universal finder inside Soul AT32, end to end, on every
 * pretend front end of fw/tests/finder (RongYuan counter + mux, MadLions V2,
 * Keychron 74HC164 chain, MadLions V1 one-hot columns, Wooting 80HE, bank
 * select, a counter without reset, NuPhy SPI ADCs, libhmk he16 on the crystal
 * pins), only through the firmware's raw HID commands, as the program does:
 *
 *   start (SCAN 5) -> status (SCAN 6) -> result (SCAN 7) -> walk it with the
 *   weak pulls (SCAN 9) -> baseline, press every key (SCAN 1, 2) -> keys,
 *   rest readings, value mode (SCAN 8) -> push-pull after the pin proof, the
 *   fastest settle time (SCAN 9, 4) -> wiring block + SOULWIRE block commit
 *   (BOARD 1, 4) -> three power cycles: every key reads, at random counter
 *   phases too.
 *
 *   cc -DSA_HOST_TEST -I fw/include fw/src/soul_at32.c fw/src/soul_rescue.c \
 *      fw/src/soul_wiring.c fw/src/soul_finder.c \
 *      fw/keyboards/soul-at32/tests/sa_universal_board.c \
 *      fw/keyboards/soul-at32/tests/sa_universal_test.c -o /tmp/sa_universal
 *
 * Also with -DSOUL_ONLY_WIRE: the finder as the small images have it.
 */
#include "sa_universal_board.h"
#include "sa_fake_leds.h"
#include "soul_wiring.h"

#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

void analog_init(void);
void analog_task(void);
uint16_t analog_read(uint8_t key);
void sa_test_reload(void);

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

static uint8_t in[64], out[64];

static bool cmd(void) {
  bool handled = false;
  memset(out, 0, sizeof(out));
  return sa_command(in, out, &handled) && handled;
}

static void req(uint8_t c, uint8_t a, uint8_t b, uint8_t d) {
  memset(in, 0, sizeof(in));
  in[0] = c;
  in[1] = a;
  in[2] = b;
  in[3] = d;
}

static uint16_t u16(const uint8_t *p) { return (uint16_t)(p[0] | p[1] << 8); }

static void parts(uint8_t c, uint8_t op, uint8_t *dst, uint32_t size,
                  bool write) {
  for (uint32_t off = 0; off < size; off += 56) {
    req(c, op, (uint8_t)off, (uint8_t)(off >> 8));
    if (write) {
      in[4] = (uint8_t)(size - off < 56 ? size - off : 56);
      memcpy(&in[5], dst + off, in[4]);
    }
    CHECK(cmd(), "part at %u", off);
    if (!write)
      memcpy(dst + off, &out[4], out[3]);
  }
}

// Values of the last scan (which 0) or the baseline (which 1)
static void values(uint16_t *v, uint32_t n, uint8_t which) {
  for (uint32_t first = 0; first < n; first += 30) {
    req(0xDE, 3, (uint8_t)first, (uint8_t)(first >> 8));
    in[4] = which;
    CHECK(cmd(), "values");
    for (uint32_t i = 0; i < 30 && first + i < n; i++)
      v[first + i] = u16(&out[4 + i * 2]);
  }
}

typedef struct {
  const char *name;
  uint8_t kinds[3];
  uint8_t nholds, ninputs;
  bool drive; // start the finder allowed to drive drive-tested pins
  uint8_t settle; // the settle the timing check should end on (0: 5)
} expect_t;

// 5b. Lights on PA10 (SCAN ops 13..19) next to the saved wiring: a test
// frame, then a light block (keys 0..3 on LEDs 0..3). Refused when another
// chip drives PA10 (2 / SL_E_DATA_DRIVE) or the wiring uses it (1 /
// SL_E_WIRING); never contention, never a forbidden pin. Its drive checks
// are not the finder's, so they are left out of the counts. true = lit.
static bool light_up(const expect_t *e) {
  const int dt = drive_tests, bf = brief_fights;
  const uint8_t pa10 = SA_PIN(0, 10);
  const bool wired = sa_wiring_has_pin(pa10);
  req(0xDE, SL_SCAN_OP + 1, pa10, SA_NONE);
  in[4] = 0, in[5] = 4, in[6] = 0, in[7] = 4, in[8] = 10, in[9] = 20,
  in[10] = 30, in[11] = SL_ORDER_GRB;
  CHECK(cmd(), "light test answered");
  const uint8_t test = out[1];
  CHECK(wired ? test == 1 : test == 0 || test == 2, "light test (%u)", test);
  if (test == 0)
    CHECK(led_n == 4 && led_rgb[3][0] == 10 && led_rgb[3][2] == 30 &&
              led_faults == 0 && sl_pin_owned(pa10) && !sw_hw_pin_usable(pa10),
          "test frame on the chain (%d LEDs, %d faults)", led_n, led_faults);
  req(0xDE, SL_SCAN_OP + 2, 0, 0);
  CHECK(cmd() && out[1] == 0, "light off");
  static sl_block_t lb;
  memset(&lb, 0, sizeof(lb));
  memcpy(lb.magic, SL_MAGIC, 4);
  lb.version = SL_VERSION;
  lb.data_pin = pa10;
  lb.power_pin = SA_NONE;
  lb.count = 4;
  lb.max_brightness = 80;
  memset(lb.key_led, SA_NONE, sizeof(lb.key_led));
  for (uint8_t i = 0; i < 4; i++) {
    lb.key_led[i] = i;
    lb.point[i][0] = (uint8_t)(i * 60);
    lb.point[i][1] = 32;
  }
  lb.check = sa_fnv1a(&lb, offsetof(sl_block_t, check));
  for (uint32_t off = 0; off < sizeof(lb); off += 56) {
    const uint32_t n = sizeof(lb) - off < 56 ? sizeof(lb) - off : 56;
    req(0xDE, SL_SCAN_OP + 3, (uint8_t)off, (uint8_t)(off >> 8));
    in[4] = (uint8_t)n;
    memcpy(&in[5], (const uint8_t *)&lb + off, n);
    CHECK(cmd(), "light stage at %u", off);
  }
  req(0xDE, SL_SCAN_OP + 4, 0, 0);
  CHECK(cmd(), "light commit answered");
  const uint8_t r = out[1];
  CHECK(r == (wired ? SL_E_WIRING : test == 0 ? SL_OK : SL_E_DATA_DRIVE),
        "light commit (%u, test %u)", r, test);
  printf("  lights on PA10: test %u, commit %u\n", test, r);
  drive_tests = dt;
  brief_fights = bf;
  (void)e;
  return r == SL_OK;
}

static void run(const expect_t *e) {
  const board_t *b = ub_board(e->name);
  printf("== %s\n", e->name);
  ub_new(b);
  // These boards' LEDs have no supply switch (sa_fake_leds.c): lit whenever
  // a frame comes
  leds_rail(LED_RAIL_ALWAYS, 0);
  fake_row_pushed = 0;
  analog_init();
  CHECK(sa_block_state() == 0, "blank");

  // 1. Find, with the board's forbidden pins from the "program"
  req(0xDE, 5, e->drive ? 1 : 0, 0);
  ub_forbidden_mask(&in[3]);
  CHECK(cmd() && out[1] == 0, "start");
  analog_task();
  req(0xDE, 6, 0, 0);
  CHECK(cmd() && out[1] == 3, "finder done (%u: %s)", out[1],
        (char *)&out[15]);
  if (out[1] != 3)
    return;
  static sw_wiring_t w;
  parts(0xDE, 7, (uint8_t *)&w, sizeof(w), false);
  for (int i = 0; i < 3; i++)
    CHECK(i < w.nstages ? w.stage[i].kind == e->kinds[i] : !e->kinds[i],
          "stage %d kind %u", i, i < w.nstages ? w.stage[i].kind : 0);
  CHECK(w.nhold == e->nholds && w.src.ninputs == e->ninputs,
        "%u holds %u inputs", w.nhold, w.src.ninputs);
  CHECK(!(w.src.flags & SW_SRCF_DRIVEN) == !e->drive, "source flags %02X",
        w.src.flags);
  printf("  found: %u stages, %u holds, %u inputs, %u polls\n", w.nstages,
         w.nhold, w.src.ninputs, ub_polls);
  // The finder's notes (SCAN op 12): on the X68 copies, the ADC select pins
  // accepted for driving and the toggled inputs left unwatched
  req(0xDE, 12, 0, 0);
  CHECK(cmd() && out[1] <= SW_MAX_NOTES, "notes (%u)", out[1]);
  if (e->drive && (strcmp(e->name, "rydriveadc") == 0 ||
                   strcmp(e->name, "rysettle") == 0 ||
                   strcmp(e->name, "rymuxgnd") == 0)) {
    static const uint8_t sel[3] = {1, 4, 5}, busy[3] = {0, 3, 32 + 3};
    int ok = 0, nb = 0;
    for (int i = 0; i < out[1]; i++) {
      const uint8_t *nt = &out[2 + i * 6];
      for (int j = 0; j < 3; j++) {
        ok += nt[0] == sel[j] && nt[1] == SW_NOTE_ADC_OK && u16(&nt[2]) < 300;
        nb += nt[0] == busy[j] && nt[1] == SW_NOTE_NOISY && u16(&nt[4]) > 300;
      }
    }
    CHECK(ok == 3 && nb == 3,
          "notes: PA1 PA4 PA5 accepted (%d of 3), PA0 PA3 PC3 busy (%d of 3)",
          ok, nb);
  }

  // 2. Every key, with the weak pulls
  req(0xDE, 9, 1, 0);
  CHECK(cmd() && out[1] == 0, "weak plan (%u %u)", out[1], out[4]);
  const uint32_t n = u16(&out[2]);
  req(0xDE, 1, 4, 0);
  CHECK(cmd() && out[1] == 0, "baseline");
  static uint16_t base[1024];
  values(base, n, 1);
  const int nkeys = b->nkeys < SA_MAX_KEYS ? b->nkeys : SA_MAX_KEYS;
  int got = 0, lower = 0, higher = 0, dup = 0;
  static int site_of[128];
  for (int k = 0; k < nkeys; k++) {
    press[k] = 100;
    req(0xDE, 2, 2, 3);
    cmd();
    press[k] = 0;
    const int d = (int)u16(&out[5]) - (int)u16(&out[7]);
    site_of[k] = -1;
    if (out[2] && (d > 250 || d < -250)) {
      site_of[k] = u16(&out[3]);
      got++;
      lower += d < 0;
      higher += d > 0;
      for (int j = 0; j < k; j++)
        dup += site_of[j] == site_of[k];
    }
  }
  CHECK(got == nkeys && dup == 0, "%d of %d keys, %d twice", got, nkeys, dup);
  if (got != nkeys)
    return;

  // 3. The keys into the SOULWIRE block
  w.nkeys = (uint8_t)nkeys;
  uint32_t sum = 0;
  for (int k = 0; k < nkeys; k++) {
    w.key_site[k] = (uint16_t)site_of[k];
    w.key_rest[k] = base[site_of[k]];
    sum += base[site_of[k]];
  }
  w.value_mode = !higher ? SW_VALUE_INVERT : !lower ? SW_VALUE_RAW
                                                    : SW_VALUE_FOLD;
  w.center = (uint16_t)(sum / (uint32_t)nkeys);
  w.travel = 700;
  snprintf(w.name, sizeof(w.name), "%s", e->name);
  // 4. The fastest settle that reads like the weak pulls
  uint8_t best = 0;
  static const uint8_t try_us[] = {5, 10, 20, 40, 80};
  for (int t = 0; t < 5 && !best; t++) {
    for (int i = 0; i < w.nstages; i++)
      w.stage[i].settle_us = try_us[t];
    sw_seal(&w);
    parts(0xDE, 8, (uint8_t *)&w, sizeof(w), true);
    req(0xDE, 9, 0, 0);
    CHECK(cmd() && out[1] == 0, "push-pull plan at %u us (%u %u)", try_us[t],
          out[1], out[4]);
    req(0xDE, 4, 4, 0);
    CHECK(cmd() && out[1] == 0, "scan");
    static uint16_t v[1024];
    values(v, n, 0);
    int worst = 0;
    for (int k = 0; k < nkeys; k++) {
      const int d = abs((int)v[site_of[k]] - (int)base[site_of[k]]);
      worst = d > worst ? d : worst;
    }
    if (worst <= 40)
      best = try_us[t];
  }
  CHECK(best == (e->settle ? e->settle : 5), "fast timing (%u)", best);
  if (b == &board_ryrows) {
    // Row power switches: the outer stage, one row on at a time with the
    // weak pulls; 20 steps of 10 us (200 us) is the first that reads right
    static const uint8_t rows[5] = {8, 32 + 6, 32 + 7, 32 + 8, 32 + 9};
    CHECK(w.nstages == 1 && w.stage[0].flags == SW_SF_POWER &&
              w.stage[0].npins == 5 && memcmp(w.stage[0].pins, rows, 5) == 0,
          "rows: flags %02X, %u pins", w.stage[0].flags, w.stage[0].npins);
    printf("  rows settle %u us\n", best * 10);
  }

  // 5. Commit both blocks
  static sa_block_t blk;
  memset(&blk, 0, sizeof(blk));
  memcpy(blk.magic, SA_MAGIC, 8);
  blk.size = sizeof(blk);
  blk.version = SA_VERSION;
  blk.num_keys = (uint8_t)nkeys;
  blk.usb_port = sa_hw_usb_port();
  blk.esc_key = 0;
  blk.caps_key = blk.key_a = blk.key_d = blk.key_w = blk.key_s = SA_NONE;
  blk.travel = 700;
  memset(&blk.scan, SA_NONE, sizeof(blk.scan));
  blk.scan.flags = SA_FLAG_WIRE;
  for (int k = 0; k < SA_MAX_KEYS; k++)
    blk.key_site[k] = k < nkeys ? (uint16_t)site_of[k] : SA_SITE_NONE;
  snprintf(blk.name, sizeof(blk.name), "%s", e->name);
  blk.check = sa_fnv1a(&blk, offsetof(sa_block_t, check));
  parts(0xDF, 1, (uint8_t *)&blk, sizeof(blk), true);
  req(0xDF, 4, 0, 0);
  CHECK(cmd() && out[1] == 0 && ub_commits == 1, "commit (%u %u)", out[1],
        out[2]);

  const bool lit = light_up(e);

  // 6. Power cycles: every key reads (a counter without reset comes up at
  // a random step and locks on)
  for (int cycle = 0; cycle < 3; cycle++) {
    ub_power_cycle();
    sa_test_reload();
    const int dt = drive_tests, bf = brief_fights, frames = led_frames;
    sl_init();
    drive_tests = dt;
    brief_fights = bf;
    // The first frame waits for the LED supply to settle (the main loop)
    sa_hw_delay_us(SL_SETTLE_MS * 1000);
    rgb_driver_flush();
    CHECK(sa_block_state() == 1, "cycle %d: running (state %u)", cycle,
          sa_block_state());
    if (lit) {
      req(0xDE, SL_SCAN_OP, 0, 0);
      CHECK(cmd() && out[10] == SL_ST_LIT && led_frames == frames + 1 &&
                sl_pin_owned(SA_PIN(0, 10)) && !sw_hw_pin_usable(SA_PIN(0, 10)),
            "cycle %d: lit (state %u reason %u)", cycle, out[10], out[11]);
    }
    if (sa_block_state() != 1)
      return;
    // Nobody types in the first 30 ms (rysettle's sensors settle in ~20)
    sa_hw_delay_us(30000);
    analog_task();
    if (b == &board_ryrows) {
      // A scan of all 68 keys: five rows, each 200 us to come up
      const uint32_t t0 = now_us;
      analog_task();
      CHECK(now_us - t0 == 5 * 200, "cycle %d: a scan takes %u us", cycle,
            now_us - t0);
    }
    uint16_t rest[SA_MAX_KEYS];
    for (int k = 0; k < nkeys; k++)
      rest[k] = analog_read((uint8_t)k);
    // The "Esc held at plug-in -> updater" check (matrix_bootmagic, BOOTMAGIC
    // _REL_MARGIN 400) must not fire at rest: it compares Esc with the
    // average of the keys IN USE (unused slots read 0)
    {
      uint32_t sum = 0, n = 0;
      for (int k = 1; k < nkeys; k++)
        if (rest[k]) {
          sum += rest[k];
          n++;
        }
      CHECK(n < 2 || rest[0] < sum / n + 400,
            "cycle %d: Esc at rest (%u) would look held (keys in use avg %u)",
            cycle, rest[0], n ? (unsigned)(sum / n) : 0);
    }
    int wrong = 0;
    for (int k = cycle; k < nkeys; k += 5) {
      press[k] = 100;
      analog_task();
      // The lights follow the keys between scans (keys 0..3 on LEDs 0..3)
      if (lit) {
        rgb_driver_set((uint8_t)(k & 3), 255, 0, 0);
        rgb_driver_flush();
      }
      press[k] = 0;
      if (analog_read((uint8_t)k) < rest[k] + 250)
        wrong++;
      const int other = (k + 1) % nkeys;
      if (analog_read((uint8_t)other) > rest[other] + 60)
        wrong++;
    }
    analog_task();
    CHECK(wrong == 0, "cycle %d: %d keys wrong", cycle, wrong);
    if (lit)
      CHECK(led_faults == 0 && led_n == 4 && led_rgb[cycle & 3][0] == 80,
            "cycle %d: chain (%d faults, %d LEDs, red %u: the ceiling 80)",
            cycle, led_faults, led_n, led_rgb[cycle & 3][0]);
  }
  CHECK(contention == 0, "never drove a driven pin (%d)", contention);
  CHECK(forbidden == 0, "never touched a forbidden pin (%d)", forbidden);
  if (e->drive)
    printf("  %d drive tests, %d brief fights\n", drive_tests, brief_fights);
  else
    CHECK(drive_tests == 0 && brief_fights == 0,
          "no drive tests (%d, %d brief fights)", drive_tests, brief_fights);
  if (strcmp(e->name, "rydriveadc") == 0 || strcmp(e->name, "rymuxgnd") == 0 ||
      strcmp(e->name, "rysettle") == 0)
    CHECK(brief_fights == 0, "%d brief fights", brief_fights);
  CHECK(fake_row_pushed == 0, "a row power switch driven %d times",
        fake_row_pushed);
}

// The finder report's diagnostics on the X68 copies: SCAN op 10's busy check
// right after the sensors were read (PA1 keeps part of the last channel's
// charge on rysettle: raw readings show it, the check forgives it), its
// status 3 extras on a pin another chip toggles, op 11's pin modes
static void sensors_read(void) {
  static const uint8_t ch[9] = {2, 6, 7, 8, 10, 11, 12, 14, 15};
  req(0xDB, 9, 8, ch[0]);
  memcpy(&in[3], ch, 9);
  CHECK(cmd(), "sensors read");
}

static void raw(uint8_t ch, uint8_t mode, uint8_t n, uint8_t wait) {
  req(0xDE, 11, ch, mode);
  in[4] = n;
  in[5] = wait;
  CHECK(cmd(), "op 11 answered");
}

static void drive1(uint8_t pin, uint8_t level) {
  static const uint8_t ch[9] = {2, 6, 7, 8, 10, 11, 12, 14, 15};
  req(0xDE, 10, 1, 30);
  in[4] = 4, in[5] = 1, in[6] = pin, in[10] = level, in[11] = 1, in[12] = 9;
  memcpy(&in[13], ch, 9);
  CHECK(cmd(), "op 10 answered");
}

// INFO [40..43] on a board whose USB-C goes to the high-speed pair (the
// Attack Shark X68 HE's: PA11 / PA12 free): high speed, 8000 Hz
static void test_polling_info(void) {
  printf("== polling rate (INFO 40..43)\n");
  ub_new(ub_board("ryrows"));
  analog_init();
  req(0xD8, 0, 0, 0);
  CHECK(cmd() && out[3] == SA_USB_HS && out[40] == 2 && out[41] == 8 &&
            (out[42] | out[43] << 8) == 930,
        "info: high speed, 8000 Hz, 930 key reads a second (%u %u %u %u)",
        out[3], out[40], out[41], out[42] | out[43] << 8);
  ub_new(ub_board("ry"));
  analog_init();
  req(0xD8, 0, 0, 0);
  CHECK(cmd() && out[3] == SA_USB_FS && out[40] == 1 && out[41] == 1,
        "info: a full-speed board says 1000 Hz (%u %u %u)", out[3], out[40],
        out[41]);
}

static void test_diag(void) {
  printf("== diagnostics (ops 10, 11, 12)\n");
  ub_new(ub_board("rysettle"));
  analog_init();
  req(0xD8, 0, 0, 0);
  CHECK(cmd() && out[26] == 1 && out[27] == 1, "info: ops 10, 11, 12");
  // Sensor power on (PA8 pull-up), settled
  req(0xDA, 1, SA_PIN(0, 8), SA_MODE_PULL_UP);
  CHECK(cmd(), "power on");
  sa_hw_delay_us(30000);
  // Right after the sensors (~2400), PA1 (~80) read raw: the first reading
  // still carries the last channel's charge, the rest settle
  sensors_read();
  raw(1, 1, 8, 0);
  const uint16_t first = u16(&out[3]), last = u16(&out[3 + 7 * 2]);
  CHECK(out[1] == 0 && out[2] == 8 && first > 400 && last < 150,
        "op 11: PA1 right after the sensors: %u ... %u", first, last);
  CHECK(pin_mode[SA_PIN(0, 1)] == SA_MODE_FLOAT, "op 11: PA1 floats after");
  raw(1, 3, 6, 30);
  CHECK(out[1] == 0 && u16(&out[3 + 5 * 2]) > 100 && u16(&out[3 + 5 * 2]) < 140,
        "op 11: PA1 with the pull-up ~117 (%u)", u16(&out[3 + 5 * 2]));
  raw(1, 4, 6, 30);
  CHECK(out[1] == 0 && u16(&out[3 + 5 * 2]) < 100, "op 11: PA1 pulled down ~80 (%u)",
        u16(&out[3 + 5 * 2]));
  raw(2, 1, 4, 0);
  CHECK(out[1] == 0 && u16(&out[3]) > 2000, "op 11: a sensor (%u)", u16(&out[3]));
  // Op 10 after the sensors: PA1 is no busy pin, it is driven and followed
  sensors_read();
  const int f0 = brief_fights;
  drive1(SA_PIN(0, 1), 1);
  CHECK(out[1] == 0 && out[2] == 1, "op 10: PA1 accepted after the sensors were read (status %u)",
        out[1]);
  // PA0 toggled by another chip: status 3 with what the check saw
  sensors_read();
  drive1(SA_PIN(0, 0), 1);
  const uint16_t lo = u16(&out[3]), hi = u16(&out[5]);
  uint16_t mn = 0xFFFF, mx = 0;
  for (int i = 0; i < 8; i++) {
    const uint16_t v = u16(&out[7 + i * 2]);
    mn = v < mn ? v : mn;
    mx = v > mx ? v : mx;
  }
  CHECK(out[1] == 3 && out[2] == 0 && lo == mn && hi == mx && hi - lo > 300,
        "op 10: PA0 busy (status %u), lo %u hi %u, readings %u..%u", out[1], lo, hi, mn, mx);
  CHECK(pin_mode[SA_PIN(0, 0)] == SA_MODE_FLOAT && brief_fights == f0,
        "op 10: PA0 never driven, floats");
  // Op 12 answers from the last finder run (rysettle's, above) until the next
  req(0xDE, 12, 0, 0);
  CHECK(cmd() && out[1] >= 6 && out[1] <= SW_MAX_NOTES, "op 12: the last run's notes (%u)",
        out[1]);
  CHECK(contention == 0 && forbidden == 0, "diagnostics: pin safety");
}

int main(void) {
  srand(11);
  static const expect_t cases[] = {
      {"ry", {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 0, 1},
      // Sensors, multiplexer and counter on a supply PF7 switches through a
      // transistor (Attack Shark X68 HE): a weak hold, never driven
      {"rypower", {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 1, 1},
      {"v2", {SW_STAGE_BINARY, 0, 0}, 0, 9},
      {"keychron", {SW_STAGE_SHIFT, 0, 0}, 1, 6},
      {"v1", {SW_STAGE_ONE_HOT, 0, 0}, 0, 5},
      // Two of its six multiplexer enables sit on PB14 / PB15, the USB HS
      // pair on an AT32 (its USB is there): never touched, they float
      // enabled on the pretend board; the other four are holds
      {"woot80", {SW_STAGE_BINARY, 0, 0}, 4, 6},
      {"bank", {SW_STAGE_ONE_HOT, SW_STAGE_BINARY, 0}, 0, 1},
      {"noreset", {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 0, 1},
      {"nuphy", {SW_STAGE_BINARY, 0, 0}, 0, 12},
      {"he16", {SW_STAGE_BINARY, 0, 0}, 0, 2},
      // Attack Shark X68 HE: supply switched by PA8 (a weak hold), nine 8:1
      // multiplexers whose select PC6..PC8 is held low through resistors:
      // only found when the program allows driving (SCAN 5 in[2] bit0)
      {"rydrive", {SW_STAGE_BINARY, 0, 0}, 1, 9, true},
      // ... with the select on ADC pins PA1 PA4 PA5 (quiet near ground,
      // held by resistors) and PA0 PA3 PC3 toggled by another chip: those
      // are refused before any drive (no brief fight at all)
      {"rydriveadc", {SW_STAGE_BINARY, 0, 0}, 1, 9, true},
      // ... one multiplexer output resting on a grounded channel: it passes
      // the drive check, but ends up an input (read, never driven)
      {"rymuxgnd", {SW_STAGE_BINARY, 0, 0}, 1, 9, true},
      // The X68 as its board shows it: one power switch per row (PC6..PC9,
      // PA8), 15 shared column inputs, no multiplexer. Found with the weak
      // pulls; the rows are never driven and settle 200 us each
      {"ryrows", {SW_STAGE_ONE_HOT, 0, 0}, 0, 15, false, 20},
      // A counter whose reset and clock are ADC pins held by resistors
      {"rycountadc", {SW_STAGE_COUNTER, SW_STAGE_BINARY, 0}, 0, 1, true},
      // The X68 copy whose sensors drift and jump for ~20 ms after their
      // supply comes on and whose select pins keep part of the last ADC
      // channel's charge: all nine inputs, the select accepted
      // (last: the diagnostics below read its notes)
      {"rysettle", {SW_STAGE_BINARY, 0, 0}, 1, 9, true},
  };
  for (size_t i = 0; i < sizeof(cases) / sizeof(cases[0]); i++)
    run(&cases[i]);
#if !defined(SOUL_ONLY_WIRE)
  test_diag(); // (the small images have no ops 10 and 11)
#endif
  test_polling_info();
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
