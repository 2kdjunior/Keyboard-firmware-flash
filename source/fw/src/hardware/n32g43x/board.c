/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

// Nations N32G43x board: clocks (96 MHz), the full-speed USB device, the
// watchdog, the safety net and the way back to the maker's update mode,
// IDs and read-back. Register-level, with names and values from Nations'
// N32G43x SDK (BSD-style licence: n32g43x.h, system_n32g43x.c SetSysClock,
// usb_regs.h). See docs/MCHOSE.md.
//
// NOT tried on a chip: built and checked in the emulator only.

#include "hardware/hardware.h"

#include "eeconfig.h"
#include "n32g43x.h"
#include "soul_at32.h"
#include "tusb.h"
#include "usb_poll.h"

_Static_assert(F_CPU == 96000000, "board_clock_init sets 96 MHz");

// Words at the top of RAM that survive a reset (linker/n32g43x-mchose.ld)
extern uint32_t _board_rescue[];
#define BOARD_RESCUE_MAGIC_WORD _board_rescue[0]
#define BOARD_WATCHDOG_RESETS _board_rescue[1]
#define BOARD_BOOT_COUNT _board_rescue[2]
#define BOARD_RESCUE_MAGIC 0x4E333247u // "N32G"

__attribute__((noreturn, long_call)) void n32g_erase_app_and_reset(bool all);

uint32_t SystemCoreClock = HSI_VALUE;
static bool board_hse_ok;
static uint32_t board_reset_flags;

static void board_wdt_feed(void) { IWDG->KEY = 0xAAAA; }

/**
 * @brief Back to the maker's update mode
 *
 * The maker's bootloader has no mailbox we know of. It is entered by erasing
 * the first page of this program (its vector table): MCHOSE's sister
 * bootloader (Luminkey Magger60, the same update protocol byte for byte)
 * stays in update mode when the app's stack pointer or reset address is not
 * valid [likely for the Ace 60, docs/MCHOSE.md]. Never the bootloader. With
 * `all` (going back to the maker's firmware) the whole program and Soul's
 * pages go too, so the maker's firmware later finds its settings pages
 * blank, not Soul's code. Soul or the maker's firmware is then installed
 * again through the maker's update mode.
 */
__attribute__((noreturn)) static void board_rescue_ex(bool all) {
  __disable_irq();
  BOARD_RESCUE_MAGIC_WORD = 0;
  board_wdt_feed();
  n32g_erase_app_and_reset(all); // resets the chip
}

__attribute__((noreturn)) static void board_rescue(void) { board_rescue_ex(false); }

// sa_hw_leave(1): back to the maker's firmware (soul_n32g_hw.c)
void n32g_leave_to_stock(void) { board_rescue_ex(true); }

/**
 * @brief Bring the chip back to its reset state
 *
 * The maker's bootloader starts this firmware with its own clocks and maybe
 * its USB and interrupts running.
 */
static void board_quiesce(void) {
  SysTick->CTRL = 0;
  for (uint32_t i = 0; i < 8; i++) {
    NVIC->ICER[i] = 0xFFFFFFFF;
    NVIC->ICPR[i] = 0xFFFFFFFF;
  }
  // D+ pull-up off and the USB device reset: the host sees a new device
  *(volatile uint32_t *)0x40001824u &= ~(1u << 25);
  RCC->APB1PRST |= RCC_APB1PCLKEN_USBEN;
  RCC->APB1PRST &= ~RCC_APB1PCLKEN_USBEN;
  board_wdt_feed();
}

/**
 * @brief Count this start, the safety net, and the watchdog
 *
 * The watchdog may already run (started by the maker's bootloader). Soul
 * sets its own timeout either way. A start after BOARD_RESCUE_MAX_WATCHDOG
 * watchdog resets in a row (Soul hung each time) goes back to the maker's
 * update mode. A start without USB is NOT counted: the keyboard may be on a
 * charger or a switch box.
 */
static void board_rescue_init(void) {
  board_reset_flags = RCC->CTRLSTS;
  RCC->CTRLSTS |= RCC_CTRLSTS_RMRSTF;

  const bool power_on = board_reset_flags & RCC_CTRLSTS_PORRSTF;
  const bool counters_valid = !power_on && BOARD_RESCUE_MAGIC_WORD == BOARD_RESCUE_MAGIC;
  if (!counters_valid) {
    BOARD_RESCUE_MAGIC_WORD = BOARD_RESCUE_MAGIC;
    BOARD_WATCHDOG_RESETS = 0;
    BOARD_BOOT_COUNT = 0;
  }
  BOARD_BOOT_COUNT++;
  if (counters_valid && (board_reset_flags & RCC_CTRLSTS_IWDGRSTF))
    BOARD_WATCHDOG_RESETS++;
  if (BOARD_WATCHDOG_RESETS >= BOARD_RESCUE_MAX_WATCHDOG)
    board_rescue();

  // LSI (about 40 kHz) / 32: about 0.8 ms per count
  _Static_assert(BOARD_WATCHDOG_MS >= 1 && BOARD_WATCHDOG_MS <= 4095, "watchdog timeout");
  IWDG->KEY = 0xCCCC; // start (already running after the maker's bootloader)
  IWDG->KEY = 0x5555; // write access to PREDIV / RELV
  IWDG->PREDIV = 3;   // /32
  IWDG->RELV = BOARD_WATCHDOG_MS;
  for (uint32_t i = 0; (IWDG->STS & 3u) && i < 1000000u; i++)
    ;
  board_wdt_feed();
}

/**
 * @brief 96 MHz from the PLL, USB 48 MHz (PLL / 2)
 *
 * On an 8 MHz crystal when one starts (HSE x 12), else on the 16 MHz
 * internal oscillator (HSI / 2 x 12) with the USB in its crystal-less mode
 * (RCC CFG3 USBXTALESS + UCDR, Nations SDK n32g43x_rcc.h; NOT tried). The
 * same steps as the SDK's SetSysClock: main regulator at 1.1 V (needed above
 * 64 MHz), 2 flash wait states, APB2 = 48 MHz, APB1 = 24 MHz.
 */
static void board_clock_init(void) {
  RCC->CTRL |= RCC_CTRL_HSIEN;
  for (uint32_t i = 0; !(RCC->CTRL & RCC_CTRL_HSIRDF) && i < 0x100000u; i++)
    ;
  // Run from HSI while the PLL changes
  RCC->CFG = (RCC->CFG & ~RCC_CFG_SCLKSW) | 0x1u; // HSI
  for (uint32_t i = 0; (RCC->CFG & RCC_CFG_SCLKSTS) != 0x4u && i < 0x100000u; i++)
    ;
  RCC->CTRL &= ~RCC_CTRL_PLLEN;
  for (uint32_t i = 0; (RCC->CTRL & RCC_CTRL_PLLRDF) && i < 0x100000u; i++)
    ;

  RCC->CTRL |= RCC_CTRL_HSEEN;
  for (uint32_t i = 0; !(RCC->CTRL & RCC_CTRL_HSERDF) && i < 0x80000u; i++)
    board_wdt_feed();
  board_hse_ok = (RCC->CTRL & RCC_CTRL_HSERDF) != 0;
  if (!board_hse_ok)
    RCC->CTRL &= ~RCC_CTRL_HSEEN;

  RCC->APB1PCLKEN |= RCC_APB1PCLKEN_PWREN;
  __DSB();
  if ((PWR->CTRL1 & PWR_CTRL1_MRSEL) == PWR_CTRL1_MRSEL2)
    PWR->CTRL1 |= PWR_CTRL1_MRSEL1;

  FLASH->AC = (FLASH->AC & ~FLASH_AC_LATENCY) | ((F_CPU - 1) / 32000000u);
  // AHB / 1, APB2 / 2, APB1 / 4, USB = PLL / 2
  RCC->CFG = (RCC->CFG & ~(0xF0u | 0x3F00u | RCC_CFG_USBPRES)) | RCC_CFG_AHBPRES_DIV1 |
             RCC_CFG_APB2PRES_DIV2 | RCC_CFG_APB1PRES_DIV4 | (2u << 22);

  // PLL x 12 from HSE (8 MHz) or from HSI / 2 (8 MHz)
  RCC->CFG &= ~(RCC_CFG_PLLSRC | RCC_CFG_PLLHSEPRES | RCC_CFG_PLLMULFCT);
  RCC->PLLHSIPRE &= ~(RCC_PLLHSIPRE_PLLHSIPRE | RCC_PLLHSIPRE_PLLSRCDIV);
  if (board_hse_ok) {
    RCC->CFG |= RCC_CFG_PLLSRC_HSE | RCC_CFG_PLLHSEPRES_HSE;
  } else {
    RCC->CFG |= RCC_CFG_PLLSRC_HSI;
    RCC->PLLHSIPRE |= RCC_PLLHSIPRE_PLLHSIPRE_HSI_DIV2;
    // USB without a crystal: the clock follows the host's frames
    RCC->CFG3 |= 0x100u | 0x80u;
  }
  RCC->CFG |= (12u - 2u) << 18;
  RCC->CTRL |= RCC_CTRL_PLLEN;
  for (uint32_t i = 0; !(RCC->CTRL & RCC_CTRL_PLLRDF); i++) {
    board_wdt_feed();
    if (i > 0x00FFFFFFu)
      return; // stay on HSI (16 MHz): no USB, the watchdog restarts us
  }
  RCC->CFG = (RCC->CFG & ~RCC_CFG_SCLKSW) | RCC_CFG_SCLKSW_PLL;
  for (uint32_t i = 0; (RCC->CFG & RCC_CFG_SCLKSTS) != 0xCu && i < 0x100000u; i++)
    ;
  SystemCoreClock = F_CPU;
}

// USB clock on; PA11 / PA12 are the USB pins as soon as it runs. The D+
// pull-up stays off until TinyUSB connects (fsdev_n32g43x.h dcd_connect).
static void board_usb_init(void) {
#if !defined(BOARD_USB_FS)
#error "n32g43x: the USB device is full speed only, set usb.port to fs"
#endif
  RCC->APB1PCLKEN |= RCC_APB1PCLKEN_USBEN;
  __DSB();
}

uint8_t board_usb_rhport(void) { return 0; }

// The USB device is on PA11 / PA12, like the AT32's OTGFS1
uint8_t sa_hw_usb_port(void) { return SA_USB_FS; }

bool sa_hw_hext(void) { return board_hse_ok; }

// Main loop passes over the last second (as the AT32 board.c)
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

void sa_hw_usb_rate(uint8_t *out) {
  out[0] = 1;
  out[1] = usb_poll_khz(false, eeconfig->options.high_polling_rate_enabled,
                        eeconfig->options.poll_slower);
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}

void board_init(void) {
  board_wdt_feed();
  board_quiesce();
  board_rescue_init();
  board_clock_init();

  RCC->APB2PCLKEN |= RCC_APB2PCLKEN_AFIOEN | RCC_APB2PCLKEN_IOPAEN | RCC_APB2PCLKEN_IOPBEN |
                     RCC_APB2PCLKEN_IOPCEN | RCC_APB2PCLKEN_IOPDEN;
  __DSB();

  board_usb_init();

  NVIC_SetPriorityGrouping(3); // 4 bits of preemption priority, as AT32

  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;

  __enable_irq();
}

void board_error_handler(void) { board_rescue(); }

void board_task(void) {
  board_wdt_feed();
  board_count_loop();
  // A start that reached a configured USB connection is a good one
  if (BOARD_WATCHDOG_RESETS && tud_mounted())
    BOARD_WATCHDOG_RESETS = 0;
}

void board_reset(void) { NVIC_SystemReset(); }

void board_enter_bootloader(void) { board_rescue(); }

uint32_t board_serial(char *buf) {
  // The 96-bit unique ID (UID_BASE, n32g43x.h)
  const volatile uint8_t *uid = (const volatile uint8_t *)UID_BASE;
  for (uint32_t i = 0; i < 12; i++) {
    buf[i * 2] = M_HEX(uid[i] >> 4);
    buf[i * 2 + 1] = M_HEX(uid[i] & 0x0F);
  }
  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

// Read only: the whole 128 KB flash (the maker's bootloader, this program,
// the maker's settings pages until Soul writes its own), the chip IDs and
// the option bytes (to see the read protection state; never written)
bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  const struct {
    uint32_t start, end;
  } regions[] = {
      {N32G_FLASH_BASE, N32G_FLASH_BASE + FLASH_SIZE},
      {UCID_BASE, OB_BASE + 0x20u}, // UCID, UID, DBGMCU_ID, option bytes
  };
  for (uint32_t i = 0; i < M_ARRAY_SIZE(regions); i++) {
    if (addr < regions[i].start || addr >= regions[i].end ||
        len > regions[i].end - addr)
      continue;
    memcpy(out, (const void *)addr, len);
    return true;
  }
  return false;
}

uint16_t sa_hw_flash_kb(void) { return FLASH_SIZE / 1024; }

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void USB_HP_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }
void USB_LP_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }
void USBWakeUp_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }

void HardFault_Handler(void) { board_rescue(); }
