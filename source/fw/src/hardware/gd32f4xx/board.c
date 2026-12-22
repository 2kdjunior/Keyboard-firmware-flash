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

// GD32F4xx board support (GD32F425 on the Wooting 80HE): 200 MHz from a 25 MHz
// crystal, USBHS with an external ULPI transceiver, the free watchdog, the
// unique ID, and the Wooting factory bootloader's update mode.
//
// Facts about the Wooting 80HE (clock tree, ULPI pins and PHY reset line, the
// bootloader mailbox in the RTC backup registers) are from openwoot
// (https://github.com/Mewski/openwoot, MIT, Copyright (c) 2026 Mewski:
// docs/hardware.md, crates/openwoot-gd32f4/src/{rcu,system}.rs,
// crates/openwoot-gd32f4/src/usb/{driver,ulpi}.rs). This file is written for
// Soul from those facts; see keyboards/wooting-80he/NOTICE.

#include "hardware/hardware.h"

#include "gd32f4xx.h"
#include "soul_usb.h"
#include "tusb.h"

_Static_assert(F_CPU == 200000000, "board_clock_init sets 200 MHz");
_Static_assert(BOARD_HSE_VALUE == 25000000,
               "board_clock_init expects the 25 MHz crystal of the Wooting 80HE");

#if !defined(BOARD_BOOTLOADER_WOOTING)
#error "gd32f4xx: only the Wooting factory bootloader is supported as a way to update (BOARD_BOOTLOADER_WOOTING)"
#endif

// CMSIS name, used by TinyUSB's DWC2 port header (remote wake-up delay)
uint32_t SystemCoreClock = 16000000;

// The rescue counters live in RTC backup register 19, not in RAM. Wooting's
// bootloader runs between every reset and this firmware, and its stack (the
// top of RAM, where other Soul boards keep these words) would overwrite
// them, so a watchdog reset or a crash loop would never be noticed. The
// backup registers keep their value over a reset and are cleared at
// power-up (the keyboard has no backup battery). The bootloader is only known
// to use registers 0-2 (openwoot docs/hardware.md "Bootloader mailbox"), so
// 19, the last one, is the furthest from them.
//   bits 31-16 BOARD_RESCUE_MAGIC (the rest is valid)
//   bits 15-8  starts since power-up (wraps)
//   bits 7-0   starts in a row that never reached a configured USB link
#define BOARD_RESCUE_REG RTC_BKP19
#define BOARD_RESCUE_MAGIC 0x50E1U
#define BOARD_RESCUE_WORD(fails, boots)                                        \
  (((uint32_t)BOARD_RESCUE_MAGIC << 16) | ((uint32_t)((boots) & 0xFF) << 8) | \
   ((fails) & 0xFF))

// Wooting bootloader mailbox (openwoot docs/hardware.md "Bootloader mailbox"):
// RTC backup register 0 = 0x504 keeps the bootloader in update mode for one
// start; register 2 is the option byte of that start, where bit 1 would switch
// the recovery key combination off. Soul always writes 0 there.
#define WOOTING_STAY_IN_UPDATE_MODE BOOTLOADER_MAGIC
_Static_assert(BOOTLOADER_MAGIC == 0x504, "Wooting update mode value");

// Reset flags of this start (top byte of RCU_RSTSCK)
static uint8_t board_reset_flags;
// Failed starts in a row, including this one until USB is configured (a copy
// of the count in BOARD_RESCUE_REG, which takes a backup-domain write)
static uint8_t board_failed_boots;

/**
 * @brief Write the rescue word (backup domain write access around it)
 */
static void board_rescue_write(uint32_t v) {
  RCU_APB1EN |= RCU_APB1EN_PMUEN;
  __DSB();
  PMU_CTL |= PMU_CTL_BKPWEN;
  BOARD_RESCUE_REG = v;
  PMU_CTL &= ~PMU_CTL_BKPWEN;
  __DSB();
}

/**
 * @brief Reset into the Wooting bootloader's update mode
 *
 * Only register writes and a reset, so it works from any state, including
 * fault handlers. The bootloader then appears as 31E3:140F ("Wooting
 * Restore"), and the Soul HE program or Wootility can install an image.
 *
 * @return None
 */
__attribute__((noreturn)) static void board_rescue(void) {
  __disable_irq();
  RCU_APB1EN |= RCU_APB1EN_PMUEN;
  __DSB();
  PMU_CTL |= PMU_CTL_BKPWEN;
  RTC_BKP0 = WOOTING_STAY_IN_UPDATE_MODE;
  // Option byte: 0 = default speed, recovery key combination ON, lighting on
  RTC_BKP2 = 0;
  // Start counting from zero again once a firmware has been flashed, and
  // leave nothing of Soul's in the backup registers for the bootloader or
  // the stock firmware
  BOARD_RESCUE_REG = 0;
  PMU_CTL &= ~PMU_CTL_BKPWEN;
  __DSB();
  NVIC_SystemReset();
  while (1)
    ;
}

/**
 * @brief Bring the chip back to its reset state
 *
 * The bootloader starts this firmware with its own clocks (200 MHz, the
 * regulator in high-drive mode) and maybe its USB and interrupts running.
 * Interrupts are masked since Reset_Handler. The clock goes back to IRC16M
 * BEFORE the power unit is reset, so the core never runs at 200 MHz without
 * high-drive mode.
 *
 * @return None
 */
static void board_quiesce(void) {
  SysTick->CTRL = 0;
  for (uint32_t i = 0; i < 8; i++) {
    NVIC->ICER[i] = 0xFFFFFFFF;
    NVIC->ICPR[i] = 0xFFFFFFFF;
  }
  // What else the bootloader may have changed in the core (no reset runs
  // between it and this firmware): every interrupt priority back to 0 (this
  // firmware sets none), the separate fault handlers off (MemManage, BusFault
  // and UsageFault escalate to HardFault, which goes to update mode), and no
  // trap on unaligned accesses or division by zero (the compiler emits
  // unaligned accesses for packed settings structs, which the Cortex-M4
  // allows by default). BASEPRI, FAULTMASK and CONTROL: Reset_Handler.
  for (uint32_t i = 0; i < M_ARRAY_SIZE(NVIC->IP); i++)
    NVIC->IP[i] = 0;
  for (uint32_t i = 0; i < M_ARRAY_SIZE(SCB->SHP); i++)
    SCB->SHP[i] = 0;
  SCB->SHCSR &= ~(SCB_SHCSR_USGFAULTENA_Msk | SCB_SHCSR_BUSFAULTENA_Msk |
                  SCB_SHCSR_MEMFAULTENA_Msk);
  SCB->CCR &= ~(SCB_CCR_UNALIGN_TRP_Msk | SCB_CCR_DIV_0_TRP_Msk);
  __DSB();
  __ISB();

  // IRC16M as the system clock, PLL off, all bus prescalers 1
  RCU_CTL |= RCU_CTL_IRC16MEN;
  while (!(RCU_CTL & RCU_CTL_IRC16MSTB))
    ;
  RCU_CFG0 &= ~RCU_CFG0_SCS; // RCU_CKSYSSRC_IRC16M
  while ((RCU_CFG0 & RCU_CFG0_SCSS) != RCU_SCSS_IRC16M)
    ;
  RCU_CFG0 &= ~(RCU_CFG0_AHBPSC | RCU_CFG0_APB1PSC | RCU_CFG0_APB2PSC);
  RCU_CTL &= ~RCU_CTL_PLLEN;
  while (RCU_CTL & RCU_CTL_PLLSTB)
    ;
  RCU_INT = 0x00000000; // clock interrupts off (flags are cleared by reset)

  // Pulse every peripheral reset (the backup domain, with the bootloader's
  // mailbox, is not on these). This also leaves high-drive mode, now that
  // the core runs at 16 MHz.
  RCU_AHB1RST = 0xFFFFFFFF;
  RCU_AHB1RST = 0;
  RCU_AHB2RST = 0xFFFFFFFF;
  RCU_AHB2RST = 0;
  RCU_APB1RST = 0xFFFFFFFF;
  RCU_APB1RST = 0;
  RCU_APB2RST = 0xFFFFFFFF;
  RCU_APB2RST = 0;
}

/**
 * @brief Count this start and arm the watchdog
 *
 * A start counts as failed until USB is configured. After
 * `BOARD_RESCUE_MAX_FAILED_BOOTS` failed starts in a row the keyboard goes to
 * update mode, and so does a start after a watchdog reset. The counters are
 * kept in an RTC backup register (BOARD_RESCUE_REG) because the Wooting
 * bootloader runs between the reset and this firmware. Not checked on a
 * keyboard: whether the bootloader leaves register 19 and the reset flags
 * alone. If it does not, the counters start from zero every time and only
 * the recovery key combination is left (as before 2.12).
 *
 * @return None
 */
static void board_rescue_init(void) {
  board_reset_flags = (uint8_t)(RCU_RSTSCK >> 24);
  RCU_RSTSCK |= RCU_RSTSCK_RSTFC;

  const bool power_on =
      board_reset_flags & ((RCU_RSTSCK_PORRSTF | RCU_RSTSCK_BORRSTF) >> 24);
  const uint32_t word = BOARD_RESCUE_REG;
  const bool counters_valid = !power_on && (word >> 16) == BOARD_RESCUE_MAGIC;
  uint32_t fails = counters_valid ? (word & 0xFF) : 0;
  const uint32_t boots = (counters_valid ? (word >> 8) & 0xFF : 0) + 1;

#if BOARD_RESCUE_ON_WATCHDOG
  // Only trust the sticky watchdog flag when our own previous start armed it
  if (counters_valid && (board_reset_flags & (RCU_RSTSCK_FWDGTRSTF >> 24)))
    board_rescue();
#endif
  if (fails >= BOARD_RESCUE_MAX_FAILED_BOOTS)
    board_rescue();
  fails++;
  board_failed_boots = (uint8_t)fails;
  board_rescue_write(BOARD_RESCUE_WORD(fails, boots));

  // FWDGT on IRC32K (about 32 kHz) / 32, about 1 ms per count. Registers and
  // keys as the STM32's IWDG.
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
 * @brief 200 MHz from the 25 MHz crystal
 *
 * PLL: 25 MHz / 25 = 1 MHz, x 400 = 400 MHz VCO, / 2 = 200 MHz (Q = 9, the
 * 44.4 MHz output is unused: USB is clocked by the ULPI transceiver). AHB
 * 200 MHz, APB1 50 MHz (its timers 100 MHz), APB2 100 MHz (its timers
 * 200 MHz). The regulator's highest output and high-drive mode first, as
 * GigaDevice's system_gd32f4xx.c does for 200 MHz. Same tree as openwoot's
 * Wooting 80HE (CLOCK_TREE, boards/wooting-80he/src/lib.rs), except that
 * openwoot also quadruples the APB timer clocks (TIMERSEL), which Soul does
 * not need. Flash wait states are left alone, as by GigaDevice and openwoot.
 *
 * @return None
 */
static void board_clock_init(void) {
  RCU_CTL |= RCU_CTL_HXTALEN;
  // A crystal starts in a few milliseconds. Give up well inside the
  // watchdog's 2 s (this loop runs at 16 MHz, a few cycles a turn), so a dead
  // crystal goes straight to update mode instead of a watchdog reset.
  uint32_t timeout = 0;
  while (!(RCU_CTL & RCU_CTL_HXTALSTB))
    if (++timeout > 0x000FFFFF)
      board_error_handler();

  RCU_APB1EN |= RCU_APB1EN_PMUEN;
  __DSB();
  PMU_CTL |= PMU_CTL_LDOVS;

  RCU_CFG0 = (RCU_CFG0 & ~(RCU_CFG0_AHBPSC | RCU_CFG0_APB1PSC | RCU_CFG0_APB2PSC)) |
             RCU_AHB_CKSYS_DIV1 | RCU_APB1_CKAHB_DIV4 | RCU_APB2_CKAHB_DIV2;
  RCU_PLL = 25U | (400U << 6) | (((2U >> 1) - 1U) << 16) | RCU_PLLSRC_HXTAL |
            (9U << 24);
  RCU_CTL |= RCU_CTL_PLLEN;
  while (!(RCU_CTL & RCU_CTL_PLLSTB))
    ;

  PMU_CTL |= PMU_CTL_HDEN;
  while (!(PMU_CS & PMU_CS_HDRF))
    ;
  PMU_CTL |= PMU_CTL_HDS;
  while (!(PMU_CS & PMU_CS_HDSRF))
    ;

  RCU_CFG0 = (RCU_CFG0 & ~RCU_CFG0_SCS) | RCU_CKSYSSRC_PLLP;
  while ((RCU_CFG0 & RCU_CFG0_SCSS) != RCU_SCSS_PLLP)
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
  gpio_output_options_set(port, GPIO_OTYPE_PP, GPIO_OSPEED_50MHZ, pin);
  gpio_mode_set(port, GPIO_MODE_OUTPUT, GPIO_PUPD_NONE, pin);
}

/**
 * @brief USBHS with the external ULPI transceiver
 *
 * ULPI on alternate function 10, at the highest GPIO speed: clock PA5,
 * direction PC2, next PC3, stop PC0, data 0-7 PA3 PB0 PB1 PB10 PB11 PB12 PB13
 * PB5 (the chip's only ULPI pin set apart from DIR/NXT on ports H/I, which
 * the 80HE does not use). The transceiver's control line
 * (BOARD_ULPI_RESET_PORT/PIN, PC10 on the 80HE) is low while pins and clocks
 * are set up, then high, as openwoot does. VBUS sensing and the core's own
 * full-speed PHY are switched in the TinyUSB port header (dwc2_gd32f4.h).
 *
 * @return None
 */
static void board_usb_init(void) {
#if !defined(BOARD_USB_HS)
#error "gd32f4xx: USB runs through the ULPI transceiver, set usb.port to hs"
#endif
  rcu_periph_clock_enable(RCU_SYSCFG);

#if defined(BOARD_ULPI_RESET_PORT)
  board_gpio_output(BOARD_ULPI_RESET_PORT, BOARD_ULPI_RESET_PIN, false);
#endif

  static const struct {
    uint32_t port, pins;
  } ulpi[] = {
      {GPIOA, GPIO_PIN_3 | GPIO_PIN_5},
      {GPIOB, GPIO_PIN_0 | GPIO_PIN_1 | GPIO_PIN_5 | GPIO_PIN_10 | GPIO_PIN_11 |
                  GPIO_PIN_12 | GPIO_PIN_13},
      {GPIOC, GPIO_PIN_0 | GPIO_PIN_2 | GPIO_PIN_3},
  };
  for (uint32_t i = 0; i < M_ARRAY_SIZE(ulpi); i++) {
    gpio_af_set(ulpi[i].port, GPIO_AF_10, ulpi[i].pins);
    gpio_output_options_set(ulpi[i].port, GPIO_OTYPE_PP, GPIO_OSPEED_MAX,
                            ulpi[i].pins);
    gpio_mode_set(ulpi[i].port, GPIO_MODE_AF, GPIO_PUPD_NONE, ulpi[i].pins);
  }

  RCU_AHB1EN |= RCU_AHB1EN_USBHSEN | RCU_AHB1EN_USBHSULPIEN;
  __DSB();
  // Soft disconnect until TinyUSB connects (DCTL.SD)
  REG32(GD32_USBHS_BASE + 0x804U) |= BIT(1);

#if defined(BOARD_ULPI_RESET_PORT)
  GPIO_BOP(BOARD_ULPI_RESET_PORT) = BOARD_ULPI_RESET_PIN;
#endif
}

void board_init(void) {
  board_quiesce();
  board_rescue_init();
  board_clock_init();

  // GPIO ports A-D (everything the 80HE uses)
  rcu_periph_clock_enable(RCU_GPIOA);
  rcu_periph_clock_enable(RCU_GPIOB);
  rcu_periph_clock_enable(RCU_GPIOC);
  rcu_periph_clock_enable(RCU_GPIOD);

#if defined(BOARD_GPIO_LOW_PORTS)
  // Outputs that must be low from the start (Wooting 80HE: PB8, the LED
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

  // 1 ms tick (timer.c)
  SysTick_Config(F_CPU / 1000);

  // Cycle counter
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;

  // Every interrupt source is off or ours now
  __enable_irq();
}

void board_task(void) {
  FWDGT_CTL = FWDGT_KEY_RELOAD;

  if (board_failed_boots == 0)
    return;
  if (tud_mounted()) {
    // This start worked
    board_failed_boots = 0;
    board_rescue_write(BOARD_RESCUE_REG & ~0xFFU);
  }
}

// The link speed the PC chose (the program shows it, and the report timing
// counts in 125 us microframes at high speed): 8000 Hz needs high speed
bool soul_usb_high_speed(void) { return tud_speed_get() == TUSB_SPEED_HIGH; }

void board_error_handler(void) { board_rescue(); }

void board_reset(void) { NVIC_SystemReset(); }

void board_enter_bootloader(void) { board_rescue(); }

bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  // Read only, and only what reads without a fault: the bootloader, the
  // maker's pages at the end of flash (serial page, completion marker), and
  // the unique ID with the flash size word
  static const struct {
    uint32_t start, end;
  } regions[] = {
      {0x08000000, 0x08008000}, // Wooting bootloader
      {0x080FE000, 0x08100000}, // serial page, bootloader completion marker
      {0x1FFF7A10, 0x1FFF7A24}, // unique ID, memory density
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

uint32_t board_serial(char *buf) {
  const volatile uint8_t *uid = (const volatile uint8_t *)0x1FFF7A10;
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

void USBHS_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }

// MemManage, BusFault and UsageFault are disabled by default and escalate here
void HardFault_Handler(void) { board_rescue(); }
