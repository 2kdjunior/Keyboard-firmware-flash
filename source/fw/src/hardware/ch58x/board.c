/*
 * WCH CH584 / CH585 board layer for Soul CH58x: clocks, the cycle counter,
 * USB, the way into the RongYuan boot, serial number, reading the chip.
 *
 * Clocks. Every CH58x keyboard carries the 32 MHz crystal (the radio needs
 * it), and the RongYuan boot has already run USB from it when Soul starts.
 * Soul sets the PLL from that crystal to 62.4 MHz, WCH's usual setting for
 * these chips (the sequence is the one WCH documents for SetSysClock, done
 * in RAM code because it changes the flash read timing).
 *
 * The way back. The RongYuan boot (flash 0x0000-0x4FFF, USB 3151:5057)
 * starts USB flash mode when the word at 0x4000 is 0x55AA55AA; the stock
 * firmware writes that word and resets when the RongYuan app sends
 * `7F 55 AA 55 AA`. Soul does the same on its own "leave" command
 * (src/soul_at32.c SA_CMD_LEAVE), keeping the rest of that page (the board's
 * id at 0x4004) as it was. The boot erases the program area itself before
 * it takes a new image.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "ch58x.h"
#include "ch58x_board.h"
#include "tusb.h"

#if defined(SOUL_AT32_UNIVERSAL)
#include "eeconfig.h"
#include "soul_at32.h"
#include "usb_poll.h"
#endif

_Static_assert(F_CPU == CH58X_F_CPU, "board.c sets the PLL for 62.4 MHz");

//--------------------------------------------------------------------+
// Cycle counter: the 32-bit SysTick at HCLK, widened to 64 bits here
//--------------------------------------------------------------------+

void ch58x_systick_start(void) {
  // Once (timer_init and the clock set-up both ask); whatever the boot left
  // running is set up again
  static bool started;
  if (started)
    return;
  started = true;
  SysTick->CTLR = 0;
  SysTick->SR = 0;
  SysTick->CNT = 0;
  SysTick->CMP = CH58X_TICK_CYCLES;
  // Count up, no reload; an interrupt every CH58X_TICK_CYCLES (the
  // watchdog's helper, rescue.c)
  SysTick->CTLR = SYSTICK_STE | SYSTICK_STIE | SYSTICK_STCLK_HCLK;
}

__attribute__((interrupt)) void SysTick_Handler(void) {
  SysTick->SR = 0;
  SysTick->CMP += CH58X_TICK_CYCLES;
  ch58x_rescue_tick();
}

uint64_t ch58x_cycles64(void) {
  // Called at least every few seconds (main loop): one 32-bit wrap takes
  // 69 s at 62.4 MHz
  static uint32_t last, high;
  const uint32_t irq = ch58x_irq_save();
  const uint32_t now = SysTick->CNT;
  if (now < last)
    high++;
  last = now;
  const uint64_t v = ((uint64_t)high << 32) | now;
  ch58x_irq_restore(irq);
  return v;
}

uint32_t board_cycle_count(void) { return ch58x_cycles(); }

//--------------------------------------------------------------------+
// Clock
//--------------------------------------------------------------------+

// HSE PLL 62.4 MHz: PLL path, from the 32 MHz crystal, divider 5
#define CH58X_CLK_HSE_PLL_62M4 (RB_OSC32M_SEL | RB_XROM_SCLK_SEL | 0x40u | 5u)

uint8_t ch58x_chip(void) {
  const uint8_t id = R8_CHIP_ID;
  return (id == 0x84 || id == 0x85) ? id : 0;
}

bool ch58x_hse_ok(void) { return (R8_HFCK_PWR_CTRL & RB_CLK_XT32M_PON) != 0; }

CH58X_RAM_CODE static void ch58x_clock_ram(void) {
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG1;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG2;
  __asm volatile("nop\nnop");
  R32_SAFE_MODE_CTRL |= RB_XROM_312M_SEL;
  R8_SAFE_MODE_CTRL &= (uint8_t)~RB_SAFE_AUTO_EN;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG0;

  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG1;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG2;
  __asm volatile("nop\nnop");
  if (!(R8_HFCK_PWR_CTRL & RB_CLK_XT32M_PON)) {
    // Crystal on with a strong start-up current, as WCH's sequence does
    const uint8_t tune = R8_XT32M_TUNE;
    R8_XT32M_TUNE = tune | 0x03u;
    R8_HFCK_PWR_CTRL |= RB_CLK_XT32M_PON;
    const uint16_t cfg = R16_CLK_SYS_CFG;
    R16_CLK_SYS_CFG = cfg | RB_CLK_SYS_MOD;
    for (uint32_t i = 0; i < 9; i++)
      __asm volatile("nop");
    R16_CLK_SYS_CFG = cfg;
    R8_XT32M_TUNE = tune;
  }
  R8_HFCK_PWR_CTRL |= RB_CLK_PLL_PON;
  // Flash timing for a PLL divider below 10 (WCH: SCK bit 4 off, CFG 1)
  R8_FLASH_SCK = (uint8_t)(R8_FLASH_SCK & ~(1u << 4));
  R8_FLASH_CFG = 0x01;
  R16_CLK_SYS_CFG = (uint16_t)(CH58X_CLK_HSE_PLL_62M4 | RB_CLK_SYS_MOD);
  R16_CLK_SYS_CFG = (uint16_t)CH58X_CLK_HSE_PLL_62M4;
  R8_SAFE_MODE_CTRL |= RB_SAFE_AUTO_EN;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG0;
  __asm volatile("nop\nnop");
}

static void board_clock_init(void) {
  const uint32_t irq = ch58x_irq_save();
  ch58x_clock_ram();
  ch58x_irq_restore(irq);
  ch58x_systick_start();
}

//--------------------------------------------------------------------+
// USB (full-speed controller on PB10 / PB11)
//--------------------------------------------------------------------+

#if !defined(CH58X_USBHS)
static void board_usb_init(void) {
  // USB clock on, the pins to the USB block (the pull-up stays under the
  // controller's control: dcd_connect)
  CH58X_SAFE(R8_SLP_CLK_OFF1 &= (uint8_t)~RB_SLP_CLK_USB);
  R16_PIN_CONFIG = (uint16_t)((R16_PIN_CONFIG & ~RB_UDP_PU_EN) | RB_PIN_USB_EN);
}

static void board_usb_watch(void) {}
#else
//--------------------------------------------------------------------+
// Soul CH58x HS: two USB controllers (usb_dual.c). On a CH585 the
// high-speed one (PB12 / PB13, 8000 Hz) or the full-speed one (PB10 /
// PB11); on a CH584 (no high-speed block) the full-speed one only. Which
// pair the board's USB-C socket reaches is not known beforehand:
//  1. the port the board answered on when the key finder set it up;
//  2. else the pair the PC's 15 kOhm pull-downs hold low against the
//     chip's weak pull-ups (a PC is on that pair); high speed if neither
//     or both read low;
//  3. then, while no PC has reset the bus, the other port every 2 s, with
//     no reset (ch58x_usb_switch): a charger alone just sees Soul swap
//     ports, and the safety net counts nothing.
//--------------------------------------------------------------------+

static bool board_hs; // the high-speed controller is in use

bool ch58x_usb_hs(void) { return board_hs; }

void ch58x_usb_set_hs(bool hs) { board_hs = hs && ch58x_chip() == 0x85; }

// PB pins `mask` with pull-ups: do all of them read low (a PC's pull-downs)?
static bool board_pb_pair_low(uint32_t mask) {
  CH58X_GPIOB->DIR &= ~mask;
  CH58X_GPIOB->PD_DRV &= ~mask;
  CH58X_GPIOB->PU |= mask;
  const uint32_t t0 = ch58x_cycles();
  while (ch58x_cycles() - t0 < F_CPU / 5000u) // 200 us
    ;
  const uint32_t v = CH58X_GPIOB->PIN & mask;
  CH58X_GPIOB->PU &= ~mask;
  return v == 0;
}

static bool board_pick_hs(void) {
  if (ch58x_chip() != 0x85)
    return false;
#if defined(SOUL_AT32_UNIVERSAL)
  const sa_block_t *b = sa_block_written();
  if (b && b->usb_port != SA_USB_UNKNOWN)
    return b->usb_port == SA_USB_HS;
#endif
  const bool fs_low = board_pb_pair_low((1u << 10) | (1u << 11));
  const bool hs_low = board_pb_pair_low((1u << 12) | (1u << 13));
  return !(fs_low && !hs_low);
}

static void board_usb_init(void) {
  // The pins and clocks are set by the controller's start (usb_dual.c)
  ch58x_usb_set_hs(board_pick_hs());
}

// No bus reset this long on one port: the other one
#define BOARD_USB_WAIT_MS 2000u

static void board_usb_watch(void) {
  static uint32_t since;
  static uint8_t state; // 0 not started, 1 waiting, 2 a PC was heard
  if (state == 2 || ch58x_chip() != 0x85)
    return;
  if (state == 0) {
    since = timer_read();
    state = 1;
    return;
  }
  if (ch58x_usb_bus_resets) {
    state = 2;
  } else if (timer_elapsed(since) > BOARD_USB_WAIT_MS) {
    ch58x_usb_switch();
    since = timer_read();
  }
}

__attribute__((interrupt)) void USB2_DEVICE_IRQHandler(void) { tud_int_handler(0); }
#endif

#if defined(SOUL_AT32_UNIVERSAL)
#if defined(CH58X_USBHS)
uint8_t sa_hw_usb_port(void) { return board_hs ? SA_USB_HS : SA_USB_FS; }
#else
uint8_t sa_hw_usb_port(void) { return SA_USB_FS; }
#endif

bool sa_hw_hext(void) { return ch58x_hse_ok(); }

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
#if defined(CH58X_USBHS)
  const bool hs = tud_speed_get() == TUSB_SPEED_HIGH;
#else
  const bool hs = false; // full speed only
#endif
  out[0] = hs ? 2 : 1;
  out[1] = usb_poll_khz(hs, eeconfig->options.high_polling_rate_enabled,
                        eeconfig->options.poll_slower);
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}
#endif

//--------------------------------------------------------------------+
// Watchdog, reset, the RongYuan boot
//--------------------------------------------------------------------+

void ch58x_watchdog_feed(void) {
  // The old watchdog counter (only resets the chip if someone enabled it)
  R8_WDOG_COUNT = 0;
  // The independent watchdog, if the boot or the chip's setup started it
  if (R32_IWDG_CFG & CH58X_IWDG_EN)
    R32_IWDG_KR = CH58X_IWDG_RELOAD;
}

void ch58x_reset(void) {
  __disable_irq();
  // Watchdog reset off in the same write (RongYuan's boot never feeds it;
  // the register also clears on any reset, datasheet table 4-2)
  CH58X_SAFE(R8_RST_WDOG_CTRL = RB_SOFTWARE_RESET);
  while (1)
    ;
}

bool ch58x_enter_ry_boot(void) {
  // The page as it is (the board id at 0x4004 stays), with the flag word
  static uint32_t page[1024];
  memcpy(page, (const void *)(FLASH_BASE + CH58X_RY_FLAG_PAGE), sizeof(page));
  page[0] = CH58X_RY_FLAG;
  // Up to the last word that is not blank: the rest stays erased
  uint32_t len = sizeof(page);
  while (len > 4 && page[len / 4 - 1] == 0xFFFFFFFFu)
    len -= 4;
  if (!ch58x_flash_erase4k(CH58X_RY_FLAG_PAGE) ||
      !ch58x_flash_program(CH58X_RY_FLAG_PAGE, page, len))
    return false;
  return *(const volatile uint32_t *)(FLASH_BASE + CH58X_RY_FLAG_PAGE) ==
         CH58X_RY_FLAG;
}

//--------------------------------------------------------------------+
// Board API
//--------------------------------------------------------------------+

void board_init(void) {
  ch58x_watchdog_feed();
  // The safety net first: it may send the keyboard to RongYuan's boot
  ch58x_rescue_start();
  // WCH's start-up value for the QingKe core (pipelining / prediction on);
  // no hardware stacking: Soul's handlers save their own registers
  __asm volatile("csrw 0xbc0, %0" ::"r"(0x1Fu));
  board_clock_init();
  board_usb_init();
  // Interrupts on: the tick now, USB once TinyUSB enables its source
  NVIC_EnableIRQ(SysTick_IRQn);
  __enable_irq();
}

void board_error_handler(void) { ch58x_to_boot(); }

void board_task(void) {
  ch58x_watchdog_feed();
  ch58x_rescue_task();
  board_usb_watch();
#if defined(SOUL_AT32_UNIVERSAL)
  board_count_loop();
#endif
}

void board_reset(void) { ch58x_reset(); }

// "Update mode": the RongYuan boot (3151:5057). If the flag page cannot be
// written, a plain restart (Soul keeps running).
void board_enter_bootloader(void) {
  tud_disconnect();
  const uint32_t start = ch58x_cycles();
  while (ch58x_cycles() - start < F_CPU / 50) // 20 ms: the PC sees it go
    ch58x_watchdog_feed();
  ch58x_enter_ry_boot();
  ch58x_reset();
}

// The chip's MAC address (6 bytes in its information area, read through the
// flash controller with a fast read, as ch32fun's get_rom_info does)
#define CH58X_ROM_MAC 0x7F018u

CH58X_RAM_CODE static void ch58x_read_info(uint32_t addr, uint32_t *w) {
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG1;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG2;
  __asm volatile("nop\nnop");
  R8_GLOB_ROM_CFG = RB_ROM_CTRL_EN;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG0;
  R8_FLASH_CTRL = 0x04;
  // 0xFF twice (as the controller wants after it is opened)
  R8_FLASH_CTRL = 0;
  R8_FLASH_CTRL = 0x05;
  __asm volatile("nop\nnop");
  R8_FLASH_DATA = 0xFF;
  while ((int8_t)R8_FLASH_CTRL < 0)
    ;
  R8_FLASH_DATA = 0xFF;
  while ((int8_t)R8_FLASH_CTRL < 0)
    ;
  R8_FLASH_CTRL = 0;
  // Fast read: 3 address bytes and 2 more
  R8_FLASH_CTRL = 0;
  R8_FLASH_CTRL = 0x05;
  __asm volatile("nop\nnop");
  R8_FLASH_DATA = 0x0B;
  for (uint32_t i = 0; i < 5; i++) {
    while ((int8_t)R8_FLASH_CTRL < 0)
      ;
    R8_FLASH_DATA = (uint8_t)(addr >> 16);
    addr <<= 8;
  }
  for (uint32_t i = 0; i < 8; i++) {
    while ((int8_t)R8_FLASH_CTRL < 0)
      ;
    (void)R8_FLASH_DATA;
    if (i == 3)
      w[0] = R32_FLASH_DATA;
  }
  w[1] = R32_FLASH_DATA;
  while ((int8_t)R8_FLASH_CTRL < 0)
    ;
  R8_FLASH_CTRL = 0;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG1;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG2;
  __asm volatile("nop\nnop");
  R8_GLOB_ROM_CFG &= RB_ROM_CTRL_EN;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG0;
}

uint32_t board_serial(char *buf) {
  static uint32_t mac[2];
  static bool read;
  if (!read) {
    const uint32_t irq = ch58x_irq_save();
    ch58x_read_info(CH58X_ROM_MAC, mac);
    ch58x_irq_restore(irq);
    read = true;
  }
  const uint8_t *b = (const uint8_t *)mac;
  for (uint32_t i = 0; i < 6; i++) {
    buf[i * 2] = M_HEX(b[5 - i] >> 4);
    buf[i * 2 + 1] = M_HEX(b[5 - i] & 0x0F);
  }
  return 12;
}

#if defined(BOARD_HAS_READ_MEMORY)
bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  // From the RongYuan flag page to the end of code flash: Soul's own pages
  // (an update through the boot carries them over), the flag page (board
  // id). Not the boot itself.
  if (addr < CH58X_RY_FLAG_PAGE || addr >= CH58X_CODE_FLASH ||
      len > CH58X_CODE_FLASH - addr)
    return false;
  memcpy(out, (const void *)(FLASH_BASE + addr), len);
  return true;
}
#endif

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

__attribute__((interrupt)) void USB_IRQHandler(void) { tud_int_handler(0); }
