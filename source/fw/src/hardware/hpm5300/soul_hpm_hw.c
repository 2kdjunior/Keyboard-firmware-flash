/*
 * Soul HPM: the Soul AT32 key finder and scan (src/soul_at32.c, unchanged)
 * on an HPMicro HPM5300. See include/soul_at32_hw.h for what this provides
 * and docs/HPM.md for the plain-words version.
 *
 * Pin ids. soul_at32.c and the Soul HE program speak in AT32F405 pin ids
 * (port * 16 + pin, ADC channel c on a fixed AT32 pin). This file maps each
 * of those ids to one HPM5300 pad, so the key finder, its safety rules and
 * the program's screens work unchanged:
 *
 *  - The 16 ADC inputs: AT32 channel c's pin id stands for the HPM pad of
 *    ADC0 channel c (PB08..PB15 = channels 0..7, PB00..PB07 = 8..15).
 *  - Plain pins: the remaining usable AT32 ids, in order, stand for PA00,
 *    PA01 and PA09..PA23 (hpm_pins[] below; app/hpmpins.mjs shows the HPM
 *    names to the owner).
 *  - Never touched (no id maps to them): PA02 / PA03 (the BOOT straps),
 *    PA04..PA08 (JTAG), PA24..PA31 and port X (the flash bus and, on small
 *    packages, USB D+ / D-), port Y (USB ID / power pins, the always-on
 *    domain). An AT32 id with no HPM pad reads low and ignores every mode,
 *    so the finder sees a pin held low and never uses it.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_UNIVERSAL)

#include "hardware/hardware.h"

#include "commands.h"
#include "eeconfig.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"
#if defined(SOUL_SPARKLINK)
#include "sparklink.h"
#endif

#include "hpm_adc16_drv.h"
#include "hpm_clock_drv.h"
#include "hpm_csr_drv.h"
#include "hpm_interrupt.h"
#include "hpm_soc.h"

#define HPM_NONE 0xFF
#define HPM_PA(n) ((uint8_t)(n))
#define HPM_PB(n) ((uint8_t)(32 + (n)))

// AT32 pin id (0..95) -> HPM IOC pad (PA n = n, PB n = 32 + n), HPM_NONE.
// Filled at first use from the two tables below.
static uint8_t hpm_pad[96];
static bool hpm_pad_ready;

// The AT32 ids of ADC channels 0..15 (as src/soul_at32.c sa_adc_pin[])
static const uint8_t hpm_at32_adc_id[16] = {
    SA_PIN(0, 0), SA_PIN(0, 1), SA_PIN(0, 2), SA_PIN(0, 3),
    SA_PIN(0, 4), SA_PIN(0, 5), SA_PIN(0, 6), SA_PIN(0, 7),
    SA_PIN(1, 0), SA_PIN(1, 1), SA_PIN(2, 0), SA_PIN(2, 1),
    SA_PIN(2, 2), SA_PIN(2, 3), SA_PIN(2, 4), SA_PIN(2, 5),
};

// The plain (non-ADC) AT32 ids the finder may use with a high-speed USB
// link and no 32 kHz crystal (soul_at32.c sa_pin_free), in order, and the
// HPM pads they stand for. Keep in step with app/hpmpins.mjs.
static const uint8_t hpm_at32_plain_id[] = {
    SA_PIN(0, 8),  SA_PIN(0, 9),  SA_PIN(0, 10), SA_PIN(0, 11), SA_PIN(0, 12),
    SA_PIN(0, 15), SA_PIN(1, 2),  SA_PIN(1, 3),  SA_PIN(1, 4),  SA_PIN(1, 5),
    SA_PIN(1, 6),  SA_PIN(1, 7),  SA_PIN(1, 8),  SA_PIN(1, 9),  SA_PIN(1, 10),
    SA_PIN(1, 11), SA_PIN(1, 12),
};
static const uint8_t hpm_plain_pad[] = {
    HPM_PA(0),  HPM_PA(1),  HPM_PA(9),  HPM_PA(10), HPM_PA(11), HPM_PA(12),
    HPM_PA(13), HPM_PA(14), HPM_PA(15), HPM_PA(16), HPM_PA(17), HPM_PA(18),
    HPM_PA(19), HPM_PA(20), HPM_PA(21), HPM_PA(22), HPM_PA(23),
};
_Static_assert(sizeof(hpm_at32_plain_id) == sizeof(hpm_plain_pad), "pin tables");

// ADC0 channel c's pad
static uint8_t hpm_adc_pad(uint8_t c) {
  return c < 8 ? HPM_PB(8 + c) : HPM_PB(c - 8);
}

static void hpm_pads_init(void) {
  memset(hpm_pad, HPM_NONE, sizeof(hpm_pad));
  for (uint8_t c = 0; c < 16; c++)
    hpm_pad[hpm_at32_adc_id[c]] = hpm_adc_pad(c);
  for (uint32_t i = 0; i < sizeof(hpm_plain_pad); i++)
    hpm_pad[hpm_at32_plain_id[i]] = hpm_plain_pad[i];
  hpm_pad_ready = true;
}

// The HPM pad of an AT32 pin id, HPM_NONE when there is none
uint8_t hpm_pin_pad(uint8_t pin) {
  if (!hpm_pad_ready)
    hpm_pads_init();
  return pin < sizeof(hpm_pad) ? hpm_pad[pin] : HPM_NONE;
}

//--------------------------------------------------------------------+
// Pins
//--------------------------------------------------------------------+

// GPIO0 port (0 = A, 1 = B) and bit of a pad
#define HPM_PORT(pad) ((pad) / 32u)
#define HPM_BIT(pad) (1u << ((pad) % 32u))

// Pull resistor strength 1 (47 kOhm; the AT32F405's are ~40 kOhm, which the
// finder's rules were made for) [encoding from the HPMicro IOC register
// description: 0 100k, 1 47k, 2 22k]
#define HPM_PULL_STRENGTH 1u

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  const uint8_t pad = hpm_pin_pad(pin);
  if (pad == HPM_NONE)
    return;
  const uint32_t port = HPM_PORT(pad), bit = HPM_BIT(pad);
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    HPM_GPIO0->DO[port].SET = bit;
  else if (mode == SA_MODE_LOW)
    HPM_GPIO0->DO[port].CLEAR = bit;
  uint32_t ctl = HPM_IOC->PAD[pad].PAD_CTL &
                 ~(IOC_PAD_PAD_CTL_PE_MASK | IOC_PAD_PAD_CTL_PS_MASK |
                   IOC_PAD_PAD_CTL_KE_MASK | IOC_PAD_PAD_CTL_OD_MASK |
                   IOC_PAD_PAD_CTL_PRS_MASK);
  ctl |= IOC_PAD_PAD_CTL_PRS_SET(HPM_PULL_STRENGTH);
  if (mode == SA_MODE_PULL_UP)
    ctl |= IOC_PAD_PAD_CTL_PE_MASK | IOC_PAD_PAD_CTL_PS_MASK;
  else if (mode == SA_MODE_PULL_DOWN)
    ctl |= IOC_PAD_PAD_CTL_PE_MASK;
  HPM_IOC->PAD[pad].PAD_CTL = ctl;
  // GPIO function (alt 0), or the analog switch for an ADC input
  HPM_IOC->PAD[pad].FUNC_CTL =
      mode == SA_MODE_ANALOG ? IOC_PAD_FUNC_CTL_ANALOG_MASK : 0u;
  if (mode == SA_MODE_LOW || mode == SA_MODE_HIGH)
    HPM_GPIO0->OE[port].SET = bit;
  else
    HPM_GPIO0->OE[port].CLEAR = bit;
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  const uint8_t pad = hpm_pin_pad(pin);
  if (pad == HPM_NONE)
    return;
  if (level)
    HPM_GPIO0->DO[HPM_PORT(pad)].SET = HPM_BIT(pad);
  else
    HPM_GPIO0->DO[HPM_PORT(pad)].CLEAR = HPM_BIT(pad);
}

bool sa_hw_pin_read(uint8_t pin) {
  const uint8_t pad = hpm_pin_pad(pin);
  if (pad == HPM_NONE)
    return false;
  return (HPM_GPIO0->DI[HPM_PORT(pad)].VALUE & HPM_BIT(pad)) != 0;
}

static inline uint32_t hpm_cycles(void) { return read_csr(CSR_MCYCLE); }

#define HPM_CYCLES_PER_US (F_CPU / 1000000u)

static void hpm_wait_cycles(uint32_t cycles) {
  const uint32_t start = hpm_cycles();
  while (hpm_cycles() - start < cycles)
    ;
}

bool sa_hw_drive_test(uint8_t pin, bool level) {
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t mstatus = disable_global_irq(CSR_MSTATUS_MIE_MASK);
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  hpm_wait_cycles(HPM_CYCLES_PER_US);
  const bool got = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  restore_global_irq(mstatus);
  return got == level;
}

// Same contract as the AT32F405 version (soul_at32_hw.c)
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t mstatus = disable_global_irq(CSR_MSTATUS_MIE_MASK);
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  hpm_wait_cycles(HPM_CYCLES_PER_US);
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    hpm_wait_cycles(settle_us * HPM_CYCLES_PER_US);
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
  restore_global_irq(mstatus);
  return ok;
}

void sa_hw_delay_us(uint32_t us) {
  // In steps of a millisecond: the cycle counter wraps every ~9 s
  while (us > 1000) {
    hpm_wait_cycles(1000u * HPM_CYCLES_PER_US);
    us -= 1000;
  }
  hpm_wait_cycles(us * HPM_CYCLES_PER_US);
}

//--------------------------------------------------------------------+
// ADC
//--------------------------------------------------------------------+

static bool sa_adc_ready;

static void sa_adc_init(void) {
  // ADC0 clocked from AHB (160 MHz) / 4 = 40 MHz (the ADC16 takes <= 50)
  clock_set_adc_source(clock_adc0, clk_adc_src_ahb0);
  clock_add_to_group(clock_adc0, 0);
  adc16_config_t cfg;
  adc16_get_default_config(&cfg);
  // Full 16-bit conversions, scaled to 12 bits below: the result's
  // alignment at lower resolutions is not documented in hpm_sdk
  cfg.res = adc16_res_16_bits;
  cfg.conv_mode = adc16_conv_mode_oneshot;
  cfg.adc_clk_div = adc16_clock_divider_4;
  cfg.sel_sync_ahb = true;
  // A one-shot read waits on the bus for its own conversion
  cfg.wait_dis = false;
  adc16_init(HPM_ADC0, &cfg);
  adc16_channel_config_t ch;
  adc16_get_channel_default_config(&ch);
  ch.sample_cycle = HPM_ADC_SAMPLE_CYCLES;
  for (uint8_t c = 0; c < 16; c++) {
    ch.ch = c;
    adc16_init_channel(HPM_ADC0, &ch);
  }
  sa_adc_ready = true;
}

uint16_t sa_hw_adc(uint8_t channel) {
  if (channel >= 16)
    return 0;
  if (!sa_adc_ready)
    sa_adc_init();
  uint16_t v = 0;
  adc16_get_oneshot_result(HPM_ADC0, channel, &v);
  return (uint16_t)(v >> 4);
}

//--------------------------------------------------------------------+
// Soul's pages
//--------------------------------------------------------------------+

#define FLASH_BASE 0x80000000u

extern const uint8_t _sa_page[];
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

// The finder takes a few seconds: keep USB answering about every ms
void sa_hw_finder_poll(void) {
  static uint32_t last;
  const uint32_t now = hpm_cycles();
  if (now - last < F_CPU / 1000u)
    return;
  last = now;
  board_task();
  tud_task();
  command_task();
}

void sa_hw_after_commit(const sa_block_t *b) {
  // As on the AT32F405: settings back to defaults, the default keymap and
  // Key Print pairs from the block, the travel the finder measured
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

#if defined(SOUL_SPARKLINK)
// Behind SparkLink's XS117 bootloader (sparklink.c)
uint8_t sa_hw_vendor(void) { return SOUL_VENDOR_SPARKLINK; }

void sa_hw_leave(uint8_t mode) {
  // 0 SparkLink's updater, 1 the same with Soul's wiring page wiped (back
  // to stock: the program then writes the stock file, or just restarts and
  // the bootloader puts its backup copy back), 2 the chip's ROM ISP
  if (mode == 2)
    hpm_enter_rom_isp();
  if (mode == 1)
    sa_hw_page_erase();
  spark_enter_updater();
}
#else
// Installed through the chip's ROM ISP, not behind a maker's updater
uint8_t sa_hw_vendor(void) { return 0; }

void sa_hw_leave(uint8_t mode) {
  // 1 = going back to stock: Soul's wiring page goes first. The way out is
  // always the chip's ROM ISP (board_enter_bootloader).
  if (mode == 1)
    sa_hw_page_erase();
  board_enter_bootloader();
}
#endif

uint16_t sa_hw_flash_kb(void) { return FLASH_SIZE / 1024u; }

#endif
