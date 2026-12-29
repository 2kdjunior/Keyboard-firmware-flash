/*
 * Soul N32H48x: what the universal key finder (src/soul_at32.c, built
 * unchanged, include/soul_at32_hw.h) needs from a Nations N32H48x: pins,
 * single ADC conversions, the wiring block pages and what happens after a
 * commit.
 *
 * Pin numbers. src/soul_at32.c speaks in the AT32F405's pin ids (port * 16 +
 * pin) and knows the AT32's 16 ADC inputs (channel 0..7 = PA0..PA7, 8..9 =
 * PB0..PB1, 10..15 = PC0..PC5). This file turns each finder pin into one
 * N32H48x pin with the fixed table below, and each finder ADC channel into
 * one (ADC, input) pair of the N32H48x's four ADCs (n32h_adc_inputs).
 *
 * The analog pins. The Magger60 HE reads its keys on 20 analog pins (PA0-7,
 * PB0-1, PC0-1, PC4-5, PD9-10, PE8-9, PF7-8; open-magger60). Which pin
 * feeds which ADC input is not published, so every one of the 20 is
 * "locked": only ever set to analog, never driven, never pulled. The
 * finder's 16 ADC pins point at locked pins (for its own bookkeeping) and
 * its other pins at plain GPIOs. Never in the table: PA13 / PA14 (SWD, the
 * debug pads), PB13 (USB VBUS sense), PB14 / PB15, the crystal pins (PD0,
 * PD1, PF0, PF1, PH0, PH1), and on the Magger60 PB5 (held low, board.c).
 *
 * 20 inputs, 16 channels: the Magger60 has 16 inputs behind a 4-way
 * analog multiplexer (PB3 = bit 0, PB4 = bit 1) and 4 direct ones (the W, A,
 * S, D keys). The finder knows 16 channels. Four of the multiplexed inputs
 * have nothing on mux state 2 (open-magger60 sense_tables: 61 keys), so on
 * the Magger60 only, a read of one of those four channels while the
 * multiplexer is driven to state 2 reads one of the direct inputs instead
 * (n32h_composite). The finder then sees each of the 61 keys at its own
 * (channel, mux state).
 *
 * MCHOSE's Ace 68 Turbo 8K has the same chip, the same two select pins and
 * the same updater, but 18 inputs behind the multiplexer and the same four
 * direct ones: 68 keys, more than 16 channels times 4 states. There finder
 * pin PB5 (held low on the board itself) is not a pin but a third select
 * bit that only lives here (N32H_BANK): with it set, the channels read the
 * four direct inputs and the one key left over (n32h_turbo_input). Its pins,
 * inputs and key places were read out of MCHOSE's own firmware V1.14
 * (docs/NATIONS.md); the program has its key map ready (app/at32maps.mjs).
 *
 * app/nations.mjs holds the same pin table to show the real pin names; its
 * test reads this file to check they agree.
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_UNIVERSAL) && defined(SOUL_N32H)

#include "hardware/hardware.h"

#include "commands.h"
#include "eeconfig.h"
#include "n32h48x.h"
#include "n32h_board.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"

// An N32H48x pin: port 'A'..'H', pin 0..15
#define N32H_PIN(port, pin) ((uint8_t)(((port) - 'A') * 16 + (pin)))
#define N32H_NONE 0xFF
#define N32H_BANK 0x80 // no pin: the Ace 68 Turbo 8K's third select bit

// finder pin (AT32 numbering) -> N32H48x pin. N32H_PIN_MAP begin
static const uint8_t n32h_pin_pairs[][2] = {
    // The finder's 16 ADC pins -> the locked analog pins
    {SA_PIN(0, 0), N32H_PIN('A', 0)},   {SA_PIN(0, 1), N32H_PIN('A', 1)},
    {SA_PIN(0, 2), N32H_PIN('A', 2)},   {SA_PIN(0, 3), N32H_PIN('A', 3)},
    {SA_PIN(0, 4), N32H_PIN('A', 4)},   {SA_PIN(0, 5), N32H_PIN('A', 5)},
    {SA_PIN(0, 6), N32H_PIN('A', 6)},   {SA_PIN(0, 7), N32H_PIN('A', 7)},
    {SA_PIN(1, 0), N32H_PIN('B', 0)},   {SA_PIN(1, 1), N32H_PIN('B', 1)},
    {SA_PIN(2, 0), N32H_PIN('C', 0)},   {SA_PIN(2, 1), N32H_PIN('C', 1)},
    {SA_PIN(2, 2), N32H_PIN('D', 9)},   {SA_PIN(2, 3), N32H_PIN('D', 10)},
    {SA_PIN(2, 4), N32H_PIN('C', 4)},   {SA_PIN(2, 5), N32H_PIN('C', 5)},
    // The other finder pins -> plain N32H48x GPIOs
    {SA_PIN(0, 8), N32H_PIN('A', 8)},   {SA_PIN(0, 9), N32H_PIN('A', 9)},
    {SA_PIN(0, 10), N32H_PIN('A', 10)}, {SA_PIN(0, 11), N32H_PIN('A', 11)},
    {SA_PIN(0, 12), N32H_PIN('A', 12)}, {SA_PIN(0, 15), N32H_PIN('A', 15)},
    {SA_PIN(1, 2), N32H_PIN('B', 2)},   {SA_PIN(1, 3), N32H_PIN('B', 3)},
    {SA_PIN(1, 4), N32H_PIN('B', 4)},   {SA_PIN(1, 5), N32H_PIN('B', 5)},
    {SA_PIN(1, 6), N32H_PIN('B', 6)},   {SA_PIN(1, 7), N32H_PIN('B', 7)},
    {SA_PIN(1, 8), N32H_PIN('B', 8)},   {SA_PIN(1, 9), N32H_PIN('B', 9)},
    {SA_PIN(1, 10), N32H_PIN('B', 10)}, {SA_PIN(1, 11), N32H_PIN('B', 11)},
    {SA_PIN(1, 12), N32H_PIN('B', 12)}, {SA_PIN(1, 13), N32H_PIN('D', 8)},
    {SA_PIN(2, 6), N32H_PIN('C', 6)},   {SA_PIN(2, 7), N32H_PIN('C', 7)},
    {SA_PIN(2, 8), N32H_PIN('C', 8)},   {SA_PIN(2, 9), N32H_PIN('C', 9)},
    {SA_PIN(2, 10), N32H_PIN('C', 10)}, {SA_PIN(2, 11), N32H_PIN('C', 11)},
    {SA_PIN(2, 12), N32H_PIN('C', 12)}, {SA_PIN(2, 13), N32H_PIN('C', 13)},
    {SA_PIN(2, 14), N32H_PIN('C', 14)}, {SA_PIN(2, 15), N32H_PIN('C', 15)},
    {SA_PIN(3, 2), N32H_PIN('D', 2)},   {SA_PIN(5, 4), N32H_PIN('F', 4)},
    {SA_PIN(5, 5), N32H_PIN('F', 5)},   {SA_PIN(5, 6), N32H_PIN('F', 6)},
    {SA_PIN(5, 7), N32H_PIN('F', 9)},
};
// N32H_PIN_MAP end

// The 20 analog pins of the Magger60 HE: only ever analog. N32H_LOCKED begin
static const uint8_t n32h_locked[] = {
    N32H_PIN('A', 0), N32H_PIN('A', 1), N32H_PIN('A', 2),  N32H_PIN('A', 3),
    N32H_PIN('A', 4), N32H_PIN('A', 5), N32H_PIN('A', 6),  N32H_PIN('A', 7),
    N32H_PIN('B', 0), N32H_PIN('B', 1), N32H_PIN('C', 0),  N32H_PIN('C', 1),
    N32H_PIN('C', 4), N32H_PIN('C', 5), N32H_PIN('D', 9),  N32H_PIN('D', 10),
    N32H_PIN('E', 8), N32H_PIN('E', 9), N32H_PIN('F', 7),  N32H_PIN('F', 8),
};
// N32H_LOCKED end

// The Ace 68 Turbo 8K has three more. N32H_TURBO_LOCKED begin
static const uint8_t n32h_turbo_locked[] = {
    N32H_PIN('C', 2), N32H_PIN('C', 3), N32H_PIN('D', 11),
};
// N32H_TURBO_LOCKED end

// finder ADC channel -> (ADC 1..4, input). The Magger60's 16 multiplexed
// inputs (open-magger60 sense_tables.c). N32H_ADC_MAP begin
static const uint8_t n32h_adc_inputs[16][2] = {
    {1, 3},  {1, 4},  {1, 5},  {1, 2}, {1, 6}, {1, 7},  {2, 0}, {2, 2},
    {2, 17}, {2, 13}, {2, 5}, {2, 11}, {3, 12}, {3, 1}, {3, 2}, {4, 6},
};
// The four direct inputs (S, A, D, W) and the channel each is read on at
// mux state 2: channels 2 (1,5), 8 (2,17), 5 (1,7), 13 (3,1)
static const uint8_t n32h_composite[4][3] = {
    {2, 1, 15}, {8, 2, 1}, {5, 3, 7}, {13, 4, 13},
};
// N32H_ADC_MAP end

// The Ace 68 Turbo 8K. Its 18 multiplexed inputs carry 17, 15, 16 and 16 keys
// in the four states: ADC1 input 5 and ADC2 input 9, with three keys between
// them, are read on channels that have no key in that state. N32H_TURBO begin
static const uint8_t n32h_turbo_inputs[16][2] = {
    {1, 2}, {1, 4}, {1, 3}, {1, 6}, {1, 7}, {1, 1}, {1, 12}, {2, 11},
    {2, 5}, {2, 2}, {2, 0}, {2, 13}, {2, 17}, {2, 8}, {3, 2}, {3, 6},
};
// {multiplexer state, channel, ADC, input}
static const uint8_t n32h_turbo_moved[][4] = {
    {1, 0, 1, 5},  // 2
    {2, 12, 2, 9}, // Ins
};
// With N32H_BANK set: S, A, D, W, and 3 (multiplexer state 0)
static const uint8_t n32h_turbo_bank[][2] = {
    {1, 15}, {2, 1}, {3, 7}, {4, 13}, {1, 5},
};
// N32H_TURBO end

static uint8_t n32h_map[96];
static bool n32h_map_ready, n32h_magger60, n32h_turbo;
// N32H_BANK's register: 1 = set, 0 or 2 (a pull down) = not
static volatile uint32_t n32h_bank;

#if SA_HW_TIMED
// Pin mode and level changes so far (soul_at32_hw.h)
static uint32_t sa_pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }
uint32_t sa_hw_cycles(void) { return DWT->CYCCNT; }
#define PIN_TOUCHED() (sa_pin_epoch++)
#else
#define PIN_TOUCHED() ((void)0)
#endif

static bool n32h_is_locked(uint8_t p) {
  for (uint32_t i = 0; i < M_ARRAY_SIZE(n32h_locked); i++)
    if (n32h_locked[i] == p)
      return true;
  for (uint32_t i = 0; n32h_turbo && i < M_ARRAY_SIZE(n32h_turbo_locked); i++)
    if (n32h_turbo_locked[i] == p)
      return true;
  return false;
}

// The N32H48x pin behind a finder pin, N32H_NONE if there is none
static uint8_t n32h_pin(uint8_t pin) {
  if (!n32h_map_ready) {
    memset(n32h_map, N32H_NONE, sizeof(n32h_map));
    for (uint32_t i = 0; i < M_ARRAY_SIZE(n32h_pin_pairs); i++)
      n32h_map[n32h_pin_pairs[i][0]] = n32h_pin_pairs[i][1];
    n32h_magger60 = n32h_is_magger60();
    if (n32h_magger60)
      n32h_map[SA_PIN(1, 5)] = N32H_NONE; // PB5: held low (board.c)
    n32h_turbo = n32h_is_turbo8k();
    if (n32h_turbo) {
      n32h_map[SA_PIN(1, 5)] = N32H_BANK; // PB5 itself: held low (board.c)
      n32h_map[SA_PIN(0, 15)] = N32H_NONE; // PA15: held low too
    }
    n32h_map_ready = true;
  }
  return pin < sizeof(n32h_map) ? n32h_map[pin] : N32H_NONE;
}

static void n32h_mode(uint8_t p, uint32_t mode, uint32_t pull) {
  PIN_TOUCHED();
  const uint32_t port = p / 16, n = p % 16;
  N32H_GPIO_POTYPE(port) &= ~(1u << n);
  N32H_GPIO_PUPD(port) = (N32H_GPIO_PUPD(port) & ~(3u << (n * 2))) | (pull << (n * 2));
  N32H_GPIO_PMODE(port) = (N32H_GPIO_PMODE(port) & ~(3u << (n * 2))) | (mode << (n * 2));
}

static void n32h_level(uint8_t p, bool level) {
  PIN_TOUCHED();
  if (level)
    N32H_GPIO_PBSC(p / 16) = 1u << (p % 16);
  else
    N32H_GPIO_PBC(p / 16) = 1u << (p % 16);
}

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  const uint8_t p = n32h_pin(pin);
  if (p == N32H_NONE)
    return;
  if (p == N32H_BANK) {
    PIN_TOUCHED();
    n32h_bank = mode == SA_MODE_HIGH || mode == SA_MODE_PULL_UP;
    return;
  }
  if (n32h_is_locked(p)) {
    // Analog or nothing
    if (mode == SA_MODE_ANALOG || mode == SA_MODE_FLOAT)
      n32h_mode(p, 3, 0);
    return;
  }
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    n32h_level(p, true);
  else if (mode == SA_MODE_LOW)
    n32h_level(p, false);
  switch (mode) {
  case SA_MODE_PULL_UP:
    n32h_mode(p, 0, 1);
    break;
  case SA_MODE_PULL_DOWN:
    n32h_mode(p, 0, 2);
    break;
  case SA_MODE_ANALOG:
    n32h_mode(p, 3, 0);
    break;
  case SA_MODE_LOW:
  case SA_MODE_HIGH:
    n32h_mode(p, 1, 0); // push-pull output
    break;
  default:
    n32h_mode(p, 0, 0);
    break;
  }
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  const uint8_t p = n32h_pin(pin);
  if (p == N32H_BANK) {
    PIN_TOUCHED();
    n32h_bank = level;
  } else if (p != N32H_NONE && !n32h_is_locked(p)) {
    n32h_level(p, level);
  }
}

bool sa_hw_pin_read(uint8_t pin) {
  const uint8_t p = n32h_pin(pin);
  if (p == N32H_BANK)
    return n32h_bank == 1;
  return p != N32H_NONE && (N32H_GPIO_PID(p / 16) >> (p % 16)) & 1u;
}

static bool n32h_drivable(uint8_t pin) {
  const uint8_t p = n32h_pin(pin);
  return p != N32H_NONE && !n32h_is_locked(p);
}

static void n32h_spin_cycles(uint32_t cycles) {
  const uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < cycles)
    ;
}

bool sa_hw_drive_test(uint8_t pin, bool level) {
  if (!n32h_drivable(pin))
    return false;
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  n32h_spin_cycles(F_CPU / 1000000);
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
    if (!n32h_drivable(pins[i]))
      return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  n32h_spin_cycles(F_CPU / 1000000);
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    n32h_spin_cycles(settle_us * (F_CPU / 1000000));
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
    n32h_wdt_feed();
}

//--------------------------------------------------------------------+
// ADC: the maker bootloader's own set-up ("set A" in open-magger60's
// sense_hw.c, its key read at start-up): ADC clock from HCLK, 12 bits,
// one software-started conversion at a time, sample time code 12
//--------------------------------------------------------------------+

static uint8_t n32h_adc_ok; // bit n-1: ADC n came up

static bool n32h_adc_wait(uint32_t n, uint32_t reg_off, uint32_t mask, bool want, uint32_t us) {
  const uint32_t start = DWT->CYCCNT;
  const uint32_t limit = us * (F_CPU / 1000000);
  while (DWT->CYCCNT - start < limit) {
    if (((N32H_REG(N32H_ADC(n) + reg_off) & mask) != 0) == want)
      return true;
    n32h_wdt_feed();
  }
  return false;
}

static void n32h_adc_init(void) {
  N32H_RCC_AHB1PCLKEN |= N32H_AHB1_GPIO_AF | N32H_AHB1_ADC_ALL;
  for (uint32_t i = 0; i < M_ARRAY_SIZE(n32h_locked); i++)
    n32h_mode(n32h_locked[i], 3, 0);
  for (uint32_t i = 0; n32h_turbo && i < M_ARRAY_SIZE(n32h_turbo_locked); i++)
    n32h_mode(n32h_turbo_locked[i], 3, 0);
  N32H_AFIO_UNK_4C |= 0x2000u;
  N32H_RCC_AHBPRST |= N32H_AHBRST_ADC_ALL;
  N32H_RCC_AHBPRST &= ~N32H_AHBRST_ADC_ALL;
  sa_hw_delay_us(1000);
  N32H_RCC_CFG2 &= 0xFFFFFE0Fu;
  N32H_RCC_CFG2 = (N32H_RCC_CFG2 & 0xFFFFFFF0u) | 8u;
  for (uint32_t n = 1; n <= 4; n++)
    N32H_ADC_CTRL3(n) &= ~N32H_ADC_CTRL3_CLKSEL;
  N32H_RCC_CFG2 = (N32H_RCC_CFG2 & 0xFFF60FFFu) | 0x7000u;
  for (uint32_t n = 1; n <= 4; n++) {
    N32H_AFIO_UNK_4C |= 0x2000u;
    N32H_ADC_PCTRL(n) = (N32H_ADC_PCTRL(n) & 0xFFFFFFC7u) | 0x28u;
    N32H_ADC_CTRL1(n) &= 0xFFFFF07Eu;
    N32H_ADC_CTRL2(n) = (N32H_ADC_CTRL2(n) & 0xFEC0FFCDu) | 0x002A0000u;
    N32H_ADC_CTRL3(n) = (N32H_ADC_CTRL3(n) & ~3u) | 3u;
    N32H_ADC_RSEQ(n, 2) &= 0xE1FFFFFFu; // one conversion
    N32H_ADC_CTRL2(n) |= N32H_ADC_CTRL2_ADON;
    if (!n32h_adc_wait(n, 0x00, N32H_ADC_STS_RDY, true, 5000)) {
      N32H_ADC_CTRL2(n) &= ~N32H_ADC_CTRL2_ADON;
      continue;
    }
    N32H_ADC_CTRL3(n) &= ~N32H_ADC_CTRL3_CALDIF;
    N32H_ADC_CTRL2(n) |= N32H_ADC_CTRL2_CAL;
    (void)n32h_adc_wait(n, 0x08, N32H_ADC_CTRL2_CAL, false, 50000);
    n32h_adc_ok |= (uint8_t)(1u << (n - 1));
  }
}

static uint16_t n32h_convert(uint32_t n, uint32_t ch) {
  if (!(n32h_adc_ok & (1u << (n - 1))))
    return 0;
  const uint32_t idx = ch < 8 ? 0 : ch < 16 ? 1 : 2;
  const uint32_t sh = (ch % 8) * 4;
  N32H_ADC_SAMPT(n, idx) = (N32H_ADC_SAMPT(n, idx) & ~(0xFu << sh)) | (12u << sh);
  N32H_ADC_RSEQ(n, 0) = (N32H_ADC_RSEQ(n, 0) & ~0x1Fu) | ch;
  N32H_ADC_CTRL2(n) |= N32H_ADC_CTRL2_SWSTRT;
  if (!n32h_adc_wait(n, 0x00, N32H_ADC_STS_EOC, true, 2000))
    return 0;
  N32H_ADC_STS(n) = 1u;
  N32H_ADC_STS(n) = 0x400u;
  return (uint16_t)(N32H_ADC_DAT(n) & 0xFFFu);
}

// The Magger60's multiplexer driven to state 2 (PB3 low, PB4 high, both
// outputs)
static bool n32h_mux_state2(void) {
  const uint32_t mode = N32H_GPIO_PMODE(1);
  if (((mode >> 6) & 3u) != 1u || ((mode >> 8) & 3u) != 1u)
    return false;
  return (N32H_GPIO_POD(1) & 0x18u) == 0x10u;
}

// The multiplexer's state as the selects PB3 (bit 0) and PB4 (bit 1) are set:
// what they drive, or which way they are pulled while they are not driven
static uint32_t n32h_mux_state(void) {
  uint32_t state = 0;
  for (uint32_t i = 0; i < 2; i++) {
    const uint32_t n = 3 + i;
    const bool high = (N32H_GPIO_PMODE(1) >> (n * 2) & 3u) == 1u
                          ? N32H_GPIO_POD(1) >> n & 1u
                          : (N32H_GPIO_PUPD(1) >> (n * 2) & 3u) == 1u;
    state |= (uint32_t)high << i;
  }
  return state;
}

static const uint8_t *n32h_turbo_input(uint8_t channel) {
  if (n32h_bank == 1 && channel < M_ARRAY_SIZE(n32h_turbo_bank))
    return n32h_turbo_bank[channel];
  const uint32_t state = n32h_mux_state();
  for (uint32_t i = 0; i < M_ARRAY_SIZE(n32h_turbo_moved); i++)
    if (n32h_turbo_moved[i][0] == state && n32h_turbo_moved[i][1] == channel)
      return &n32h_turbo_moved[i][2];
  return n32h_turbo_inputs[channel];
}

// The ADC (1..4) and input of a finder channel, for the selects as they are
static const uint8_t *n32h_adc_input(uint8_t channel) {
  if (n32h_turbo)
    return n32h_turbo_input(channel);
  if (n32h_magger60 && n32h_mux_state2())
    for (uint32_t i = 0; i < M_ARRAY_SIZE(n32h_composite); i++)
      if (n32h_composite[i][0] == channel)
        return &n32h_composite[i][1];
  return n32h_adc_inputs[channel];
}

static bool n32h_adc_ready;

uint16_t sa_hw_adc(uint8_t channel) {
  if (!n32h_adc_ready) {
    (void)n32h_pin(0); // the board check
    n32h_adc_init();
    n32h_adc_ready = true;
  }
  if (channel >= 16)
    return 0;
  const uint8_t *const in = n32h_adc_input(channel);
  return n32h_convert(in[0], in[1]);
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (soul_chain_port.h, src/soul_at32.c "The chain")
//
// Only the ADC's single conversions are known for this chip (n32h48x.h), not
// its sequences or its DMA. So SysTick's interrupt, once the selects have
// settled, does the readings itself: one on each of the four ADCs at the same
// time, a quarter of the time they took one by one. The wait before them is
// the matrix's now.
//--------------------------------------------------------------------+

#define SA_PORT_OP(h, o)                                                       \
  (*(o)->reg = (o)->clr ? (*(o)->reg & ~(o)->clr) | (o)->set : (o)->set)
#define SA_PORT_MAPPED 1
#define SA_PORT_SYSTICK 1
#include "soul_chain_port.h"

static uint8_t nc_n, nc_in[16][2]; // conversions of the address out: ADC, input
static uint16_t nc_val[16];
static bool nc_done, nc_poll;

static uint32_t sa_port_pin(uint8_t pin) {
  const uint8_t p = n32h_pin(pin);
  return p == N32H_NONE || n32h_is_locked(p) ? 0xFFFFu
                                             : p / 16u * 32u + p % 16u;
}
static volatile uint32_t *sa_port_reg(uint32_t port, bool weak) {
  if (port == N32H_BANK / 16u)
    return &n32h_bank;
  return weak ? &N32H_GPIO_PUPD(port) : &N32H_GPIO_PBSC(port);
}

static uint32_t sa_port_now(void) { return DWT->CYCCNT; }

static void sa_port_irq_hold(void) {
  sa_tick_go(false);
  __DSB();
  __ISB();
}
static void sa_port_irq_go(void) { sa_tick_go(true); }

// All readings of an address, up to four at a time
static void nc_read(void) {
  uint32_t left = (1u << nc_n) - 1u;
  while (left) {
    uint8_t at[5];
    uint32_t busy = 0;
    for (uint32_t i = 0; i < nc_n; i++) {
      const uint32_t n = nc_in[i][0];
      if (!(left >> i & 1u) || (busy >> n & 1u))
        continue;
      left &= ~(1u << i);
      if (!(n32h_adc_ok & (1u << (n - 1u)))) {
        nc_val[i] = 0;
        continue;
      }
      N32H_ADC_STS(n) = 1u;
      N32H_ADC_RSEQ(n, 0) = (N32H_ADC_RSEQ(n, 0) & ~0x1Fu) | nc_in[i][1];
      N32H_ADC_CTRL2(n) |= N32H_ADC_CTRL2_SWSTRT;
      at[n] = (uint8_t)i;
      busy |= 1u << n;
    }
    for (uint32_t n = 1; n <= 4; n++) {
      if (!(busy >> n & 1u))
        continue;
      const bool ok = n32h_adc_wait(n, 0x00, N32H_ADC_STS_EOC, true, 50);
      nc_val[at[n]] = ok ? (uint16_t)(N32H_ADC_DAT(n) & 0xFFFu) : 0;
      N32H_ADC_STS(n) = 1u;
      N32H_ADC_STS(n) = 0x400u;
    }
  }
}

static bool sa_port_in(void) {
  if (nc_poll) // (held: no interrupt does it)
    if (sa_tick_due()) {
      sa_tick_armed = false;
      nc_read();
      nc_done = true;
    }
  const bool in = nc_done;
  nc_done = false;
  return in;
}

static void sa_port_convert(void) {
  nc_read();
  nc_done = true;
  sa_chain_isr();
}

static void sa_port_take(uint16_t *to, uint32_t n, bool sent) {
  (void)sent;
  for (uint32_t i = 0; i < n; i++)
    to[i] = nc_val[i];
}

static void sa_port_send(const sa_visit_t *v, uint16_t *to, uint32_t settle,
                         uint32_t at) {
  (void)to;
  nc_n = v->n;
  for (uint32_t i = 0; i < v->n; i++) {
    // (Which input it is depends on the selects on one board)
    const uint8_t *const in = n32h_adc_input((uint8_t)sa_visit_ch(v, i));
    nc_in[i][0] = in[0];
    nc_in[i][1] = in[1];
  }
  nc_done = false;
  nc_poll = !sa_tick_int;
  sa_tick_arm(settle, at);
}

static void sa_port_off(void) { sa_tick_off(); }

static bool sa_port_setup(sa_chain_t *h) {
  if (!sa_port_map(h))
    return false;
  // Outputs: one set / clear word (PBSC), pulls stay read, change, write
  const uint32_t nops = sa_chain_ops(h);
  for (uint32_t i = 0; i < nops; i++) {
    sa_op_t *const o = &h->op[i];
    if (o->reg != &n32h_bank && ((uint32_t)o->reg & 0x3FFu) == 0x24u) {
      o->set |= o->clr << 16;
      o->clr = 0;
    }
  }
  (void)sa_hw_adc(0); // (set up, and the sample time as n32h_convert has it)
  for (uint32_t n = 1; n <= 4; n++)
    for (uint32_t i = 0; i < 3; i++)
      N32H_ADC_SAMPT(n, i) = 0xCCCCCCCCu;
  // Before USB, whose interrupt runs for longer
  NVIC_SetPriority(SysTick_IRQn, 0);
  NVIC_SetPriority(USB_HS_IRQn, 8);
  return true;
}
#endif

//--------------------------------------------------------------------+
// The wiring block page and the SOULWIRE page: 8 KB each (one sector each,
// so erasing one never takes the other), below the settings
//--------------------------------------------------------------------+

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)_sa_page; }
const uint8_t *sa_hw_wire_page(void) { return _sw_page; }

static bool sa_write_page(const uint8_t *page, const void *data, uint32_t len) {
  static uint32_t words[SA_PAGE_SIZE / 4] __attribute__((aligned(8)));
  if (len > SA_PAGE_SIZE)
    return false;
  memset(words, 0xFF, sizeof(words));
  memcpy(words, data, len);
  return n32h_flash_erase_sector((uint32_t)page) &&
         n32h_flash_program((uint32_t)page, words, (len + 7u) & ~7u);
}

bool sa_hw_page_erase(void) { return n32h_flash_erase_sector((uint32_t)_sa_page); }

bool sa_hw_page_write(const void *data, uint32_t len) {
  return sa_write_page(_sa_page, data, len);
}

bool sa_hw_wire_erase(void) { return n32h_flash_erase_sector((uint32_t)_sw_page); }

bool sa_hw_wire_write(const void *data, uint32_t len) {
  return sa_write_page(_sw_page, data, len);
}

// PC14 / PC15 are the 32 kHz crystal's pins when it runs
bool sa_hw_lext(void) { return (N32H_RCC_BDCTRL & N32H_BDCTRL_LSERD) != 0; }

// As the AT32 version: keep USB (the finder's status command) and the
// maker's watchdog going
void sa_hw_finder_poll(void) {
  static uint32_t last;
  n32h_wdt_feed();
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

// Installed through the maker's own updater
uint8_t sa_hw_vendor(void) { return SOUL_VENDOR_N32H; }

// Which keyboard, for the program's ready-made key maps (app/at32maps.mjs)
uint8_t sa_hw_board(void) { return n32h_is_turbo8k() ? 1 : 0; }

void sa_hw_leave(uint8_t mode) {
  // 1 = going back to stock: Soul's own pages go first. 2 (the chip's own
  // recovery mode) needs the BOOT pin on this chip: the maker's updater
  n32h_leave(mode != 1);
}

#endif
