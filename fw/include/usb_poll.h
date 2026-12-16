/*
 * USB polling rate: the HID endpoints' bInterval from the saved options and
 * the link speed. Pure, so the PC tests can check it.
 *
 * High speed (480 Mbit/s) counts 125 us microframes as 2^(bInterval - 1):
 * 1 = 8000 Hz, 2 = 4000, 3 = 2000, 4 = 1000 Hz. Full speed (12 Mbit/s)
 * counts 1 ms frames: 1 = 1000 Hz, the most it can do, whatever is saved.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

// The bits of eeconfig_options_t.raw the rate comes from:
// high_polling_rate_enabled (bit 2) and poll_slower (bits 12..13)
#define USB_POLL_OPTION_BITS 0x3004u

// fast: options.high_polling_rate_enabled; slower: options.poll_slower
static inline uint8_t usb_poll_interval(bool high_speed, bool fast,
                                        uint8_t slower) {
  if (!high_speed)
    return 1;
  return fast ? (uint8_t)(1u + (slower & 3u)) : 4u;
}

// Reports a second, in thousands: 1, 2, 4 or 8
static inline uint8_t usb_poll_khz(bool high_speed, bool fast,
                                   uint8_t slower) {
  return high_speed
             ? (uint8_t)(8u >> (usb_poll_interval(true, fast, slower) - 1u))
             : 1u;
}
