/*
 * One image for boards wired to either USB controller: TinyUSB's dcd_*
 * calls go to the high-speed driver (port 1, USBHS) or the full-speed one
 * (port 0, USBFS on PA11 / PA12), whichever board.c started.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#include "ch32v30x.h"
#include "ch32v_board.h"
#include "device/dcd.h"
#include "tusb.h"

#define CH32_DCD_DECL(p)                                                       \
  bool p##init(uint8_t rhport, const tusb_rhport_init_t *rh_init);             \
  void p##int_handler(uint8_t rhport);                                         \
  void p##int_enable(uint8_t rhport);                                          \
  void p##int_disable(uint8_t rhport);                                         \
  void p##set_address(uint8_t rhport, uint8_t dev_addr);                       \
  void p##remote_wakeup(uint8_t rhport);                                       \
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

CH32_DCD_DECL(ch32_hs_dcd_)
CH32_DCD_DECL(ch32_fs_dcd_)
void ch32_hs_dcd_edpt_close(uint8_t rhport, uint8_t ep_addr);
void ch32_fs_dcd_connect(uint8_t rhport);
void ch32_fs_dcd_disconnect(uint8_t rhport);

// USBHS device pull-up (CONTROL bit 4, as TinyUSB's driver sets it)
#define CH32_USBHS_DEV_PU_EN 0x10u

#define HS (board_usb_rhport() == 1)

bool dcd_init(uint8_t rhport, const tusb_rhport_init_t *rh_init) {
  return HS ? ch32_hs_dcd_init(rhport, rh_init)
            : ch32_fs_dcd_init(rhport, rh_init);
}
void dcd_int_handler(uint8_t rhport) {
  HS ? ch32_hs_dcd_int_handler(rhport) : ch32_fs_dcd_int_handler(rhport);
}
void dcd_int_enable(uint8_t rhport) {
  HS ? ch32_hs_dcd_int_enable(rhport) : ch32_fs_dcd_int_enable(rhport);
}
void dcd_int_disable(uint8_t rhport) {
  HS ? ch32_hs_dcd_int_disable(rhport) : ch32_fs_dcd_int_disable(rhport);
}
void dcd_set_address(uint8_t rhport, uint8_t dev_addr) {
  HS ? ch32_hs_dcd_set_address(rhport, dev_addr)
     : ch32_fs_dcd_set_address(rhport, dev_addr);
}
void dcd_remote_wakeup(uint8_t rhport) {
  HS ? ch32_hs_dcd_remote_wakeup(rhport) : ch32_fs_dcd_remote_wakeup(rhport);
}
void dcd_connect(uint8_t rhport) {
  if (HS)
    USBHSD->CONTROL |= CH32_USBHS_DEV_PU_EN;
  else
    ch32_fs_dcd_connect(rhport);
}
void dcd_disconnect(uint8_t rhport) {
  if (HS)
    USBHSD->CONTROL &= (uint8_t)~CH32_USBHS_DEV_PU_EN;
  else
    ch32_fs_dcd_disconnect(rhport);
}
void dcd_sof_enable(uint8_t rhport, bool en) {
  HS ? ch32_hs_dcd_sof_enable(rhport, en) : ch32_fs_dcd_sof_enable(rhport, en);
}
void dcd_edpt0_status_complete(uint8_t rhport,
                               tusb_control_request_t const *request) {
  HS ? ch32_hs_dcd_edpt0_status_complete(rhport, request)
     : ch32_fs_dcd_edpt0_status_complete(rhport, request);
}
bool dcd_edpt_open(uint8_t rhport, tusb_desc_endpoint_t const *desc_ep) {
  return HS ? ch32_hs_dcd_edpt_open(rhport, desc_ep)
            : ch32_fs_dcd_edpt_open(rhport, desc_ep);
}
void dcd_edpt_close(uint8_t rhport, uint8_t ep_addr) {
  // The full-speed driver has no close; HID never closes an endpoint
  if (HS)
    ch32_hs_dcd_edpt_close(rhport, ep_addr);
}
void dcd_edpt_close_all(uint8_t rhport) {
  HS ? ch32_hs_dcd_edpt_close_all(rhport) : ch32_fs_dcd_edpt_close_all(rhport);
}
bool dcd_edpt_iso_alloc(uint8_t rhport, uint8_t ep_addr, uint16_t size) {
  return HS ? ch32_hs_dcd_edpt_iso_alloc(rhport, ep_addr, size)
            : ch32_fs_dcd_edpt_iso_alloc(rhport, ep_addr, size);
}
bool dcd_edpt_iso_activate(uint8_t rhport,
                           tusb_desc_endpoint_t const *desc_ep) {
  return HS ? ch32_hs_dcd_edpt_iso_activate(rhport, desc_ep)
            : ch32_fs_dcd_edpt_iso_activate(rhport, desc_ep);
}
bool dcd_edpt_xfer(uint8_t rhport, uint8_t ep_addr, uint8_t *buffer,
                   uint16_t total_bytes) {
  return HS ? ch32_hs_dcd_edpt_xfer(rhport, ep_addr, buffer, total_bytes)
            : ch32_fs_dcd_edpt_xfer(rhport, ep_addr, buffer, total_bytes);
}
void dcd_edpt_stall(uint8_t rhport, uint8_t ep_addr) {
  HS ? ch32_hs_dcd_edpt_stall(rhport, ep_addr)
     : ch32_fs_dcd_edpt_stall(rhport, ep_addr);
}
void dcd_edpt_clear_stall(uint8_t rhport, uint8_t ep_addr) {
  HS ? ch32_hs_dcd_edpt_clear_stall(rhport, ep_addr)
     : ch32_fs_dcd_edpt_clear_stall(rhport, ep_addr);
}
