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
  if (g)
    g->BSRR = 1u << (pin % 16 + (level ? 0 : 16));
}

bool sa_hw_pin_read(uint8_t pin) {
  GPIO_TypeDef *const g = f4_port(pin);
  return g && ((g->IDR >> (pin % 16)) & 1u);
}

static void f4_spin(uint32_t us) {
  const uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < us * (F_CPU / 1000000))
    ;
}

void sa_hw_delay_us(uint32_t us) { f4_spin(us); }

bool sa_hw_drive_test(uint8_t pin, bool level) {
  if (!f4_port(pin))
    return false;
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  f4_spin(1);
  const bool got = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  __set_PRIMASK(primask);
  return got == level;
}

// Same contract as the AT32 version (src/hardware/at32f405xx/soul_at32_hw.c)
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  for (uint8_t i = 0; i < npins; i++)
    if (!f4_port(pins[i]))
      return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  f4_spin(1);
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    f4_spin(settle_us);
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
    f4_spin(5);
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

// As the AT32 version: keep USB (the finder's status command) and the
// watchdog going
void sa_hw_finder_poll(void) {
  static uint32_t last;
  any_hw_feed();
  const uint32_t now = DWT->CYCCNT;
  if (now - last < F_CPU / 1000)
    return;
  last = now;
  board_task();
  tud_task();
  command_task();
}

// As the AT32 version: defaults from the block just written
void sa_hw_after_commit(const sa_block_t *b) {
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
