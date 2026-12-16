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
#if defined(SOUL_AT32_VENDOR)
#include "soul_vendor.h"
#endif

// Ports A..D and F (the AT32F405 has no port E; F holds the crystal on
// PF0 / PF1 and, on RongYuan boards, a sensor power switch on PF4..PF7)
static gpio_type *const sa_ports[8] = {GPIOA, GPIOB, GPIOC, GPIOD, GPIOD, GPIOF, GPIOF, GPIOF};

static gpio_type *sa_port(uint8_t pin) { return sa_ports[(pin / 16) & 7]; }

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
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
  gpio->pull = (gpio->pull & ~(3u << (n * 2))) | (pull << (n * 2));
  gpio->cfgr = (gpio->cfgr & ~(3u << (n * 2))) | (iomc << (n * 2));
}

void sa_hw_pin_write(uint8_t pin, bool level) {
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

bool sa_hw_drive_test(uint8_t pin, bool level) {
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
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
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

static void sa_adc_init(void) {
  adc_base_config_type base;
  crm_periph_clock_enable(CRM_ADC1_PERIPH_CLOCK, TRUE);
  adc_clock_div_set(ADC_DIV_8);
  adc_reset(ADC1);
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
  adc_ordinary_channel_set(ADC1, (adc_channel_select_type)channel, 1,
                           ADC_NUM_SAMPLE_CYCLES);
  adc_ordinary_software_trigger_enable(ADC1, TRUE);
  uint32_t guard = 100000;
  while (adc_flag_get(ADC1, ADC_CCE_FLAG) == RESET && --guard)
    ;
  return adc_ordinary_conversion_data_get(ADC1);
}

extern const uint8_t _sa_page[];
// The SOULWIRE page, right after the wiring block page (linker script)
extern const uint8_t _sw_page[];

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)_sa_page; }
const uint8_t *sa_hw_wire_page(void) { return _sw_page; }

static uint32_t sa_page_sector(const uint8_t *page) {
  return ((uint32_t)page - FLASH_BASE) / FLASH_SECTOR_SIZE;
}

static bool sa_write_page(const uint8_t *page, const void *data, uint32_t len) {
  static uint32_t words[SA_PAGE_SIZE / 4];
  if (len > SA_PAGE_SIZE)
    return false;
  memset(words, 0xFF, sizeof(words));
  memcpy(words, data, len);
  return flash_erase(sa_page_sector(page)) &&
         flash_write((uint32_t)page - FLASH_BASE, words, (len + 3) / 4);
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

void sa_hw_after_commit(const sa_block_t *b) {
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

uint16_t sa_hw_flash_kb(void) {
  const uint16_t kb = *(const volatile uint16_t *)0x1FFFF7E0;
  return (kb == 0 || kb == 0xFFFF) ? 0 : kb;
}

#endif
