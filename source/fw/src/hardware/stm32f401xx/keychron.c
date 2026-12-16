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

// Keychron / Lemokey Hall effect boards (STM32F401): the pins around the key
// scan. Pin names come from Keychron's GPL QMK source (keyboards/keychron/
// common/analog_matrix/analog_matrix_scan.c, common/wireless/*.c and each
// board's config.h), written into each keyboard's config.h by
// tools/gen_keychron.py.
//
// - Sensor power on (PC13 high on every board that defines it).
// - The LKBT51 Bluetooth / 2.4 GHz module held in reset (PC4 low). Soul is
//   wired only; the module and its own firmware are left alone, so the stock
//   firmware brings wireless back.
// - The RGB driver held in shutdown (SDB low): Soul has no SNLED27351 driver.
// - The factory calibration EEPROM's write-protect pin pulled up (writes
//   blocked). Soul never writes that EEPROM.
// - The Mac/Win slide switch picks the default layer.
// - With no USB power and no USB host for KEYCHRON_SLEEP_AFTER_MS, the board
//   stops (sensors off) until USB power comes or the mode switch moves, so a
//   board left on Bluetooth / 2.4 GHz does not drain its battery.

#include "hardware/hardware.h"

#if defined(KEYCHRON_HE)

#include "stm32f4xx_hal.h"
#include "tusb.h"

#if !defined(KEYCHRON_SLEEP_AFTER_MS)
#define KEYCHRON_SLEEP_AFTER_MS 10000
#endif

static void keychron_pin_output(GPIO_TypeDef *port, uint16_t pin, bool high) {
  GPIO_InitTypeDef gpio_init = {0};
  HAL_GPIO_WritePin(port, pin, high ? GPIO_PIN_SET : GPIO_PIN_RESET);
  gpio_init.Pin = pin;
  gpio_init.Mode = GPIO_MODE_OUTPUT_PP;
  gpio_init.Pull = GPIO_NOPULL;
  gpio_init.Speed = GPIO_SPEED_FREQ_LOW;
  HAL_GPIO_Init(port, &gpio_init);
}

static void keychron_pin_input(GPIO_TypeDef *port, uint16_t pin,
                               uint32_t pull) {
  GPIO_InitTypeDef gpio_init = {0};
  gpio_init.Pin = pin;
  gpio_init.Mode = GPIO_MODE_INPUT;
  gpio_init.Pull = pull;
  HAL_GPIO_Init(port, &gpio_init);
}

static bool keychron_pin_high(GPIO_TypeDef *port, uint16_t pin) {
  return (port->IDR & pin) != 0;
}

/**
 * @brief Set the pins around the scan
 *
 * @param sensors_on Sensor power on (run) or off (sleep)
 */
static void keychron_pins(bool sensors_on) {
  __HAL_RCC_GPIOA_CLK_ENABLE();
  __HAL_RCC_GPIOB_CLK_ENABLE();
  __HAL_RCC_GPIOC_CLK_ENABLE();
  __HAL_RCC_GPIOD_CLK_ENABLE();

#if defined(KEYCHRON_RADIO_RESET_PORT)
  // Low = the module held in reset (Keychron's lkbt51_init pulses it low)
  keychron_pin_output(KEYCHRON_RADIO_RESET_PORT, KEYCHRON_RADIO_RESET_PIN,
                      false);
#endif
#if defined(KEYCHRON_LED_SDB_PORT)
  keychron_pin_output(KEYCHRON_LED_SDB_PORT, KEYCHRON_LED_SDB_PIN, false);
#endif
#if defined(KEYCHRON_EEPROM_WP_PORT)
  keychron_pin_input(KEYCHRON_EEPROM_WP_PORT, KEYCHRON_EEPROM_WP_PIN,
                     GPIO_PULLUP);
#endif
#if defined(KEYCHRON_WAKE_PORT)
  keychron_pin_input(KEYCHRON_WAKE_PORT, KEYCHRON_WAKE_PIN, GPIO_PULLUP);
#endif
#if defined(KEYCHRON_OS_SWITCH_PORT)
  keychron_pin_input(KEYCHRON_OS_SWITCH_PORT, KEYCHRON_OS_SWITCH_PIN,
                     GPIO_PULLUP);
#endif
#if defined(KEYCHRON_USB_SENSE_PORT)
  keychron_pin_input(KEYCHRON_USB_SENSE_PORT, KEYCHRON_USB_SENSE_PIN,
                     KEYCHRON_USB_SENSE_LEVEL ? GPIO_PULLDOWN : GPIO_PULLUP);
#endif
#if defined(KEYCHRON_BT_SWITCH_PORT)
  keychron_pin_input(KEYCHRON_BT_SWITCH_PORT, KEYCHRON_BT_SWITCH_PIN,
                     GPIO_NOPULL);
#endif
#if defined(KEYCHRON_P24G_SWITCH_PORT)
  keychron_pin_input(KEYCHRON_P24G_SWITCH_PORT, KEYCHRON_P24G_SWITCH_PIN,
                     GPIO_NOPULL);
#endif
#if defined(KEYCHRON_SENSOR_POWER_PORT)
  keychron_pin_output(KEYCHRON_SENSOR_POWER_PORT, KEYCHRON_SENSOR_POWER_PIN,
                      sensors_on ? KEYCHRON_SENSOR_POWER_LEVEL
                                 : !KEYCHRON_SENSOR_POWER_LEVEL);
#else
  (void)sensors_on;
#endif
}

void board_keyboard_init(void) {
  keychron_pins(true);
  // The sensors settle while USB, the settings and the ADC start up; the
  // analog driver also drops the first frames (ADC_SKIP_FIRST_FRAMES)
}

uint8_t keychron_default_layer(void) {
#if defined(KEYCHRON_OS_SWITCH_PORT)
  // Soul keeps the Windows layers on 0/1 and the Mac layers on 2/3. Which
  // pin level means Windows comes from each board's dip_switch_update_kb
  // (most: low; K4 HE and K10 HE: high).
  return keychron_pin_high(KEYCHRON_OS_SWITCH_PORT, KEYCHRON_OS_SWITCH_PIN) ==
                 (bool)KEYCHRON_OS_SWITCH_WIN_LEVEL
             ? 0
             : 2;
#else
  return 0;
#endif
}

/**
 * @brief USB power present (from the power sense pin; true without one)
 */
static bool keychron_usb_power(void) {
#if defined(KEYCHRON_USB_SENSE_PORT)
  return keychron_pin_high(KEYCHRON_USB_SENSE_PORT, KEYCHRON_USB_SENSE_PIN) ==
         (bool)KEYCHRON_USB_SENSE_LEVEL;
#else
  return true;
#endif
}

void board_keyboard_task(void) {
#if defined(KEYCHRON_USB_SENSE_PORT)
  // On battery with no host: sleep. A host that has configured the board
  // always keeps it awake, whatever the sense pin says.
  static uint32_t awake_since;
  static bool started;
  const uint32_t now = timer_read();
  if (!started || tud_mounted() || keychron_usb_power()) {
    started = true;
    awake_since = now;
  } else if (now - awake_since >= KEYCHRON_SLEEP_AFTER_MS) {
    board_request_sleep();
  }
#endif
}

#if defined(KEYCHRON_USB_SENSE_PORT)
static void keychron_wake_on(GPIO_TypeDef *port, uint16_t pin, uint32_t pull) {
  GPIO_InitTypeDef gpio_init = {0};
  gpio_init.Pin = pin;
  gpio_init.Mode = GPIO_MODE_IT_RISING_FALLING;
  gpio_init.Pull = pull;
  HAL_GPIO_Init(port, &gpio_init);
  const uint32_t n = 31u - (uint32_t)__builtin_clz(pin);
  const IRQn_Type irq = n <= 4    ? (IRQn_Type)(EXTI0_IRQn + (int)n)
                        : n <= 9 ? EXTI9_5_IRQn
                                 : EXTI15_10_IRQn;
  NVIC_ClearPendingIRQ(irq);
  NVIC_EnableIRQ(irq);
}
#endif

void keychron_sleep(void) {
#if defined(KEYCHRON_USB_SENSE_PORT)
  // Runs right after a reset: HSI clock, no HAL tick, watchdog not started
  __disable_irq();
  keychron_pins(false);
  // The shift register lines float otherwise (Keychron pulls them down)
  keychron_pin_input(ADC_MUX_SHIFT_DS_PORT, ADC_MUX_SHIFT_DS_PIN,
                     GPIO_PULLDOWN);
  keychron_pin_input(ADC_MUX_SHIFT_CP_PORT, ADC_MUX_SHIFT_CP_PIN,
                     GPIO_PULLDOWN);
  keychron_pin_input(ADC_MUX_SHIFT_MR_PORT, ADC_MUX_SHIFT_MR_PIN,
                     GPIO_PULLDOWN);

  // Wake (with interrupts masked, a pending enabled line still ends WFI) on
  // USB power or the mode switch moving
  __HAL_RCC_SYSCFG_CLK_ENABLE();
  __HAL_RCC_PWR_CLK_ENABLE();
  keychron_wake_on(KEYCHRON_USB_SENSE_PORT, KEYCHRON_USB_SENSE_PIN,
                   KEYCHRON_USB_SENSE_LEVEL ? GPIO_PULLDOWN : GPIO_PULLUP);
#if defined(KEYCHRON_BT_SWITCH_PORT)
  const bool bt = keychron_pin_high(KEYCHRON_BT_SWITCH_PORT,
                                    KEYCHRON_BT_SWITCH_PIN);
  keychron_wake_on(KEYCHRON_BT_SWITCH_PORT, KEYCHRON_BT_SWITCH_PIN,
                   GPIO_NOPULL);
#endif
#if defined(KEYCHRON_P24G_SWITCH_PORT)
  const bool p24g = keychron_pin_high(KEYCHRON_P24G_SWITCH_PORT,
                                      KEYCHRON_P24G_SWITCH_PIN);
  keychron_wake_on(KEYCHRON_P24G_SWITCH_PORT, KEYCHRON_P24G_SWITCH_PIN,
                   GPIO_NOPULL);
#endif
  for (volatile uint32_t i = 0; i < 1000; i++)
    ;
  EXTI->PR = 0xFFFFFFFFu;

  // Only sleep if USB power is still away and the switch has not moved since
  // the lines were armed: a change before that has no edge to wake on
  bool stay = !keychron_usb_power();
#if defined(KEYCHRON_BT_SWITCH_PORT)
  stay &= keychron_pin_high(KEYCHRON_BT_SWITCH_PORT, KEYCHRON_BT_SWITCH_PIN) ==
          bt;
#endif
#if defined(KEYCHRON_P24G_SWITCH_PORT)
  stay &= keychron_pin_high(KEYCHRON_P24G_SWITCH_PORT,
                            KEYCHRON_P24G_SWITCH_PIN) == p24g;
#endif
  if (stay)
    HAL_PWR_EnterSTOPMode(PWR_LOWPOWERREGULATOR_ON, PWR_STOPENTRY_WFI);
#endif
  // Woken: start over (the scan comes back from a clean boot)
  NVIC_SystemReset();
}

#endif
