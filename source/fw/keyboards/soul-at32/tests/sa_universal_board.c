/*
 * The universal finder's pretend boards (fw/tests/finder/fake.c: RongYuan
 * (also behind a switched sensor supply, and as the Attack Shark X68 HE
 * whose multiplexer select only moves push-pull, also with sensors that
 * settle slowly and ADC inputs that keep the last channel's charge, and
 * as the X68's board shows it: one power switch per row, no multiplexer),
 * MadLions V1 / V2, Keychron 74HC164, Wooting 80HE, bank select, a counter
 * without reset, NuPhy, libhmk he16) as AT32F405 keyboards for Soul AT32
 * (src/soul_at32.c, include/soul_at32_hw.h). Used by sa_universal_test.c and
 * sa_ubridge.c.
 *
 * fake.c implements the sw_hw_* chip port itself; here its functions are
 * renamed fk_* and soul_at32.c's own sw_hw_* (which go through sa_hw_*) sit
 * on top, so everything the firmware does reaches the pretend board through
 * the same calls as on the chip.
 *
 * The board's forbidden pins (fake.c usable()) count every touch, as before.
 * The firmware only knows its own rule (SWD, the USB pair in use, PC14 / PC15
 * while the 32 kHz crystal runs); a board's other forbidden pins come from
 * the program (SCAN op 5), as they would from a board profile.
 */
#define sw_hw_pin_mode fk_pin_mode
#define sw_hw_pin_write fk_pin_write
#define sw_hw_pin_read fk_pin_read
#define sw_hw_adc fk_adc
#define sw_hw_delay_us fk_delay_us
#define sw_hw_pin_usable fk_pin_usable
#define sw_hw_adc_pin fk_adc_pin
#define sw_hw_adc_channels fk_adc_channels
#define sw_hw_poll fk_poll
#define sw_hw_find_ram fk_find_ram
#define sw_hw_drive_test fk_drive_test
#define sw_hw_drive_adc fk_drive_adc
#include "../../../tests/finder/fake.c"
#undef sw_hw_pin_mode
#undef sw_hw_pin_write
#undef sw_hw_pin_read
#undef sw_hw_adc
#undef sw_hw_delay_us
#undef sw_hw_pin_usable
#undef sw_hw_adc_pin
#undef sw_hw_adc_channels
#undef sw_hw_poll
#undef sw_hw_find_ram
#undef sw_hw_drive_test
#undef sw_hw_drive_adc

#include "sa_universal_board.h"
#include "sa_fake_leds.h"

uint8_t ub_page[SA_PAGE_SIZE], ub_wire_page[SA_PAGE_SIZE];
int ub_commits, ub_polls, ub_leaves = -1;
void (*ub_poll_hook)(void);

static uint32_t ub_pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return ub_pin_epoch; }
uint32_t sa_hw_cycles(void) { return now_us; }
void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  ub_pin_epoch++;
  fk_pin_mode(pin, mode);
  leds_pins_changed();
}
void sa_hw_pin_write(uint8_t pin, bool level) {
  ub_pin_epoch++;
  fk_pin_write(pin, level);
  leds_pins_changed();
}
// Pins another chip holds at 0 / 1 (ub_hold; -1 = not held): read as that
// level while the chip only listens, and a drive check against it fails
int8_t ub_held[SW_MAX_PINS];
void ub_hold(uint8_t pin, int level) {
  if (pin < SW_MAX_PINS)
    ub_held[pin] = (int8_t)(level < 0 ? -1 : level != 0);
}
bool sa_hw_pin_read(uint8_t pin) {
  if (pin < SW_MAX_PINS && ub_held[pin] >= 0 &&
      pin_mode[pin] != SW_MODE_HIGH && pin_mode[pin] != SW_MODE_LOW)
    return ub_held[pin];
  // PA10 with its pull-up, nothing on the board driving it: the LED input
  // says (its supply on or off)
  const int led = pin < SW_MAX_PINS && board->drive(pin) < 0 ? leds_pin_level(pin) : -1;
  if (led >= 0)
    return led;
  return fk_pin_read(pin);
}
// Channels another chip drives up and down by about 490 counts (the X68's
// PA0 PA3 PC3 with its sensor power on): bit per channel, 0 = none. On
// rydrive only while its sensor power is on.
uint16_t ub_noisy;
uint16_t sa_hw_adc(uint8_t channel) {
  const uint16_t v = fk_adc(channel);
  if (!((ub_noisy >> channel) & 1) || (board == &board_rydrive && !rd_on()))
    return v;
  static uint32_t n;
  n = n * 1103515245u + 12345u;
  const uint32_t r = v + (n >> 16) % 490;
  return (uint16_t)(r > 4095 ? 4095 : r);
}
void sa_hw_delay_us(uint32_t us) { fk_delay_us(us); }
bool sa_hw_drive_test(uint8_t pin, bool level) {
  const bool ok = fk_drive_test(pin, level);
  leds_pins_changed();
  if (pin < SW_MAX_PINS && ub_held[pin] >= 0 && ub_held[pin] != level)
    return false;
  return ok;
}
// Several pins driven at once (soul_at32_hw.h) on the board model: a pin
// another chip drives is a brief fight, counted as fk_drive_test counts them
// (not contention); one that does not follow floats them all before the
// settle. Pins held through a resistor follow (push-pull wins).
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++) {
    const uint8_t p = pins[i];
    const int lv = (levels >> i) & 1;
    if (!board->usable(p))
      forbidden++;
    drive_tests++;
    const int d = board->drive(p);
    brief_fights += d >= 0;
    if (d < 0 || (d > 2048) == lv)
      ok |= (uint8_t)(1u << i);
    pin_mode[p] = lv ? SW_MODE_HIGH : SW_MODE_LOW;
    board->changed();
  }
  fk_delay_us(1);
  if (ok == (uint8_t)((1u << npins) - 1)) {
    fk_delay_us(settle_us);
    board->changed();
    for (uint8_t c = 0; c < nch; c++) {
      uint32_t sum = 0;
      for (uint8_t s = 0; s < samples; s++)
        sum += sa_hw_adc(ch[c]);
      avg[c] = (uint16_t)(sum / samples);
    }
  }
  for (uint8_t i = 0; i < npins; i++) {
    pin_mode[pins[i]] = SW_MODE_FLOAT;
    board->changed();
  }
  return ok;
}

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)ub_page; }
bool sa_hw_page_erase(void) {
  memset(ub_page, 0xFF, sizeof(ub_page));
  return true;
}
bool sa_hw_page_write(const void *d, uint32_t len) {
  memset(ub_page, 0xFF, sizeof(ub_page));
  memcpy(ub_page, d, len);
  return true;
}
const uint8_t *sa_hw_wire_page(void) { return ub_wire_page; }
bool sa_hw_wire_erase(void) {
  memset(ub_wire_page, 0xFF, sizeof(ub_wire_page));
  return true;
}
bool sa_hw_wire_write(const void *d, uint32_t len) {
  memset(ub_wire_page, 0xFF, sizeof(ub_wire_page));
  memcpy(ub_wire_page, d, len);
  return true;
}
void sa_hw_after_commit(const sa_block_t *b) {
  (void)b;
  ub_commits++;
}
// The USB pair in use is the one the board keeps off limits (fake.c): a
// board whose PA11 / PA12 are column lines has USB on the HS pair
uint8_t sa_hw_usb_port(void) {
  return board->usable(P(A, 11)) ? SA_USB_HS : SA_USB_FS;
}
// On the high-speed pair the link is high speed, at 8000 Hz (the default);
// 930 key reads a second (a RongYuan row board at 200 us a row)
void sa_hw_usb_rate(uint8_t *out) {
  const bool hs = sa_hw_usb_port() == SA_USB_HS;
  out[0] = hs ? 2 : 1;
  out[1] = hs ? 8 : 1;
  out[2] = 930 & 0xFF;
  out[3] = 930 >> 8;
}
// The 32 kHz crystal runs unless the board uses its pins
bool sa_hw_lext(void) { return !board->usable(P(C, 14)); }
bool sa_hw_hext(void) { return true; }
uint16_t sa_hw_flash_kb(void) { return 256; }
uint8_t sa_hw_vendor(void) { return 0; }
void sa_hw_leave(uint8_t mode) { ub_leaves = mode; }
void sa_hw_finder_poll(void) {
  ub_polls++;
  if (ub_poll_hook)
    ub_poll_hook();
}

const board_t *const ub_boards[] = {
    &board_ry,     &board_v2,   &board_keychron, &board_v1,  &board_woot80,
    &board_bank,   &board_noreset, &board_nuphy, &board_he16, &board_rypower,
    &board_rydrive, &board_rydriveadc, &board_rycountadc,
    &board_rymuxgnd, &board_rysettle, &board_ryrows, NULL};

const board_t *ub_board(const char *name) {
  for (int i = 0; ub_boards[i]; i++)
    if (strcmp(ub_boards[i]->name, name) == 0)
      return ub_boards[i];
  return NULL;
}

void ub_new(const board_t *b) {
  reset_chip(b);
  memset(ub_page, 0xFF, sizeof(ub_page));
  memset(ub_wire_page, 0xFF, sizeof(ub_wire_page));
  ub_commits = ub_polls = 0;
  memset(ub_held, -1, sizeof(ub_held));
  leds_reset();
  // Only the RongYuan boards have their LED chain (and its supply) on PA10;
  // on the others PA10 may be a key wiring pin
  leds_board(strncmp(b->name, "ry", 2) == 0);
  sl_test_reset();
}

// Power cycle: the board's own start-up state (a counter without reset at a
// random step), every pin floating, the pages kept
void ub_power_cycle(void) {
  const int c = contention, f = forbidden, t = drive_tests, b = brief_fights;
  reset_chip(board);
  leds_power_cycle();
  contention = c;
  forbidden = f;
  drive_tests = t;
  brief_fights = b;
}

// Pins this board keeps off limits that Soul AT32's own rule allows: what a
// board profile in the program would send (SCAN op 5)
void ub_forbidden_mask(uint8_t mask[14]) {
  memset(mask, 0, 14);
  for (uint8_t p = 0; p < SW_MAX_PINS; p++)
    if (!board->usable(p))
      mask[p / 8] |= (uint8_t)(1u << (p % 8));
}

// The pretend LED chain (PA10) and light page, with the firmware's lighting
#include "sa_fake_leds.c"
