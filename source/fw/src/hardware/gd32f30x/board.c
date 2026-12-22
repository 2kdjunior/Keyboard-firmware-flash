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

// GD32F30x board support (GD32F303 on the Wooting 60HE+): 120 MHz from the
// internal 8 MHz oscillator, the full-speed USBD with a GPIO-switched D+
// pull-up, the free watchdog, the unique ID, and the Wooting factory
// bootloader's update mode.
//
// Facts about the Wooting 60HE+ (clock tree without a crystal, USB clock
// divider, PA15 pull-up and the JTAG pins it frees, the bootloader mailbox in
// the backup data registers) are from openwoot (https://github.com/Mewski/
// openwoot, MIT, Copyright (c) 2026 Mewski: boards/wooting-60he-plus/src/
// lib.rs, crates/openwoot-gd32f3/src/{rcu,system,usb/driver}.rs). This file
// is written for Soul from those facts; see keyboards/wooting-60he-plus/NOTICE.

#include "hardware/hardware.h"

#include "gd32f30x.h"
#include "tusb.h"

_Static_assert(F_CPU == 120000000, "board_clock_init sets 120 MHz");

#if !defined(BOARD_BOOTLOADER_WOOTING)
#error "gd32f30x: only the Wooting factory bootloader is supported as a way to update (BOARD_BOOTLOADER_WOOTING)"
#endif

uint32_t SystemCoreClock = 8000000;

// Words at the top of RAM that survive a reset, see `linker/gd32f30x-wooting.ld`
extern uint32_t _board_rescue[];
#define BOARD_RESCUE_MAGIC_WORD _board_rescue[0]
#define BOARD_FAILED_BOOTS _board_rescue[1]
#define BOARD_BOOT_COUNT _board_rescue[2]

#define BOARD_RESCUE_MAGIC 0x52534355

// Wooting bootloader mailbox on the GD32F303 (openwoot crates/openwoot-gd32f3/
// src/system.rs): backup data register 0 = 0x504 keeps the bootloader in
// update mode for one start; register 2 is the option byte of that start,
// where bit 1 would switch the recovery key combination off. Soul always
// writes 0 there. Register 1 (0x420 = format the settings) is never written.
#define WOOTING_STAY_IN_UPDATE_MODE BOOTLOADER_MAGIC
_Static_assert(BOOTLOADER_MAGIC == 0x504, "Wooting update mode value");

static uint8_t board_reset_flags;

/**
 * @brief Reset into the Wooting bootloader's update mode
 *
 * Only register writes and a reset, so it works from any state. The
 * bootloader then appears as 31E3:132F, and the Soul HE program or Wootility
 * can install an image.
 */
__attribute__((noreturn)) static void board_rescue(void) {
  __disable_irq();
  BOARD_RESCUE_MAGIC_WORD = 0;
  RCU_APB1EN |= RCU_APB1EN_PMUEN | RCU_APB1EN_BKPIEN;
  __DSB();
  PMU_CTL |= PMU_CTL_BKPWEN;
  BKP_DATA0 = WOOTING_STAY_IN_UPDATE_MODE;
  // Option byte: 0 = recovery key combination ON, lighting on
  BKP_DATA2 = 0;
  PMU_CTL &= ~PMU_CTL_BKPWEN;
  __DSB();
  NVIC_SystemReset();
  while (1)
    ;
}

/**
 * @brief Bring the chip back to its reset state
 *
 * The bootloader starts this firmware with its own clocks and maybe its USB
 * and interrupts running. The clock goes back to IRC8M before the power
 * unit is reset (that also leaves high-drive mode).
 */
static void board_quiesce(void) {
  SysTick->CTRL = 0;
  for (uint32_t i = 0; i < 8; i++) {
    NVIC->ICER[i] = 0xFFFFFFFF;
    NVIC->ICPR[i] = 0xFFFFFFFF;
  }

  RCU_CTL |= RCU_CTL_IRC8MEN;
  for (uint32_t i = 0; !(RCU_CTL & RCU_CTL_IRC8MSTB) && i < 0x100000; i++)
    ;
  RCU_CFG0 &= ~RCU_CFG0_SCS; // IRC8M
  for (uint32_t i = 0; (RCU_CFG0 & RCU_CFG0_SCSS) != RCU_SCSS_IRC8M && i < 0x100000; i++)
    ;
  RCU_CTL &= ~RCU_CTL_PLLEN;
  for (uint32_t i = 0; (RCU_CTL & RCU_CTL_PLLSTB) && i < 0x100000; i++)
    ;
  RCU_CFG0 = 0;
  RCU_CFG1 = 0;
  RCU_INT = 0x009F0000; // clock interrupts off, flags cleared

  // Pulse every peripheral reset. The backup domain (the bootloader's
  // mailbox) is not on these.
  RCU_APB1RST = 0xFFFFFFFF;
  RCU_APB1RST = 0;
  RCU_APB2RST = 0xFFFFFFFF;
  RCU_APB2RST = 0;
}

/**
 * @brief Count this start and arm the watchdog (as the gd32f4xx driver)
 */
static void board_rescue_init(void) {
  board_reset_flags = (uint8_t)(RCU_RSTSCK >> 24);
  RCU_RSTSCK |= RCU_RSTSCK_RSTFC;

  const bool power_on = board_reset_flags & (RCU_RSTSCK_PORRSTF >> 24);
  const bool counters_valid =
      !power_on && BOARD_RESCUE_MAGIC_WORD == BOARD_RESCUE_MAGIC;
  if (!counters_valid) {
    BOARD_RESCUE_MAGIC_WORD = BOARD_RESCUE_MAGIC;
    BOARD_FAILED_BOOTS = 0;
    BOARD_BOOT_COUNT = 0;
  }
  BOARD_BOOT_COUNT++;

#if BOARD_RESCUE_ON_WATCHDOG
  if (counters_valid && (board_reset_flags & (RCU_RSTSCK_FWDGTRSTF >> 24)))
    board_rescue();
#endif
  if (BOARD_FAILED_BOOTS >= BOARD_RESCUE_MAX_FAILED_BOOTS)
    board_rescue();
  BOARD_FAILED_BOOTS++;

  // FWDGT on IRC40K (about 40 kHz) / 32: about 0.8 ms per count, so the
  // timeout is a little shorter than BOARD_RESCUE_WATCHDOG_MS counts
  _Static_assert(BOARD_RESCUE_WATCHDOG_MS >= 1 && BOARD_RESCUE_WATCHDOG_MS <= 4095,
                 "Invalid watchdog timeout");
  FWDGT_CTL = FWDGT_KEY_ENABLE;
  FWDGT_CTL = FWDGT_WRITEACCESS_ENABLE;
  FWDGT_PSC = FWDGT_PSC_DIV32;
  FWDGT_RLD = BOARD_RESCUE_WATCHDOG_MS;
  for (uint32_t i = 0; FWDGT_STAT && i < 1000000; i++)
    ;
  FWDGT_CTL = FWDGT_KEY_RELOAD;
}

/**
 * @brief 120 MHz from the internal 8 MHz oscillator
 *
 * PLL: IRC8M / 2 = 4 MHz, x 30 = 120 MHz. AHB 120 MHz, APB1 60 MHz (its
 * timers 120 MHz), APB2 120 MHz. USB 120 / 2.5 = 48 MHz. LDO at its highest
 * output and high-drive mode before the switch. The same tree as openwoot's
 * Wooting 60HE+ (CLOCK_TREE), which openwoot took from the stock firmware:
 * the 60HE+ runs without a crystal.
 */
static void board_clock_init(void) {
  RCU_APB1EN |= RCU_APB1EN_PMUEN;
  __DSB();
  PMU_CTL |= PMU_CTL_LDOVS;

  RCU_CFG0 = (RCU_CFG0 & ~(RCU_CFG0_AHBPSC | RCU_CFG0_APB1PSC | RCU_CFG0_APB2PSC |
                           RCU_CFG0_PLLSEL | RCU_CFG0_PLLMF | RCU_CFG0_PLLMF_4 |
                           RCU_CFG0_PLLMF_5 | RCU_CFG0_USBDPSC | RCU_CFG0_USBDPSC_2)) |
             RCU_AHB_CKSYS_DIV1 | RCU_APB1_CKAHB_DIV2 | RCU_APB2_CKAHB_DIV1 |
             RCU_PLLSRC_IRC8M_DIV2 | RCU_PLL_MUL30 | RCU_CKUSB_CKPLL_DIV2_5;
  // USB clock from the PLL, not IRC48M
  RCU_ADDCTL &= ~RCU_ADDCTL_CK48MSEL;
  RCU_CTL |= RCU_CTL_PLLEN;
  uint32_t timeout = 0;
  while (!(RCU_CTL & RCU_CTL_PLLSTB))
    if (++timeout > 0x00FFFFFF)
      board_error_handler();

  PMU_CTL |= PMU_CTL_HDEN;
  while (!(PMU_CS & PMU_CS_HDRF))
    ;
  PMU_CTL |= PMU_CTL_HDS;
  while (!(PMU_CS & PMU_CS_HDSRF))
    ;

  RCU_CFG0 = (RCU_CFG0 & ~RCU_CFG0_SCS) | RCU_CKSYSSRC_PLL;
  while ((RCU_CFG0 & RCU_CFG0_SCSS) != RCU_SCSS_PLL)
    ;
  SystemCoreClock = F_CPU;
}

/**
 * @brief Set up a GPIO pin as a push-pull output at a level, level first
 */
static void board_gpio_output(uint32_t port, uint32_t pin, bool high) {
  if (high)
    GPIO_BOP(port) = pin;
  else
    GPIO_BC(port) = pin;
  gpio_init(port, GPIO_MODE_OUT_PP, GPIO_OSPEED_2MHZ, pin);
}

/**
 * @brief USBD clock and the D+ pull-up line
 *
 * PA15 is a JTAG pin after reset; serial-wire-only debug frees it (and PB3,
 * PB4) and keeps SWD on PA13/PA14, as openwoot does. The pull-up stays off
 * (low) until TinyUSB connects (fsdev_gd32f30x.h dcd_connect).
 */
static void board_usb_init(void) {
#if !defined(BOARD_USB_FS)
#error "gd32f30x: the USBD is full speed only, set usb.port to fs"
#endif
  rcu_periph_clock_enable(RCU_AF);
  gpio_pin_remap_config(GPIO_SWJ_SWDPENABLE_REMAP, ENABLE);
  board_gpio_output(BOARD_USB_PULLUP_PORT, BOARD_USB_PULLUP_PIN, false);
  // PA11 / PA12 belong to the USBD as soon as it is clocked
  RCU_APB1EN |= RCU_APB1EN_USBDEN;
  __DSB();
}

void board_init(void) {
  board_quiesce();
  board_rescue_init();
  board_clock_init();

  rcu_periph_clock_enable(RCU_GPIOA);
  rcu_periph_clock_enable(RCU_GPIOB);
  rcu_periph_clock_enable(RCU_GPIOC);

#if defined(BOARD_GPIO_LOW_PORTS)
  // Outputs that must be low from the start (Wooting 60HE+: PB5, the LED
  // driver's enable, so the LEDs stay dark: Soul drives no LEDs there yet)
  {
    static const uint32_t ports[] = BOARD_GPIO_LOW_PORTS;
    static const uint32_t pins[] = BOARD_GPIO_LOW_PINS;
    _Static_assert(M_ARRAY_SIZE(ports) == M_ARRAY_SIZE(pins), "BOARD_GPIO_LOW_*");
    for (uint32_t i = 0; i < M_ARRAY_SIZE(ports); i++)
      board_gpio_output(ports[i], pins[i], false);
  }
#endif

  board_usb_init();

  SysTick_Config(F_CPU / 1000);

  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;

  __enable_irq();
}

void board_task(void) {
  FWDGT_CTL = FWDGT_KEY_RELOAD;

  if (BOARD_FAILED_BOOTS == 0)
    return;
  if (tud_mounted())
    BOARD_FAILED_BOOTS = 0;
}

void board_error_handler(void) { board_rescue(); }

void board_reset(void) { NVIC_SystemReset(); }

void board_enter_bootloader(void) { board_rescue(); }

// Flash size in KB (GD32F30x memory density register)
#define GD32_FLASH_DENSITY (*(const volatile uint16_t *)0x1FFFF7E0U)

bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  // Read only, and only what exists on this chip: the bootloader, Wooting's
  // pages at the end of a 1 MB part (serial pages: 0x080FD000 per openwoot,
  // 0x080FF000 per wooting-spoof, the product ID word 0x080FFFFC), and the
  // flash size word with the unique ID. The end pages are only read when
  // the chip says it has that much flash: a read past the real flash would
  // fault.
  const uint32_t flash_end = 0x08000000U + (uint32_t)GD32_FLASH_DENSITY * 1024U;
  const struct {
    uint32_t start, end;
  } regions[] = {
      {0x08000000, 0x08007000}, // Wooting bootloader
      {0x080FD000, 0x08100000}, // Wooting serial / factory pages
      {0x1FFFF7E0, 0x1FFFF7F4}, // flash size, unique ID
  };

  for (uint32_t i = 0; i < M_ARRAY_SIZE(regions); i++) {
    if (addr < regions[i].start || addr >= regions[i].end ||
        len > regions[i].end - addr)
      continue;
    if (addr < 0x1FFF0000U && addr + len > flash_end)
      return false;
    memcpy(out, (const void *)addr, len);
    return true;
  }
  return false;
}

uint32_t board_serial(char *buf) {
  const volatile uint8_t *uid = (const volatile uint8_t *)0x1FFFF7E8;
  for (uint32_t i = 0; i < 12; i++) {
    buf[i * 2] = M_HEX(uid[i] >> 4);
    buf[i * 2 + 1] = M_HEX(uid[i] & 0x0F);
  }
  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void USBD_HP_CAN0_TX_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }
void USBD_LP_CAN0_RX0_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }
void USBD_WKUP_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }

void HardFault_Handler(void) { board_rescue(); }
