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

// TinyUSB DWC2 port header for the Geehy APM32F405's OTG_HS core with its
// on-chip high-speed PHY on PB14/PB15 (MAD68 HE Limited, keyboard.json
// "_soul": {"usb_hs_phy": true}). build.py compiles copies of TinyUSB's
// dcd_dwc2.c and dwc2_common.c that include this file instead of
// dwc2_stm32.h (patch_dwc2), and applies tinyusb_apm32.py to them.
//
// Full speed (the saved `usb_speed` 0, or a high-speed try that failed):
// exactly TinyUSB's STM32F4 code, the embedded full-speed PHY, as before.
//
// High speed (board_usb_hs_on(), decided once per start): the core is told
// it has a UTMI+ PHY (whatever GHWCFG2 says) with an 8-bit interface, so
// TinyUSB selects the internal high-speed PHY (GUSBCFG PHYSEL 0,
// ULPI_UTMI_SEL 0, PHYIF16 0, TRDT 9: the stock firmware's 0x40002400) and
// leaves DCFG.DSPD at high speed. The PHY itself was switched on before this
// by usb_hs.c, as the stock 105C v1.01 firmware does it (0x0802F9AC).

#pragma once

// TinyUSB's own STM32 hooks, renamed so the ones below can call them
#define dwc2_phy_init dwc2_stm32_phy_init
#define dwc2_phy_update dwc2_stm32_phy_update
#include "dwc2_stm32.h"
#undef dwc2_phy_init
#undef dwc2_phy_update

#include "soul_usb.h"

// GHWCFG2: the PHY type the driver goes by (bits 6..7); GHWCFG4: an 8-bit
// PHY interface (phy_data_width, bits 14..15) on the high-speed PHY
static inline uint32_t apm32_ghwcfg2(uint32_t v) {
  v &= ~(3u << 6);
  return board_usb_hs_on() ? v | ((uint32_t)GHWCFG2_HSPHY_UTMI << 6) : v;
}
#define DWC2_GSNPSID(_dwc2) ((_dwc2)->gsnpsid)
#define DWC2_GHWCFG2(_dwc2) apm32_ghwcfg2((_dwc2)->ghwcfg2)
#define DWC2_GHWCFG4(_dwc2)                                                    \
  (board_usb_hs_on() ? (_dwc2)->ghwcfg4 & ~(3u << 14) : (_dwc2)->ghwcfg4)

// The stock firmware's GCCFG on its high-speed path: 0x00210000 (bit 16 and
// NOVBUSSENS, VBUS not sensed), written before the core reset
#define APM32_HS_GCCFG 0x00210000u
// ... and its DCFG bits besides the speed (high speed = 0): 0x02200000
// (bits 21, 25), written before the core reset; dcd_init keeps them
#define APM32_HS_DCFG 0x02200000u

// Before the core reset
static inline void dwc2_phy_init(dwc2_regs_t *dwc2, uint8_t hs_phy_type) {
  if (hs_phy_type == GHWCFG2_HSPHY_NOT_SUPPORTED) {
    dwc2_stm32_phy_init(dwc2, hs_phy_type);
    return;
  }
  dwc2->stm32_gccfg = APM32_HS_GCCFG;
}

// After the core reset
static inline void dwc2_phy_update(dwc2_regs_t *dwc2, uint8_t hs_phy_type) {
  if (hs_phy_type == GHWCFG2_HSPHY_NOT_SUPPORTED) {
    dwc2_stm32_phy_update(dwc2, hs_phy_type);
    return;
  }
  dwc2->dcfg |= APM32_HS_DCFG;
}

// End of a bus reset (tinyusb_apm32.py): on the high-speed PHY the
// turnaround time follows the speed the PC picked, as the stock firmware's
// ENUMDNE handler does it (0x08030044: TRDT 9 at high speed, 5 at full
// speed behind a USB 1.1 hub). The full-speed PHY keeps TinyUSB's value.
static inline void dwc2_enum_done(dwc2_regs_t *dwc2, tusb_speed_t speed) {
  if (!board_usb_hs_on())
    return;
  dwc2->gusbcfg = (dwc2->gusbcfg & ~GUSBCFG_TRDT_Msk) |
                  ((speed == TUSB_SPEED_HIGH ? 9u : 5u) << GUSBCFG_TRDT_Pos);
}
