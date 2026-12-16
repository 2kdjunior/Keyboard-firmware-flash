/*
 * Pretend keyboards for the universal key finder test (finder_test.c).
 * Implements the sw_hw_* chip port of include/soul_wiring.h on a pretend
 * chip whose pins, ADC map and forbidden pins come from the board.
 *
 * Every board watches the two things that must never happen: a pin driven
 * push-pull while something else drives it, and a forbidden pin touched.
 *
 * Boards (front ends from public firmware sources, see the design note
 * research/any-keyboard-r2/universal-finder.md):
 *   ry        RongYuan RY5088: CD4017-style counter (reset PA4, clock PA5) +
 *             4051 select PC6..PC8, one input PA2, 14 x 8
 *   v2        MadLions V2 / libhmk he60-v2: 4051 select PC1..PC3, 9 inputs
 *   keychron  Keychron HE (STM32F401): 74HC164 chain DS PB3, CP PB5, MR PD2
 *             (active low), sensor power PC13, rows PC0..PC3 PA0 PA1, 15 cols
 *   v1        MadLions V1 (APM32F405): 15 one-hot column lines (active low),
 *             rows PA3 PA2 PA1 PA0 PA7, a supply monitor on PB1
 *   woot80    Wooting 80HE (GD32F425): 6 x 16:1 muxes, address PA8..PA11,
 *             enables PB14 PB15 PC6..PC9 (active low), one input each,
 *             bipolar sensors around 2048, ULPI pins forbidden
 *   bank      4 x 16:1 muxes sharing input PA0, enables PB0..PB3 (active
 *             low), address PC6..PC9
 *   noreset   a counter whose reset is not on a pin (period 16, 14 columns
 *             + 2 dead steps), clock PA5, 4051 PC6..PC8, input PA2
 *   nuphy     two SPI ADCs behind 8:1 muxes (NuPhy Air75 HE)
 *   he16      libhmk he16: 8:1 mux selected by PC13..PC15 (crystal pins as
 *             GPIO), inputs PA2 PA3
 *   rypower   ry behind a sensor supply switched by PF7 (a transistor base)
 *   rydrive   Attack Shark X68 HE as measured: supply switched by PA8, nine
 *             8:1 muxes whose select PC6..PC8 is held low through resistors
 *             (only push-pull moves it), PB12 a global-shift decoy
 *   rydriveadc  the same with the select on ADC pins PA1 PA4 PA5 (held low
 *             through ~370 ohm, reading ~80), PC6..PC13 held low and
 *             connected to nothing, PA0 PA3 PC3 toggled by another chip
 *   rymuxgnd  rydriveadc with one multiplexer's resting channel grounded
 *             (its output looks like a held pin until the select moves)
 *   rycountadc  ry with the counter's reset PA4 and clock PA5 (ADC pins)
 *             held low through resistors
 *   rysettle  rydriveadc with sensors that drift and jump for ~20 ms after
 *             their supply comes on, and PA0 PA1 PA3 PA4 PA5 PC3 keeping
 *             part of the last ADC conversion (high source impedance)
 *   ryrows    the Attack Shark X68 HE as its board photos show it: no
 *             multiplexer, one power switch per row (PC6 PC7 PC8 PC9 and
 *             PA8, the bottom row), sensor outputs shared per column on 15
 *             ADC inputs
 */
#include "fake.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

uint8_t pin_mode[SW_MAX_PINS];
int contention, forbidden;
int drive_tests, brief_fights;
uint32_t now_us;
const board_t *board;
int press[MAX_FAKE_KEYS];

#define P(port, n) ((uint8_t)((port) * 16 + (n)))
enum { A, B, C, D, E, F, G };

// Held through a resistor: -1 = not held, else the level
static int held_level(uint8_t p) { return board->held ? board->held(p) : -1; }

// Level of an MCU pin as the board sees it
static int mcu_level(uint8_t p) {
  const int d = board->drive(p);
  if (d >= 0)
    return d > 2048;
  if (pin_mode[p] == SW_MODE_HIGH || pin_mode[p] == SW_MODE_LOW)
    return pin_mode[p] == SW_MODE_HIGH; // push-pull beats a resistor
  const int h = held_level(p);
  if (h >= 0)
    return h;
  return pin_mode[p] == SW_MODE_PULL_UP;
}

static uint32_t rng = 1;
static int wobble(void) {
  rng = rng * 1103515245u + 12345u;
  return (int)((rng >> 16) % 5) - 2;
}

//--------------------------------------------------------------------+
// Chip port
//--------------------------------------------------------------------+

void sw_hw_pin_mode(uint8_t p, uint8_t mode) {
  if (!board->usable(p)) {
    forbidden++;
    if (getenv("FAKE_DEBUG")) fprintf(stderr, "forbidden mode pin %u\n", p);
  }
  if ((mode == SW_MODE_LOW || mode == SW_MODE_HIGH) && board->drive(p) >= 0)
    contention++;
  pin_mode[p] = mode;
  board->changed();
}

void sw_hw_pin_write(uint8_t p, bool lv) {
  if (!board->usable(p))
    forbidden++;
  if (pin_mode[p] != SW_MODE_LOW && pin_mode[p] != SW_MODE_HIGH) {
    printf("FAIL: write to pin %u that is not an output\n", p);
    contention++;
  }
  if (board->drive(p) >= 0)
    contention++;
  pin_mode[p] = lv ? SW_MODE_HIGH : SW_MODE_LOW;
  board->changed();
}

bool sw_hw_pin_read(uint8_t p) {
  if (!board->usable(p))
    forbidden++;
  return mcu_level(p);
}

// Drive the pin push-pull for a microsecond or two, read it back, float it.
// Against something that drives the pin: a brief fight (counted, allowed)
bool sw_hw_drive_test(uint8_t p, bool level) {
  if (!board->usable(p)) {
    forbidden++;
    if (getenv("FAKE_DEBUG")) fprintf(stderr, "forbidden drive test pin %u\n", p);
  }
  drive_tests++;
  const int d = board->drive(p);
  if (d >= 0 && getenv("FAKE_DEBUG"))
    fprintf(stderr, "brief fight pin %u (driven %d, tried %d)\n", p, d, level);
  brief_fights += d >= 0;
  pin_mode[p] = level ? SW_MODE_HIGH : SW_MODE_LOW; // the pulse reaches the board
  board->changed();
  const bool ok = d >= 0 ? (d > 2048) == level : true;
  pin_mode[p] = SW_MODE_FLOAT;
  board->changed();
  return ok;
}

// Drive the pin push-pull for a few microseconds, read its own channel while
// it is driven, float it (a pin that did not follow is not read)
uint16_t sw_hw_drive_adc(uint8_t p, bool level, uint8_t ch) {
  if (!board->usable(p))
    forbidden++;
  drive_tests++;
  const int d = board->drive(p);
  brief_fights += d >= 0;
  pin_mode[p] = level ? SW_MODE_HIGH : SW_MODE_LOW;
  board->changed();
  const bool ok = mcu_level(p) == level;
  const uint16_t v = ok ? sw_hw_adc(ch) : SW_DRIVE_ADC_NO;
  pin_mode[p] = SW_MODE_FLOAT;
  board->changed();
  return v;
}

static uint16_t adc_level(uint8_t ch);
static int adc_last; // the last conversion (the sampling capacitor)

fake_real_t fake_real;

// About normal noise (the sum of 12 uniform draws), standard deviation `sd`
// counts, on its own generator so the other boards' readings never change
static uint32_t noise_rng = 7;
static int fake_noise(int sd) {
  if (sd <= 0)
    return 0;
  int32_t sum = 0;
  for (int i = 0; i < 12; i++) {
    noise_rng = noise_rng * 1664525u + 1013904223u;
    sum += (int32_t)(noise_rng >> 20); // 0..4095
  }
  // sum - 6 * 4096 has a standard deviation of 4096
  const int32_t g = (sum - 6 * 4096) * sd;
  return (int)(g >= 0 ? (g + 2048) / 4096 : -((-g + 2048) / 4096));
}

// e^-x for x >= 0, without libm (the test lines link none)
static double fake_exp_neg(double x) {
  if (x > 40)
    return 0;
  double y = x / 1024, e = 1 - y + y * y / 2 - y * y * y / 6;
  for (int i = 0; i < 10; i++)
    e *= e;
  return e;
}

uint16_t sw_hw_adc(uint8_t ch) {
  int v = adc_level(ch);
  const uint8_t p = ch < board->nch ? board->adc_pin[ch] : SW_NONE;
  if (((board->ghost >> ch) & 1 || (board->ghost_fn && board->ghost_fn(ch))) &&
      pin_mode[p] != SW_MODE_HIGH && pin_mode[p] != SW_MODE_LOW)
    v += (adc_last - v) * FAKE_GHOST_PCT / 100;
  else if (fake_real.carry_pct)
    v += (adc_last - v) * fake_real.carry_pct / 100;
  v = v < 0 ? 0 : v > 4095 ? 4095 : v;
  adc_last = v;
  return (uint16_t)v;
}

static uint16_t adc_level(uint8_t ch) {
  if (ch >= board->nch)
    return 0;
  const uint8_t p = board->adc_pin[ch];
  if (!board->usable(p))
    forbidden++;
  const int d = board->drive(p);
  if (d >= 0) {
    int v = d + wobble();
    return (uint16_t)(v < 0 ? 0 : v > 4095 ? 4095 : v);
  }
  const int h = held_level(p);
  const int ha = h >= 0 && board->held_adc ? board->held_adc(p, pin_mode[p]) : -1;
  if (ha >= 0)
    return (uint16_t)(ha + wobble());
  if (h >= 0 && pin_mode[p] != SW_MODE_HIGH && pin_mode[p] != SW_MODE_LOW)
    return (uint16_t)(h ? 4095 - 3 - wobble() : 3 + wobble());
  switch (pin_mode[p]) {
  case SW_MODE_PULL_UP:
  case SW_MODE_HIGH:
    return 4095;
  case SW_MODE_PULL_DOWN:
  case SW_MODE_LOW:
    return 0;
  default:
    return (uint16_t)(1000 + ch * 37 + wobble()); // charge left on the pin
  }
}

void sw_hw_delay_us(uint32_t us) { now_us += us; }
bool sw_hw_pin_usable(uint8_t p) { return p < SW_MAX_PINS && board->usable(p); }
uint8_t sw_hw_adc_pin(uint8_t ch) {
  return ch < board->nch ? board->adc_pin[ch] : SW_NONE;
}
uint8_t sw_hw_adc_channels(void) { return board->nch; }

int polls;
void sw_hw_poll(void) { polls++; }
static uint32_t find_ram[SW_FIND_RAM_BYTES / 4];
void *sw_hw_find_ram(void) {
  // Not zeroed between runs, as on a chip where it is shared
  return find_ram;
}

// ST-F4 / AT32 / GD32F4 / APM32F4: ADC123 channels 0..15
static const uint8_t f4_adc[16] = {
    P(A, 0), P(A, 1), P(A, 2), P(A, 3), P(A, 4), P(A, 5), P(A, 6), P(A, 7),
    P(B, 0), P(B, 1), P(C, 0), P(C, 1), P(C, 2), P(C, 3), P(C, 4), P(C, 5)};

static bool in_list(uint8_t p, const uint8_t *l, int n) {
  for (int i = 0; i < n; i++)
    if (l[i] == p)
      return true;
  return false;
}

// Ports A..E exist on every pretend chip, and PF4..PF7 (an AT32F405 has
// them; Soul AT32 may use them): unconnected unless the board says so
static bool port_ok(uint8_t p) {
  return p < P(F, 0) || (p >= P(F, 4) && p <= P(F, 7));
}

// Sensor rest offsets: every sensor a little different
static int offset(int a, int b) { return ((a * 7 + b * 13) % 40) * 3 - 60; }

//--------------------------------------------------------------------+
// ry: counter + 4051
//--------------------------------------------------------------------+
static int ry_count, ry_clk_last;
static bool ry_has_reset = true;

static bool ry_usable(uint8_t p) {
  static const uint8_t no[] = {P(A, 11), P(A, 12), P(A, 13), P(A, 14),
                               P(B, 14), P(B, 15), P(C, 14), P(C, 15)};
  return port_ok(p) && !in_list(p, no, sizeof(no));
}

static void ry_changed(void) {
  if (ry_has_reset && mcu_level(P(A, 4)))
    ry_count = 0;
  const int clk = mcu_level(P(A, 5));
  if (clk && !ry_clk_last && !(ry_has_reset && mcu_level(P(A, 4))))
    ry_count = (ry_count + 1) % 16;
  ry_clk_last = clk;
}

static int ry_drive(uint8_t p) {
  if (p == P(D, 2))
    return 4095; // a radio IRQ line, driven high
  if (p == P(B, 3))
    return 0; // driven low by something
  if (p != P(A, 2))
    return -1;
  const int row = mcu_level(P(C, 6)) | mcu_level(P(C, 7)) << 1 |
                  mcu_level(P(C, 8)) << 2;
  if (ry_count >= 14)
    return 0; // column not powered: the line sits at ground
  return 2200 + offset(ry_count, row) - press[ry_count * 8 + row] * 8;
}

static void ry_reset(void) {
  ry_count = ry_clk_last = 0;
  ry_has_reset = true;
}

const board_t board_ry = {"ry", ry_usable, ry_drive, ry_changed, ry_reset,
                          16, f4_adc, 14 * 8, NULL, NULL, 0};

// rycountadc: the counter's reset PA4 and clock PA5 held low through
// resistors (only push-pull moves them; their ADC reads near ground)
static int rca_held_fn(uint8_t p) {
  return p == P(A, 4) || p == P(A, 5) ? 0 : -1;
}

const board_t board_rycountadc = {"rycountadc", ry_usable, ry_drive,
                                  ry_changed,   ry_reset,  16,
                                  f4_adc,       14 * 8,    rca_held_fn,
                                  NULL, 0};

//--------------------------------------------------------------------+
// rypower: the ry board with its sensors, 4051 and counter on a supply
// switched by PF7 through a transistor (Attack Shark X68 HE, as its finder
// report shows). The switch pin does not float: the transistor's base holds
// it near 0.7 V, yet the weak pull-up turns the supply on. Pushing it would
// be contention. Supply off: the unpowered chips clamp their pins to ground
// and every sensor input reads 50..110; PB1 floats (as on the real board).
//--------------------------------------------------------------------+
static const uint8_t rp_clamped[] = {
    P(A, 0), P(A, 1), P(A, 2), P(A, 3), P(A, 4),  P(A, 5),  P(A, 6),  P(A, 7),
    P(A, 8), P(A, 10), P(B, 0), P(B, 11), P(B, 13), P(C, 0), P(C, 1), P(C, 2),
    P(C, 3), P(C, 4), P(C, 5), P(C, 6), P(C, 7),  P(C, 8),  P(C, 9),  P(C, 10),
    P(C, 11), P(C, 12), P(C, 13)};

static bool rp_on(void) {
  return pin_mode[P(F, 7)] == SW_MODE_PULL_UP || pin_mode[P(F, 7)] == SW_MODE_HIGH;
}

// USB on the high-speed pair PB14 / PB15 (8 kHz boards): PA11 / PA12 are free
static bool rp_usable(uint8_t p) {
  if (p == P(A, 11) || p == P(A, 12))
    return true;
  return ry_usable(p);
}

static int rp_drive(uint8_t p) {
  if (p == P(F, 7))
    return 870; // transistor base: about 0.7 V whatever the pull
  if (rp_on())
    return ry_drive(p);
  if (p == P(D, 2))
    return 4095;
  if (in_list(p, rp_clamped, sizeof(rp_clamped)))
    return 50 + (p * 7) % 60;
  return -1;
}

static void rp_changed(void) {
  if (!rp_on()) { // no supply: the counter forgets
    ry_count = 0;
    ry_clk_last = 0;
    return;
  }
  ry_changed();
}

const board_t board_rypower = {"rypower", rp_usable, rp_drive, rp_changed,
                               ry_reset, 16, f4_adc, 14 * 8, NULL, NULL, 0};

//--------------------------------------------------------------------+
// rydrive: the Attack Shark X68 HE (RongYuan RY5088) as its finder reports
// show it. The sensors' supply comes on while PA8 (a transistor base, about
// 0.7 V whatever the pull) is pulled up. Supply on: nine ADC inputs read
// about 2400, each the output of an 8:1 multiplexer; the shared select
// PC6 (bit0) PC7 (bit1) PC8 (bit2) is held low through resistors, so both
// weak pulls read 0 and only push-pull moves it. Input i at select s is
// key s * 9 + i (68 keys; the last four channels are not connected and read
// 0). Pressed reads lower. More pins held low through resistors that do
// nothing (decoys); PB12 floats, and pulled down (or driven low) it raises
// every awake input by about 170. Supply off: everything clamped near
// ground (rp_clamped).
//--------------------------------------------------------------------+
static const uint8_t rd_in[9] = {P(A, 2), P(A, 6), P(A, 7), P(B, 0), P(C, 0),
                                 P(C, 1), P(C, 2), P(C, 4), P(C, 5)};
static const uint8_t rd_held[] = {
    P(A, 0),  P(A, 1),  P(A, 3),  P(A, 4),  P(A, 5),  P(A, 10), P(B, 11),
    P(B, 13), P(C, 3),  P(C, 6),  P(C, 7),  P(C, 8),  P(C, 9),  P(C, 10),
    P(C, 11), P(C, 12), P(C, 13)};

static bool rd_on(void) {
  return pin_mode[P(A, 8)] == SW_MODE_PULL_UP || pin_mode[P(A, 8)] == SW_MODE_HIGH;
}

static int rd_held_fn(uint8_t p) {
  return in_list(p, rd_held, sizeof(rd_held)) ? 0 : -1;
}

static int rd_prev, rd_cur;
static uint32_t rd_t;
static const uint8_t rd_sel_pc[3] = {P(C, 6), P(C, 7), P(C, 8)};
static const uint8_t *rd_selp = rd_sel_pc; // bit0..bit2
static int rd_sel(void) {
  return mcu_level(rd_selp[0]) | mcu_level(rd_selp[1]) << 1 |
         mcu_level(rd_selp[2]) << 2;
}

// Key at select s, input i (-1: a grounded multiplexer channel)
static int rd_key_plain(int s, int i) { return s * 9 + i; }
static int (*rd_key)(int s, int i) = rd_key_plain;

// The select the multiplexers show: they settle slowly (sensor behind
// them), for 20 us after a select change they still show the previous one
static int rd_s(void) { return now_us - rd_t < 20 ? rd_prev : rd_sel(); }

static int rd_drive(uint8_t p) {
  if (p == P(A, 8))
    return 870; // transistor base: about 0.7 V whatever the pull
  if (!rd_on())
    return in_list(p, rp_clamped, sizeof(rp_clamped)) ? 50 + (p * 7) % 60 : -1;
  for (int i = 0; i < 9; i++) {
    if (rd_in[i] != p)
      continue;
    const int s = rd_s();
    const int k = rd_key(s, i);
    if (k < 0)
      return -1; // grounded channel: held low through the switch (held())
    if (k >= 68)
      return 0; // multiplexer channel not connected
    const bool shift = pin_mode[P(B, 12)] == SW_MODE_PULL_DOWN ||
                       pin_mode[P(B, 12)] == SW_MODE_LOW;
    return 2400 + offset(s, i) + (shift ? 170 : 0) - press[k] * 8;
  }
  return -1;
}

static void rd_changed(void) {
  const int s = rd_sel();
  if (s != rd_cur) {
    rd_prev = now_us - rd_t < 20 ? rd_prev : rd_cur;
    rd_cur = s;
    rd_t = now_us;
  }
}
static void rd_reset(void) {
  rd_prev = rd_cur = 0;
  rd_t = 0;
  rd_selp = rd_sel_pc;
  rd_key = rd_key_plain;
}

const board_t board_rydrive = {"rydrive", rp_usable, rd_drive, rd_changed,
                               rd_reset,  16,        f4_adc,   68,
                               rd_held_fn, NULL, 0};

//--------------------------------------------------------------------+
// rydriveadc: rydrive with the multiplexer select on ADC pins PA1 (bit0)
// PA4 (bit1) PA5 (bit2), as the X68 HE's report suggests: held low through
// about 370 ohm, so the weak pulls can't move them and their own ADC reads
// ~80 (~117 with the weak pull-up; driven high ~3650 as the resistor pulls
// on the pin). PC6..PC13, PA10, PB11, PB13 held low, connected to nothing.
// PA0 PA3 PC3: another chip on the sensor supply drives them low with a
// spike every fourth reading (they read 230 +- 300, as on the board):
// any push-pull drive on them is contention.
//--------------------------------------------------------------------+
static const uint8_t rda_sel[3] = {P(A, 1), P(A, 4), P(A, 5)};
static const uint8_t rda_held[] = {
    P(A, 1),  P(A, 4),  P(A, 5),  P(A, 10), P(B, 11), P(B, 13), P(C, 6),
    P(C, 7),  P(C, 8),  P(C, 9),  P(C, 10), P(C, 11), P(C, 12), P(C, 13)};
static const uint8_t rda_busy[3] = {P(A, 0), P(A, 3), P(C, 3)};

static int rda_held_fn(uint8_t p) {
  return in_list(p, rda_held, sizeof(rda_held)) ? 0 : -1;
}

static int rda_held_adc(uint8_t p, uint8_t mode) {
  if (!in_list(p, rda_sel, sizeof(rda_sel)))
    return -1;
  switch (mode) {
  case SW_MODE_HIGH:
    return 3650;
  case SW_MODE_LOW:
    return 2;
  case SW_MODE_PULL_UP:
    return 117;
  default:
    return 80;
  }
}

static unsigned rda_n;
static int rda_drive(uint8_t p) {
  if (rd_on() && in_list(p, rda_busy, sizeof(rda_busy)))
    return 80 + (++rda_n % 4 == 0 ? 600 : 0);
  return rd_drive(p);
}

static void rda_reset(void) {
  rd_reset();
  rd_selp = rda_sel;
  rda_n = 0;
}

const board_t board_rydriveadc = {"rydriveadc", rp_usable,   rda_drive,
                                  rd_changed,   rda_reset,   16,
                                  f4_adc,       68,          rda_held_fn,
                                  rda_held_adc, 0};

//--------------------------------------------------------------------+
// rymuxgnd: rydriveadc whose last multiplexer (input PC5) has a grounded
// channel at select 0, where the selects rest: through its ~150 ohm switch
// PC5 then reads near ground, the weak pulls can't move it and a drive
// check passes (driven high it reads ~3230). It must still end up an input
// (never a select), and never be driven while a sensor drives it.
//--------------------------------------------------------------------+
static int rmg_key(int s, int i) {
  if (s == 0 && i == 8)
    return -1;
  const int k = s * 9 + i;
  return k > 8 ? k - 1 : k;
}

static int rmg_held_fn(uint8_t p) {
  if (p == P(C, 5))
    return rd_on() && rd_s() == 0 ? 0 : -1;
  return rda_held_fn(p);
}

static int rmg_held_adc(uint8_t p, uint8_t mode) {
  if (p != P(C, 5))
    return rda_held_adc(p, mode);
  return mode == SW_MODE_HIGH ? 3230 : mode == SW_MODE_PULL_UP ? 12 : 3;
}

static void rmg_reset(void) {
  rda_reset();
  rd_key = rmg_key;
}

const board_t board_rymuxgnd = {"rymuxgnd", rp_usable,  rda_drive,
                                rd_changed, rmg_reset,  16,
                                f4_adc,     68,         rmg_held_fn,
                                rmg_held_adc, 0};

//--------------------------------------------------------------------+
// rysettle: rydriveadc whose sensors take ~20 ms to settle after their
// supply comes on (up to 500 high, every other reading 400 higher still),
// and whose select
// pins PA1 PA4 PA5 (like PA0 PA3 PC3) keep part of the last conversion's
// charge (high source impedance while the chip does not drive them). The
// nine inputs must all be found and the selects accepted; PA0 PA3 PC3 still
// toggle and are left unwatched.
//--------------------------------------------------------------------+
static bool rs_was_on;
static uint32_t rs_t_on;
static unsigned rs_n;

static void rs_changed(void) {
  const bool on = rd_on();
  if (on && !rs_was_on)
    rs_t_on = now_us;
  rs_was_on = on;
  rd_changed();
}

static int rs_drive(uint8_t p) {
  int v = rda_drive(p);
  const uint32_t dt = now_us - rs_t_on;
  if (v > 0 && rd_on() && dt < 20000 && in_list(p, rd_in, sizeof(rd_in)))
    v += (int)(500 * (20000 - dt) / 20000) + (++rs_n & 1 ? 400 : 0);
  return v;
}

static void rs_reset(void) {
  rda_reset();
  rs_was_on = false;
  rs_t_on = 0;
  rs_n = 0;
}

const board_t board_rysettle = {
    "rysettle", rp_usable,   rs_drive,     rs_changed,
    rs_reset,   16,          f4_adc,       68,
    rda_held_fn, rda_held_adc,
    (1u << 0) | (1u << 1) | (1u << 3) | (1u << 4) | (1u << 5) | (1u << 13)};

//--------------------------------------------------------------------+
// ryrows: the Attack Shark X68 HE as its board photos show it (no
// multiplexer, no counter). 68 linear Hall sensors in five rows; each row's
// supply is switched by a P-MOSFET whose gate an NPN pulls low, the NPN's
// base fed from a chip pin through a resistor: PC6 PC7 PC8 PC9 (15, 15, 15,
// 14 keys) and PA8 (the bottom row, 9 keys on ch 2 6 7 8 10 11 12 14 15).
// The base holds the pin low whatever the pull (held(): it reads low), yet
// the weak pull-up (or push-pull high) powers the row: it comes up over
// ~150 us and dies away over ~120 us after the pin lets go. The outputs of
// a column's sensors are wired together on one ADC input (ch 0..8, 10..15;
// PB1 / ch9 floats): powered ones read ~2400 at rest (lower pressed), two
// rows on at once read the average, an input with no powered sensor reads
// 50..110 and keeps part of the last conversion (ghost_fn). PC10..PC13,
// PB11, PB13, PA10 held low by resistors, connected to nothing. PB12
// floats; pulled down it raises every powered sensor by ~170.
//--------------------------------------------------------------------+
#define RR_ON_US 150
#define RR_OFF_US 120
static const uint8_t rr_row[5] = {P(C, 6), P(C, 7), P(C, 8), P(C, 9), P(A, 8)};
static const uint8_t rr_ch[15] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15};
static const uint8_t rr_held[] = {P(C, 6),  P(C, 7),  P(C, 8),  P(C, 9),
                                  P(A, 8),  P(C, 10), P(C, 11), P(C, 12),
                                  P(C, 13), P(B, 11), P(B, 13), P(A, 10)};
static int rr_key[5][15]; // key at row r, column c (-1: none)
static bool rr_on[5];
static uint32_t rr_t[5];
static int rr_lvl0[5]; // power (per mille) when the row last switched
int fake_row_pushed;

static int rr_held_fn(uint8_t p) {
  return in_list(p, rr_held, sizeof(rr_held)) ? 0 : -1;
}

// How far row r's supply is up, per mille
static int rr_level(int r) {
  const int dt = (int)(now_us - rr_t[r]);
  if (fake_real.tail_us) {
    // Exponential: never quite there (per mille, rounded to nearest)
    const double k = fake_exp_neg((double)dt / fake_real.tail_us);
    const double v = rr_on[r] ? 1000 - (1000 - rr_lvl0[r]) * k : rr_lvl0[r] * k;
    return (int)(v + 0.5);
  }
  const int v = rr_on[r] ? rr_lvl0[r] + dt * 1000 / RR_ON_US
                         : rr_lvl0[r] - dt * 1000 / RR_OFF_US;
  return v < 0 ? 0 : v > 1000 ? 1000 : v;
}

static void rr_changed(void) {
  for (int r = 0; r < 5; r++) {
    const uint8_t m = pin_mode[rr_row[r]];
    fake_row_pushed += m == SW_MODE_HIGH || m == SW_MODE_LOW;
    const bool on = m == SW_MODE_PULL_UP || m == SW_MODE_HIGH;
    if (on != rr_on[r]) {
      rr_lvl0[r] = rr_level(r);
      rr_on[r] = on;
      rr_t[r] = now_us;
    }
  }
}

static void rr_reset(void) {
  int k = 0;
  for (int r = 0; r < 5; r++) {
    rr_on[r] = false;
    rr_t[r] = 0;
    rr_lvl0[r] = 0;
    for (int c = 0; c < 15; c++) {
      const uint8_t ch = rr_ch[c];
      const bool has = r < 3 || (r == 3 && ch != 13) ||
                       (r == 4 && (ch == 2 || (ch >= 6 && ch <= 8) ||
                                   (ch >= 10 && ch <= 12) || ch >= 14));
      rr_key[r][c] = has ? k++ : -1;
    }
  }
}

static int rr_offset(int r, int c) {
  return offset(r, c) * (fake_real.spread ? fake_real.spread : 100) / 100;
}

// Column c: its sensors' power (per mille, summed) and their reading
static int rr_column(int c, int *power) {
  const bool shift = pin_mode[P(B, 12)] == SW_MODE_PULL_DOWN ||
                     pin_mode[P(B, 12)] == SW_MODE_LOW;
  const uint8_t p = f4_adc[rr_ch[c]];
  const int idle = 50 + (p * 7) % 60;
  int acc = 0;
  *power = 0;
  for (int r = 0; r < 5; r++) {
    const int k = rr_key[r][c];
    if (k < 0)
      continue;
    const int lvl = rr_level(r);
    const int travel = fake_real.travel ? fake_real.travel : 800;
    const int v = 2400 + rr_offset(r, c) + (shift ? 170 : 0) -
                  press[k] * travel / 100 - fake_real.led;
    acc += lvl * (v - idle);
    *power += lvl;
  }
  return idle + acc / (*power > 1000 ? *power : 1000);
}

// A key's raw reading at rest with its row powered (what the finder saves)
int fake_ryrows_rest(int key) {
  for (int r = 0; r < 5; r++)
    for (int c = 0; c < 15; c++)
      if (rr_key[r][c] == key)
        return 2400 + rr_offset(r, c);
  return 0;
}

static int rr_drive(uint8_t p) {
  for (int c = 0; c < 15; c++)
    if (f4_adc[rr_ch[c]] == p) {
      int power;
      const int v = rr_column(c, &power);
      return power >= 500 ? v + fake_noise(fake_real.noise_sd) : v;
    }
  return -1;
}

static bool rr_ghost(uint8_t ch) {
  for (int c = 0; c < 15; c++)
    if (rr_ch[c] == ch) {
      int power;
      rr_column(c, &power);
      return power < 500;
    }
  return false;
}

const board_t board_ryrows = {"ryrows",   rp_usable,  rr_drive, rr_changed,
                              rr_reset,   16,         f4_adc,   68,
                              rr_held_fn, NULL,       0,        rr_ghost};

//--------------------------------------------------------------------+
// noreset: the same with the reset not reachable, random phase
//--------------------------------------------------------------------+
static void nr_reset(void) {
  ry_count = rand() % 16;
  ry_clk_last = 0;
  ry_has_reset = false;
}

static int nr_drive(uint8_t p) {
  if (p == P(A, 4))
    return -1;
  return ry_drive(p);
}

const board_t board_noreset = {"noreset", ry_usable, nr_drive, ry_changed,
                               nr_reset, 16, f4_adc, 14 * 8, NULL, NULL, 0};

void fake_set_phase(int phase) { ry_count = phase % 16; }

//--------------------------------------------------------------------+
// v2: 4051 select, 9 inputs
//--------------------------------------------------------------------+
static const uint8_t v2_ch[9] = {3, 4, 5, 6, 7, 14, 15, 8, 9};

static int v2_drive(uint8_t p) {
  for (int i = 0; i < 9; i++)
    if (f4_adc[v2_ch[i]] == p) {
      const int sel = mcu_level(P(C, 1)) | mcu_level(P(C, 2)) << 1 |
                      mcu_level(P(C, 3)) << 2;
      return 2400 + offset(sel, i) + press[sel * 9 + i] * 7;
    }
  return -1;
}
static void v2_changed(void) {}
static void v2_reset(void) {}

const board_t board_v2 = {"v2", ry_usable, v2_drive, v2_changed, v2_reset,
                          16, f4_adc, 8 * 9, NULL, NULL, 0};

//--------------------------------------------------------------------+
// keychron: 74HC164 chain + one ADC per row + sensor power
//--------------------------------------------------------------------+
static uint32_t kc_q;
static int kc_clk_last;
static const uint8_t kc_rows[6] = {P(C, 0), P(C, 1), P(C, 2),
                                   P(C, 3), P(A, 0), P(A, 1)};

static bool kc_usable(uint8_t p) {
  static const uint8_t no[] = {P(A, 11), P(A, 12), P(A, 13),
                               P(A, 14), P(C, 14), P(C, 15)};
  return port_ok(p) && !in_list(p, no, sizeof(no));
}

static void kc_changed(void) {
  const bool mr = mcu_level(P(D, 2)); // active low
  if (!mr)
    kc_q = 0;
  const int clk = mcu_level(P(B, 5));
  if (clk && !kc_clk_last && mr)
    kc_q = ((kc_q << 1) | (uint32_t)mcu_level(P(B, 3))) & 0xFFFF;
  kc_clk_last = clk;
}

static int kc_drive(uint8_t p) {
  if (p == P(B, 0))
    return 0; // USB power sense, driven low while USB is present
  if (p == P(A, 9) || p == P(A, 10))
    return p == P(A, 9) ? 4095 : 0; // mode switch on Cable
  for (int r = 0; r < 6; r++) {
    if (kc_rows[r] != p)
      continue;
    if (!mcu_level(P(C, 13)))
      return -1; // sensors off: the row floats
    int n = 0, sum = 0;
    for (int c = 0; c < 15; c++)
      if (kc_q >> c & 1) {
        n++;
        sum += 3000 + offset(c, r) - press[c * 6 + r] * 9;
      }
    return n ? sum / n : -1;
  }
  return -1;
}

static void kc_reset(void) { kc_q = 0x5A5A; kc_clk_last = 0; }

const board_t board_keychron = {"keychron", kc_usable, kc_drive, kc_changed,
                                kc_reset, 16, f4_adc, 15 * 6, NULL, NULL, 0};

//--------------------------------------------------------------------+
// v1: one-hot column lines (active low), 5 rows
//--------------------------------------------------------------------+
static const uint8_t v1_cols[15] = {
    P(A, 8),  P(A, 9),  P(A, 10), P(A, 11), P(A, 12), P(A, 15), P(C, 10), P(C, 11),
    P(C, 12), P(D, 2),  P(B, 3),  P(B, 4),  P(B, 5),  P(B, 6),  P(B, 7)};
static const uint8_t v1_rows[5] = {P(A, 3), P(A, 2), P(A, 1), P(A, 0), P(A, 7)};

static bool v1_usable(uint8_t p) {
  static const uint8_t no[] = {P(A, 13), P(A, 14), P(B, 14),
                               P(B, 15), P(C, 14), P(C, 15)};
  return port_ok(p) && !in_list(p, no, sizeof(no));
}

static int v1_drive(uint8_t p) {
  if (p == P(B, 1))
    return 1650; // a supply monitor
  if (p == P(C, 9))
    return 0; // LED data line, held by the LED chain
  for (int r = 0; r < 5; r++) {
    if (v1_rows[r] != p)
      continue;
    int n = 0, sum = 0;
    for (int c = 0; c < 15; c++)
      if (!mcu_level(v1_cols[c])) {
        n++;
        sum += 2000 + offset(c, r) + press[c * 5 + r] * 8;
      }
    return n ? sum / n : -1;
  }
  return -1;
}

const board_t board_v1 = {"v1", v1_usable, v1_drive, v2_changed, v2_reset,
                          16, f4_adc, 15 * 5, NULL, NULL, 0};

//--------------------------------------------------------------------+
// woot80: 6 x 16:1, shared address, enable per mux, input per mux
//--------------------------------------------------------------------+
static const uint8_t w_addr[4] = {P(A, 8), P(A, 9), P(A, 10), P(A, 11)};
static const uint8_t w_en[6] = {P(B, 14), P(B, 15), P(C, 6),
                                P(C, 7),  P(C, 8),  P(C, 9)};
static const uint8_t w_in[6] = {P(A, 0), P(A, 1), P(A, 2),
                                P(C, 1), P(C, 5), P(C, 4)};

static bool w_usable(uint8_t p) {
  static const uint8_t no[] = {P(A, 3),  P(A, 5),  P(B, 0),  P(B, 1),
                               P(B, 5),  P(B, 10), P(B, 11), P(B, 12),
                               P(B, 13), P(C, 0),  P(C, 2),  P(C, 3),
                               P(C, 10), P(A, 13), P(A, 14)};
  return port_ok(p) && !in_list(p, no, sizeof(no));
}

static int w_drive(uint8_t p) {
  for (int m = 0; m < 6; m++) {
    if (w_in[m] != p)
      continue;
    if (mcu_level(w_en[m]))
      return -1; // disabled: output off
    int a = 0;
    for (int b = 0; b < 4; b++)
      a |= mcu_level(w_addr[b]) << b;
    if (a == 15)
      return -1; // channel 15 not connected
    const int k = m * 15 + a;
    const int sign = (k % 3) ? 1 : -1; // magnets either way round
    return 2048 + offset(m, a) / 3 + sign * press[k] * 9;
  }
  return -1;
}

const board_t board_woot80 = {"woot80", w_usable, w_drive, v2_changed,
                              v2_reset, 16, f4_adc, 6 * 15, NULL, NULL, 0};

//--------------------------------------------------------------------+
// bank: 4 x 16:1 muxes on one input, enables active low
//--------------------------------------------------------------------+
static const uint8_t b_en[4] = {P(B, 0), P(B, 1), P(B, 2), P(B, 3)};
static const uint8_t b_addr[4] = {P(C, 6), P(C, 7), P(C, 8), P(C, 9)};

static int b_drive(uint8_t p) {
  if (p != P(A, 0))
    return -1;
  int a = 0;
  for (int b = 0; b < 4; b++)
    a |= mcu_level(b_addr[b]) << b;
  int n = 0, sum = 0;
  for (int m = 0; m < 4; m++)
    if (!mcu_level(b_en[m])) {
      n++;
      sum += 1800 + offset(m, a) + press[m * 16 + a] * 8;
    }
  return n ? sum / n : -1;
}

const board_t board_bank = {"bank", ry_usable, b_drive, v2_changed, v2_reset,
                            16, f4_adc, 4 * 16, NULL, NULL, 0};

//--------------------------------------------------------------------+
// he16: libhmk he16 style. One 8:1 multiplexer selected by PC13 PC14 PC15
// (the 32 kHz crystal pins used as GPIO: no crystal on this board), two
// inputs PA2 PA3, 16 keys. USB on PA11 / PA12. Pressed reads lower.
//--------------------------------------------------------------------+
static bool he_usable(uint8_t p) {
  static const uint8_t no[] = {P(A, 11), P(A, 12), P(A, 13), P(A, 14)};
  return port_ok(p) && !in_list(p, no, sizeof(no));
}

static int he_drive(uint8_t p) {
  if (p != P(A, 2) && p != P(A, 3))
    return -1;
  const int in = p == P(A, 3);
  const int sel = mcu_level(P(C, 13)) | mcu_level(P(C, 14)) << 1 |
                  mcu_level(P(C, 15)) << 2;
  return 2300 + offset(sel, in) - press[sel * 2 + in] * 8;
}

const board_t board_he16 = {"he16", he_usable, he_drive, v2_changed,
                            v2_reset, 16, f4_adc, 16, NULL, NULL, 0};

//--------------------------------------------------------------------+

void reset_chip(const board_t *b) {
  now_us = 0;
  board = b;
  adc_last = 0;
  memset(pin_mode, SW_MODE_FLOAT, sizeof(pin_mode));
  memset(press, 0, sizeof(press));
  contention = forbidden = 0;
  drive_tests = brief_fights = 0;
  b->reset();
  b->changed();
}

//--------------------------------------------------------------------+
// nuphy: NuPhy Air75 HE style. Two ADS7953-type SPI ADCs (bus 0: SCK PA5,
// MISO PA6, MOSI PA7; bus 1: SCK PB3, MISO PB4, MOSI PB5), shared chip
// select PC4 (active low), 8:1 muxes in front of them selected by PA0 PA1
// PA3 (shared). Keys on channels 0..5 of each ADC, 8 positions: 96 keys.
//--------------------------------------------------------------------+
typedef struct {
  uint8_t sck, mosi, miso;
  int last_sck;
  uint16_t in, out;
  int bits;
  uint8_t prog;
  uint16_t result;
} fads_t;

static fads_t ads[2];
static int ads_cs_last = 1;

static int np_pos(void) {
  return mcu_level(P(A, 0)) | mcu_level(P(A, 1)) << 1 | mcu_level(P(A, 3)) << 2;
}

static uint16_t np_convert(int bus, uint8_t ch) {
  int v = 0; // unconnected channels sit at ground
  if (ch < 6) {
    const int pos = np_pos();
    v = 1900 + offset(bus * 8 + pos, ch) + press[bus * 48 + pos * 6 + ch] * 8;
  }
  return (uint16_t)((ch & 15) << 12 | (v & 0xFFF));
}

static void np_changed(void) {
  const int cs = mcu_level(P(C, 4));
  for (int b = 0; b < 2; b++) {
    fads_t *a = &ads[b];
    const int sck = mcu_level(a->sck);
    if (!cs && ads_cs_last) { // frame starts: present the waiting result
      a->bits = 0;
      a->in = 0;
      a->out = a->result;
    }
    if (!cs && sck && !a->last_sck) { // rising: data in
      a->in = (uint16_t)(a->in << 1 | mcu_level(a->mosi));
      a->bits++;
    }
    if (!cs && !sck && a->last_sck) // falling: next bit out
      a->out = (uint16_t)(a->out << 1);
    if (cs && !ads_cs_last && a->bits >= 16) { // frame ends
      // this frame converted the channel programmed in the last one; the
      // result goes out in the next frame (two frames after the command)
      a->result = np_convert(b, a->prog);
      if ((a->in >> 12) == 1)
        a->prog = (a->in >> 7) & 15;
    }
    a->last_sck = sck;
  }
  ads_cs_last = cs;
}

static int np_drive(uint8_t p) {
  for (int b = 0; b < 2; b++)
    if (p == ads[b].miso)
      return mcu_level(P(C, 4)) ? -1 : ((ads[b].out >> 15) & 1) * 4095;
  if (p == P(F, 6) || p == P(F, 7))
    return 4095; // LED I2C, pulled up on the board
  return -1;
}

static bool np_usable(uint8_t p) {
  static const uint8_t no[] = {P(A, 13), P(A, 14), P(B, 14),
                               P(B, 15), P(C, 14), P(C, 15)};
  return port_ok(p) && !in_list(p, no, sizeof(no));
}

static void np_reset(void) {
  memset(ads, 0, sizeof(ads));
  ads[0].sck = P(A, 5), ads[0].miso = P(A, 6), ads[0].mosi = P(A, 7);
  ads[1].sck = P(B, 3), ads[1].miso = P(B, 4), ads[1].mosi = P(B, 5);
  ads_cs_last = 1;
}

const board_t board_nuphy = {"nuphy", np_usable, np_drive, np_changed,
                             np_reset, 16, f4_adc, 96, NULL, NULL, 0};
