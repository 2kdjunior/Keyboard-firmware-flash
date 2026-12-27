/*
 * What the universal key finder (src/soul_at32.c, built unchanged,
 * include/soul_at32_hw.h) needs from an STM32F4-class chip. Its pin numbers
 * and ADC channels are the AT32F405's, which are the F4's too: PA0..PA7,
 * PB0, PB1, PC0..PC5 = channels 0..15 of ADC1. The AT32's port F is not there
 * (its PF0 / PF1, the crystal, are PH0 / PH1 here).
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

#include "any_f4.h"
#include "commands.h"
#include "eeconfig.h"
#include "soul.h"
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

// Port of a pin id, 0: not on this chip
static GPIO_TypeDef *f4_port(uint8_t pin) {
  if (pin >= 4 * 16)
    return 0;
  if (pin >= 48 && !(RCC->AHB1ENR & RCC_AHB1ENR_GPIODEN)) {
    RCC->AHB1ENR |= RCC_AHB1ENR_GPIODEN;
    (void)RCC->AHB1ENR;
  }
  return (GPIO_TypeDef *)(GPIOA_BASE + 0x400u * (pin / 16));
}

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  GPIO_TypeDef *const g = f4_port(pin);
  if (!g)
    return;
  PIN_TOUCHED();
  const uint32_t n = pin % 16;
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    g->BSRR = 1u << n;
  else if (mode == SA_MODE_LOW)
    g->BSRR = 1u << (n + 16);
  const uint32_t moder = mode == SA_MODE_ANALOG                           ? 3
                         : mode == SA_MODE_LOW || mode == SA_MODE_HIGH ? 1
                                                                          : 0;
  const uint32_t pull = mode == SA_MODE_PULL_UP ? 1 : mode == SA_MODE_PULL_DOWN ? 2 : 0;
  g->OTYPER &= ~(1u << n);
  g->PUPDR = (g->PUPDR & ~(3u << (n * 2))) | (pull << (n * 2));
  g->MODER = (g->MODER & ~(3u << (n * 2))) | (moder << (n * 2));
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  GPIO_TypeDef *const g = f4_port(pin);
  PIN_TOUCHED();
  if (g)
    g->BSRR = 1u << (pin % 16 + (level ? 0 : 16));
}

bool sa_hw_pin_read(uint8_t pin) {
  GPIO_TypeDef *const g = f4_port(pin);
  return g && ((g->IDR >> (pin % 16)) & 1u);
}

#define any_pin_ok(pin) (f4_port(pin) != 0)
#include "soul_any_sa.h"

// ADC1 at 84 / 4 = 21 MHz, 12 bits, 28 cycles of sampling: 1.9 us a reading
static bool f4_adc_on;

uint16_t sa_hw_adc(uint8_t channel) {
  if (!f4_adc_on) {
    RCC->APB2ENR |= RCC_APB2ENR_ADC1EN;
    (void)RCC->APB2ENR;
    ADC->CCR = ADC_CCR_ADCPRE_0; // / 4
    ADC1->CR1 = 0;
    ADC1->SMPR1 = 0x02492492u & 0x07FFFFFFu; // 2 = 28 cycles, channels 10..18
    ADC1->SMPR2 = 0x12492492u;               // 0..9
    ADC1->SQR1 = 0;
    ADC1->CR2 = ADC_CR2_ADON;
    any_spin(5);
    f4_adc_on = true;
  }
  if (channel >= 16)
    return 0;
  ADC1->SQR3 = channel;
  ADC1->SR = 0;
  ADC1->CR2 = ADC_CR2_ADON | ADC_CR2_SWSTART;
  uint32_t guard = 100000;
  while (!(ADC1->SR & ADC_SR_EOC) && --guard)
    ;
  return (uint16_t)ADC1->DR;
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (soul_chain_dma.h, src/soul_at32.c "The chain"): ADC1's regular
// sequence, DMA2 stream 0 channel 0. Its registers, and the ports' (BSRR,
// PUPDR), are what sa_visit_t and sa_op_t hold.
//--------------------------------------------------------------------+

#define SD_IRQ DMA2_Stream0_IRQn
#include "soul_chain_dma.h"

#define F4_DMA_FLAGS 0x3Du // stream 0's
// Channel 0, halfwords, memory counts up, very high priority, all-in interrupt
#define F4_DMA_CR                                                              \
  (DMA_SxCR_PL | DMA_SxCR_MSIZE_0 | DMA_SxCR_PSIZE_0 | DMA_SxCR_MINC |         \
   DMA_SxCR_TCIE)

volatile uint32_t *sa_hw_chain_port(uint8_t pin) { return &f4_port(pin)->BSRR; }
volatile uint32_t *sa_hw_chain_pull(uint8_t pin) { return &f4_port(pin)->PUPDR; }

static void sd_load(const sa_visit_t *v, uint16_t *to) {
  DMA_Stream_TypeDef *const d = DMA2_Stream0;
  d->CR = F4_DMA_CR;
  for (uint32_t w = 0; (d->CR & DMA_SxCR_EN) && w < 100; w++)
    ; // (it is off already: it stops by itself after the last reading)
  DMA2->LIFCR = F4_DMA_FLAGS;
  ADC1->SQR3 = v->osq3;
  ADC1->SQR2 = v->osq2;
  ADC1->SQR1 = v->osq1;
  d->M0AR = (uint32_t)to;
  d->NDTR = v->n;
  d->CR = F4_DMA_CR | DMA_SxCR_EN;
}

// (DMA off and on again between two sequences: its requests stop after the last
// one of each)
static void sd_go(void) {
  ADC1->CR2 = ADC_CR2_ADON | ADC_CR2_DMA | ADC_CR2_SWSTART;
}

static bool sd_in(void) {
  if (!(DMA2->LISR & DMA_LISR_TCIF0))
    return false;
  DMA2->LIFCR = F4_DMA_FLAGS;
  ADC1->CR2 = ADC_CR2_ADON;
  ADC1->SR = 0;
  return true;
}

static void sa_port_off(void) {
  sa_tick_off();
  DMA2_Stream0->CR = 0;
  // (Off, so that a conversion under way ends; the next sa_hw_adc sets it up)
  ADC1->CR2 = 0;
  f4_adc_on = false;
}

static bool sa_port_setup(sa_chain_t *h) {
  // (Every pin is one of this chip's)
  for (uint32_t i = sa_chain_ops(h); i-- > 0;)
    if ((uint32_t)h->op[i].reg < GPIOA_BASE)
      return false;
  (void)sa_hw_adc(0);
  // 28 cycles at 21 MHz, 1.3 us, as in the plain scan; 56 for keys behind row
  // power switches
  const uint32_t spt = h->spt >= SA_SPT_71_5 ? 3u : 2u;
  ADC1->SMPR1 = spt * 0x01249249u;
  ADC1->SMPR2 = spt * 0x09249249u;
  ADC1->CR2 = ADC_CR2_ADON;
  ADC1->CR1 = ADC_CR1_SCAN;
  RCC->AHB1ENR |= RCC_AHB1ENR_DMA2EN;
  (void)RCC->AHB1ENR;
  DMA2_Stream0->CR = 0;
  DMA2_Stream0->FCR = 0; // no FIFO
  DMA2_Stream0->PAR = (uint32_t)&ADC1->DR;
  // Before USB, whose interrupt runs for longer
  NVIC_SetPriority(SysTick_IRQn, 0);
  NVIC_SetPriority(SD_IRQ, 0);
  NVIC_SetPriority(OTG_FS_IRQn, 8);
#if defined(USB_OTG_HS_PERIPH_BASE)
  NVIC_SetPriority(OTG_HS_IRQn, 8);
#endif
  return true;
}

void DMA2_Stream0_IRQHandler(void) { sa_chain_isr(); }
#endif

//--------------------------------------------------------------------+
// The wiring block and the SOULWIRE block: both in the sector behind the
// settings. A sector is 16 to 128 KB and takes up to 2 s to erase, so every
// save goes to the next free 8 KB piece of it (block, SOULWIRE, a mark), and
// only a full sector is erased. The last marked piece counts.
//--------------------------------------------------------------------+

#define F4_PIECE 8192u
#define F4_BLOCK 2048u
#define F4_MARK 4096u // offset of the mark
#define F4_MARK_WORD 0x4B52414Du // "MARK"
_Static_assert(SA_PAGE_SIZE <= F4_BLOCK, "the blocks fit");

static uint32_t f4_pieces(void) {
  const uint32_t n = f4_sector_size(f4_wire_sector()) / F4_PIECE;
  return n > 16 ? 16 : n;
}

static uint32_t f4_piece(void) { // the one that counts, 0: none
  for (uint32_t i = f4_pieces(); i-- > 0;) {
    const uint32_t a = f4_wire_sector() + i * F4_PIECE;
    if (*(const volatile uint32_t *)(a + F4_MARK) == F4_MARK_WORD)
      return a;
  }
  return 0;
}

static const uint32_t f4_blank[F4_BLOCK / 4] = {[0 ... F4_BLOCK / 4 - 1] = 0xFFFFFFFFu};

const sa_block_t *sa_hw_page(void) {
  const uint32_t a = f4_piece();
  return a ? (const sa_block_t *)a : (const sa_block_t *)f4_blank;
}

const uint8_t *sa_hw_wire_page(void) {
  const uint32_t a = f4_piece();
  return a ? (const uint8_t *)(a + F4_BLOCK) : (const uint8_t *)f4_blank;
}

static bool f4_piece_blank(uint32_t a) {
  for (uint32_t i = 0; i < F4_MARK + 4; i += 4)
    if (*(const volatile uint32_t *)(a + i) != 0xFFFFFFFFu)
      return false;
  return true;
}

// which: 0 the wiring block, 1 SOULWIRE; the other one stays as it is
static bool f4_save(uint32_t which, const void *data, uint32_t len) {
  static uint32_t both[2][F4_BLOCK / 4];
  if (len > F4_BLOCK)
    return false;
  memcpy(both[0], sa_hw_page(), F4_BLOCK);
  memcpy(both[1], sa_hw_wire_page(), F4_BLOCK);
  memset(both[which], 0xFF, F4_BLOCK);
  memcpy(both[which], data, len);
  const uint32_t from = f4_wire_sector(), n = f4_pieces(), now = f4_piece();
  uint32_t to = 0;
  for (uint32_t a = now ? now + F4_PIECE : from; a < from + n * F4_PIECE; a += F4_PIECE)
    if (f4_piece_blank(a)) {
      to = a;
      break;
    }
  if (!to) {
    extern const uint8_t _soul_app_end[];
    if (!n || from < (uint32_t)_soul_app_end || from >= SOUL_ANY_CFG->pages_end ||
        !f4_flash_erase(from))
      return false;
    to = from;
  }
  static const uint32_t mark = F4_MARK_WORD;
  return f4_flash_program(to, both[0], F4_BLOCK / 4) &&
         f4_flash_program(to + F4_BLOCK, both[1], F4_BLOCK / 4) &&
         f4_flash_program(to + F4_MARK, &mark, 1);
}

bool sa_hw_page_write(const void *data, uint32_t len) { return f4_save(0, data, len); }
bool sa_hw_page_erase(void) { return f4_save(0, f4_blank, 4); }
bool sa_hw_wire_write(const void *data, uint32_t len) { return f4_save(1, data, len); }
bool sa_hw_wire_erase(void) { return f4_save(1, f4_blank, 4); }

bool sa_hw_lext(void) { return (RCC->BDCR & RCC_BDCR_LSEON) != 0; }
