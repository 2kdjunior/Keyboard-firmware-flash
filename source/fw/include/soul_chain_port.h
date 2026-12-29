/*
 * The scan that runs by itself (src/soul_at32.c "The chain", soul_at32_hw.h)
 * on the chips other than the AT32F405: what is the same on all of them. The
 * AT32F405's own is in src/hardware/at32f405xx/soul_at32_hw.c; this is the
 * same code with the chip's timer, ADC and DMA taken out.
 *
 * Included once by a chip's soul_*_hw.c (after SA_PORT_OP and sa_pin_epoch,
 * if it has its own), which then defines:
 *
 *   uint32_t sa_port_now(void)         the cycle counter (as sa_hw_cycles)
 *   bool sa_port_setup(sa_chain_t *h)  timer, ADC, DMA, interrupt priority;
 *                                      translate h->op if the chip's ports
 *                                      are not set / clear words. false:
 *                                      not on this wiring (the plain scan
 *                                      goes on)
 *   void sa_port_off(void)             all of it stopped, the ADC set up
 *                                      afresh by the next sa_hw_adc
 *   void sa_port_send(const sa_visit_t *v, uint16_t *to, uint32_t settle,
 *                     uint32_t at)     v's inputs converted `settle` cycles
 *                                      after `at` (never sooner), readings
 *                                      in order into `to`
 *   bool sa_port_in(void)              all of them are in (takes the flag)
 *   void sa_port_take(uint16_t *to, uint32_t n, bool sent)
 *                                      where DMA can not put them into `to`
 *                                      itself: do it now. sent: the next
 *                                      visit has been sent since
 *   void sa_port_irq_hold(void), sa_port_irq_go(void)
 *                                      its interrupt off / on (one that came
 *                                      meanwhile is not lost)
 *   SA_PORT_OP(h, o)                   one write of a select (default below)
 *
 * SA_CHAIN_PACK (in the chip's board_def.h): the chip works a visit's sequence
 * out beforehand, in sa_hw_chain_pack(v, own). `own`: the scan's visit of the
 * same address when v is a live one, else NULL. sa_port_setup does it for the
 * scan's.
 *
 * and calls sa_chain_isr() from the interrupt.
 *
 * SA_PORT_MAPPED: the finder's pin ids stand for other pins on the chip. It
 * gives sa_port_pin() and sa_port_reg() instead of sa_hw_chain_port / _pull,
 * and sa_port_setup calls sa_port_map() first (below).
 * SA_PORT_SYSTICK (Cortex-M): SysTick times the settle, and sa_port_convert()
 * is called when it is over (below).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "soul_at32_hw.h"

#if !defined(SA_PORT_OP)
#define SA_PORT_OP(h, o)                                                       \
  (*(o)->reg = (o)->clr ? (*(o)->reg & ~(o)->clr) | (o)->set : (o)->set)
#endif

static uint32_t sa_port_now(void);
static bool sa_port_setup(sa_chain_t *h);
static void sa_port_off(void);
static void sa_port_send(const sa_visit_t *v, uint16_t *to, uint32_t settle,
                         uint32_t at);
static bool sa_port_in(void);
static void sa_port_take(uint16_t *to, uint32_t n, bool sent);
static void sa_port_irq_hold(void);
static void sa_port_irq_go(void);

// The same address once more (a live one next to its own turn): no wait, only
// time for the registers
#define SA_SAME_CYCLES (3u * SA_HW_CYCLES_PER_US)
// A board with every sensor on its own pin has one address only: 10,000 scans
// a second are enough, more would leave the CPU nothing but interrupts
#define SA_ALONE_CYCLES (100u * SA_HW_CYCLES_PER_US)

static sa_chain_t *sa_ch;
static volatile bool sa_ch_on;
static uint16_t *sa_ch_to;
// Conversions of the address out now. (Not `out->n`: a live address may be
// another one by the time its readings are in, or none, with any number there)
static uint8_t sa_ch_n;

bool sa_hw_chain_on(void) { return sa_ch_on; }

static void sa_edge(uint8_t pin, bool level) {
  sa_hw_pin_write(pin, level);
  const uint32_t from = sa_port_now();
  while (sa_port_now() - from < SA_HW_CYCLES_PER_US)
    ;
}

static void sa_chain_clock(const sa_stepper_t *s, uint32_t n) {
  while (n--) {
    sa_edge(s->clock, !s->falling);
    sa_edge(s->clock, s->falling);
    if (s->latch != SA_NONE) {
      sa_edge(s->latch, true);
      sa_hw_pin_write(s->latch, false);
    }
  }
}

// The counter or shift register to a position, as sw_step_to and sa_walk do
// (1 us an edge)
__attribute__((noinline)) static void sa_chain_step(sa_stepper_t *s,
                                                    uint32_t to) {
  int32_t pos = s->pos;
  if (s->reset == SA_NONE && !s->shift) {
    // Only forward, round its period
    const uint32_t n =
        to >= (uint32_t)pos ? to - (uint32_t)pos : to + s->flush - (uint32_t)pos;
    sa_chain_clock(s, n);
  } else {
    if (pos < 0 || (int32_t)to < pos) {
      if (s->reset != SA_NONE) {
        sa_edge(s->reset, !s->reset_low);
        sa_edge(s->reset, s->reset_low);
      }
      if (s->shift) {
        if (s->reset == SA_NONE) {
          // Enough zeros to push the one out of the far end (`flush` places;
          // it is known to be `skip + pos` places in)
          const int32_t in = pos < 0 ? 0 : s->skip + pos;
          sa_chain_clock(s, (uint32_t)(s->flush > in ? s->flush - in : 0));
        }
        sa_hw_pin_write(s->data, !s->data_low);
        sa_chain_clock(s, 1);
        sa_hw_pin_write(s->data, s->data_low);
        sa_chain_clock(s, s->skip);
      }
      pos = 0;
    }
    sa_chain_clock(s, to - (uint32_t)pos);
  }
  s->pos = (int16_t)to;
}

// A visit out, its conversions set up,
// the timer started. settle 0: the board's own
static void sa_chain_kick(sa_chain_t *h, const sa_visit_t *v,
                          uint16_t *to, uint32_t settle) {
  // (These ports copy the readings in the interrupt, all of a visit at once:
  // no column is ever half written, `cur` stays 0xFF)
  if (!settle)
    settle = v->bank != h->bank                             ? h->settle_bank
             : h->visits == 1                               ? SA_ALONE_CYCLES
             : v->op == h->op_out && v->step == h->step_out ? SA_SAME_CYCLES
                                                            : h->settle;
  h->bank = v->bank;
  h->op_out = v->op;
  h->step_out = v->step;
  if (v->step != SA_NONE && h->step.pos != v->step)
    sa_chain_step(&h->step, v->step);
  const sa_op_t *o = &h->op[v->op];
  for (const sa_op_t *const end = o + v->ops; o != end; o++)
    SA_PORT_OP(h, o);
  const uint32_t at = sa_port_now();
  h->at = at;
  h->out = v;
  h->waited = settle;
  h->cur = 0xFF;
  sa_ch_to = to;
  sa_ch_n = v->n;
  sa_port_send(v, to, settle, at);
}

// The next in the order goes out. `in`: where the next live visit's readings
// go in the ring
static void sa_chain_next(sa_chain_t *h, uint32_t in) {
  const uint32_t at = h->sched_at, e = h->sched[at];
  h->sched_at = (uint8_t)(at + 1u < h->sched_n ? at + 1u : 0);
  if (e < SA_SCHED_LIVE) {
    const sa_visit_t *const v = &h->visit[e];
    h->live_now = false;
    sa_chain_kick(h, v, v->to, 0);
    return;
  }
  uint32_t s = e - SA_SCHED_LIVE;
  if (e == SA_SCHED_TURN) {
    s = h->live_next;
    if (s >= h->live_n)
      s = 0;
    h->live_next = (uint8_t)(s + 1u);
  }
  sa_live_t *const to = &h->ring[in % SA_LIVE_RING];
  h->live_now = true;
  sa_chain_kick(h, &h->live[s], to->v, 0);
  to->keys = h->live_keys[s];
}

static void sa_chain_isr(void) {
  sa_chain_t *const h = sa_ch;
  const uint32_t now = sa_port_now();
  if (!sa_port_in() || !sa_ch_on)
    return;
  if (now - h->at + SA_HW_CYCLES_PER_US < h->waited) {
    // Sooner than the timer allows: a flag that will not clear. It must not
    // eat the CPU; the watchdog in analog_task sees the rest.
    sa_hw_chain_stop();
    return;
  }
  // The next one out at once, then the books for what is in
  const sa_visit_t *const was = h->out;
  uint16_t *const to = sa_ch_to;
  const uint32_t n = sa_ch_n;
  const bool live = h->live_now;
  const uint32_t head = h->live_head, in = head + live;
  sa_chain_next(h, in);
  sa_port_take(to, n, true);
  if (live) {
    h->ring[head % SA_LIVE_RING].cyc = now;
    h->live_head = in;
  } else if (was->last) {
    h->cyc[was->col] = now;
    h->seq[was->col]++;
  }
}

void sa_hw_chain_hold(bool hold) {
  if (hold)
    sa_port_irq_hold();
  else if (sa_ch_on)
    sa_port_irq_go();
}

void sa_hw_chain_stop(void) {
  sa_port_irq_hold();
  if (!sa_ch_on)
    return;
  sa_ch_on = false;
  sa_port_off();
}

void sa_hw_chain_resume(void) {
  sa_chain_t *const h = sa_ch;
  (void)sa_port_in();
  sa_chain_next(h, h->live_head);
  sa_port_irq_go();
}

ROOM_COLD void sa_hw_chain_start(sa_chain_t *h) {
  sa_hw_chain_stop();
  sa_ch = h;
  if (!sa_port_setup(h)) {
    sa_port_off();
    return;
  }
  // The select pins move without sa_hw_pin_write from here on
  sa_pin_epoch++;
  sa_ch_on = true;
  sa_hw_chain_resume();
}

// The address being read is in (its settle, up to 200 us for the readings)
static bool sa_chain_wait(void) {
  const uint32_t from = sa_port_now();
  while (!sa_port_in())
    if (sa_port_now() - from > sa_ch->waited + 300u * SA_HW_CYCLES_PER_US)
      return false;
  sa_port_take(sa_ch_to, sa_ch_n, false);
  return true;
}

void sa_hw_chain_pause(void) {
  sa_chain_t *const h = sa_ch;
  sa_port_irq_hold();
  if (sa_chain_wait() && !h->live_now && h->out->last) {
    h->cyc[h->out->col] = sa_port_now();
    h->seq[h->out->col]++;
  }
}

// (Only ever one input, read v->n times: one reading after the other, because
// two ADCs working together may not sample the same input at once)
bool sa_hw_chain_shot(const sa_visit_t *v, uint32_t settle_us, uint16_t *to) {
  sa_chain_t *const h = sa_ch;
  sa_visit_t one = *v;
  one.osq1 = 0;
  one.n = 1;
#if defined(SA_CHAIN_PACK)
  sa_hw_chain_pack(&one, NULL);
#endif
  h->live_now = false;
  for (uint32_t i = 0; i < v->n; i++) {
    sa_chain_kick(h, &one, &to[i],
                  i ? SA_SAME_CYCLES : settle_us * SA_HW_CYCLES_PER_US);
    if (!sa_chain_wait())
      return false;
  }
  return true;
}

// Place p (0..15) of a visit's conversions: its ADC channel
static inline __attribute__((always_inline)) uint32_t
sa_visit_ch(const sa_visit_t *v, uint32_t p) {
  return (p < 6    ? v->osq3 >> (5 * p)
          : p < 12 ? v->osq2 >> (5 * (p - 6))
                   : v->osq1 >> (5 * (p - 12))) &
         31u;
}

// How many of h->op the visits use
static inline uint32_t sa_chain_ops(const sa_chain_t *h) {
  uint32_t n = 0;
  for (uint32_t i = 0; i < h->visits; i++) {
    const uint32_t e = (uint32_t)h->visit[i].op + h->visit[i].ops;
    n = e > n ? e : n;
  }
  return n;
}

#if defined(SA_PORT_MAPPED)
//--------------------------------------------------------------------+
// The finder speaks in the AT32F405's pins (port * 16 + pin). Until the chain
// starts a write only says which AT32 port and which port of this chip it is
// for; sa_port_map turns its bits into this chip's.
//--------------------------------------------------------------------+

// The chip's pin of a finder pin: port * 32 + bit, 0xFFFF = none (or one that
// is never driven)
static uint32_t sa_port_pin(uint8_t pin);
// The register to write for one of its ports (weak: the pulls), NULL = the
// chip can not do it with one write
static volatile uint32_t *sa_port_reg(uint32_t port, bool weak);

#define SA_TAG(pin, weak)                                                      \
  ((volatile uint32_t *)(0x10000u + ((uint32_t)(pin) / 16u * 32u +            \
                                     (sa_port_pin(pin) / 32u) % 16u * 2u +    \
                                     (weak)) *                                 \
                                        4u))
volatile uint32_t *sa_hw_chain_port(uint8_t pin) { return SA_TAG(pin, 0u); }
volatile uint32_t *sa_hw_chain_pull(uint8_t pin) { return SA_TAG(pin, 1u); }

// After it: reg, set and clr = the bits to set and to clear in it (outputs),
// or 2 bits a pin, 1 up and 2 down (pulls)
static bool sa_port_map(sa_chain_t *h) {
  const uint32_t nops = sa_chain_ops(h);
  for (uint32_t i = 0; i < nops; i++) {
    sa_op_t *const o = &h->op[i];
    const uint32_t tag = ((uint32_t)o->reg - 0x10000u) / 4u;
    const bool weak = tag & 1u;
    uint32_t set = 0, clr = 0, port = 0xFFFFu;
    for (uint32_t b = 0; b < 16; b++) {
      const uint32_t what = weak ? o->clr >> (2u * b) & 3u
                                 : (o->set >> b & 1u) | (o->set >> (b + 16u) & 1u);
      if (!what)
        continue;
      const uint32_t p = sa_port_pin((uint8_t)(tag / 32u * 16u + b));
      if (p == 0xFFFFu)
        return false;
      port = p / 32u;
      const uint32_t at = p % 32u;
      if (weak) {
        set |= (o->set >> (2u * b) & 3u) << (2u * at);
        clr |= 3u << (2u * at);
      } else if (o->set >> b & 1u) {
        set |= 1u << at;
      } else {
        clr |= 1u << at;
      }
    }
    if (port == 0xFFFFu)
      return false;
    o->reg = sa_port_reg(port, weak);
    if (!o->reg)
      return false;
    o->set = set;
    o->clr = clr;
  }
  return true;
}
#endif

#if defined(SA_PORT_SYSTICK)
//--------------------------------------------------------------------+
// SysTick is the one timer every Cortex-M has: it runs once for each settle.
// Milliseconds (timer_read) come from the cycle counter instead.
//--------------------------------------------------------------------+

static void sa_port_convert(void); // the selects have settled

static volatile bool sa_tick_armed;
static uint32_t sa_ms, sa_ms_at;

static void sa_tick_ms(void) {
  // (Often enough: the counter goes round every 18 s or later)
  const uint32_t ms = (DWT->CYCCNT - sa_ms_at) / (F_CPU / 1000u);
  sa_ms += ms;
  sa_ms_at += ms * (F_CPU / 1000u);
}

uint32_t timer_read(void) {
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  sa_tick_ms();
  const uint32_t ms = sa_ms;
  __set_PRIMASK(primask);
  return ms;
}

// Every millisecond, as without a chain
static void sa_tick_off(void) {
  sa_tick_armed = false;
  SysTick->CTRL = 0;
  SysTick->LOAD = F_CPU / 1000u - 1u;
  SysTick->VAL = 0;
  SysTick->CTRL = SysTick_CTRL_CLKSOURCE_Msk | SysTick_CTRL_TICKINT_Msk |
                  SysTick_CTRL_ENABLE_Msk;
}

void timer_init(void) {
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  sa_ms_at = DWT->CYCCNT;
  sa_tick_off();
}

// `settle` cycles after `at` (its interrupt off: sa_tick_due asks)
static bool sa_tick_int;
static void sa_tick_arm(uint32_t settle, uint32_t at) {
  const uint32_t gone = DWT->CYCCNT - at;
  SysTick->CTRL = 0;
  SCB->ICSR = SCB_ICSR_PENDSTCLR_Msk;
  SysTick->LOAD = gone + 16u < settle ? settle - gone : 16u;
  SysTick->VAL = 0;
  sa_tick_armed = true;
  SysTick->CTRL = SysTick_CTRL_CLKSOURCE_Msk | SysTick_CTRL_ENABLE_Msk |
                  (sa_tick_int ? SysTick_CTRL_TICKINT_Msk : 0u);
}

static void sa_tick_go(bool on) {
  sa_tick_int = on;
  if (!sa_tick_armed)
    return;
  // (Reading the register takes its "it has been round" mark away)
  const uint32_t c = SysTick->CTRL;
  SysTick->CTRL = (c & ~SysTick_CTRL_TICKINT_Msk & ~SysTick_CTRL_COUNTFLAG_Msk) |
                  (on ? SysTick_CTRL_TICKINT_Msk : 0u);
  if (c & SysTick_CTRL_COUNTFLAG_Msk) {
    if (on)
      SCB->ICSR = SCB_ICSR_PENDSTSET_Msk;
    else
      SysTick->VAL = 0; // (once more round)
  }
}

static bool sa_tick_due(void) {
  return sa_tick_armed && !sa_tick_int &&
         (SysTick->CTRL & SysTick_CTRL_COUNTFLAG_Msk);
}

void SysTick_Handler(void) {
  if (!sa_tick_armed) {
    sa_tick_ms();
    return;
  }
  sa_tick_armed = false;
  SysTick->CTRL = 0;
  sa_port_convert();
}
#endif
