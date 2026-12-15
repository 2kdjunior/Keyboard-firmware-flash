/*
 * Soul AT32: the wiring block, the scan that walks any multiplexer / counter
 * wiring the block describes, and the key finder commands (see
 * include/soul_at32.h and docs/AT32-KEY-FINDER.md).
 *
 * Built only for keyboards/soul-at32 (SOUL_AT32_UNIVERSAL) and for the PC
 * test in tests/at32 (SA_HOST_TEST), which runs it against pretend boards.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#if !defined(SA_HOST_TEST)
#include "common.h"
#endif

#if defined(SOUL_AT32_UNIVERSAL) || defined(SA_HOST_TEST)

#include "soul_at32.h"
#include "soul_at32_hw.h"

#include <stddef.h>
#include <string.h>

#if !defined(SA_HOST_TEST)
#include "hardware/hardware.h"
#endif

#define SA_MAX_SITES 1024
#define SA_ADC_MAX 4095

// Reason codes (also the app's messages, app/at32block.mjs)
enum {
  SA_OK = 0,
  SA_E_MAGIC,
  SA_E_SIZE,
  SA_E_VERSION,
  SA_E_KEYS,
  SA_E_COUNTS,
  SA_E_PINS,
  SA_E_INPUTS,
  SA_E_COUNTER,
  SA_E_SITES,
  SA_E_KEY_SITES,
  SA_E_SPECIAL,
  SA_E_NAME,
  SA_E_CHECK,
  SA_E_TIMING,
  SA_E_PROOF,
  SA_E_FLASH,
  SA_E_ACTIVE,
  SA_E_PARAM,
};

enum {
  SA_CMD_INFO = 0xD8,
  SA_CMD_PROBE,
  SA_CMD_SET,
  SA_CMD_ADC,
  SA_CMD_PULSE,
  SA_CMD_PLAN,
  SA_CMD_SCAN,
  SA_CMD_BOARD,
  // Leave for the maker's updater or the chip's recovery mode:
  // in [1] 0 updater (keep the wiring and settings), 1 updater after erasing
  // them (going back to the stock firmware), 2 the chip's ROM recovery mode
  SA_CMD_LEAVE = 0xD7,
};

//--------------------------------------------------------------------+
// Pins
//--------------------------------------------------------------------+

// ADC channel -> pin (AT32F405 ADC1: PA0..PA7, PB0, PB1, PC0..PC5)
static const uint8_t sa_adc_pin[16] = {
    SA_PIN(0, 0), SA_PIN(0, 1), SA_PIN(0, 2), SA_PIN(0, 3),
    SA_PIN(0, 4), SA_PIN(0, 5), SA_PIN(0, 6), SA_PIN(0, 7),
    SA_PIN(1, 0), SA_PIN(1, 1), SA_PIN(2, 0), SA_PIN(2, 1),
    SA_PIN(2, 2), SA_PIN(2, 3), SA_PIN(2, 4), SA_PIN(2, 5),
};

// Pins the firmware never touches: USB (PA11, PA12, PB14, PB15), SWD (PA13,
// PA14), the 32 kHz crystal (PC14, PC15). Only GPIOA..C and PD2 are used;
// GPIOF carries the main crystal and BOOT0.
static bool sa_pin_usable(uint8_t pin) {
  const uint8_t port = pin / 16, n = pin % 16;
  switch (port) {
  case 0:
    return n != 11 && n != 12 && n != 13 && n != 14;
  case 1:
    return n != 14 && n != 15;
  case 2:
    return n != 14 && n != 15;
  case 3:
    return n == 2;
  default:
    return false;
  }
}

static int sa_adc_channel_of(uint8_t pin) {
  for (int c = 0; c < 16; c++)
    if (sa_adc_pin[c] == pin)
      return c;
  return -1;
}

// Pins that have just proved nothing else drives them (followed both pulls)
static uint8_t sa_proven[80 / 8];

static bool sa_is_proven(uint8_t pin) {
  return pin < 80 && (sa_proven[pin / 8] >> (pin % 8)) & 1;
}

static void sa_set_proven(uint8_t pin, bool on) {
  if (pin >= 80)
    return;
  if (on)
    sa_proven[pin / 8] |= (uint8_t)(1u << (pin % 8));
  else
    sa_proven[pin / 8] &= (uint8_t)~(1u << (pin % 8));
}

// Weak pull-up, read, weak pull-down, read, back to floating.
// bit0 = high with pull-up, bit1 = high with pull-down, bit2 = followed both
static uint8_t sa_probe(uint8_t pin) {
  sa_hw_pin_mode(pin, SA_MODE_PULL_UP);
  sa_hw_delay_us(30);
  const bool u = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_PULL_DOWN);
  sa_hw_delay_us(30);
  const bool d = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  const bool follows = u && !d;
  sa_set_proven(pin, follows);
  return (uint8_t)((u ? 1 : 0) | (d ? 2 : 0) | (follows ? 4 : 0));
}

// The one gate every mode change from the key finder goes through
static bool sa_mode_allowed(uint8_t pin, uint8_t mode) {
  if (!sa_pin_usable(pin))
    return false;
  switch (mode) {
  case SA_MODE_FLOAT:
  case SA_MODE_PULL_UP:
  case SA_MODE_PULL_DOWN:
    return true;
  case SA_MODE_ANALOG:
    return sa_adc_channel_of(pin) >= 0;
  case SA_MODE_LOW:
  case SA_MODE_HIGH:
    return sa_is_proven(pin);
  default:
    return false;
  }
}

//--------------------------------------------------------------------+
// Block
//--------------------------------------------------------------------+

uint32_t sa_fnv1a(const void *data, uint32_t len) {
  const uint8_t *p = data;
  uint32_t h = 2166136261u;
  for (uint32_t i = 0; i < len; i++) {
    h ^= p[i];
    h *= 16777619u;
  }
  return h;
}

static uint32_t sa_addr_states(const sa_scan_t *s) {
  if (s->num_addr == 0)
    return 1;
  return (s->flags & SA_FLAG_ONE_HOT) ? s->num_addr : (1u << s->num_addr);
}

// Every pin the scan drives, in one list
static uint32_t sa_control_pins(const sa_scan_t *s, uint8_t *out) {
  uint32_t n = 0;
  for (uint32_t i = 0; i < s->num_addr && i < SA_MAX_ADDR; i++)
    out[n++] = s->addr[i];
  for (uint32_t i = 0; i < s->num_hold && i < SA_MAX_HOLD; i++)
    out[n++] = s->hold[i];
  if (s->clock != SA_NONE)
    out[n++] = s->clock;
  if (s->reset != SA_NONE)
    out[n++] = s->reset;
  if (s->data != SA_NONE)
    out[n++] = s->data;
  if (s->latch != SA_NONE)
    out[n++] = s->latch;
  return n;
}

uint8_t sa_scan_validate(const sa_scan_t *s, uint32_t *num_sites) {
  const bool one_hot = s->flags & SA_FLAG_ONE_HOT;
  if (s->num_addr > (one_hot ? SA_MAX_ADDR : SA_MAX_BINARY_ADDR) ||
      s->num_hold > SA_MAX_HOLD || s->num_inputs == 0 ||
      s->num_inputs > SA_MAX_INPUTS || s->num_steps == 0 ||
      s->num_steps > SA_MAX_STEPS || (one_hot && s->num_addr == 0))
    return SA_E_COUNTS;
  if (s->settle_us == 0 || s->settle_us > 200 || s->step_us == 0 ||
      s->step_us > 200)
    return SA_E_TIMING;
  if (s->num_steps > 1 &&
      (s->clock == SA_NONE || (s->reset == SA_NONE && s->data == SA_NONE)))
    return SA_E_COUNTER;
  if (s->num_steps == 1 && (s->clock != SA_NONE || s->reset != SA_NONE ||
                            s->data != SA_NONE || s->latch != SA_NONE))
    return SA_E_COUNTER;
  uint8_t pins[SA_MAX_ADDR + SA_MAX_HOLD + 4];
  const uint32_t n = sa_control_pins(s, pins);
  for (uint32_t i = 0; i < n; i++) {
    if (!sa_pin_usable(pins[i]))
      return SA_E_PINS;
    for (uint32_t j = 0; j < i; j++)
      if (pins[i] == pins[j])
        return SA_E_PINS;
  }
  for (uint32_t i = 0; i < s->num_inputs; i++) {
    if (s->input_ch[i] >= 16)
      return SA_E_INPUTS;
    for (uint32_t j = 0; j < i; j++)
      if (s->input_ch[i] == s->input_ch[j])
        return SA_E_INPUTS;
    // An ADC input is never also driven
    for (uint32_t j = 0; j < n; j++)
      if (pins[j] == sa_adc_pin[s->input_ch[i]])
        return SA_E_INPUTS;
  }
  const uint32_t sites = s->num_steps * sa_addr_states(s) * s->num_inputs;
  if (sites > SA_MAX_SITES)
    return SA_E_SITES;
  if (num_sites)
    *num_sites = sites;
  return SA_OK;
}

static bool sa_site_ok(const sa_scan_t *s, uint16_t site) {
  return SA_SITE_STEP(site) < s->num_steps &&
         SA_SITE_ADDR(site) < sa_addr_states(s) &&
         SA_SITE_INPUT(site) < s->num_inputs;
}

uint8_t sa_block_validate(const sa_block_t *b) {
  if (memcmp(b->magic, SA_MAGIC, 8) != 0)
    return SA_E_MAGIC;
  if (b->size != sizeof(sa_block_t))
    return SA_E_SIZE;
  if (b->version != SA_VERSION)
    return SA_E_VERSION;
  if (b->num_keys == 0 || b->num_keys > SA_MAX_KEYS || b->usb_port > SA_USB_HS)
    return SA_E_KEYS;
  const uint8_t r = sa_scan_validate(&b->scan, NULL);
  if (r != SA_OK)
    return r;
  for (uint32_t k = 0; k < SA_MAX_KEYS; k++) {
    const uint16_t site = b->key_site[k];
    if (k >= b->num_keys) {
      if (site != SA_SITE_NONE)
        return SA_E_KEY_SITES;
      continue;
    }
    if (site == SA_SITE_NONE || !sa_site_ok(&b->scan, site))
      return SA_E_KEY_SITES;
    for (uint32_t j = 0; j < k; j++)
      if (b->key_site[j] == site)
        return SA_E_KEY_SITES;
  }
  const uint8_t special[6] = {b->esc_key, b->caps_key, b->key_a,
                              b->key_d,   b->key_w,    b->key_s};
  for (uint32_t i = 0; i < 6; i++)
    if (special[i] != SA_NONE && special[i] >= b->num_keys)
      return SA_E_SPECIAL;
  if (memchr(b->name, 0, sizeof(b->name)) == NULL)
    return SA_E_NAME;
  return SA_OK;
}

static uint8_t sa_state; // 0 none, 1 good, 2 damaged, 3 proof failed
static const sa_block_t *sa_active;

const sa_block_t *sa_block(void) { return sa_state == 1 ? sa_active : NULL; }
uint8_t sa_block_state(void) { return sa_state; }

const sa_block_t *sa_block_written(void) {
  const sa_block_t *b = sa_hw_page();
  if (sa_block_validate(b) != SA_OK ||
      sa_fnv1a(b, offsetof(sa_block_t, check)) != b->check)
    return NULL;
  return b;
}

uint8_t sa_key(uint8_t which) {
  const sa_block_t *b = sa_block_written();
  if (!b)
    return SA_NONE;
  const uint8_t keys[6] = {b->esc_key, b->caps_key, b->key_a,
                           b->key_d,   b->key_w,    b->key_s};
  return which < 6 ? keys[which] : SA_NONE;
}

static bool sa_block_blank(const sa_block_t *b) {
  const uint8_t *p = (const uint8_t *)b;
  for (uint32_t i = 0; i < sizeof(sa_block_t); i++)
    if (p[i] != 0xFF)
      return false;
  return true;
}

//--------------------------------------------------------------------+
// Scan engine
//--------------------------------------------------------------------+

static void sa_drive(const sa_scan_t *s, uint8_t pin, bool level) {
  if (s->flags & SA_FLAG_WEAK)
    sa_hw_pin_mode(pin, level ? SA_MODE_PULL_UP : SA_MODE_PULL_DOWN);
  else
    sa_hw_pin_write(pin, level);
}

static void sa_set_addr(const sa_scan_t *s, uint32_t addr) {
  if (s->flags & SA_FLAG_ONE_HOT) {
    const bool on = !(s->flags & SA_FLAG_ONE_HOT_LOW);
    // Break before make: everything off, then the one
    for (uint32_t i = 0; i < s->num_addr; i++)
      if (i != addr)
        sa_drive(s, s->addr[i], !on);
    sa_drive(s, s->addr[addr], on);
  } else {
    for (uint32_t i = 0; i < s->num_addr; i++)
      sa_drive(s, s->addr[i], (addr >> i) & 1);
  }
}

// A weak pull (~40 kOhm) needs a few microseconds to swing a pin; push-pull
// edges are instant
static uint32_t sa_edge_us(const sa_scan_t *s) {
  return (s->flags & SA_FLAG_WEAK) ? 10 : 1;
}

static void sa_clock_pulse(const sa_scan_t *s) {
  const bool idle = (s->flags & SA_FLAG_CLOCK_FALLING) != 0;
  const uint32_t us = sa_edge_us(s);
  sa_drive(s, s->clock, !idle);
  sa_hw_delay_us(us);
  sa_drive(s, s->clock, idle);
  sa_hw_delay_us(us);
  if (s->latch != SA_NONE) {
    sa_drive(s, s->latch, true);
    sa_hw_delay_us(us);
    sa_drive(s, s->latch, false);
  }
}

// Back to step 0: a reset pulse, or a single "1" shifted in
static void sa_counter_restart(const sa_scan_t *s) {
  if (s->reset != SA_NONE) {
    const bool active = !(s->flags & SA_FLAG_RESET_LOW);
    sa_drive(s, s->reset, active);
    sa_hw_delay_us(sa_edge_us(s));
    sa_drive(s, s->reset, !active);
    sa_hw_delay_us(sa_edge_us(s));
  } else if (s->data != SA_NONE) {
    const bool active = !(s->flags & SA_FLAG_DATA_LOW);
    sa_drive(s, s->data, active);
    sa_clock_pulse(s);
    sa_drive(s, s->data, !active);
  }
}

// Put every scan pin in its starting state. Push-pull pins are set to their
// level BEFORE they become outputs, so they never glitch.
static void sa_scan_prepare(const sa_scan_t *s) {
  const bool weak = s->flags & SA_FLAG_WEAK;
  for (uint32_t i = 0; i < s->num_inputs; i++)
    sa_hw_pin_mode(sa_adc_pin[s->input_ch[i]], SA_MODE_ANALOG);
#define SA_START(pin, level)                                                   \
  sa_hw_pin_mode((pin), weak ? ((level) ? SA_MODE_PULL_UP : SA_MODE_PULL_DOWN) \
                             : ((level) ? SA_MODE_HIGH : SA_MODE_LOW))
  for (uint32_t i = 0; i < s->num_hold; i++)
    SA_START(s->hold[i], (s->hold_level >> i) & 1);
  const bool one_hot_off = (s->flags & SA_FLAG_ONE_HOT_LOW) != 0;
  for (uint32_t i = 0; i < s->num_addr; i++)
    SA_START(s->addr[i], (s->flags & SA_FLAG_ONE_HOT) ? one_hot_off : false);
  if (s->clock != SA_NONE)
    SA_START(s->clock, (s->flags & SA_FLAG_CLOCK_FALLING) != 0);
  if (s->reset != SA_NONE)
    SA_START(s->reset, (s->flags & SA_FLAG_RESET_LOW) != 0);
  if (s->data != SA_NONE)
    SA_START(s->data, (s->flags & SA_FLAG_DATA_LOW) != 0);
  if (s->latch != SA_NONE)
    SA_START(s->latch, false);
#undef SA_START
}

// Read the given sites (sorted by step, then address) into out[]
static void sa_walk(const sa_scan_t *s, const uint16_t *sites, uint32_t n,
                    uint16_t *out) {
  int32_t cur_step = -1, cur_addr = -1;
  for (uint32_t i = 0; i < n; i++) {
    const uint16_t site = sites[i];
    const int32_t step = SA_SITE_STEP(site), addr = SA_SITE_ADDR(site);
    if (s->num_steps > 1 && step != cur_step) {
      if (cur_step < 0 || step < cur_step) {
        sa_counter_restart(s);
        cur_step = 0;
      }
      while (cur_step < step) {
        sa_clock_pulse(s);
        cur_step++;
      }
      sa_hw_delay_us(s->step_us);
      cur_addr = -1;
    }
    if (addr != cur_addr) {
      if (s->num_addr)
        sa_set_addr(s, (uint32_t)addr);
      sa_hw_delay_us(s->settle_us);
      cur_addr = addr;
    }
    out[i] = sa_hw_adc(s->input_ch[SA_SITE_INPUT(site)]);
  }
}

//--------------------------------------------------------------------+
// Analog API (replaces the libhmk scanner in this build)
//--------------------------------------------------------------------+

static uint16_t sa_order_site[SA_MAX_KEYS]; // committed keys, sorted by site
static uint8_t sa_order_key[SA_MAX_KEYS];
static uint16_t sa_order_val[SA_MAX_KEYS];
static uint16_t sa_values[SA_MAX_KEYS];
static uint8_t sa_order_n;

static void sa_load(void) {
  sa_active = sa_hw_page();
  sa_order_n = 0;
  if (sa_block_blank(sa_active)) {
    sa_state = 0;
    return;
  }
  if (sa_block_validate(sa_active) != SA_OK ||
      sa_fnv1a(sa_active, offsetof(sa_block_t, check)) != sa_active->check) {
    sa_state = 2;
    return;
  }
  // Power-up proof: nothing else may drive a pin the scan is about to drive
  uint8_t pins[SA_MAX_ADDR + SA_MAX_HOLD + 4];
  const uint32_t n = sa_control_pins(&sa_active->scan, pins);
  for (uint32_t i = 0; i < n; i++)
    if (!(sa_probe(pins[i]) & 4)) {
      sa_state = 3;
      return;
    }
  // Insertion sort of the keys by site
  for (uint8_t k = 0; k < sa_active->num_keys; k++) {
    const uint16_t site = sa_active->key_site[k];
    uint8_t j = sa_order_n++;
    while (j > 0 && sa_order_site[j - 1] > site) {
      sa_order_site[j] = sa_order_site[j - 1];
      sa_order_key[j] = sa_order_key[j - 1];
      j--;
    }
    sa_order_site[j] = site;
    sa_order_key[j] = k;
  }
  sa_state = 1;
  sa_scan_prepare(&sa_active->scan);
}

#if defined(SA_HOST_TEST)
void sa_test_reload(void) { sa_load(); }
#endif

void analog_init(void) {
  memset(sa_values, 0, sizeof(sa_values));
  sa_load();
}

void analog_task(void) {
  const sa_block_t *b = sa_block();
  if (!b)
    return;
  sa_walk(&b->scan, sa_order_site, sa_order_n, sa_order_val);
  const bool invert = b->scan.flags & SA_FLAG_INVERT;
  for (uint32_t i = 0; i < sa_order_n; i++)
    sa_values[sa_order_key[i]] =
        invert ? (uint16_t)(SA_ADC_MAX - sa_order_val[i]) : sa_order_val[i];
}

uint16_t analog_read(uint8_t key) {
  // Unused keys (and every key before the wiring is known) read a flat 0:
  // they calibrate to it and never press
  return key < SA_MAX_KEYS ? sa_values[key] : 0;
}

//--------------------------------------------------------------------+
// Key finder
//--------------------------------------------------------------------+

static sa_scan_t sa_plan;
static uint16_t sa_plan_sites[SA_MAX_SITES];
static uint16_t sa_base[SA_MAX_SITES];
static uint16_t sa_cur[SA_MAX_SITES];
static uint32_t sa_plan_n;
static sa_block_t sa_stage;

static void put16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

static uint16_t get16(const uint8_t *p) {
  return (uint16_t)(p[0] | (p[1] << 8));
}

// Plan check + the full site list, in walking order
static uint8_t sa_plan_ready(void) {
  uint32_t n = 0;
  const uint8_t r = sa_scan_validate(&sa_plan, &n);
  if (r != SA_OK)
    return r;
  if (!(sa_plan.flags & SA_FLAG_WEAK)) {
    // Push-pull only on pins that proved themselves
    uint8_t pins[SA_MAX_ADDR + SA_MAX_HOLD + 4];
    const uint32_t c = sa_control_pins(&sa_plan, pins);
    for (uint32_t i = 0; i < c; i++)
      if (!sa_is_proven(pins[i]))
        return SA_E_PROOF;
  }
  const uint32_t states = sa_addr_states(&sa_plan);
  uint32_t i = 0;
  for (uint32_t st = 0; st < sa_plan.num_steps; st++)
    for (uint32_t a = 0; a < states; a++)
      for (uint32_t in = 0; in < sa_plan.num_inputs; in++)
        sa_plan_sites[i++] = SA_SITE(st, a, in);
  sa_plan_n = n;
  return SA_OK;
}

static void sa_plan_scan(uint16_t *dst, uint32_t samples) {
  static uint32_t acc[SA_MAX_SITES];
  memset(acc, 0, sa_plan_n * sizeof(acc[0]));
  sa_scan_prepare(&sa_plan);
  for (uint32_t r = 0; r < samples; r++) {
    sa_walk(&sa_plan, sa_plan_sites, sa_plan_n, dst);
    for (uint32_t i = 0; i < sa_plan_n; i++)
      acc[i] += dst[i];
  }
  for (uint32_t i = 0; i < sa_plan_n; i++)
    dst[i] = (uint16_t)(acc[i] / samples);
}

static bool sa_finder_free(void) { return sa_state != 1; }

bool sa_command(const uint8_t *in, uint8_t *out, bool *handled) {
  *handled = true;
  switch (in[0]) {
  case SA_CMD_INFO: {
    out[1] = SA_VERSION;
    out[2] = sa_state;
    out[3] = sa_hw_usb_port();
    out[4] = sa_hw_hext();
    out[5] = SA_MAX_KEYS;
    out[6] = sa_state == 1 ? sa_active->num_keys : 0;
    put16(&out[7], sa_hw_flash_kb());
    // [9..18] usable pins, bit per pin id (port * 16 + pin), ports A..E
    memset(&out[9], 0, 10);
    for (uint8_t p = 0; p < 80; p++)
      if (sa_pin_usable(p))
        out[9 + p / 8] |= (uint8_t)(1u << (p % 8));
    put16(&out[19], SA_MAX_SITES);
    // [21] which updater Soul sits behind (soul_vendor.h SOUL_VENDOR_*)
    out[21] = sa_hw_vendor();
    return true;
  }
  case SA_CMD_PROBE: {
    // in [1] n (<= 40), [2..] pins -> out [1] n, [2..] result per pin
    const uint8_t n = in[1];
    if (n > 40)
      return false;
    if (!sa_finder_free()) {
      out[1] = SA_E_ACTIVE;
      return false;
    }
    out[1] = n;
    for (uint32_t i = 0; i < n; i++)
      out[2 + i] = sa_pin_usable(in[2 + i]) ? sa_probe(in[2 + i]) : 0x80;
    return true;
  }
  case SA_CMD_SET: {
    // in [1] n (<= 30), then (pin, mode) pairs. All or nothing.
    const uint8_t n = in[1];
    if (n > 30 || !sa_finder_free())
      return false;
    for (uint32_t i = 0; i < n; i++)
      if (!sa_mode_allowed(in[2 + i * 2], in[3 + i * 2]))
        return false;
    for (uint32_t i = 0; i < n; i++)
      sa_hw_pin_mode(in[2 + i * 2], in[3 + i * 2]);
    return true;
  }
  case SA_CMD_ADC: {
    // in [1] n (<= 15), [2] samples (1..64), [3..] channels
    // out per channel: average u16, spread (max - min) u16
    const uint8_t n = in[1], samples = in[2];
    if (n == 0 || n > 15 || samples == 0 || samples > 64 || !sa_finder_free())
      return false;
    for (uint32_t i = 0; i < n; i++)
      if (in[3 + i] >= 16)
        return false;
    for (uint32_t i = 0; i < n; i++) {
      const uint8_t ch = in[3 + i];
      sa_hw_pin_mode(sa_adc_pin[ch], SA_MODE_ANALOG);
      uint32_t sum = 0;
      uint16_t lo = 0xFFFF, hi = 0;
      for (uint32_t s = 0; s < samples; s++) {
        const uint16_t v = sa_hw_adc(ch);
        sum += v;
        lo = v < lo ? v : lo;
        hi = v > hi ? v : hi;
      }
      put16(&out[1 + i * 4], (uint16_t)(sum / samples));
      put16(&out[3 + i * 4], (uint16_t)(hi - lo));
    }
    return true;
  }
  case SA_CMD_PULSE: {
    // in [1] pin [2] idle mode [3] active mode [4] width us [5] count [6] gap us
    const uint8_t pin = in[1], idle = in[2], active = in[3];
    const uint8_t width = in[4], count = in[5], gap = in[6];
    if (!sa_finder_free() || !sa_mode_allowed(pin, idle) ||
        !sa_mode_allowed(pin, active) || idle == SA_MODE_ANALOG ||
        active == SA_MODE_ANALOG || width == 0 || width > 200 || count == 0 ||
        count > 64 || gap == 0 || gap > 200)
      return false;
    sa_hw_pin_mode(pin, idle);
    sa_hw_delay_us(gap);
    for (uint32_t i = 0; i < count; i++) {
      sa_hw_pin_mode(pin, active);
      sa_hw_delay_us(width);
      sa_hw_pin_mode(pin, idle);
      sa_hw_delay_us(gap);
    }
    return true;
  }
  case SA_CMD_PLAN: {
    // in [1] offset [2] len (<= 60) [3..] bytes of a sa_scan_t
    const uint8_t off = in[1], len = in[2];
    if (len > 60 || off + len > sizeof(sa_scan_t))
      return false;
    memcpy((uint8_t *)&sa_plan + off, &in[3], len);
    sa_plan_n = 0;
    return true;
  }
  case SA_CMD_SCAN: {
    // in [1] op: 0 check, 1 baseline, 2 top changes, 3 read values, 4 scan
    const uint8_t op = in[1];
    if (!sa_finder_free()) {
      out[1] = SA_E_ACTIVE;
      return false;
    }
    const uint8_t r = sa_plan_ready();
    out[1] = r;
    if (r != SA_OK)
      return op == 0;
    switch (op) {
    case 0:
      put16(&out[2], (uint16_t)sa_plan_n);
      return true;
    case 1:
    case 4: {
      const uint8_t samples = in[2];
      if (samples == 0 || samples > 32)
        return false;
      sa_plan_scan(op == 1 ? sa_base : sa_cur, samples);
      put16(&out[2], (uint16_t)sa_plan_n);
      return true;
    }
    case 2: {
      // in [2] samples (1..8) [3] wanted (1..9) -> out [2] n, then n x
      // (site u16, value u16, baseline u16), biggest change first
      const uint8_t samples = in[2], wanted = in[3];
      if (samples == 0 || samples > 8 || wanted == 0 || wanted > 9)
        return false;
      sa_plan_scan(sa_cur, samples);
      uint16_t best[9];
      uint16_t best_d[9];
      uint8_t nb = 0;
      for (uint32_t i = 0; i < sa_plan_n; i++) {
        const int32_t d = (int32_t)sa_cur[i] - (int32_t)sa_base[i];
        const uint16_t ad = (uint16_t)(d < 0 ? -d : d);
        if (nb == wanted && ad <= best_d[nb - 1])
          continue;
        uint8_t j = nb < wanted ? nb++ : (uint8_t)(wanted - 1);
        while (j > 0 && best_d[j - 1] < ad) {
          best[j] = best[j - 1];
          best_d[j] = best_d[j - 1];
          j--;
        }
        best[j] = (uint16_t)i;
        best_d[j] = ad;
      }
      out[2] = nb;
      for (uint32_t i = 0; i < nb; i++) {
        put16(&out[3 + i * 6], sa_plan_sites[best[i]]);
        put16(&out[5 + i * 6], sa_cur[best[i]]);
        put16(&out[7 + i * 6], sa_base[best[i]]);
      }
      return true;
    }
    case 3: {
      // in [2..3] first index, [4] which (0 = last scan, 1 = baseline)
      // -> out [2..3] sites in plan, [4..63] up to 30 values
      const uint16_t first = get16(&in[2]);
      if (first >= sa_plan_n)
        return false;
      const uint16_t *src = in[4] ? sa_base : sa_cur;
      put16(&out[2], (uint16_t)sa_plan_n);
      const uint32_t n = sa_plan_n - first < 30 ? sa_plan_n - first : 30;
      for (uint32_t i = 0; i < n; i++)
        put16(&out[4 + i * 2], src[first + i]);
      return true;
    }
    default:
      return false;
    }
  }
  case SA_CMD_BOARD: {
    // in [1] op: 0 read, 1 stage, 2 commit, 3 erase
    const uint8_t op = in[1];
    const uint32_t size = sizeof(sa_block_t);
    switch (op) {
    case 0: {
      // in [2..3] offset -> out [1..2] size [3] n [4..59] bytes of the page
      const uint32_t off = get16(&in[2]);
      const uint32_t n = off >= size ? 0 : (size - off < 56 ? size - off : 56);
      put16(&out[1], (uint16_t)size);
      out[3] = (uint8_t)n;
      memcpy(&out[4], (const uint8_t *)sa_hw_page() + off, n);
      return true;
    }
    case 1: {
      // in [2..3] offset [4] len (<= 56) [5..] bytes
      const uint32_t off = get16(&in[2]), len = in[4];
      if (len > 56 || off + len > size)
        return false;
      memcpy((uint8_t *)&sa_stage + off, &in[5], len);
      return true;
    }
    case 2: {
      // -> out [1] reason (0 = written and checked; reboot to use it)
      uint8_t r = sa_block_validate(&sa_stage);
      if (r == SA_OK &&
          sa_fnv1a(&sa_stage, offsetof(sa_block_t, check)) != sa_stage.check)
        r = SA_E_CHECK;
      if (r == SA_OK && !sa_finder_free())
        r = SA_E_ACTIVE;
      if (r == SA_OK) {
        // Every pin the block drives must prove itself right now
        uint8_t pins[SA_MAX_ADDR + SA_MAX_HOLD + 4];
        const uint32_t n = sa_control_pins(&sa_stage.scan, pins);
        for (uint32_t i = 0; i < n && r == SA_OK; i++)
          if (!(sa_probe(pins[i]) & 4))
            r = SA_E_PROOF;
      }
      if (r == SA_OK && (!sa_hw_page_write(&sa_stage, size) ||
                         memcmp(sa_hw_page(), &sa_stage, size) != 0))
        r = SA_E_FLASH;
      out[1] = r;
      if (r != SA_OK)
        return true;
      sa_hw_after_commit(&sa_stage);
      return true;
    }
    case 3: {
      // Forget the wiring: scanning stops now, the finder may run
      const bool ok = sa_hw_page_erase();
      sa_state = 0;
      sa_order_n = 0;
      memset(sa_values, 0, sizeof(sa_values));
      out[1] = ok ? SA_OK : SA_E_FLASH;
      return true;
    }
    default:
      return false;
    }
  }
  case SA_CMD_LEAVE:
    if (in[1] > 2)
      return false;
    sa_hw_leave(in[1]);
    return true;
  default:
    *handled = false;
    return false;
  }
}

#endif
