/*
 * Two keyboard lanes ("16,000 Hz", round 8): opt-in, SOUL_TWO_LANES builds
 * only (soul-at32-ml2).
 *
 * High-speed USB asks each interrupt endpoint once per 125 us microframe:
 * 8000 times a second and no more. With this on, the keyboard has a second
 * HID keyboard with an endpoint of its own, so the PC picks up two reports a
 * microframe. Every key belongs to one lane (src/hid.c lane2_keys), so
 * Windows sees its press and its release on the same keyboard.
 *
 * It does not make one key faster: a key still waits for its own lane's next
 * poll. What it takes away is the extra poll a key waits when another key's
 * report is in the endpoint already. The try-out below measures what this PC
 * does: how many reports it takes a second from each lane, and when inside a
 * microframe.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "common.h"

#if !defined(SOUL_TWO_LANES)
#define SOUL_TWO_LANES 0
#endif

#if SOUL_TWO_LANES
#include <stdbool.h>
#include <stdint.h>

// A lane 2 report the PC has not taken after this long, with lane 1 free:
// every key goes out on lane 1
#define SOUL_LANE2_LATE_MS 5
// This often since the PC set the keyboard up, and lane 2 stays unused
#define SOUL_LANE2_DROPS 8
// A PC that talks but has not set the keyboard up with two lanes after this
// long: back to one lane
#define SOUL_LANES_SETUP_MS 3000
// ... and if it does set it up this soon after that, the lanes were the
// reason: remembered in the settings
#define SOUL_LANES_BLAME_MS 2000
#define SOUL_LANES_TRY_MS 2000

// soul_settings->two_lanes
enum {
  SOUL_LANES_OFF = 0,
  SOUL_LANES_ON = 1,
  SOUL_LANES_REFUSED = 2, // was on; the PC would not set the keyboard up
};

// Lane 2 since the PC set the keyboard up (src/hid.c)
enum {
  LANE2_NONE = 0,  // one keyboard
  LANE2_PROBE = 1, // there, not in use: the PC has not taken from it (yet)
  LANE2_USED = 2,
};
extern uint8_t hid_lane2_state, hid_lane2_drops;

// The next USB descriptors have the second keyboard (at 8000 Hz only)
bool soul_lanes_wanted(void);
// Main loop, every pass
void soul_lanes_task(void);
// Command 0xBC LANES (docs/PROTOCOL.md)
bool soul_lanes_command(const uint8_t *in, uint8_t *out);

// The try-out runs: both lanes send their report again whenever it was taken
// (no key changes: Windows sees nothing), and the USB interrupt calls
// soul_lanes_irq with what happened
extern volatile bool soul_lanes_trying;
#define SOUL_LANES_IRQ_1 1u   // the PC took lane 1's report
#define SOUL_LANES_IRQ_2 2u   // ... lane 2's
#define SOUL_LANES_IRQ_SOF 4u // a microframe began
void soul_lanes_irq(uint32_t what, uint32_t cycles);

// src/commands.c: leave USB once the reply is out, and come back
void command_reconnect_usb(void);
#endif
