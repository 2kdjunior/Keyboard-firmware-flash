// TinyUSB's port header for the movable GD32F303 image: the one of the Wooting
// port (hardware/gd32f30x/fsdev_gd32f30x.h, MIT, see there), but the D+
// pull-up is not on a known pin: board.c looks for it at every start.
#pragma once
#define BOARD_USB_PULLUP_PORT GPIOA // (never used: the two functions below)
#define BOARD_USB_PULLUP_PIN GPIO_PIN_15
#define dcd_connect gd_fixed_connect
#define dcd_disconnect gd_fixed_disconnect
void gd_fixed_connect(unsigned char rhport);
void gd_fixed_disconnect(unsigned char rhport);
#include "../gd32f30x/fsdev_gd32f30x.h"
#undef dcd_connect
#undef dcd_disconnect
void gd_usb_pull(bool on);
void dcd_connect(uint8_t rhport) {
  (void)rhport;
  gd_usb_pull(true);
}
void dcd_disconnect(uint8_t rhport) {
  (void)rhport;
  gd_usb_pull(false);
}
