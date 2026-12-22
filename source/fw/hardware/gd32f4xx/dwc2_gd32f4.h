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

// TinyUSB DWC2 port header for the GD32F4xx USBHS core with an external ULPI
// transceiver. build.py compiles copies of TinyUSB's dcd_dwc2.c and
// dwc2_common.c that include this file instead of TinyUSB's dwc2_stm32.h
// (see patch_dwc2 in build.py). Modelled on TinyUSB's dwc2_stm32.h and
// dwc2_gd32.h (MIT, Copyright (c) Ha Thach / tinyusb.org).
//
// Why a port header of its own: GigaDevice's USBHS is a DWC2 core laid out
// like the STM32F4's OTG_HS, but GigaDevice's register map ends at 0x3C
// (GCCFG, CID): GSNPSID and GHWCFG1-4 at 0x40-0x50 are marked reserved, and
// on the GD32VF103 TinyUSB found them reading zero. TinyUSB's driver reads
// the core version, the PHY type and the endpoint count from them, so here
// they come from the constants below instead (DWC2_GSNPSID / DWC2_GHWCFG2 /
// DWC2_GHWCFG4): a core older than 4.20a (self-clearing soft reset, as
// GigaDevice's manual describes it), slave mode (no DMA), a ULPI high-speed
// PHY, 6 endpoints (EP0-EP5) and 4 KB of FIFO RAM (openwoot,
// docs/hardware.md: "6 endpoints, 4096 bytes of FIFO RAM").

#pragma once

#include "gd32f4xx.h"

#define DWC2_EP_MAX 6

static const dwc2_controller_t _dwc2_controller[] = {
    {.reg_base = 0x40040000UL, .irqnum = USBHS_IRQn, .ep_count = DWC2_EP_MAX, .ep_fifo_size = 4096},
};

// An OTG core, version 2.81a (what the STM32F4's OTG_HS reports)
#define DWC2_GSNPSID(_dwc2) (DWC2_OTG_ID | 0x281AU)
// op_mode 0, arch 0 (slave), hs_phy_type 2 (ULPI), num_dev_ep 5
#define DWC2_GHWCFG2(_dwc2) ((uint32_t)((GHWCFG2_HSPHY_ULPI << 6) | ((DWC2_EP_MAX - 1) << 10)))
// phy_data_width 0: 8-bit PHY interface (ULPI)
#define DWC2_GHWCFG4(_dwc2) 0U

#define dwc2_dcd_int_enable(_rhport) NVIC_EnableIRQ(USBHS_IRQn)
#define dwc2_dcd_int_disable(_rhport) NVIC_DisableIRQ(USBHS_IRQn)

TU_ATTR_ALWAYS_INLINE static inline void dwc2_remote_wakeup_delay(void) {
  // About 1 ms
  uint32_t count = SystemCoreClock / 1000;
  while (count--)
    __NOP();
}

// GCCFG (0x38) bits, GigaDevice names
#define GD32_GCCFG_PWRON (1u << 16)    // internal full-speed PHY on
#define GD32_GCCFG_VBUSACEN (1u << 18) // VBUS A-device comparer
#define GD32_GCCFG_VBUSBCEN (1u << 19) // VBUS B-device comparer
#define GD32_GCCFG_VBUSIG (1u << 21)   // VBUS ignored

// Before the core reset: the external ULPI PHY does the line work, so the
// core's own full-speed PHY stays off, and its VBUS comparers too. VBUSIG
// stays CLEAR, as Wooting's own firmware has it (its TinyUSB fork,
// branch feature/gd32f4-improved, touches only PWRON in GCCFG for the ULPI
// PHY) and as openwoot sets it on purpose ("VBUS sensing off" by clearing
// that bit, crates/openwoot-gd32f4/src/usb/bus.rs), both running on real
// 80HEs; GigaDevice's own library leaves it clear for ULPI too. The
// B-session valid override that both use is set by TinyUSB's dcd_init
// (GOTGCTL BVALOEN | BVALOVAL). The earlier bundled build (2.09.1) set
// VBUSIG here, which is not what runs on this board.
static inline void dwc2_phy_init(dwc2_regs_t *dwc2, uint8_t hs_phy_type) {
  (void)hs_phy_type;
  dwc2->stm32_gccfg &= ~(GD32_GCCFG_PWRON | GD32_GCCFG_VBUSACEN | GD32_GCCFG_VBUSBCEN |
                         GD32_GCCFG_VBUSIG);
}

// After the core reset: the turnaround time (9 for an 8-bit ULPI PHY) is set
// by TinyUSB's phy_hs_init, and dcd_init sets DCFG.XCVRDLY because GHWCFG2
// above says ULPI (openwoot sets the same bit); nothing else to do
static inline void dwc2_phy_update(dwc2_regs_t *dwc2, uint8_t hs_phy_type) {
  (void)dwc2;
  (void)hs_phy_type;
}
