/*
 * Universal key finder, discovery part (include/soul_wiring.h). PROTOTYPE,
 * host-tested against pretend boards in fw/tests/finder.
 *
 * It learns, from the board alone and with no key pressed:
 *   - which pins something else drives (never touched again) and which float
 *     (the keyboard chip drives them: control candidates);
 *   - which ADC inputs carry sensors (they read between the rails while
 *     selected; a disconnected input sits on the weak pull's rail);
 *   - what each control candidate does, moved with the weak pulls only:
 *       gate     an input goes live / dead while it is held  -> hold or
 *                one-hot select (several gates of the same inputs)
 *       address  live inputs change while it is held         -> binary bits
 *       clock    every pulse moves things on                 -> shift/counter
 *       reset    puts them back to the same place every time
 *       data     changes what the clock shifts in            -> shift chain
 *   - in two passes: every candidate idling low, then idling high (active-low
 *     resets such as the 74HC164 MR hide the chain while they idle low), and
 *     after each round the gates found are held "on" and the quiet pins are
 *     tried again (bank-select boards hide the address lines until one
 *     multiplexer is enabled).
 * The pass whose plan reaches the most live sites wins.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "soul_wiring.h"

#include <string.h>
#if defined(SW_FINDER_DEBUG)
#include <stdio.h>
#endif

// It runs once per keyboard: small beats fast on a chip
#if defined(__arm__) && !defined(__clang__)
#pragma GCC optimize("Os", "no-move-loop-invariants", "no-tree-loop-im")
#endif

#define F_MAX_CH 32
#define F_SAMPLES 8
#define F_RAIL 60
#define F_MAX_STEP_SCAN 64
#define F_CHUNK 128 // sites measured per walk (working memory)

volatile sw_progress_t sw_progress;

// "pre" + number + "post" (no printf on a chip); num < 0 = no number
static void why_set(char *out, const char *pre, int num, const char *post) {
  uint32_t n = 0;
  const uint32_t cap = 95;
  while (*pre && n < cap)
    out[n++] = *pre++;
  if (num >= 0) {
    char d[8];
    int k = 0;
    do {
      d[k++] = (char)('0' + num % 10);
      num /= 10;
    } while (num && k < 8);
    while (k && n < cap)
      out[n++] = d[--k];
  }
  while (*post && n < cap)
    out[n++] = *post++;
  out[n] = 0;
}

#define F_STR2(x) #x
#define F_STR(x) F_STR2(x)

enum { C_UNTESTED, C_QUIET, C_LEVEL, C_CLOCK, C_PERSIST };

typedef struct {
  uint16_t v[F_MAX_CH];
} snap_t;

typedef struct {
  uint8_t ncand;
  uint8_t cand[SW_MAX_PINS];
  uint8_t cls[SW_MAX_PINS];       // by pin
  uint32_t on[SW_MAX_PINS];       // inputs (channel bits) going live when active
  uint32_t off[SW_MAX_PINS];      // ... going dead
  uint32_t chg[SW_MAX_PINS];      // ... live both, level changed
  uint8_t idle[SW_MAX_PINS];      // current idle level of each candidate
  bool idle_high;
  uint16_t thr;
  uint8_t nch;
  uint8_t ch_pin[F_MAX_CH];       // channel -> pin (SW_NONE = none)
  bool obs[F_MAX_CH];             // channel watched
  bool spi;                       // channels are SPI ADC bus << 4 | ch
  uint8_t spi_pins[2][3], spi_cs;
  uint8_t floating[SW_MAX_PINS / 8];
  uint32_t snaps;
  uint8_t power, power_level; // sensor power switch held on (SW_NONE: none)
  // ... or one power switch per row (each wakes its row's sensors): the
  // scan's outer one-hot stage (SW_SF_POWER), all on while the finder looks
  uint8_t nrow, row_level, row[SW_MAX_STAGE_PINS];
  // Drive-checked candidates (sw_find_drive): a resistor holds them, so
  // they are moved push-pull; nat = the level the resistor holds
  uint8_t drv[SW_MAX_PINS / 8], nat[SW_MAX_PINS / 8];
  uint16_t rest[16]; // 1a: median of each driven ADC input at rest
} fctx_t;

static bool bit_of(const uint8_t *m, uint8_t p) { return (m[p / 8] >> (p % 8)) & 1; }
// The sensor power switch or a row power switch: never probed nor driven
static bool is_power(const fctx_t *f, uint8_t p) {
  return p == f->power || memchr(f->row, p, f->nrow);
}
static void power_on(fctx_t *f);
static void bit_set(uint8_t *m, uint8_t p) { m[p / 8] |= (uint8_t)(1u << (p % 8)); }
static uint8_t drive_pins(const fctx_t *f, const sw_wiring_t *w);

static int own_channel(const fctx_t *f, uint8_t pin);

// A drive-checked pin is driven push-pull; one with an ADC channel only away
// from the level its resistor holds (at that level it keeps a weak pull and
// stays watched: if it is a multiplexer output after all, the sensors show)
static void set_level(fctx_t *f, uint8_t pin, bool level) {
  if (bit_of(f->drv, pin) &&
      (level != bit_of(f->nat, pin) || own_channel(f, pin) < 0))
    sw_hw_pin_mode(pin, level ? SW_MODE_HIGH : SW_MODE_LOW);
  else
    sw_hw_pin_mode(pin, level ? SW_MODE_PULL_UP : SW_MODE_PULL_DOWN);
  sw_hw_delay_us(30);
}

static void take(fctx_t *f, snap_t *s) {
  f->snaps++;
  sw_hw_poll();
  for (uint8_t c = 0; c < f->nch; c++) {
    if (!f->obs[c]) {
      s->v[c] = 0;
      continue;
    }
    if (f->spi) {
      s->v[c] = sw_spi_read(f->spi_pins[c >> 4], f->spi_cs, c & 15, true);
      continue;
    }
    // The first conversions after a channel change still carry part of the
    // last channel's charge (sw_adc_steady)
    for (uint8_t i = 0; i < SW_ADC_DISCARD; i++)
      (void)sw_hw_adc(c);
    uint32_t sum = 0;
    for (uint8_t i = 0; i < F_SAMPLES; i++)
      sum += sw_hw_adc(c);
    s->v[c] = (uint16_t)(sum / F_SAMPLES);
  }
}

static bool dead(uint16_t v) { return v < F_RAIL || v > SW_ADC_MAX - F_RAIL; }

static uint32_t live_mask(const fctx_t *f, const snap_t *s) {
  uint32_t m = 0;
  for (uint8_t c = 0; c < f->nch; c++)
    if (f->obs[c] && !dead(s->v[c]))
      m |= 1u << c;
  return m;
}

// Channels where a and b differ (liveness or level), except `skip` and
// drive-checked pins' own (they rest near a rail: no sensor shows there
// while pins are tried; measure() still reads them, in case one is a
// multiplexer output after all)
static uint32_t differ(const fctx_t *f, const snap_t *a, const snap_t *b,
                       int skip) {
  uint32_t m = 0;
  for (uint8_t c = 0; c < f->nch; c++) {
    if (!f->obs[c] || c == skip ||
        (f->ch_pin[c] != SW_NONE && bit_of(f->drv, f->ch_pin[c])))
      continue;
    const bool da = dead(a->v[c]), db = dead(b->v[c]);
    const int d = (int)a->v[c] - (int)b->v[c];
    if (da != db || (!da && (d > f->thr || -d > f->thr)))
      m |= 1u << c;
  }
  return m;
}

static int own_channel(const fctx_t *f, uint8_t pin) {
  for (uint8_t c = 0; c < f->nch; c++)
    if (f->ch_pin[c] == pin)
      return c;
  return -1;
}

static void pulse(fctx_t *f, uint8_t pin, uint32_t n) {
  const bool idle = f->idle[pin];
  for (uint32_t i = 0; i < n; i++) {
    set_level(f, pin, !idle);
    set_level(f, pin, idle);
  }
}

// Every sensor (an input well inside the rails, not the pin's own) moved the
// same way by about the same amount, well past the noise, and no input came
// to life or died: a supply or reference change. Inputs near a rail that
// are not dead (a line held low, one another chip toggles) are no sensors
// and don't count.
static bool uniform_shift(const fctx_t *f, const snap_t *a, const snap_t *b,
                          uint32_t eff, int own) {
  uint32_t sens = 0;
  for (uint8_t c = 0; c < f->nch; c++) {
    if (!((eff >> c) & 1))
      continue;
    if (dead(a->v[c]) != dead(b->v[c]))
      return false;
  }
  for (uint8_t c = 0; c < f->nch; c++)
    if (f->obs[c] && c != own && a->v[c] > SW_POWER_AWAKE &&
        a->v[c] < SW_ADC_MAX - SW_POWER_AWAKE)
      sens |= 1u << c;
  if ((eff & sens) != sens)
    return false;
  int n = 0, lo = 1 << 20, hi = -(1 << 20);
  long sum = 0;
  for (uint8_t c = 0; c < f->nch; c++) {
    if (!((sens >> c) & 1))
      continue;
    const int d = (int)b->v[c] - (int)a->v[c];
    lo = d < lo ? d : lo;
    hi = d > hi ? d : hi;
    sum += d;
    n++;
  }
  if (n < 3 || (lo < 0 && hi > 0))
    return false;
  const int mean = (int)((sum < 0 ? -sum : sum) / n);
  if (mean <= 2 * f->thr)
    return false;
  return hi - lo <= mean / 2;
}

// Move one candidate and see what the inputs do
static void classify(fctx_t *f, uint8_t p) {
  snap_t s0, s1, s2, s3;
  const int own = own_channel(f, p);
  take(f, &s0);
  set_level(f, p, !f->idle[p]);
  take(f, &s1);
  set_level(f, p, f->idle[p]);
  take(f, &s2);
  const uint32_t eff = differ(f, &s0, &s1, own);
  const uint32_t pers = differ(f, &s0, &s2, own);
  f->on[p] = f->off[p] = f->chg[p] = 0;
  if (!eff && !pers) {
    f->cls[p] = C_QUIET;
    return;
  }
  if (!pers && uniform_shift(f, &s0, &s1, eff, own)) {
    // Every input moved the same way by about the same amount: a supply or
    // reference change, not a select (a select swaps in other sensors)
    f->cls[p] = C_QUIET;
    return;
  }
  if (!pers) {
    f->cls[p] = C_LEVEL;
    const uint32_t l0 = live_mask(f, &s0), l1 = live_mask(f, &s1);
    f->on[p] = ~l0 & l1 & eff;
    f->off[p] = l0 & ~l1 & eff;
    f->chg[p] = l0 & l1 & eff;
    return;
  }
  pulse(f, p, 1);
  take(f, &s3);
  f->cls[p] = differ(f, &s2, &s3, own) ? C_CLOCK : C_PERSIST;
}

typedef struct {
  uint8_t clock, reset, data;
  bool reset_low, data_low;
  uint8_t steps;   // positions in use
  uint8_t period;  // counter period / shift flush
  bool shift, sync;
  uint8_t nhot, hot[SW_MAX_STAGE_PINS];
  bool hot_low;
  uint8_t naddr, addr[SW_MAX_PINS];
  uint8_t nhold, hold[SW_MAX_HOLD], hold_level;
  uint32_t live_sites;
  bool bad;
  char why[96];
} plan_t;

// All the finder's working memory, from the chip port (sw_hw_find_ram):
// a port may share it with buffers that are idle while the finder runs
typedef struct {
  fctx_t f;
  plan_t pl[2];
  sw_wiring_t w[2];
  union {
    snap_t seq[F_MAX_STEP_SCAN + 2];   // find_stepper
    struct {
      uint16_t sites[F_CHUNK], up[F_CHUNK], down[F_CHUNK];
    } m;                               // measure
    uint8_t follows_high[SW_MAX_PINS]; // find_spi
  } u;
} fram_t;

_Static_assert(sizeof(fram_t) <= SW_FIND_RAM_BYTES,
               "SW_FIND_RAM_BYTES too small");

#define RAM ((fram_t *)sw_hw_find_ram())

static bool is_used(const plan_t *pl, uint8_t p) {
  if (p == pl->clock || p == pl->reset || p == pl->data)
    return true;
  for (uint8_t i = 0; i < pl->nhot; i++)
    if (pl->hot[i] == p)
      return true;
  for (uint8_t i = 0; i < pl->naddr; i++)
    if (pl->addr[i] == p)
      return true;
  for (uint8_t i = 0; i < pl->nhold; i++)
    if (pl->hold[i] == p)
      return true;
  return false;
}

// Back to a known position: the reset pulse (+ one active bit for a chain)
static void restart(fctx_t *f, const plan_t *pl) {
  if (pl->reset != SW_NONE)
    pulse(f, pl->reset, 1);
  if (pl->shift) {
    set_level(f, pl->data, !pl->data_low);
    pulse(f, pl->clock, 1);
    set_level(f, pl->data, pl->data_low);
  }
}

static bool same(fctx_t *f, const snap_t *a, const snap_t *b) {
  return differ(f, a, b, -1) == 0;
}

// Clock, reset and data lines, then how many positions they walk
static void find_stepper(fctx_t *f, plan_t *pl) {
  snap_t a, b, d, e;
  // The reset: back to the same place every time, from anywhere
  for (uint8_t i = 0; i < f->ncand && pl->reset == SW_NONE; i++) {
    const uint8_t r = f->cand[i];
    if (r == pl->clock || (f->cls[r] != C_PERSIST && f->cls[r] != C_QUIET &&
                           f->cls[r] != C_CLOCK))
      continue;
    pulse(f, pl->clock, 3);
    take(f, &a);
    pulse(f, r, 1);
    take(f, &b);
    pulse(f, pl->clock, 2);
    pulse(f, r, 1);
    take(f, &d);
    pulse(f, pl->clock, 1);
    take(f, &e);
    if (!same(f, &a, &b) && same(f, &b, &d) && !same(f, &d, &e)) {
      pl->reset = r;
      pl->reset_low = f->idle[r]; // idles inactive, so active = the other one
    }
  }
  // The data line of a shift chain: changes what the clock shifts in
  if (pl->reset != SW_NONE) {
    for (uint8_t i = 0; i < f->ncand && pl->data == SW_NONE; i++) {
      const uint8_t q = f->cand[i];
      if (is_used(pl, q) || f->cls[q] == C_LEVEL)
        continue;
      pulse(f, pl->reset, 1);
      pulse(f, pl->clock, 2);
      take(f, &a);
      pulse(f, pl->reset, 1);
      set_level(f, q, !f->idle[q]);
      pulse(f, pl->clock, 1);
      set_level(f, q, f->idle[q]);
      pulse(f, pl->clock, 1);
      take(f, &b);
      if (!same(f, &a, &b))
        pl->data = q;
    }
  }
  if (pl->data != SW_NONE) {
    // Active level: the one that brings an empty chain to life
    pl->shift = true;
    pulse(f, pl->reset, 1);
    take(f, &a);
    for (int lvl = 0; lvl < 2; lvl++) {
      pulse(f, pl->reset, 1);
      set_level(f, pl->data, lvl);
      pulse(f, pl->clock, 1);
      take(f, &b);
      if (live_mask(f, &b) & ~live_mask(f, &a)) {
        pl->data_low = !lvl;
        break;
      }
    }
    set_level(f, pl->data, pl->data_low);
    f->idle[pl->data] = pl->data_low;
  }
  // Positions: walk from the start and note the last live one and the period
  snap_t *const seq = RAM->u.seq;
  if (pl->reset != SW_NONE) {
    restart(f, pl);
    for (uint32_t k = 0; k < F_MAX_STEP_SCAN + 2; k++) {
      take(f, &seq[k]);
      pulse(f, pl->clock, 1);
    }
  } else {
    // No reset: from wherever it is
    for (uint32_t k = 0; k < F_MAX_STEP_SCAN + 2; k++) {
      take(f, &seq[k]);
      pulse(f, pl->clock, 1);
    }
  }
  uint8_t period = 0;
  for (uint8_t P = 2; P <= F_MAX_STEP_SCAN / 2 && !period; P++) {
    bool ok = true;
    for (uint8_t k = 0; k + P < F_MAX_STEP_SCAN + 2 && ok; k++)
      ok = same(f, &seq[k], &seq[k + P]);
    if (ok)
      period = P;
  }
  if (pl->shift) {
    uint8_t last = 0;
    for (uint8_t k = 0; k < F_MAX_STEP_SCAN; k++)
      if (live_mask(f, &seq[k]))
        last = k;
    pl->steps = (uint8_t)(last + 1);
    pl->period = pl->reset == SW_NONE ? F_MAX_STEP_SCAN : 0;
  } else {
    if (!period) {
      pl->bad = true;
      why_set(pl->why, "The stepping line never comes back round (no period <= ",
              F_MAX_STEP_SCAN / 2, ")");
      return;
    }
    pl->period = period;
    pl->steps = period;
    pl->sync = pl->reset == SW_NONE;
  }
}

static void apply_idle(fctx_t *f) {
  for (uint8_t i = 0; i < f->ncand; i++)
    set_level(f, f->cand[i], f->idle[f->cand[i]]);
  // Watched inputs that something drives right now get the weak pull too:
  // if a select change lets go of one, it shows as dead (on the rail)
  // instead of reading the charge left on it. A weak pull on a driven line
  // is harmless and moves a sensor reading only a little.
  for (uint8_t c = 0; c < f->nch; c++) {
    const uint8_t p = f->ch_pin[c];
    if (f->obs[c] && p != SW_NONE && !(f->floating[p / 8] >> (p % 8) & 1))
      sw_hw_pin_mode(p, f->idle_high ? SW_MODE_PULL_UP : SW_MODE_PULL_DOWN);
  }
}

// One pass: every candidate idles at `high`
static void run_pass(fctx_t *f, bool high, plan_t *pl) {
  memset(pl, 0, sizeof(*pl));
  pl->clock = pl->reset = pl->data = SW_NONE;
  f->idle_high = high;
  if (sw_progress.phase != SW_PH_SPI)
    sw_progress.phase = high ? SW_PH_PASS_HIGH : SW_PH_PASS_LOW;
  sw_progress.total = f->ncand;
  if (f->nrow)
    power_on(f); // every row (the last walk left one on)
  for (uint8_t i = 0; i < f->ncand; i++) {
    const uint8_t p = f->cand[i];
    // A drive-checked pin idles where its resistor holds it
    f->idle[p] = bit_of(f->drv, p) ? bit_of(f->nat, p) : high;
    f->cls[p] = C_UNTESTED;
  }
  apply_idle(f);
  // Noise: two snapshots with nothing moved
  snap_t a, b;
  take(f, &a);
  take(f, &b);
  uint16_t floor = 0;
  for (uint8_t c = 0; c < f->nch; c++) {
    const int d = (int)a.v[c] - (int)b.v[c];
    const uint16_t ad = (uint16_t)(d < 0 ? -d : d);
    if (f->obs[c] && !dead(a.v[c]) && ad > floor)
      floor = ad;
  }
  f->thr = (uint16_t)(floor * 3 > 12 ? floor * 3 : 12);

  for (int round = 0; round < 3; round++) {
    bool news = false;
    for (uint8_t i = 0; i < f->ncand; i++) {
      const uint8_t p = f->cand[i];
      if (is_used(pl, p) ||
          (f->cls[p] != C_UNTESTED && f->cls[p] != C_QUIET))
        continue;
      sw_progress.done = i;
      sw_progress.pin = p;
      classify(f, p);
      if (f->cls[p] != C_QUIET)
        news = true;
    }
    if (!news && round > 0)
      break;
    // Gates: group pins by the inputs they bring to life
    for (uint8_t i = 0; i < f->ncand; i++) {
      const uint8_t p = f->cand[i];
      if (f->cls[p] != C_LEVEL || is_used(pl, p))
        continue;
      if (f->off[p] && !f->on[p]) {
        // Live at idle, dead when moved: hold it where it idles
        if (pl->nhold < SW_MAX_HOLD) {
          pl->hold_level |= (uint8_t)(f->idle[p] << pl->nhold);
          pl->hold[pl->nhold++] = p;
        }
        continue;
      }
      if (!f->on[p])
        continue;
      uint8_t group[SW_MAX_PINS], n = 0;
      for (uint8_t j = 0; j < f->ncand; j++) {
        const uint8_t q = f->cand[j];
        if (f->cls[q] == C_LEVEL && !is_used(pl, q) && f->on[q] == f->on[p])
          group[n++] = q;
      }
      if (n == 1) {
        if (pl->nhold < SW_MAX_HOLD) {
          pl->hold_level |= (uint8_t)(!f->idle[p] << pl->nhold);
          pl->hold[pl->nhold++] = p;
          f->idle[p] = !f->idle[p];
          set_level(f, p, f->idle[p]);
        }
      } else if (pl->nhot == 0 && n <= SW_MAX_STAGE_PINS) {
        pl->nhot = n;
        memcpy(pl->hot, group, n);
        pl->hot_low = f->idle[p]; // active = away from idle
        // Hold the first one on so the inner lines show themselves
        set_level(f, group[0], !f->idle[group[0]]);
      }
    }
    // Address bits: change live inputs, gate nothing
    for (uint8_t i = 0; i < f->ncand; i++) {
      const uint8_t p = f->cand[i];
      if (f->cls[p] == C_LEVEL && !is_used(pl, p) && f->chg[p] && !f->on[p] &&
          !f->off[p])
        pl->addr[pl->naddr++] = p;
    }
    // The first clock
    if (pl->clock == SW_NONE)
      for (uint8_t i = 0; i < f->ncand; i++)
        if (f->cls[f->cand[i]] == C_CLOCK) {
          pl->clock = f->cand[i];
          break;
        }
  }
  if (pl->clock != SW_NONE) {
    // With a one-hot group: its first line held on while stepping is learnt
    find_stepper(f, pl);
  }
  if (pl->naddr > SW_MAX_BINARY && !pl->bad) {
    pl->bad = true;
    why_set(pl->why, "", pl->naddr,
            " lines change the sensors like address lines (at most " F_STR(
                SW_MAX_BINARY) ")");
  }
}

// The next select stage of w (the last one again if all are in use)
static sw_stage_t *add_stage(sw_wiring_t *w, uint8_t kind, uint8_t flags,
                             uint8_t states, uint8_t npins,
                             const uint8_t *pins) {
  sw_stage_t *s = &w->stage[w->nstages < SW_MAX_STAGES ? w->nstages++
                                                       : SW_MAX_STAGES - 1];
  memset(s, SW_NONE, sizeof(*s));
  s->kind = kind;
  s->flags = flags;
  s->states = states;
  s->npins = npins;
  s->settle_us = 30;
  s->skip = s->flush = 0;
  memcpy(s->pins, pins, npins);
  return s;
}

// Turn a plan into a wiring scan (weak timing, no keys yet)
static void build(const fctx_t *f, const plan_t *pl, sw_wiring_t *w,
                  uint32_t inputs) {
  memset(w, 0, sizeof(*w));
  for (uint8_t i = 0; i < SW_MAX_KEYS; i++)
    w->key_site[i] = 0xFFFF;
  if (pl->clock != SW_NONE && !pl->bad) {
    sw_stage_t *s = add_stage(
        w, pl->shift ? SW_STAGE_SHIFT : SW_STAGE_COUNTER,
        (uint8_t)((f->idle[pl->clock] ? SW_SF_CLOCK_FALLING : 0) |
                  (pl->reset_low ? SW_SF_RESET_LOW : 0) |
                  (pl->data_low ? SW_SF_ACTIVE_LOW : 0) |
                  (pl->sync ? SW_SF_SYNC : 0)),
        pl->steps, 0, pl->hot);
    s->flush = pl->period;
    s->clock = pl->clock;
    s->reset = pl->reset;
    s->data = pl->data;
  }
  // Row power switches: one row on at a time, outside every select
  if (f->nrow)
    add_stage(w, SW_STAGE_ONE_HOT,
              SW_SF_POWER | (f->row_level ? 0 : SW_SF_ACTIVE_LOW), f->nrow,
              f->nrow, f->row)
        ->settle_us = SW_ROW_SETTLE;
  if (pl->nhot)
    add_stage(w, SW_STAGE_ONE_HOT, pl->hot_low ? SW_SF_ACTIVE_LOW : 0,
              pl->nhot, pl->nhot, pl->hot);
  if (pl->naddr && pl->naddr <= SW_MAX_BINARY)
    add_stage(w, SW_STAGE_BINARY, 0, (uint8_t)(1u << pl->naddr), pl->naddr,
              pl->addr);
  w->nhold = pl->nhold;
  memcpy(w->hold_pin, pl->hold, pl->nhold);
  w->hold_level = pl->hold_level;
  // The sensor power switch is held on like any other hold
  w->hold_weak = 0;
  if (f->power != SW_NONE && w->nhold < SW_MAX_HOLD) {
    w->hold_level |= (uint8_t)(f->power_level << w->nhold);
    w->hold_weak |= (uint8_t)(1u << w->nhold);
    w->hold_pin[w->nhold++] = f->power;
  }
  w->src.kind = f->spi ? SW_SRC_SPI_ADS795X : SW_SRC_ADC;
  w->src.flags = 0;
  w->src.ref_ch = SW_NONE;
  memset(w->src.spi, SW_NONE, sizeof(w->src.spi));
  w->src.spi_cs = SW_NONE;
  if (f->spi) {
    memcpy(w->src.spi, f->spi_pins, sizeof(w->src.spi));
    w->src.spi_cs = f->spi_cs;
  }
  for (uint8_t c = 0; c < f->nch; c++)
    if (inputs & (1u << c) && w->src.ninputs < SW_MAX_INPUTS)
      w->src.ch[w->src.ninputs++] = c;
  if (drive_pins(f, w))
    w->src.flags |= SW_SRCF_DRIVEN;
}

// Control pins of w that are drive-checked candidates
static uint8_t drive_pins(const fctx_t *f, const sw_wiring_t *w) {
  uint8_t pins[SW_MAX_CONTROL], n = 0;
  const uint32_t c = sw_control_pins(w, pins);
  for (uint32_t i = 0; i < c; i++)
    if (bit_of(f->drv, pins[i]))
      n++;
  return n;
}

// Walk the plan with the weak pulls. An input counts as live at a site when
// the weak pull-up and pull-down on its pin barely move the reading (a
// sensor or multiplexer output drives it) and it is off the rails. Inputs
// that read the same at every select state are not behind the selects
// (a supply monitor, a reference) and are dropped.
static uint32_t measure(fctx_t *f, sw_wiring_t *w, uint32_t *inputs_live) {
  uint32_t n;
  *inputs_live = 0;
  if (sw_validate_scan(w, &n) != SW_OK)
    return 0;
  sw_walk_t k;
  if (sw_prepare(&k, w, true) != SW_OK)
    return 0;
  uint16_t *const sites = RAM->u.m.sites, *const up = RAM->u.m.up,
                 *const down = RAM->u.m.down;
  if (w->nstages && w->stage[0].flags & SW_SF_SYNC)
    k.pos = 0; // any phase will do for counting live sites
  const uint8_t phase = sw_progress.phase;
  sw_progress.phase = SW_PH_MEASURE;
  sw_progress.pin = SW_NONE;
  sw_progress.total = 100;
  uint32_t live = 0;
  uint16_t lo[SW_MAX_INPUTS], hi[SW_MAX_INPUTS];
  for (uint8_t i = 0; i < w->src.ninputs; i++) {
    lo[i] = 0xFFFF;
    hi[i] = 0;
  }
  // A part of the sites at a time (working memory), each read with the
  // inputs' weak pull-up, then with their pull-down
  for (uint32_t first = 0; first < n; first += F_CHUNK) {
    const uint32_t cnt = n - first < F_CHUNK ? n - first : F_CHUNK;
    for (uint32_t i = 0; i < cnt; i++)
      sites[i] = (uint16_t)(first + i);
    for (int pass = 0; pass < 2; pass++) {
      if (!f->spi)
        for (uint8_t i = 0; i < w->src.ninputs; i++)
          sw_hw_pin_mode(sw_hw_adc_pin(w->src.ch[i]),
                         pass ? SW_MODE_PULL_DOWN : SW_MODE_PULL_UP);
      k.cur_valid = false; // set every stage again (a counter without reset
                           // goes forward round its period to the same place)
      sw_read(&k, sites, cnt, pass ? down : up);
    }
    for (uint32_t i = 0; i < cnt; i++) {
      const int d = (int)up[i] - (int)down[i];
      const uint16_t avg = (uint16_t)((up[i] + down[i]) / 2);
      if ((d < 200 && d > -200) && !dead(avg)) {
        const uint8_t in = (uint8_t)((first + i) % w->src.ninputs);
        live++;
        if (avg < lo[in])
          lo[in] = avg;
        if (avg > hi[in])
          hi[in] = avg;
      }
    }
    sw_progress.done = (uint8_t)((first + cnt) * 100 / n);
    sw_hw_poll();
  }
  sw_progress.phase = phase;
  const bool selects = n > w->src.ninputs;
  // An input counts if it changes with the selects and reads well inside
  // the rails somewhere (a line held near a rail is no sensor)
  for (uint8_t i = 0; i < w->src.ninputs; i++) {
    if (hi[i] < lo[i])
      continue;
    if (hi[i] <= SW_POWER_AWAKE || lo[i] >= SW_ADC_MAX - SW_POWER_AWAKE) {
      if (!f->spi)
        sw_note(sw_hw_adc_pin(w->src.ch[i]), SW_NOTE_RAIL, lo[i], hi[i]);
      continue;
    }
    // Behind row power switches every input slept with them all off: what
    // wakes is a sensor, however alike its rows read
    if (!selects || f->nrow || hi[i] - lo[i] > f->thr)
      *inputs_live |= 1u << (f->spi ? (w->src.ch[i] >> 4) * 16 +
                                         (w->src.ch[i] & 15)
                                   : w->src.ch[i]);
  }
  if (!f->spi)
    for (uint8_t i = 0; i < w->src.ninputs; i++)
      sw_hw_pin_mode(sw_hw_adc_pin(w->src.ch[i]), SW_MODE_ANALOG);
  f->snaps += n / 8 + 1;
  return live;
}

static void remove_cand(fctx_t *f, uint8_t pin) {
  for (uint8_t i = 0; i < f->ncand; i++)
    if (f->cand[i] == pin) {
      memmove(&f->cand[i], &f->cand[i + 1], (size_t)(f->ncand - i - 1));
      f->ncand--;
      return;
    }
}

// An external SPI ADC: a pin that, held low, makes another floating pin
// driven (chip select -> the ADC's data out), then the clock / data-in pair
// that makes the ADC answer its own channel number (ADS7953 manual mode).
static bool find_spi(fctx_t *f) {
  uint8_t miso[4];
  uint8_t *const follows_high = RAM->u.follows_high;
  sw_progress.total = f->ncand;
  for (uint8_t i = 0; i < f->ncand; i++) {
    const uint8_t cs = f->cand[i];
    uint8_t nm = 0;
    sw_progress.done = i;
    sw_progress.pin = cs;
    sw_hw_poll();
    // Every usable pin (driven ones too: a weak pull cannot hurt them),
    // with the candidate held high, then low. A pin that floats while it is
    // high and is driven while it is low is a data-out behind a chip select.
    sw_hw_pin_mode(cs, SW_MODE_PULL_UP);
    for (uint8_t p = 0; p < SW_MAX_PINS; p++)
      follows_high[p] = p != cs && p != f->power && sw_hw_pin_usable(p) &&
                        (sw_probe(p) & 4);
    sw_hw_pin_mode(cs, SW_MODE_PULL_DOWN);
    for (uint8_t p = 0; p < SW_MAX_PINS && nm < 4; p++)
      if (follows_high[p] && !(sw_probe(p) & 4))
        miso[nm++] = p;
    sw_hw_pin_mode(cs, SW_MODE_PULL_UP);
#if defined(SW_FINDER_DEBUG)
    if (nm)
      printf("  [cs %u: data-out %u%s]\n", cs, miso[0], nm > 1 ? " +" : "");
#endif
    if (!nm)
      continue;
    uint8_t buses = 0;
    for (uint8_t m = 0; m < nm && buses < 2; m++) {
      bool found = false;
      for (uint8_t a = 0; a < f->ncand && !found; a++) {
        const uint8_t sck = f->cand[a];
        if (sck == cs || sck == miso[m])
          continue;
        for (uint8_t b = 0; b < f->ncand && !found; b++) {
          const uint8_t mosi = f->cand[b];
          if (mosi == cs || mosi == sck || mosi == miso[m])
            continue;
          sw_hw_poll();
          const uint8_t pins[3] = {sck, mosi, miso[m]};
          sw_hw_pin_mode(sck, SW_MODE_PULL_DOWN);
          sw_hw_pin_mode(mosi, SW_MODE_PULL_DOWN);
          // The channel asked for two frames earlier must come back, for
          // two different channels (5 then 9)
          static const uint8_t ask[5] = {5, 5, 9, 9, 9};
          uint16_t r[5];
          for (int k = 0; k < 5; k++)
            r[k] = sw_spi_frame(sck, mosi, miso[m], cs,
                                (uint16_t)(0x1800u | ask[k] << 7), true);
          const bool ok = (r[2] >> 12) == 5 && (r[4] >> 12) == 9;
          (void)pins;
          sw_hw_pin_mode(sck, SW_MODE_FLOAT);
          sw_hw_pin_mode(mosi, SW_MODE_FLOAT);
          if (ok) {
            f->spi_pins[buses][0] = sck;
            f->spi_pins[buses][1] = mosi;
            f->spi_pins[buses][2] = miso[m];
            buses++;
            found = true;
          }
        }
      }
    }
    if (buses) {
      f->spi = true;
      f->spi_cs = cs;
      if (buses < 2)
        memset(f->spi_pins[1], SW_NONE, 3);
      return true;
    }
    sw_hw_pin_mode(cs, SW_MODE_FLOAT);
  }
  return false;
}

// Both passes; the plan that reaches the most live sites. 0 = none.
static uint32_t run_passes(fctx_t *f, sw_wiring_t *out, sw_find_report_t *rep,
                           char *why) {
  plan_t *const pl = RAM->pl;
  sw_wiring_t *const w = RAM->w;
  uint32_t live[2] = {0, 0}, inputs[2] = {0, 0};
  uint16_t thr[2];
  for (int pass = 0; pass < 2; pass++) {
    run_pass(f, pass == 1, &pl[pass]);
    thr[pass] = f->thr;
    if (pl[pass].bad)
      continue;
    // Inputs: watched channels that are not candidates in use
    uint32_t in = 0;
    for (uint8_t c = 0; c < f->nch; c++)
      if (f->obs[c] && !(f->ch_pin[c] != SW_NONE && is_used(&pl[pass], f->ch_pin[c])))
        in |= 1u << c;
    build(f, &pl[pass], &w[pass], in);
    uint32_t used;
    live[pass] = measure(f, &w[pass], &used);
    // Again with only the inputs that were ever live
    build(f, &pl[pass], &w[pass], used);
    live[pass] = measure(f, &w[pass], &inputs[pass]);
#if defined(SW_FINDER_DEBUG)
    printf("  [pass %d: %u stages, hot %u addr %u hold %u clock %u, inputs %x, "
           "live %u, valid %u]\n",
           pass, w[pass].nstages, pl[pass].nhot, pl[pass].naddr,
           pl[pass].nhold, pl[pass].clock, used, live[pass],
           sw_validate_scan(&w[pass], NULL));
#endif
    // Everything back to floating between passes
    for (uint8_t i = 0; i < f->ncand; i++)
      sw_hw_pin_mode(f->cand[i], SW_MODE_FLOAT);
  }
  for (uint8_t i = 0; i < f->ncand; i++)
    sw_hw_pin_mode(f->cand[i], SW_MODE_FLOAT);
  for (uint8_t c = 0; c < f->nch; c++)
    if (f->ch_pin[c] != SW_NONE && f->ch_pin[c] != f->power)
      sw_hw_pin_mode(f->ch_pin[c], SW_MODE_FLOAT);
  const int best = live[1] > live[0] ? 1 : 0;
  rep->idle_high = best == 1;
  rep->noise = thr[best];
  if (!live[best]) {
    const plan_t *p = pl[0].bad ? &pl[0] : &pl[1];
    why_set(why, p->bad ? p->why : "No sensor ever read between the rails", -1,
            "");
    return 0;
  }
  *out = w[best];
  return live[best];
}

// Observed inputs something drives (not floating: a floating pin reads
// whatever charge it holds) that read well inside the rails (awake) or near
// ground (asleep: an unpowered sensor or multiplexer output)
static void driven_inputs(fctx_t *f, uint8_t skip, uint8_t *awake,
                          uint8_t *asleep) {
  snap_t s;
  take(f, &s);
  *awake = *asleep = 0;
  for (uint8_t c = 0; c < f->nch; c++) {
    if (!f->obs[c] || f->ch_pin[c] == skip || (sw_probe(f->ch_pin[c]) & 4))
      continue;
    if (s.v[c] > SW_POWER_AWAKE && s.v[c] < SW_ADC_MAX - SW_POWER_AWAKE)
      (*awake)++;
    else if (s.v[c] <= SW_POWER_AWAKE)
      (*asleep)++;
  }
}

static uint8_t floating_pins(uint8_t skip) {
  uint8_t n = 0;
  for (uint8_t p = 0; p < SW_MAX_PINS; p++)
    if (p != skip && sw_hw_pin_usable(p) && (sw_probe(p) & 4))
      n++;
  return n;
}

// 0. Sensor power. Some boards (RongYuan's) feed the sensors, multiplexers
// and counter from a supply that a pin switches on. Off, every input reads
// near ground and the unpowered chips clamp many chip pins low. Only then
// (no input awake, several held near ground) each usable pin is given its
// weak pull each way (a pull never fights anything): the one that wakes the
// most inputs (more freed pins break a tie) keeps its pull and becomes a
// weak hold of the scan. The switch may sit behind a transistor, so the pin
// need not float: it is never driven, only pulled.
// Several pins that each wake inputs (the same level) are one power switch
// per row of sensors whose outputs share the inputs (Attack Shark X68 HE:
// five rows, 15 inputs): none is held, they become the scan's outer
// one-hot stage (SW_SF_POWER), all on while the finder looks further.
static void find_power(fctx_t *f) {
  f->power = SW_NONE;
  f->nrow = 0;
  uint8_t awake, asleep;
  driven_inputs(f, SW_NONE, &awake, &asleep);
  if (awake || asleep < SW_POWER_ASLEEP)
    return;
  const uint8_t free0 = floating_pins(SW_NONE);
  uint16_t best = 0;
  for (uint8_t p = 0; p < SW_MAX_PINS; p++) {
    sw_progress.pin = p;
    if (!sw_hw_pin_usable(p))
      continue;
    for (uint8_t lvl = 0; lvl < 2; lvl++) {
      sw_hw_poll();
      set_level(f, p, lvl);
      sw_hw_delay_us(SW_POWER_SETTLE_US);
      driven_inputs(f, p, &awake, &asleep);
      uint16_t score = 0;
      if (awake) {
        const uint8_t freed = floating_pins(p);
        score = (uint16_t)(awake * 64 + (freed > free0 ? freed - free0 : 0));
        if (f->nrow < SW_MAX_STAGE_PINS && !is_power(f, p) &&
            (!f->nrow || lvl == f->row_level)) {
          f->row_level = lvl;
          f->row[f->nrow++] = p;
        }
      }
      if (score > best) {
        best = score;
        f->power = p;
        f->power_level = lvl;
      }
      sw_hw_pin_mode(p, SW_MODE_FLOAT);
      sw_hw_delay_us(SW_POWER_SETTLE_US);
    }
  }
  if (f->nrow > 1)
    f->power = SW_NONE;
  else
    f->nrow = 0;
  if (f->power != SW_NONE || f->nrow)
    power_on(f);
}

// The sensor supply: the power switch, or every row power switch
static void power_on(fctx_t *f) {
  if (f->power != SW_NONE)
    set_level(f, f->power, f->power_level);
  for (uint8_t i = 0; i < f->nrow; i++)
    set_level(f, f->row[i], f->row_level);
  sw_hw_delay_us(SW_POWER_SETTLE_US);
}

// The running finder's report, for sw_note (NULL outside a finder run)
static sw_find_report_t *f_rep;

void sw_note(uint8_t pin, uint8_t code, uint16_t a, uint16_t b) {
  sw_find_report_t *const r = f_rep;
  if (!r)
    return;
  uint8_t i = 0;
  while (i < r->nnotes && (r->note[i].pin != pin || r->note[i].code != code))
    i++;
  if (i == r->nnotes) {
    if (r->nnotes < SW_MAX_NOTES) {
      r->nnotes++;
    } else {
      // Full: a drive-test note (many held pins fail it) makes room
      if (code == SW_NOTE_DRIVE)
        return;
      for (i = 0; i < SW_MAX_NOTES && r->note[i].code != SW_NOTE_DRIVE; i++)
        ;
      if (i == SW_MAX_NOTES)
        return;
    }
  }
  r->note[i].pin = pin;
  r->note[i].code = code;
  r->note[i].a = a;
  r->note[i].b = b;
}

static uint8_t find(fctx_t *f, sw_wiring_t *out, sw_find_report_t *rep);

uint8_t sw_find(sw_wiring_t *out, sw_find_report_t *rep) {
  fctx_t *const f = &RAM->f;
  memset(f, 0, sizeof(*f));
  memset(rep, 0, sizeof(*rep));
  f_rep = rep;
  const uint8_t r = find(f, out, rep);
  f_rep = NULL;
  return r;
}

static uint8_t find(fctx_t *f, sw_wiring_t *out, sw_find_report_t *rep) {
  f->nch = sw_hw_adc_channels() < 16 ? sw_hw_adc_channels() : 16;
  // Every usable ADC pin is watched (read only; floating ones are also
  // candidates: they may be control lines or inputs not yet selected)
  for (uint8_t c = 0; c < F_MAX_CH; c++) {
    const uint8_t pin = c < f->nch ? sw_hw_adc_pin(c) : SW_NONE;
    f->ch_pin[c] = (pin != SW_NONE && sw_hw_pin_usable(pin)) ? pin : SW_NONE;
    f->obs[c] = f->ch_pin[c] != SW_NONE;
  }
  sw_progress.phase = SW_PH_PINS;
  sw_progress.total = SW_MAX_PINS;
  // Start from nothing held: an earlier run (or the program's quick
  // finder) may have left the sensor power switch on, and it must be found
  // again to be kept on
  for (uint8_t p = 0; p < SW_MAX_PINS; p++)
    if (sw_hw_pin_usable(p))
      sw_hw_pin_mode(p, SW_MODE_FLOAT);
  sw_hw_delay_us(SW_POWER_SETTLE_US * 5);
  find_power(f);
  rep->power = f->power;
  for (uint8_t c = 0; c < F_MAX_CH; c++)
    if (f->ch_pin[c] != SW_NONE && is_power(f, f->ch_pin[c]))
      f->obs[c] = false, f->ch_pin[c] = SW_NONE;
  // 1. Which pins float (we may move them) and which are driven
  for (uint8_t p = 0; p < SW_MAX_PINS; p++) {
    sw_progress.done = p;
    sw_progress.pin = p;
    sw_hw_poll();
    if (!sw_hw_pin_usable(p) || is_power(f, p))
      continue;
    if (sw_probe(p) & sw_probe(p) & 4) {
      rep->floating[p / 8] |= (uint8_t)(1u << (p % 8));
      f->floating[p / 8] |= (uint8_t)(1u << (p % 8));
      f->cand[f->ncand++] = p;
    }
  }
  // 1a. An input that something drives, that rests near a rail and jumps
  // about (another chip toggles it) is no sensor: it is not watched. A
  // sensor rests well inside the rails and is never dropped here, however it
  // wobbles while the supply just switched on comes up. Steady readings
  // (sw_adc_steady) in analog mode; an input that looks busy is looked at
  // again 20 ms later and dropped only if it still does.
  uint32_t busy = 0;
  for (uint8_t round = 0; round < 2; round++) {
    if (round) {
      if (!busy)
        break;
      for (uint8_t i = 0; i < 20; i++) {
        sw_hw_delay_us(1000);
        sw_hw_poll();
      }
    }
    for (uint8_t c = 0; c < f->nch && c < 16; c++) {
      const uint8_t p = f->ch_pin[c];
      if (!f->obs[c] || bit_of(f->floating, p) ||
          (round && !((busy >> c) & 1)))
        continue;
      sw_hw_pin_mode(p, SW_MODE_ANALOG);
      uint16_t spread;
      const uint16_t med = sw_adc_steady(c, 32, &spread, NULL);
      sw_hw_pin_mode(p, SW_MODE_FLOAT);
      f->rest[c] = med;
      const bool rail =
          med <= SW_QUIET_RAIL || med >= SW_ADC_MAX - SW_QUIET_RAIL;
      if (rail && spread > 2 * SW_QUIET_SPREAD)
        busy |= 1u << c;
      else
        busy &= ~(1u << c);
      if (round && ((busy >> c) & 1)) {
        f->obs[c] = false;
        sw_note(p, SW_NOTE_NOISY, med, spread);
      }
    }
  }
  // 1b. Pins a resistor holds (the weak pulls lose to it), when the owner
  // allows driving: each must follow a ~1 us push-pull drive both ways
  // first. Inputs that read a sensor are never driven: a pin with an ADC
  // channel only if, with the sensor power on, it reads quietly near a rail
  // floating and with both weak pulls (a sensor or a selected multiplexer
  // output reads between the rails, an unselected one floats) and its own
  // channel follows the drive (sw_drive_ok).
  if (sw_find_drive) {
    for (uint8_t p = 0; p < SW_MAX_PINS && f->ncand < SW_MAX_PINS; p++) {
      sw_progress.pin = p;
      sw_hw_poll();
      if (!sw_hw_pin_usable(p) || is_power(f, p) || bit_of(rep->floating, p))
        continue;
      // Not an input 1a left unwatched (busy), nor one resting between the
      // rails (a sensor: it could never pass sw_drive_ok's quiet check)
      const int c = own_channel(f, p);
      if (c >= 0 && c < 16 &&
          (!f->obs[c] || (f->rest[c] > SW_QUIET_RAIL &&
                          f->rest[c] < SW_ADC_MAX - SW_QUIET_RAIL)))
        continue;
      if (!sw_drive_ok(p))
        continue;
      sw_hw_pin_mode(p, SW_MODE_FLOAT);
      sw_hw_delay_us(5);
      if (sw_hw_pin_read(p))
        bit_set(f->nat, p);
      bit_set(f->drv, p);
      f->cand[f->ncand++] = p;
    }
  }
  // 2. The chip's own ADC
  if (run_passes(f, out, rep, rep->why)) {
    rep->ndriven = drive_pins(f, out);
    rep->snapshots = f->snaps;
    rep->ninputs_seen = out->src.ninputs;
    rep->reason = SW_OK;
    sw_progress.phase = SW_PH_DONE;
    return SW_OK;
  }
  // 4. No sensor on the chip's own ADC: an external SPI ADC?
  sw_progress.phase = SW_PH_SPI;
  if (find_spi(f)) {
    rep->spi = true;
    for (uint8_t b = 0; b < 2; b++)
      for (uint8_t j = 0; j < 3; j++)
        if (f->spi_pins[b][j] != SW_NONE)
          remove_cand(f, f->spi_pins[b][j]);
    remove_cand(f, f->spi_cs);
    f->nch = f->spi_pins[1][2] != SW_NONE ? 32 : 16;
    for (uint8_t c = 0; c < F_MAX_CH; c++) {
      f->ch_pin[c] = SW_NONE;
      f->obs[c] = c < f->nch;
    }
    if (run_passes(f, out, rep, rep->why)) {
      rep->snapshots = f->snaps;
      rep->ninputs_seen = out->src.ninputs;
      rep->reason = SW_OK;
      sw_progress.phase = SW_PH_DONE;
      return SW_OK;
    }
  }
  rep->snapshots = f->snaps;
  rep->reason = SW_E_INPUTS;
  sw_progress.phase = SW_PH_DONE;
  return rep->reason;
}
