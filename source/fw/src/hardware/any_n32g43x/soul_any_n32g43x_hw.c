/*
 * What the universal key finder (src/soul_at32.c, built unchanged,
 * include/soul_at32_hw.h) needs from a Nations N32G43x. Ports A..D are the
 * AT32F405's; AT32 ADC channel n is N32G43x channel n + 1 (PA0 = 1 ..
 * PC5 = 16). There is no port F. The ADC steps are those of
 * src/hardware/n32g43x/soul_n32g_hw.c.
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
#include "commands.h"
#include "eeconfig.h"
#include "soul.h"
#include "soul_any_pages.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"

#if SA_HW_TIMED
// Pin mode and level changes so far (soul_at32_hw.h)
static uint32_t sa_pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }
uint32_t sa_hw_cycles(void) { return DWT->CYCCNT; }
#define PIN_TOUCHED() (sa_pin_epoch++)
#else
#define PIN_TOUCHED() ((void)0)
#endif

static GPIO_Module *n32_port(uint8_t pin) {
  return pin < 4 * 16 ? (GPIO_Module *)(GPIOA_BASE + 0x400u * (pin / 16)) : 0;
}

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  GPIO_Module *const g = n32_port(pin);
  if (!g)
    return;
  PIN_TOUCHED();
  const uint32_t n = pin % 16;
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    g->PBSC = 1u << n;
  else if (mode == SA_MODE_LOW)
    g->PBC = 1u << n;
  const uint32_t io = mode == SA_MODE_ANALOG                         ? 3u
                      : mode == SA_MODE_LOW || mode == SA_MODE_HIGH ? 1u
                                                                     : 0;
  const uint32_t pull = mode == SA_MODE_PULL_UP ? 1u : mode == SA_MODE_PULL_DOWN ? 2u : 0;
  g->POTYPE &= ~(1u << n);
  g->PUPD = (g->PUPD & ~(3u << (n * 2))) | (pull << (n * 2));
  g->PMODE = (g->PMODE & ~(3u << (n * 2))) | (io << (n * 2));
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  GPIO_Module *const g = n32_port(pin);
  PIN_TOUCHED();
  if (g && level)
    g->PBSC = 1u << (pin % 16);
  else if (g)
    g->PBC = 1u << (pin % 16);
}

bool sa_hw_pin_read(uint8_t pin) {
  GPIO_Module *const g = n32_port(pin);
  return g && (g->PID >> (pin % 16) & 1u);
}

#define any_pin_ok(pin) (n32_port(pin) != 0)
#define ANY_WIRE_ON_PAGES 1
#include "soul_any_sa.h"

// ADC clock 96 / 8 = 12 MHz; its 1 MHz timing clock from the 16 MHz
// oscillator, which always runs here
#define N32G_ADC_LDO (*(volatile uint32_t *)(ADC_BASE + 0x60u)) // SDK ADC_LDO_CTR
#define N32G_ADC_ON 0x1u
#define N32G_ADC_CAL 0x4u
#define N32G_ADC_SWSTART 0x00500000u // software trigger, external trigger on
#define N32G_ADC_TRIG_NONE 0x000E0000u
#define N32G_ADC_RDY 0x20u     // CTRL3
#define N32G_ADC_ENDCA 0x20u   // STS: any channel done
#define N32G_ADC_STR 0x10u     // STS: started
#define N32G_ADC_SAMPLE 3u     // 28.5 cycles (the sensors' source resistance)

static bool n32g_adc_ready;

static void n32g_adc_init(void) {
  RCC->AHBPCLKEN |= RCC_AHBPCLKEN_ADCEN;
  __DSB();
  uint32_t cfg2 = RCC->CFG2;
  cfg2 &= ~(0x1F0u | 0xFu | 0x20000u | 0x1F000u); // ADC PLL clock off, prescalers
  cfg2 |= 4u;                                       // HCLK / 8
  cfg2 |= 0xF000u; // HSI / 16
  RCC->CFG2 = cfg2;
  ADC->CTRL3 &= ~(1u << 4); // clock from AHB
  N32G_ADC_LDO |= 0x28u;
  ADC->CTRL1 &= 0xFFF0FEFFu;                                        // one channel
  ADC->CTRL2 = (ADC->CTRL2 & 0xFFF1F7FDu) | N32G_ADC_TRIG_NONE;     // right aligned, single
  ADC->RSEQ1 &= ~(0xFu << 20);                                      // one conversion
  ADC->CTRL2 |= N32G_ADC_ON;
  sa_hw_delay_us(20);
  for (uint32_t i = 0; !(ADC->CTRL3 & N32G_ADC_RDY) && i < 100000u; i++)
    ;
  ADC->CTRL2 |= N32G_ADC_CAL;
  for (uint32_t i = 0; (ADC->CTRL2 & N32G_ADC_CAL) && i < 100000u; i++)
    ;
  n32g_adc_ready = true;
}

uint16_t sa_hw_adc(uint8_t channel) {
  if (!n32g_adc_ready)
    n32g_adc_init();
  const uint32_t ch = (channel & 15u) + 1u; // AT32 channel n = N32G43x channel n + 1
  if (ch > 9)
    ADC->SAMPT1 = (ADC->SAMPT1 & ~(7u << (3 * (ch - 10)))) | (N32G_ADC_SAMPLE << (3 * (ch - 10)));
  else
    ADC->SAMPT2 = (ADC->SAMPT2 & ~(7u << (3 * ch))) | (N32G_ADC_SAMPLE << (3 * ch));
  ADC->RSEQ3 = (ADC->RSEQ3 & ~0x1Fu) | ch;
  ADC->STS = 0;
  ADC->CTRL2 |= N32G_ADC_SWSTART;
  for (uint32_t i = 0; !(ADC->STS & N32G_ADC_ENDCA) && i < 100000u; i++)
    ;
  ADC->STS = ~(uint32_t)(N32G_ADC_ENDCA | N32G_ADC_STR) & 0x7Fu;
  return (uint16_t)(ADC->DAT & 0xFFFu);
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (soul_chain_dma.h, src/soul_at32.c "The chain"): the ADC's
// regular sequence, DMA channel 1
//--------------------------------------------------------------------+

#define SD_IRQ DMA_Channel1_IRQn
#include "soul_chain_dma.h"

#define N32G_DMA_FLAGS 0xFu // channel 1's
// All-in interrupt, memory counts up, halfwords, highest priority
#define N32G_DMA_CFG                                                           \
  (DMA_CHCFG1_TXCIE | DMA_CHCFG1_MINC | DMA_CHCFG1_PSIZE_0 |                   \
   DMA_CHCFG1_MSIZE_0 | DMA_CHCFG1_PRIOLVL)
#define N32G_ADC_ENDMA 0x100u // CTRL2
#define N32G_ADC_SCAN 0x100u  // CTRL1

volatile uint32_t *sa_hw_chain_port(uint8_t pin) {
  GPIO_Module *const g = n32_port(pin);
  return g ? &g->PBSC : NULL;
}
volatile uint32_t *sa_hw_chain_pull(uint8_t pin) {
  GPIO_Module *const g = n32_port(pin);
  return g ? &g->PUPD : NULL;
}

static void sd_load(const sa_visit_t *v, uint16_t *to) {
  DMA_CH1->CHCFG = N32G_DMA_CFG;
  DMA->INTCLR = N32G_DMA_FLAGS;
  // (AT32 channel n = N32G43x channel n + 1, in every place)
  ADC->RSEQ3 = v->osq3 + 0x02108421u;
  ADC->RSEQ2 = v->osq2 + 0x02108421u;
  ADC->RSEQ1 = v->osq1 + 0x00008421u;
  DMA_CH1->TXNUM = v->n;
  DMA_CH1->MADDR = (uint32_t)to;
  DMA_CH1->CHCFG = N32G_DMA_CFG | DMA_CHCFG1_CHEN;
}

static void sd_go(void) {
  ADC->STS = 0;
  ADC->CTRL2 |= N32G_ADC_SWSTART;
}

static bool sd_in(void) {
  if (!(DMA->INTSTS & 2u))
    return false;
  DMA->INTCLR = N32G_DMA_FLAGS;
  return true;
}

static void sa_port_off(void) {
  sa_tick_off();
  DMA_CH1->CHCFG = 0;
  // (Off, so that a conversion under way ends; the next sa_hw_adc sets it up)
  ADC->CTRL2 = 0;
  ADC->CTRL1 &= ~N32G_ADC_SCAN;
  n32g_adc_ready = false;
}

static bool sa_port_setup(sa_chain_t *h) {
  for (uint32_t i = sa_chain_ops(h); i-- > 0;)
    if (!h->op[i].reg) // (not a pin of this chip)
      return false;
  (void)sa_hw_adc(0);
  // 13.5 cycles at 12 MHz, 1.1 us (the plain scan takes 28.5), those for keys
  // behind row power switches
  const uint32_t spt = h->spt >= SA_SPT_71_5 ? 3u : 2u;
  ADC->SAMPT1 = (ADC->SAMPT1 & ~0x00FFFFFFu) | spt * 0x00249249u;
  ADC->SAMPT2 = spt * 0x09249249u;
  ADC->CTRL1 |= N32G_ADC_SCAN;
  ADC->CTRL2 |= N32G_ADC_ENDMA;
  RCC->AHBPCLKEN |= RCC_AHBPCLKEN_DMAEN;
  (void)RCC->AHBPCLKEN;
  DMA_CH1->CHCFG = 0;
  DMA_CH1->PADDR = (uint32_t)&ADC->DAT;
  DMA_CH1->CHSEL = 0; // the ADC
  // Before USB, whose interrupt runs for longer
  NVIC_SetPriority(SysTick_IRQn, 0);
  NVIC_SetPriority(SD_IRQ, 0);
  NVIC_SetPriority(USB_HP_IRQn, 8);
  NVIC_SetPriority(USB_LP_IRQn, 8);
  NVIC_SetPriority(USBWakeUp_IRQn, 8);
  return true;
}

void DMA_Channel1_IRQHandler(void) { sa_chain_isr(); }
#endif

bool sa_hw_lext(void) { return false; }
