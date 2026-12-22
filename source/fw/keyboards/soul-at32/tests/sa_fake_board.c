/*
 * Pretend AT32F405 keyboards for the Soul AT32 PC tests. See sa_fake_board.h.
 */
#include "sa_fake_board.h"
#include "sa_fake_leds.h"

#include <stdio.h>
#include <string.h>

extern int failures;

//--------------------------------------------------------------------+
// Pretend chip
//--------------------------------------------------------------------+

uint8_t pin_mode[96];
int ext[96];  // -1 = nothing drives it, else the level something else drives
int contention, forbidden;
uint8_t page[SA_PAGE_SIZE];
int commits;
uint32_t now_us;

static bool forbidden_pin(uint8_t p) {
  return p == SA_PIN(0, 11) || p == SA_PIN(0, 12) || p == SA_PIN(0, 13) ||
         p == SA_PIN(0, 14) || p == SA_PIN(1, 14) || p == SA_PIN(1, 15) ||
         p == SA_PIN(2, 14) || p == SA_PIN(2, 15) ||
         (p >= SA_PIN(5, 0) && !(p >= SA_PIN(5, 4) && p <= SA_PIN(5, 7)));
}

static int level(uint8_t p) {
  if (ext[p] >= 0)
    return ext[p];
  switch (pin_mode[p]) {
  case SA_MODE_PULL_UP:
  case SA_MODE_HIGH:
    return 1;
  default:
    return 0;
  }
}

const model_t *model;

static uint32_t pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return pin_epoch; }
uint32_t sa_hw_cycles(void) { return now_us; }

void sa_hw_pin_mode(uint8_t p, uint8_t mode) {
  pin_epoch++;
  if (forbidden_pin(p))
    forbidden++;
  if ((mode == SA_MODE_LOW || mode == SA_MODE_HIGH) && ext[p] >= 0)
    contention++;
  pin_mode[p] = mode;
  model->changed();
  leds_pins_changed();
}

void sa_hw_pin_write(uint8_t p, bool lv) {
  pin_epoch++;
  if (forbidden_pin(p))
    forbidden++;
  if (pin_mode[p] != SA_MODE_LOW && pin_mode[p] != SA_MODE_HIGH) {
    printf("FAIL: write to pin %u that is not an output\n", p);
    failures++;
  }
  if (ext[p] >= 0)
    contention++;
  pin_mode[p] = lv ? SA_MODE_HIGH : SA_MODE_LOW;
  model->changed();
  leds_pins_changed();
}

bool sa_hw_pin_read(uint8_t p) {
  if (forbidden_pin(p))
    forbidden++;
  // PA10 with its pull-up: the LED input says (its supply on or off)
  const int led = ext[p] < 0 ? leds_pin_level(p) : -1;
  return led >= 0 ? led : level(p);
}

// A microsecond push-pull pulse, read back, float: does the pin follow?
// Against a level something else drives it is a brief fight (counted)
int drive_tests, brief_fights;
bool sa_hw_drive_test(uint8_t p, bool lv) {
  if (forbidden_pin(p))
    forbidden++;
  drive_tests++;
  bool follows = true;
  if (ext[p] >= 0) {
    brief_fights++;
    follows = ext[p] == (int)lv;
  }
  pin_mode[p] = lv ? SA_MODE_HIGH : SA_MODE_LOW;
  model->changed();
  pin_mode[p] = SA_MODE_FLOAT;
  model->changed();
  leds_pins_changed();
  return follows;
}

// Several pins driven at once (soul_at32_hw.h): each pin another chip
// drives is a brief fight (counted); one that does not follow floats them all
// before anything is sampled
int drive_samples;
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  drive_samples++;
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++) {
    const uint8_t p = pins[i];
    const int lv = (levels >> i) & 1;
    if (forbidden_pin(p))
      forbidden++;
    if (ext[p] >= 0)
      brief_fights++;
    if (ext[p] < 0 || ext[p] == lv)
      ok |= (uint8_t)(1u << i);
    pin_mode[p] = lv ? SA_MODE_HIGH : SA_MODE_LOW;
  }
  model->changed();
  now_us += 1;
  if (ok == (uint8_t)((1u << npins) - 1)) {
    now_us += settle_us;
    for (uint8_t c = 0; c < nch; c++) {
      uint32_t sum = 0;
      for (uint8_t s = 0; s < samples; s++)
        sum += sa_hw_adc(ch[c]);
      avg[c] = (uint16_t)(sum / samples);
    }
  }
  for (uint8_t i = 0; i < npins; i++)
    pin_mode[pins[i]] = SA_MODE_FLOAT;
  model->changed();
  return ok;
}

// A channel whose pin another chip drives with a changing level (-1: none)
int noisy_ch = -1;
uint16_t sa_hw_adc(uint8_t ch) {
  if (ch == noisy_ch)
    return (uint16_t)(now_us++ & 1 ? 3000 : 100);
  // A pin nothing else drives reads its weak pull's rail
  static const uint8_t pin[16] = {0,  1,  2,  3,  4,  5,  6,  7,
                                  16, 17, 32, 33, 34, 35, 36, 37};
  if (ch < 16 && ext[pin[ch]] < 0) {
    if (pin_mode[pin[ch]] == SA_MODE_PULL_UP)
      return 4095;
    if (pin_mode[pin[ch]] == SA_MODE_PULL_DOWN)
      return 0;
  }
  return model->adc(ch);
}
// How many waits of each length (0..255 us) the firmware asked for
int delay_count[256];
void sa_hw_delay_us(uint32_t us) {
  if (us < 256)
    delay_count[us]++;
  now_us += us;
}
const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)page; }
bool sa_hw_page_erase(void) {
  memset(page, 0xFF, sizeof(page));
  return true;
}
bool sa_hw_page_write(const void *d, uint32_t len) {
  memset(page, 0xFF, sizeof(page));
  memcpy(page, d, len);
  return true;
}
void sa_hw_after_commit(const sa_block_t *b) {
  (void)b;
  commits++;
}
uint8_t wire_page[SA_PAGE_SIZE];
const uint8_t *sa_hw_wire_page(void) { return wire_page; }
bool sa_hw_wire_erase(void) {
  memset(wire_page, 0xFF, sizeof(wire_page));
  return true;
}
bool sa_hw_wire_write(const void *d, uint32_t len) {
  memset(wire_page, 0xFF, sizeof(wire_page));
  memcpy(wire_page, d, len);
  return true;
}
bool sa_hw_lext(void) { return true; } // PC14 / PC15 stay off limits
int finder_polls;
void (*finder_poll_hook)(void);
void sa_hw_finder_poll(void) {
  finder_polls++;
  if (finder_poll_hook)
    finder_poll_hook();
}
uint8_t sa_hw_usb_port(void) { return SA_USB_FS; }
// Full speed: 1000 Hz, whatever is saved; 930 key reads a second
void sa_hw_usb_rate(uint8_t *out) {
  out[0] = 1;
  out[1] = 1;
  out[2] = 930 & 0xFF;
  out[3] = 930 >> 8;
}
bool sa_hw_hext(void) { return true; }
uint16_t sa_hw_flash_kb(void) { return 256; }
uint8_t sa_hw_vendor(void) { return model == &board_ml60 ? 1 : 0; }
int leaves = -1;
void sa_hw_leave(uint8_t mode) { leaves = mode; }

//--------------------------------------------------------------------+
// Board 1: RongYuan-style. One ADC input (PA2), 3 row-select pins on a
// 4051 (PC6, PC7, PC8), a CD4017-style column counter (reset PA4 active
// high, clock PA5 rising). 14 columns x 8 rows. A pressed key reads LOWER.
// PD2 is a radio IRQ line the radio drives high; PB3 is driven low.
//--------------------------------------------------------------------+

static int r_count, r_clock_last;
int r_press[R_COLS][R_ROWS]; // 0..100 % travel

static void r_changed(void) {
  if (level(SA_PIN(0, 4)))
    r_count = 0;
  const int clk = level(SA_PIN(0, 5));
  if (clk && !r_clock_last && !level(SA_PIN(0, 4)))
    r_count = (r_count + 1) % 16;
  r_clock_last = clk;
}

static uint16_t r_adc(uint8_t ch) {
  if (ch != 2)
    return (uint16_t)(1000 + ch * 37); // floating inputs: something
  const int row = level(SA_PIN(2, 6)) | level(SA_PIN(2, 7)) << 1 |
                  level(SA_PIN(2, 8)) << 2;
  if (r_count >= R_COLS)
    return 0; // column not powered
  // About 2200 at rest (every sensor a little different, as real ones are),
  // 800 lower at the bottom, a little wobble
  const int rest = 2200 + ((r_count * 7 + row * 13) % 40) * 3 - 60;
  return (uint16_t)(rest - r_press[r_count][row] * 8 + ((now_us / 7) % 3));
}

const model_t board_ry = {"rongyuan", r_changed, r_adc};

//--------------------------------------------------------------------+
// Board 2: MadLions V2-style. 9 ADC inputs, 3 select pins (PC1..PC3) on
// 4051s, no counter. A pressed key reads HIGHER.
//--------------------------------------------------------------------+

const uint8_t v2_inputs[9] = {3, 4, 5, 6, 7, 14, 15, 8, 9};
int v2_press[8][9];

static void v2_changed(void) {}

static uint16_t v2_adc(uint8_t ch) {
  const int sel = level(SA_PIN(2, 1)) | level(SA_PIN(2, 2)) << 1 |
                  level(SA_PIN(2, 3)) << 2;
  for (int i = 0; i < 9; i++)
    if (v2_inputs[i] == ch)
      return (uint16_t)(2400 + ((sel * 11 + i * 5) % 30) * 4 - 60 +
                        v2_press[sel][i] * 7 + ((now_us / 5) % 3));
  return 3000;
}

const model_t board_v2 = {"madlions-v2", v2_changed, v2_adc};

//--------------------------------------------------------------------+
// Board 3: MAD Light 60 HE, from its stock firmware's tables and a finder
// report off a real one. 9 ADC inputs, 3 select pins (PB3..PB5) on 4051s. Its
// 61 sensors all rest within ~150 counts of each other, so a select pin only
// moves an input by 20..100. A multiplexer place with no sensor keeps what
// the input read before it and drifts. PA4, PB0 and PC4 are ADC pins that are
// no sensors: PC4 jumps by 1100. A pressed key reads LOWER.
//--------------------------------------------------------------------+

const uint8_t ml60_inputs[9] = {9, 15, 0, 1, 2, 3, 5, 6, 7};
int ml60_press[8][9];
// One bit per input (bit 0 = ml60_inputs[0]) and select address: a sensor
static const uint16_t ml60_wired[8] = {0x1EE, 0x17F, 0x07F, 0x1FF,
                                       0x0EF, 0x17E, 0x1EF, 0x17F};
static int32_t ml60_held[9]; // what each input's wire carries, x 16
static uint32_t ml60_seed;

static int ml60_rand(int n) {
  ml60_seed = ml60_seed * 1103515245u + 12345u;
  return (int)((ml60_seed >> 16) % (uint32_t)n);
}

static uint16_t ml60_adc(uint8_t ch) {
  now_us += 4; // a conversion takes time
  const int sel = level(SA_PIN(1, 3)) | level(SA_PIN(1, 4)) << 1 |
                  level(SA_PIN(1, 5)) << 2;
  for (int i = 0; i < 9; i++) {
    if (ml60_inputs[i] != ch)
      continue;
    if ((ml60_wired[sel] >> i) & 1)
      ml60_held[i] = 16 * (2660 + ((sel * 37 + i * 53) % 97) + (sel & 3) * 20 -
                           ml60_press[sel][i] * 10);
    else
      ml60_held[i] += (16 * 2820 - ml60_held[i]) / 4096 + 1;
    return (uint16_t)(ml60_held[i] / 16 + ml60_rand(6));
  }
  if (ch == 14)
    return (uint16_t)(ml60_rand(12) ? 250 + ml60_rand(60) : 1350);
  if (ch == 8)
    return (uint16_t)(2230 + ml60_rand(150));
  if (ch == 4)
    return (uint16_t)(2950 + ml60_rand(78));
  return (uint16_t)(3000 + ml60_rand(900)); // floating
}

const model_t board_ml60 = {"mad-light-60", v2_changed, ml60_adc};

void reset_chip(const model_t *m) {
  model = m;
  memset(pin_mode, SA_MODE_FLOAT, sizeof(pin_mode));
  for (int i = 0; i < 96; i++)
    ext[i] = -1;
  // USB pins have the PC on them; the crystal drives its pins
  ext[SA_PIN(0, 11)] = ext[SA_PIN(0, 12)] = 0;
  ext[SA_PIN(1, 14)] = ext[SA_PIN(1, 15)] = 0;
  // Sensor / multiplexer outputs are driven by the sensors
  if (m == &board_ry)
    ext[SA_PIN(0, 2)] = 1;
  if (m == &board_v2)
    for (int i = 0; i < 9; i++) {
      static const uint8_t pin[16] = {0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 32, 33, 34, 35, 36, 37};
      ext[pin[v2_inputs[i]]] = 1;
    }
  if (m == &board_ml60) {
    static const uint8_t held[] = {SA_PIN(0, 0), SA_PIN(0, 1), SA_PIN(0, 2),
                                   SA_PIN(0, 3), SA_PIN(0, 4), SA_PIN(0, 5),
                                   SA_PIN(0, 6), SA_PIN(0, 7), SA_PIN(1, 0),
                                   SA_PIN(1, 1), SA_PIN(2, 5)};
    for (uint32_t i = 0; i < sizeof(held); i++)
      ext[held[i]] = 1;
    ext[SA_PIN(2, 4)] = 0;
    ext[SA_PIN(1, 11)] = 0; // not on this chip's package
    for (int i = 0; i < 9; i++)
      ml60_held[i] = 16 * 2700;
    ml60_seed = 1;
    memset(ml60_press, 0, sizeof(ml60_press));
  }
  contention = forbidden = 0;
  drive_tests = brief_fights = drive_samples = 0;
  noisy_ch = -1;
  memset(page, 0xFF, sizeof(page));
  memset(wire_page, 0xFF, sizeof(wire_page));
  commits = 0;
  r_count = r_clock_last = 0;
  memset(r_press, 0, sizeof(r_press));
  memset(v2_press, 0, sizeof(v2_press));
  leds_reset();
  sl_test_reset();
}

void fake_press(uint16_t site, int pct) {
  const int st = SA_SITE_STEP(site), a = SA_SITE_ADDR(site), in = SA_SITE_INPUT(site);
  if (model == &board_ry && st < R_COLS && a < R_ROWS && in == 0)
    r_press[st][a] = pct;
  else if (model == &board_v2 && st == 0 && a < 8 && in < 9)
    v2_press[a][in] = pct;
  else if (model == &board_ml60 && st == 0 && a < 8 && in < 9)
    ml60_press[a][in] = pct;
}

// The pretend LED chain and light page, with the firmware's lighting
#include "sa_fake_leds.c"
