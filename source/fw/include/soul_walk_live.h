/*
 * "Always reading" (src/matrix.c "Live read") for the universal builds whose
 * scan does not run by itself (SA_WALK_LIVE: soul-ch58x, one ADC and no list of
 * inputs): part of src/soul_at32.c.
 *
 * The walk reads one column after the other, and the matrix works on each while
 * the next one settles. After one or two of them a scan it goes to the address
 * of a key that moves or is held first, waits as long as anywhere, and reads it
 * SA_LIVE_READS times. The place is as far as it goes from the key's own turn. A
 * live reading that does not agree with the scan's own ends them
 * (soul_live_check.h).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "soul_live_check.h"

#define SA_LIVE_READS 4
#define SWL_RING 4u

static struct {
  uint8_t key[ANALOG_LIVE_KEYS], at[ANALOG_LIVE_KEYS]; // (at: its place in
                                                       // sa_order_*)
  uint8_t col[ANALOG_LIVE_KEYS];
  uint8_t n, moves; // keys; the first of them that many move
  uint8_t fast;     // ... as the matrix said last
  uint8_t turn, held, k;
  uint8_t after[2], times;
} swl;
// Live readings that did not agree with the scan's own: 2 = none until the next
// power-up
static uint8_t sa_live_bad;
static analog_live_t swl_ring[SWL_RING];
static uint32_t swl_head, swl_tail;
static live_check_t swl_check = {.key = LC_NONE};

void analog_live_fast(uint32_t n) { swl.fast = (uint8_t)n; }

uint32_t analog_live_columns(void) {
  uint32_t mask = 0;
  for (uint32_t i = 0; i < swl.n; i++)
    mask |= 1u << swl.col[i];
  return mask;
}

static bool swl_on(void) { return !soul_settings->live_off; }

void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  // (Not on a board where getting to an address takes long: a counter or shift
  // register with many steps goes round once more for every live reading)
  const bool far =
      sa_wire ? sa_wire->nstages && (sa_wire->stage[0].kind == SW_STAGE_COUNTER ||
                                     sa_wire->stage[0].kind == SW_STAGE_SHIFT) &&
                    sa_wire->stage[0].states > 16
              : sa_active && sa_active->scan.num_steps > 1;
  if (sa_state != 1 || sa_live_bad || !swl_on() || sa_col_n < 2 || far)
    n = 0;
  const uint32_t moves = every == 1 ? swl.fast : 0;
  if (n == swl.n && (!n || (moves == swl.moves && !memcmp(keys, swl.key, n))))
    return;
  live_check_keys(&swl_check, keys, n);
  uint32_t m = 0;
  swl.moves = 0;
  for (uint32_t i = 0; i < n; i++) {
    uint32_t j = 0, c = 0;
    while (j < sa_order_n && sa_order_key[j] != keys[i])
      j++;
    if (j == sa_order_n)
      continue;
    while (sa_col_start[c + 1] <= j)
      c++;
    swl.key[m] = keys[i];
    swl.at[m] = (uint8_t)j;
    swl.col[m++] = (uint8_t)c;
    if (i < moves)
      swl.moves = (uint8_t)m;
  }
  swl.n = (uint8_t)m;
  if (!m)
    return;
  // Where: one a scan, two while one moves or with more than two keys
  const uint32_t cols = sa_col_n;
  swl.times = (swl.moves || m > 2) && cols > 2 ? 2 : 1;
  bool one = true; // (all of them on one address)
  for (uint32_t i = 1; i < m; i++)
    one &= swl.col[i] == swl.col[0];
  for (uint32_t t = 0; t < 2; t++) {
    uint32_t a = one ? swl.col[0] + (t + 1u) * cols / (swl.times + 1u)
                     : (2u * t + 1u) * cols / (2u * swl.times);
    if (a >= cols)
      a -= cols;
    swl.after[t] = (uint8_t)a;
  }
}

bool analog_live_take(analog_live_t *out) {
  if (swl_head == swl_tail)
    return false;
  if (swl_head - swl_tail > SWL_RING)
    swl_tail = swl_head - 1u;
  *out = swl_ring[swl_tail++ % SWL_RING];
  return true;
}

// The key finder's wiring: go to a site, and later wait for what is left of its
// settle (all of it if a pin was moved in between)
static struct {
  uint32_t at, us, epoch;
} swl_out;

static void swl_wire_goto(uint16_t site) {
  swl_out.us = sw_goto(&sa_wire_walk, site);
  swl_out.at = sa_hw_cycles();
  swl_out.epoch = sa_hw_pin_epoch();
}

static void swl_wire_wait(void) {
  const uint32_t need = swl_out.us * SA_HW_CYCLES_PER_US;
  uint32_t gone = sa_hw_cycles() - swl_out.at;
  if (swl_out.epoch != sa_hw_pin_epoch())
    gone = 0;
  if (gone < need)
    sa_hw_delay_us((need - gone + SA_HW_CYCLES_PER_US - 1) /
                   SA_HW_CYCLES_PER_US);
  swl_out.us = 0;
}

// Column `c` of the walk is in: a live reading now? `s`: the plain scan, NULL =
// the key finder's wiring. @return true: the live key's address is out
__attribute__((noinline)) static bool swl_visit(const sa_scan_t *s, uint32_t c) {
  if (!swl.n || (c != swl.after[0] && (swl.times == 1 || c != swl.after[1])))
    return false;
  // Whose turn: a key that moves, every third time one that is only held
  const bool slow =
      !swl.moves || (swl.moves < swl.n && ++swl.k % ANALOG_LIVE_FAST == 0);
  const uint32_t from = slow ? swl.moves : 0;
  const uint32_t of = slow ? swl.n - swl.moves : swl.moves;
  uint8_t *const turn = slow ? &swl.held : &swl.turn;
  if (*turn >= of)
    *turn = 0;
  const uint32_t i = from + *turn;
  *turn = (uint8_t)(*turn + 1u);
  if (swl.col[i] == c)
    return false; // (it has just been read)
  // It, and others on its address
  uint8_t at[3];
  uint32_t n = 0;
  const uint32_t state = sa_site_state(sa_order_site[swl.at[i]]);
  at[n++] = swl.at[i];
  for (uint32_t k = 0; k < swl.n && n < M_ARRAY_SIZE(at); k++)
    if (k != i && sa_site_state(sa_order_site[swl.at[k]]) == state)
      at[n++] = swl.at[k];
  if (s) {
    sa_set_addr(s, SA_SITE_ADDR(sa_order_site[at[0]]));
    const uint32_t gone = sa_hw_cycles();
    matrix_column_hook();
    sa_settle_from(s, gone);
  } else {
    swl_wire_goto(sa_order_site[at[0]]);
    matrix_column_hook();
    swl_wire_wait();
  }
  analog_live_t r;
  r.n = (uint8_t)n;
  for (uint32_t k = 0; k < n; k++) {
    const uint32_t j = at[k];
    const uint16_t site = sa_order_site[j];
    uint32_t sum = 0;
    for (uint32_t t = 0; t < SA_LIVE_READS; t++) {
      uint16_t v;
      if (s)
        v = sa_hw_adc(s->input_ch[SA_SITE_INPUT(site)]);
      else if (t && sa_wire->src.kind == SW_SRC_ADC)
        v = sa_hw_adc(sa_wire->src.ch[site % sa_wire->src.ninputs]);
      else // (throws away what the ADC still holds first)
        sw_read(&sa_wire_walk, &site, 1, &v);
      sum += v;
    }
    sum = sum * 16u / SA_LIVE_READS;
    r.key[k] = sa_order_key[j];
    r.raw16[k] = (uint16_t)sa_to_value(sum, 16);
    uint32_t col = 0;
    while (sa_col_start[col + 1] <= j)
      col++;
    if (live_check(&swl_check, r.key[k], sa_col_seq[col],
                   (int32_t)sa_to_value((uint32_t)sa_order_val[j] * 16u, 16),
                   r.raw16[k])) {
      sa_live_bad = 2;
      swl.n = 0;
      return true;
    }
  }
  r.cycles = board_cycle_count();
  swl_ring[swl_head++ % SWL_RING] = r;
  return true;
}

// SCAN op 22 (docs/PROTOCOL.md), as with the scan that runs by itself
SA_COLD static bool swl_command(const uint8_t *in, uint8_t *out) {
  if (in[2] > 1 || in[3] > 1)
    return false;
  const uint8_t off = !in[3];
  if (in[2] && off != soul_settings->live_off &&
      !wear_leveling_write(SOUL_SETTINGS_OFFSET +
                               offsetof(soul_settings_t, live_off),
                           &off, 1))
    out[1] = 4;
  out[2] = swl_on();
  out[3] = sa_state == 1;
  out[6] = sa_live_bad;
  return true;
}
