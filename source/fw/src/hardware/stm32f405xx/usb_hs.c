/*
 * Soul 2.10: 8000 Hz on the MAD68 HE Limited, opt-in, with its own way back
 * to full speed (fw/include/soul_usb.h).
 *
 * The stock 105C v1.01 firmware runs USB on the APM32F405's high-speed PHY
 * (code at 0x0802F9AC: the OTG_HS clock on and reset, the Geehy PHY
 * registers at OTG_HS + 0x200, GUSBCFG 0x40002400, DCFG 0x02200000 = high
 * speed, GCCFG 0x00210000; every endpoint has bInterval 1 = 125 us). Soul
 * switches it on the same way when the saved `usb_speed` is 1.
 *
 * Nothing here has run on the real board. So a try is kept in two RAM words
 * that survive a reset (linker: _board_usb, 0x2001FFE0, cleared at power-up):
 * TRYING from just before the PHY is touched until a PC has set the keyboard
 * up, FELL once a try failed. A start that sees FELL stays at full speed (the
 * known-good path) until the power goes off or the app asks again.
 * A try fails when
 *   - the PHY's clock never lets the core reset finish (checked here, with a
 *     time limit, before TinyUSB starts): full speed in the same start;
 *   - no PC has set the keyboard up BOARD_USB_HS_WAIT_MS after the start (or
 *     after the PC's first request): a restart at full speed;
 *   - anything resets the keyboard (watchdog, fault) during the try: the next
 *     start is at full speed (board_rescue_init, HardFault_Handler).
 * The saved setting is never changed by a failed try: a PC that was asleep
 * at power-up does not lose it. Behind a USB 1.1 hub the PC sets the
 * keyboard up at full speed on the high-speed PHY; that counts as working.
 *
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 */
#include "matrix.h"
#include "soul_usb.h"

#if defined(BOARD_USB_HS_OPT)

#include <stddef.h>

#include "soul.h"
#include "stm32f4xx_hal.h"
#include "tusb.h"
#include "wear_leveling.h"

// Two words at the top of RAM, never cleared by startup (linker script)
extern uint32_t _board_usb[];
#define USB_HS_WORD _board_usb[0]
#define USB_HS_CHECK _board_usb[1] // ~USB_HS_WORD
#define USB_HS_MAGIC 0x48535500u   // "HSU" in the top 3 bytes, flags below
#define USB_HS_TRYING 0x01u
#define USB_HS_FELL 0x02u

// Geehy's PHY registers (vsf usb_common.c: USB_SWITCH, POWERON_CORE,
// OTG_SUSPENDM at +0x00 / +0x04 / +0x10; +0x24 bits 0..2 the reference clock
// setting: 5 on the MAD68's 16 MHz crystal, 7 on the 12 MHz Bytech boards)
#define USB_HS_PHY ((volatile uint8_t *)(USB_OTG_HS_PERIPH_BASE + 0x200u))
#define USB_HS_DEVICE                                                          \
  ((USB_OTG_DeviceTypeDef *)(USB_OTG_HS_PERIPH_BASE + USB_OTG_DEVICE_BASE))
#define USB_HS_PCGCCTL                                                         \
  (*(volatile uint32_t *)(USB_OTG_HS_PERIPH_BASE + USB_OTG_PCGCCTL_BASE))

// -1 not decided yet, 0 full-speed PHY, 1 high-speed PHY (this start)
static int8_t usb_hs_state = -1;
// When the wait for the PC started (the try, then the PC's first request)
static uint32_t usb_hs_since;
static bool usb_hs_talked;
// 0xB7 set: restart once the reply is out
static bool usb_hs_restart;
static uint32_t usb_hs_restart_at;

static uint8_t usb_hs_flags(void) {
  const uint32_t w = USB_HS_WORD;
  if ((w & 0xFFFFFF00u) != USB_HS_MAGIC || USB_HS_CHECK != ~w)
    return 0;
  return (uint8_t)(w & (USB_HS_TRYING | USB_HS_FELL));
}

static void usb_hs_set_flags(uint8_t flags) {
  const uint32_t w = USB_HS_MAGIC | flags;
  USB_HS_WORD = w;
  USB_HS_CHECK = ~w;
}

bool board_usb_hs_boot(bool counters_valid) {
  uint8_t f = counters_valid ? usb_hs_flags() : 0;
  const bool cut = f & USB_HS_TRYING;
  if (cut)
    f = (uint8_t)((f & ~USB_HS_TRYING) | USB_HS_FELL);
  usb_hs_set_flags(f);
  return cut;
}

bool board_usb_hs_fault(void) {
  const uint8_t f = usb_hs_flags();
  if (!(f & USB_HS_TRYING))
    return false;
  usb_hs_set_flags((uint8_t)((f & ~USB_HS_TRYING) | USB_HS_FELL));
  return true;
}

// Wait (at most 10 ms) until the bits in `mask` of GRSTCTL read `want`
static bool usb_hs_wait(uint32_t mask, uint32_t want) {
  const uint32_t start = DWT->CYCCNT;
  while ((USB_OTG_HS->GRSTCTL & mask) != want)
    if (DWT->CYCCNT - start > F_CPU / 100)
      return false;
  return true;
}

/**
 * @brief Switch the high-speed PHY on, as the stock firmware does, and reset
 * the core on it
 *
 * The core reset only finishes when the PHY gives the core its clock, so a
 * PHY that does not start shows here (in at most 30 ms), before TinyUSB's
 * own reset (which would wait for ever, until the watchdog).
 *
 * @return true when the core reset finished
 */
static bool usb_hs_phy_start(void) {
  RCC->AHB1ENR |= RCC_AHB1ENR_OTGHSEN;
  RCC->AHB1LPENR |= RCC_AHB1LPENR_OTGHSLPEN;
  RCC->AHB1RSTR |= RCC_AHB1RSTR_OTGHRST;
  RCC->AHB1RSTR &= ~RCC_AHB1RSTR_OTGHRST;

  // Byte writes, as stock (0x0802F9EC-0x0802FA10)
  volatile uint8_t *phy = USB_HS_PHY;
  phy[0x00] |= 1u;
  phy[0x04] |= 1u;
  phy[0x10] |= 1u;
  phy[0x24] = (uint8_t)((phy[0x24] & ~7u) | 5u);

  USB_OTG_HS->GUSBCFG = 0x40002400u; // device mode, TRDT 9, UTMI+ 8-bit PHY
  USB_HS_DEVICE->DCFG = 0x02200000u; // high speed
  USB_HS_PCGCCTL = 0;
  USB_OTG_HS->GCCFG = 0x00210000u; // VBUS not sensed

  if (!usb_hs_wait(USB_OTG_GRSTCTL_AHBIDL, USB_OTG_GRSTCTL_AHBIDL))
    return false;
  USB_OTG_HS->GRSTCTL = USB_OTG_GRSTCTL_CSRST;
  return usb_hs_wait(USB_OTG_GRSTCTL_CSRST, 0) &&
         usb_hs_wait(USB_OTG_GRSTCTL_AHBIDL, USB_OTG_GRSTCTL_AHBIDL);
}

// Back to the state board_usb_init left: a fresh core, VBUS not sensed
static void usb_hs_phy_undo(void) {
  RCC->AHB1RSTR |= RCC_AHB1RSTR_OTGHRST;
  RCC->AHB1RSTR &= ~RCC_AHB1RSTR_OTGHRST;
  USB_OTG_HS->GCCFG |= USB_OTG_GCCFG_NOVBUSSENS;
  USB_OTG_HS->GCCFG &= ~(USB_OTG_GCCFG_VBUSBSEN | USB_OTG_GCCFG_VBUSASEN);
}

static bool usb_hs_decide(void) {
  const uint8_t f = usb_hs_flags();
  if (soul_settings->usb_speed != 1 || (f & USB_HS_FELL))
    return false;
  // From here on, a reset of any kind counts as a failed try
  usb_hs_set_flags(f | USB_HS_TRYING);
  if (!usb_hs_phy_start()) {
    usb_hs_phy_undo();
    usb_hs_set_flags(f | USB_HS_FELL);
    return false;
  }
  usb_hs_since = HAL_GetTick();
  return true;
}

bool board_usb_hs_on(void) {
  if (usb_hs_state < 0)
    usb_hs_state = usb_hs_decide() ? 1 : 0;
  return usb_hs_state == 1;
}

bool soul_usb_high_speed(void) { return tud_speed_get() == TUSB_SPEED_HIGH; }

// The resting points are measured again this long after a PC first sets the
// keyboard up with the high-speed PHY on (2.10.1)
#if !defined(BOARD_USB_HS_REST_MS)
#define BOARD_USB_HS_REST_MS 1000u
#endif
static bool usb_hs_rest_done;
static uint32_t usb_hs_mounted_at;

bool board_usb_hs_task(void) {
  if (usb_hs_restart) {
    if (HAL_GetTick() - usb_hs_restart_at < BOARD_USB_HS_RESTART_MS)
      return false;
    // A new choice: the next start goes by the setting alone
    usb_hs_set_flags(0);
    return true;
  }
  // The high-speed PHY shifts every sensor reading the same way once it is
  // on (owner's MAD68 at 8000 Hz, 2.10: every key read about 1.7 mm deep with
  // nothing touching it). The resting points were measured at power-up,
  // before the PHY came on, and rest tracking only follows a key a little
  // way down, so they are measured again once the link is up and settled.
  if (usb_hs_state == 1 && !usb_hs_rest_done) {
    if (!tud_mounted()) {
      usb_hs_mounted_at = 0;
    } else if (!usb_hs_mounted_at) {
      usb_hs_mounted_at = HAL_GetTick() | 1u;
    } else if (HAL_GetTick() - usb_hs_mounted_at >= BOARD_USB_HS_REST_MS) {
      usb_hs_rest_done = true;
      matrix_recalibrate(false);
    }
  }
  if (usb_hs_state != 1)
    return false;
  const uint8_t f = usb_hs_flags();
  if (!(f & USB_HS_TRYING))
    return false;
  if (tud_mounted()) {
    // A PC set the keyboard up: the try worked
    usb_hs_set_flags((uint8_t)(f & ~USB_HS_TRYING));
    return false;
  }
  if (!usb_hs_talked && tud_connected()) {
    // The PC is talking: it gets the full wait from now
    usb_hs_talked = true;
    usb_hs_since = HAL_GetTick();
  }
  if (HAL_GetTick() - usb_hs_since < BOARD_USB_HS_WAIT_MS)
    return false;
  usb_hs_set_flags((uint8_t)((f & ~USB_HS_TRYING) | USB_HS_FELL));
  return true;
}

bool board_usb_speed_command(const uint8_t *in, uint8_t *out) {
  // [1] 0 get, 1 set ([2] 0 full speed, 1 high speed)
  if (in[1] > 1 || (in[1] == 1 && in[2] > 1))
    return false;
  if (in[1] == 1) {
    const uint8_t v = in[2];
    if (!wear_leveling_write(SOUL_SETTINGS_OFFSET +
                                 offsetof(soul_settings_t, usb_speed),
                             &v, 1))
      return false;
    // [6] 1 = the keyboard restarts in a moment to use it (on the
    // high-speed PHY now and full speed asked for, or the other way round)
    const bool restart = (v == 1) != (usb_hs_state == 1);
    if (restart) {
      usb_hs_restart = true;
      usb_hs_restart_at = HAL_GetTick();
    }
    out[6] = restart;
  }
  // [1] the setting, [2] the link is high speed now, [3] this board can do
  // high speed, [4] a high-speed try failed since power-up (so this start
  // runs at full speed), [5] this start runs the high-speed PHY (with [2] 0:
  // a USB 1.1 port or hub in the way)
  out[1] = soul_settings->usb_speed;
  out[2] = soul_usb_high_speed();
  out[3] = 1;
  out[4] = (usb_hs_flags() & USB_HS_FELL) ? 1 : 0;
  out[5] = usb_hs_state == 1;
  return true;
}

#endif
