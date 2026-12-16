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

// STM32F401xE / STM32F411xE board support: 84 MHz from the HSE crystal, USB on
// OTG_FS, the factory ROM DFU bootloader (system memory, 0x1FFF0000, cannot be
// erased, so a bad image is always recoverable with BOOT0 or SP_BOOT), and the
// independent watchdog. Derived from the STM32F446 driver.

#include "hardware/hardware.h"
#if defined(RGB_NUM_LEDS)
#include "rgb.h"
#endif

#include "stm32f4xx_hal.h"
#include "tusb.h"

_Static_assert(F_CPU == 84000000 || F_CPU == 72000000,
               "board_clock_init sets 84 MHz or 72 MHz");
_Static_assert(BOARD_HSE_VALUE % 1000000 == 0 && BOARD_HSE_VALUE >= 4000000 &&
                   BOARD_HSE_VALUE <= 26000000,
               "HSE must be a whole number of MHz, 4-26 MHz");

/**
 * @brief Initialize the clock
 *
 * 84 MHz (the default): PLL input 1 MHz (HSE / M), VCO 336 MHz, P = 4, USB
 * 48 MHz (Q = 7). APB1 42 MHz (its timers 84 MHz), APB2 84 MHz, ADC 21 MHz:
 * the same peripheral clocks as the F405 at 168 MHz, which the shared RGB
 * code depends on. An F411 runs this image at 84 MHz too.
 *
 * 72 MHz (`hardware.sysclk`, Keychron / Lemokey HE boards, the clock their
 * own firmware runs at): PLL input 2 MHz (16 MHz HSE / 8), VCO 288 MHz,
 * P = 4, Q = 6 for 48 MHz USB, exactly Keychron's settings. APB1 36 MHz (its
 * timers 72 MHz), APB2 72 MHz. TIM10 (the multiplexer settle timer) runs at
 * F_CPU either way, so ADC_SAMPLE_DELAY stays in microseconds.
 *
 * @return None
 */
static void board_clock_init(void) {
  RCC_OscInitTypeDef rcc_osc_init = {0};
  RCC_ClkInitTypeDef rcc_clk_init = {0};

  __HAL_RCC_PWR_CLK_ENABLE();
  __HAL_PWR_VOLTAGESCALING_CONFIG(PWR_REGULATOR_VOLTAGE_SCALE2);

  rcc_osc_init.OscillatorType = RCC_OSCILLATORTYPE_HSE;
  rcc_osc_init.HSEState = RCC_HSE_ON;
  rcc_osc_init.PLL.PLLState = RCC_PLL_ON;
  rcc_osc_init.PLL.PLLSource = RCC_PLLSOURCE_HSE;
#if F_CPU == 72000000
#if BOARD_HSE_VALUE % 2000000 == 0
  // 2 MHz PLL input (ST's recommendation for the least jitter)
  rcc_osc_init.PLL.PLLM = BOARD_HSE_VALUE / 2000000;
  rcc_osc_init.PLL.PLLN = 144;
#else
  rcc_osc_init.PLL.PLLM = BOARD_HSE_VALUE / 1000000;
  rcc_osc_init.PLL.PLLN = 288;
#endif
  rcc_osc_init.PLL.PLLP = RCC_PLLP_DIV4;
  rcc_osc_init.PLL.PLLQ = 6;
#else
  rcc_osc_init.PLL.PLLM = BOARD_HSE_VALUE / 1000000;
  rcc_osc_init.PLL.PLLN = 336;
  rcc_osc_init.PLL.PLLP = RCC_PLLP_DIV4;
  rcc_osc_init.PLL.PLLQ = 7;
#endif
  if (HAL_RCC_OscConfig(&rcc_osc_init) != HAL_OK)
    board_error_handler();

  rcc_clk_init.ClockType = RCC_CLOCKTYPE_SYSCLK | RCC_CLOCKTYPE_HCLK |
                           RCC_CLOCKTYPE_PCLK1 | RCC_CLOCKTYPE_PCLK2;
  rcc_clk_init.SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK;
  rcc_clk_init.AHBCLKDivider = RCC_SYSCLK_DIV1;
  rcc_clk_init.APB1CLKDivider = RCC_HCLK_DIV2;
  rcc_clk_init.APB2CLKDivider = RCC_HCLK_DIV1;
  // 72 or 84 MHz at 2.7-3.6 V: 2 wait states
  if (HAL_RCC_ClockConfig(&rcc_clk_init, FLASH_LATENCY_2) != HAL_OK)
    board_error_handler();
}

/**
 * @brief Initialize the USB (OTG_FS, PA11 D-, PA12 D+)
 *
 * @return None
 */
static void board_usb_init(void) {
  GPIO_InitTypeDef gpio_init = {0};

#if !defined(BOARD_USB_FS)
#error "The STM32F401 has only a full-speed USB core: set usb.port to fs"
#endif

  __HAL_RCC_GPIOA_CLK_ENABLE();

  gpio_init.Pin = GPIO_PIN_11 | GPIO_PIN_12;
  gpio_init.Mode = GPIO_MODE_AF_PP;
  gpio_init.Pull = GPIO_NOPULL;
  gpio_init.Speed = GPIO_SPEED_FREQ_VERY_HIGH;
  gpio_init.Alternate = GPIO_AF10_OTG_FS;
  HAL_GPIO_Init(GPIOA, &gpio_init);

  __HAL_RCC_USB_OTG_FS_CLK_ENABLE();

  // Disable VBUS sensing (this OTG core version has NOVBUSSENS, not VBDEN):
  // keyboards are bus powered and rarely wire PA9 to VBUS
  USB_OTG_FS->GCCFG |= USB_OTG_GCCFG_NOVBUSSENS;
  USB_OTG_FS->GCCFG &= ~(USB_OTG_GCCFG_VBUSBSEN | USB_OTG_GCCFG_VBUSASEN);
}

/**
 * @brief Start the independent watchdog (LSI about 32 kHz / 32, about 1 ms
 * per count)
 *
 * A system reset stops it again, so the jump to the ROM bootloader (which
 * happens right after a reset) never runs with it.
 *
 * @return None
 */
static void board_watchdog_init(void) {
  _Static_assert(BOARD_RESCUE_WATCHDOG_MS >= 1 &&
                     BOARD_RESCUE_WATCHDOG_MS <= 4095,
                 "Invalid watchdog timeout");
  IWDG->KR = 0xCCCC;
  IWDG->KR = 0x5555;
  IWDG->PR = 3; // divide by 32 (flash.c puts it back to this after an erase)
  IWDG->RLR = BOARD_RESCUE_WATCHDOG_MS;
  for (uint32_t i = 0; IWDG->SR && i < 200000; i++)
    ;
  IWDG->KR = 0xAAAA;
}

static void board_bootloader_jump(void) {
  volatile const uint32_t *bootloader_vector =
      (volatile const uint32_t *)BOOTLOADER_ADDR;
  uint32_t sp = bootloader_vector[0];
  uint32_t bootloader_entry = bootloader_vector[1];

  SysTick->CTRL = 0;
  SysTick->LOAD = 0;
  SysTick->VAL = 0;

  // Disable all interrupts
  for (uint32_t i = 0; i < M_ARRAY_SIZE(NVIC->ICER); i++) {
    NVIC->ICER[i] = 0xFFFFFFFF;
    NVIC->ICPR[i] = 0xFFFFFFFF;
  }

  // Map system memory at 0 too, as a BOOT0 start does
  __HAL_RCC_SYSCFG_CLK_ENABLE();
  __HAL_SYSCFG_REMAPMEMORY_SYSTEMFLASH();

  SCB->VTOR = (uint32_t)BOOTLOADER_ADDR;

  __set_MSP(sp);
  __set_PSP(sp);

  ((void (*)(void))bootloader_entry)();
  while (1)
    ;
}

extern uint32_t _board_bootloader_flag[];
#define BOARD_BOOTLOADER_FLAG _board_bootloader_flag[0]
// Second word of the 16 bytes kept at the top of RAM: a sleep request
#define BOARD_SLEEP_FLAG _board_bootloader_flag[1]

void board_init(void) {
  // Enter the bootloader before the clocks are set up: it expects the reset
  // state (HSI, no PLL)
  if (BOARD_BOOTLOADER_FLAG == BOOTLOADER_MAGIC) {
    BOARD_BOOTLOADER_FLAG = 0;
    board_bootloader_jump();
  }
#if defined(KEYCHRON_HE)
  // Asked for by keychron.c before the reset: sleep until USB or the mode
  // switch changes (it resets the chip then), before the watchdog starts
  if (BOARD_SLEEP_FLAG == KEYCHRON_SLEEP_MAGIC) {
    BOARD_SLEEP_FLAG = 0;
    keychron_sleep();
  }
#endif

  board_watchdog_init();

  HAL_Init();

  board_clock_init();
  board_usb_init();

  // Board pins that must be set before anything else runs (sensor power, a
  // radio module held in reset: see keychron.c)
  board_keyboard_init();

  // Enable cycle counter
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;
}

void board_error_handler(void) {
  // The watchdog resets the board
  __disable_irq();
  while (1)
    ;
}

__attribute__((weak)) void board_keyboard_init(void) {}

__attribute__((weak)) void board_keyboard_task(void) {}

void board_task(void) {
  IWDG->KR = 0xAAAA;
  board_keyboard_task();

#if defined(RGB_NUM_LEDS)
  rgb_task();
#endif
}

void board_reset(void) { NVIC_SystemReset(); }

#if defined(KEYCHRON_HE)
void board_request_sleep(void) {
  BOARD_SLEEP_FLAG = KEYCHRON_SLEEP_MAGIC;
  NVIC_SystemReset();
}
#endif

void board_enter_bootloader(void) {
  BOARD_BOOTLOADER_FLAG = BOOTLOADER_MAGIC;
  NVIC_SystemReset();
}

uint32_t board_serial(char *buf) {
  const volatile uint8_t *uid = (const volatile uint8_t *)UID_BASE;
  // Use the 96-bit unique ID as the serial number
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

void SysTick_Handler(void) { HAL_IncTick(); }

void OTG_FS_IRQHandler(void) { tud_int_handler(BOARD_TUD_RHPORT); }
