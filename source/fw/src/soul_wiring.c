/*
 * Soul wiring v2: checks, site numbers and the scan that walks any wiring
 * include/soul_wiring.h describes. PROTOTYPE, host-tested only
 * (fw/tests/finder).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "soul_wiring.h"

#include <stddef.h>
#include <string.h>

// What runs for a command or once at the start (checking a wiring, taking its
// pins, finding the counter's phase) is ROOM_COLD. Never the walk: sw_read and
// what it calls are the scan of a board whose wiring the chain can't run
#include "soul_room.h"

uint32_t sw_fnv1a(const void *data, uint32_t len) {
  const uint8_t *p = data;
  uint32_t h = 2166136261u;
  for (uint32_t i = 0; i < len; i++) {
    h ^= p[i];
    h *= 16777619u;
  }
  return h;
}

ROOM_COLD void sw_seal(sw_wiring_t *w) {
  memcpy(w->magic, SW_MAGIC, 8);
  w->size = sizeof(*w);
  w->version = SW_VERSION;
  w->check = sw_fnv1a(w, offsetof(sw_wiring_t, check));
}

//--------------------------------------------------------------------+
// Sites
//--------------------------------------------------------------------+

uint32_t sw_stage_states(const sw_wiring_t *w, uint8_t stage) {
  return stage < w->nstages ? w->stage[stage].states : 1;
}

uint32_t sw_num_sites(const sw_wiring_t *w) {
  uint32_t n = w->src.ninputs;
  for (uint8_t i = 0; i < w->nstages; i++)
    n *= w->stage[i].states;
  return n;
}

uint16_t sw_site(const sw_wiring_t *w, const uint8_t *state, uint8_t input) {
  uint32_t s = 0;
  for (uint8_t i = 0; i < w->nstages; i++)
    s = s * w->stage[i].states + state[i];
  return (uint16_t)(s * w->src.ninputs + input);
}

void sw_site_split(const sw_wiring_t *w, uint16_t site, uint8_t *state,
                   uint8_t *input) {
  uint32_t s = site;
  *input = (uint8_t)(s % w->src.ninputs);
  s /= w->src.ninputs;
  for (int i = w->nstages - 1; i >= 0; i--) {
    state[i] = (uint8_t)(s % w->stage[i].states);
    s /= w->stage[i].states;
  }
}

//--------------------------------------------------------------------+
// Checks
//--------------------------------------------------------------------+

// Every pin the scan drives
ROOM_COLD uint32_t sw_control_pins(const sw_wiring_t *w, uint8_t *out) {
  uint32_t n = 0;
  for (uint8_t i = 0; i < w->nstages && i < SW_MAX_STAGES; i++) {
    const sw_stage_t *s = &w->stage[i];
    for (uint8_t j = 0; j < s->npins && j < SW_MAX_STAGE_PINS; j++)
      out[n++] = s->pins[j];
    const uint8_t extra[4] = {s->clock, s->data, s->reset, s->latch};
    for (uint8_t j = 0; j < 4; j++)
      if (extra[j] != SW_NONE)
        out[n++] = extra[j];
  }
  for (uint8_t i = 0; i < w->nhold && i < SW_MAX_HOLD; i++)
    out[n++] = w->hold_pin[i];
  if (w->src.kind == SW_SRC_SPI_ADS795X) {
    for (uint8_t b = 0; b < 2; b++)
      for (uint8_t j = 0; j < 2; j++) // sck, mosi (miso is an input)
        if (w->src.spi[b][j] != SW_NONE)
          out[n++] = w->src.spi[b][j];
    out[n++] = w->src.spi_cs;
  }
  return n;
}

//--------------------------------------------------------------------+
// External SPI ADC, ADS7953 type, bit-banged (a chip port would use its SPI
// block on the same pins). Manual mode: command 0x1800 | channel << 7; the
// reply carries the channel in bits 15..12 and the conversion asked for two
// frames earlier. Mode 0: data out changes on the falling edge, in on the
// rising edge.
//--------------------------------------------------------------------+

void sw_spi_drive(uint8_t pin, bool level, bool weak) {
  if (weak)
    sw_hw_pin_mode(pin, level ? SW_MODE_PULL_UP : SW_MODE_PULL_DOWN);
  else
    sw_hw_pin_write(pin, level);
}

uint16_t sw_spi_frame(uint8_t sck, uint8_t mosi, uint8_t miso, uint8_t cs,
                      uint16_t cmd, bool weak) {
  const uint32_t us = weak ? 10 : 1;
  uint16_t in = 0;
  sw_spi_drive(cs, false, weak);
  sw_hw_delay_us(us);
  for (int b = 15; b >= 0; b--) {
    sw_spi_drive(mosi, (cmd >> b) & 1, weak);
    sw_hw_delay_us(us);
    sw_spi_drive(sck, true, weak);
    sw_hw_delay_us(us);
    in = (uint16_t)(in << 1 | (sw_hw_pin_read(miso) ? 1 : 0));
    sw_spi_drive(sck, false, weak);
    sw_hw_delay_us(us);
  }
  sw_spi_drive(cs, true, weak);
  sw_hw_delay_us(us);
  return in;
}

// One conversion of `channel` (bus << 4 | ch): three frames for the latency
uint16_t sw_spi_read(const uint8_t bus_pins[3], uint8_t cs, uint8_t ch,
                     bool weak) {
  const uint16_t cmd = (uint16_t)(0x1800u | (uint32_t)(ch & 15) << 7);
  uint16_t r = 0;
  for (int i = 0; i < 3; i++)
    r = sw_spi_frame(bus_pins[0], bus_pins[1], bus_pins[2], cs, cmd, weak);
  if ((r >> 12) != (ch & 15))
    return 0; // the wrong channel answered: read as dead
  return r & 0x0FFF;
}


ROOM_COLD static uint8_t sw_validate_stage(const sw_stage_t *s, uint8_t index) {
  // Only a one-hot stage switches row power (its lines are never driven)
  if (s->settle_us == 0 || s->settle_us > 200 || s->states == 0 ||
      s->states > SW_MAX_STATES ||
      ((s->flags & SW_SF_POWER) && s->kind != SW_STAGE_ONE_HOT))
    return SW_E_STAGE;
  switch (s->kind) {
  case SW_STAGE_BINARY:
    if (s->npins == 0 || s->npins > SW_MAX_BINARY ||
        s->states > (1u << s->npins) || s->clock != SW_NONE ||
        s->data != SW_NONE || s->reset != SW_NONE || s->latch != SW_NONE)
      return SW_E_STAGE;
    return SW_OK;
  case SW_STAGE_ONE_HOT:
    if (s->npins < 2 || s->npins > SW_MAX_STAGE_PINS || s->states != s->npins ||
        s->clock != SW_NONE || s->data != SW_NONE || s->reset != SW_NONE ||
        s->latch != SW_NONE)
      return SW_E_STAGE;
    return SW_OK;
  case SW_STAGE_SHIFT:
    // Stepping stages are the outermost one only
    if (index != 0 || s->npins != 0 || s->clock == SW_NONE ||
        s->data == SW_NONE || (s->reset == SW_NONE && s->flush == 0))
      return SW_E_STAGE;
    return SW_OK;
  case SW_STAGE_COUNTER:
    if (index != 0 || s->npins != 0 || s->clock == SW_NONE ||
        s->data != SW_NONE || s->flush < s->states ||
        // (sw_sync keeps a cost for each of `flush` phases: r6, a larger
        // one wrote past it on the stack at every start)
        s->flush > SW_MAX_STATES * 2 ||
        (s->reset == SW_NONE && !(s->flags & SW_SF_SYNC)))
      return SW_E_STAGE;
    return SW_OK;
  default:
    return SW_E_STAGE;
  }
}

ROOM_COLD uint8_t sw_validate_scan(const sw_wiring_t *w, uint32_t *num_sites) {
  if (w->nstages > SW_MAX_STAGES || w->nhold > SW_MAX_HOLD ||
      w->src.ninputs == 0 || w->src.ninputs > SW_MAX_INPUTS ||
      w->value_mode > SW_VALUE_FOLD)
    return SW_E_COUNTS;
  for (uint8_t i = 0; i < w->nstages; i++) {
    const uint8_t r = sw_validate_stage(&w->stage[i], i);
    if (r != SW_OK)
      return r;
  }
  uint8_t pins[SW_MAX_CONTROL];
  const uint32_t n = sw_control_pins(w, pins);
  for (uint32_t i = 0; i < n; i++) {
    if (pins[i] >= SW_MAX_PINS || !sw_hw_pin_usable(pins[i]))
      return SW_E_PINS;
    for (uint32_t j = 0; j < i; j++)
      if (pins[i] == pins[j])
        return SW_E_PINS;
  }
  if (w->src.kind == SW_SRC_ADC) {
    for (uint8_t i = 0; i < w->src.ninputs; i++) {
      const uint8_t pin = sw_hw_adc_pin(w->src.ch[i]);
      if (pin == SW_NONE || !sw_hw_pin_usable(pin))
        return SW_E_INPUTS;
      for (uint8_t j = 0; j < i; j++)
        if (w->src.ch[i] == w->src.ch[j])
          return SW_E_INPUTS;
      // An input is never also driven
      for (uint32_t j = 0; j < n; j++)
        if (pins[j] == pin)
          return SW_E_INPUTS;
    }
  } else if (w->src.kind == SW_SRC_SPI_ADS795X) {
    if (w->src.spi_cs == SW_NONE)
      return SW_E_INPUTS;
    for (uint8_t i = 0; i < w->src.ninputs; i++) {
      const uint8_t bus = w->src.ch[i] >> 4;
      if (bus > 1 || w->src.spi[bus][2] == SW_NONE ||
          w->src.spi[bus][0] == SW_NONE || w->src.spi[bus][1] == SW_NONE)
        return SW_E_INPUTS;
      for (uint8_t j = 0; j < i; j++)
        if (w->src.ch[i] == w->src.ch[j])
          return SW_E_INPUTS;
    }
    for (uint8_t b = 0; b < 2; b++) {
      const uint8_t miso = w->src.spi[b][2];
      if (miso == SW_NONE)
        continue;
      if (!sw_hw_pin_usable(miso))
        return SW_E_INPUTS;
      for (uint32_t j = 0; j < n; j++)
        if (pins[j] == miso)
          return SW_E_INPUTS;
    }
  } else {
    return SW_E_INPUTS;
  }
  const uint32_t sites = sw_num_sites(w);
  if (sites > SW_MAX_SITES)
    return SW_E_SITES;
  if (num_sites)
    *num_sites = sites;
  return SW_OK;
}

ROOM_COLD uint8_t sw_validate(const sw_wiring_t *w) {
  if (memcmp(w->magic, SW_MAGIC, 8) != 0 || w->size != sizeof(*w) ||
      w->version != SW_VERSION)
    return SW_E_MAGIC;
  uint32_t sites;
  const uint8_t r = sw_validate_scan(w, &sites);
  if (r != SW_OK)
    return r;
  if (w->nkeys == 0 || w->nkeys > SW_MAX_KEYS)
    return SW_E_KEYS;
  for (uint32_t k = 0; k < w->nkeys; k++) {
    if (w->key_site[k] >= sites)
      return SW_E_KEYS;
    for (uint32_t j = 0; j < k; j++)
      if (w->key_site[j] == w->key_site[k])
        return SW_E_KEYS;
  }
  if (memchr(w->name, 0, sizeof(w->name)) == NULL)
    return SW_E_KEYS;
  if (sw_fnv1a(w, offsetof(sw_wiring_t, check)) != w->check)
    return SW_E_CHECK;
  return SW_OK;
}

//--------------------------------------------------------------------+
// Pins
//--------------------------------------------------------------------+

ROOM_COLD uint8_t sw_probe(uint8_t pin) {
  if (!sw_hw_pin_usable(pin))
    return 0;
  sw_hw_pin_mode(pin, SW_MODE_PULL_UP);
  sw_hw_delay_us(30);
  const bool u = sw_hw_pin_read(pin);
  sw_hw_pin_mode(pin, SW_MODE_PULL_DOWN);
  sw_hw_delay_us(30);
  const bool d = sw_hw_pin_read(pin);
  sw_hw_pin_mode(pin, SW_MODE_FLOAT);
  return (uint8_t)((u ? 1 : 0) | (d ? 2 : 0) | (u && !d ? 4 : 0));
}

__attribute__((noinline)) static void sw_start(bool weak, uint8_t pin,
                                               bool level) {
  sw_hw_pin_mode(pin, weak ? (level ? SW_MODE_PULL_UP : SW_MODE_PULL_DOWN)
                           : (level ? SW_MODE_HIGH : SW_MODE_LOW));
}

static void sw_drive(const sw_walk_t *k, uint8_t pin, bool level) {
  sw_spi_drive(pin, level, k->weak);
}

static uint32_t sw_edge_us(const sw_walk_t *k) { return k->weak ? 10 : 1; }

//--------------------------------------------------------------------+
// Walk
//--------------------------------------------------------------------+

ROOM_COLD void sw_power_on(const sw_wiring_t *w) {
  bool any = false;
  for (uint8_t i = 0; i < w->nhold && i < SW_MAX_HOLD; i++)
    if ((w->hold_weak >> i) & 1) {
      const bool lv = (w->hold_level >> i) & 1;
      sw_hw_pin_mode(w->hold_pin[i], lv ? SW_MODE_PULL_UP : SW_MODE_PULL_DOWN);
      any = true;
    }
  if (any)
    sw_hw_delay_us(SW_POWER_SETTLE_US);
}

ROOM_COLD bool sw_weak_hold(const sw_wiring_t *w, uint8_t pin) {
  for (uint8_t i = 0; i < w->nhold && i < SW_MAX_HOLD; i++)
    if (w->hold_pin[i] == pin && ((w->hold_weak >> i) & 1))
      return true;
  // (only called on a checked wiring: npins <= SW_MAX_STAGE_PINS)
  for (const sw_stage_t *s = w->stage; s < &w->stage[w->nstages]; s++)
    if ((s->flags & SW_SF_POWER) && memchr(s->pins, pin, s->npins))
      return true;
  return false;
}

bool sw_find_drive;

// A scan with drive-checked pins never settles faster than the finder's
// own 30 us: the timing check compares rest readings, and next to each
// other on one input those are too alike to show a read that lags one step
// (Attack Shark X68 HE: keys showed up one row off). A row power stage
// counts 10 us steps.
uint32_t sw_settle_us(const sw_wiring_t *w, const sw_stage_t *s) {
  const uint32_t us = s->settle_us * (s->flags & SW_SF_POWER ? 10u : 1u);
  if ((w->src.flags & SW_SRCF_DRIVEN) && us < SW_DRIVEN_MIN_SETTLE_US)
    return SW_DRIVEN_MIN_SETTLE_US;
  // A row power switch never faster than SW_POWER_MIN_SETTLE_US: the
  // timing check compares rest readings, which can't show the last row
  // still dying away (a key held in it reads into the same column of the
  // next row: sa_holds_test, rows at 50 us)
  if ((s->flags & SW_SF_POWER) && us < SW_POWER_MIN_SETTLE_US)
    return SW_POWER_MIN_SETTLE_US;
  return us;
}

uint8_t sw_pin_channel(uint8_t pin) {
  for (uint8_t c = 0; c < sw_hw_adc_channels(); c++)
    if (sw_hw_adc_pin(c) == pin)
      return c;
  return SW_NONE;
}

ROOM_COLD uint16_t sw_adc_steady(uint8_t ch, uint8_t n, uint16_t *spread,
                                 uint16_t *raw) {
  uint16_t v[32];
  if (n == 0 || n > 32)
    n = 32;
  sw_hw_delay_us(SW_ADC_SETTLE_US);
  for (uint8_t i = 0; i < SW_ADC_DISCARD; i++)
    (void)sw_hw_adc(ch);
  for (uint8_t i = 0; i < n; i++) {
    uint16_t x = sw_hw_adc(ch);
    if (raw)
      raw[i] = x;
    // Insertion sort as they come
    uint8_t j = i;
    for (; j && v[j - 1] > x; j--)
      v[j] = v[j - 1];
    v[j] = x;
  }
  const uint8_t k = n >= 4 ? 1 : 0;
  *spread = (uint16_t)(v[n - 1 - k] - v[k]);
  return v[n / 2];
}

// Floating, then with the weak pull-up, then the pull-down: 8 steady
// readings each (sw_adc_steady) within SW_QUIET_SPREAD of each other, their
// median within SW_QUIET_RAIL of the `high` rail. *rest = the floating
// median. A failure is noted (SW_NOTE_QUIET_*) while the finder runs.
ROOM_COLD static bool sw_quiet(uint8_t pin, uint8_t ch, bool high,
                               uint16_t *rest) {
  static const uint8_t modes[3] = {SW_MODE_FLOAT, SW_MODE_PULL_UP,
                                   SW_MODE_PULL_DOWN};
  bool ok = true;
  for (uint8_t m = 0; m < 3 && ok; m++) {
    sw_hw_pin_mode(pin, modes[m]);
    uint16_t spread;
    const uint16_t med = sw_adc_steady(ch, 8, &spread, NULL);
    if (m == 0)
      *rest = med;
    ok = spread <= SW_QUIET_SPREAD &&
         (high ? med >= SW_ADC_MAX - SW_QUIET_RAIL : med <= SW_QUIET_RAIL);
    if (!ok)
      sw_note(pin, (uint8_t)(SW_NOTE_QUIET_FLOAT + m), med, spread);
  }
  sw_hw_pin_mode(pin, SW_MODE_FLOAT);
  return ok;
}

// Driven at `level`, its own channel reads within a quarter of the scale of
// that rail (a resistor holds it, nothing as strong as the pin)
ROOM_COLD static bool sw_drive_reads(uint8_t pin, uint8_t ch, bool level) {
  const uint16_t v = sw_hw_drive_adc(pin, level, ch);
  const bool ok = v != SW_DRIVE_ADC_NO &&
                  (level ? v >= SW_ADC_MAX - SW_ADC_MAX / 4 : v <= SW_ADC_MAX / 4);
  if (!ok)
    sw_note(pin, SW_NOTE_DRIVE_ADC, level, v);
  return ok;
}

ROOM_COLD static bool sw_drive_both(uint8_t pin, bool nat) {
  for (uint8_t i = 0; i < 2; i++) {
    const bool lv = i ? nat : !nat;
    if (!sw_hw_drive_test(pin, lv)) {
      sw_note(pin, SW_NOTE_DRIVE, lv, 0);
      return false;
    }
  }
  return true;
}

ROOM_COLD bool sw_drive_ok(uint8_t pin) {
  if (!sw_hw_pin_usable(pin))
    return false;
  sw_hw_pin_mode(pin, SW_MODE_FLOAT);
  sw_hw_delay_us(5);
  const bool nat = sw_hw_pin_read(pin);
  // A pin with an ADC channel: quiet near its rail before anything drives it
  const uint8_t ch = sw_pin_channel(pin);
  uint16_t rest = 0;
  if (ch != SW_NONE && !sw_quiet(pin, ch, nat, &rest))
    return false;
  if (!sw_drive_both(pin, nat))
    return false;
  if (ch == SW_NONE)
    return true;
  if (!sw_drive_reads(pin, ch, !nat) || !sw_drive_reads(pin, ch, nat))
    return false;
  sw_note(pin, SW_NOTE_ADC_OK, rest, 0);
  return true;
}

ROOM_COLD uint8_t sw_prove(const sw_wiring_t *w) {
  uint8_t pins[SW_MAX_CONTROL];
  const uint32_t n = sw_control_pins(w, pins);
  const bool driven = (w->src.flags & SW_SRCF_DRIVEN) != 0;
  for (uint32_t i = 0; i < n; i++) {
    if (sw_weak_hold(w, pins[i]) || (sw_probe(pins[i]) & 4))
      continue;
    if (driven && sw_drive_ok(pins[i]))
      continue;
    return SW_E_PROOF;
  }
  return SW_OK;
}

ROOM_COLD uint8_t sw_prepare(sw_walk_t *k, const sw_wiring_t *w, bool weak) {
  // A scan with drive-checked pins can't be walked with the weak pulls
  if (w->src.flags & SW_SRCF_DRIVEN)
    weak = false;
  memset(k, 0, sizeof(*k));
  k->w = w;
  k->weak = weak;
  k->pos = -1;
  if (sw_validate_scan(w, NULL) != SW_OK)
    return SW_E_COUNTS;
  // A weak hold (sensor power switch) only ever has its weak pull, so it
  // needs no proof. It goes on first: the other pins are only free once the
  // sensors, multiplexers and counter have power.
  sw_power_on(w);
  // Proof first, for every other pin, before any pin is driven
  if (!weak && sw_prove(w) != SW_OK)
    return SW_E_PROOF;
  if (w->src.kind == SW_SRC_ADC) {
    for (uint8_t i = 0; i < w->src.ninputs; i++)
      sw_hw_pin_mode(sw_hw_adc_pin(w->src.ch[i]), SW_MODE_ANALOG);
  } else {
    sw_start(weak, w->src.spi_cs, true);
    for (uint8_t b = 0; b < 2; b++)
      if (w->src.spi[b][2] != SW_NONE) {
        sw_start(weak, w->src.spi[b][0], false);
        sw_start(weak, w->src.spi[b][1], false);
        sw_hw_pin_mode(w->src.spi[b][2], SW_MODE_FLOAT);
      }
  }
  for (uint8_t i = 0; i < w->nhold; i++)
    if (!((w->hold_weak >> i) & 1))
      sw_start(weak, w->hold_pin[i], (w->hold_level >> i) & 1);
  for (uint8_t i = 0; i < w->nstages; i++) {
    const sw_stage_t *s = &w->stage[i];
    const bool low = s->flags & SW_SF_ACTIVE_LOW;
    // Row power switches: every row off, with the weak pulls
    for (uint8_t j = 0; j < s->npins; j++)
      sw_start(weak || (s->flags & SW_SF_POWER), s->pins[j],
               s->kind == SW_STAGE_ONE_HOT ? low : false);
    if (s->clock != SW_NONE)
      sw_start(weak, s->clock, (s->flags & SW_SF_CLOCK_FALLING) != 0);
    if (s->reset != SW_NONE)
      sw_start(weak, s->reset, (s->flags & SW_SF_RESET_LOW) != 0);
    if (s->data != SW_NONE)
      sw_start(weak, s->data, low);
    if (s->latch != SW_NONE)
      sw_start(weak, s->latch, false);
  }
  return SW_OK;
}

static void sw_clock(const sw_walk_t *k, const sw_stage_t *s) {
  const bool idle = (s->flags & SW_SF_CLOCK_FALLING) != 0;
  sw_drive(k, s->clock, !idle);
  sw_hw_delay_us(sw_edge_us(k));
  sw_drive(k, s->clock, idle);
  sw_hw_delay_us(sw_edge_us(k));
  if (s->latch != SW_NONE) {
    sw_drive(k, s->latch, true);
    sw_hw_delay_us(sw_edge_us(k));
    sw_drive(k, s->latch, false);
  }
}

// Stage 0 back to position 0
static void sw_restart(sw_walk_t *k, const sw_stage_t *s) {
  if (s->reset != SW_NONE) {
    const bool active = !(s->flags & SW_SF_RESET_LOW);
    sw_drive(k, s->reset, active);
    sw_hw_delay_us(sw_edge_us(k));
    sw_drive(k, s->reset, !active);
    sw_hw_delay_us(sw_edge_us(k));
  }
  if (s->kind == SW_STAGE_SHIFT) {
    const bool active = !(s->flags & SW_SF_ACTIVE_LOW);
    if (s->reset == SW_NONE)
      for (uint8_t i = 0; i < s->flush; i++)
        sw_clock(k, s);
    sw_drive(k, s->data, active);
    sw_clock(k, s);
    sw_drive(k, s->data, !active);
    for (uint8_t i = 0; i < s->skip; i++)
      sw_clock(k, s);
  }
  k->pos = 0;
}

static void sw_step_to(sw_walk_t *k, const sw_stage_t *s, uint8_t target) {
  if (s->kind == SW_STAGE_COUNTER && s->reset == SW_NONE) {
    // Only forward, round the period (the phase came from sw_sync)
    while (k->pos != target) {
      sw_clock(k, s);
      k->pos = (int16_t)((k->pos + 1) % s->flush);
    }
    return;
  }
  if (k->pos < 0 || target < k->pos)
    sw_restart(k, s);
  while (k->pos < target) {
    sw_clock(k, s);
    k->pos++;
  }
}

static void sw_drive_state(sw_walk_t *k, uint8_t stage, uint8_t state) {
  const sw_stage_t *s = &k->w->stage[stage];
  switch (s->kind) {
  case SW_STAGE_BINARY:
    for (uint8_t j = 0; j < s->npins; j++)
      sw_drive(k, s->pins[j], (state >> j) & 1);
    break;
  case SW_STAGE_ONE_HOT: {
    // Row power switches only ever get the weak pulls
    const bool on = !(s->flags & SW_SF_ACTIVE_LOW);
    const bool weak = k->weak || (s->flags & SW_SF_POWER);
    for (uint8_t j = 0; j < s->npins; j++) // break before make
      if (j != state)
        sw_spi_drive(s->pins[j], !on, weak);
    sw_spi_drive(s->pins[state], on, weak);
    break;
  }
  default:
    sw_step_to(k, s, state);
    break;
  }
}

static void sw_set_state(sw_walk_t *k, uint8_t stage, uint8_t state) {
  sw_drive_state(k, stage, state);
  sw_hw_delay_us(sw_settle_us(k->w, &k->w->stage[stage]));
}

// Go to a site for the next sw_read. @return how long to wait before that (us)
uint32_t sw_goto(sw_walk_t *k, uint16_t site) {
  const sw_wiring_t *w = k->w;
  uint8_t st[SW_MAX_STAGES], input;
  sw_site_split(w, site, st, &input);
  bool changed = !k->cur_valid;
  for (uint8_t s = 0; s < w->nstages; s++) {
    changed |= st[s] != k->cur[s];
    if (!changed)
      continue;
    k->cur[s] = st[s];
    if (s + 1 == w->nstages)
      sw_drive_state(k, s, st[s]);
    else
      sw_set_state(k, s, st[s]);
  }
  k->cur_valid = true;
  return changed && w->nstages ? sw_settle_us(w, &w->stage[w->nstages - 1]) : 0;
}

static uint16_t sw_sample(const sw_walk_t *k, uint8_t input) {
  const sw_source_t *src = &k->w->src;
  if (src->kind == SW_SRC_SPI_ADS795X)
    return sw_spi_read(src->spi[src->ch[input] >> 4], src->spi_cs,
                       src->ch[input] & 15, k->weak);
  // Conversions thrown away first: the ADC's sampling capacitor still holds
  // part of the last conversion (another key, often another channel), and a
  // resting key read right after a pressed one would read part pressed
  // (~20 % on the Attack Shark X68 HE's high-impedance inputs; sa_holds_test:
  // phantom D while S is held). Each one leaves that part of what was left.
  // Row power boards (the X68): two, so 20 % becomes 0.8 %; the row settle
  // dwarfs them. Others: one. About 1 us each a key.
  const sw_stage_t *s0 = &k->w->stage[0];
  uint32_t n = k->w->nstages && (s0->flags & SW_SF_POWER) ? 2 : 1;
  while (n--)
    (void)sw_hw_adc(src->ch[input]);
  return sw_hw_adc(src->ch[input]);
}

void sw_read(sw_walk_t *k, const uint16_t *sites, uint32_t n, uint16_t *out) {
  const sw_wiring_t *w = k->w;
  for (uint32_t i = 0; i < n; i++) {
    uint8_t st[SW_MAX_STAGES], input;
    sw_site_split(w, sites[i], st, &input);
    // Outer stages first; a stage that changes makes the inner ones set again
    bool changed = !k->cur_valid;
    for (uint8_t s = 0; s < w->nstages; s++) {
      if (changed || st[s] != k->cur[s]) {
        sw_set_state(k, s, st[s]);
        k->cur[s] = st[s];
        changed = true;
      }
    }
    k->cur_valid = true;
    out[i] = sw_sample(k, input);
  }
}

uint16_t sw_value(const sw_wiring_t *w, uint16_t raw) {
  switch (w->value_mode) {
  case SW_VALUE_INVERT:
    return (uint16_t)(SW_ADC_MAX - raw);
  case SW_VALUE_FOLD:
    return (uint16_t)(raw > w->center ? raw - w->center : w->center - raw);
  default:
    return raw;
  }
}

//--------------------------------------------------------------------+
// Counter without reset: lock the phase on the keys' rest readings
//--------------------------------------------------------------------+

ROOM_COLD uint8_t sw_sync(sw_walk_t *k) {
  const sw_wiring_t *w = k->w;
  if (w->nstages == 0 || w->stage[0].kind != SW_STAGE_COUNTER ||
      !(w->stage[0].flags & SW_SF_SYNC))
    return SW_OK;
  // (a scan checked alone, as SCAN op 9 does, has not checked the keys)
  if (w->nkeys > SW_MAX_KEYS)
    return SW_E_KEYS;
  const sw_stage_t *s0 = &w->stage[0];
  const uint32_t period = s0->flush;
  uint32_t cost[SW_MAX_STATES * 2];
  memset(cost, 0, sizeof(cost));
  // Call where the counter is now position 0 and walk one whole period.
  // A key at logical step t read at physical step p adds to hypothesis
  // "logical step of physical 0" L = (t - p) mod period.
  for (uint32_t p = 0; p < period; p++) {
    for (uint32_t key = 0; key < w->nkeys; key++) {
      uint8_t st[SW_MAX_STAGES], input;
      sw_site_split(w, w->key_site[key], st, &input);
      // inner stages to the key's states, outer stage stays where it is
      for (uint8_t s = 1; s < w->nstages; s++)
        sw_set_state(k, s, st[s]);
      const uint16_t v = sw_sample(k, input);
      const uint32_t d = v > w->key_rest[key] ? v - w->key_rest[key]
                                              : w->key_rest[key] - v;
      const uint32_t L = (st[0] + period - p) % period;
      cost[L] += d > 400 ? 400 : d;
    }
    sw_clock(k, s0);
    sw_hw_delay_us(s0->settle_us);
  }
  uint32_t best = 0, second = 0xFFFFFFFFu;
  for (uint32_t L = 1; L < period; L++)
    if (cost[L] < cost[best])
      best = L;
  for (uint32_t L = 0; L < period; L++)
    if (L != best && cost[L] < second)
      second = cost[L];
  // Clear winner, and the keys read about as at rest
  if (w->nkeys == 0 || cost[best] * 3 > second ||
      cost[best] / w->nkeys > 60)
    return SW_E_SYNC;
  // We clocked a whole period: physically back where we started
  k->pos = (int16_t)best;
  k->cur_valid = false;
  return SW_OK;
}
