/*
 * HPM5300 board: clocks, USB, interrupts, reset, the ROM ISP and IDs.
 *
 * Clock set-up follows HPMicro's own HPM5300 EVK (hpm_sdk boards/hpm5300evk
 * board.c / clock.c, BSD-3): PLL0 at 960 MHz, CPU at 480 MHz, AHB at 160
 * MHz, the machine timer on the 24 MHz crystal oscillator. USB0 has its own
 * high-speed PHY, which needs the 24 MHz crystal.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "eeconfig.h"
#include "tusb.h"
#include "usb_poll.h"
#if defined(SOUL_AT32_UNIVERSAL)
#include "soul_at32.h"
#include "soul_at32_hw.h"
#endif

#include "hpm_clock_drv.h"
#include "hpm_common.h"
#include "hpm_csr_drv.h"
#include "hpm_interrupt.h"
#include "hpm_l1c_drv.h"
#include "hpm_pcfg_drv.h"
#include "hpm_pllctlv2_drv.h"
#include "hpm_romapi.h"
#include "hpm_soc.h"
#include "hpm_sysctl_drv.h"
#include "hpm_usb_drv.h"
#if defined(SOUL_SPARKLINK)
#include "sparklink.h"
#endif

//--------------------------------------------------------------------+
// Clocks
//--------------------------------------------------------------------+

static bool board_xtal_ok;

static void board_clock_init(void) {
  // Straight from reset the CPU runs on the 24 MHz reference: give the
  // crystal ~9 ms to start, then take the chip's clock preset
  if (clock_get_frequency(clock_cpu0) == PLLCTL_SOC_PLL_REFCLK_FREQ) {
    pllctlv2_xtal_set_rampup_time(HPM_PLLCTLV2, 32UL * 1000UL * 9U);
    sysctl_clock_set_preset(HPM_SYSCTL, 2);
  }
  clock_add_to_group(clock_cpu0, 0);
  clock_add_to_group(clock_ahb, 0);
  clock_add_to_group(clock_lmm0, 0);
  clock_add_to_group(clock_mchtmr0, 0);
  clock_add_to_group(clock_rom, 0);
  clock_add_to_group(clock_gpio, 0);
  clock_add_to_group(clock_hdma, 0);
  clock_add_to_group(clock_xpi0, 0);
  clock_connect_group_to_cpu(0, 0);
  // 480 MHz needs the core supply at 1.275 V (the chip's own DCDC)
  pcfg_dcdc_set_voltage(HPM_PCFG, 1275);
  sysctl_config_cpu0_domain_clock(HPM_SYSCTL, clock_source_pll0_clk0, 2, 3);
  pllctlv2_init_pll_with_freq(HPM_PLLCTLV2, PLLCTLV2_PLL_PLL0, 960000000);
  pllctlv2_set_postdiv(HPM_PLLCTLV2, PLLCTLV2_PLL_PLL0, pllctlv2_clk0, pllctlv2_div_1p0);
  pllctlv2_set_postdiv(HPM_PLLCTLV2, PLLCTLV2_PLL_PLL0, pllctlv2_clk1, pllctlv2_div_1p6);
  pllctlv2_set_postdiv(HPM_PLLCTLV2, PLLCTLV2_PLL_PLL0, pllctlv2_clk2, pllctlv2_div_2p4);
  clock_set_source_divider(clock_mchtmr0, clk_src_osc24m, 1);
  clock_update_core_clock();
  board_xtal_ok = pllctlv2_xtal_is_stable(HPM_PLLCTLV2) &&
                  pllctlv2_xtal_is_enabled(HPM_PLLCTLV2);
}

//--------------------------------------------------------------------+
// USB
//--------------------------------------------------------------------+

// The pin group in the flash's option block (the stock firmware's own, which
// the Soul HE program keeps): group 2 is the flash inside the HPM53x1
// package. Only then are PA24 / PA25 free to carry USB D+ / D- (QFN48 and
// LQFP64 bond USB there); with the flash on group 1 they are its pins.
static bool board_flash_in_package(void) {
  const volatile uint32_t *opt = (const volatile uint32_t *)0x80000400u;
  return (opt[0] >> 16) == 0xFCF9u && (opt[0] & 0xFu) >= 2u &&
         ((opt[2] >> 12) & 0xFu) == 1u;
}

static void board_usb_init(void) {
  if (board_flash_in_package()) {
    HPM_IOC->PAD[IOC_PAD_PA24].FUNC_CTL = IOC_PAD_FUNC_CTL_ANALOG_MASK;
    HPM_IOC->PAD[IOC_PAD_PA25].FUNC_CTL = IOC_PAD_FUNC_CTL_ANALOG_MASK;
  }
  clock_add_to_group(clock_usb0, 0);
  // The PHY's 45 Ohm pull-downs off; VBUS taken as present (small packages
  // have no VBUS pin, and a keyboard is powered by the bus it talks on)
  usb_phy_disable_dp_dm_pulldown(HPM_USB0);
  usb_phy_using_internal_vbus(HPM_USB0);
}

#if defined(SA_CHAIN)
void hpm_adc_irq(void);
#endif
// External interrupts, from the trap handler (startup.c)
void hpm_irq(uint32_t irq) {
  if (irq == IRQn_USB0)
    tud_int_handler(0);
#if defined(SA_CHAIN)
  else if (irq == IRQn_ADC0)
    hpm_adc_irq(); // soul_hpm_hw.c
#endif
}

uint8_t board_usb_rhport(void) { return 0; }

//--------------------------------------------------------------------+
// Polling rate report (Soul AT32 key finder INFO)
//--------------------------------------------------------------------+

static uint32_t board_loops, board_loops_since;
static uint16_t board_loops_rate;

static void board_count_loop(void) {
  board_loops++;
  if (timer_elapsed(board_loops_since) >= 1000) {
    board_loops_rate = board_loops > 0xFFFF ? 0xFFFF : (uint16_t)board_loops;
    board_loops = 0;
    board_loops_since = timer_read();
  }
}

#if defined(SOUL_AT32_UNIVERSAL)
uint8_t sa_hw_usb_port(void) { return SA_USB_HS; }

bool sa_hw_hext(void) { return board_xtal_ok; }

// No 32 kHz crystal pins in Soul's pin map on this chip
bool sa_hw_lext(void) { return false; }

void sa_hw_usb_rate(uint8_t *out) {
  const bool hs = tud_speed_get() == TUSB_SPEED_HIGH;
  out[0] = hs ? 2 : 1;
  out[1] = usb_poll_khz(hs, eeconfig->options.high_polling_rate_enabled,
                        eeconfig->options.poll_slower);
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}
#endif

//--------------------------------------------------------------------+
// Board API
//--------------------------------------------------------------------+

void board_init(void) {
  disable_global_irq(CSR_MSTATUS_MIE_MASK);
#if defined(SOUL_SPARKLINK)
  // SparkLink's bootloader ran first: its data cache (if it left it on) is
  // written back and turned off, as this program expects; then the start
  // is armed before anything else can go wrong (sparklink.c)
  if (l1c_dc_is_enabled()) {
    l1c_dc_flush_all();
    l1c_dc_disable();
  }
  spark_start();
#endif
  // Instruction cache on (the program runs from flash); the data cache stays
  // off: data lives in DLM, which is not cached, and flash read back after
  // a write must show the new bytes
  l1c_ic_enable();
  board_clock_init();
  board_usb_init();
  // PLIC: nothing pending from before, every source off until a driver
  // turns its own on, threshold 0
  intc_m_set_threshold(0);
  for (uint32_t i = 0; i < 4; i++)
    *(volatile uint32_t *)(HPM_PLIC_BASE + HPM_PLIC_ENABLE_OFFSET + (i << 2)) = 0;
  intc_set_irq_priority(IRQn_USB0, 1);
  enable_irq_from_intc();
  enable_global_irq(CSR_MSTATUS_MIE_MASK);
}

void board_error_handler(void) {
  disable_global_irq(CSR_MSTATUS_MIE_MASK);
  while (1)
    ;
}

void board_task(void) {
  board_count_loop();
#if defined(SOUL_SPARKLINK)
  spark_task();
#endif
}

void board_reset(void) {
  disable_global_irq(CSR_MSTATUS_MIE_MASK);
  HPM_PPOR->RESET_ENABLE |= 1u << 31; // software reset source
  HPM_PPOR->SOFTWARE_RESET = 1000;    // in 1000 / 24 MHz
  while (1)
    ;
}

// The chip's ROM ISP over USB HID (34B7:0005 unless the maker changed it in
// OTP): the way Soul goes on and comes off. It sits in mask ROM, so nothing
// a firmware writes can break it. Asked through the ROM's own API.
// Behind SparkLink's bootloader, update mode is SparkLink's updater
// (sparklink.c) and the ROM ISP is only LEAVE 2.
#if defined(SOUL_SPARKLINK)
void board_enter_bootloader(void) { spark_enter_updater(); }

void hpm_enter_rom_isp(void) {
#else
void board_enter_bootloader(void) {
#endif
  tud_disconnect();
  const uint32_t t = timer_read();
  while (timer_elapsed(t) < 20)
    ;
  disable_global_irq(CSR_MSTATUS_MIE_MASK);
  intc_m_disable_irq(IRQn_USB0);
  api_boot_arg_t arg = {
      .index = 0,
      .peripheral = API_BOOT_PERIPH_USBHID,
      .src = API_BOOT_SRC_ISP,
      .tag = API_BOOT_TAG,
  };
  rom_enter_bootloader(&arg);
  // Only if the ROM refused: start again
  board_reset();
}

uint32_t board_serial(char *buf) {
  // The chip's 128-bit UUID (OTP words 88..91, read from their shadow)
  for (uint32_t w = 0; w < 4; w++) {
    const uint32_t v = HPM_OTP->SHADOW[88 + w];
    for (uint32_t i = 0; i < 8; i++)
      buf[w * 8 + i] = M_HEX((v >> (28 - 4 * i)) & 0xF);
  }
  return 32;
}

uint32_t board_cycle_count(void) { return read_csr(CSR_MCYCLE); }

#if defined(BOARD_HAS_READ_MEMORY)
bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  // The flash only (1 MB at 0x80000000): reads there never fault
  const uint32_t start = 0x80000000u, end = start + FLASH_SIZE;
  if (addr < start || addr >= end || len > end - addr)
    return false;
  memcpy(out, (const void *)addr, len);
  return true;
}
#endif

//--------------------------------------------------------------------+
// TinyUSB Callbacks
//--------------------------------------------------------------------+

void tud_suspend_cb(bool remote_wakeup_en) { (void)remote_wakeup_en; }

void tud_resume_cb(void) {}
