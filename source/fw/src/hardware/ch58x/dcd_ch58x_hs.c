/*
 * TinyUSB device driver for the WCH CH585's high-speed USB device controller
 * ("USBHS" / "USB2", 0x40009000, PB12 U2D- / PB13 U2D+, 480 Mbit/s PHY on
 * the chip, interrupt 37). The CH584 has no such block (datasheet: "the
 * CH584 is simplified based on the CH585 by removing a set of USBHS and
 * SPI1 modules"). Built only for Soul CH58x HS (CH58X_USBHS), as
 * ch58x_hs_dcd_*: usb_dual.c's dcd_* call it when the high-speed port is
 * in use, the full-speed driver (dcd_ch58x.c) otherwise.
 *
 * The controller (CH585/CH584 datasheet V1.6, chapter 18):
 *  - endpoint 0: one 64-byte DMA buffer for both directions (R32_U2EP0_DMA)
 *    where the SETUP packet lands too; endpoints 1..7: a receive and a
 *    transmit DMA address each (17-bit RAM offsets, 4-byte aligned), a
 *    receive limit (R32_U2EPn_MAX_LEN), enable bits per direction
 *    (R16_U2EP_TX_EN / RX_EN);
 *  - per endpoint and direction a control byte: the answer (NAK / STALL /
 *    ACK), the expected / sent data toggle, a DONE flag (RW0: cleared by
 *    writing 0) and, on receive, "toggle matched" and (endpoint 0) "this
 *    was a SETUP";
 *  - the transfer interrupt flag is read-only and drops when the DONE bit
 *    of the endpoint named in R8_USB2_INT_ST is cleared; the other flags
 *    clear by writing 1;
 *  - R8_USB2_MIS_ST bit 7: the link came up at high speed.
 *
 * The start-up order (PLL, pins, link reset with the PHY on, interrupts,
 * endpoints, speed, device + DMA on) and the SETUP / toggle handling follow
 * WCH's public datasheet and ch32fun's tested CH584/CH585 code
 * (extralibs/hsusb.c, MIT, cnlohr and contributors); WCH's EVT example for
 * this block was read for facts only (its licence limits it to WCH chips).
 * The driver's shape (transfers cut into packets, one state per endpoint
 * and direction) is the full-speed driver's (dcd_ch58x.c), which follows
 * TinyUSB's WCH USBFS driver (MIT).
 *
 * Toggles are kept by hand on every endpoint (the auto-toggle registers are
 * cleared), as WCH's and ch32fun's code do. Packets are at most 64 bytes:
 * Soul's endpoints are all interrupt endpoints of 64 bytes, which high
 * speed allows, and at high speed bInterval 1 is one packet every 125 us
 * (8000 Hz).
 *
 * The speed is read at the first SETUP after a bus reset, not at the reset
 * itself: the high-speed handshake ("chirp") happens during the reset, so
 * TinyUSB's bus-reset event is held back until then.
 *
 * Not run on a CH585 here: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>. The parts that follow
 * TinyUSB and ch32fun stay under their MIT licence:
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

#if CFG_TUD_ENABLED && defined(CH58X_USBHS)

#include <string.h>

#include "ch58x.h"
#include "ch58x_board.h"
#include "device/dcd.h"

#define EP_MAX 8u
#define EP_SIZE 64u

#define TXC(ep) CH58X_U2EP_TX_CTRL(ep)
#define RXC(ep) CH58X_U2EP_RX_CTRL(ep)

typedef struct {
  bool valid;
  uint8_t *buffer;
  uint16_t len;
  uint16_t done;
  uint16_t max_size;
} xfer_t;

static struct {
  xfer_t xfer[EP_MAX][2];
  // A bus reset not yet told to TinyUSB (the first SETUP after it does)
  bool reset_pending;
} st;

static uint8_t ep0_buf[EP_SIZE] __attribute__((aligned(4)));
static uint8_t ep_out_buf[EP_MAX][EP_SIZE] __attribute__((aligned(4)));
static uint8_t ep_in_buf[EP_MAX][EP_SIZE] __attribute__((aligned(4)));

// Write the answer bits, keeping the toggle and (RW0: written as 1) DONE
static void set_t_res(uint8_t ep, uint8_t res) {
  TXC(ep) = (uint8_t)((TXC(ep) & ~USBHS_UEP_RES_MASK) | res |
                      USBHS_UEP_DONE | USBHS_UEP_NAK_ACT);
}

static void set_r_res(uint8_t ep, uint8_t res) {
  RXC(ep) = (uint8_t)((RXC(ep) & ~USBHS_UEP_RES_MASK) | res |
                      USBHS_UEP_DONE | USBHS_UEP_NAK_ACT);
}

static uint8_t *out_buf(uint8_t ep) { return ep ? ep_out_buf[ep] : ep0_buf; }
static uint8_t *in_buf(uint8_t ep) { return ep ? ep_in_buf[ep] : ep0_buf; }

static uint16_t rx_len(uint8_t ep) {
  return ep ? CH58X_U2EP_RX_LEN(ep) : (uint16_t)(R16_U2EP0_RX_LEN & 0x7Fu);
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
    CH58X_U2EP_T_LEN(ep) = n;
    set_t_res(ep, USBHS_UEP_RES_ACK);
    if (x->len == 0)
      x->buffer = NULL;
    return;
  }
  x->valid = false;
  set_t_res(ep, USBHS_UEP_RES_NAK);
  dcd_event_xfer_complete(rhport, (uint8_t)(ep | TUSB_DIR_IN_MASK), x->done,
                          XFER_RESULT_SUCCESS, true);
}

static void out_got(uint8_t rhport, uint8_t ep, uint16_t len) {
  xfer_t *x = &st.xfer[ep][TUSB_DIR_OUT];
  if (!x->valid) {
    set_r_res(ep, USBHS_UEP_RES_NAK);
    return;
  }
  uint16_t n = len;
  if (n > x->len)
    n = x->len;
  if (n && x->buffer) {
    memcpy(x->buffer, out_buf(ep), n);
    x->buffer += n;
  }
  x->len = (uint16_t)(x->len - n);
  x->done = (uint16_t)(x->done + n);
  if (x->len == 0 || len < x->max_size) {
    x->valid = false;
    set_r_res(ep, USBHS_UEP_RES_NAK);
    dcd_event_xfer_complete(rhport, ep, x->done, XFER_RESULT_SUCCESS, true);
  } else {
    set_r_res(ep, USBHS_UEP_RES_ACK);
  }
}

// Every endpoint but 0 off; endpoint 0 waiting for a SETUP; DATA0; NAK
static void endpoints_reset(void) {
  memset(&st.xfer, 0, sizeof(st.xfer));
  st.xfer[0][0].max_size = EP_SIZE;
  st.xfer[0][1].max_size = EP_SIZE;
  R16_U2EP_TX_EN = 1;
  R16_U2EP_RX_EN = 1;
  R32_U2EP0_DMA = (uint32_t)(uintptr_t)ep0_buf;
  CH58X_U2EP_MAX_LEN(0) = EP_SIZE;
  CH58X_U2EP_T_LEN(0) = 0;
  TXC(0) = USBHS_UEP_RES_NAK;
  RXC(0) = USBHS_UEP_RES_NAK;
  for (uint8_t ep = 1; ep < EP_MAX; ep++) {
    CH58X_U2EP_RX_DMA(ep) = (uint32_t)(uintptr_t)ep_out_buf[ep];
    CH58X_U2EP_TX_DMA(ep) = (uint32_t)(uintptr_t)ep_in_buf[ep];
    CH58X_U2EP_MAX_LEN(ep) = EP_SIZE;
    CH58X_U2EP_T_LEN(ep) = 0;
    TXC(ep) = USBHS_UEP_RES_NAK;
    RXC(ep) = USBHS_UEP_RES_NAK;
  }
}

// Controller off and in reset, off the bus (the PC sees it leave), pins
// back to GPIO, PLL off. Also what the port switch (usb_dual.c) uses.
void ch58x_hs_dcd_stop(void) {
  NVIC_DisableIRQ(USB2_DEVICE_IRQn);
  R8_USB2_INT_EN = 0;
  R8_USB2_CTRL = USBHS_UD_CLR_ALL | USBHS_UD_RST_SIE | USBHS_UD_RST_LINK;
  R16_PIN_CONFIG &= (uint16_t)~RB_PIN_USB2_EN;
  R8_USBHS_PLL_CTRL = 0;
}

static void spin(uint32_t cycles) {
  const uint32_t t0 = ch58x_cycles();
  while (ch58x_cycles() - t0 < cycles) {
  }
}

bool ch58x_hs_dcd_init(uint8_t rhport, const tusb_rhport_init_t *rh_init) {
  (void)rhport;
  // Whatever the boot left: the whole block reset first
  ch58x_hs_dcd_stop();
  spin(F_CPU / 100000u); // 10 us
  // The PHY's 480 MHz PLL (reference: the 32 MHz crystal / 2) and the pins
  CH58X_SAFE(R8_SLP_CLK_OFF1 &= (uint8_t)~RB_SLP_CLK_USB2);
  R8_USBHS_PLL_CTRL = USBHS_PLL_EN;
  R16_PIN_CONFIG |= RB_PIN_USB2_EN;
  // Link held in reset, PHY on (WCH's and ch32fun's order)
  R8_USB2_CTRL = USBHS_UD_RST_LINK | USBHS_UD_PHY_SUSPENDM;
  spin(F_CPU / 100000u);
  // Manual toggles, no burst, no isochronous, no NYET, endpoints 1..7
  R16_U2EP_T_TOG_AUTO = 0;
  R16_U2EP_R_TOG_AUTO = 0;
  R8_U2EP_T_BURST = 0;
  R8_U2EP_T_BURST_MODE = 0;
  R8_U2EP_R_BURST = 0;
  R8_U2EP_R_RES_MODE = 0;
  R32_U2EP_AF_MODE = 0;
  R16_U2EP_T_ISO = 0;
  R16_U2EP_R_ISO = 0;
  R8_USB2_DEV_AD = 0;
  st.reset_pending = false;
  endpoints_reset();
  R8_USB2_INT_FG = 0xFF;
  R8_USB2_INT_EN = USBHS_UDIF_BUS_RST | USBHS_UDIF_SUSPEND | USBHS_UDIF_TRANSFER;
  // High speed asked for (a full-speed-only PC or hub gets full speed)
  R8_USB2_BASE_MODE = (rh_init && rh_init->speed == TUSB_SPEED_FULL)
                          ? USBHS_UD_SPEED_FULL
                          : USBHS_UD_SPEED_HIGH;
  // Link out of reset, DMA on, device on: on the bus (no LPM)
  R8_USB2_CTRL = USBHS_UD_DEV_EN | USBHS_UD_DMA_EN | USBHS_UD_PHY_SUSPENDM;
  return true;
}

static void hs_setup(uint8_t rhport) {
  if (st.reset_pending) {
    st.reset_pending = false;
    dcd_event_bus_reset(rhport,
                        (R8_USB2_MIS_ST & USBHS_UDMS_HS_MOD) ? TUSB_SPEED_HIGH
                                                             : TUSB_SPEED_FULL,
                        true);
  }
  // The data and status stages start with DATA1 both ways; both NAK until
  // TinyUSB queues them (DONE cleared by these writes)
  TXC(0) = USBHS_UEP_TOG_DATA1 | USBHS_UEP_RES_NAK;
  RXC(0) = USBHS_UEP_TOG_DATA1 | USBHS_UEP_RES_NAK;
  st.xfer[0][0].valid = false;
  st.xfer[0][1].valid = false;
  dcd_event_setup_received(rhport, ep0_buf, true);
}

void ch58x_hs_dcd_int_handler(uint8_t rhport) {
  const uint8_t fg = R8_USB2_INT_FG;
  if (fg & USBHS_UDIF_TRANSFER) {
    const uint8_t is = R8_USB2_INT_ST;
    const uint8_t ep = is & USBHS_UDIS_EP_ID_MASK;
    if (is & USBHS_UDIS_EP_DIR) {
      // An IN packet went out and was acknowledged: the next one
      TXC(ep) = (uint8_t)((TXC(ep) ^ USBHS_UEP_TOG_DATA1) & ~USBHS_UEP_DONE);
      in_next(rhport, ep, false);
    } else if (ep == 0 && (RXC(0) & USBHS_UEP_R_SETUP_IS)) {
      hs_setup(rhport);
    } else {
      const uint8_t rx = RXC(ep);
      // A packet with the wrong toggle is a repeat: dropped, toggle kept
      if (rx & USBHS_UEP_R_TOG_MATCH) {
        RXC(ep) = (uint8_t)((rx ^ USBHS_UEP_TOG_DATA1) | USBHS_UEP_DONE);
        out_got(rhport, ep, rx_len(ep));
      }
      RXC(ep) = (uint8_t)(RXC(ep) & ~USBHS_UEP_DONE);
    }
  } else if (fg & USBHS_UDIF_BUS_RST) {
    ch58x_usb_bus_resets++;
    R8_USB2_DEV_AD = 0;
    endpoints_reset();
    st.reset_pending = true;
    R8_USB2_INT_FG = USBHS_UDIF_BUS_RST;
  } else if (fg & USBHS_UDIF_SUSPEND) {
    R8_USB2_INT_FG = USBHS_UDIF_SUSPEND;
    dcd_event_t ev = {.rhport = rhport,
                      .event_id = (R8_USB2_MIS_ST & USBHS_UDMS_SUSPEND)
                                      ? DCD_EVENT_SUSPEND
                                      : DCD_EVENT_RESUME};
    dcd_event_handler(&ev, true);
  } else if (fg) {
    R8_USB2_INT_FG = fg;
  }
}

void ch58x_hs_dcd_int_enable(uint8_t rhport) {
  (void)rhport;
  NVIC_EnableIRQ(USB2_DEVICE_IRQn);
}

void ch58x_hs_dcd_int_disable(uint8_t rhport) {
  (void)rhport;
  NVIC_DisableIRQ(USB2_DEVICE_IRQn);
}

bool ch58x_hs_dcd_edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t *buffer,
                            uint16_t total_bytes);

void ch58x_hs_dcd_set_address(uint8_t rhport, uint8_t dev_addr) {
  (void)dev_addr;
  // Taken once the status stage is through (edpt0_status_complete)
  ch58x_hs_dcd_edpt_xfer(rhport, 0x80, NULL, 0);
}

void ch58x_hs_dcd_remote_wakeup(uint8_t rhport) {
  (void)rhport;
  R8_USB2_WAKE_CTRL = USBHS_UD_REMOTE_WKUP;
}

void ch58x_hs_dcd_connect(uint8_t rhport) {
  (void)rhport;
  R8_USB2_CTRL |= USBHS_UD_DEV_EN;
}

void ch58x_hs_dcd_disconnect(uint8_t rhport) {
  (void)rhport;
  R8_USB2_CTRL &= (uint8_t)~USBHS_UD_DEV_EN;
}

void ch58x_hs_dcd_sof_enable(uint8_t rhport, bool en) {
  (void)rhport;
  (void)en;
}

void ch58x_hs_dcd_edpt0_status_complete(uint8_t rhport,
                                        tusb_control_request_t const *request) {
  (void)rhport;
  if (request->bmRequestType_bit.recipient == TUSB_REQ_RCPT_DEVICE &&
      request->bmRequestType_bit.type == TUSB_REQ_TYPE_STANDARD &&
      request->bRequest == TUSB_REQ_SET_ADDRESS)
    R8_USB2_DEV_AD = (uint8_t)(request->wValue & 0x7F);
}

bool ch58x_hs_dcd_edpt_open(uint8_t rhport, tusb_desc_endpoint_t const *desc_ep) {
  (void)rhport;
  const uint8_t ep = tu_edpt_number(desc_ep->bEndpointAddress);
  const uint8_t dir = tu_edpt_dir(desc_ep->bEndpointAddress);
  TU_ASSERT(ep < EP_MAX);
  // No isochronous endpoints, nothing bigger than the 64-byte buffers
  TU_ASSERT(desc_ep->bmAttributes.xfer != TUSB_XFER_ISOCHRONOUS);
  const uint16_t size = tu_edpt_packet_size(desc_ep);
  TU_ASSERT(size <= EP_SIZE);
  st.xfer[ep][dir].max_size = size;
  if (ep) {
    if (dir == TUSB_DIR_OUT) {
      CH58X_U2EP_RX_DMA(ep) = (uint32_t)(uintptr_t)ep_out_buf[ep];
      CH58X_U2EP_MAX_LEN(ep) = size;
      RXC(ep) = USBHS_UEP_RES_NAK; // DATA0
      R16_U2EP_RX_EN |= (uint16_t)(1u << ep);
    } else {
      CH58X_U2EP_TX_DMA(ep) = (uint32_t)(uintptr_t)ep_in_buf[ep];
      CH58X_U2EP_T_LEN(ep) = 0;
      TXC(ep) = USBHS_UEP_RES_NAK; // DATA0
      R16_U2EP_TX_EN |= (uint16_t)(1u << ep);
    }
  }
  return true;
}

void ch58x_hs_dcd_edpt_close(uint8_t rhport, uint8_t ep_addr) {
  (void)rhport;
  const uint8_t ep = tu_edpt_number(ep_addr);
  if (ep == 0 || ep >= EP_MAX)
    return;
  if (tu_edpt_dir(ep_addr) == TUSB_DIR_OUT) {
    st.xfer[ep][0].valid = false;
    R16_U2EP_RX_EN &= (uint16_t)~(1u << ep);
    RXC(ep) = USBHS_UEP_RES_NAK;
  } else {
    st.xfer[ep][1].valid = false;
    R16_U2EP_TX_EN &= (uint16_t)~(1u << ep);
    TXC(ep) = USBHS_UEP_RES_NAK;
  }
}

void ch58x_hs_dcd_edpt_close_all(uint8_t rhport) {
  (void)rhport;
  for (uint8_t ep = 1; ep < EP_MAX; ep++) {
    st.xfer[ep][0].valid = false;
    st.xfer[ep][1].valid = false;
    TXC(ep) = USBHS_UEP_RES_NAK;
    RXC(ep) = USBHS_UEP_RES_NAK;
  }
  R16_U2EP_TX_EN = 1;
  R16_U2EP_RX_EN = 1;
}

bool ch58x_hs_dcd_edpt_iso_alloc(uint8_t rhport, uint8_t ep_addr,
                                 uint16_t largest_packet_size) {
  (void)rhport;
  (void)ep_addr;
  (void)largest_packet_size;
  return false;
}

bool ch58x_hs_dcd_edpt_iso_activate(uint8_t rhport,
                                    const tusb_desc_endpoint_t *desc_ep) {
  (void)rhport;
  (void)desc_ep;
  return false;
}

bool ch58x_hs_dcd_edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t *buffer,
                            uint16_t total_bytes) {
  const uint8_t ep = tu_edpt_number(ep_addr);
  const uint8_t dir = tu_edpt_dir(ep_addr);
  TU_ASSERT(ep < EP_MAX);
  xfer_t *x = &st.xfer[ep][dir];
  ch58x_hs_dcd_int_disable(rhport);
  x->valid = true;
  x->buffer = buffer;
  x->len = total_bytes;
  x->done = 0;
  if (dir == TUSB_DIR_IN)
    in_next(rhport, ep, true);
  else
    set_r_res(ep, USBHS_UEP_RES_ACK);
  ch58x_hs_dcd_int_enable(rhport);
  return true;
}

void ch58x_hs_dcd_edpt_stall(uint8_t rhport, uint8_t ep_addr) {
  (void)rhport;
  const uint8_t ep = tu_edpt_number(ep_addr);
  if (ep >= EP_MAX)
    return;
  if (ep == 0) {
    // Both directions, until the next SETUP
    CH58X_U2EP_T_LEN(0) = 0;
    set_t_res(0, USBHS_UEP_RES_STALL);
    set_r_res(0, USBHS_UEP_RES_STALL);
  } else if (tu_edpt_dir(ep_addr) == TUSB_DIR_OUT) {
    set_r_res(ep, USBHS_UEP_RES_STALL);
  } else {
    set_t_res(ep, USBHS_UEP_RES_STALL);
  }
}

void ch58x_hs_dcd_edpt_clear_stall(uint8_t rhport, uint8_t ep_addr) {
  (void)rhport;
  const uint8_t ep = tu_edpt_number(ep_addr);
  if (ep == 0 || ep >= EP_MAX)
    return;
  // Clear halt: back to DATA0, waiting for a new transfer
  if (tu_edpt_dir(ep_addr) == TUSB_DIR_OUT)
    RXC(ep) = (uint8_t)((RXC(ep) & USBHS_UEP_DONE) |
                        (st.xfer[ep][0].valid ? USBHS_UEP_RES_ACK : USBHS_UEP_RES_NAK));
  else
    TXC(ep) = (uint8_t)((TXC(ep) & USBHS_UEP_DONE) | USBHS_UEP_RES_NAK);
}

#endif
