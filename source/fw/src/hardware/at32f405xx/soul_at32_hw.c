/*
 * Soul AT32 on the AT32F405: pins, single ADC conversions, the wiring block
 * page and what happens after a commit. See include/soul_at32_hw.h.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_UNIVERSAL)

#include "hardware/hardware.h"

#include "at32f402_405.h"
#include "commands.h"
#include "eeconfig.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"
#include "wear_leveling.h"
#if defined(SOUL_LIGHT)
#include "soul_light.h"
#endif
#if defined(SOUL_AT32_VENDOR)
#include "soul_vendor.h"
#endif

// Ports A..D and F (the AT32F405 has no port E; F holds the crystal on
// PF0 / PF1 and, on RongYuan boards, a sensor power switch on PF4..PF7)
static gpio_type *const sa_ports[8] = {GPIOA, GPIOB, GPIOC, GPIOD, GPIOD, GPIOF, GPIOF, GPIOF};

static gpio_type *sa_port(uint8_t pin) { return sa_ports[(pin / 16) & 7]; }

static uint32_t sa_pin_epoch;

uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }

uint32_t sa_hw_cycles(void) { return DWT->CYCCNT; }

#if defined(SA_CHAIN)
// (Set-up and self-test: small, never in the scan's way)
#define SA_SMALL __attribute__((optimize("Os"), noinline))
#else
#define SA_SMALL
#endif

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  sa_pin_epoch++;
  gpio_type *gpio = sa_port(pin);
  // Every port is clocked on first use. Soul AT32 has no analog_init of
  // the stock kind, so nothing else turns port C on: without its clock PC6..
  // PC13 read 0 and ignore every mode (seen on the Attack Shark X68 HE: its
  // row switches never moved)
  static bool sa_abc_on;
  if (!sa_abc_on) {
    crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
    crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
    crm_periph_clock_enable(CRM_GPIOC_PERIPH_CLOCK, TRUE);
    sa_abc_on = true;
  }
  if (gpio == GPIOD)
    crm_periph_clock_enable(CRM_GPIOD_PERIPH_CLOCK, TRUE);
  else if (gpio == GPIOF)
    crm_periph_clock_enable(CRM_GPIOF_PERIPH_CLOCK, TRUE);
  const uint32_t n = pin % 16;
  const uint16_t bit = (uint16_t)(1u << n);
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    gpio->scr = bit;
  else if (mode == SA_MODE_LOW)
    gpio->clr = bit;
  uint32_t iomc, pull;
  switch (mode) {
  case SA_MODE_PULL_UP:
    iomc = 0, pull = 1;
    break;
  case SA_MODE_PULL_DOWN:
    iomc = 0, pull = 2;
    break;
  case SA_MODE_ANALOG:
    iomc = 3, pull = 0;
    break;
  case SA_MODE_LOW:
  case SA_MODE_HIGH:
    iomc = 1, pull = 0;
    break;
  default:
    iomc = 0, pull = 0;
    break;
  }
  gpio->omode &= ~(uint32_t)bit; // push-pull
  // (The scan's interrupt switches row power with the same register)
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  gpio->pull = (gpio->pull & ~(3u << (n * 2))) | (pull << (n * 2));
  __set_PRIMASK(primask);
  gpio->cfgr = (gpio->cfgr & ~(3u << (n * 2))) | (iomc << (n * 2));
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  sa_pin_epoch++;
  gpio_type *gpio = sa_port(pin);
  const uint16_t bit = (uint16_t)(1u << (pin % 16));
  if (level)
    gpio->scr = bit;
  else
    gpio->clr = bit;
}

bool sa_hw_pin_read(uint8_t pin) {
  return (sa_port(pin)->idt >> (pin % 16)) & 1;
}

ROOM_COLD bool sa_hw_drive_test(uint8_t pin, bool level) {
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  const uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < F_CPU / 1000000)
    ;
  const bool got = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  __set_PRIMASK(primask);
  return got == level;
}

// Drive up to 4 pins push-pull at once (bit i of levels = pins[i] high)
// with interrupts off. After about a microsecond each pin is read back: if
// any did not follow (another chip holds it), all are floated at once and
// nothing is sampled. Otherwise wait settle_us (<= 100), take `samples`
// readings of each channel in ch[] (the caller put them in analog mode) into
// avg[], read the pins back again and float them. Returns a bitmask of the
// pins that read back their level both times (all bits = every pin followed).
SA_SMALL ROOM_COLD uint8_t
sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                   uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                   uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < F_CPU / 1000000)
    ;
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < settle_us * (F_CPU / 1000000))
      ;
    for (uint8_t c = 0; c < nch; c++) {
      uint32_t sum = 0;
      for (uint8_t s = 0; s < samples; s++)
        sum += sa_hw_adc(ch[c]);
      avg[c] = (uint16_t)(sum / samples);
    }
    for (uint8_t i = 0; i < npins; i++)
      if (sa_hw_pin_read(pins[i]) != (bool)((levels >> i) & 1))
        ok &= (uint8_t)~(1u << i);
  }
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], SA_MODE_FLOAT);
  __set_PRIMASK(primask);
  return ok;
}

void sa_hw_delay_us(uint32_t us) {
  const uint32_t start = DWT->CYCCNT;
  const uint32_t cycles = us * (F_CPU / 1000000);
  while (DWT->CYCCNT - start < cycles)
    ;
}

static bool sa_adc_ready;

SA_SMALL static void sa_adc_init(void) {
#if defined(SA_CHAIN)
  sa_hw_chain_stop();
#endif
  adc_base_config_type base;
  crm_periph_clock_enable(CRM_ADC1_PERIPH_CLOCK, TRUE);
  adc_reset(ADC1);
  // After the reset, as in all of Artery's examples (r7): the reset clears
  // every ADC register, this one too, and the ADC then ran at 216 / 2 = 108
  // MHz (its limit is 28), with a quarter of the sample time meant to be used
  adc_clock_div_set(ADC_DIV_8);
  adc_base_default_para_init(&base);
  base.sequence_mode = FALSE;
  base.repeat_mode = FALSE;
  base.data_align = ADC_RIGHT_ALIGNMENT;
  base.ordinary_channel_length = 1;
  adc_base_config(ADC1, &base);
  adc_ordinary_conversion_trigger_set(ADC1, ADC12_ORDINARY_TRIG_SOFTWARE, TRUE);
  adc_enable(ADC1, TRUE);
  adc_calibration_init(ADC1);
  while (adc_calibration_init_status_get(ADC1) == SET)
    ;
  adc_calibration_start(ADC1);
  while (adc_calibration_status_get(ADC1) == SET)
    ;
  sa_adc_ready = true;
}

uint16_t sa_hw_adc(uint8_t channel) {
  if (!sa_adc_ready)
    sa_adc_init();
  // The same register writes as adc_ordinary_channel_set(ADC1, channel, 1,
  // ADC_NUM_SAMPLE_CYCLES), adc_ordinary_software_trigger_enable and
  // adc_flag_get / adc_ordinary_conversion_data_get, without the library's
  // calls and switches (r6: about 35 instructions less a key read)
  if (channel < 10) {
    const uint32_t sh = 3u * channel;
    ADC1->spt2 = (ADC1->spt2 & ~(7u << sh)) |
                 ((uint32_t)ADC_NUM_SAMPLE_CYCLES << sh);
  } else if (channel < 18) {
    const uint32_t sh = 3u * (channel - 10u);
    ADC1->spt1 = (ADC1->spt1 & ~(7u << sh)) |
                 ((uint32_t)ADC_NUM_SAMPLE_CYCLES << sh);
  }
  ADC1->osq3_bit.osn1 = channel;
  ADC1->ctrl2_bit.ocswtrg = TRUE;
  uint32_t guard = 100000;
  while (!(ADC1->sts & ADC_CCE_FLAG) && --guard)
    ;
  return (uint16_t)ADC1->odt_bit.odt;
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (r7): TMR2 runs once from the select change to its overflow,
// the overflow (TRGOUT) starts an ADC ordinary sequence over that address's
// keys, DMA1 channel 2 takes the readings, and its "all in" interrupt puts
// the next address out and starts the timer again. MadLions' own firmware
// drives this board's ADC with the same parts (TMR2 TRGOUT, trigger 2,
// sequence mode, DMAMUX request 5). Only the interrupt starts the timer: a
// late interrupt (flash write, interrupts off) makes a settle longer, never
// shorter, and nothing can overrun. DMA1 channel 1 is the lights'.
//--------------------------------------------------------------------+

#define SA_DMA DMA1_CHANNEL2
// All-in interrupt, memory counts up, 16 bit to 16 bit, high priority
#define SA_DMA_CTRL ((1u << 1) | (1u << 7) | (1u << 8) | (1u << 10) | (2u << 12))
#define SA_DMA_FLAGS (0xFu << 4)

// The same address once more (a live one next to its own turn): no wait, only
// time for the registers
#define SA_SAME_CYCLES (3u * SA_HW_CYCLES_PER_US)

static sa_chain_t *sa_ch;
static volatile bool sa_ch_on;

_Static_assert((int)SA_SPT_28_5 == (int)ADC_SAMPLETIME_28_5 &&
                   (int)SA_SPT_239_5 == (int)ADC_SAMPLETIME_239_5,
               "sample time codes");

volatile uint32_t *sa_hw_chain_port(uint8_t pin) { return &sa_port(pin)->scr; }
volatile uint32_t *sa_hw_chain_pull(uint8_t pin) { return &sa_port(pin)->pull; }

bool sa_hw_chain_on(void) { return sa_ch_on; }

static void sa_edge(uint8_t pin, bool level) {
  sa_hw_pin_write(pin, level);
  const uint32_t from = DWT->CYCCNT;
  while (DWT->CYCCNT - from < SA_HW_CYCLES_PER_US)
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
// (1 us an edge). Its own function: only boards that have one pay for it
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

// A visit out (cur: its column, 0xFF = a live one), its sequence and DMA set
// up, the timer started. settle 0: the board's own
__attribute__((noinline)) static void
sa_chain_kick(sa_chain_t *h, const sa_visit_t *v, uint32_t cur, uint16_t *to,
              uint32_t settle) {
  if (!settle)
    settle = v->bank != h->bank                                 ? h->settle_bank
             : v->op == h->op_out && v->step == h->step_out     ? SA_SAME_CYCLES
                                                                : h->settle;
#if defined(SA_EARLY_LIVE)
  // (After an early live reading of the same address: the rest of its settle.
  // Only then: `at` is new at every visit, the address may be out for long)
  if (settle == SA_SAME_CYCLES && h->waited == h->settle_live) {
    const uint32_t ago = DWT->CYCCNT - h->at;
    if (ago + SA_SAME_CYCLES < h->settle)
      settle = h->settle - ago;
  }
#endif
  h->bank = v->bank;
  h->op_out = v->op;
  h->step_out = v->step;
  if (v->step != SA_NONE && h->step.pos != v->step)
    sa_chain_step(&h->step, v->step);
  const sa_op_t *o = &h->op[v->op];
  for (const sa_op_t *const end = o + v->ops; o != end; o++)
    *o->reg = o->clr ? (*o->reg & ~o->clr) | o->set : o->set;
  const uint32_t at = DWT->CYCCNT;
  h->at = at;
  h->out = v;
  h->waited = settle;
  h->cur = (uint8_t)cur;
  SA_DMA->ctrl = SA_DMA_CTRL;
  SA_DMA->dtcnt = v->n;
  SA_DMA->maddr = (uint32_t)to;
  ADC1->osq3 = v->osq3;
  ADC1->osq2 = v->osq2;
  ADC1->osq1 = v->osq1;
  SA_DMA->ctrl = SA_DMA_CTRL | 1u;
  // The timer starts at what has gone by already (TMR2's clock = the CPU's,
  // divided for row power switches, whose settle does not fit its 16 bits)
  const uint32_t sh = h->tshift, all = settle >> sh;
  TMR2->ctrl1 = 0;
  TMR2->pr = all - 1u;
  const uint32_t gone = (DWT->CYCCNT - at) >> sh;
  TMR2->cval = gone < all - 2u ? gone : all - 2u;
  TMR2->ctrl1 = (1u << 3) | 1u; // one cycle, on
}

#if defined(SA_USB_LOCK)
//--------------------------------------------------------------------+
// In step with the PC (round 9): one address read live, the PC asking at a
// steady pace. The PC takes a report once a poll (125 us) at a moment of its
// own, so of the two or three live readings in between only the last one that
// can still be worked on counts. That one is made to come in just before.
//
// The moment is learnt from what happens: the USB interrupt that says "taken",
// measured from the start of a microframe (the PC's own clock; asked for every
// few ms while a key is live, so drift does not add up). The time from a
// reading to its report in the endpoint is measured too, report by report.
//
// Nothing waits: the select lines of that one reading get the few microseconds
// left over to settle, or the address after it goes first. Is any of it wrong,
// the readings only come at some other moment, as without.
//
// What it costs: two readings of the key a poll instead of 2.3 to 2.6, and as
// many addresses of the others. matrix.c says when that is worth it
// (matrix_live_send).
//--------------------------------------------------------------------+
sa_lock_t sa_lock;
// The PC's fetch -> its interrupt (28 bytes and the ACK), and what the main loop
// may have in hand when the reading comes in (a few keys of a column). Too late
// costs a whole poll, too early only as much as it is early
#define SA_LOCK_SPARE (10u * SA_HW_CYCLES_PER_US)
// This much too late is still tried (out of SA_LOCK_SPARE)
#define SA_LOCK_LATE (2u * SA_HW_CYCLES_PER_US)
// From a reading to its report in the endpoint, as measured in the emulator;
// sa_lock.work is what this board takes more or less
#define SA_LOCK_WORK (18u * SA_HW_CYCLES_PER_US)

void sa_lock_loaded(void) {
  // A report goes into the endpoint: how long ago was the reading taken in?
  const uint32_t w = DWT->CYCCNT - sa_lock.read;
  const int32_t more = (int32_t)(w - SA_LOCK_WORK) - sa_lock.work;
  if (w < 2u * SA_LOCK_WORK)
    sa_lock.work += more > 0 ? more / 4 : more / 8;
}

void sa_lock_sof(uint32_t now, uint32_t frame) {
  // The poll this microframe belongs to began here
  sa_lock.sof = now - (frame & sa_lock.frames) * (SA_LOCK_MICROFRAME);
  sa_lock.at = sa_lock.sof + sa_lock.off - SA_LOCK_WORK - SA_LOCK_SPARE -
               (uint32_t)sa_lock.work;
  sa_lock.on = sa_lock.known;
}

void sa_lock_taken(uint32_t now) {
  const uint32_t d = now - sa_lock.sof;
  if (d > SA_LOCK_STALE)
    return;
  const int32_t poll = (int32_t)sa_lock.poll;
  int32_t more = (int32_t)(d % sa_lock.poll) - (int32_t)sa_lock.off;
  // (The end of one poll is the start of the next)
  if (more > poll / 2)
    more -= poll;
  else if (more < -poll / 2)
    more += poll;
  // An early one at once, a later one bit by bit: too late costs a poll
  more = (int32_t)sa_lock.off + (more < 0 || !sa_lock.known ? more : more / 8);
  sa_lock.off = (uint32_t)(more < 0 ? more + poll : more >= poll ? more - poll : more);
  sa_lock.known = true;
}

// Which visit now, and how long its select lines may take (0: as ever)
// -> the entry of the order to go out; SA_LOCK_LIVE: the moving address, out
// of turn; SA_LOCK_SKIP: the entry after it
static inline __attribute__((always_inline)) uint32_t
sa_lock_pick(sa_chain_t *h, uint32_t e, uint32_t *settle) {
  const uint32_t slot = h->lock;
  if (!sa_lock.on)
    return e;
  // Until the last reading of this poll should be in. (Divided, not counted
  // on poll by poll: after seconds without a key that kept this interrupt for
  // up to 2 ms)
  const uint32_t poll = sa_lock.poll;
  int32_t t = (int32_t)(sa_lock.at - DWT->CYCCNT);
  if (t < 0) {
    const uint32_t on = ((uint32_t)-t + poll - 1u) / poll * poll;
    sa_lock.at += on;
    t += (int32_t)on;
    sa_lock.left = true;
  }
  t = (int32_t)((uint32_t)t % poll);
  // (A slower poll: as ever until its last 125 us)
  if (t >= (int32_t)SA_LOCK_MICROFRAME)
    return e;
  if (!sa_lock.left)
    return e; // (it is in)
  // How long the visits take: their settle and then the readings
  const int32_t post = (int32_t)sa_lock.post[1];
  const int32_t other = (int32_t)(h->settle_bank + sa_lock.post[0]);
  const int32_t live = (int32_t)h->settle_bank + post;
  if (t < live - (int32_t)SA_LOCK_LATE)
    return e; // (this poll is gone)
  const bool any = e >= SA_SCHED_LIVE;
  if (h->live_n > 1u) {
    // The other live address goes just before it (so that its keys are in time
    // too), after as many of the scan's as fit
    if (t >= other + 2 * live)
      return any ? SA_LOCK_SKIP : e;
    if (t >= 2 * live && !h->live_now) {
      if ((h->live_next < h->live_n ? h->live_next : 0u) == slot)
        h->live_next = (uint8_t)(slot + 1u);
      return SA_SCHED_TURN;
    }
  } else if (t >= other + live) {
    // An address still fits before it: as ever. But never the live one twice
    // with nothing in between: two readings that close look to the filter like
    // a key that stopped (one stroke in 300 had a let-go too many)
    return any && t < other + 2 * live ? SA_LOCK_SKIP : e;
  }
  // This is it, with all the time there is for its select lines
  if (t > live)
    *settle = (uint32_t)(t - post);
  sa_lock.left = false;
  return SA_LOCK_LIVE;
}
#endif

// The next in the order goes out. `in`: where the next live visit's readings
// go in the ring
static inline __attribute__((always_inline)) void
sa_chain_next(sa_chain_t *h, uint32_t in, bool lock) {
  uint32_t at = h->sched_at, e = h->sched[at], settle = 0;
#if defined(SA_USB_LOCK)
  const uint32_t pick = lock ? sa_lock_pick(h, e, &settle) : e;
  if (lock && pick == SA_LOCK_LIVE) {
    // (The order goes on where it is, after this address's own turn: not again
    // right away)
    if (e >= SA_SCHED_LIVE && h->live_n == 1u)
      h->sched_at = (uint8_t)(at + 1u < h->sched_n ? at + 1u : 0);
    sa_live_t *const to = &h->ring[in % SA_LIVE_RING];
    const uint32_t s = h->lock;
    h->live_now = true;
#if defined(SA_EARLY_LIVE)
    to->before = NULL;
#endif
    sa_chain_kick(h, &h->live[s], 0xFF, to->v, settle);
    to->keys = h->live_keys[s];
    return;
  }
  if (lock && pick == SA_LOCK_SKIP) {
    at = at + 1u < h->sched_n ? at + 1u : 0;
    e = h->sched[at];
  }
  if (lock && pick == SA_SCHED_TURN && e != SA_SCHED_TURN)
    e = pick; // (out of turn too)
  else
#else
  (void)lock;
#endif
    h->sched_at = (uint8_t)(at + 1u < h->sched_n ? at + 1u : 0);
  if (e < SA_SCHED_LIVE) {
    const sa_visit_t *const v = &h->visit[e];
    h->live_now = false;
    sa_chain_kick(h, v, v->col, v->to, 0);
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
#if defined(SA_EARLY_LIVE)
  const bool early = e != SA_SCHED_TURN && (s & SA_SCHED_EARLY);
  to->before = early ? h->out : NULL;
  sa_chain_kick(h, &h->live[s % SA_SCHED_EARLY], 0xFF, to->v,
                early ? h->settle_live : settle);
  s %= SA_SCHED_EARLY;
#else
  sa_chain_kick(h, &h->live[s], 0xFF, to->v, settle);
#endif
  to->keys = h->live_keys[s];
}

static inline void sa_chain_sample(uint8_t spt) {
  ADC1->spt2 = spt * 0x09249249u; // channels 0..9
  ADC1->spt1 = spt * 0x00249249u; // 10..17
}

void DMA1_Channel2_IRQHandler(void) {
  sa_chain_t *const h = sa_ch;
  const uint32_t now = DWT->CYCCNT;
  const uint32_t sts = DMA1->sts;
  DMA1->clr = SA_DMA_FLAGS;
  if (!(sts & DMA1_FDT2_FLAG))
    return;
  if (now - h->at < h->waited) {
    // Sooner than the timer allows: a flag that will not clear. It must not
    // eat the CPU; the watchdog in analog_task sees the rest.
    sa_hw_chain_stop();
    return;
  }
  // The next one out at once, then the books for what is in
  const sa_visit_t *const was = h->out;
  const bool live = h->live_now;
  const uint32_t head = h->live_head, in = head + live;
#if defined(SA_USB_LOCK)
  // (The longest of late: not every address has as many keys)
  const bool step = h->lock != SA_NONE;
  if (step) {
    const int32_t took =
        (int32_t)(now - h->at - h->waited - sa_lock.post[live]);
    sa_lock.post[live] += (uint32_t)(took > 0 ? took : took / 32);
  }
#else
  const bool step = false;
#endif
  sa_chain_next(h, in, step);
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
    NVIC_DisableIRQ(DMA1_Channel2_IRQn);
  else if (sa_ch_on)
    NVIC_EnableIRQ(DMA1_Channel2_IRQn);
}

void sa_hw_chain_stop(void) {
  NVIC_DisableIRQ(DMA1_Channel2_IRQn);
  if (!sa_ch_on)
    return;
  sa_ch_on = false;
  TMR2->ctrl1 = 0;
  SA_DMA->ctrl = 0;
  // The ADC is set up afresh before a blocking conversion
  sa_adc_ready = false;
}

SA_SMALL void sa_hw_chain_resume(void) {
  sa_chain_t *const h = sa_ch;
  DMA1->clr = SA_DMA_FLAGS;
  NVIC_ClearPendingIRQ(DMA1_Channel2_IRQn);
  sa_chain_sample(h->spt);
  sa_chain_next(h, h->live_head, false);
  NVIC_EnableIRQ(DMA1_Channel2_IRQn);
}

SA_SMALL void sa_hw_chain_start(sa_chain_t *h) {
  sa_adc_init(); // (stops a running chain; the ADC on a software trigger)
  sa_adc_ready = false;
  sa_ch = h;
  crm_periph_clock_enable(CRM_DMA1_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_TMR2_PERIPH_CLOCK, TRUE);
  ADC1->ctrl1_bit.sqen = TRUE;
  adc_dma_mode_enable(ADC1, TRUE);
  dmamux_enable(DMA1, TRUE);
  DMA1MUX_CHANNEL2->muxctrl = DMAMUX_DMAREQ_ID_ADC1;
  SA_DMA->paddr = (uint32_t)&ADC1->odt;
  // (The divider is taken over at an overflow: one by software, before the
  // ADC listens to it)
  TMR2->div = (1u << h->tshift) - 1u;
  TMR2->swevt = 1u;
  TMR2->ists = 0;
  TMR2->ctrl2 = 2u << 4; // TRGOUT = overflow
  adc_ordinary_conversion_trigger_set(ADC1, ADC12_ORDINARY_TRIG_TMR2TRGOUT,
                                      TRUE);
  // Before USB, whose interrupt runs for several microseconds
  NVIC_SetPriority(OTGHS_IRQn, 1);
  NVIC_SetPriority(OTGFS1_IRQn, 1);
  NVIC_SetPriority(DMA1_Channel2_IRQn, 0);
  // The select pins move without sa_hw_pin_write from here on
  sa_pin_epoch++;
  sa_ch_on = true;
  sa_hw_chain_resume();
}

// The address being read is in (its settle, up to 200 us for the readings)
SA_SMALL static bool sa_chain_wait(void) {
  const uint32_t from = DWT->CYCCNT;
  while (!(DMA1->sts & DMA1_FDT2_FLAG))
    if (DWT->CYCCNT - from > sa_ch->waited + 300u * SA_HW_CYCLES_PER_US)
      return false;
  DMA1->clr = SA_DMA_FLAGS;
  return true;
}

SA_SMALL void sa_hw_chain_pause(void) {
  sa_chain_t *const h = sa_ch;
  NVIC_DisableIRQ(DMA1_Channel2_IRQn);
  if (sa_chain_wait() && !h->live_now && h->out->last) {
    h->cyc[h->out->col] = DWT->CYCCNT;
    h->seq[h->out->col]++;
  }
}

SA_SMALL bool sa_hw_chain_shot(const sa_visit_t *v, uint32_t settle_us,
                              uint16_t *to) {
  sa_chain_t *const h = sa_ch;
  h->live_now = false;
  sa_chain_kick(h, v, 0xFF, to, settle_us * SA_HW_CYCLES_PER_US);
  return sa_chain_wait();
}
#endif

extern const uint8_t _sa_page[];
// The SOULWIRE page, right after the wiring block page (linker script)
extern const uint8_t _sw_page[];

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)_sa_page; }
const uint8_t *sa_hw_wire_page(void) { return _sw_page; }

static uint32_t sa_page_sector(const uint8_t *page) {
  return ((uint32_t)page - FLASH_BASE) / FLASH_SECTOR_SIZE;
}

SA_SMALL static bool sa_write_page(const uint8_t *page, const void *data, uint32_t len) {
  if (len > SA_PAGE_SIZE || !flash_erase(sa_page_sector(page)))
    return false;
  // (In small pieces: a page of RAM for it would be 2 KB. What is not
  // written stays 0xFF)
  for (uint32_t at = 0; at < len; at += 64) {
    uint32_t words[16];
    const uint32_t n = len - at < sizeof(words) ? len - at : sizeof(words);
    memset(words, 0xFF, sizeof(words));
    memcpy(words, (const uint8_t *)data + at, n);
    if (!flash_write((uint32_t)page - FLASH_BASE + at, words, (n + 3) / 4))
      return false;
  }
  return true;
}

bool sa_hw_page_erase(void) { return flash_erase(sa_page_sector(_sa_page)); }

bool sa_hw_page_write(const void *data, uint32_t len) {
  return sa_write_page(_sa_page, data, len);
}

bool sa_hw_wire_erase(void) { return flash_erase(sa_page_sector(_sw_page)); }

bool sa_hw_wire_write(const void *data, uint32_t len) {
  return sa_write_page(_sw_page, data, len);
}

// LEXTEN lives in the battery domain: a stock firmware's 32 kHz crystal
// may still be on after a reset into Soul
bool sa_hw_lext(void) { return CRM->bpdc_bit.lexten != 0; }

// The universal finder takes a few seconds: keep USB answering (its status
// command; everything else on the finder is refused meanwhile) and the
// maker's watchdog fed (board_task), about every millisecond
void sa_hw_finder_poll(void) {
  static uint32_t last;
  const uint32_t now = DWT->CYCCNT;
  if (now - last < F_CPU / 1000)
    return;
  last = now;
  board_task();
  tud_task();
  command_task();
}

ROOM_COLD void sa_hw_after_commit(const sa_block_t *b) {
  // Every setting back to defaults: the default keymap and Key Print pairs
  // come from the block just written. The rest value calibrates down from
  // the top at every power-up; the travel is what the finder measured.
  eeconfig_reset();
  uint16_t travel = b->travel;
  if (travel < 120)
    travel = 120;
  if (travel > 3000)
    travel = 3000;
  const eeconfig_calibration_t cal = {
      .initial_rest_value = 4095,
      .initial_bottom_out_threshold = travel,
  };
  EECONFIG_WRITE(calibration, &cal);
#if defined(SOUL_SETTINGS_OFFSET)
  soul_reset();
#endif
  // Into the flash now: a full log right after the finder's key presses
  // (or in the first seconds after power-up) leaves these writes in the
  // cache until an idle clean-up (2.10, wear_leveling_busy), and the restart
  // the program asks for next would lose them, keeping the old settings
  // with the new key order. A commit is never mid-game.
  wear_leveling_task(true);
}

uint8_t sa_hw_vendor(void) {
#if defined(SOUL_AT32_VENDOR)
  return SOUL_AT32_VENDOR;
#else
  return 0;
#endif
}

void sa_hw_leave(uint8_t mode) {
#if defined(SOUL_AT32_VENDOR)
  // 0 maker's updater, 1 maker's updater with Soul's pages wiped (back to
  // stock), 2 the chip's own recovery mode
  soul_vendor_leave(mode == 2 ? SOUL_REQUEST_ROM : SOUL_REQUEST_UPDATER,
                    mode != 1);
#else
  // The universal build's way in and out is the chip's recovery mode
  if (mode == 1)
    sa_hw_page_erase();
  board_enter_bootloader();
#endif
}

#if defined(SOUL_LIGHT)
//--------------------------------------------------------------------+
// Lighting (src/soul_light.c): a WS2812 chain on PA10 = SPI2 MOSI (mux 5),
// as RongYuan's own boards wire it. SPI2 is a master sending only (one-wire
// transmit), 8-bit frames, most significant bit first, clock idle low, on
// APB1 = 216 MHz / 2 = 108 MHz (board.c) divided by 16: 6.75 MHz, 148 ns a
// bit, 1.185 us a byte. Each byte is one WS2812 bit: 0xC0 is high for 2 x
// 148 = 296 ns (a 0: T0H 220..380 ns), 0xF0 for 4 x 148 = 593 ns (a 1: T1H
// 580..1000 ns), the rest of the 1.185 us low. Both end low, so the line
// rests low between frames; the 256 zero bytes after the LEDs (303 us) are
// the latch. DMA1 channel 1, DMAMUX request SPI2_TX (0x0D), one shot per
// frame, no interrupt: sl_hw_busy looks at the channel's done flag.
//
// The bit-bang sender (the light block's order bit 1, a test's flag) needs
// neither: PA10 a plain push-pull output (its mux off), each bit timed from
// the cycle counter at F_CPU (216 MHz, board.c) with interrupts off for the
// frame's bits, then SL_BB_LATCH_US low with interrupts on.
//
// An LED driver chip (SL_CHIP, the MadLions build) hangs on SPI3 instead:
// PC10 clock, PC11 the chip's data out, PC12 its data in, all mux 6, as
// MadLions' stock firmware sets them. Same 6.75 MHz (the AW20216S takes up to
// 10), clock idle low, data taken on the first edge, the same DMA channel
// (only one of the two runs at a time). The select pin is a plain output, low
// for one whole message: sl_hw_busy lets it go high after the last bit.
//--------------------------------------------------------------------+

#define SL_PIN_PA10 SA_PIN(0, 10)
static bool sl_inflight, sl_bitbang;
#if SL_CHIP
#define SL_CHIP_MUX 6u
// The chip's select pin while SPI3 runs for it, SA_NONE: a WS2812 chain
static uint8_t sl_chip_cs = SA_NONE;
static uint8_t sl_chip_sck = SA_NONE, sl_chip_miso = SA_NONE;
#endif

// DMA1 channel 1 feeds an SPI's data register, one shot per frame
ROOM_COLD static void sl_dma_init(spi_type *spi,
                                  dmamux_requst_id_sel_type request) {
  dma_init_type dma;
  crm_periph_clock_enable(CRM_DMA1_PERIPH_CLOCK, TRUE);
  dma_reset(DMA1_CHANNEL1);
  dma_default_para_init(&dma);
  dma.buffer_size = 0;
  dma.direction = DMA_DIR_MEMORY_TO_PERIPHERAL;
  dma.memory_base_addr = 0;
  dma.memory_data_width = DMA_MEMORY_DATA_WIDTH_BYTE;
  dma.memory_inc_enable = TRUE;
  dma.peripheral_base_addr = (uint32_t)&spi->dt;
  dma.peripheral_data_width = DMA_PERIPHERAL_DATA_WIDTH_BYTE;
  dma.peripheral_inc_enable = FALSE;
  dma.priority = DMA_PRIORITY_LOW;
  dma.loop_mode_enable = FALSE;
  dma_init(DMA1_CHANNEL1, &dma);
  dmamux_enable(DMA1, TRUE);
  dmamux_init(DMA1MUX_CHANNEL1, request);
}

bool sl_hw_pin_supported(uint8_t pin) { return pin == SL_PIN_PA10; }

uint32_t sl_hw_ms(void) { return timer_read(); }

ROOM_COLD void sl_hw_start(uint8_t pin, bool bitbang) {
  if (pin != SL_PIN_PA10)
    return;
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);

  // The pin low first (push-pull output), so it never glitches high
  sa_hw_pin_mode(pin, SA_MODE_LOW);
  sl_inflight = false;
  sl_bitbang = bitbang;
  if (bitbang) {
    // A plain output: mux 0, strong drive (sa_hw_pin_mode set the rest)
    GPIOA->muxh &= ~(0xFu << 8);
    GPIOA->odrvr = (GPIOA->odrvr & ~(3u << 20)) | (1u << 20);
    return;
  }
  crm_periph_clock_enable(CRM_SPI2_PERIPH_CLOCK, TRUE);

  spi_init_type spi;
  spi_i2s_reset(SPI2);
  spi_default_para_init(&spi);
  spi.transmission_mode = SPI_TRANSMIT_HALF_DUPLEX_TX;
  spi.master_slave_mode = SPI_MODE_MASTER;
  spi.mclk_freq_division = SPI_MCLK_DIV_16;
  spi.first_bit_transmission = SPI_FIRST_BIT_MSB;
  spi.frame_bit_num = SPI_FRAME_8BIT;
  spi.clock_polarity = SPI_CLOCK_POLARITY_LOW;
  spi.clock_phase = SPI_CLOCK_PHASE_2EDGE;
  spi.cs_mode_selection = SPI_CS_SOFTWARE_MODE;
  spi_init(SPI2, &spi);
  spi_half_duplex_direction_set(SPI2, SPI_HALF_DUPLEX_DIRECTION_TX);
  spi_i2s_dma_transmitter_enable(SPI2, TRUE);
  spi_enable(SPI2, TRUE);

  sl_dma_init(SPI2, DMAMUX_DMAREQ_ID_SPI2_TX);

  // Then SPI2 takes the pin: mux 5 (PA10 is in the high mux register),
  // strong drive, multiplexed push-pull
  GPIOA->muxh = (GPIOA->muxh & ~(0xFu << 8)) | (5u << 8);
  GPIOA->odrvr = (GPIOA->odrvr & ~(3u << 20)) | (1u << 20);
  GPIOA->cfgr = (GPIOA->cfgr & ~(3u << 20)) | (2u << 20);
}

#if SL_CHIP
bool sl_hw_chip_supported(uint8_t mosi, uint8_t sck, uint8_t miso) {
  return mosi == SA_PIN(2, 12) && sck == SA_PIN(2, 10) &&
         (miso == SA_PIN(2, 11) || miso == SA_NONE);
}

// A pin of port C handed to SPI3: mux 6, strong drive, multiplexed push-pull
ROOM_COLD static void sl_chip_mux(uint8_t pin) {
  const uint32_t n = pin % 16u;
  GPIOC->muxh = (GPIOC->muxh & ~(0xFu << ((n - 8) * 4))) |
                (SL_CHIP_MUX << ((n - 8) * 4));
  GPIOC->odrvr = (GPIOC->odrvr & ~(3u << (n * 2))) | (1u << (n * 2));
  GPIOC->cfgr = (GPIOC->cfgr & ~(3u << (n * 2))) | (2u << (n * 2));
}

// Everything left the shift register: the select pin may go high
static void sl_chip_drain(void) {
  for (uint32_t i = 0; i < 100 && (!spi_i2s_flag_get(SPI3, SPI_I2S_TDBE_FLAG) ||
                                   spi_i2s_flag_get(SPI3, SPI_I2S_BF_FLAG));
       i++)
    sa_hw_delay_us(1);
}

ROOM_COLD void sl_hw_chip_start(uint8_t mosi, uint8_t sck, uint8_t miso,
                                uint8_t cs) {
  if (!sl_hw_chip_supported(mosi, sck, miso))
    return;
  crm_periph_clock_enable(CRM_GPIOC_PERIPH_CLOCK, TRUE);
  // Not selected before the clock moves; clock and data low as they rest
  sa_hw_pin_mode(cs, SA_MODE_HIGH);
  sa_hw_pin_mode(sck, SA_MODE_LOW);
  sa_hw_pin_mode(mosi, SA_MODE_LOW);
  sl_inflight = sl_bitbang = false;
  sl_chip_cs = cs;
  sl_chip_sck = sck;
  sl_chip_miso = miso;

  crm_periph_clock_enable(CRM_SPI3_PERIPH_CLOCK, TRUE);
  spi_init_type spi;
  spi_i2s_reset(SPI3);
  spi_default_para_init(&spi);
  spi.transmission_mode = SPI_TRANSMIT_FULL_DUPLEX;
  spi.master_slave_mode = SPI_MODE_MASTER;
  spi.mclk_freq_division = SPI_MCLK_DIV_16;
  spi.first_bit_transmission = SPI_FIRST_BIT_MSB;
  spi.frame_bit_num = SPI_FRAME_8BIT;
  spi.clock_polarity = SPI_CLOCK_POLARITY_LOW;
  spi.clock_phase = SPI_CLOCK_PHASE_1EDGE;
  spi.cs_mode_selection = SPI_CS_SOFTWARE_MODE;
  spi_init(SPI3, &spi);
  spi_i2s_dma_transmitter_enable(SPI3, TRUE);
  spi_enable(SPI3, TRUE);
  sl_dma_init(SPI3, DMAMUX_DMAREQ_ID_SPI3_TX);

  sl_chip_mux(sck);
  sl_chip_mux(mosi);
  if (miso != SA_NONE) {
    // The chip lets its data out float while not selected
    sa_hw_pin_mode(miso, SA_MODE_PULL_DOWN);
    sl_chip_mux(miso);
  }
}

ROOM_COLD uint8_t sl_hw_chip_read(const uint8_t *bytes, uint32_t n) {
  if (sl_chip_cs == SA_NONE || sl_chip_miso == SA_NONE)
    return 0xFF;
  uint8_t v = 0xFF;
  sl_chip_drain();
  // What the frames before left in the receiver (they are never read), and
  // its overrun flag: a read of the data, then of the status
  (void)SPI3->dt;
  (void)SPI3->sts;
  spi_i2s_dma_transmitter_enable(SPI3, FALSE);
  sa_hw_pin_mode(sl_chip_cs, SA_MODE_LOW);
  sa_hw_delay_us(1);
  for (uint32_t i = 0; i <= n; i++) {
    SPI3->dt = i < n ? bytes[i] : 0;
    // A byte is 1.2 us
    for (uint32_t t = 0; t < 20 && !spi_i2s_flag_get(SPI3, SPI_I2S_RDBF_FLAG); t++)
      sa_hw_delay_us(1);
    v = (uint8_t)SPI3->dt;
  }
  sl_chip_drain();
  sa_hw_pin_mode(sl_chip_cs, SA_MODE_HIGH);
  spi_i2s_dma_transmitter_enable(SPI3, TRUE);
  return v;
}
#endif

bool sl_hw_busy(void) {
  if (!sl_inflight || sl_bitbang)
    return false;
  if (DMA1->sts & DMA1_FDT1_FLAG) {
#if SL_CHIP
    if (sl_chip_cs != SA_NONE) {
      // The last two bytes (2.4 us) are still on their way
      sl_chip_drain();
      sa_hw_pin_mode(sl_chip_cs, SA_MODE_HIGH);
    }
#endif
    sl_inflight = false;
    return false;
  }
  return true;
}

// Each byte up to the first 0x00 is one bit (0xF0 = 1): high T1H or T0H
// from the bit's start, low until SL_BB_BIT_NS after it, the next bit's start
// counted from this one's (no drift)
static void sl_bb_send(const uint8_t *bytes, uint32_t n) {
  const uint32_t t0 = SL_BB_CYC(SL_BB_T0H_NS, F_CPU);
  const uint32_t t1 = SL_BB_CYC(SL_BB_T1H_NS, F_CPU);
  const uint32_t tb = SL_BB_CYC(SL_BB_BIT_NS, F_CPU);
  const uint32_t bit = 1u << 10;
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  uint32_t t = DWT->CYCCNT;
  for (uint32_t i = 0; i < n && bytes[i]; i++) {
    const uint32_t high = bytes[i] == 0xF0 ? t1 : t0;
    GPIOA->scr = bit;
    while (DWT->CYCCNT - t < high)
      ;
    GPIOA->clr = bit;
    while (DWT->CYCCNT - t < tb)
      ;
    t += tb;
  }
  GPIOA->clr = bit;
  __set_PRIMASK(primask);
  sa_hw_delay_us(SL_BB_LATCH_US);
}

void sl_hw_send(const uint8_t *bytes, uint32_t n) {
  if (n == 0 || n > 0xFFFF)
    return;
  if (sl_bitbang) {
    sl_bb_send(bytes, n);
    return;
  }
  DMA1_CHANNEL1->ctrl_bit.chen = FALSE;
  DMA1->clr = DMA1_GL1_FLAG | DMA1_FDT1_FLAG | DMA1_HDT1_FLAG | DMA1_DTERR1_FLAG;
#if SL_CHIP
  if (sl_chip_cs != SA_NONE) {
    // High at least a moment between messages, low before the first clock
    sa_hw_pin_mode(sl_chip_cs, SA_MODE_HIGH);
    sa_hw_delay_us(1);
    sa_hw_pin_mode(sl_chip_cs, SA_MODE_LOW);
    sa_hw_delay_us(1);
  }
#endif
  DMA1_CHANNEL1->maddr = (uint32_t)bytes;
  DMA1_CHANNEL1->dtcnt = n;
  sl_inflight = true;
  DMA1_CHANNEL1->ctrl_bit.chen = TRUE;
}

SA_SMALL ROOM_COLD void sl_hw_stop(uint8_t pin) {
  if (sl_bitbang) {
    sl_bitbang = false;
    sa_hw_pin_mode(pin, SA_MODE_PULL_DOWN);
    return;
  }
  // The last bytes leave the shift register (a few us), then all stops
  for (uint32_t i = 0; i < 2000 && sl_hw_busy(); i++)
    sa_hw_delay_us(10);
#if SL_CHIP
  if (sl_chip_cs != SA_NONE) {
    DMA1_CHANNEL1->ctrl_bit.chen = FALSE;
    sl_inflight = false;
    sl_chip_drain();
    // Not selected by its weak pull-up; clock and data rest low
    sa_hw_pin_mode(sl_chip_cs, SA_MODE_PULL_UP);
    sa_hw_pin_mode(sl_chip_sck, SA_MODE_PULL_DOWN);
    sa_hw_pin_mode(pin, SA_MODE_PULL_DOWN);
    if (sl_chip_miso != SA_NONE)
      sa_hw_pin_mode(sl_chip_miso, SA_MODE_FLOAT);
    spi_enable(SPI3, FALSE);
    sl_chip_cs = sl_chip_sck = sl_chip_miso = SA_NONE;
    return;
  }
#endif
  for (uint32_t i = 0; i < 100 && spi_i2s_flag_get(SPI2, SPI_I2S_BF_FLAG); i++)
    sa_hw_delay_us(1);
  DMA1_CHANNEL1->ctrl_bit.chen = FALSE;
  sl_inflight = false;
  sa_hw_pin_mode(pin, SA_MODE_PULL_DOWN);
  spi_enable(SPI2, FALSE);
}

// The light page: right after the settings (FLASH_SIZE), past what the
// maker's updater erases (linker script, build.py _soul.light_page)
extern const uint8_t _sl_page[];
const uint8_t *sl_hw_page(void) { return _sl_page; }
bool sl_hw_page_erase(void) { return flash_erase(sa_page_sector(_sl_page)); }
bool sl_hw_page_write(const void *data, uint32_t len) {
  return sa_write_page(_sl_page, data, len);
}
#endif

uint16_t sa_hw_flash_kb(void) {
  const uint16_t kb = *(const volatile uint16_t *)0x1FFFF7E0;
  return (kb == 0 || kb == 0xFFFF) ? 0 : kb;
}

#endif
