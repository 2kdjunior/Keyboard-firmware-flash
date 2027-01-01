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

#if !defined(SA_HOST_TEST)
#include "eeconfig.h"
#include "hardware/hardware.h"
#endif

#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"

// The first key finder, driven by the program pin by pin (include/soul_small.h)
#if defined(SOUL_ONLY_WIRE)
#define SA_OLD_FINDER 0
// (its helpers stay in the file, the linker drops them)
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wunused-variable"
#else
#define SA_OLD_FINDER 1
#endif

#include <stddef.h>
#include <string.h>

#if defined(SA_CHAIN) || defined(SA_WALK_LIVE)
#include "matrix.h"
#include "soul.h"
#include "wear_leveling.h"
#endif

// Command handling runs once per HID request: small beats fast
#if defined(__arm__) && !defined(__clang__)
#define SA_COLD __attribute__((optimize("Os", "no-move-loop-invariants")))
// Small too, but it runs while you play, the settle learner once a scan too:
// moving a loop's constants out of it is worth its few bytes
#define SA_LIVE __attribute__((optimize("Os")))
#else
#define SA_COLD
#define SA_LIVE
#endif
// Set-up code (once at the start) is small too where the chain needs the room
#if defined(SA_CHAIN)
#define SA_SETUP SA_COLD
#define SA_WALK SA_LIVE
#else
#define SA_SETUP
#define SA_WALK
#endif
// The wiring block's checks (power-up, the key finder's commands) are small
// already where SA_SETUP makes them so, and stay there as they were. Where it
// does not (no chain, or not an ARM chip), a build that needs the room has
// them small (soul_room.h)
#if defined(SA_CHAIN) && defined(__arm__) && !defined(__clang__)
#define SA_CHECK SA_SETUP
#else
#define SA_CHECK ROOM_COLD
#endif

static void put16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

// Lighting from a saved light block (src/soul_light.c): SCAN ops 13..19
#if defined(SOUL_LIGHT) || defined(SA_HOST_TEST)
#include "soul_light.h"
#define SA_LIGHT 1
#else
#define SA_LIGHT 0
#define SL_CHIP 0
#define sl_pin_owned(pin) false
#endif

// Small-RAM chip builds (Soul CH32V on 64 KB, Soul N32G on 32 KB) set fewer
// in config.h, so the scan plan's buffers fit in the finder's 8 KB
#if !defined(SA_MAX_SITES)
#define SA_MAX_SITES 1024
#endif
#define SA_ADC_MAX 4095
// Shortest wait after the select lines change while playing (analog_task)
#if !defined(SA_MIN_SETTLE_US)
#define SA_MIN_SETTLE_US 20
#endif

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
  // universal finder (SOULWIRE)
  SA_E_WIRE,  // the SOULWIRE block does not check out (out[] has its reason)
  SA_E_SYNC,  // a counter without reset could not lock on to its keys
  SA_E_BUSY,  // the universal finder is still running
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
// GPIOF carries the main crystal and BOOT0. Nor pins the lights hold.
SA_CHECK static bool sa_pin_usable(uint8_t pin) {
  const uint8_t port = pin / 16, n = pin % 16;
  if (sl_pin_owned(pin))
    return false;
  switch (port) {
  case 0:
    return n != 11 && n != 12 && n != 13 && n != 14;
  case 1:
    return n != 14 && n != 15;
  case 2:
    return n != 14 && n != 15;
  case 3:
    return n == 2;
  case 5:
    // PF4..PF7: a RongYuan board's sensor power switch sits here (PF7 on the
    // FUN60 Ultra). Never PF0 / PF1 (crystal) or PF11 (BOOT0)
    return n >= 4 && n <= 7;
  default:
    return false;
  }
}

ROOM_COLD static int sa_adc_channel_of(uint8_t pin) {
  for (int c = 0; c < 16; c++)
    if (sa_adc_pin[c] == pin)
      return c;
  return -1;
}

// Pins that have just proved nothing else drives them (followed both pulls)
static uint8_t sa_proven[96 / 8];

ROOM_COLD static bool sa_is_proven(uint8_t pin) {
  return pin < 96 && (sa_proven[pin / 8] >> (pin % 8)) & 1;
}

static void sa_set_proven(uint8_t pin, bool on) {
  if (pin >= 96)
    return;
  if (on)
    sa_proven[pin / 8] |= (uint8_t)(1u << (pin % 8));
  else
    sa_proven[pin / 8] &= (uint8_t)~(1u << (pin % 8));
}

// Weak pull-up, read, weak pull-down, read, back to floating.
// bit0 = high with pull-up, bit1 = high with pull-down, bit2 = followed both
SA_SETUP ROOM_COLD static uint8_t sa_probe(uint8_t pin) {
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
SA_SETUP ROOM_COLD static bool sa_mode_allowed(uint8_t pin, uint8_t mode) {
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

SA_SETUP uint32_t sa_fnv1a(const void *data, uint32_t len) {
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
SA_CHECK static uint32_t sa_control_pins(const sa_scan_t *s, uint8_t *out) {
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

SA_CHECK uint8_t sa_scan_validate(const sa_scan_t *s, uint32_t *num_sites) {
#if defined(SOUL_ONLY_WIRE)
  return SA_E_COUNTS; // this build knows SOULWIRE scans only
#endif
  // A SOULWIRE scan is not walked by this engine
  if (s->flags & SA_FLAG_WIRE)
    return SA_E_COUNTS;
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

SA_CHECK uint8_t sa_block_validate(const sa_block_t *b) {
  if (memcmp(b->magic, SA_MAGIC, 8) != 0)
    return SA_E_MAGIC;
  if (b->size != sizeof(sa_block_t))
    return SA_E_SIZE;
  if (b->version != SA_VERSION)
    return SA_E_VERSION;
  if (b->num_keys == 0 || b->num_keys > SA_MAX_KEYS || b->usb_port > SA_USB_HS)
    return SA_E_KEYS;
  // With SA_FLAG_WIRE the scan is the SOULWIRE block's (checked with it)
  const bool wire = b->scan.flags & SA_FLAG_WIRE;
  if (wire) {
    const uint8_t *p = (const uint8_t *)&b->scan;
    for (uint32_t i = 0; i < sizeof(sa_scan_t); i++)
      if (i != offsetof(sa_scan_t, flags) && p[i] != 0xFF)
        return SA_E_COUNTS;
    if (b->scan.flags != SA_FLAG_WIRE)
      return SA_E_COUNTS;
  } else {
    const uint8_t r = sa_scan_validate(&b->scan, NULL);
    if (r != SA_OK)
      return r;
  }
  for (uint32_t k = 0; k < SA_MAX_KEYS; k++) {
    const uint16_t site = b->key_site[k];
    if (k >= b->num_keys) {
      if (site != SA_SITE_NONE)
        return SA_E_KEY_SITES;
      continue;
    }
    if (site == SA_SITE_NONE || (!wire && !sa_site_ok(&b->scan, site)))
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

SA_CHECK const sa_block_t *sa_block_written(void) {
  const sa_block_t *b = sa_hw_page();
  if (sa_block_validate(b) != SA_OK ||
      sa_fnv1a(b, offsetof(sa_block_t, check)) != b->check)
    return NULL;
  return b;
}

uint8_t sa_key(uint8_t which) {
  // The block being played was checked when it was loaded. (Checking the
  // page again took 130 us, two or three times in every frame of the lights, and
  // no key was looked at meanwhile)
  const sa_block_t *b = sa_block();
  if (!b)
    b = sa_block_written();
  if (!b)
    return SA_NONE;
  const uint8_t keys[6] = {b->esc_key, b->caps_key, b->key_a,
                           b->key_d,   b->key_w,    b->key_s};
  return which < 6 ? keys[which] : SA_NONE;
}

SA_SETUP ROOM_COLD static bool sa_block_blank(const sa_block_t *b) {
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

SA_SETUP static void sa_set_addr(const sa_scan_t *s, uint32_t addr) {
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

SA_SETUP static void sa_clock_pulse(const sa_scan_t *s) {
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
SA_SETUP static void sa_counter_restart(const sa_scan_t *s) {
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
SA_SETUP ROOM_COLD static void sa_scan_prepare(const sa_scan_t *s) {
#if defined(SOUL_ONLY_WIRE)
  return;
#endif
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

// Head start (r6): the playing scan selects the next frame's first address
// as soon as it has read the last key of this one, so that address settles
// while the main loop works (the matrix, the report, the lights) instead of
// at the start of the next walk. The next walk waits only what is left of
// the settle time. Never on a counter board, and only if no pin at all has
// been touched in between (sa_hw_pin_epoch: the key finder, a probe, the
// lights' own pins); otherwise the walk selects and waits as always.
static struct {
  bool on;
  uint8_t addr;
  uint32_t at;    // sa_hw_cycles() right after the address went out
  uint32_t epoch; // sa_hw_pin_epoch() then
} sa_ahead;

// (The first address's keys are then read after a longer settle than the
// others, never a shorter one. SA_HEAD_START 0 builds the old walk.)
#if !defined(SA_HEAD_START)
#define SA_HEAD_START SA_HW_TIMED
#endif

static bool sa_ahead_ok(const sa_scan_t *s, const uint16_t *sites, uint32_t n) {
  (void)sites;
  return SA_HEAD_START && n && s->num_steps == 1 && s->num_addr;
}

#if defined(ANALOG_HAS_COLUMN_HOOK)
// Work while it settles (r6, MAD Light 60 HE build): the playing walk hands
// each select address's readings to the matrix as one column
// (ANALOG_HAS_COLUMN_SEQ) as soon as they are in, and while the next
// address settles the matrix works on them (matrix_column_hook) instead of
// the CPU only waiting. The settle is still timed from the select change and
// is never shorter: what is left of it after the work is waited out (with
// the work taking longer than the settle, the address only settles longer).
// The keys are worked on by address, each with the time its address was
// read (the MAD68 HE's column path in src/matrix.c).
static uint8_t sa_col_n; // columns of the playing walk, 0 = whole frames
static uint8_t sa_col_start[ANALOG_MAX_COLUMNS + 1]; // into sa_order_*
#if defined(SA_RAM_SHARED)
// A chip short of RAM: what only the playing scan uses (sa_state 1) and the
// finder's wiring, which it does not touch then (sa_finder_free), share it
static union {
  sw_wiring_t work;
  struct {
    uint32_t seq[ANALOG_MAX_COLUMNS], cyc[ANALOG_MAX_COLUMNS];
    uint16_t site[SA_MAX_KEYS], val[SA_MAX_KEYS];
    uint8_t key[SA_MAX_KEYS];
  } play;
} sa_two;
#define sa_col_seq sa_two.play.seq
#define sa_col_cyc sa_two.play.cyc
#define sa_order_site sa_two.play.site // committed keys, sorted by site
#define sa_order_val sa_two.play.val
#define sa_order_key sa_two.play.key
#define sw_work sa_two.work
#else
static uint32_t sa_col_seq[ANALOG_MAX_COLUMNS];
static uint32_t sa_col_cyc[ANALOG_MAX_COLUMNS];
#endif
static void sa_column_in(uint32_t c);
#if defined(SA_WALK_LIVE)
static bool swl_visit(const sa_scan_t *s, uint32_t c);
#endif
#if defined(SA_HOST_TEST)
uint32_t board_cycle_count(void);
void matrix_column_hook(void);
#endif

// The settle: what is left of it since `at` (sa_hw_cycles()), rounded up
static void sa_settle_from(const sa_scan_t *s, uint32_t at) {
  const uint32_t need = s->settle_us * SA_HW_CYCLES_PER_US;
  const uint32_t gone = sa_hw_cycles() - at;
  if (gone < need)
    sa_hw_delay_us((need - gone + SA_HW_CYCLES_PER_US - 1) /
                   SA_HW_CYCLES_PER_US);
}
#endif

// Read the given sites (sorted by step, then address) into out[]. play: the
// playing scan (head start), not one of the key finder's walks.
// (With the chain only the fallback and the finder's: small)
SA_WALK static void sa_walk(const sa_scan_t *s, const uint16_t *sites, uint32_t n,
                    uint16_t *out, bool play) {
#if defined(SOUL_ONLY_WIRE)
  return;
#endif
  int32_t cur_step = -1, cur_addr = -1;
  if (play && sa_ahead.on && sa_ahead_ok(s, sites, n) &&
      sa_ahead.epoch == sa_hw_pin_epoch() &&
      SA_SITE_ADDR(sites[0]) == sa_ahead.addr) {
    const uint32_t need = s->settle_us * SA_HW_CYCLES_PER_US;
    const uint32_t gone = sa_hw_cycles() - sa_ahead.at;
    if (gone < need)
      sa_hw_delay_us((need - gone + SA_HW_CYCLES_PER_US - 1) /
                     SA_HW_CYCLES_PER_US);
    cur_addr = sa_ahead.addr;
  }
  sa_ahead.on = false;
#if defined(ANALOG_HAS_COLUMN_HOOK)
  // (Only the playing walk of a select-only board: sites are sa_order_site,
  // one run of sites per address, see sa_columns_load)
  const bool cols = play && sa_col_n && s->num_steps == 1;
  uint32_t col = 0;
#endif
  for (uint32_t i = 0; i < n; i++) {
    const uint16_t site = sites[i];
    const int32_t step = SA_SITE_STEP(site), addr = SA_SITE_ADDR(site);
#if defined(ANALOG_HAS_COLUMN_HOOK)
    if (cols && addr != cur_addr) {
      // The addresses of a column read: it goes to the matrix. The next
      // address goes out, its settle time is spent working on what is in
      if (i && i == sa_col_start[col + 1]) {
        sa_column_in(col++);
#if defined(SA_WALK_LIVE)
        swl_visit(s, col - 1u);
#endif
      }
      sa_set_addr(s, (uint32_t)addr);
      const uint32_t at = sa_hw_cycles();
      matrix_column_hook();
      sa_settle_from(s, at);
      cur_addr = addr;
    }
#endif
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
#if defined(ANALOG_HAS_COLUMN_HOOK)
  // The last address: the main loop's matrix_scan works on it (while the
  // head start below lets the first address settle)
  if (cols && n && col < sa_col_n) {
    sa_column_in(col);
#if defined(SA_WALK_LIVE)
    if (swl_visit(s, col))
      cur_addr = -1; // (another one is out)
#endif
  }
#endif
  if (play && sa_ahead_ok(s, sites, n)) {
    const uint8_t first = SA_SITE_ADDR(sites[0]);
    // (one address for every key: nothing changes, its time starts again,
    // the old full wait)
    if (first != cur_addr)
      sa_set_addr(s, first);
    sa_ahead.on = true;
    sa_ahead.addr = first;
    sa_ahead.at = sa_hw_cycles();
    sa_ahead.epoch = sa_hw_pin_epoch();
  }
}

//--------------------------------------------------------------------+
// The universal finder's chip port (include/soul_wiring.h, sw_hw_*)
//--------------------------------------------------------------------+

// Pins a board's own finder session marks off limits (from the program)
static uint8_t sw_forbid[SW_MAX_PINS / 8];

// Forbidden per board, not per chip family: SWD always; the USB pair in use
// (the other pair is plain GPIO on some boards); PC14 / PC15 only while the
// 32 kHz crystal runs (some boards use them as multiplexer selects); and what
// the program says this board must not have touched. Ports A..C and PD2 (the
// AT32F405's pins; GPIOF holds the main crystal).
SA_SETUP bool sa_pin_free(uint8_t pin) {
  if (pin >= SW_MAX_PINS || (sw_forbid[pin / 8] >> (pin % 8)) & 1)
    return false;
  const uint8_t port = pin / 16, n = pin % 16;
  const uint8_t usb = sa_hw_usb_port();
  switch (port) {
  case 0:
    if (n == 13 || n == 14)
      return false;
    return !((n == 11 || n == 12) && usb != SA_USB_HS);
  case 1:
    return !((n == 14 || n == 15) && usb != SA_USB_FS);
  case 2:
    return !((n == 14 || n == 15) && sa_hw_lext());
  case 3:
    return n == 2;
  case 5:
    return n >= 4 && n <= 7;
  default:
    return false;
  }
}

// The same, and not a pin the lights hold (they are the only user of it)
bool sw_hw_pin_usable(uint8_t pin) {
  return !sl_pin_owned(pin) && sa_pin_free(pin);
}

void sw_hw_pin_mode(uint8_t pin, uint8_t mode) {
  // Same mode numbers (SW_MODE_* == SA_MODE_*); never a forbidden pin
  if (sw_hw_pin_usable(pin))
    sa_hw_pin_mode(pin, mode);
}
// Only pins sw_hw_pin_mode made outputs (checked there): the scan's hot path
void sw_hw_pin_write(uint8_t pin, bool level) { sa_hw_pin_write(pin, level); }
bool sw_hw_pin_read(uint8_t pin) {
  return sw_hw_pin_usable(pin) && sa_hw_pin_read(pin);
}
ROOM_COLD bool sw_hw_drive_test(uint8_t pin, bool level) {
  return sw_hw_pin_usable(pin) && sa_hw_drive_test(pin, level);
}
// Its own channel read while it is driven (interrupts off, a few us)
ROOM_COLD uint16_t sw_hw_drive_adc(uint8_t pin, bool level, uint8_t ch) {
  uint16_t v = SW_DRIVE_ADC_NO;
  if (!sw_hw_pin_usable(pin) || ch >= 16 ||
      sa_hw_drive_sample(&pin, 1, level, 2, &ch, 1, 4, &v) != 1)
    return SW_DRIVE_ADC_NO;
  return v;
}
uint16_t sw_hw_adc(uint8_t channel) {
  return channel < 16 ? sa_hw_adc(channel) : 0;
}
void sw_hw_delay_us(uint32_t us) { sa_hw_delay_us(us); }
uint8_t sw_hw_adc_pin(uint8_t channel) {
  return channel < 16 ? sa_adc_pin[channel] : SW_NONE;
}
uint8_t sw_hw_adc_channels(void) { return 16; }
void sw_hw_poll(void) { sa_hw_finder_poll(); }

_Static_assert((int)SW_MODE_PULL_UP == (int)SA_MODE_PULL_UP &&
                   (int)SW_MODE_PULL_DOWN == (int)SA_MODE_PULL_DOWN &&
                   (int)SW_MODE_ANALOG == (int)SA_MODE_ANALOG &&
                   (int)SW_MODE_LOW == (int)SA_MODE_LOW &&
                   (int)SW_MODE_HIGH == (int)SA_MODE_HIGH,
               "pin mode numbers");

//--------------------------------------------------------------------+
// Analog API (replaces the libhmk scanner in this build)
//--------------------------------------------------------------------+

// A block with SA_FLAG_WIRE scans from the SOULWIRE page
static const sw_wiring_t *sa_wire;
static sw_walk_t sa_wire_walk;

static const sw_wiring_t *sa_wire_page(void) {
  return (const sw_wiring_t *)sa_hw_wire_page();
}

// The two blocks belong together: same keys at the same sites
SA_SETUP ROOM_COLD static bool sa_wire_matches(const sa_block_t *b,
                                               const sw_wiring_t *w) {
  if (w->nkeys != b->num_keys)
    return false;
  for (uint32_t k = 0; k < b->num_keys; k++)
    if (w->key_site[k] != b->key_site[k])
      return false;
  return true;
}

SA_SETUP ROOM_COLD static void sa_wire_float(const sw_wiring_t *w) {
  uint8_t pins[SW_MAX_CONTROL];
  const uint32_t n = sw_control_pins(w, pins);
  for (uint32_t i = 0; i < n; i++)
    sw_hw_pin_mode(pins[i], SW_MODE_FLOAT);
}

#if !defined(SA_RAM_SHARED)
static uint16_t sa_order_site[SA_MAX_KEYS]; // committed keys, sorted by site
static uint8_t sa_order_key[SA_MAX_KEYS];
static uint16_t sa_order_val[SA_MAX_KEYS];
#endif
#if defined(SA_CHAIN)
uint16_t sa_values[SA_MAX_KEYS]; // (src/matrix.c reads it directly)
#else
static uint16_t sa_values[SA_MAX_KEYS];
#endif
static uint8_t sa_order_n;

#if defined(ANALOG_HAS_COLUMN_HOOK)

// The select state and the ADC input of a key's site, whichever block it is
static uint32_t sa_site_state(uint16_t site) {
  return sa_wire ? site / sa_wire->src.ninputs : site / 16u;
}
__attribute__((unused)) static uint32_t sa_site_input(uint16_t site) {
  return sa_wire ? site % sa_wire->src.ninputs : site % 16u;
}

// The keys in columns, in the order the scan reads them (the sites are
// sorted by address): one column per select address, or several addresses
// where they have few keys each (3.0: a counter with one ADC input has an
// address for every key). At most ANALOG_MAX_COLUMNS.
SA_SETUP ROOM_COLD static void sa_columns_load(void) {
  sa_col_n = 0;
  const uint32_t keys = sa_order_n;
  if (!keys)
    return;
  uint32_t addrs = 1;
  for (uint32_t j = 1; j < keys; j++)
    addrs += sa_site_state(sa_order_site[j]) !=
             sa_site_state(sa_order_site[j - 1]);
  // Least keys of a column (the last one may have fewer)
  uint32_t least = 1;
  if (addrs > ANALOG_MAX_COLUMNS || keys < 3 * addrs) {
    const uint32_t cols = M_MAX(1u, M_MIN(keys / 4, ANALOG_MAX_COLUMNS));
    least = (keys + cols - 1) / cols;
  }
  uint32_t n = 0;
  for (uint32_t j = 0; j < keys; j++)
    if (!j || (j - sa_col_start[n - 1] >= least &&
               sa_site_state(sa_order_site[j]) !=
                   sa_site_state(sa_order_site[j - 1])))
      sa_col_start[n++] = (uint8_t)j;
  sa_col_start[n] = (uint8_t)keys;
  sa_col_n = (uint8_t)n;
}

// A reading (0..`top`) as the matrix wants it: rising with the press
static uint32_t sa_to_value(uint32_t raw, uint32_t mul) {
  if (sa_wire) {
    if (sa_wire->value_mode == SW_VALUE_FOLD) {
      const uint32_t c = sa_wire->center * mul;
      return raw > c ? raw - c : c - raw;
    }
    return sa_wire->value_mode == SW_VALUE_INVERT ? SA_ADC_MAX * mul - raw
                                                  : raw;
  }
  return sa_active->scan.flags & SA_FLAG_INVERT ? SA_ADC_MAX * mul - raw : raw;
}

// An address is read: its keys' readings go where analog_read finds them
static void sa_column_copy(uint32_t c) {
  for (uint32_t j = sa_col_start[c]; j < sa_col_start[c + 1]; j++)
    sa_values[sa_order_key[j]] = (uint16_t)sa_to_value(sa_order_val[j], 1);
}

static void sa_column_in(uint32_t c) {
  sa_column_copy(c);
  sa_col_cyc[c] = board_cycle_count();
  sa_col_seq[c]++;
}

uint32_t analog_num_columns(void) { return sa_state == 1 ? sa_col_n : 0; }

SA_SETUP ROOM_COLD uint32_t analog_column_keys(uint32_t column, uint8_t *keys) {
  if (column >= analog_num_columns())
    return 0;
  uint32_t n = 0;
  for (uint32_t j = sa_col_start[column]; j < sa_col_start[column + 1]; j++)
    keys[n++] = sa_order_key[j];
  return n;
}

uint32_t analog_column_seq(uint32_t column) {
  return column < ANALOG_MAX_COLUMNS ? sa_col_seq[column] : 0;
}

uint32_t analog_column_cycles(uint32_t column) {
  return column < ANALOG_MAX_COLUMNS ? sa_col_cyc[column] : 0;
}
#endif

#if defined(SA_WALK_LIVE)
#include "soul_walk_live.h"
static uint32_t swl_scan_us;
uint32_t analog_scan_us(void) {
  // (A walk after a long stop is none)
  return swl_scan_us < 20000u ? swl_scan_us : 0;
}
#endif

SA_SETUP ROOM_COLD static void sa_load(void) {
  sa_active = sa_hw_page();
  sa_order_n = 0;
#if defined(ANALOG_HAS_COLUMN_HOOK)
  sa_col_n = 0;
#endif
  sa_wire = NULL;
  if (sa_block_blank(sa_active)) {
    sa_state = 0;
    return;
  }
  if (sa_block_validate(sa_active) != SA_OK ||
      sa_fnv1a(sa_active, offsetof(sa_block_t, check)) != sa_active->check) {
    sa_state = 2;
    return;
  }
  if (sa_active->scan.flags & SA_FLAG_WIRE) {
    // The universal finder's wiring, in the next page
    const sw_wiring_t *w = sa_wire_page();
    if (sw_validate(w) != SW_OK || !sa_wire_matches(sa_active, w)) {
      sa_state = 2;
      return;
    }
    // sw_prepare proves every control pin before it drives any
    if (sw_prepare(&sa_wire_walk, w, false) != SW_OK) {
      sa_state = 3;
      return;
    }
    // A counter without reset: lock on to the keys' rest readings
    if (sw_sync(&sa_wire_walk) != SW_OK) {
      sa_wire_float(w);
      sa_state = 4;
      return;
    }
    sa_wire = w;
  } else {
    // Power-up proof: nothing else may drive a pin the scan is about to drive
    uint8_t pins[SA_MAX_ADDR + SA_MAX_HOLD + 4];
    const uint32_t n = sa_control_pins(&sa_active->scan, pins);
    for (uint32_t i = 0; i < n; i++)
      if (!(sa_probe(pins[i]) & 4)) {
        sa_state = 3;
        return;
      }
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
  if (!sa_wire)
    sa_scan_prepare(&sa_active->scan);
#if defined(ANALOG_HAS_COLUMN_HOOK)
  sa_columns_load();
#endif
}

#if defined(SA_HOST_TEST)
void sa_test_reload(void) { sa_load(); }
#endif

ROOM_COLD void analog_init(void) {
  memset(sa_values, 0, sizeof(sa_values));
  sa_load();
}

static void sa_task(void);

#if defined(SA_CHAIN)
static bool sa_chain_task(void);
// Whole frames so far: the chain's, or one for every blocking walk
static uint32_t sa_frames;
uint32_t analog_frame_count(void) { return sa_frames; }
#endif

void analog_task(void) {
  sa_task();
#if defined(SA_CHAIN)
  if (sa_state == 1 && sa_chain_task())
    return;
  sa_frames++;
#endif
  const sa_block_t *b = sa_block();
  if (!b)
    return;
#if defined(SA_WALK_LIVE)
  // How long a scan takes, live readings and all
  static uint32_t began;
  const uint32_t now = board_cycle_count();
  swl_scan_us = (now - began) / (F_CPU / 1000000u);
  began = now;
#endif
  if (sa_wire) {
#if defined(SA_WALK_LIVE)
    // A column at a time: the matrix has it, and its changes go out, before the
    // next one
    for (uint32_t c = 0; c < sa_col_n; c++) {
      const uint32_t j = sa_col_start[c];
      swl_wire_wait();
      sw_read(&sa_wire_walk, &sa_order_site[j], sa_col_start[c + 1] - j,
              &sa_order_val[j]);
      sa_column_in(c);
      swl_visit(NULL, c);
      // (The first one again: it settles while the main loop goes round)
      swl_wire_goto(sa_order_site[c + 1u < sa_col_n ? sa_col_start[c + 1] : 0]);
      if (c + 1u < sa_col_n)
        matrix_column_hook();
    }
    return;
#endif
    sw_read(&sa_wire_walk, sa_order_site, sa_order_n, sa_order_val);
#if defined(ANALOG_HAS_COLUMN_HOOK)
    for (uint32_t c = 0; c < sa_col_n; c++)
      sa_column_in(c);
#else
    for (uint32_t i = 0; i < sa_order_n; i++)
      sa_values[sa_order_key[i]] = sw_value(sa_wire, sa_order_val[i]);
#endif
    return;
  }
  // Clean Read (2.18): never less than SA_MIN_SETTLE_US after the select
  // lines change, whatever the saved block says (the key finder picked
  // 5..80 us with a loose tolerance; a short wait lets the last reading of
  // the old address leak into the next one). Only the playing scan: the
  // finder's own walks keep the plan's timing.
#if defined(SOUL_ONLY_WIRE)
  return;
#endif
  const sa_scan_t *scan = &b->scan;
  sa_scan_t clean;
  if (scan->num_addr && scan->settle_us < SA_MIN_SETTLE_US) {
    clean = *scan;
    clean.settle_us = SA_MIN_SETTLE_US;
    scan = &clean;
  }
  sa_walk(scan, sa_order_site, sa_order_n, sa_order_val, true);
#if defined(ANALOG_HAS_COLUMN_HOOK)
  // (The walk of a select-only board has put every column in already)
  if (sa_col_n) {
    for (uint32_t c = 0; scan->num_steps > 1 && c < sa_col_n; c++)
      sa_column_in(c);
    return;
  }
#endif
  const bool invert = b->scan.flags & SA_FLAG_INVERT;
  for (uint32_t i = 0; i < sa_order_n; i++)
    sa_values[sa_order_key[i]] =
        invert ? (uint16_t)(SA_ADC_MAX - sa_order_val[i]) : sa_order_val[i];
}

// The finder's rest reading of each key (SOULWIRE key_rest), so a key held
// at plug-in is told by its own rest, not the other keys' (sensors on this
// kind of board rest further apart than MATRIX_BOOT_HELD_MARGIN)
uint16_t analog_rest_hint(uint8_t key) {
  return sa_wire && key < sa_wire->nkeys && sa_wire->key_rest[key]
             ? sw_value(sa_wire, sa_wire->key_rest[key])
             : 0;
}

uint32_t analog_num_keys(void) {
  // Without a block every key reads 0: all of them, as before
  return sa_state == 1 ? sa_active->num_keys : SA_MAX_KEYS;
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
static uint32_t sa_plan_n;
static sa_block_t sa_stage;

#if defined(SA_CHAIN)
// Learnt settle: what is added up for each multiplexer (ADC input)
#define SA_LEARN_SETS 16
#if defined(SA_EARLY_LIVE)
#define SA_EARLY_ROWS 8 // most rows of a board with early live readings
#endif
typedef struct {
  float n, s, e, ss, se, ee; // s: step from the address before, e: error
} sa_learn_set_t;
enum {
  SA_LEARN_OFF = 0,   // by the owner (or not on this wiring: [10] of op 20)
  SA_LEARN_RUNS = 1,  // the default in use
  SA_LEARN_CHECKS = 2, // a saved one in use, not checked since power-up
  SA_LEARN_USED = 3,  // ... and checked
  SA_LEARN_UNCLEAR = 4, // no clean result: the default stays
};
typedef struct {
  sa_chain_t hw;
  uint32_t taken[SA_CHAIN_COLS];
  uint32_t seen_at;            // timer_read() at the last new column
  uint32_t period;             // cycles a scan
  uint16_t first[SA_MAX_KEYS]; // the blocking walk the chain must agree with
  // The default settle, us: the last stage moved / another one did
  uint16_t own_us, bank_us;
  uint16_t stall_ms;
  bool power; // row power switches
  struct {
    sa_learn_set_t set[SA_LEARN_SETS];
    uint32_t idle;  // timer_read() when a key last moved
    uint32_t frame; // sa_frames at the last shot
    uint32_t shots; // of this level
    uint32_t seed;
    float quiet;      // variance at the default settle
    uint16_t proved;  // us, 0 = nothing yet
    uint16_t testing; // us
    uint16_t worst;   // largest error left at `proved`, 1/100 %
    uint16_t alone;   // sets whose key has its multiplexer to itself
    uint16_t need;    // sets the keys use
    uint8_t state, level, key;
    bool banks; // sets 8..15: another bank before (counter boards)
  } learn;
#if defined(SA_EARLY_LIVE)
  struct {
    uint8_t at[SA_EARLY_ROWS][SA_LEARN_SETS]; // the key (its place in the
                                              // scan) of a row on an input
    // (measuring: sums for the 1st, 2nd and 3rd key of a visit)
    sa_learn_set_t set[SA_LEARN_SETS][SA_LIVE_KEYS];
    float noise; // the readings' own, squared, added up
    uint32_t shots;
    uint16_t testing; // us
    uint8_t level;
    bool rows; // this board switches the power of its rows
    bool due;  // to be measured
    // In use: the inputs that may be read early, and for each what to put on
    // the reading: this much of itself, less this much of the row before's
    uint16_t good;
    struct {
      int16_t own, last; // 1/65536
    } fix[SA_LEARN_SETS][SA_LIVE_KEYS], next[SA_LEARN_SETS][SA_LIVE_KEYS];
  } early;
#endif
} sa_chain_ram_t;
#endif

// The plan's buffers and the universal finder's working memory share RAM:
// they are never in use at the same time (a finder run throws the plan's
// readings away; the program takes a new baseline after it)
static union {
  struct {
    uint16_t plan_sites[SA_MAX_SITES];
    uint16_t base[SA_MAX_SITES];
    uint16_t cur[SA_MAX_SITES];
    uint32_t acc[SA_MAX_SITES];
  } plan;
#if defined(SA_CHAIN)
#if defined(SA_RAM_SHARED)
  struct {
    sa_chain_ram_t chain;
    eeconfig_profile_t scratch; // (src/eeconfig.c: a profile as it was new)
  };
#else
  sa_chain_ram_t chain; // (only while the keys are scanned: sa_state 1)
#endif
#endif
  uint32_t finder[SW_FIND_RAM_BYTES / 4];
} sa_ram;
#if defined(SA_RAM_SHARED)
_Static_assert(sizeof(sa_ram) == SW_FIND_RAM_BYTES, "the scan needs too much");
void *sa_scratch(void) { return &sa_ram.scratch; }
#endif
#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (r7; 3.0: any wiring): the scan runs by itself
//
// Timer -> ADC sequence -> DMA -> interrupt (soul_at32_hw.c), one select
// address after the other at a fixed rhythm, whatever the main loop does.
// analog_task only takes over the columns that are finished; the matrix
// never sees one that is being read, and when the main loop falls behind it
// gets the newest reading of each key. Before it is trusted the chain must
// agree with a blocking walk, and one that delivers nothing for 20 ms is
// stopped: after three such failures the old walk stays for good.
//
// What is read is worked out once from the saved wiring (sa_chain_load):
// select pins on any ports, one-hot lines, row power switches (weak pulls
// only, never driven), a counter or shift register in front, or no selects
// at all. A wiring it can not hold is read by the old walk.
//--------------------------------------------------------------------+

#define SA_CHAIN_STALL_MS 20
#define SA_CHAIN_TRIES 3
// Longest the interrupt may stand still for a counter (us; an edge is 1 us)
#define SA_CHAIN_STEP_US 120
// Most writes of an address: two selects over five ports, off and on
#define SA_CHAIN_PORTS 20

static bool sa_chain_started;
static uint8_t sa_chain_fails;

static void sa_chain_end(void) {
  if (sa_chain_started && sa_wire) {
    // The walk goes on where the chain left the counter
    sa_wire_walk.pos = sa_ram.chain.hw.step.pos;
    sa_wire_walk.cur_valid = false;
  }
  sa_chain_started = false;
  sa_hw_chain_stop();
}

// The stored settle (0 = none, or not a sane one)
static uint8_t sa_chain_stored(void) {
  const uint8_t v = soul_settings->scan_settle;
  return v >= 6 && v <= 60 ? v : 0;
}

// The settle to play with when the keyboard has not proved its own. The MAD
// Light 60 HE / MAD60 HE V2 (selects PB3-PB5, 9 inputs) is known: MadLions'
// own firmware leaves its sensors 9 to 15 us (read from its v1.03 file,
// research/round7), so 16 is safe there. Any other board: at least
// SA_PLAY_SETTLE_US. A longer one the key finder had to use (40, 80) stays.
SA_COLD ROOM_COLD static uint32_t sa_play_settle(const sa_scan_t *s) {
  uint32_t pins = 0;
  for (uint32_t i = 0; i < s->num_addr; i++)
    pins |= 1u << (s->addr[i] & 31u);
  if (s->num_addr == 3 && pins == 7u << 19 && s->num_inputs == 9 &&
      s->settle_us <= 30)
    return SA_MADLIGHT_SETTLE_US;
  return s->settle_us > SA_PLAY_SETTLE_US ? s->settle_us : SA_PLAY_SETTLE_US;
}

// One pin's level into the writes from op[from] on: one write a port
SA_COLD ROOM_COLD static uint32_t sa_op_pin(sa_op_t *op, uint32_t from,
                                            uint32_t n, uint8_t pin, bool level,
                                            bool weak) {
  const uint32_t b = pin % 16;
  volatile uint32_t *const reg =
      weak ? sa_hw_chain_pull(pin) : sa_hw_chain_port(pin);
  uint32_t i = from;
  while (i < n && op[i].reg != reg)
    i++;
  if (i == n)
    op[n++] = (sa_op_t){reg, 0, 0};
  if (weak) {
    op[i].set |= (level ? 1u : 2u) << (2 * b);
    op[i].clr |= 3u << (2 * b);
  } else {
    op[i].set |= 1u << (level ? b : b + 16);
  }
  return n;
}

// The writes that put `state` out on a select (binary) or one-hot stage
SA_COLD ROOM_COLD static uint32_t
sa_op_stage(sa_op_t *op, uint32_t n, const uint8_t *pins, uint32_t npins,
            uint32_t state, bool one_hot, bool on, bool weak) {
  const uint32_t from = n;
  if (!one_hot) {
    for (uint32_t i = 0; i < npins; i++)
      n = sa_op_pin(op, from, n, pins[i], (state >> i) & 1, false);
    return n;
  }
  // Break before make: the others off, then the one on. (Row power, over
  // weak pulls: the one's port last, as one write)
  const uint32_t port = pins[state] / 16;
  for (uint32_t i = 0; i < npins; i++)
    if (i != state && !(weak && pins[i] / 16 == port))
      n = sa_op_pin(op, from, n, pins[i], !on, weak);
  const uint32_t last = n;
  for (uint32_t i = 0; i < npins; i++)
    if (i == state || (weak && pins[i] / 16 == port))
      n = sa_op_pin(op, last, n, pins[i], i == state ? on : !on, weak);
  return n;
}

// A channel at place `p` of a visit's ADC sequence
static void sa_visit_seq(sa_visit_t *v, uint32_t ch) {
  const uint32_t p = v->n++;
  if (p < 6)
    v->osq3 |= ch << (5 * p);
  else if (p < 12)
    v->osq2 |= ch << (5 * (p - 6));
  else
    v->osq1 |= ch << (5 * (p - 12));
  v->osq1 = (v->osq1 & 0xFFFFFu) | p << 20;
}

static uint32_t sa_site_channel(uint16_t site) {
  const uint32_t i = sa_site_input(site);
  return sa_wire ? sa_wire->src.ch[i] : sa_active->scan.input_ch[i];
}

// What the learner takes for settled: three times the default, at least 60 us
static uint32_t sa_learn_long(void) {
  const uint32_t us = sa_ram.chain.bank_us * 3u;
  return us < 60 ? 60 : us;
}

SA_COLD ROOM_COLD static bool sa_chain_load(void) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  sa_chain_t *const h = &r->hw;
  memset(r, 0, sizeof(*r));
  h->bank = SA_NONE;
#if defined(SA_USB_LOCK)
  h->lock = SA_NONE;
#endif
  h->cols = sa_col_n;
  sa_stepper_t *const st = &h->step;
  *st = (sa_stepper_t){.clock = SA_NONE, .pos = -1};
  const sw_wiring_t *const w = sa_wire;
  const sa_scan_t *const s = &sa_active->scan;
  bool step = false;
  uint32_t inner = 1; // states of the last stage
  if (w) {
    if (w->src.kind != SW_SRC_ADC)
      return false;
    h->spt = SA_SPT_55_5;
    for (uint32_t i = 0; i < w->nstages; i++) {
      const sw_stage_t *const g = &w->stage[i];
      const uint32_t us = sw_settle_us(w, g);
      r->bank_us = (uint16_t)(r->bank_us + us);
      r->own_us = (uint16_t)us;
      if (g->flags & SW_SF_POWER) {
        h->spt = SA_SPT_71_5;
        r->power = true;
      }
    }
    if (w->nstages) {
      const sw_stage_t *const g = &w->stage[0];
      step = g->kind == SW_STAGE_COUNTER || g->kind == SW_STAGE_SHIFT;
      if (step)
        *st = (sa_stepper_t){
            .clock = g->clock,
            .reset = g->reset,
            .data = g->data,
            .latch = g->latch,
            .falling = (g->flags & SW_SF_CLOCK_FALLING) != 0,
            .reset_low = (g->flags & SW_SF_RESET_LOW) != 0,
            .data_low = (g->flags & SW_SF_ACTIVE_LOW) != 0,
            .shift = g->kind == SW_STAGE_SHIFT,
            .skip = g->kind == SW_STAGE_SHIFT ? g->skip : 0,
            .flush = g->flush,
            .pos = -1};
      if (w->nstages > 1)
        inner = w->stage[w->nstages - 1].states;
    }
  } else {
#if defined(SOUL_ONLY_WIRE)
    return false;
#endif
    if (s->flags & SA_FLAG_WEAK)
      return false;
    h->spt = SA_SPT_28_5;
    r->own_us = (uint16_t)(s->num_addr ? sa_play_settle(s) : 0);
    r->bank_us = r->own_us;
    step = s->num_steps > 1;
    if (step) {
      if (s->reset == SA_NONE && s->data == SA_NONE)
        return false;
      *st = (sa_stepper_t){
          .clock = s->clock,
          .reset = s->reset,
          .data = s->data,
          .latch = s->latch,
          .falling = (s->flags & SA_FLAG_CLOCK_FALLING) != 0,
          .reset_low = (s->flags & SA_FLAG_RESET_LOW) != 0,
          .data_low = (s->flags & SA_FLAG_DATA_LOW) != 0,
          .shift = s->reset == SA_NONE,
          .pos = -1};
      r->bank_us = (uint16_t)(r->own_us + s->step_us);
      inner = 64;
    }
  }
  // (Nothing to wait for on direct inputs; the timer needs a little)
  if (r->own_us < 2)
    r->own_us = 2;
  if (r->bank_us < r->own_us)
    r->bank_us = r->own_us;
  if (step) {
    const uint32_t most =
        (w ? w->stage[0].states : s->num_steps) + st->skip + st->flush;
    if (most * (st->latch == SA_NONE ? 2u : 3u) > SA_CHAIN_STEP_US)
      return false;
  }
  // 16 bits of timer, 303 us at the CPU's clock: enough for the learner's long
  // waits
  while (sa_learn_long() * SA_HW_CYCLES_PER_US >> h->tshift > 65000u)
    h->tshift++;
  uint32_t nops = 0, col = 0;
  for (uint32_t j = 0; j < sa_order_n;) {
    const uint16_t site = sa_order_site[j];
    const uint32_t state = sa_site_state(site);
#if SA_VISITS < SA_MAX_KEYS
    if (h->visits == SA_VISITS)
      return false;
#endif
    sa_visit_t *const v = &h->visit[h->visits++];
    v->to = &sa_order_val[j];
    v->step = SA_NONE;
    if (state / inner >= SA_NONE)
      return false;
    v->bank = (uint8_t)(inner > 1 ? state / inner : 0);
    if (sa_col_start[col + 1] <= j)
      col++;
    v->col = (uint8_t)col;
    while (j < sa_order_n && sa_site_state(sa_order_site[j]) == state) {
      if (v->n == SA_CHAIN_INPUTS)
        return false;
      sa_visit_seq(v, sa_site_channel(sa_order_site[j++]));
    }
    v->last = j == sa_col_start[col + 1];
    // Its writes, or the same ones of an address before
    sa_op_t op[SA_CHAIN_PORTS];
    memset(op, 0, sizeof(op));
    uint32_t n = 0;
    if (w) {
      uint8_t at[SW_MAX_STAGES], in;
      sw_site_split(w, site, at, &in);
      if (step)
        v->step = at[0];
      for (uint32_t i = step; i < w->nstages; i++) {
        const sw_stage_t *const g = &w->stage[i];
        n = sa_op_stage(op, n, g->pins, g->npins, at[i],
                        g->kind == SW_STAGE_ONE_HOT,
                        !(g->flags & SW_SF_ACTIVE_LOW),
                        (g->flags & SW_SF_POWER) != 0);
      }
    } else {
      if (step)
        v->step = (uint8_t)SA_SITE_STEP(site);
      if (s->num_addr)
        n = sa_op_stage(op, 0, s->addr, s->num_addr, SA_SITE_ADDR(site),
                        (s->flags & SA_FLAG_ONE_HOT) != 0,
                        !(s->flags & SA_FLAG_ONE_HOT_LOW), false);
    }
    uint32_t o = 0;
    while (o + n <= nops && memcmp(&h->op[o], op, n * sizeof(op[0])))
      o++;
    if (o + n > nops) {
      o = nops;
      if (o + n > SA_CHAIN_OPS)
        return false;
      memcpy(&h->op[o], op, n * sizeof(op[0]));
      nops += n;
    }
    v->op = (uint8_t)o;
    v->ops = (uint8_t)n;
  }
#if defined(SA_EARLY_LIVE)
  r->early.rows = r->power && w->nstages == 1 && h->visits <= SA_EARLY_ROWS &&
                  w->src.ninputs <= SA_LEARN_SETS;
  if (r->early.rows) {
    memset(r->early.at, SA_NONE, sizeof(r->early.at));
    for (uint32_t c = 0, j = 0; c < h->visits; c++)
      for (uint32_t i = 0; i < h->visit[c].n; i++, j++)
        r->early.at[c][sa_site_input(sa_order_site[j])] = (uint8_t)j;
  }
#endif
  // (Two scans' worth, live reading included, on top)
  r->stall_ms = (uint16_t)(SA_CHAIN_STALL_MS +
                           h->visits * r->bank_us / 500u);
  return true;
}

static uint32_t sa_learnt_us(void);
#if defined(SA_EARLY_LIVE)
static void sa_early_start(void);
static uint32_t sa_early_fix(uint32_t row, uint32_t j, uint32_t k,
                             uint32_t raw16);
#endif

// The settle in use: the owner's (op 21), the learnt one, or the default
SA_COLD static void sa_chain_settle(void) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  uint32_t us = r->own_us, bank = r->bank_us;
  const uint32_t own = sa_chain_stored(), learnt = sa_learnt_us();
  if (own) {
    bank = bank - us + own;
    us = own;
  } else if (learnt) {
    // (Learnt with every kind of change between two addresses)
    if (learnt > bank)
      us = bank = learnt;
    us = M_MIN(us, learnt);
    bank = M_MIN(bank, learnt);
  }
  sa_hw_chain_hold(true);
  r->hw.settle = us * SA_HW_CYCLES_PER_US;
  r->hw.settle_bank = bank * SA_HW_CYCLES_PER_US;
  sa_hw_chain_hold(false);
#if defined(SA_EARLY_LIVE)
  sa_early_start();
#endif
}

// The finished columns go to the matrix's side. One that is being read again
// is left for the next pass.
static bool sa_chain_take(void) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  bool any = false;
  for (uint32_t c = 0; c < r->hw.cols; c++) {
    const uint32_t seq = r->hw.seq[c];
    const uint32_t d = seq - r->taken[c];
    // (A single column is always being read: each key's value is whole)
    if (!d || (r->hw.cur == c && r->hw.cols > 1))
      continue;
    const uint32_t cyc = r->hw.cyc[c];
    sa_column_copy(c);
    if ((r->hw.cur == c && r->hw.cols > 1) || r->hw.seq[c] != seq)
      continue; // (held up for most of a scan in the copy)
    r->taken[c] = seq;
    if (c == 0 && d == 1)
      r->period = cyc - sa_col_cyc[0];
    sa_col_cyc[c] = cyc;
    sa_col_seq[c] += d;
    if (c == r->hw.cols - 1u)
      sa_frames++;
    any = true;
  }
  return any;
}

// Live read: visits the matrix has taken
static uint32_t sa_live_tail;
// What the chain reads now (n = 0xFF: nothing sent since it started)
static struct {
  uint8_t key[ANALOG_LIVE_KEYS];
  uint8_t n;
  uint32_t every;
#if defined(SA_LIVE_PROVED)
  uint8_t at[ANALOG_LIVE_KEYS]; // its place in the scan
#if !defined(SA_LIVE_CHECK)
  uint8_t col[ANALOG_LIVE_KEYS]; // the matrix's column it belongs to
#endif
#endif
#if defined(SA_LIVE_EVEN)
  uint8_t fast; // the first of them that many move
#endif
} sa_live_set;
#if defined(SA_LIVE_PROVED)
// Live readings that did not agree with the scan's own (sa_live_agree): 1 = no
// more early ones, 2 = none at all, until the next power-up
static uint8_t sa_live_bad;
#endif
#if defined(SA_LIVE_EVEN)
// The live addresses (bits of h->live) with a key that moves, and the matrix's
// columns that have a live one
static uint8_t sa_live_moves;
static uint32_t sa_live_cols;
#endif
#if defined(SA_EARLY_LIVE)

// May live address `s` be read early right after row `c`? (Only then is it
// known what is left there: every key of it has one before it)
SA_LIVE static bool sa_early_ok(uint32_t s, uint32_t c) {
  const sa_chain_ram_t *const r = &sa_ram.chain;
  const uint32_t keys = r->hw.live_keys[s];
  for (uint32_t k = 0; k < keys >> 24; k++) {
    uint32_t i = 0;
    while (sa_live_set.key[i] != (uint8_t)(keys >> (8 * k)))
      i++;
    const uint32_t in = sa_site_input(sa_order_site[sa_live_set.at[i]]);
    if (!((r->early.good >> in) & 1) || r->early.at[c][in] == SA_NONE)
      return false;
  }
  return true;
}
#endif

// A live address after so many of the scan's (on boards with up to 8, with more
// as many times more), while a key moves / while they are only held. A build
// that sets SA_LIVE_GAP_HELD keeps the other keys from waiting: then it is one
// live address in that many while keys are only held, each half a scan away from
// its own turn (right next to it, it would tell nothing new)
#if !defined(SA_LIVE_GAP_MOVING)
#define SA_LIVE_GAP_MOVING 1u
#endif
#if defined(SA_LIVE_GAP_HELD)
#define SA_LIVE_SPARE 1
#else
#define SA_LIVE_GAP_HELD 2u
#endif

// The order everything is read in (under sa_hw_chain_hold). Every address
// comes once a scan. With live addresses:
// - selects on pins can jump anywhere: after every `every` addresses (above;
//   the other keys must not wait longer than they did with the old walk) one
//   live address, in turn
// - where live readings may be early (below) the addresses are few and slow: a
//   live one after each but its own (every `every`th time if not early)
// - a counter or shift register only goes forward: the scan is made in `k`
//   sweeps over it, each with every k-th step, and each sweep reads all the
//   live addresses on its way
//
// SA_LIVE_EVEN (the chips whose addresses take about as long as a live
// reading): so many live readings a scan, spread evenly, so that the other keys
// never wait much longer. One while one or two addresses have a held key, two with
// more or while a key moves; of those every third goes to one that is held.
#if defined(SA_LIVE_EVEN)
SA_LIVE static uint32_t sa_order_even(uint32_t every) {
  sa_chain_t *const h = &sa_ram.chain.hw;
  const uint32_t live = h->live_n, n = h->visits;
  const uint32_t moves = every == 1 ? sa_live_moves : 0;
  const uint32_t all = (1u << live) - 1u;
  // (Few and slow addresses, rows with switched power: one, and while keys are
  // only held one every other scan)
  const bool few = n < 7;
  const uint32_t times = (moves || live > 2) && !few ? 2 : 1;
  const uint32_t skip = few && !moves;
  // One address: its live readings and its own turn as far apart as they go
  uint32_t own = 0;
  if (live == 1)
    while (h->visit[own].to != h->live[0].to)
      own++;
  // As many scans as it takes for each to have had its turn
  uint32_t scans = (live == 1 ? 1 : 2u * live) << skip;
  while (scans > 1 && scans * (n + times) > SA_SCHED_MAX)
    scans--;
  // After these addresses
  uint32_t after[2];
  for (uint32_t j = 0; j < 2; j++) {
    after[j] = live == 1 ? own + (j + 1u) * n / (times + 1u)
                         : (2u * j + 1u) * n / (2u * times);
    if (after[j] >= n)
      after[j] -= n;
  }
  uint32_t at = 0, fast = 0, held = 0, k = 0;
  for (uint32_t p = 0; p < scans; p++)
    for (uint32_t i = 0; i < n; i++) {
      h->sched[at++] = (uint8_t)i;
      if ((p & skip) || (i != after[0] && (times == 1 || i != after[1])))
        continue;
      // Whose turn: one that moves, or every third time one that is held
      const uint32_t rest = all & ~moves;
      const bool slow = !moves || (rest && ++k % 3u == 0);
      const uint32_t of = slow ? rest : moves;
      uint32_t *const turn = slow ? &held : &fast;
      for (uint32_t tries = 0; tries < 2u * live; tries++) {
        const uint32_t s = *turn;
        *turn = s + 1u < live ? s + 1u : 0;
        // (Not the address that was just read)
        if ((of >> s & 1u) && h->live[s].to != h->visit[i].to) {
          h->sched[at++] = (uint8_t)(SA_SCHED_LIVE + s);
          break;
        }
      }
    }
  return at;
}
#endif

SA_LIVE static void sa_chain_order(uint32_t every) {
  sa_chain_t *const h = &sa_ram.chain.hw;
  const uint32_t live = h->live_n;
  uint32_t due = 0, n = 0;
  if (h->sched_n) {
    uint32_t at = h->sched_at;
    while (h->sched[at] >= SA_SCHED_LIVE)
      at = at + 1u < h->sched_n ? at + 1u : 0;
    due = h->sched[at];
  }
#if defined(SA_EARLY_LIVE)
  const bool rows = live && sa_ram.chain.early.good;
  // (Behind a counter every key is far away: one or two held keys are read as
  // often as moving ones, their let-go starts from there. With more the others
  // would wait too long)
  if (h->step.clock != SA_NONE && live <= 2)
    every = 1;
#endif
#if defined(SA_LIVE_SPARE)
  // (Many addresses, a key or two on each: a live one costs as much as they do)
  const uint32_t gap = every > 1          ? SA_LIVE_GAP_HELD
                       : h->visits <= 16u ? SA_LIVE_GAP_MOVING
                                          : 2u * SA_LIVE_GAP_MOVING;
#else
  const uint32_t gap = every * ((h->visits + 7u) / 8u);
#endif
#if defined(SA_EARLY_LIVE)
  if (rows) {
    uint32_t s = 0, g = 0;
    // (as many scans as addresses: each gets its turn after each row)
    for (uint32_t p = 0; p < live; p++)
      for (uint32_t i = 0; i < h->visits; i++) {
        h->sched[n++] = (uint8_t)i;
        // The next in turn, or one after it that may be read early here
        uint32_t pick = SA_NONE, code = 0;
        for (uint32_t k = 0; k < live && !code; k++) {
          const uint32_t l = (s + k) % live;
          if (h->live[l].to == h->visit[i].to)
            continue;
          if (sa_early_ok(l, i))
            pick = l, code = SA_SCHED_EARLY;
          else if (pick == SA_NONE)
            pick = l;
        }
        if (pick == SA_NONE || (!code && ++g % every))
          continue;
        h->sched[n++] = (uint8_t)(SA_SCHED_LIVE + pick + code);
        s = pick + 1u;
      }
  } else
#endif
#if defined(SA_LIVE_SPARE)
  if (h->step.clock == SA_NONE && live && every > 1 && h->visits <= 16) {
    // (Few addresses: one live one in several scans)
    const uint32_t some = (SA_LIVE_GAP_HELD + h->visits - 1u) / h->visits;
    for (uint32_t p = 0; p < live * some; p++)
      for (uint32_t i = 0; i < h->visits; i++) {
        h->sched[n++] = (uint8_t)i;
        if (p % some == 0 &&
            h->live[p / some].to ==
                h->visit[(i + (h->visits + 1u) / 2u) % h->visits].to)
          h->sched[n++] = (uint8_t)(SA_SCHED_LIVE + p / some);
      }
  } else
#endif
#if defined(SA_LIVE_EVEN)
  if (h->step.clock == SA_NONE && live) {
    n = sa_order_even(every);
  } else
#endif
  if (h->step.clock == SA_NONE || !live) {
    for (uint32_t i = 0, g = 0; i < h->visits; i++) {
      h->sched[n++] = (uint8_t)i;
      if (live && ++g == gap) {
        h->sched[n++] = SA_SCHED_TURN;
        g = 0;
      }
    }
  } else {
    uint32_t k = (h->visits + 16u * every - 1u) / (16u * every);
    if (k < 3u - every)
      k = 3u - every;
#if defined(SA_EARLY_LIVE)
    k += every - 1u;
#endif
#if defined(SA_LIVE_EVEN)
    // (Every sweep reads them all: with more of them the others would wait)
    if (k > 2 && live > 2)
      k = 2;
#endif
    if (k > 8)
      k = 8;
    for (uint32_t p = 0; p < k; p++) {
      uint32_t l = 0;
      for (uint32_t i = 0; i < h->visits; i++) {
        const uint32_t to = h->visit[i].step;
        if (to % k != p)
          continue;
        while (l < live && h->live[l].step < to)
          h->sched[n++] = (uint8_t)(SA_SCHED_LIVE + l++);
        h->sched[n++] = (uint8_t)i;
      }
      while (l < live)
        h->sched[n++] = (uint8_t)(SA_SCHED_LIVE + l++);
    }
  }
  h->sched_n = (uint8_t)n;
  uint32_t at = 0;
  while (h->sched[at] != due)
    at++;
  h->sched_at = (uint8_t)at;
}

static void sa_learn_start(bool forget);

// The blocking walk, whichever block it is
SA_COLD ROOM_COLD static void sa_walk_now(uint16_t *out) {
  if (sa_wire) {
    sw_read(&sa_wire_walk, sa_order_site, sa_order_n, out);
    return;
  }
  sa_scan_t slow = sa_active->scan;
  slow.settle_us = sa_ram.chain.own_us;
  if (slow.settle_us < SA_MIN_SETTLE_US)
    slow.settle_us = SA_MIN_SETTLE_US;
  sa_ahead.on = false;
  sa_walk(&slow, sa_order_site, sa_order_n, out, false);
}

SA_COLD ROOM_COLD __attribute__((noinline)) static bool sa_chain_start(void) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  if (!sa_chain_load()) {
    sa_chain_fails = SA_CHAIN_TRIES;
    return false;
  }
  sa_walk_now(r->first);
  // (A counter without a reset only goes round: it is where the walk left it)
  if (sa_wire)
    r->hw.step.pos = sa_wire_walk.pos;
  sa_live_tail = 0;
  sa_live_set.n = 0xFF;
  sa_chain_order(1);
  sa_chain_settle();
  sa_chain_started = true;
  sa_hw_chain_start(&r->hw);
  const uint32_t from = timer_read();
  bool ok = false;
  while (!ok && timer_elapsed(from) <= r->stall_ms)
    ok = r->hw.seq[r->hw.cols - 1] != 0;
  // Every reading must belong to its key: nearer to the walk's reading of it
  // than (twice over) to the walk's of the next key in the list, or within a
  // few counts. No two sensors rest the same, so a mixed-up order shows.
  uint32_t own = 0, next = 0;
  for (uint32_t j = 0; j < sa_order_n; j++) {
    const int32_t v = sa_order_val[j];
    const int32_t a = v - r->first[j];
    const int32_t b = v - r->first[j + 1u < sa_order_n ? j + 1u : 0];
    own += (uint32_t)(a < 0 ? -a : a);
    next += (uint32_t)(b < 0 ? -b : b);
  }
  if (!ok || (own > 8u * sa_order_n && own * 2 > next)) {
    sa_chain_end();
    sa_chain_fails++;
    return false;
  }
  r->seen_at = timer_read();
  sa_learn_start(false);
  return true;
}

// Time a scan takes, us (0: the old walk reads the keys, not known)
uint32_t analog_scan_us(void) {
  return sa_state == 1 && sa_chain_started
             ? sa_ram.chain.period / SA_HW_CYCLES_PER_US
             : 0;
}

// Which address key `j` of the scan's order is on
SA_LIVE static uint32_t sa_visit_of(uint32_t j) {
  const sa_chain_t *const h = &sa_ram.chain.hw;
  uint32_t c = 0;
  while (h->visit[c].to + h->visit[c].n <= &sa_order_val[j])
    c++;
  return c;
}

//--------------------------------------------------------------------+
// Live read (round 8): the matrix names the keys that move or are held, and
// the chain reads them again between the addresses of its scan. Every address
// still waits its whole settle; the other keys only come round less often.
//--------------------------------------------------------------------+

#if defined(MATRIX_LIVE)
static bool sa_live_on(void) { return !soul_settings->live_off; }

#if defined(SA_LIVE_CHECK)
// Does a live reading say the same as the scan's own of that key? While the
// key stands still the scan's reading is compared with the live ones before
// and after it. Off by SA_AGREE_MOST counts on average (twice that where
// both waited as long): no more early ones, or none at all.
#define SA_AGREE_N 16
#define SA_AGREE_MOST 4 // counts
static struct {
  uint32_t seq;
  int32_t was, sum; // 1/16 counts
  uint8_t n;
} sa_agree[ANALOG_LIVE_KEYS];

SA_LIVE static void sa_live_agree(uint32_t k, int32_t raw16, bool early) {
  const uint32_t j = sa_live_set.at[k];
  uint32_t c = 0;
  while (sa_col_start[c + 1] <= j)
    c++;
  const uint32_t seq = sa_ram.chain.hw.seq[c];
  const int32_t was = sa_agree[k].was, d = raw16 - was;
  if (sa_agree[k].seq && seq != sa_agree[k].seq && d < 8 * 16 && d > -8 * 16) {
    sa_agree[k].sum += (int32_t)sa_order_val[j] * 16 - (raw16 + was) / 2;
    if (++sa_agree[k].n == SA_AGREE_N) {
      const int32_t most = SA_AGREE_MOST * 16 * SA_AGREE_N;
      const int32_t sum = sa_agree[k].sum < 0 ? -sa_agree[k].sum : sa_agree[k].sum;
      if (sum > (early ? most : 2 * most)) {
        sa_live_bad = early ? 1 : 2;
#if defined(SA_EARLY_LIVE)
        sa_ram.chain.early.good = 0;
#endif
        sa_live_set.n = 0xFF; // (the order is made again)
      }
      sa_agree[k].n = 0;
      sa_agree[k].sum = 0;
    }
  }
  sa_agree[k].seq = seq;
  sa_agree[k].was = raw16;
}
#elif defined(SA_LIVE_PROVED)
#include "soul_live_check.h"
static live_check_t sa_agree = {.key = LC_NONE};

static void sa_live_agree(uint32_t k, int32_t raw16) {
  if (live_check(&sa_agree, sa_live_set.key[k],
                 sa_ram.chain.hw.seq[sa_live_set.col[k]],
                 (int32_t)sa_order_val[sa_live_set.at[k]] * 16, raw16)) {
    sa_live_bad = 2;
    sa_live_set.n = 0xFF; // (the order is made again)
  }
}
#endif

#if defined(SA_LIVE_EVEN)
static uint8_t sa_live_fast;
void analog_live_fast(uint32_t n) { sa_live_fast = (uint8_t)n; }
uint32_t analog_live_columns(void) {
  return sa_ram.chain.hw.live_n && sa_chain_started ? sa_live_cols : 0;
}
#endif

SA_LIVE void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  sa_chain_t *const h = &sa_ram.chain.hw;
  if (sa_state != 1 || !sa_chain_started)
    return;
#if defined(SA_LIVE_PROVED)
  if (sa_live_bad > 1)
    n = 0;
#endif
  if (!sa_live_on())
    n = 0;
#if defined(SA_USB_LOCK)
  // (Called once a scan at least)
  static uint8_t asks;
  if (n && (n != sa_live_set.n || !(++asks & 15u)))
    sa_lock_ask();
#endif
  if (n == sa_live_set.n && every == sa_live_set.every &&
#if defined(SA_LIVE_EVEN)
      (!n || sa_live_fast == sa_live_set.fast) &&
#endif
      !memcmp(keys, sa_live_set.key, n))
    return;
#if defined(SA_USB_LOCK)
  // (Only another of them that moves: the order goes on as it is. Started
  // afresh each time, it would pass over a live key's turn again and again)
  const bool same = n == sa_live_set.n &&
                    ((every ^ sa_live_set.every) & 0xFFu) == 0 &&
                    !memcmp(keys, sa_live_set.key, n);
#endif
  memcpy(sa_live_set.key, keys, n);
  sa_live_set.n = (uint8_t)n;
  sa_live_set.every = every;
#if defined(SA_USB_LOCK)
  // The address read in step with the PC: that of the keys with a bit from 8
  // on, if it is only one
  const uint32_t fast = every >> 8;
  uint32_t lock = SA_NONE;
  every &= 0xFFu;
#endif
#if defined(SA_LIVE_CHECK)
  memset(sa_agree, 0, sizeof(sa_agree));
#elif defined(SA_LIVE_PROVED)
  live_check_keys(&sa_agree, keys, n);
#endif
#if defined(SA_LIVE_EVEN)
  uint32_t moves = 0, cols = 0; // (bits of addresses, and of columns)
  sa_live_set.fast = sa_live_fast;
#endif

  // Keys on the same address share a visit. (Few keys on an address: more
  // addresses, each is short)
  const uint32_t most = h->visits > 16 ? SA_LIVE_SLOTS : SA_LIVE_SLOTS / 2;
  sa_visit_t slot[SA_LIVE_SLOTS];
  uint32_t slot_keys[SA_LIVE_SLOTS], used = 0;
  uint8_t at[SA_LIVE_SLOTS];
  for (uint32_t k = 0; k < n; k++) {
    uint32_t j = 0, c = 0, s = 0;
    while (j < sa_order_n && sa_order_key[j] != keys[k])
      j++;
    if (j == sa_order_n)
      continue;
#if defined(SA_LIVE_PROVED)
    sa_live_set.at[k] = (uint8_t)j;
#endif
    c = sa_visit_of(j);
#if defined(SA_LIVE_PROVED) && !defined(SA_LIVE_CHECK)
    sa_live_set.col[k] = h->visit[c].col;
#endif
#if defined(SA_USB_LOCK)
    if (fast >> k & 1u)
      lock = lock == SA_NONE || lock == c ? c : SA_LOCK_MANY;
#endif
    // In the order of the addresses (a counter meets them so)
    while (s < used && at[s] < c)
      s++;
    if (s == used || at[s] != c) {
      if (used == most)
        continue;
      for (uint32_t i = used++; i > s; i--) {
        slot[i] = slot[i - 1];
        slot_keys[i] = slot_keys[i - 1];
        at[i] = at[i - 1];
      }
      at[s] = (uint8_t)c;
      slot[s] = h->visit[c];
      slot[s].osq3 = slot[s].osq2 = slot[s].osq1 = 0;
      slot[s].n = 0;
      slot_keys[s] = 0;
    }
    const uint32_t m = slot_keys[s] >> 24;
    if (m == SA_LIVE_KEYS)
      continue;
    slot_keys[s] = (slot_keys[s] & 0xFFFFFFu) | (uint32_t)keys[k] << (8 * m) |
                   (m + 1u) << 24;
    for (uint32_t i = 0; i < SA_LIVE_READS; i++)
      sa_visit_seq(&slot[s], sa_site_channel(sa_order_site[j]));
#if defined(SA_LIVE_EVEN)
    cols |= 1u << h->visit[c].col;
    if (k < sa_live_fast)
      moves |= 1u << c % 32u;
#endif
  }
#if defined(SA_CHAIN_PACK)
  for (uint32_t s = 0; s < used; s++)
    sa_hw_chain_pack(&slot[s], &h->visit[at[s]]);
#endif
  sa_hw_chain_hold(true);
#if defined(SA_LIVE_EVEN)
  sa_live_cols = cols;
  sa_live_moves = 0;
  for (uint32_t s = 0; s < used; s++)
    if (moves >> at[s] % 32u & 1u)
      sa_live_moves |= (uint8_t)(1u << s);
#endif
  memcpy(h->live, slot, sizeof(slot));
  memcpy(h->live_keys, slot_keys, sizeof(slot_keys));
  h->live_n = (uint8_t)used;
#if defined(SA_USB_LOCK)
  // (Not with a counter that steps through the addresses, nor where one
  // reading takes longer than the PC's 125 us)
  h->lock = SA_NONE;
#if SOUL_AT32_VENDOR == SOUL_VENDOR_MADLIONS_V2
  // (No board of this build has one)
#define SA_LOCK_FITS true
#else
#define SA_LOCK_FITS (h->settle_bank < SA_LOCK_MICROFRAME / 2u)
#endif
  for (uint32_t i = 0; i < used && h->step.clock == SA_NONE && SA_LOCK_FITS; i++)
    if (at[i] == lock)
      h->lock = (uint8_t)i;
  if (!same)
#endif
    sa_chain_order(every);
  sa_hw_chain_hold(false);
}

bool analog_live_take(analog_live_t *out) {
  const sa_chain_t *const h = &sa_ram.chain.hw;
  if (sa_state != 1 || !sa_chain_started)
    return false;
  for (;;) {
    const uint32_t head = h->live_head;
    if (head == sa_live_tail)
      return false;
    // (Behind: only the newest is of use)
    if (head - sa_live_tail > SA_LIVE_RING - 1u)
      sa_live_tail = head - 1u;
    const sa_live_t *const r = &h->ring[sa_live_tail % SA_LIVE_RING];
    out->cycles = r->cyc;
#if defined(SA_USB_LOCK)
    sa_lock.read = r->cyc;
#endif
    out->n = (uint8_t)(r->keys >> 24);
#if defined(SA_EARLY_LIVE)
    const sa_visit_t *const before = r->before;
    const uint32_t row = (uint32_t)(before - h->visit);
#endif
    for (uint32_t k = 0; k < out->n && k < SA_LIVE_KEYS; k++) {
      uint32_t sum = 0;
      for (uint32_t i = 0; i < SA_LIVE_READS; i++)
        sum += r->v[k * SA_LIVE_READS + i];
      out->key[k] = (uint8_t)(r->keys >> (8 * k));
      sum = sum * 16u / SA_LIVE_READS;
#if defined(SA_LIVE_CHECK)
      uint32_t s = 0;
      while (s < sa_live_set.n && s < ANALOG_LIVE_KEYS &&
             sa_live_set.key[s] != out->key[k])
        s++;
      if (s >= sa_live_set.n || s == ANALOG_LIVE_KEYS)
        out->n = 0; // (off the list since)
#if defined(SA_EARLY_LIVE)
      else if (before)
        sum = sa_early_fix(row, sa_live_set.at[s], k, sum);
      if (!sum) // (not known what was there before)
        out->n = 0;
#endif
      if (!out->n)
        break;
#if defined(SA_EARLY_LIVE)
      sa_live_agree(s, (int32_t)sum, before != NULL);
#else
      sa_live_agree(s, (int32_t)sum, false);
#endif
#elif defined(SA_LIVE_PROVED)
      for (uint32_t s = 0; s < sa_live_set.n && s < ANALOG_LIVE_KEYS; s++)
        if (sa_live_set.key[s] == out->key[k])
          sa_live_agree(s, (int32_t)sum);
      // (Not to be trusted: the scan alone from here on)
      if (sa_live_bad)
        return false;
#endif
      out->raw16[k] = (uint16_t)sa_to_value(sum, 16);
    }
    sa_live_tail++;
    // (Written over meanwhile: the next one)
    if (h->live_head - sa_live_tail < SA_LIVE_RING - 1u)
      return true;
  }
}

// SCAN op 22 (docs/PROTOCOL.md)
SA_COLD ROOM_COLD static bool sa_live_command(const uint8_t *in, uint8_t *out) {
  if (in[2] > 1 || in[3] > 1)
    return false;
  const uint8_t off = !in[3];
  if (in[2] && off != soul_settings->live_off &&
      !wear_leveling_write(SOUL_SETTINGS_OFFSET +
                               offsetof(soul_settings_t, live_off),
                           &off, 1))
    out[1] = 4;
  out[2] = sa_live_on();
  out[3] = sa_chain_started;
#if defined(SA_EARLY_LIVE)
  // How long an early live reading waits (us, 0 = they wait as long as any),
  // the wait being measured, and what did not agree (1, 2)
  const sa_chain_ram_t *const r = &sa_ram.chain;
  if (sa_chain_started) {
    out[4] = r->early.good ? (uint8_t)(r->hw.settle_live / SA_HW_CYCLES_PER_US) : 0;
    out[5] = r->early.due ? (uint8_t)r->early.testing : 0;
  }
#endif
#if defined(SA_LIVE_PROVED)
  out[6] = sa_live_bad;
#endif
  return true;
}
#endif

//--------------------------------------------------------------------+
// Learnt settle (3.0): how long after a select change the reading is right
// depends on the board (its multiplexers, its sensors, how far apart its
// keys rest). The keyboard measures it itself, between scans, while no key
// moves: an address after a random other one, read a short time after the
// change (the time under test) and, without another change, once more long
// after it. The difference is what was left of the address before: over many
// pairs its share of the step between the two addresses is worked out for
// every multiplexer (a line through all the points, so sensors that rest
// close together only take longer), with its uncertainty.
//
// It starts at the default and goes down while no multiplexer keeps more
// than SA_LEARN_LIMIT of a step, sure within SA_LEARN_SURE deviations. What
// is used is the shortest proved time plus a quarter plus 1 us, at most the
// default. (Is the default clearly too short for this board, half as much
// again and twice as much are tried, and used.) It is saved, and tested again as it is used at every
// power-up and every half hour; a clear failure puts the default back at
// once, and after three of them it stays.
//--------------------------------------------------------------------+

#define SA_LEARN_LIMIT 0.006f // of the step (what is used leaves a third of it)
#define SA_LEARN_OFFSET 4.0f  // counts, the same for every step
#define SA_LEARN_SURE 2.0f
#define SA_LEARN_LEAST 64      // pairs of every multiplexer
#define SA_LEARN_SHOTS 5000u   // give up on a time after so many of each
#define SA_LEARN_STILL_MS 500  // after the last key moved
#define SA_LEARN_AGAIN_MS 1800000u
#define SA_LEARN_FAILS 3
#define SA_LEARN_MOVED 24 // counts: a key moved between scan and test

// The saved byte counts microseconds; twos on boards with a default from
// 128 us on, and so on (row power switches)
static uint32_t sa_learn_unit(void) { return 1u + sa_ram.chain.bank_us / 128u; }

// 0 = the default is in use
static uint32_t sa_learnt_us(void) {
  const uint8_t v = soul_settings->learn_settle;
#if defined(SOUL_NO_LEARN_SETTLE)
  return 0;
#endif
  if (soul_settings->learn_off || v == 0xFF)
    return 0;
  return v * sa_learn_unit();
}

SA_LIVE static bool sa_learn_save(uint8_t settle, uint8_t info) {
  const uint8_t was[2] = {soul_settings->learn_settle,
                          soul_settings->learn_info};
  const uint8_t v[2] = {settle, info};
  _Static_assert(offsetof(soul_settings_t, learn_info) ==
                     offsetof(soul_settings_t, learn_settle) + 1,
                 "written together");
  return !memcmp(was, v, 2) ||
         wear_leveling_write(SOUL_SETTINGS_OFFSET +
                                 offsetof(soul_settings_t, learn_settle),
                             v, 2);
}

// What a proved time is used as; the shortest ever used
static uint32_t sa_learn_margin(uint32_t us) {
  return us + us / 4u + (sa_ram.chain.power ? 10u : 1u);
}
static uint32_t sa_learn_least(void) { return sa_ram.chain.power ? 60 : 8; }

// Times to test, in 32nds of the default, which goes first; the two longer
// ones only when that is clearly too short
#define SA_LEARN_FIRST 2
static uint32_t sa_learn_level(uint32_t level) {
  static const uint8_t part[] = {64, 48, 32, 28, 24, 21, 18, 16, 14, 12, 10, 8, 6};
  return level < sizeof(part) ? sa_ram.chain.bank_us * part[level] / 32u : 0;
}

SA_LIVE static void sa_learn_test(uint32_t us) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  memset(r->learn.set, 0, sizeof(r->learn.set));
  r->learn.shots = 0;
  r->learn.testing = (uint16_t)us;
}

SA_LIVE static void sa_learn_start(bool forget) {
  sa_chain_ram_t *const r = &sa_ram.chain;
#if defined(SOUL_NO_LEARN_SETTLE)
  // (a compact build: the wiring's own time, or the owner's)
  (void)forget;
  memset(&r->learn, 0, sizeof(r->learn));
  r->learn.state = SA_LEARN_OFF;
  sa_chain_settle();
  return;
#endif
  if (forget)
    sa_learn_save(0, 0);
  memset(&r->learn, 0, sizeof(r->learn));
  r->learn.idle = timer_read();
  r->learn.seed = sa_hw_cycles() | 1u;
  // Which sets there are: an input after another address of the same bank,
  // or (8..15) of another one. An input with a single key has no step
  r->learn.banks = r->hw.visit[r->hw.visits - 1].bank != r->hw.visit[0].bank;
  uint32_t inputs = 0;
  for (uint32_t j = 0; j < sa_order_n; j++) {
    const uint32_t in = sa_site_input(sa_order_site[j]);
    const uint8_t bank = r->hw.visit[sa_visit_of(j)].bank;
    inputs = M_MAX(inputs, in + 1u);
    uint16_t sets = 0;
    for (uint32_t i = 0; i < sa_order_n; i++)
      if (i != j && sa_site_input(sa_order_site[i]) == in)
        sets |= (uint16_t)(
            1u << ((in + (r->hw.visit[sa_visit_of(i)].bank != bank ? 8u : 0u)) &
                   15u));
    if (!sets) {
      sets = (uint16_t)(1u << (in & 15u));
      r->learn.alone |= sets;
    }
    r->learn.need |= sets;
  }
  if (soul_settings->learn_off || r->bank_us < 8 || r->hw.visits < 2 ||
      inputs > (r->learn.banks ? 8u : 16u)) {
    r->learn.state = SA_LEARN_OFF;
  } else if (soul_settings->learn_settle == 0xFF) {
    r->learn.state = SA_LEARN_UNCLEAR;
  } else if (sa_learnt_us()) {
    r->learn.state = SA_LEARN_CHECKS;
    sa_learn_test(sa_learnt_us());
  } else {
    r->learn.state = SA_LEARN_RUNS;
    r->learn.level = SA_LEARN_FIRST;
    sa_learn_test(sa_learn_level(SA_LEARN_FIRST));
  }
  sa_chain_settle();
}

static float sa_absf(float x) { return x < 0 ? -x : x; }

// (w: 1, or what the part of `e` that has nothing to do with `x` goes with)
static void sa_learn_add(sa_learn_set_t *a, float x, float e, float w) {
  a->n += w * w;
  a->s += x * w;
  a->e += e * w;
  a->ss += x * x;
  a->se += x * e;
  a->ee += e * e;
}

// A set's result: 1 clean, -1 not (twice as sure: it is asked every round), 0
// more readings needed, 2 too close to the limit to be worth more. *var: the
// noise
SA_LIVE static int32_t sa_learn_set(const sa_learn_set_t *a, bool alone,
                                    float *var, float *left) {
  if (a->n < SA_LEARN_LEAST)
    return 0;
  const float ms = a->s / a->n, me = a->e / a->n;
  const float sxx = a->ss - ms * a->s, sxy = a->se - ms * a->e;
  const float syy = a->ee - me * a->e;
  const float slope = sxx > 1.0f ? sxy / sxx : 0;
  *var = (syy - slope * sxy) / (a->n - 2.0f);
  const float sure = SA_LEARN_SURE * SA_LEARN_SURE * *var;
  // At a step of nothing (a multiplexer to itself: as it is)
  const float off = sa_absf(me - slope * ms);
  const float d0 = SA_LEARN_OFFSET - off, e0 = sure / a->n;
  if (d0 < 0 && d0 * d0 > 4.0f * e0)
    return -1;
  if (alone)
    return d0 > 0 && d0 * d0 > e0;
  const float share = sa_absf(slope);
  *left = share > *left ? share : *left;
  if (sxx <= 1.0f)
    return 0;
  const float d1 = SA_LEARN_LIMIT - share, e1 = sure / sxx;
  if (d1 < 0 && d1 * d1 > 4.0f * e1)
    return -1;
  if (d0 > 0 && d0 * d0 > e0 && d1 > 0 && d1 * d1 > e1)
    return 1;
  return e1 < SA_LEARN_LIMIT * SA_LEARN_LIMIT / 16.0f ? 2 : 0;
}

// The time under test has its answer: 1 clean, 0 not, -1 clearly not
SA_LIVE static void sa_learn_done(int32_t clean, float noise, float left) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  r->learn.idle = timer_read();
  if (r->learn.state == SA_LEARN_CHECKS) {
    if (clean > 0) {
      r->learn.state = SA_LEARN_USED;
      r->learn.proved = r->learn.testing;
      return;
    }
    // The default at once, and learn afresh; not for ever
    const uint8_t fails = (uint8_t)(soul_settings->learn_info + 1u);
    sa_learn_save(fails >= SA_LEARN_FAILS ? 0xFF : 0, fails);
    sa_learn_start(false);
    return;
  }
  uint32_t next = 0;
  if (clean > 0) {
    if (!r->learn.proved)
      r->learn.quiet = noise;
    r->learn.proved = r->learn.testing;
    r->learn.worst = (uint16_t)(left * 10000.0f);
    if (r->learn.level >= SA_LEARN_FIRST)
      next = sa_learn_level(++r->learn.level);
    if (sa_learn_margin(next) < sa_learn_least())
      next = 0;
  } else if (clean < 0 && !r->learn.proved && r->learn.level) {
    next = sa_learn_level(--r->learn.level); // longer than the default
  }
  if (next) {
    sa_learn_test(next);
    return;
  }
  // As short as it goes
  const uint32_t unit = sa_learn_unit();
  uint32_t v = (sa_learn_margin(r->learn.proved) + unit - 1u) / unit;
  if (!r->learn.proved)
    v = 0xFF;
  else if (r->learn.level >= SA_LEARN_FIRST && v * unit >= r->bank_us)
    v = r->bank_us / unit; // (nothing to gain: the default)
  else if (v > 0xFE)
    v = 0xFE;
  sa_learn_save((uint8_t)v, soul_settings->learn_info);
  r->learn.state = v == 0xFF ? SA_LEARN_UNCLEAR : SA_LEARN_USED;
  sa_chain_settle();
}

#if defined(SA_EARLY_LIVE)
//--------------------------------------------------------------------+
// Early live reading (round 9): on a board that switches the power of its
// rows a row takes 150 to 200 us to settle, so a key read live cost the others
// most of a row's time and came round every half millisecond. What a reading
// is made of sooner than that is simple: `last` of the reading of the row
// before (its sensor dying away) and all but `own` of the key's own (its
// sensor still coming up). Both shares are the same for every key of an ADC
// input, whatever is pressed. The keyboard measures them itself as it does the
// settle (pairs of readings between scans while nobody types), at 3/8 of the
// settle in use, and takes them off every live reading. Where a line does not
// go through the points (another kind of board), 1/2 and 3/4 are tried, and
// failing that a live reading waits as long as any. An input with one key has
// nothing to measure by: that key waits too.
//
// While you play, sa_live_agree compares the live readings with the scan's.
//--------------------------------------------------------------------+

#define SA_EARLY_SURE 0.002f // each share is known to this, twice the deviation
#define SA_EARLY_MOST 0.12f  // and is not more than this
#define SA_EARLY_SHOTS 2000u // give an input up after so many of each

static void sa_early_test(uint32_t level) {
  static const uint8_t part[] = {3, 4, 6}; // 8ths of the settle
  sa_chain_ram_t *const r = &sa_ram.chain;
  memset(r->early.set, 0, sizeof(r->early.set));
  r->early.noise = 0;
  r->early.shots = 0;
  r->early.level = (uint8_t)level;
  r->early.testing =
      (uint16_t)(r->hw.settle / SA_HW_CYCLES_PER_US * part[level] / 8u);
}

SA_LIVE static void sa_early_start(void) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  r->early.good = 0;
  sa_live_set.n = 0xFF; // (the order is made again)
  r->early.due = r->early.rows && !sa_live_bad;
  sa_early_test(0);
}

// A live reading of key `j`, the `k`th of its visit, right after `row`, made
// what it would have been later (0: it is not known what was there before)
static uint32_t sa_early_fix(uint32_t row, uint32_t j, uint32_t k,
                             uint32_t raw16) {
  const sa_chain_ram_t *const r = &sa_ram.chain;
  const uint32_t in = sa_site_input(sa_order_site[j]);
  if (row >= r->hw.visits || r->early.at[row][in] == SA_NONE)
    return 0;
  const int32_t last = (int32_t)sa_order_val[r->early.at[row][in]] * 16;
  const int32_t v = (int32_t)raw16 +
                    (((int32_t)raw16 * r->early.fix[in][k].own -
                      last * r->early.fix[in][k].last) >>
                     16);
  return (uint32_t)M_MAX(1, M_MIN(v, SA_ADC_MAX * 16));
}

// A round of shots is over: are the shares known?
SA_LIVE static void sa_early_round(void) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  // The noise an average of 4 less one of 6 should have
  const float noise = r->early.noise / (float)r->early.shots * (5.0f / 12.0f);
  uint32_t good = 0;
  for (uint32_t in = 0; in < SA_LEARN_SETS; in++) {
    if (!((r->learn.need & ~r->learn.alone) >> in & 1))
      continue;
    // Where the keys of this input rest
    float rest = 0, keys = 0;
    for (uint32_t j = 0; j < sa_order_n; j++)
      if (sa_site_input(sa_order_site[j]) == in)
        rest += (float)sa_order_val[j], keys += 1.0f;
    rest /= keys;
    bool sure = true, never = false;
    for (uint32_t k = 0; k < SA_LIVE_KEYS; k++) {
      const sa_learn_set_t *const a = &r->early.set[in][k];
      // reading - key = last x (before - key) + own x key
      const float n = a->n / (rest * rest);
      if (n < SA_LEARN_LEAST) {
        sure = false;
        break;
      }
      const float ms = a->s / a->n, me = a->e / a->n;
      const float sxx = a->ss - ms * a->s, sxy = a->se - ms * a->e;
      const float last = sxx > 1.0f ? sxy / sxx : 0;
      const float own = me - last * ms;
      const float var = (a->ee - me * a->e - last * sxy) / (n - 2.0f);
      if (sxx <= 1.0f ||
          4.0f * var > SA_EARLY_SURE * SA_EARLY_SURE * sxx) {
        sure = false;
        break;
      }
      if (sa_absf(last) > SA_EARLY_MOST || sa_absf(own) > SA_EARLY_MOST ||
          var > 2.0f * noise + 2.0f) {
        // Not like that so soon: later, or not this input
        if (r->early.level < 2) {
          sa_early_test(r->early.level + 1u);
          return;
        }
        never = true;
        break;
      }
      const float all = 65536.0f / (1.0f - last + own);
      // (in use only from the end of all of it on)
      r->early.next[in][k].own = (int16_t)(all - 65536.0f);
      r->early.next[in][k].last = (int16_t)(all * last);
    }
    if (never)
      continue;
    if (sure)
      good |= 1u << in;
    else if (r->early.shots < SA_EARLY_SHOTS * SA_LEARN_SETS)
      return;
  }
  sa_hw_chain_hold(true);
  memcpy(r->early.fix, r->early.next, sizeof(r->early.fix));
  r->hw.settle_live = r->early.testing * SA_HW_CYCLES_PER_US;
  sa_hw_chain_hold(false);
  r->early.good = (uint16_t)good;
  r->early.due = false;
  sa_live_set.n = 0xFF;
  r->learn.idle = timer_read();
}
#endif

// Pairs of readings of one key (about 0.15 ms, 1 ms with row power switches),
// at most every third scan and only while nothing moves. One key a time: the
// first conversion after the wait has the least time of all in a scan, and a
// live read starts with any of them
SA_LIVE static void sa_learn_task(void) {
#if defined(SOUL_NO_LEARN_SETTLE)
  return;
#endif
  sa_chain_ram_t *const r = &sa_ram.chain;
  sa_chain_t *const h = &r->hw;
#if defined(SA_EARLY_LIVE)
  const bool early = r->learn.state == SA_LEARN_USED && r->early.due;
#else
  const bool early = false;
#endif
  if (r->learn.state == SA_LEARN_USED && !early) {
    // Check it again now and then
    if (sa_learnt_us() && timer_elapsed(r->learn.idle) > SA_LEARN_AGAIN_MS) {
      r->learn.state = SA_LEARN_CHECKS;
      sa_learn_test(sa_learnt_us());
#if defined(SA_EARLY_LIVE)
      // (What is in use stays until there is something newer)
      r->early.due = r->early.rows && !sa_live_bad;
      sa_early_test(0);
#endif
    }
    return;
  }
  if ((r->learn.state != SA_LEARN_RUNS && r->learn.state != SA_LEARN_CHECKS &&
       !early) ||
      sa_frames - r->learn.frame < 2)
    return;
  r->learn.frame = sa_frames;
  if (!matrix_still())
    r->learn.idle = timer_read();
  if (timer_elapsed(r->learn.idle) < SA_LEARN_STILL_MS)
    return;

  // The key, and before it one on the same multiplexer whose level is far
  // from it (not always the same one: the distance counts a half to all)
  const uint32_t j = r->learn.key;
  r->learn.key = (uint8_t)(j + 1u < sa_order_n ? j + 1u : 0);
  const uint32_t in = sa_site_input(sa_order_site[j]);
  uint32_t q = j, most = 0;
  int32_t step = 0;
  for (uint32_t i = 0; i < sa_order_n; i++) {
    r->learn.seed = r->learn.seed * 1664525u + 1013904223u;
    if (i == j || sa_site_input(sa_order_site[i]) != in)
      continue;
    const int32_t d = (int32_t)sa_order_val[i] - (int32_t)sa_order_val[j];
    uint32_t score = ((uint32_t)(d < 0 ? -d : d) + 1u) *
                     (256u + (r->learn.seed >> 24));
    // (Every second time one of another bank, where there are banks)
    if (r->learn.banks &&
        (h->visit[sa_visit_of(i)].bank != h->visit[sa_visit_of(j)].bank) !=
            (r->learn.shots / sa_order_n) % 2u)
      score >>= 9;
    if (score > most) {
      most = score;
      q = i;
      step = d;
    }
  }
  // (A multiplexer with a single key: any other address)
  const uint32_t c = sa_visit_of(j);
  const bool alone = q == j;
  const uint32_t p = !alone ? sa_visit_of(q) : c ? c - 1u : 1u;
  sa_visit_t from = h->visit[p], to = h->visit[c];
  from.osq3 = to.osq3 = sa_site_channel(sa_order_site[j]) * 0x02108421u;
  from.osq1 = to.osq1 = 0;
  from.n = to.n = 1;

  uint32_t lng = sa_learn_long(), sht = r->learn.testing;
  uint16_t slow[6];
#if defined(SA_EARLY_LIVE)
  // (As a live reading comes about: the row before settled as ever, the
  // readings of the 1st, 2nd and 3rd key one after the other. The input's
  // number in the sequence's third word stays clear of its length)
  uint16_t shot[SA_LIVE_KEYS * SA_LIVE_READS];
#define fast shot[0]
  if (early) {
    if (alone)
      return; // (nothing to tell its row before from)
    lng = r->hw.settle / SA_HW_CYCLES_PER_US;
    sht = r->early.testing;
    to.osq2 = to.osq3;
    to.osq1 = (SA_LIVE_KEYS * SA_LIVE_READS - 1u) << 20;
    to.n = SA_LIVE_KEYS * SA_LIVE_READS;
  }
#else
  uint16_t fast;
#endif
  sa_hw_chain_pause();
  bool ok = sa_hw_chain_shot(&from, lng, &fast) &&
            sa_hw_chain_shot(&to, sht, &fast);
  to.osq1 = 5u << 20; // (six of them: hardly any noise of its own)
  to.n = 6;
  ok = ok && sa_hw_chain_shot(&to, lng, slow);
  sa_hw_chain_resume();
  r->seen_at = timer_read(); // (the pause is no stall)
  if (!ok)
    return;
  float now = 0;
  for (uint32_t i = 0; i < 6; i++)
    now += (float)slow[i] * (1.0f / 6.0f);
  if (sa_absf(now - (float)sa_order_val[j]) > SA_LEARN_MOVED) {
    r->learn.idle = timer_read();
    return;
  }
#if defined(SA_EARLY_LIVE)
#undef fast
  if (early) {
    for (uint32_t k = 0; k < SA_LIVE_KEYS; k++) {
      float sum = 0;
      for (uint32_t i = 0; i < SA_LIVE_READS; i++)
        sum += (float)shot[k * SA_LIVE_READS + i];
      sa_learn_add(&r->early.set[in][k], (float)step,
                   sum * (1.0f / SA_LIVE_READS) - now, now);
    }
    for (uint32_t i = 0; i < 6; i++)
      r->early.noise += ((float)slow[i] - now) * ((float)slow[i] - now) * 0.2f;
    if (++r->early.shots % sa_order_n == 0)
      sa_early_round();
    return;
  }
  const uint16_t fast = shot[0];
#endif
  sa_learn_set_t *const a =
      &r->learn.set[in + (!alone && from.bank != to.bank ? 8u : 0u)];
  sa_learn_add(a, (float)step, (float)fast - now, 1.0f);

  // Once a round: is it answered?
  if (++r->learn.shots % sa_order_n)
    return;
  bool all = true;
  float noise = 0, left = 0;
  uint32_t sets = 0;
  for (uint32_t i = 0; i < SA_LEARN_SETS; i++) {
    if (!((r->learn.need >> i) & 1))
      continue;
    sets++;
    float var = 0;
    const int32_t is = sa_learn_set(&r->learn.set[i],
                                    (r->learn.alone >> i) & 1, &var, &left);
    noise = var > noise ? var : noise;
    // (Noisier than at the default: the edge of a jump is in it. Or just at
    // the limit: the time before is what counts)
    const bool rough =
        r->learn.proved &&
        (is == 2 || (is && var > 2.0f * r->learn.quiet + 1.0f));
    if (is < 0 || rough) {
      sa_learn_done(rough ? 0 : -1, 0, 0);
      return;
    }
    all &= is == 1;
  }
  if (all) {
    sa_learn_done(1, noise, left);
  } else if (r->learn.shots > SA_LEARN_SHOTS * sets) {
    // (A check that stays open is no failure)
    if (r->learn.state == SA_LEARN_CHECKS) {
      r->learn.state = SA_LEARN_USED;
      r->learn.idle = timer_read();
    } else {
      sa_learn_done(0, 0, 0);
    }
  }
}

// SCAN ops 20 (learnt settle) and 21 (the owner's settle), docs/PROTOCOL.md
SA_COLD ROOM_COLD static bool sa_settle_command(const uint8_t *in,
                                                uint8_t *out) {
  sa_chain_ram_t *const r = &sa_ram.chain;
  const uint8_t op = in[2], v = in[3];
  if (in[1] > 21 || op > 2)
    return false;
  const bool runs = sa_state == 1 && sa_chain_started;
  uint8_t r0 = runs ? 0 : 1;
  if (in[1] == 20 && op) {
    // 1: on (in [3] 1) or off (0); 2: forget and learn again
    if (op == 1 && v > 1)
      return false;
    const uint8_t off = op == 1 ? !v : soul_settings->learn_off;
    if (off != soul_settings->learn_off &&
        !wear_leveling_write(SOUL_SETTINGS_OFFSET +
                                 offsetof(soul_settings_t, learn_off),
                             &off, 1))
      r0 = 4;
    if (runs)
      sa_learn_start(op == 2);
    else if (op == 2)
      sa_learn_save(0, 0);
  }
  if (in[1] == 21 && op == 1) {
    // in [3] microseconds, 0 = the keyboard's own again
    if (v && (v < 6 || v > 60))
      r0 = 2;
    else if (v && (!runs || (v < r->own_us &&
                             (!r->learn.proved || v < r->learn.proved))))
      r0 = 3; // shorter than proved
    else if (!wear_leveling_write(SOUL_SETTINGS_OFFSET +
                                      offsetof(soul_settings_t, scan_settle),
                                  &v, 1))
      r0 = 4;
    else if (runs)
      sa_chain_settle();
  }
  out[1] = r0;
  out[8] = sa_chain_stored();
  out[9] = sa_chain_fails;
  out[13] = !soul_settings->learn_off;
  out[14] = soul_settings->learn_info;
  if (runs) {
    out[2] = r->learn.state;
    out[3] = r->learn.level;
    put16(&out[4], (uint16_t)(r->hw.settle / SA_HW_CYCLES_PER_US));
    put16(&out[6], r->own_us);
    put16(&out[10], r->learn.proved);
    out[12] = (uint8_t)M_MIN(r->learn.worst, 255);
    put16(&out[16], r->learn.testing);
    memcpy(&out[18], &r->learn.shots, 4);
    put16(&out[22], (uint16_t)(r->hw.settle_bank / SA_HW_CYCLES_PER_US));
    out[24] = r->hw.visits;
    out[25] = r->hw.step.clock != SA_NONE;
  }
  return true;
}

// false: read the keys with the blocking walk
static bool sa_chain_task(void) {
  if (!sa_col_n || sa_chain_fails >= SA_CHAIN_TRIES)
    return false;
  if (!sa_chain_started)
    return sa_chain_start();
  if (sa_chain_take())
    sa_ram.chain.seen_at = timer_read();
  else if (!sa_hw_chain_on() ||
           timer_elapsed(sa_ram.chain.seen_at) > sa_ram.chain.stall_ms) {
    // (A chain that ran for a while first starts counting afresh)
    if (sa_ram.chain.hw.seq[0] > 20000)
      sa_chain_fails = 0;
    sa_chain_fails++;
    sa_chain_end();
    return false;
  }
  sa_learn_task();
  return true;
}
#endif

#define sa_plan_sites sa_ram.plan.plan_sites
#define sa_base sa_ram.plan.base
#define sa_cur sa_ram.plan.cur

void *sw_hw_find_ram(void) { return sa_ram.finder; }

// The universal finder: its result (then the wiring the program stages, with
// keys) and whether the scan commands walk it instead of sa_plan
#if !defined(SA_RAM_SHARED)
static sw_wiring_t sw_work;
#endif
static sw_find_report_t sw_rep;
static sw_walk_t sw_work_walk;
static bool sa_use_wire;
enum { SA_JOB_NONE, SA_JOB_PENDING, SA_JOB_RUNNING, SA_JOB_DONE, SA_JOB_FAILED };
static volatile uint8_t sa_job;

// Runs a requested finder from the main loop (not from inside the command
// that asked for it, so the program can keep asking how far it is)
static void sa_task(void) {
#if !defined(SOUL_NO_FINDER)
  if (sa_job != SA_JOB_PENDING)
    return;
  sa_job = SA_JOB_RUNNING;
  sa_plan_n = 0;
  const uint8_t r = sw_find(&sw_work, &sw_rep);
  sa_job = r == SW_OK ? SA_JOB_DONE : SA_JOB_FAILED;
#endif
}

#if defined(SA_HOST_TEST)
void sa_test_task(void) { sa_task(); }
#endif

static uint16_t get16(const uint8_t *p) {
  return (uint16_t)(p[0] | (p[1] << 8));
}

// Use the finder's wiring (sw_work) as the plan: weak pulls while keys are
// found, push-pull (after the pin proof) for the timing check. A counter
// without reset keeps its position across plans (the proof's pull-up would
// clock it, so it locks on again from the staged keys' rest readings).
SA_SETUP ROOM_COLD static uint8_t sa_wire_plan(bool weak, uint8_t *detail) {
  // A scan with drive-checked pins is always walked push-pull (sw_prepare)
  if (sw_work.src.flags & SW_SRCF_DRIVEN)
    weak = false;
  uint32_t n = 0;
  *detail = sw_validate_scan(&sw_work, &n);
  if (*detail != SW_OK)
    return SA_E_WIRE;
  if (n > SA_MAX_SITES)
    return SA_E_SITES;
  const bool sync = sw_work.nstages && (sw_work.stage[0].flags & SW_SF_SYNC);
  if (!weak && sync && sw_work.nkeys == 0)
    return SA_E_SYNC;
  const int16_t pos = sw_work_walk.pos;
  const bool had = sa_use_wire && sw_work_walk.w == &sw_work;
  *detail = sw_prepare(&sw_work_walk, &sw_work, weak);
  if (*detail != SW_OK) {
    sa_use_wire = false;
    return *detail == SW_E_PROOF ? SA_E_PROOF : SA_E_WIRE;
  }
  if (sync) {
    if (!weak) {
      *detail = sw_sync(&sw_work_walk);
      if (*detail != SW_OK) {
        sa_wire_float(&sw_work);
        sa_use_wire = false;
        return SA_E_SYNC;
      }
    } else {
      // Weak pulls: nothing moved the counter, any phase will do as long
      // as it is kept
      sw_work_walk.pos = had && pos >= 0 ? pos : 0;
    }
  }
  sa_use_wire = true;
  return SA_OK;
}

// Plan check + the full site list, in walking order
SA_SETUP ROOM_COLD static uint8_t sa_plan_ready(void) {
  if (sa_use_wire) {
    uint32_t n = 0;
    if (sw_validate_scan(&sw_work, &n) != SW_OK || n > SA_MAX_SITES)
      return SA_E_WIRE;
    for (uint32_t i = 0; i < n; i++)
      sa_plan_sites[i] = (uint16_t)i;
    sa_plan_n = n;
    return SA_OK;
  }
#if defined(SOUL_ONLY_WIRE)
  return SA_E_COUNTS;
#endif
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

SA_SETUP ROOM_COLD static void sa_plan_scan(uint16_t *dst, uint32_t samples) {
  uint32_t *const acc = sa_ram.plan.acc;
  memset(acc, 0, sa_plan_n * sizeof(acc[0]));
  if (!sa_use_wire)
    sa_scan_prepare(&sa_plan);
  for (uint32_t r = 0; r < samples; r++) {
    if (sa_use_wire)
      sw_read(&sw_work_walk, sa_plan_sites, sa_plan_n, dst);
    else
      sa_walk(&sa_plan, sa_plan_sites, sa_plan_n, dst, false);
    for (uint32_t i = 0; i < sa_plan_n; i++)
      acc[i] += dst[i];
  }
  for (uint32_t i = 0; i < sa_plan_n; i++)
    dst[i] = (uint16_t)(acc[i] / samples);
}

ROOM_COLD static bool sa_finder_free(void) {
  return sa_state != 1 && sa_job != SA_JOB_PENDING && sa_job != SA_JOB_RUNNING;
}

bool sa_finder_busy(void) {
  return sa_job == SA_JOB_PENDING || sa_job == SA_JOB_RUNNING;
}

// A control or input pin of the saved key wiring (the wiring block, and the
// SOULWIRE block it points at), whether or not it is scanning now
SA_SETUP ROOM_COLD bool sa_wiring_has_pin(uint8_t pin) {
  const sa_block_t *b = sa_block_written();
  if (!b)
    return false;
  if (!(b->scan.flags & SA_FLAG_WIRE)) {
    uint8_t pins[SA_MAX_ADDR + SA_MAX_HOLD + 4];
    const uint32_t n = sa_control_pins(&b->scan, pins);
    if (memchr(pins, pin, n))
      return true;
    for (uint32_t i = 0; i < b->scan.num_inputs && i < SA_MAX_INPUTS; i++)
      if (b->scan.input_ch[i] < 16 && sa_adc_pin[b->scan.input_ch[i]] == pin)
        return true;
    return false;
  }
  const sw_wiring_t *w = sa_wire_page();
  if (sw_validate(w) != SW_OK)
    return false;
  uint8_t pins[SW_MAX_CONTROL];
  const uint32_t n = sw_control_pins(w, pins);
  if (memchr(pins, pin, n))
    return true;
  if (w->src.kind == SW_SRC_ADC) {
    for (uint32_t i = 0; i < w->src.ninputs && i < SW_MAX_INPUTS; i++)
      if (w->src.ch[i] < 16 && sa_adc_pin[w->src.ch[i]] == pin)
        return true;
  } else {
    for (uint32_t b2 = 0; b2 < 2; b2++)
      if (w->src.spi[b2][2] == pin)
        return true;
  }
  return false;
}

// Universal finder status and the SOULWIRE block in parts: SCAN ops 5..9;
// op 10 drives and samples for the finder report
SA_COLD ROOM_COLD static bool sa_wire_command(const uint8_t *in, uint8_t *out) {
  const uint8_t op = in[1];
  const uint32_t size = sizeof(sw_wiring_t);
  switch (op) {
  case 5: {
    // Start: in [2] flags (bit0: the owner allows driving pins that pass
    // the drive check), [3..16] pins this board must not have touched (bit
    // per pin id) -> out [1] reason (0 = started). Runs from the main loop;
    // ask with op 6 how far it is.
    // (Refused where the finder has a file of its own, SOUL_NO_FINDER)
#if !defined(SOUL_NO_FINDER)
    if (in[2] & ~1u)
      return false;
    if (!sa_finder_free()) {
      out[1] = sa_state == 1 ? SA_E_ACTIVE : SA_E_BUSY;
      return true;
    }
    sw_find_drive = (in[2] & 1) != 0;
    memcpy(sw_forbid, &in[3], sizeof(sw_forbid));
    sa_use_wire = false;
    sa_plan_n = 0;
    memset(&sw_rep, 0, sizeof(sw_rep));
    sw_progress.phase = SW_PH_IDLE;
    sa_job = SA_JOB_PENDING;
    out[1] = SA_OK;
    return true;
#else
    return false;
#endif
  }
  case 6: {
    // Status -> out [1] job (0 none, 1 waiting, 2 running, 3 done, 4 failed)
    // [2] phase (SW_PH_*) [3] pin [4] done [5] of [6] reason [7..10]
    // snapshots [11] idle high [12] SPI ADC [13] inputs [14] floating pins
    // [15..62] why it failed (text)
    out[1] = sa_job;
    out[2] = sw_progress.phase;
    out[3] = sw_progress.pin;
    out[4] = sw_progress.done;
    out[5] = sw_progress.total;
    out[6] = sw_rep.reason;
    memcpy(&out[7], &sw_rep.snapshots, 4);
    out[11] = sw_rep.idle_high;
    out[12] = sw_rep.spi;
    out[13] = sw_rep.ninputs_seen;
    uint8_t floating = 0;
    for (uint32_t i = 0; i < sizeof(sw_rep.floating); i++)
      for (uint8_t b = sw_rep.floating[i]; b; b &= (uint8_t)(b - 1))
        floating++;
    out[14] = floating;
    memcpy(&out[15], sw_rep.why, 47);
    out[62] = 0;
    out[63] = sw_rep.ndriven;
    return true;
  }
  case 7: {
    // Read the working SOULWIRE block: in [2..3] offset -> out [1..2] size
    // [3] n [4..59] bytes
    if (sa_job == SA_JOB_PENDING || sa_job == SA_JOB_RUNNING)
      return false;
    const uint32_t off = get16(&in[2]);
    const uint32_t n = off >= size ? 0 : (size - off < 56 ? size - off : 56);
    put16(&out[1], (uint16_t)size);
    out[3] = (uint8_t)n;
    memcpy(&out[4], (const uint8_t *)&sw_work + off, n);
#if defined(SA_RAM_SHARED)
    if (sa_state == 1) // (there is none while the keys are scanned)
      memset(&out[4], 0, n);
#endif
    return true;
  }
  case 8: {
    // Change the working block: in [2..3] offset [4] len (<= 56) [5..]
    const uint32_t off = get16(&in[2]), len = in[4];
    if (!sa_finder_free() || len > 56 || off + len > size)
      return false;
    // Only the finder marks a scan as using drive-checked pins (when the
    // owner allowed it): the program can't switch that on
    const uint8_t was = sw_work.src.flags;
    memcpy((uint8_t *)&sw_work + off, &in[5], len);
    if ((sw_work.src.flags & SW_SRCF_DRIVEN) && !(was & SW_SRCF_DRIVEN)) {
      sw_work.src.flags = was;
      return false;
    }
    sa_use_wire = false; // walked again only after op 9
    return true;
  }
  case 9: {
    // Scan the working block with ops 1..4 (until the next PLAN): in [2]
    // 1 weak pulls, 0 push-pull -> out [1] reason [2..3] sites [4] the
    // SOULWIRE reason (SW_E_*)
    if (in[2] > 1)
      return false;
    if (!sa_finder_free()) {
      out[1] = sa_state == 1 ? SA_E_ACTIVE : SA_E_BUSY;
      return true;
    }
    uint8_t detail = SW_OK;
    uint8_t r = sa_wire_plan(in[2] == 1, &detail);
    if (r == SA_OK)
      r = sa_plan_ready();
    out[1] = r;
    put16(&out[2], r == SA_OK ? (uint16_t)sa_plan_n : 0);
    out[4] = detail;
    return true;
  }
#if !defined(SOUL_ONLY_WIRE)
  case 10: {
    // Drive and sample (the finder report's drive survey): drive up to 4
    // pins push-pull at once, only with the owner's leave and only after
    // each pin reads back its level about a microsecond later (else all
    // float at once), and read ADC channels while they are driven.
    // in [2] 1 = the owner allows driving [3] settle us (1..100) [4]
    // samples (1..8) [5] npins (1..4) [6..9] pins [10] levels (bit i = pin
    // i high) [11] repeat (1..64: driven and let go that many times, a
    // clock for a counter; the channels are read on the last one) [12] nch
    // (0..15) [13..27] channels.
    // -> out [1] 0 ok, 1 refused (bad request, no leave, finder busy, an
    // unusable or repeated pin, a pin whose own channel is in the list), 2
    // a pin did not follow (all floated; [2] the pins that did), 3 a pin's
    // own ADC input moves by itself (another chip drives it; [2] its index
    // [3..4] lowest [5..6] highest [7..22] the 8 readings, u16 each)
    // [2] pins that followed [3..] u16 average per channel
    const uint8_t settle = in[3], samples = in[4], np = in[5];
    const uint8_t rep = in[11], nch = in[12];
    const uint8_t *pins = &in[6], *ch = &in[13];
    out[1] = 1;
    out[2] = 0;
    if (in[2] != 1 || !sa_finder_free() || settle - 1u >= 100 ||
        samples - 1u >= 8 || np - 1u >= 4 || rep - 1u >= 64 || nch > 15)
      return true;
    for (uint8_t c = 0; c < nch; c++)
      if (ch[c] >= 16)
        return true;
    for (uint8_t i = 0; i < np; i++) {
      const int a = sa_adc_channel_of(pins[i]);
      if (!sa_pin_usable(pins[i]) || memchr(pins, pins[i], i) ||
          (a >= 0 && memchr(ch, a, nch)))
        return true;
    }
    for (uint8_t i = 0; i < np; i++) {
      const int a = sa_adc_channel_of(pins[i]);
      if (a < 0)
        continue;
      // Settled, the first conversions thrown away (they still carry the
      // last channel's charge), one stray reading forgiven (sw_adc_steady)
      sa_hw_pin_mode(pins[i], SA_MODE_ANALOG);
      uint16_t raw[8], spread;
      (void)sw_adc_steady((uint8_t)a, 8, &spread, raw);
      sa_hw_pin_mode(pins[i], SA_MODE_FLOAT);
      if (spread > 300) {
        uint16_t lo = 0xFFFF, hi = 0;
        for (uint8_t s = 0; s < 8; s++) {
          lo = raw[s] < lo ? raw[s] : lo;
          hi = raw[s] > hi ? raw[s] : hi;
          put16(&out[7 + s * 2], raw[s]);
        }
        out[1] = 3;
        out[2] = i;
        put16(&out[3], lo);
        put16(&out[5], hi);
        return true;
      }
    }
    for (uint8_t c = 0; c < nch; c++)
      sa_hw_pin_mode(sa_adc_pin[ch[c]], SA_MODE_ANALOG);
    uint16_t avg[15];
    const uint8_t all = (uint8_t)((1u << np) - 1);
    for (uint8_t r = 0; r < rep; r++) {
      if (r)
        sa_hw_delay_us(settle);
      const uint8_t ok = sa_hw_drive_sample(pins, np, in[10], settle, ch,
                                            r + 1 == rep ? nch : 0, samples, avg);
      out[2] = ok;
      if (ok != all) {
        out[1] = 2;
        return true;
      }
    }
    out[1] = 0;
    for (uint8_t c = 0; c < nch; c++)
      put16(&out[3 + c * 2], avg[c]);
    return true;
  }
  case 11: {
    // Raw ADC readings (finder report): in [2] channel 0..15 [3] pin mode
    // first (0 keep, 1 analog, 2 floating, 3 weak pull-up, 4 weak pull-down)
    // [4] n (1..28) [5] wait in us before the first reading (0..200) -> out
    // [1] 0 ok, 1 refused (finder busy, bad request, unusable pin) [2] n
    // [3..] n readings back to back, u16 each, nothing thrown away. The pin
    // floats afterwards (unless mode 0). Never driven.
    static const uint8_t modes[5] = {0, SA_MODE_ANALOG, SA_MODE_FLOAT,
                                     SA_MODE_PULL_UP, SA_MODE_PULL_DOWN};
    const uint8_t ch = in[2], mode = in[3], n = in[4], wait = in[5];
    out[1] = 1;
    out[2] = 0;
    if (!sa_finder_free() || ch >= 16 || mode > 4 || n - 1u >= 28 ||
        wait > 200 || !sa_pin_usable(sa_adc_pin[ch]))
      return true;
    const uint8_t pin = sa_adc_pin[ch];
    if (mode)
      sa_hw_pin_mode(pin, modes[mode]);
    sa_hw_delay_us(wait);
    for (uint8_t i = 0; i < n; i++)
      put16(&out[3 + i * 2], sa_hw_adc(ch));
    if (mode)
      sa_hw_pin_mode(pin, SA_MODE_FLOAT);
    out[1] = 0;
    out[2] = n;
    return true;
  }
#endif
  case 12: {
    // The last finder run's notes (why pins and inputs were left out) ->
    // out [1] n (<= 10) [2..] n x (pin, code, a u16, b u16)
    if (sa_job == SA_JOB_PENDING || sa_job == SA_JOB_RUNNING)
      return false;
    const uint8_t n = sw_rep.nnotes <= SW_MAX_NOTES ? sw_rep.nnotes : 0;
    out[1] = n;
    for (uint8_t i = 0; i < n; i++) {
      uint8_t *const o = &out[2 + i * 6];
      o[0] = sw_rep.note[i].pin;
      o[1] = sw_rep.note[i].code;
      put16(&o[2], sw_rep.note[i].a);
      put16(&o[4], sw_rep.note[i].b);
    }
    return true;
  }
  default:
    return false;
  }
}

// Commit the staged wiring block (SA_FLAG_WIRE) together with the working
// SOULWIRE block: both checked, every control pin proved, both pages written
// and read back. BOARD op 4.
SA_SETUP ROOM_COLD static uint8_t sa_wire_commit(uint8_t *detail) {
  uint8_t r = sa_block_validate(&sa_stage);
  *detail = SW_OK;
  if (r == SA_OK &&
      sa_fnv1a(&sa_stage, offsetof(sa_block_t, check)) != sa_stage.check)
    r = SA_E_CHECK;
  if (r == SA_OK && !(sa_stage.scan.flags & SA_FLAG_WIRE))
    r = SA_E_COUNTS;
  if (r == SA_OK && !sa_finder_free())
    r = SA_E_ACTIVE;
  if (r == SA_OK) {
    *detail = sw_validate(&sw_work);
    if (*detail != SW_OK || !sa_wire_matches(&sa_stage, &sw_work))
      r = SA_E_WIRE;
  }
  if (r == SA_OK) {
    sw_power_on(&sw_work); // a sensor supply first: it frees the other pins
    if (sw_prove(&sw_work) != SW_OK)
      r = SA_E_PROOF;
  }
  // The SOULWIRE page first: the wiring block that points at it last
  if (r == SA_OK &&
      (!sa_hw_wire_write(&sw_work, sizeof(sw_work)) ||
       memcmp(sa_hw_wire_page(), &sw_work, sizeof(sw_work)) != 0 ||
       !sa_hw_page_write(&sa_stage, sizeof(sa_stage)) ||
       memcmp(sa_hw_page(), &sa_stage, sizeof(sa_stage)) != 0))
    r = SA_E_FLASH;
  return r;
}

SA_COLD ROOM_COLD bool sa_command(const uint8_t *in, uint8_t *out,
                                  bool *handled) {
  *handled = true;
  // While the universal finder runs (the command came in through its USB
  // poll) only INFO and its status are answered
  if ((sa_job == SA_JOB_PENDING || sa_job == SA_JOB_RUNNING) &&
      in[0] != SA_CMD_INFO && !(in[0] == SA_CMD_SCAN && in[1] == 6)) {
    if (in[0] < SA_CMD_LEAVE || in[0] > SA_CMD_BOARD) {
      *handled = false;
      return false;
    }
    out[1] = SA_E_BUSY;
    return false;
  }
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
    // [24] usable pins PF0..PF7 (ids 80..87), same bit order
    out[24] = 0;
    for (uint8_t p = 80; p < 88; p++)
      if (sa_pin_usable(p))
        out[24] |= (uint8_t)(1u << (p - 80));
    // [21] which updater Soul sits behind (soul_vendor.h SOUL_VENDOR_*)
    out[21] = sa_hw_vendor();
#if defined(SOUL_N32H)
    // [30] which keyboard, where one build runs on boards with key maps of
    // their own (app/at32maps.mjs board)
    out[30] = sa_hw_board();
#endif
    // [22] the universal finder (SCAN ops 5..9, BOARD ops 4..5): SOULWIRE
    // version; [23] 1 = the scan runs from a SOULWIRE block
    out[22] = SW_VERSION;
    out[23] = sa_wire != NULL;
    // [25] 1 = the universal finder can drive drive-checked pins
    out[25] = 1;
    // [26] 1 = SCAN op 10 (drive and sample, the finder report's survey)
    out[26] = SA_OLD_FINDER;
    // [27] 1 = SCAN op 11 (raw ADC readings) and op 12 (finder notes)
    out[27] = SA_OLD_FINDER;
    // [28] SCAN ops 13..19 (lighting from a saved light block): 2 = with
    // the test's probe, settle and bit-bang sender and the order byte's
    // bit-bang bit (1 = the first lighting, Soul AT32 1.10); 0 = this build
    // has no LED driver
    out[28] = SA_LIGHT ? 2 + SL_CHIP : 0;
    // [40..43] the polling rate: USB link, rate in effect, key reads a
    // second (sa_hw_usb_rate). Kept apart from the finder's bytes above.
    sa_hw_usb_rate(&out[40]);
#if defined(SA_CHAIN)
    // [29] 2 = SCAN ops 20 (learnt settle) and 21 (the owner's settle); 1 =
    // Soul AT32 1.15 to 1.17, whose op 20 was a test with keys held
    out[29] = 2;
    // (The main loop no longer waits for the keys: its count is not theirs)
    if (sa_state == 1 && sa_chain_started && sa_ram.chain.period)
      put16(&out[42], (uint16_t)(F_CPU / sa_ram.chain.period));
#endif
    return true;
  }
#if !defined(SOUL_ONLY_WIRE)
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
    sa_use_wire = false;
    return true;
  }
#endif
  case SA_CMD_SCAN: {
    // in [1] op: 0 check, 1 baseline, 2 top changes, 3 read values, 4 scan;
    // 5..9 the universal finder, 10 drive and sample, 11 raw ADC, 12 finder
    // notes (sa_wire_command); 13..19 lighting (src/soul_light.c)
    const uint8_t op = in[1];
#if SA_LIGHT
    if (op >= SL_SCAN_OP && op < SL_SCAN_OP + SL_NUM_OPS)
      return sl_command((uint8_t)(op - SL_SCAN_OP), in, out);
#endif
#if defined(SA_CHAIN)
#if defined(MATRIX_LIVE)
    if (op == 22)
      return sa_live_command(in, out);
#endif
    if (op >= 20)
      return sa_settle_command(in, out);
#elif defined(SA_WALK_LIVE)
    if (op == 22)
      return swl_command(in, out);
#endif
    if (op >= 5)
      return sa_wire_command(in, out);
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
    // in [1] op: 0 read, 1 stage, 2 commit, 3 erase (both pages), 4 commit
    // with the working SOULWIRE block, 5 read the SOULWIRE page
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
      // A block whose scan is a SOULWIRE block goes in with it (op 4)
      if (r == SA_OK && (sa_stage.scan.flags & SA_FLAG_WIRE))
        r = SA_E_COUNTS;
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
#if defined(SA_CHAIN)
      sa_chain_end();
#endif
      bool ok = sa_hw_page_erase();
      const uint8_t *wp = sa_hw_wire_page();
      bool blank = true;
      for (uint32_t i = 0; i < sizeof(sw_wiring_t); i++)
        blank &= wp[i] == 0xFF;
      if (!blank)
        ok &= sa_hw_wire_erase();
      if (sa_wire)
        sa_wire_float(sa_wire);
      sa_wire = NULL;
      sa_state = 0;
      sa_order_n = 0;
#if defined(SA_RAM_SHARED)
      memset(&sa_two, 0, sizeof(sa_two));
#endif
#if defined(ANALOG_HAS_COLUMN_HOOK)
      // (The matrix goes back to whole frames: analog_num_columns() is 0)
      sa_col_n = 0;
#endif
      memset(sa_values, 0, sizeof(sa_values));
      out[1] = ok ? SA_OK : SA_E_FLASH;
      return true;
    }
    case 4: {
      // Commit the staged block (SA_FLAG_WIRE) with the working SOULWIRE
      // block -> out [1] reason [2] the SOULWIRE reason
      uint8_t detail;
      const uint8_t r = sa_wire_commit(&detail);
      out[1] = r;
      out[2] = detail;
      if (r == SA_OK)
        sa_hw_after_commit(&sa_stage);
      return true;
    }
    case 5: {
      // Read the SOULWIRE page: in [2..3] offset -> as op 0
      const uint32_t wsize = sizeof(sw_wiring_t);
      const uint32_t off = get16(&in[2]);
      const uint32_t n = off >= wsize ? 0 : (wsize - off < 56 ? wsize - off : 56);
      put16(&out[1], (uint16_t)wsize);
      out[3] = (uint8_t)n;
      memcpy(&out[4], sa_hw_wire_page() + off, n);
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
