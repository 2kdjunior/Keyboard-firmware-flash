/*
 * TinyUSB DWC2 port header for the Nations N32H48x USB_HS core (a DWC2 OTG
 * core at 0x40040000 with its own high-speed UTMI PHY, interrupt 116).
 * build.py compiles copies of TinyUSB's dcd_dwc2.c and dwc2_common.c that
 * include this file instead of TinyUSB's dwc2_stm32.h (patch_dwc2), with the
 * fixes in tinyusb_n32h.py. Modelled on TinyUSB's dwc2_stm32.h (MIT,
 * Copyright (c) Ha Thach / tinyusb.org) and Soul's dwc2_gd32f4.h.
 *
 * Facts from open-magger60 (Apache-2.0, port/n32h48x/usb_hs.c and
 * USB_BRINGUP_NOTES.md, proven on a Luminkey Magger60 HE): the clock and PHY
 * bits in RCC USBHSCTRL1/2 (0x40021084 / 0x40021088), what goes before and
 * after the core reset, force device mode, high speed, TRDT 9 (8-bit UTMI),
 * and a FIFO layout inside 0x100 words (what the maker's bootloader uses).
 * What each PHY bit means is not published; the values are the ones that
 * made the keyboard enumerate.
 *
 * Not known for this core and so given here (as dwc2_gd32f4.h does): the
 * hardware-configuration words. GHWCFG2 says slave mode (no DMA), a UTMI+
 * high-speed PHY and DWC2_EP_MAX endpoints; GHWCFG4 an 8-bit PHY interface.
 * The ID word is read from the core; only if it does not look like a DWC2
 * core is a stand-in used.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

#include "n32h48x.h"

// Soul uses endpoints 0..4 (IN 1..4, OUT 1..2). The stock firmware uses
// endpoint 10, so the core has more; 8 keeps the tables small.
#define DWC2_EP_MAX 8

// 1 KB of FIFO = 0x100 words, what the maker's bootloader sets up. Soul's
// endpoints need about 0x90 (RX 64 words, EP0 16, EP1..4 16 each).
static const dwc2_controller_t _dwc2_controller[] = {
    {.reg_base = N32H_USBHS_BASE, .irqnum = USB_HS_IRQn, .ep_count = DWC2_EP_MAX, .ep_fifo_size = 1024},
};

TU_ATTR_ALWAYS_INLINE static inline uint32_t n32h_dwc2_gsnpsid(dwc2_regs_t *dwc2) {
  const uint32_t id = dwc2->gsnpsid;
  const uint32_t kind = id & 0xFFFF0000u;
  if (kind == DWC2_OTG_ID || kind == DWC2_FS_IOT_ID || kind == DWC2_HS_IOT_ID)
    return id;
  return DWC2_OTG_ID | 0x420AU; // stand-in: an OTG core, 4.20a
}

#define DWC2_GSNPSID(_dwc2) n32h_dwc2_gsnpsid(_dwc2)
// op_mode 0, arch 0 (slave), hs_phy_type 1 (UTMI+), num_dev_ep
#define DWC2_GHWCFG2(_dwc2) ((uint32_t)((GHWCFG2_HSPHY_UTMI << 6) | ((DWC2_EP_MAX - 1) << 10)))
// phy_data_width 0: 8-bit UTMI interface (TinyUSB then sets TRDT 9)
#define DWC2_GHWCFG4(_dwc2) 0U

#define dwc2_dcd_int_enable(_rhport) NVIC_EnableIRQ(USB_HS_IRQn)
#define dwc2_dcd_int_disable(_rhport) NVIC_DisableIRQ(USB_HS_IRQn)

TU_ATTR_ALWAYS_INLINE static inline void dwc2_remote_wakeup_delay(void) {
  // About 1 ms at 240 MHz
  for (volatile uint32_t count = 0; count < 60000u; count++) {
  }
}

// Before the core reset. The clocks, the PHY and the core's reset pulse were
// set up by board_init (src/hardware/n32h48x/board.c, n32h_usb_clocks);
// nothing more here.
static inline void dwc2_phy_init(dwc2_regs_t *dwc2, uint8_t hs_phy_type) {
  (void)dwc2;
  (void)hs_phy_type;
}

// After the core reset: the two Nations bits open-magger60 sets there
// (USBHSCTRL2 bit 19, USBHSCTRL1 bit 31), as its usb_hs.c does
static inline void dwc2_phy_update(dwc2_regs_t *dwc2, uint8_t hs_phy_type) {
  (void)dwc2;
  (void)hs_phy_type;
  N32H_RCC_USBHSCTRL2 |= 0x80000u;
  N32H_RCC_USBHSCTRL1 |= 0x80000000u;
}
