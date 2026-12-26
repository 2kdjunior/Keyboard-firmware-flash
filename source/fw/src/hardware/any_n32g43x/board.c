/*
 * Nations N32G43x board layer of the movable Soul: nothing about the board is
 * known beforehand (docs/ANY-CHIP.md).
 *
 * USB needs 48 MHz. A crystal does that, but which one is it? The maker's
 * bootloader ran USB before us, so its clock settings say it (48 MHz *
 * divider / multiplier); the PC side can also fill it in
 * (soul_any_cfg.hse_hz). Without that answer the 16 MHz oscillator runs the
 * PLL with the USB in its crystal-less mode, which follows the PC's frames. A
 * PC that stays silent for 2 s: the next start takes another source.
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "any_chip.h"
#include "eeconfig.h"
#include "soul_any.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "tusb.h"

uint32_t SystemCoreClock = F_CPU;

static uint32_t n32_left_cfg; // the bootloader's
static bool n32_left;
static uint32_t n32_hse; // the crystal, 0: none used

uint8_t sa_hw_usb_port(void) { return SA_USB_FS; }
bool sa_hw_hext(void) { return n32_hse != 0; }
uint8_t sa_hw_vendor(void) { return SOUL_VENDOR_ANY; }

//--------------------------------------------------------------------+
// Reset state, watchdog, backup registers (src/soul_any_start.c)
//--------------------------------------------------------------------+

void any_hw_feed(void) { IWDG->KEY = 0xAAAA; }

static void n32_until(volatile uint32_t *r, uint32_t mask, uint32_t want) {
  for (uint32_t i = 0; (*r & mask) != want && i < 200000; i++)
    if ((i & 0xFFFu) == 0)
      any_hw_feed();
}

void any_hw_quiesce(void) {
  if (!n32_left) {
    n32_left_cfg = RCC->CFG;
    n32_left = true;
  }
  SysTick->CTRL = 0;
  // D+ pull-up off: the PC sees a new device
  *(volatile uint32_t *)0x40001824u &= ~(1u << 25);
  RCC->CTRL |= RCC_CTRL_HSIEN;
  n32_until(&RCC->CTRL, RCC_CTRL_HSIRDF, RCC_CTRL_HSIRDF);
  RCC->CFG = (RCC->CFG & ~RCC_CFG_SCLKSW) | 1u; // HSI
  n32_until(&RCC->CFG, RCC_CFG_SCLKSTS, 4u);
  RCC->CTRL &= ~(RCC_CTRL_PLLEN | RCC_CTRL_HSEEN);
  n32_until(&RCC->CTRL, RCC_CTRL_PLLRDF, 0);
  RCC->CFG = 1u;
  RCC->CLKINT = 0x009F0000u;
  RCC->APB1PRST = 0xFFFFFFFFu;
  RCC->APB1PRST = 0;
  RCC->APB2PRST = 0xFFFFFFFFu;
  RCC->APB2PRST = 0;
}

void any_hw_reset_cause(bool *power_on, bool *wdt) {
  const uint32_t f = RCC->CTRLSTS;
  RCC->CTRLSTS |= RCC_CTRLSTS_RMRSTF;
  *power_on = (f & RCC_CTRLSTS_PORRSTF) != 0;
  *wdt = (f & (RCC_CTRLSTS_IWDGRSTF | RCC_CTRLSTS_WWDGRSTF)) != 0;
}

void any_hw_wdt_start(void) {
  IWDG->KEY = 0xCCCC;
  IWDG->KEY = 0x5555;
  IWDG->PREDIV = 4; // / 64: 6.5 s at 40 kHz
  IWDG->RELV = 4095;
  for (uint32_t i = 0; (IWDG->STS & 3u) && i < 200000; i++)
    ;
  IWDG->KEY = 0xAAAA;
}

void any_hw_backup_open(void) {
  RCC->APB1PCLKEN |= RCC_APB1PCLKEN_PWREN;
  (void)RCC->APB1PCLKEN;
  PWR->CTRL1 |= 1u << 8; // backup domain writes
}

// Backup registers 15..19 (makers use the first ones)
volatile uint32_t *any_hw_keep(uint32_t i) { return &RTC->BKP1R + 15 + i; }

//--------------------------------------------------------------------+
// Clocks
//--------------------------------------------------------------------+

// The crystal behind the clocks the maker's bootloader ran USB from
static uint32_t n32_from_left(void) {
  static const uint8_t usual[] = {8, 12, 16, 24, 6, 4};
  static const uint8_t div10[] = {15, 10, 20, 30};
  const uint32_t c = n32_left_cfg;
  if ((c & RCC_CFG_SCLKSTS) != 0xCu || !(c & RCC_CFG_PLLSRC))
    return 0;
  const uint32_t m = (c >> 18 & 15u) | (c >> 23 & 16u);
  const uint32_t mul = m == 15 ? 16 : m > 15 ? m + 1 : m + 2;
  const uint32_t hz = 4800000u * div10[c >> 22 & 3u] / mul * (c & RCC_CFG_PLLHSEPRES ? 2u : 1u);
  for (uint32_t i = 0; i < M_ARRAY_SIZE(usual); i++) {
    const uint32_t f = usual[i] * 1000000u, d = hz > f ? hz - f : f - hz;
    if (d < f / 300u)
      return f;
  }
  return 0;
}

static bool n32_pll(uint32_t hz, uint32_t src) {
  uint32_t pre = 0;
  if (F_CPU % hz || F_CPU / hz > 32) {
    pre = RCC_CFG_PLLHSEPRES;
    hz /= 2;
  }
  const uint32_t mul = hz ? F_CPU / hz : 0;
  if (mul < 2 || mul > 32 || hz * mul != F_CPU)
    return false;
  const uint32_t code = mul > 16 ? mul - 1u : mul - 2u;
  // Running from HSI; APB2 / 2, APB1 / 4, USB = PLL / 2
  RCC->CFG = 1u | RCC_CFG_APB2PRES_DIV2 | RCC_CFG_APB1PRES_DIV4 | (2u << 22) | src | pre |
             (code & 15u) << 18 | (code & 16u) << 23;
  RCC->CTRL |= RCC_CTRL_PLLEN;
  n32_until(&RCC->CTRL, RCC_CTRL_PLLRDF, RCC_CTRL_PLLRDF);
  if (RCC->CTRL & RCC_CTRL_PLLRDF)
    return true;
  RCC->CTRL &= ~RCC_CTRL_PLLEN;
  return false;
}

static void n32_clocks(void) {
  RCC->APB1PCLKEN |= RCC_APB1PCLKEN_PWREN;
  (void)RCC->APB1PCLKEN;
  if ((PWR->CTRL1 & PWR_CTRL1_MRSEL) == PWR_CTRL1_MRSEL2) // 1.1 V, for over 64 MHz
    PWR->CTRL1 |= PWR_CTRL1_MRSEL1;
  FLASH->AC = (FLASH->AC & ~FLASH_AC_LATENCY) | ((F_CPU - 1) / 32000000u);
  RCC->PLLHSIPRE &= ~(RCC_PLLHSIPRE_PLLHSIPRE | RCC_PLLHSIPRE_PLLSRCDIV);
  RCC->CFG3 &= ~0x180u;
  const uint32_t told = SOUL_ANY_CFG->hse_hz, known = told ? told : n32_from_left();
  bool ok = false;
  // In turn, a step further after every start no PC answered
  for (uint32_t i = 0, first = any_tries() % 3u; i < 3 && !ok; i++) {
    const uint32_t way = (first + i) % 3u, hz = way == 0 ? known : way == 2 ? 8000000u : 0;
    if (hz) {
      RCC->CTRL |= RCC_CTRL_HSEEN;
      n32_until(&RCC->CTRL, RCC_CTRL_HSERDF, RCC_CTRL_HSERDF);
      ok = (RCC->CTRL & RCC_CTRL_HSERDF) && n32_pll(hz, RCC_CFG_PLLSRC_HSE);
      n32_hse = ok ? hz : 0;
      if (!ok)
        RCC->CTRL &= ~RCC_CTRL_HSEEN;
    } else if (way == 1) {
      RCC->PLLHSIPRE |= RCC_PLLHSIPRE_PLLHSIPRE_HSI_DIV2;
      RCC->CFG3 |= 0x180u; // USB follows the PC's frames
      ok = n32_pll(8000000u, 0);
      if (!ok) {
        RCC->PLLHSIPRE &= ~RCC_PLLHSIPRE_PLLHSIPRE;
        RCC->CFG3 &= ~0x180u;
      }
    }
  }
  if (!ok)
    any_leave(SOUL_REQUEST_UPDATER, true);
  RCC->CFG = (RCC->CFG & ~RCC_CFG_SCLKSW) | RCC_CFG_SCLKSW_PLL;
  n32_until(&RCC->CFG, RCC_CFG_SCLKSTS, 0xCu);
}

//--------------------------------------------------------------------+
// The board API
//--------------------------------------------------------------------+

#define N32_USB_WAIT_MS 2000

static void n32_usb_watch(void) {
  static uint32_t since;
  static uint8_t state; // 0 not started, 1 waiting, 2 done
  if (state == 0) {
    since = timer_read();
    state = 1;
  } else if (state == 1 && tud_connected()) {
    state = 2;
  } else if (state == 1 && timer_elapsed(since) > N32_USB_WAIT_MS) {
    // Free of charge as long as there may be no PC at all (a charger): the
    // rounds with one count (soul_usb_next)
    any_set_tries((any_tries() + 1u) & 0xFFu);
    any_usb_retry(soul_usb_next(any_usb_taken() | SOUL_USB_SECOND, 1, true));
  }
}

static uint32_t board_loops, board_loops_since;
static uint16_t board_loops_rate;

void sa_hw_usb_rate(uint8_t *out) {
  out[0] = 1;
  out[1] = 1; // full speed: 1000 Hz
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}

void board_init(void) {
  any_hw_quiesce();
  any_rescue_start(); // may leave for the updater
  RCC->APB2PCLKEN |= RCC_APB2PCLKEN_AFIOEN | RCC_APB2PCLKEN_IOPAEN | RCC_APB2PCLKEN_IOPBEN |
                     RCC_APB2PCLKEN_IOPCEN | RCC_APB2PCLKEN_IOPDEN;
  (void)RCC->APB2PCLKEN;
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;
  n32_clocks();
  NVIC_SetPriorityGrouping(3);
  RCC->APB1PCLKEN |= RCC_APB1PCLKEN_USBEN;
  (void)RCC->APB1PCLKEN;
  __enable_irq();
}

void board_task(void) {
  any_rescue_task();
  n32_usb_watch();
  board_loops++;
  if (timer_elapsed(board_loops_since) >= 1000) {
    board_loops_rate = board_loops > 0xFFFF ? 0xFFFF : (uint16_t)board_loops;
    board_loops = 0;
    board_loops_since = timer_read();
  }
}

void board_error_handler(void) { any_leave(SOUL_REQUEST_UPDATER, true); }

void board_reset(void) { NVIC_SystemReset(); }

void board_enter_bootloader(void) { any_leave(SOUL_REQUEST_UPDATER, true); }

void sa_hw_leave(uint8_t mode) {
  // 1 = going back to stock: Soul's own settings go first; 2 = the chip's own
  // recovery mode
  any_leave(mode == 2 ? SOUL_REQUEST_ROM : SOUL_REQUEST_UPDATER, mode != 1);
}

uint32_t board_serial(char *buf) {
  for (uint32_t i = 0; i < 12; i++) {
    const uint8_t x = *(const volatile uint8_t *)(UID_BASE + i);
    buf[i * 2] = M_HEX(x >> 4);
    buf[i * 2 + 1] = M_HEX(x & 0x0F);
  }
  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

uint16_t sa_hw_flash_kb(void) {
  return (uint16_t)((*(const volatile uint32_t *)0xE0042000u >> 16 & 15u) * 32u);
}

bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  const uint32_t kb = sa_hw_flash_kb();
  const struct {
    uint32_t start, end;
  } r[] = {
      {0x08000000u, 0x08000000u + (kb && kb <= 128 ? kb : 128) * 1024},
      {0x1FFFF7C0u, 0x1FFFF820u}, // unique IDs, chip ID, option bytes
  };
  for (uint32_t i = 0; i < M_ARRAY_SIZE(r); i++) {
    if (addr < r[i].start || addr >= r[i].end || len > r[i].end - addr)
      continue;
    memcpy(out, (const void *)addr, len);
    return true;
  }
  return false;
}

void USB_HP_IRQHandler(void) { tud_int_handler(0); }
void USB_LP_IRQHandler(void) { tud_int_handler(0); }
void USBWakeUp_IRQHandler(void) { tud_int_handler(0); }
