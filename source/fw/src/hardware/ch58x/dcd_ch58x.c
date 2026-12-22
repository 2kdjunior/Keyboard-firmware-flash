/*
 * TinyUSB device driver for the WCH CH584 / CH585 full-speed USB controller
 * ("USB", 0x40008000, PB10 D- / PB11 D+).
 *
 * TinyUSB has no CH58x port. This driver follows the structure of TinyUSB's
 * WCH USBFS driver (src/portable/wch/dcd_ch32_usbfs.c, MIT, Copyright (c)
 * 2024 Matthew Tran and hathach) moved to the CH58x register layout: one
 * control byte per endpoint (both directions), 32-bit DMA addresses, EP4
 * sharing the EP0 buffer, and toggles kept by hand on every endpoint. The
 * register order of the start-up, the SETUP handling and the toggle rules
 * follow ch32fun's tested CH5xx code (extralibs/fsusb.c, MIT, cnlohr and
 * contributors) and WCH's public CH585 datasheet (V1.6, "USB" chapter).
 *
 * Not run on a CH58x here: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>. The parts taken from TinyUSB
 * and ch32fun stay under their MIT licence:
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a
 *   copy of this software and associated documentation files (the
 *   "Software"), to deal in the Software without restriction, including
 *   without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to permit
 *   persons to whom the Software is furnished to do so, subject to the
 *   following conditions: The above copyright notice and this permission
 *   notice shall be included in all copies or substantial portions of the
 *   Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
 */

#include "tusb_option.h"

#if CFG_TUD_ENABLED

#include <string.h>

#include "ch58x.h"
#include "ch58x_board.h"
#if defined(CH58X_USBHS)
// Soul CH58x HS: this driver as ch58x_fs_dcd_* (usb_dual.c picks the port)
#include "ch58x_dcd_names.h"
#endif
#include "device/dcd.h"

#define EP_MAX 8u
#define EP_SIZE 64u

// R8_UEPn_CTRL: one byte for both directions of an endpoint
#define CTRL(ep) CH58X_UEP_CTRL(ep)

typedef struct {
  bool valid;
  uint8_t *buffer;
  uint16_t len;
  uint16_t done;
  uint16_t max_size;
} xfer_t;

static struct {
  xfer_t xfer[EP_MAX][2];
} st;

// Bus resets seen: a PC is on the other end (the safety net, rescue.c)
volatile uint32_t ch58x_usb_bus_resets;

// EP0 (64 bytes, both directions) then EP4 OUT (+64) and EP4 IN (+128):
// the controller finds EP4's buffers from EP0's DMA address
static uint8_t ep0_buf[3 * EP_SIZE] __attribute__((aligned(4)));
// EP1-3 and EP5-7 with both directions on: OUT at +0, IN at +64
static uint8_t ep_buf[EP_MAX][2 * EP_SIZE] __attribute__((aligned(4)));

static uint8_t *out_buf(uint8_t ep) {
  if (ep == 0)
    return ep0_buf;
  if (ep == 4)
    return ep0_buf + EP_SIZE;
  return ep_buf[ep];
}

static uint8_t *in_buf(uint8_t ep) {
  if (ep == 0)
    return ep0_buf;
  if (ep == 4)
    return ep0_buf + 2 * EP_SIZE;
  return ep_buf[ep] + EP_SIZE;
}

static void set_t_res(uint8_t ep, uint8_t res) {
  CTRL(ep) = (uint8_t)((CTRL(ep) & ~MASK_UEP_T_RES) | res);
}

static void set_r_res(uint8_t ep, uint8_t res) {
  CTRL(ep) = (uint8_t)((CTRL(ep) & ~MASK_UEP_R_RES) | res);
}

// Load the next IN packet, or finish the transfer when nothing is left
// (`first`: a new transfer, so a zero-length packet is sent if it is empty)
static void in_next(uint8_t rhport, uint8_t ep, bool first) {
  xfer_t *x = &st.xfer[ep][TUSB_DIR_IN];
  if (!x->valid)
    return;
  if (first || x->len) {
    uint16_t n = x->len < x->max_size ? x->len : x->max_size;
    if (n && x->buffer) {
      memcpy(in_buf(ep), x->buffer, n);
      x->buffer += n;
    }
    x->len = (uint16_t)(x->len - n);
    x->done = (uint16_t)(x->done + n);
    CH58X_UEP_T_LEN(ep) = (uint8_t)n;
    set_t_res(ep, UEP_T_RES_ACK);
    // A full last packet: the host will ask again only if more is owed, and
    // TinyUSB adds its own zero-length packet where one is needed
    if (x->len == 0)
      x->buffer = NULL;
    return;
  }
  x->valid = false;
  set_t_res(ep, UEP_T_RES_NAK);
  dcd_event_xfer_complete(rhport, (uint8_t)(ep | TUSB_DIR_IN_MASK), x->done,
                          XFER_RESULT_SUCCESS, true);
}

static void out_got(uint8_t rhport, uint8_t ep, uint16_t rx_len) {
  xfer_t *x = &st.xfer[ep][TUSB_DIR_OUT];
  if (!x->valid) {
    set_r_res(ep, UEP_R_RES_NAK);
    return;
  }
  uint16_t n = rx_len;
  if (n > x->len)
    n = x->len;
  if (n && x->buffer) {
    memcpy(x->buffer, out_buf(ep), n);
    x->buffer += n;
  }
  x->len = (uint16_t)(x->len - n);
  x->done = (uint16_t)(x->done + n);
  if (x->len == 0 || rx_len < x->max_size) {
    x->valid = false;
    set_r_res(ep, UEP_R_RES_NAK);
    dcd_event_xfer_complete(rhport, ep, x->done, XFER_RESULT_SUCCESS, true);
  }
}

static void endpoints_reset(void) {
  memset(&st, 0, sizeof(st));
  st.xfer[0][0].max_size = EP_SIZE;
  st.xfer[0][1].max_size = EP_SIZE;
  CH58X_UEP_T_LEN(0) = 0;
  CTRL(0) = UEP_T_RES_NAK | UEP_R_RES_NAK;
  for (uint8_t ep = 1; ep < EP_MAX; ep++) {
    CH58X_UEP_T_LEN(ep) = 0;
    CTRL(ep) = UEP_T_RES_NAK | UEP_R_RES_NAK;
  }
}

bool dcd_init(uint8_t rhport, const tusb_rhport_init_t *rh_init) {
  (void)rh_init;
  // Controller reset (ch32fun's CH5xx order), then device mode with DMA
  R8_USB_CTRL = RB_UC_RESET_SIE | RB_UC_CLR_ALL;
  for (volatile int i = 0; i < 200; i++) {
  }
  R8_USB_CTRL = 0;
  R8_USB_DEV_AD = 0;
  // EP1/EP4, EP2/EP3 and EP5/EP6/EP7: both directions on, single buffers
  R8_UEP4_1_MOD = 0xCC;
  R8_UEP2_3_MOD = 0xCC;
  R8_UEP567_MOD = 0x3F;
  CH58X_UEP_DMA(0) = (uint32_t)(uintptr_t)ep0_buf;
  for (uint8_t ep = 1; ep < EP_MAX; ep++) {
    if (ep != 4)
      CH58X_UEP_DMA(ep) = (uint32_t)(uintptr_t)ep_buf[ep];
  }
  endpoints_reset();
  R8_USB_INT_FG = 0xFF;
  R8_USB_INT_EN = RB_UIE_SUSPEND | RB_UIE_TRANSFER | RB_UIE_BUS_RST;
  // INT_BUSY: the controller answers NAK while a transfer flag is pending
  R8_USB_CTRL = RB_UC_INT_BUSY | RB_UC_DMA_EN;
  R8_UDEV_CTRL = RB_UD_PORT_EN;
  dcd_connect(rhport);
  return true;
}

void dcd_int_handler(uint8_t rhport) {
  uint8_t fg = R8_USB_INT_FG;
  if (fg & RB_UIF_TRANSFER) {
    uint8_t is = R8_USB_INT_ST;
    uint8_t ep = is & MASK_UIS_ENDP;
    uint8_t token = is & MASK_UIS_TOKEN;
    if (ep < EP_MAX) {
      switch (token) {
      case UIS_TOKEN_SETUP:
        // Only a real SETUP (ch32fun: the token field alone is not enough
        // on the CH5xx parts)
        if (is & RB_UIS_SETUP_ACT) {
          // The data and status stages start with DATA1 both ways
          CTRL(0) = RB_UEP_T_TOG | UEP_T_RES_NAK | RB_UEP_R_TOG | UEP_R_RES_NAK;
          st.xfer[0][0].valid = false;
          st.xfer[0][1].valid = false;
          dcd_event_setup_received(rhport, ep0_buf, true);
        }
        break;
      case UIS_TOKEN_IN:
        CTRL(ep) ^= RB_UEP_T_TOG;
        in_next(rhport, ep, false);
        break;
      case UIS_TOKEN_OUT:
        // A packet with the wrong toggle is a repeat: drop it, keep the toggle
        if (is & RB_UIS_TOG_OK) {
          CTRL(ep) ^= RB_UEP_R_TOG;
          out_got(rhport, ep, R8_USB_RX_LEN);
        }
        break;
      default:
        break;
      }
    }
    R8_USB_INT_FG = RB_UIF_TRANSFER;
  } else if (fg & RB_UIF_BUS_RST) {
    ch58x_usb_bus_resets++;
    R8_USB_DEV_AD = 0;
    endpoints_reset();
    dcd_event_bus_reset(rhport, TUSB_SPEED_FULL, true);
    R8_USB_INT_FG = RB_UIF_BUS_RST;
  } else if (fg & RB_UIF_SUSPEND) {
    R8_USB_INT_FG = RB_UIF_SUSPEND;
    if (R8_USB_MIS_ST & RB_UMS_SUSPEND) {
      dcd_event_t ev = {.rhport = rhport, .event_id = DCD_EVENT_SUSPEND};
      dcd_event_handler(&ev, true);
    } else {
      dcd_event_t ev = {.rhport = rhport, .event_id = DCD_EVENT_RESUME};
      dcd_event_handler(&ev, true);
    }
  } else if (fg) {
    R8_USB_INT_FG = fg;
  }
}

void dcd_int_enable(uint8_t rhport) {
  (void)rhport;
  NVIC_EnableIRQ(USB_IRQn);
}

void dcd_int_disable(uint8_t rhport) {
  (void)rhport;
  NVIC_DisableIRQ(USB_IRQn);
}

void dcd_set_address(uint8_t rhport, uint8_t dev_addr) {
  (void)dev_addr;
  // The address is taken once the status stage is through
  // (dcd_edpt0_status_complete)
  dcd_edpt_xfer(rhport, 0x80, NULL, 0);
}

void dcd_remote_wakeup(uint8_t rhport) { (void)rhport; }

void dcd_connect(uint8_t rhport) {
  (void)rhport;
  R8_USB_CTRL |= RB_UC_DEV_PU_EN;
  CH58X_SAFE(R16_PIN_CONFIG |= RB_PIN_USB_EN | RB_UDP_PU_EN);
}

void dcd_disconnect(uint8_t rhport) {
  (void)rhport;
  CH58X_SAFE(R16_PIN_CONFIG &= (uint16_t)~RB_UDP_PU_EN);
  R8_USB_CTRL &= (uint8_t)~RB_UC_DEV_PU_EN;
}

void dcd_sof_enable(uint8_t rhport, bool en) {
  (void)rhport;
  (void)en;
}

void dcd_edpt0_status_complete(uint8_t rhport, tusb_control_request_t const *request) {
  (void)rhport;
  if (request->bmRequestType_bit.recipient == TUSB_REQ_RCPT_DEVICE &&
      request->bmRequestType_bit.type == TUSB_REQ_TYPE_STANDARD &&
      request->bRequest == TUSB_REQ_SET_ADDRESS) {
    R8_USB_DEV_AD = (uint8_t)(request->wValue & 0x7F);
  }
}

bool dcd_edpt_open(uint8_t rhport, tusb_desc_endpoint_t const *desc_ep) {
  (void)rhport;
  uint8_t ep = tu_edpt_number(desc_ep->bEndpointAddress);
  uint8_t dir = tu_edpt_dir(desc_ep->bEndpointAddress);
  TU_ASSERT(ep < EP_MAX);
  // No isochronous endpoints and nothing bigger than the 64-byte buffers
  TU_ASSERT(desc_ep->bmAttributes.xfer != TUSB_XFER_ISOCHRONOUS);
  uint16_t size = tu_edpt_packet_size(desc_ep);
  TU_ASSERT(size <= EP_SIZE);
  st.xfer[ep][dir].max_size = size;
  if (ep) {
    if (dir == TUSB_DIR_OUT)
      CTRL(ep) = (uint8_t)((CTRL(ep) & ~(MASK_UEP_R_RES | RB_UEP_R_TOG)) | UEP_R_RES_NAK);
    else {
      CH58X_UEP_T_LEN(ep) = 0;
      CTRL(ep) = (uint8_t)((CTRL(ep) & ~(MASK_UEP_T_RES | RB_UEP_T_TOG)) | UEP_T_RES_NAK);
    }
  }
  return true;
}

void dcd_edpt_close_all(uint8_t rhport) {
  (void)rhport;
  for (uint8_t ep = 1; ep < EP_MAX; ep++) {
    st.xfer[ep][0].valid = false;
    st.xfer[ep][1].valid = false;
    CTRL(ep) = UEP_T_RES_NAK | UEP_R_RES_NAK;
  }
}

bool dcd_edpt_iso_alloc(uint8_t rhport, uint8_t ep_addr, uint16_t largest_packet_size) {
  (void)rhport;
  (void)ep_addr;
  (void)largest_packet_size;
  return false;
}

bool dcd_edpt_iso_activate(uint8_t rhport, const tusb_desc_endpoint_t *desc_ep) {
  (void)rhport;
  (void)desc_ep;
  return false;
}

bool dcd_edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t *buffer, uint16_t total_bytes) {
  uint8_t ep = tu_edpt_number(ep_addr);
  uint8_t dir = tu_edpt_dir(ep_addr);
  TU_ASSERT(ep < EP_MAX);
  xfer_t *x = &st.xfer[ep][dir];
  dcd_int_disable(rhport);
  x->valid = true;
  x->buffer = buffer;
  x->len = total_bytes;
  x->done = 0;
  if (dir == TUSB_DIR_IN)
    in_next(rhport, ep, true);
  else
    set_r_res(ep, UEP_R_RES_ACK);
  dcd_int_enable(rhport);
  return true;
}

void dcd_edpt_stall(uint8_t rhport, uint8_t ep_addr) {
  (void)rhport;
  uint8_t ep = tu_edpt_number(ep_addr);
  if (ep >= EP_MAX)
    return;
  if (ep == 0) {
    // EP0: both directions, cleared by the next SETUP
    CH58X_UEP_T_LEN(0) = 0;
    CTRL(0) = (uint8_t)((CTRL(0) & ~(MASK_UEP_T_RES | MASK_UEP_R_RES)) | UEP_T_RES_STALL | UEP_R_RES_STALL);
  } else if (tu_edpt_dir(ep_addr) == TUSB_DIR_OUT) {
    set_r_res(ep, UEP_R_RES_STALL);
  } else {
    set_t_res(ep, UEP_T_RES_STALL);
  }
}

void dcd_edpt_clear_stall(uint8_t rhport, uint8_t ep_addr) {
  (void)rhport;
  uint8_t ep = tu_edpt_number(ep_addr);
  if (ep == 0 || ep >= EP_MAX)
    return;
  // Clear halt: back to DATA0, waiting for a new transfer
  if (tu_edpt_dir(ep_addr) == TUSB_DIR_OUT)
    CTRL(ep) = (uint8_t)((CTRL(ep) & ~(MASK_UEP_R_RES | RB_UEP_R_TOG)) |
                         (st.xfer[ep][0].valid ? UEP_R_RES_ACK : UEP_R_RES_NAK));
  else
    CTRL(ep) = (uint8_t)((CTRL(ep) & ~(MASK_UEP_T_RES | RB_UEP_T_TOG)) | UEP_T_RES_NAK);
}

#endif
