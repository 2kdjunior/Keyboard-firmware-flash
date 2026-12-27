/*
 * What the universal key finder (src/soul_at32.c, built unchanged,
 * include/soul_at32_hw.h) needs from a GD32F303. Its pin numbers and ADC
 * channels are the AT32F405's, which are this chip's too: PA0..PA7, PB0, PB1,
 * PC0..PC5 = channels 0..15 of ADC0. There is no port F.
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include "hardware/hardware.h"

#include "any_chip.h"
#include "soul_any_pages.h"
#include "commands.h"
#include "eeconfig.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"

bool gd_usb_pull_pin(uint8_t pin); // board.c: this pin holds USB up

#if SA_HW_TIMED
// Pin mode and level changes so far (soul_at32_hw.h)
static uint32_t sa_pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }
uint32_t sa_hw_cycles(void) { return DWT->CYCCNT; }
#define PIN_TOUCHED() (sa_pin_epoch++)
#else
#define PIN_TOUCHED() ((void)0)
#endif

// Port of a pin id, 0: not on this chip, or not ours to touch
static uint32_t gd_port(uint8_t pin) {
  if (pin >= 4 * 16 || gd_usb_pull_pin(pin))
    return 0;
  return GPIOA + 0x400u * (pin / 16);
}

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  const uint32_t g = gd_port(pin);
  if (!g)
    return;
  PIN_TOUCHED();
  const uint32_t n = pin % 16;
  // Level first, so an output never starts at the wrong level; for an input
  // with a pull the same bit says which way
  if (mode == SA_MODE_HIGH || mode == SA_MODE_PULL_UP)
    GPIO_BOP(g) = 1u << n;
  else if (mode == SA_MODE_LOW || mode == SA_MODE_PULL_DOWN)
    GPIO_BC(g) = 1u << n;
  const uint32_t bits = mode == SA_MODE_ANALOG                                  ? 0u
                        : mode == SA_MODE_LOW || mode == SA_MODE_HIGH           ? 3u // push-pull
                        : mode == SA_MODE_PULL_UP || mode == SA_MODE_PULL_DOWN ? 8u
                                                                                : 4u;
  volatile uint32_t *const c = n < 8 ? &GPIO_CTL0(g) : &GPIO_CTL1(g);
  *c = (*c & ~(15u << (n % 8 * 4))) | (bits << (n % 8 * 4));
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  const uint32_t g = gd_port(pin);
  PIN_TOUCHED();
  if (g)
    GPIO_BOP(g) = 1u << (pin % 16 + (level ? 0 : 16));
}

bool sa_hw_pin_read(uint8_t pin) {
  const uint32_t g = gd_port(pin);
  return g && ((GPIO_ISTAT(g) >> (pin % 16)) & 1u);
}

#define any_pin_ok(pin) (gd_port(pin) != 0)
#define ANY_WIRE_ON_PAGES 1
#include "soul_any_sa.h"

// ADC0 at 120 / 4 = 30 MHz, 12 bits, 28.5 cycles of sampling: 1.4 us a reading
static bool gd_adc_on;

uint16_t sa_hw_adc(uint8_t channel) {
  if (!gd_adc_on) {
    RCU_APB2EN |= RCU_APB2EN_ADC0EN;
    (void)RCU_APB2EN;
    RCU_CFG0 = (RCU_CFG0 & ~(RCU_CFG0_ADCPSC | RCU_CFG0_ADCPSC_2)) | (1u << 14); // / 4
    ADC_CTL0(ADC0) = 0;
    ADC_SAMPT0(ADC0) = 0x00DB6DB6u & 0x00FFFFFFu; // 3 = 28.5 cycles
    ADC_SAMPT1(ADC0) = 0x1B6DB6DBu;
    ADC_RSQ0(ADC0) = 0;
    ADC_CTL1(ADC0) = ADC_CTL1_ADCON;
    any_spin(10);
    ADC_CTL1(ADC0) |= ADC_CTL1_RSTCLB;
    for (uint32_t i = 0; (ADC_CTL1(ADC0) & ADC_CTL1_RSTCLB) && i < 100000; i++)
      ;
    ADC_CTL1(ADC0) |= ADC_CTL1_CLB;
    for (uint32_t i = 0; (ADC_CTL1(ADC0) & ADC_CTL1_CLB) && i < 100000; i++)
      ;
    gd_adc_on = true;
  }
  if (channel >= 16)
    return 0;
  ADC_RSQ2(ADC0) = channel;
  ADC_STAT(ADC0) = 0;
  // Started by software (ETSRC 7)
  ADC_CTL1(ADC0) = ADC_CTL1_ADCON | ADC_CTL1_ETERC | (7u << 17) | ADC_CTL1_SWRCST;
  uint32_t guard = 100000;
  while (!(ADC_STAT(ADC0) & ADC_STAT_EOC) && --guard)
    ;
  return (uint16_t)ADC_RDATA(ADC0);
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (soul_chain_dma.h, src/soul_at32.c "The chain"): ADC0's regular
// sequence, DMA0 channel 0. The sequence registers and BOP are what sa_visit_t
// and sa_op_t hold; which way a pull goes is the output register's bit here.
//--------------------------------------------------------------------+

#define SD_IRQ DMA0_Channel0_IRQn
#include "soul_chain_dma.h"

#define GD_DMA_FLAGS 0xFu // channel 0's
// All-in interrupt, memory counts up, halfwords, highest priority
#define GD_DMA_CTL                                                             \
  (DMA_CHXCTL_FTFIE | DMA_CHXCTL_MNAGA | (1u << 8) | (1u << 10) | (3u << 12))
// On, started by software
#define GD_ADC_CTL1 (ADC_CTL1_ADCON | ADC_CTL1_ETERC | (7u << 17))

volatile uint32_t *sa_hw_chain_port(uint8_t pin) {
  const uint32_t g = gd_port(pin);
  return g ? &GPIO_BOP(g) : NULL;
}
// (The lock register only marks such writes until sa_port_setup has translated
// them)
volatile uint32_t *sa_hw_chain_pull(uint8_t pin) {
  const uint32_t g = gd_port(pin);
  return g ? &GPIO_LOCK(g) : NULL;
}

static void sd_load(const sa_visit_t *v, uint16_t *to) {
  DMA_CH0CTL(DMA0) = GD_DMA_CTL;
  DMA_INTC(DMA0) = GD_DMA_FLAGS;
  ADC_RSQ2(ADC0) = v->osq3;
  ADC_RSQ1(ADC0) = v->osq2;
  ADC_RSQ0(ADC0) = v->osq1;
  DMA_CH0CNT(DMA0) = v->n;
  DMA_CH0MADDR(DMA0) = (uint32_t)to;
  DMA_CH0CTL(DMA0) = GD_DMA_CTL | DMA_CHXCTL_CHEN;
}

static void sd_go(void) {
  ADC_CTL1(ADC0) = GD_ADC_CTL1 | ADC_CTL1_DMA | ADC_CTL1_SWRCST;
}

static bool sd_in(void) {
  if (!(DMA_INTF(DMA0) & DMA_INTF_FTFIF))
    return false;
  DMA_INTC(DMA0) = GD_DMA_FLAGS;
  return true;
}

static void sa_port_off(void) {
  sa_tick_off();
  DMA_CH0CTL(DMA0) = 0;
  // (Off, so that a conversion under way ends; the next sa_hw_adc sets it up)
  ADC_CTL1(ADC0) = 0;
  gd_adc_on = false;
}

static bool sa_port_setup(sa_chain_t *h) {
  const uint32_t nops = sa_chain_ops(h);
  for (uint32_t i = 0; i < nops; i++) {
    sa_op_t *const o = &h->op[i];
    if (!o->reg) // (not a pin of this chip, or the one that holds USB up)
      return false;
    if (!o->clr)
      continue;
    // A pull write into a set / clear word
    uint32_t w = 0;
    for (uint32_t b = 0; b < 16; b++)
      if (o->clr >> (2 * b) & 3u)
        w |= 1u << ((o->set >> (2 * b) & 3u) == 1u ? b : b + 16);
    o->reg = &GPIO_BOP((uint32_t)o->reg & ~0x3FFu);
    o->set = w;
    o->clr = 0;
  }
  (void)sa_hw_adc(0);
  // 28.5 cycles at 30 MHz, 1 us, as in the plain scan; 71.5 for keys behind row
  // power switches
  const uint32_t spt = h->spt >= SA_SPT_71_5 ? 6u : 3u;
  ADC_SAMPT0(ADC0) = spt * 0x00249249u;
  ADC_SAMPT1(ADC0) = spt * 0x09249249u;
  ADC_CTL0(ADC0) = ADC_CTL0_SM;
  RCU_AHBEN |= RCU_AHBEN_DMA0EN;
  (void)RCU_AHBEN;
  DMA_CH0CTL(DMA0) = 0;
  DMA_CH0PADDR(DMA0) = (uint32_t)&ADC_RDATA(ADC0);
  // Before USB, whose interrupt runs for longer
  NVIC_SetPriority(SysTick_IRQn, 0);
  NVIC_SetPriority(SD_IRQ, 0);
  NVIC_SetPriority(USBD_HP_CAN0_TX_IRQn, 8);
  NVIC_SetPriority(USBD_LP_CAN0_RX0_IRQn, 8);
  NVIC_SetPriority(USBD_WKUP_IRQn, 8);
  return true;
}

void DMA0_Channel0_IRQHandler(void) { sa_chain_isr(); }
#endif

bool sa_hw_lext(void) { return (RCU_BDCTL & RCU_BDCTL_LXTALEN) != 0; }
