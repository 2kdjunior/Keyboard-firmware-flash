/*
 * Soul Instant 68: the talker's own parts (instant/PLAN.md).
 *   src/hardware/at32f405xx/instant_link.c   the three streams -> readings
 *   src/hardware/at32f405xx/instant_board.c  power, start-up order, the two
 *                                            talker places, sleep, status
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "instant_core.h"

extern ic_t instant_core;

// instant_link.c
void instant_link_init(void);  // legs, SPI, DMA; nothing is received yet
void instant_link_start(void); // line up with the next frame of each reader
void instant_link_stop(void);  // before the readers' power goes
void instant_link_drop_silent(void); // the keys of readers not heard let go
void instant_link_all_up(void); // every key let go (for the sleep)
void instant_link_poll(void);  // take in the frames that have come
bool instant_link_wait(uint32_t frames, uint32_t ms); // that many from each
// A reader has come (back) whose keys were never calibrated, and doing it
bool instant_link_new_reader(void);
void instant_link_calibrate(void);
void instant_link_turn_all(bool falls); // every key not known yet

// instant_board.c
void instant_board_start(void); // from analog_init: readers up and loaded
void instant_task(void);        // every board_task
void instant_usb_task(void);    // on or off the bus
bool instant_asleep(void);
// The readers are being restarted (RRST let go a moment ago): keys stay as they are
bool instant_restarting(void);
void instant_polarity_save_later(void);
bool instant_command(const uint8_t *in, uint8_t *out);

// Raw HID: the readers' state (docs/PROTOCOL.md)
#define INSTANT_CMD 0xBA
