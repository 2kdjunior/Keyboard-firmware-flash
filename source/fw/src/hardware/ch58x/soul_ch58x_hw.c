/*
 * Soul CH58x: what the universal key finder and scan (src/soul_at32.c,
 * src/soul_finder.c, src/soul_wiring.c, all unchanged) need from a WCH
 * CH584 / CH585: pins, single ADC conversions, the wiring block and
 * SOULWIRE pages, what happens after a commit and the way out. See
 * include/soul_at32_hw.h and docs/CH58X.md.
 *
 * Pin numbers. src/soul_at32.c speaks in the AT32F405's pin ids (port * 16 +
 * pin) and knows the AT32's ADC inputs (channel 0..7 = PA0..PA7, 8..9 =
 * PB0..PB1, 10..15 = PC0..PC5) and the AT32 pins it must never touch. This
 * file turns each of those "finder pins" into one CH58x pin with the fixed
 * table below, so that finder ADC channel n lands on the CH58x's analog
 * input AIN n (the datasheet's pin table: AIN0 = PA4, AIN1 = PA5, AIN2 =
 * PA12, AIN3 = PA13, AIN4 = PA14, AIN5 = PA15, AIN6 = PA3, AIN7 = PA2, AIN8
 * = PA1, AIN9 = PA0, AIN10 = PA6, AIN11 = PA7, AIN12 = PA8, AIN13 = PA9)
 * and every other finder pin on a plain CH58x GPIO. The CH58x has 14 analog
 * inputs, so finder channels 14 and 15 have no pin. Never in the table: PB10
 * / PB11 (the full-speed USB pair), PB22 (the boot pin the WCH ROM loader
 * looks at, the "J2" pad on the TH80 V2). Refused at run time: PA10 / PA11
 * while the 32 kHz crystal runs on them, PB12 / PB13 on a CH585 (its
 * high-speed USB pair). app/ry6602.mjs holds the same table to show the real
 * pin names; its test reads this file to check they agree.
 *
 * ADC. The CH58x converts against an internal 1.05 V reference through a
 * gain stage. Soul uses the -6 dB setting: 0 V reads 1024 and 3.15 V reads
 * 4095 (WCH's conversion formula), so a Hall sensor's whole swing fits.
 * Readings are moved back to 0..4095 for 0..3.15 V, the range the finder
 * and the scan expect, after the chip's own offset measurement (the offset
 * test mode WCH describes).
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_UNIVERSAL)

#include "hardware/hardware.h"

#include "ch58x.h"
#include "ch58x_board.h"
#include "commands.h"
#include "eeconfig.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"

// A CH58x pin: 0..15 = PA0..PA15, 16..39 = PB0..PB23
#define CH58X_PA(n) ((uint8_t)(n))
#define CH58X_PB(n) ((uint8_t)(16 + (n)))
#define CH58X_NONE 0xFF
#define CH58X_US (F_CPU / 1000000)

// finder pin (AT32 numbering) -> CH58x pin. CH58X_PIN_MAP begin
static const uint8_t ch58x_pin_pairs[][2] = {
    // The finder's ADC inputs -> AIN0..AIN13
    {SA_PIN(0, 0), CH58X_PA(4)},   {SA_PIN(0, 1), CH58X_PA(5)},
    {SA_PIN(0, 2), CH58X_PA(12)},  {SA_PIN(0, 3), CH58X_PA(13)},
    {SA_PIN(0, 4), CH58X_PA(14)},  {SA_PIN(0, 5), CH58X_PA(15)},
    {SA_PIN(0, 6), CH58X_PA(3)},   {SA_PIN(0, 7), CH58X_PA(2)},
    {SA_PIN(1, 0), CH58X_PA(1)},   {SA_PIN(1, 1), CH58X_PA(0)},
    {SA_PIN(2, 0), CH58X_PA(6)},   {SA_PIN(2, 1), CH58X_PA(7)},
    {SA_PIN(2, 2), CH58X_PA(8)},   {SA_PIN(2, 3), CH58X_PA(9)},
    // The other finder pins -> plain CH58x GPIOs
    {SA_PIN(0, 8), CH58X_PA(10)},  {SA_PIN(0, 9), CH58X_PA(11)},
    {SA_PIN(0, 10), CH58X_PB(0)},  {SA_PIN(0, 15), CH58X_PB(1)},
    {SA_PIN(1, 2), CH58X_PB(2)},   {SA_PIN(1, 3), CH58X_PB(3)},
    {SA_PIN(1, 4), CH58X_PB(4)},   {SA_PIN(1, 5), CH58X_PB(5)},
    {SA_PIN(1, 6), CH58X_PB(6)},   {SA_PIN(1, 7), CH58X_PB(7)},
    {SA_PIN(1, 8), CH58X_PB(8)},   {SA_PIN(1, 9), CH58X_PB(9)},
    {SA_PIN(1, 10), CH58X_PB(12)}, {SA_PIN(1, 11), CH58X_PB(13)},
    {SA_PIN(1, 12), CH58X_PB(14)}, {SA_PIN(1, 13), CH58X_PB(15)},
    {SA_PIN(2, 6), CH58X_PB(16)},  {SA_PIN(2, 7), CH58X_PB(17)},
    {SA_PIN(2, 8), CH58X_PB(18)},  {SA_PIN(2, 9), CH58X_PB(19)},
    {SA_PIN(2, 10), CH58X_PB(20)}, {SA_PIN(2, 11), CH58X_PB(21)},
    {SA_PIN(2, 12), CH58X_PB(23)},
};
// CH58X_PIN_MAP end

static uint8_t ch58x_map[96];
static bool ch58x_map_ready;

static bool ch58x_pin_refused(uint8_t p) {
  if (p == CH58X_PB(10) || p == CH58X_PB(11) || p == CH58X_PB(22))
    return true; // USB full speed, the boot pin (not in the table anyway)
  if ((p == CH58X_PA(10) || p == CH58X_PA(11)) &&
      (R8_CK32K_CONFIG & RB_CLK_XT32K_PON))
    return true; // the 32 kHz crystal
  if ((p == CH58X_PB(12) || p == CH58X_PB(13)) && ch58x_chip() == 0x85)
    return true; // CH585 high-speed USB pair
  return false;
}

// The CH58x pin behind a finder pin, CH58X_NONE if there is none
static uint8_t ch58x_pin(uint8_t pin) {
  if (!ch58x_map_ready) {
    memset(ch58x_map, CH58X_NONE, sizeof(ch58x_map));
    for (uint32_t i = 0; i < M_ARRAY_SIZE(ch58x_pin_pairs); i++)
      ch58x_map[ch58x_pin_pairs[i][0]] = ch58x_pin_pairs[i][1];
    ch58x_map_ready = true;
  }
  const uint8_t p = pin < sizeof(ch58x_map) ? ch58x_map[pin] : CH58X_NONE;
  return (p == CH58X_NONE || ch58x_pin_refused(p)) ? CH58X_NONE : p;
}

static CH58X_GPIO_TypeDef *ch58x_port(uint8_t p) {
  return p < 16 ? CH58X_GPIOA : CH58X_GPIOB;
}

static uint32_t ch58x_bit(uint8_t p) { return 1u << (p < 16 ? p : p - 16); }

// Digital input off for an analog pin (PA0..15, PB0..15 have a bit)
static void ch58x_digital_in(uint8_t p, bool on) {
  uint32_t bit;
  if (p < 16)
    bit = 1u << p;
  else if (p < 32)
    bit = 1u << p; // PB0..15 = bits 16..31
  else
    return;
  if (on)
    R32_PIN_IN_DIS &= ~bit;
  else
    R32_PIN_IN_DIS |= bit;
}

// For the scan's work while an address settles (soul_at32_hw.h): when a pin
// was last moved, and whether one was since
static uint32_t sa_pin_epoch;
uint32_t sa_hw_cycles(void) { return board_cycle_count(); }
uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  sa_pin_epoch++;
  const uint8_t p = ch58x_pin(pin);
  if (p == CH58X_NONE)
    return;
  CH58X_GPIO_TypeDef *const g = ch58x_port(p);
  const uint32_t bit = ch58x_bit(p);
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    g->SET = bit;
  else if (mode == SA_MODE_LOW)
    g->CLR = bit;
  switch (mode) {
  case SA_MODE_LOW:
  case SA_MODE_HIGH:
    g->PD_DRV &= ~bit; // 5 mA drive
    g->PU &= ~bit;
    g->DIR |= bit;
    break;
  case SA_MODE_PULL_UP:
    g->DIR &= ~bit;
    g->PD_DRV &= ~bit;
    g->PU |= bit;
    break;
  case SA_MODE_PULL_DOWN:
    g->DIR &= ~bit;
    g->PU &= ~bit;
    g->PD_DRV |= bit;
    break;
  default: // floating or analog
    g->DIR &= ~bit;
    g->PU &= ~bit;
    g->PD_DRV &= ~bit;
    break;
  }
  ch58x_digital_in(p, mode != SA_MODE_ANALOG);
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  sa_pin_epoch++;
  const uint8_t p = ch58x_pin(pin);
  if (p == CH58X_NONE)
    return;
  if (level)
    ch58x_port(p)->SET = ch58x_bit(p);
  else
    ch58x_port(p)->CLR = ch58x_bit(p);
}

bool sa_hw_pin_read(uint8_t pin) {
  const uint8_t p = ch58x_pin(pin);
  return p != CH58X_NONE && (ch58x_port(p)->PIN & ch58x_bit(p));
}

static void ch58x_spin_cycles(uint32_t cycles) {
  const uint32_t start = ch58x_cycles();
  while (ch58x_cycles() - start < cycles)
    ;
}

bool sa_hw_drive_test(uint8_t pin, bool level) {
  if (ch58x_pin(pin) == CH58X_NONE)
    return false;
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t irq = ch58x_irq_save();
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  ch58x_spin_cycles(CH58X_US);
  const bool got = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  ch58x_irq_restore(irq);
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
    if (ch58x_pin(pins[i]) == CH58X_NONE)
      return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t irq = ch58x_irq_save();
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  ch58x_spin_cycles(CH58X_US);
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    ch58x_spin_cycles(settle_us * CH58X_US);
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
  ch58x_irq_restore(irq);
  return ok;
}

void sa_hw_delay_us(uint32_t us) {
  R8_WDOG_COUNT = 0;
  ch58x_spin_cycles(us * CH58X_US);
}

//--------------------------------------------------------------------+
// ADC: one software-started conversion at a time
//--------------------------------------------------------------------+

#define CH58X_ADC_GAIN_M6DB (1u << 4) // RB_ADC_PGA_GAIN = 01: -6 dB
#define CH58X_ADC_CLK_4MHZ (3u << 6)  // RB_ADC_CLK_DIV = 11: 4 MHz
#define CH58X_ADC_ZERO 1024u          // 0 V at -6 dB
#define CH58X_ADC_SPAN 3071u          // 0 .. 3.15 V

static bool ch58x_adc_ready;
static int16_t ch58x_adc_offset;

static uint16_t ch58x_adc_raw(void) {
  // Long finder scans read the ADC thousands of times in one command: the
  // 0.54 s watchdog (rescue.c) is fed here too
  R8_WDOG_COUNT = 0;
  R8_ADC_CONVERT |= RB_ADC_START;
  for (uint32_t g = 100000; (R8_ADC_CONVERT & RB_ADC_START) && g; g--)
    ;
  for (uint32_t g = 100000; (R8_ADC_CONVERT & RB_ADC_EOC_X) && g; g--)
    ;
  return R16_ADC_DATA & RB_ADC_DATA;
}

static void ch58x_adc_init(void) {
  R8_TKEY_CFG &= (uint8_t)~RB_TKEY_PWR_ON;
  R8_ADC_CTRL_DMA = 0;
  R8_ADC_CFG = (uint8_t)(RB_ADC_BUF_EN | CH58X_ADC_CLK_4MHZ | CH58X_ADC_GAIN_M6DB);
  R8_ADC_CONVERT &= (uint8_t)~RB_ADC_PGA_GAIN2;
  R8_ADC_CFG |= RB_ADC_POWER_ON;
  sa_hw_delay_us(20);
  // The converter's own offset: inputs shorted (offset test mode), 16
  // readings after one thrown away (the reading is inverted in that mode)
  const uint8_t cfg = R8_ADC_CFG;
  R8_ADC_CFG = (uint8_t)((cfg | RB_ADC_OFS_TEST) & ~RB_ADC_DIFF_EN);
  (void)ch58x_adc_raw();
  uint32_t sum = 0;
  for (uint32_t i = 0; i < 16; i++)
    sum += (uint16_t)~ch58x_adc_raw() & RB_ADC_DATA;
  R8_ADC_CFG = cfg;
  sum = (sum + 8) >> 4;
  const int32_t off = 2048 - (int32_t)sum;
  // A wild value means the measurement did not work: no correction
  ch58x_adc_offset = (off > -200 && off < 200) ? (int16_t)off : 0;
  ch58x_adc_ready = true;
}

uint16_t sa_hw_adc(uint8_t channel) {
  if (channel > 13)
    return 0;
  if (!ch58x_adc_ready)
    ch58x_adc_init();
  R8_ADC_CHANNEL = channel;
  int32_t v = (int32_t)ch58x_adc_raw() + ch58x_adc_offset - (int32_t)CH58X_ADC_ZERO;
  if (v < 0)
    v = 0;
  v = (v * 4095 + (int32_t)CH58X_ADC_SPAN / 2) / (int32_t)CH58X_ADC_SPAN;
  return (uint16_t)(v > 4095 ? 4095 : v);
}

//--------------------------------------------------------------------+
// The wiring block page and the SOULWIRE page (4 KB each, linker script)
//--------------------------------------------------------------------+

extern const uint8_t _sa_page[];
extern const uint8_t _sw_page[];

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)_sa_page; }
const uint8_t *sa_hw_wire_page(void) { return _sw_page; }

static bool ch58x_write_page(const uint8_t *page, const void *data, uint32_t len) {
  static uint32_t words[4096 / 4];
  if (len > sizeof(words))
    return false;
  memset(words, 0xFF, sizeof(words));
  memcpy(words, data, len);
  const uint32_t at = (uint32_t)page - FLASH_BASE;
  return ch58x_flash_erase4k(at) && ch58x_flash_program(at, words, (len + 3) & ~3u);
}

bool sa_hw_page_erase(void) {
  return ch58x_flash_erase4k((uint32_t)_sa_page - FLASH_BASE);
}

bool sa_hw_page_write(const void *data, uint32_t len) {
  return ch58x_write_page(_sa_page, data, len);
}

bool sa_hw_wire_erase(void) {
  return ch58x_flash_erase4k((uint32_t)_sw_page - FLASH_BASE);
}

bool sa_hw_wire_write(const void *data, uint32_t len) {
  return ch58x_write_page(_sw_page, data, len);
}

// No finder pin is an AT32 32 kHz crystal pin here (PA10 / PA11 are refused
// in ch58x_pin_refused while the CH58x's own crystal runs)
bool sa_hw_lext(void) { return false; }

// The universal finder takes a few seconds: keep USB answering and the
// watchdog fed, about every millisecond
void sa_hw_finder_poll(void) {
  static uint32_t last;
  const uint32_t now = ch58x_cycles();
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

// 5: behind the RongYuan boot of the WCH boards (3151:5057). Not
// SOUL_VENDOR_RONGYUAN (2), which the program reads as the AT32 RY5088
// updater.
#define SOUL_VENDOR_RY_WCH 5
uint8_t sa_hw_vendor(void) { return SOUL_VENDOR_RY_WCH; }

void sa_hw_leave(uint8_t mode) {
  // 1: going back to the stock firmware: the wiring goes first. 0 and 2
  // (there is no other recovery mode a program can start here): the
  // RongYuan boot, Soul's pages kept (the PC copies them into the update)
  if (mode == 1)
    sa_hw_page_erase();
  board_enter_bootloader();
}

uint16_t sa_hw_flash_kb(void) { return (uint16_t)(CH58X_CODE_FLASH / 1024); }

#endif
