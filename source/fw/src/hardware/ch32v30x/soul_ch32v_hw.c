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

static void ch32_adc_init(void) {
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

static bool ch32_page_erased(const uint8_t *page, uint8_t which) {
  if (ch32_page_state[which] < 0) {
    const volatile uint16_t *h = (const volatile uint16_t *)page;
    bool erased = true;
    for (uint32_t i = 0; i < CH32_FLASH_PAGE / 2 && erased; i++)
      erased = h[i] == 0xE339;
    ch32_page_state[which] = erased;
  }
  return ch32_page_state[which] == 1;
}

const sa_block_t *sa_hw_page(void) {
  return (const sa_block_t *)(ch32_page_erased(_sa_page, 0) ? ch32_blank
                                                             : _sa_page);
}

const uint8_t *sa_hw_wire_page(void) {
  return ch32_page_erased(_sw_page, 1) ? ch32_blank : _sw_page;
}

static uint32_t ch32_page_sector(const uint8_t *page) {
  return ((uint32_t)page - FLASH_BASE) / FLASH_SECTOR_SIZE;
}

static bool ch32_erase_page(const uint8_t *page, uint8_t which) {
  ch32_page_state[which] = -1;
  return flash_erase(ch32_page_sector(page));
}

static bool ch32_write_page(const uint8_t *page, uint8_t which,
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

bool sa_hw_page_erase(void) { return ch32_erase_page(_sa_page, 0); }

bool sa_hw_page_write(const void *data, uint32_t len) {
  return ch32_write_page(_sa_page, 0, data, len);
}

bool sa_hw_wire_erase(void) { return ch32_erase_page(_sw_page, 1); }

bool sa_hw_wire_write(const void *data, uint32_t len) {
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

void sa_hw_after_commit(const sa_block_t *b) {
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

void sa_hw_leave(uint8_t mode) {
  // 1: forget the wiring first (going back to stock: the PC flasher then
  // writes the stock file through WCH's ISP loader, BOOT0 at plug-in)
  if (mode == 1)
    sa_hw_page_erase();
  board_enter_bootloader();
}

uint16_t sa_hw_flash_kb(void) {
  const uint16_t kb = *(const volatile uint16_t *)CH32_ESIG_FLACAP;
  return (kb == 0 || kb == 0xFFFF) ? 0 : kb;
}

#endif
