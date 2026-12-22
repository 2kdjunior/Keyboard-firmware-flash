/*
 * Soul 2.10: USB speed. The MAD68 HE Limited's chip (Geehy APM32F405) has a
 * high-speed PHY on its USB pins (PB14/PB15), which the stock MadLions
 * firmware runs at 8000 Hz. Soul runs the same pins at full speed (1000 Hz)
 * unless the saved setting `usb_speed` asks for high speed: then each start
 * tries the high-speed PHY the way the stock firmware switches it on, and
 * goes back to full speed by itself if the PC has not set the keyboard up
 * within a few seconds (src/hardware/stm32f405xx/usb_hs.c).
 *
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later, see <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// The USB link runs at high speed right now (480 Mbit/s: 8000 Hz polling)
bool soul_usb_high_speed(void);

#if defined(BOARD_USB_HS_OPT)
// No PC set the keyboard up this long after a high-speed start: back to full
// speed (a restart, the setting stays). The clock starts again at the PC's
// first request, so a slow PC gets this long from when it starts talking.
#if !defined(BOARD_USB_HS_WAIT_MS)
#define BOARD_USB_HS_WAIT_MS 3000
#endif
// After a 0xB7 set that needs another start: time for the reply to go out
#define BOARD_USB_HS_RESTART_MS 250

// This start runs the high-speed PHY. Decided once per start, the first time
// TinyUSB asks (dcd_init, through the DWC2 port header dwc2_apm32f4.h)
bool board_usb_hs_on(void);
// board_rescue_init, before the watchdog rule: takes the try flags over from
// the last start (`counters_valid`: RAM still holds them). True when the last
// start was cut (reset, watchdog, fault) during a high-speed try: that start
// counts as a failed try, and it is not a reason to go to the updater.
bool board_usb_hs_boot(bool counters_valid);
// board_task: true when the keyboard must restart now (a high-speed try that
// no PC set up, or a new setting); board.c restarts without counting a
// failed start
bool board_usb_hs_task(void);
// A fault during a high-speed try: marks the try as failed. True when one was
// running (HardFault_Handler then restarts at full speed instead of going to
// the updater)
bool board_usb_hs_fault(void);
// Command 0xB7 USB_SPEED (docs/changes-2.10/w3.md)
bool board_usb_speed_command(const uint8_t *in, uint8_t *out);
#endif
