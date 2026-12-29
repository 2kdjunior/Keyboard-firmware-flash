/*
 * Soul CH32V: what the universal key finder and scan (src/soul_at32.c,
 * src/soul_finder.c, src/soul_wiring.c, unchanged) need from the chip, on
 * the WCH CH32V30x: pins, single ADC conversions, the wiring block and
 * SOULWIRE pages, what happens after a commit. See include/soul_at32_hw.h
 * and docs/CH32V.md.
 *
 * The CH32V30x is an STM32F105/107-style part, so the finder's pin and ADC
 * numbering carries over as it is: pin id = port * 16 + pin (A = 0 .. E =
 * 4), ADC1 channels 0..15 on PA0..PA7, PB0, PB1, PC0..PC5 (the AT32F405's
 * map, which soul_at32.c uses).
 *
 * Pins this layer refuses on top of soul_at32.c's rules (they would be AT32
 * pins there): the high-speed USB pair PB6 / PB7 while that port is in use,
 * the debug pins PA13 / PA14, and ports past E. soul_at32.c in turn keeps
 * PB14 / PB15 out of the finder while the high-speed port is in use (the
 * AT32's high-speed pair): on a CH32V those two are plain pins it cannot
 * use then (docs/CH32V.md, "Known limits").
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_UNIVERSAL)

#include "hardware/hardware.h"

#include "ch32v30x.h"
#include "ch32v_board.h"
#include "commands.h"
#include "eeconfig.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"

#define CH32_US (F_CPU / 1000000)

#if SA_HW_TIMED
// Pin mode and level changes so far (soul_at32_hw.h)
static uint32_t sa_pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }
uint32_t sa_hw_cycles(void) { return ch32_cycles(); }
#define PIN_TOUCHED() (sa_pin_epoch++)
#else
#define PIN_TOUCHED() ((void)0)
#endif

static GPIO_TypeDef *ch32_port(uint8_t pin) {
  return pin / 16 < CH32_GPIO_PORTS ? GPIO_PORT(pin / 16) : NULL;
}

// Pins never touched whatever the program asks
static bool ch32_pin_reserved(uint8_t pin) {
  if (pin / 16 >= CH32_GPIO_PORTS)
    return true;
  if (pin == SA_PIN(0, 13) || pin == SA_PIN(0, 14)) // SWDIO / SWCLK (SDI)
    return true;
  if (board_usb_rhport() == 1 && (pin == SA_PIN(1, 6) || pin == SA_PIN(1, 7)))
    return true; // USBHS D- / D+
  if (board_usb_rhport() == 0 && (pin == SA_PIN(0, 11) || pin == SA_PIN(0, 12)))
    return true; // USBFS D- / D+
  return false;
}

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  if (ch32_pin_reserved(pin))
    return;
  PIN_TOUCHED();
  GPIO_TypeDef *gpio = ch32_port(pin);
  // Every port clocked on first use (A..E, bits 2..6)
  static bool ch32_ports_on;
  if (!ch32_ports_on) {
    RCC->APB2PCENR |= 0x1Fu << 2;
    ch32_ports_on = true;
  }
  const uint32_t n = pin % 16;
  const uint32_t bit = 1u << n;
  // The output / pull level first, so an output never starts at the wrong
  // level (ODR also picks the pull direction in input-pull mode)
  if (mode == SA_MODE_HIGH || mode == SA_MODE_PULL_UP)
    gpio->BSHR = bit;
  else if (mode == SA_MODE_LOW || mode == SA_MODE_PULL_DOWN)
    gpio->BCR = bit;
  uint32_t cfg; // CNF[1:0] MODE[1:0]
  switch (mode) {
  case SA_MODE_PULL_UP:
  case SA_MODE_PULL_DOWN:
    cfg = 0x8; // input with pull
    break;
  case SA_MODE_ANALOG:
    cfg = 0x0;
    break;
  case SA_MODE_LOW:
  case SA_MODE_HIGH:
    cfg = 0x1; // push-pull output, 10 MHz
    break;
  default:
    cfg = 0x4; // floating input
    break;
  }
  volatile uint32_t *reg = n < 8 ? &gpio->CFGLR : &gpio->CFGHR;
  const uint32_t sh = (n % 8) * 4;
  *reg = (*reg & ~(0xFu << sh)) | (cfg << sh);
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  GPIO_TypeDef *gpio = ch32_port(pin);
  if (!gpio || ch32_pin_reserved(pin))
    return;
  PIN_TOUCHED();
  if (level)
    gpio->BSHR = 1u << (pin % 16);
  else
    gpio->BCR = 1u << (pin % 16);
}

bool sa_hw_pin_read(uint8_t pin) {
  GPIO_TypeDef *gpio = ch32_port(pin);
  return gpio && !ch32_pin_reserved(pin) && ((gpio->INDR >> (pin % 16)) & 1);
}

static void ch32_spin_cycles(uint32_t cycles) {
  const uint32_t start = ch32_cycles();
  while (ch32_cycles() - start < cycles)
    ;
}

bool sa_hw_drive_test(uint8_t pin, bool level) {
  if (ch32_pin_reserved(pin))
    return false;
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t irq = ch32_irq_save();
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  ch32_spin_cycles(CH32_US);
  const bool got = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  ch32_irq_restore(irq);
  return got == level;
}

// As the AT32 version (soul_at32_hw.c): up to 4 pins driven together for
// at most ~settle_us + the samples, interrupts off, floated again
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  for (uint8_t i = 0; i < npins; i++)
    if (ch32_pin_reserved(pins[i]))
      return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t irq = ch32_irq_save();
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  ch32_spin_cycles(CH32_US);
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    ch32_spin_cycles(settle_us * CH32_US);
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
  ch32_irq_restore(irq);
  return ok;
}

void sa_hw_delay_us(uint32_t us) { ch32_spin_cycles(us * CH32_US); }

//--------------------------------------------------------------------+
// ADC1: one software-started conversion at a time
//--------------------------------------------------------------------+

static bool ch32_adc_ready;

ROOM_COLD static void ch32_adc_init(void) {
  RCC->APB2PCENR |= RCC_APB2_ADC1;
  RCC->APB2PRSTR |= RCC_APB2_ADC1;
  RCC->APB2PRSTR &= ~RCC_APB2_ADC1;
  ADC1->CTLR1 = 0;
  ADC1->CTLR2 = ADC_CTLR2_EXTSEL_SW | ADC_CTLR2_EXTTRIG;
  ADC1->RSQR1 = 0; // one conversion
  ADC1->CTLR2 |= ADC_CTLR2_ADON;
  ch32_spin_cycles(10 * CH32_US);
  ADC1->CTLR2 |= ADC_CTLR2_RSTCAL;
  for (uint32_t g = 100000; (ADC1->CTLR2 & ADC_CTLR2_RSTCAL) && g; g--)
    ;
  ADC1->CTLR2 |= ADC_CTLR2_CAL;
  for (uint32_t g = 100000; (ADC1->CTLR2 & ADC_CTLR2_CAL) && g; g--)
    ;
  ch32_adc_ready = true;
}

uint16_t sa_hw_adc(uint8_t channel) {
  if (channel > 15)
    return 0;
  if (!ch32_adc_ready)
    ch32_adc_init();
  volatile uint32_t *smp = channel < 10 ? &ADC1->SAMPTR2 : &ADC1->SAMPTR1;
  const uint32_t sh = (channel % 10) * 3;
  *smp = (*smp & ~(7u << sh)) | ((uint32_t)ADC_NUM_SAMPLE_CYCLES << sh);
  ADC1->RSQR3 = channel;
  ADC1->STATR = 0;
  ADC1->CTLR2 |= ADC_CTLR2_SWSTART;
  uint32_t guard = 100000;
  while (!(ADC1->STATR & ADC_STATR_EOC) && --guard)
    ;
  return (uint16_t)(ADC1->RDATAR & 0xFFF);
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (soul_chain_port.h, src/soul_at32.c "The chain")
//
// TIM3 runs once from the select change to its overflow, which starts a
// sequence on ADC1 and ADC2 together (dual mode, regular sequences at the
// same time: every other input each, so a column takes half the time); DMA1
// channel 1 takes both results as one word, and its "all in" interrupt puts
// the next address out. The readings are compared with ADC1's own one by one
// before the chain is trusted (sa_chain_start). When that fails with two ADCs
// (another chip of the family, two that disagree) the next try uses ADC1
// alone.
//--------------------------------------------------------------------+

#include "soul_chain_port.h"

#define CH_DMA DMA1->CH[0]
#define CH_DMA_FLAGS 0xFu
#define CH_DMA_ALL_IN (1u << 1)
// All-in interrupt, memory counts up, word to word, highest priority
#define CH_DMA_CFGR                                                            \
  ((1u << 1) | (1u << 7) | (2u << 8) | (2u << 10) | (3u << 12))
// A dual chain that ends this soon after its start is not tried again
#define CH_DUAL_TRIAL_US 60000u

static bool ch_dual, ch_dual_bad;
static uint32_t ch_started;
// Two sequences' readings (ADC1's and ADC2's in turn): the one being filled and
// the one before, and whose they are (sa_visit_t.two)
static uint16_t ch_buf[2][32] __attribute__((aligned(4)));
static uint8_t ch_two[2];
static uint8_t ch_fill;

volatile uint32_t *sa_hw_chain_port(uint8_t pin) {
  return &ch32_port(pin)->BSHR;
}
// Row power switches: which way the pull goes is the output register here,
// so the set / clear word does that too. (The lock register only marks such
// writes until sa_port_setup has translated them)
volatile uint32_t *sa_hw_chain_pull(uint8_t pin) {
  return &ch32_port(pin)->LCKR;
}

static uint32_t sa_port_now(void) { return SysTick->CNTL; }

static void sa_port_irq_hold(void) {
  NVIC_DisableIRQ(DMA1_Channel1_IRQn);
  __asm volatile("fence" ::: "memory"); // (off before anything else happens)
}
static void sa_port_irq_go(void) { NVIC_EnableIRQ(DMA1_Channel1_IRQn); }

static bool sa_port_in(void) {
  const uint32_t f = DMA1->INTFR;
  DMA1->INTFCR = CH_DMA_FLAGS;
  return f & CH_DMA_ALL_IN;
}

static void sa_port_take(uint16_t *to, uint32_t n, bool sent) {
  const uint32_t which = sent ? ch_fill ^ 1u : ch_fill;
  const uint16_t *from = ch_buf[which];
  uint32_t two = ch_two[which];
  if (!ch_dual) {
    for (uint32_t i = 0; i < n; i++)
      to[i] = from[2 * i] & 0xFFFu;
    return;
  }
  if (!two) {
    for (uint32_t i = 0; i < n; i++)
      to[i] = from[i] & 0xFFFu;
    return;
  }
  // Live: each key's readings one after the other, on the ADC of its own
  const uint16_t *half[2] = {from, from + 1};
  for (const uint16_t *const end = to + n; to != end; two >>= 1) {
    const uint16_t *f = half[two & 1u];
    for (uint32_t i = 0; i < SA_LIVE_READS; i++, f += 2)
      *to++ = *f & 0xFFFu;
    half[two & 1u] = f;
  }
}

// The sequence registers of a visit (include/soul_chain_port.h): reg[0..2] ADC1's
// RSQR3, 2, 1, reg[3..4] ADC2's RSQR3, 2 (its RSQR1 only has the length).
// Two ADCs, a visit of the scan: places 0, 2, 4 .. on ADC1, 1, 3, 5 .. on ADC2.
// A live one: every key on the ADC that reads it in the scan (the two may differ
// by a few counts), and never both on the same input. The same length on both:
// one that has less to do reads any other input meanwhile.
void sa_hw_chain_pack(sa_visit_t *v, const sa_visit_t *own) {
  v->two = 0;
  if (!ch_dual) {
    v->reg[0] = v->osq3;
    v->reg[1] = v->osq2;
    v->reg[2] = v->osq1;
    return;
  }
  uint8_t list[2][16];
  uint32_t len[2] = {0, 0};
  for (uint32_t i = 0; i < v->n; i++) {
    const uint32_t c = sa_visit_ch(v, i);
    uint32_t p = i;
    if (own) {
      p = 0;
      while (p + 1u < own->n && sa_visit_ch(own, p) != c)
        p++;
      v->two |= (uint8_t)(0x80u | (p & 1u) << i / SA_LIVE_READS);
    }
    list[p & 1u][len[p & 1u]++] = (uint8_t)c;
  }
  const uint32_t n = len[0] > len[1] ? len[0] : len[1];
  memset(v->reg, 0, sizeof(v->reg));
  for (uint32_t i = 0; i < n; i++) {
    const uint32_t w = i >= 6, sh = 5 * (i - 6 * w);
    const uint32_t one = i < len[0] ? list[0][i] : list[1][i] ^ 1u;
    const uint32_t two = i < len[1] ? list[1][i] : one ^ 1u;
    v->reg[w] |= one << sh;
    v->reg[3u + w] |= two << sh;
  }
  v->reg[2] = (n - 1u) << 20;
}

static void sa_port_send(const sa_visit_t *v, uint16_t *to,
                                uint32_t settle, uint32_t at) {
  (void)to;
  ch_fill ^= 1u;
  ch_two[ch_fill] = v->two;
  CH_DMA.CFGR = CH_DMA_CFGR;
  ADC1->RSQR3 = v->reg[0];
  ADC1->RSQR2 = v->reg[1];
  ADC1->RSQR1 = v->reg[2];
  if (ch_dual) {
    ADC2->RSQR3 = v->reg[3];
    ADC2->RSQR2 = v->reg[4];
    ADC2->RSQR1 = v->reg[2];
  }
  CH_DMA.CNTR = (v->reg[2] >> 20) + 1u;
  CH_DMA.MADDR = (uint32_t)ch_buf[ch_fill];
  CH_DMA.CFGR = CH_DMA_CFGR | 1u;
  // The timer starts at what has gone by already (its clock is the core's:
  // APB1 at half, doubled for timers)
  const uint32_t sh = sa_ch->tshift, all = settle >> sh;
  TIM3->CTLR1 = 0;
  TIM3->ATRLR = all - 1u;
  const uint32_t gone = (sa_port_now() - at) >> sh;
  TIM3->CNT = gone < all - 2u ? gone : all - 2u;
  TIM3->CTLR1 = (1u << 3) | 1u; // once, on
}

static void sa_port_off(void) {
  if (ch_dual && ch32_cycles() - ch_started < CH_DUAL_TRIAL_US * CH32_US)
    ch_dual_bad = true;
  TIM3->CTLR1 = 0;
  CH_DMA.CFGR = 0;
  // (sa_hw_adc sets ADC1 up afresh; ADC2 is only used here)
  ADC2->CTLR2 = 0;
  ch32_adc_ready = false;
}

ROOM_COLD static void ch32_adc2_init(void) {
  RCC->APB2PCENR |= RCC_APB2_ADC1 << 1;
  RCC->APB2PRSTR |= RCC_APB2_ADC1 << 1;
  RCC->APB2PRSTR &= ~(RCC_APB2_ADC1 << 1);
  // It starts with ADC1; on its own only on a software start
  ADC2->CTLR1 = ADC_CTLR1_SCAN;
  ADC2->CTLR2 = ADC_CTLR2_EXTSEL_SW | ADC_CTLR2_EXTTRIG;
  ADC2->CTLR2 |= ADC_CTLR2_ADON;
  ch32_spin_cycles(10 * CH32_US);
  ADC2->CTLR2 |= ADC_CTLR2_RSTCAL;
  for (uint32_t g = 100000; (ADC2->CTLR2 & ADC_CTLR2_RSTCAL) && g; g--)
    ;
  ADC2->CTLR2 |= ADC_CTLR2_CAL;
  for (uint32_t g = 100000; (ADC2->CTLR2 & ADC_CTLR2_CAL) && g; g--)
    ;
}

ROOM_COLD static bool sa_port_setup(sa_chain_t *h) {
  ch32_adc_init();
  ch_dual = !ch_dual_bad;
  // The sample times soul_at32.c asks for are cycles of the AT32F405's 27 MHz
  // ADC clock. Here it is 12 MHz: 13.5 cycles (1.1 us; the plain scan takes
  // 0.6), and 28.5 (2.4 us) for keys behind row power switches
  const uint32_t spt = h->spt >= SA_SPT_71_5 ? SA_SPT_28_5 : SA_SPT_13_5;
  ADC1->SAMPTR2 = spt * 0x09249249u; // channels 0..9
  ADC1->SAMPTR1 = spt * 0x00249249u; // 10..17
  if (ch_dual) {
    ch32_adc2_init();
    ADC2->SAMPTR2 = ADC1->SAMPTR2;
    ADC2->SAMPTR1 = ADC1->SAMPTR1;
  }
  // Pull writes (sa_hw_chain_pull) into set / clear words
  const uint32_t nops = sa_chain_ops(h);
  for (uint32_t i = 0; i < nops; i++) {
    sa_op_t *const o = &h->op[i];
    if (!o->clr)
      continue;
    uint32_t w = 0;
    for (uint32_t b = 0; b < 16; b++)
      if (o->clr >> (2 * b) & 3u)
        w |= 1u << ((o->set >> (2 * b) & 3u) == 1u ? b : b + 16);
    o->reg = (volatile uint32_t *)((uint32_t)o->reg -
                                   offsetof(GPIO_TypeDef, LCKR) +
                                   offsetof(GPIO_TypeDef, BSHR));
    o->set = w;
    o->clr = 0;
  }
  for (uint32_t i = 0; i < h->visits; i++)
    sa_hw_chain_pack(&h->visit[i], NULL);
  RCC->AHBPCENR |= RCC_AHB_DMA1;
  RCC->APB1PCENR |= RCC_APB1_TIM3;
  CH_DMA.CFGR = 0;
  CH_DMA.PADDR = (uint32_t)&ADC1->RDATAR;
  DMA1->INTFCR = CH_DMA_FLAGS;
  TIM3->CTLR1 = 0;
  TIM3->DMAINTENR = 0;
  // (The divider is taken over at an update: one by software, before the ADC
  // listens to it)
  TIM3->PSC = (1u << h->tshift) - 1u;
  TIM3->SWEVGR = 1u;
  TIM3->INTFR = 0;
  TIM3->CTLR2 = 2u << 4; // TRGO = update
  ADC1->CTLR1 = ADC_CTLR1_SCAN | (ch_dual ? ADC_CTLR1_DUAL_REGULAR : 0);
  // (ADON alone would start a conversion when it is on already and nothing
  // else in the register changes: other bits do)
  ADC1->CTLR2 = ADC_CTLR2_ADON | ADC_CTLR2_DMA | ADC_CTLR2_EXTSEL_TIM3 |
                ADC_CTLR2_EXTTRIG;
  // Before USB, whose interrupt runs for several microseconds
  NVIC_SetPriority(DMA1_Channel1_IRQn, 0x00);
  NVIC_SetPriority(USBFS_IRQn, 0x80);
  NVIC_SetPriority(USBHS_IRQn, 0x80);
  ch_started = ch32_cycles();
  return true;
}

__attribute__((interrupt)) void DMA1_Channel1_IRQHandler(void) {
  sa_chain_isr();
}
#endif

//--------------------------------------------------------------------+
// The wiring block page and the SOULWIRE page (4 KB flash pages each)
//--------------------------------------------------------------------+

extern const uint8_t _sa_page[];
extern const uint8_t _sw_page[];

// Erased flash reads 0xE339 a half-word here, where soul_at32.c expects an
// erased page to read 0xFF. A page that is wholly erased is shown to it as
// this all-0xFF copy instead (both blocks fit in it).
static const uint8_t ch32_blank[1024] = {[0 ... 1023] = 0xFF};
_Static_assert(sizeof(sa_block_t) <= sizeof(ch32_blank), "blank copy");
_Static_assert(sizeof(sw_wiring_t) <= sizeof(ch32_blank), "blank copy");

// -1 not looked at yet, 0 written, 1 erased
static int8_t ch32_page_state[2] = {-1, -1};

ROOM_COLD static bool ch32_page_erased(const uint8_t *page, uint8_t which) {
  if (ch32_page_state[which] < 0) {
    const volatile uint16_t *h = (const volatile uint16_t *)page;
    bool erased = true;
    for (uint32_t i = 0; i < CH32_FLASH_PAGE / 2 && erased; i++)
      erased = h[i] == 0xE339;
    ch32_page_state[which] = erased;
  }
  return ch32_page_state[which] == 1;
}

ROOM_COLD const sa_block_t *sa_hw_page(void) {
  return (const sa_block_t *)(ch32_page_erased(_sa_page, 0) ? ch32_blank
                                                             : _sa_page);
}

ROOM_COLD const uint8_t *sa_hw_wire_page(void) {
  return ch32_page_erased(_sw_page, 1) ? ch32_blank : _sw_page;
}

static uint32_t ch32_page_sector(const uint8_t *page) {
  return ((uint32_t)page - FLASH_BASE) / FLASH_SECTOR_SIZE;
}

ROOM_COLD static bool ch32_erase_page(const uint8_t *page, uint8_t which) {
  ch32_page_state[which] = -1;
  return flash_erase(ch32_page_sector(page));
}

ROOM_COLD static bool ch32_write_page(const uint8_t *page, uint8_t which,
                                      const void *data, uint32_t len) {
  if (len > CH32_FLASH_PAGE)
    return false;
  bool ok = ch32_erase_page(page, which);
  const uint32_t at = (uint32_t)page - FLASH_BASE;
  const uint32_t whole = len / 4;
  if (ok && whole)
    ok = flash_write(at, data, whole);
  if (ok && (len & 3)) {
    uint32_t tail = 0xFFFFFFFFu;
    memcpy(&tail, (const uint8_t *)data + whole * 4, len & 3);
    ok = flash_write(at + whole * 4, &tail, 1);
  }
  ch32_page_state[which] = -1;
  return ok;
}

ROOM_COLD bool sa_hw_page_erase(void) {
  return ch32_erase_page(_sa_page, 0);
}

ROOM_COLD bool sa_hw_page_write(const void *data, uint32_t len) {
  return ch32_write_page(_sa_page, 0, data, len);
}

ROOM_COLD bool sa_hw_wire_erase(void) {
  return ch32_erase_page(_sw_page, 1);
}

ROOM_COLD bool sa_hw_wire_write(const void *data, uint32_t len) {
  return ch32_write_page(_sw_page, 1, data, len);
}

// The 32 kHz crystal (battery domain: a stock firmware's may still run)
bool sa_hw_lext(void) { return (RCC->BDCTLR & RCC_LSEON) != 0; }

// The universal finder takes a few seconds: keep USB answering and the
// watchdog fed, about every millisecond
void sa_hw_finder_poll(void) {
  static uint32_t last;
  const uint32_t now = ch32_cycles();
  if (now - last < F_CPU / 1000)
    return;
  last = now;
  board_task();
  tud_task();
  command_task();
}

ROOM_COLD void sa_hw_after_commit(const sa_block_t *b) {
  // As the AT32 version: every setting back to defaults, the travel the
  // finder measured as the calibration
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
}

// SOUL_VENDOR_* of this build: 0 = installed at the bottom of flash
uint8_t sa_hw_vendor(void) { return 0; }

ROOM_COLD void sa_hw_leave(uint8_t mode) {
  // 1: forget the wiring first (going back to stock: the PC flasher then
  // writes the stock file through WCH's ISP loader, BOOT0 at plug-in)
  if (mode == 1)
    sa_hw_page_erase();
  board_enter_bootloader();
}

ROOM_COLD uint16_t sa_hw_flash_kb(void) {
  const uint16_t kb = *(const volatile uint16_t *)CH32_ESIG_FLACAP;
  return (kb == 0 || kb == 0xFFFF) ? 0 : kb;
}

#endif
