/*
 * Soul CH58x HS (CH58X_USBHS): one image for CH58x boards wired to either
 * USB controller. TinyUSB's dcd_* calls go to the high-speed driver
 * (dcd_ch58x_hs.c, PB12 / PB13, CH585 only) or the full-speed one
 * (dcd_ch58x.c built as ch58x_fs_dcd_*, PB10 / PB11), whichever board.c
 * has in use (ch58x_usb_hs()). As fw/src/hardware/ch32v30x/usb_dual.c does
 * for the CH32V, with one difference: the port can be changed while Soul
 * runs (ch58x_usb_switch), with no reset, so trying the other port never
 * counts as a failed start for the safety net (rescue.c).
 *
 * TinyUSB itself always runs on its port number 0.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "tusb_option.h"

#if CFG_TUD_ENABLED && defined(CH58X_USBHS)

#include "ch58x.h"
#include "ch58x_board.h"
#include "device/dcd.h"

#define CH58X_DCD_DECL(p)                                                      \
  bool p##init(uint8_t rhport, const tusb_rhport_init_t *rh_init);             \
  void p##int_handler(uint8_t rhport);                                         \
  void p##int_enable(uint8_t rhport);                                          \
  void p##int_disable(uint8_t rhport);                                         \
  void p##set_address(uint8_t rhport, uint8_t dev_addr);                       \
  void p##remote_wakeup(uint8_t rhport);                                       \
  void p##connect(uint8_t rhport);                                             \
  void p##disconnect(uint8_t rhport);                                          \
  void p##sof_enable(uint8_t rhport, bool en);                                 \
  void p##edpt0_status_complete(uint8_t rhport,                                \
                                tusb_control_request_t const *request);        \
  bool p##edpt_open(uint8_t rhport, tusb_desc_endpoint_t const *desc_ep);      \
  void p##edpt_close_all(uint8_t rhport);                                      \
  bool p##edpt_iso_alloc(uint8_t rhport, uint8_t ep_addr, uint16_t size);      \
  bool p##edpt_iso_activate(uint8_t rhport,                                    \
                            tusb_desc_endpoint_t const *desc_ep);              \
  bool p##edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t *buffer,          \
                    uint16_t total_bytes);                                     \
  void p##edpt_stall(uint8_t rhport, uint8_t ep_addr);                         \
  void p##edpt_clear_stall(uint8_t rhport, uint8_t ep_addr);

CH58X_DCD_DECL(ch58x_hs_dcd_)
CH58X_DCD_DECL(ch58x_fs_dcd_)
void ch58x_hs_dcd_edpt_close(uint8_t rhport, uint8_t ep_addr);
void ch58x_hs_dcd_stop(void);

#define HS (ch58x_usb_hs())

// The full-speed controller off and in reset, off the bus, PB10 / PB11 back
// to GPIO
static void ch58x_fs_stop(void) {
  NVIC_DisableIRQ(USB_IRQn);
  R8_USB_INT_EN = 0;
  R8_USB_CTRL = RB_UC_RESET_SIE | RB_UC_CLR_ALL;
  R8_UDEV_CTRL = 0;
  R16_PIN_CONFIG &= (uint16_t)~(RB_PIN_USB_EN | RB_UDP_PU_EN);
}

// Both controllers off (before the first start, and before a switch). The
// high-speed block's registers are only touched on a CH585: the CH584 has
// none.
void ch58x_usb_stop_all(void) {
  ch58x_fs_stop();
  if (ch58x_chip() == 0x85)
    ch58x_hs_dcd_stop();
}

// Bring up the controller ch58x_usb_hs() names: pins, clock, then the
// driver's own start-up (on the bus at its end)
static bool ch58x_usb_start(uint8_t rhport, const tusb_rhport_init_t *rh_init) {
  CH58X_SAFE(R8_SLP_CLK_OFF1 &= (uint8_t)~RB_SLP_CLK_USB);
  if (HS)
    return ch58x_hs_dcd_init(rhport, rh_init);
  R16_PIN_CONFIG =
      (uint16_t)((R16_PIN_CONFIG & ~(RB_UDP_PU_EN | RB_PIN_USB2_EN)) | RB_PIN_USB_EN);
  return ch58x_fs_dcd_init(rhport, rh_init);
}

// The other port, while Soul runs (board.c, no PC heard on this one): the
// controller in use leaves the bus and is reset, the other one starts
void ch58x_usb_switch(void) {
  ch58x_usb_stop_all();
  ch58x_usb_set_hs(!HS);
  const tusb_rhport_init_t init = {.role = TUSB_ROLE_DEVICE,
                                   .speed = TUSB_SPEED_HIGH};
  ch58x_usb_start(0, &init);
  if (HS)
    ch58x_hs_dcd_int_enable(0);
  else
    ch58x_fs_dcd_int_enable(0);
}

bool dcd_init(uint8_t rhport, const tusb_rhport_init_t *rh_init) {
  ch58x_usb_stop_all();
  return ch58x_usb_start(rhport, rh_init);
}
void dcd_int_handler(uint8_t rhport) {
  HS ? ch58x_hs_dcd_int_handler(rhport) : ch58x_fs_dcd_int_handler(rhport);
}
void dcd_int_enable(uint8_t rhport) {
  HS ? ch58x_hs_dcd_int_enable(rhport) : ch58x_fs_dcd_int_enable(rhport);
}
void dcd_int_disable(uint8_t rhport) {
  HS ? ch58x_hs_dcd_int_disable(rhport) : ch58x_fs_dcd_int_disable(rhport);
}
void dcd_set_address(uint8_t rhport, uint8_t dev_addr) {
  HS ? ch58x_hs_dcd_set_address(rhport, dev_addr)
     : ch58x_fs_dcd_set_address(rhport, dev_addr);
}
void dcd_remote_wakeup(uint8_t rhport) {
  HS ? ch58x_hs_dcd_remote_wakeup(rhport) : ch58x_fs_dcd_remote_wakeup(rhport);
}
void dcd_connect(uint8_t rhport) {
  HS ? ch58x_hs_dcd_connect(rhport) : ch58x_fs_dcd_connect(rhport);
}
void dcd_disconnect(uint8_t rhport) {
  HS ? ch58x_hs_dcd_disconnect(rhport) : ch58x_fs_dcd_disconnect(rhport);
}
void dcd_sof_enable(uint8_t rhport, bool en) {
  HS ? ch58x_hs_dcd_sof_enable(rhport, en) : ch58x_fs_dcd_sof_enable(rhport, en);
}
void dcd_edpt0_status_complete(uint8_t rhport,
                               tusb_control_request_t const *request) {
  HS ? ch58x_hs_dcd_edpt0_status_complete(rhport, request)
     : ch58x_fs_dcd_edpt0_status_complete(rhport, request);
}
bool dcd_edpt_open(uint8_t rhport, tusb_desc_endpoint_t const *desc_ep) {
  return HS ? ch58x_hs_dcd_edpt_open(rhport, desc_ep)
            : ch58x_fs_dcd_edpt_open(rhport, desc_ep);
}
void dcd_edpt_close(uint8_t rhport, uint8_t ep_addr) {
  // The full-speed driver has no close; HID never closes an endpoint
  if (HS)
    ch58x_hs_dcd_edpt_close(rhport, ep_addr);
}
void dcd_edpt_close_all(uint8_t rhport) {
  HS ? ch58x_hs_dcd_edpt_close_all(rhport) : ch58x_fs_dcd_edpt_close_all(rhport);
}
bool dcd_edpt_iso_alloc(uint8_t rhport, uint8_t ep_addr, uint16_t size) {
  return HS ? ch58x_hs_dcd_edpt_iso_alloc(rhport, ep_addr, size)
            : ch58x_fs_dcd_edpt_iso_alloc(rhport, ep_addr, size);
}
bool dcd_edpt_iso_activate(uint8_t rhport,
                           tusb_desc_endpoint_t const *desc_ep) {
  return HS ? ch58x_hs_dcd_edpt_iso_activate(rhport, desc_ep)
            : ch58x_fs_dcd_edpt_iso_activate(rhport, desc_ep);
}
bool dcd_edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t *buffer,
                   uint16_t total_bytes) {
  return HS ? ch58x_hs_dcd_edpt_xfer(rhport, ep_addr, buffer, total_bytes)
            : ch58x_fs_dcd_edpt_xfer(rhport, ep_addr, buffer, total_bytes);
}
void dcd_edpt_stall(uint8_t rhport, uint8_t ep_addr) {
  HS ? ch58x_hs_dcd_edpt_stall(rhport, ep_addr)
     : ch58x_fs_dcd_edpt_stall(rhport, ep_addr);
}
void dcd_edpt_clear_stall(uint8_t rhport, uint8_t ep_addr) {
  HS ? ch58x_hs_dcd_edpt_clear_stall(rhport, ep_addr)
     : ch58x_fs_dcd_edpt_clear_stall(rhport, ep_addr);
}

#endif
