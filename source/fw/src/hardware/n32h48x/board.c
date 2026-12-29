/*
 * Nations N32H48x board: what Soul sets up behind the maker's bootloader
 * (clocks come from it: 240 MHz from the 8 MHz crystal), the high-speed USB
 * PHY, IDs and read-back. Register-level, from public facts (n32h48x.h).
 * See docs/NATIONS.md.
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "eeconfig.h"
#include "n32h48x.h"
#include "n32h_board.h"
#include "soul_at32.h"
#include "tusb.h"
#include "usb_poll.h"

uint32_t n32h_app_id(void) { return *(const volatile uint32_t *)N32H_APPID_ADDR; }

bool n32h_is_magger60(void) { return n32h_app_id() == N32H_APPID_MAGGER60; }
bool n32h_is_turbo8k(void) { return n32h_app_id() == N32H_APPID_TURBO8K; }

// GPIO and AFIO clocks, JTAG off (SWD kept: frees PA15, PB3, PB4), PB13 =
// the USB VBUS input, then the USB clock and the Nations PHY bits. The
// sequence and values of open-magger60's clocks_and_phy (usb_hs.c,
// Apache-2.0), which made a Magger60 HE enumerate at high speed.
static void n32h_usb_clocks(void) {
  N32H_RCC_AHB1PCLKEN |= 7u; // GPIOA..C (the rest below)
  N32H_RCC_APB2PCLKEN |= N32H_APB2_AFIO;
  N32H_GPIO_PMODE(1) &= ~(3u << 26);
  N32H_GPIO_PUPD(1) &= ~(3u << 26);
  N32H_GPIO_SR(1) &= ~(1u << 13);
  N32H_GPIO_DS(1) = (N32H_GPIO_DS(1) & ~(3u << 26)) | (1u << 26);
  N32H_GPIO_AF(1, 3) &= ~(0x1Fu << 8);
  N32H_GPIO_POTYPE(1) &= ~(1u << 13);
  N32H_AFIO_RMP_CFG = (N32H_AFIO_RMP_CFG & N32H_AFIO_SWJ_MASK) | N32H_AFIO_SWJ_SWD;

  N32H_RCC_CFG3 = (N32H_RCC_CFG3 & 0xFFF07FFFu) | 0xF0000u;
  N32H_RCC_USBHSCTRL1 &= 0xFFFFF7FFu;
  N32H_RCC_USBHSCTRL1 = (N32H_RCC_USBHSCTRL1 & 0xFFFFF8FFu) | 0x300u;
  N32H_RCC_USBHSCTRL1 = (N32H_RCC_USBHSCTRL1 & 0xFF7FFFFFu) | 0x800000u;
  N32H_RCC_AHBPRST |= N32H_AHBRST_USBHS; // the core's reset pulse
  N32H_RCC_AHBPRST &= ~N32H_AHBRST_USBHS;
  N32H_RCC_AHBPCLKEN |= N32H_AHB_USBHS;
  N32H_RCC_USBHSCTRL2 = (N32H_RCC_USBHSCTRL2 & 0xFFFFFF0Fu) | 0x50u;
  N32H_RCC_USBHSCTRL2 |= 0x3000u;
  N32H_RCC_USBHSCTRL2 |= 0xC000u;
  N32H_RCC_USBHSCTRL2 |= 0x30000u;
}

uint8_t board_usb_rhport(void) { return 0; }

// One USB core in use, the high-speed one on its own pins: Soul AT32's "HS"
// (then the finder's virtual PA11 / PA12 are ordinary pins)
uint8_t sa_hw_usb_port(void) { return SA_USB_HS; }

bool sa_hw_hext(void) { return (N32H_RCC_CTRL & N32H_CTRL_HSERDF) != 0; }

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
  const bool hs = tud_speed_get() == TUSB_SPEED_HIGH;
  out[0] = hs ? 2 : 1;
  out[1] = usb_poll_khz(hs, eeconfig->options.high_polling_rate_enabled,
                        eeconfig->options.poll_slower);
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}

static void n32h_hold_low(uint32_t port, uint32_t pin, bool open_drain) {
  N32H_GPIO_PBC(port) = 1u << pin;
  N32H_GPIO_POTYPE(port) =
      (N32H_GPIO_POTYPE(port) & ~(1u << pin)) | ((uint32_t)open_drain << pin);
  N32H_GPIO_PUPD(port) &= ~(3u << (pin * 2));
  N32H_GPIO_PMODE(port) =
      (N32H_GPIO_PMODE(port) & ~(3u << (pin * 2))) | (1u << (pin * 2));
}

// The pins the maker's firmware holds low while the keys are read
// (soul_n32h_hw.c keeps the finder off them)
static void n32h_board_pins(void) {
  if (n32h_is_magger60() || n32h_is_turbo8k())
    n32h_hold_low(1, 5, false); // PB5
  if (n32h_is_turbo8k()) {
    // MCHOSE V1.14 also starts with PA15 and, open drain, PF10 low, and lets
    // PF10 go only to sleep. What they switch is not known, so they stay as
    // they were. PF5 (the lights, as on the Magger60) is left alone.
    n32h_hold_low(0, 15, false);
    n32h_hold_low(5, 10, true);
  }
}

void board_init(void) {
  // Before anything else: the start counter (may leave for the updater)
  n32h_rescue_start();

  n32h_wdt_feed();
  N32H_RCC_AHB1PCLKEN |= N32H_AHB1_GPIO_AF;
  n32h_usb_clocks();
  n32h_board_pins();

  NVIC_SetPriorityGrouping(3); // 4 bits of preemption priority, as AT32

  // Enable cycle counter
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;

  // Reset_Handler left interrupts off
  __enable_irq();
}

void board_error_handler(void) { n32h_leave(true); }

void board_task(void) {
  n32h_rescue_task();
  board_count_loop();
}

void board_reset(void) {
  n32h_wdt_feed();
  NVIC_SystemReset();
}

// The maker's updater (the way the stock firmware goes there)
void board_enter_bootloader(void) { n32h_leave(true); }

uint32_t board_serial(char *buf) {
  for (uint32_t i = 0; i < 12; i++) {
    const uint8_t x = *(const volatile uint8_t *)(N32H_UID_BASE + i);
    buf[i * 2] = M_HEX(x >> 4);
    buf[i * 2 + 1] = M_HEX(x & 0x0F);
  }
  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

#if defined(BOARD_HAS_READ_MEMORY)
// The whole flash (bootloader, stock data, Soul) and the unique ID
bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  const struct {
    uint32_t start, end;
  } r[] = {
      {N32H_FLASH_BASE, N32H_FLASH_BASE + N32H_FLASH_SIZE},
      {N32H_UID_BASE, N32H_UID_BASE + 12},
  };
  for (uint32_t i = 0; i < M_ARRAY_SIZE(r); i++) {
    if (addr < r[i].start || addr >= r[i].end || len > r[i].end - addr)
      continue;
    memcpy(out, (const void *)addr, len);
    return true;
  }
  return false;
}
#endif

uint16_t sa_hw_flash_kb(void) { return 512; }

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void USB_HS_IRQHandler(void) { tud_int_handler(0); }
