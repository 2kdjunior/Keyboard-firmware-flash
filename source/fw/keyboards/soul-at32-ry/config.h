/*
 * Soul AT32 HE installed through RongYuan's own updater (3151:502A: Attack
 * Shark, MonsGeek, Akko, Ajazz, Epomaker, ... RY5088 boards): no case
 * opening. See include/soul_vendor.h for the safety net.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

// Before soul_vendor.h, which declares the vendor-only calls
#define SOUL_AT32_VENDOR SOUL_VENDOR_RONGYUAN
// The scan runs by itself (3.0, src/soul_at32.c "The chain")
#define SA_CHAIN 1
// Live readings of boards that switch the power of their rows (Attack Shark
// X68 HE) don't wait until the row has settled: what is left of the row
// before is measured and taken off (round 9, src/soul_at32.c "Early live
// reading")
#define SA_EARLY_LIVE 1
// As keyboards/soul-at32-ml2: the report of a key read live goes out before
// what is written down about it, a long column and the lights look for live
// readings on the way, and on the boards with high-speed USB whose selects are
// pins (MonsGeek M1 V5, ...) the last live reading comes in just before the PC
// asks (soul_at32_hw.c; counter boards, boards that switch the power of their
// rows and full-speed ones go on as before)
#define MATRIX_REPORT_FIRST 1
#define MATRIX_LIVE_POLL 1
#define SA_USB_LOCK 1
// Key filter 2 (r7, matrix_filter2.h): the constants for this many us a scan
// (these boards' counter and row-switch wirings take about a millisecond)
// until the scan's own time is known
#define MATRIX_FILTER2 1200
// A key that is hardly moving (under 16 mm/s) needs this many counts and its
// noise floor for a Rapid Trigger let-go or press: read as often as it is now,
// a finger that trembles right at the point changed the key more often
// (matrix.c matrix_rt_guard, round 9)
#define MATRIX_RT_GUARD_SLOW 6
#include "../soul-at32/config.h"
#include "soul_vendor.h"

// No SOUL_AT32_USB_PORT: RongYuan wires USB-C to the full-speed core
// (PA11/PA12) on some boards and to the high-speed core (PB14/PB15, internal
// PHY, 12 MHz crystal) on its 8 kHz boards (MonsGeek FUN60 Ultra, M1 V5, ...).
// board.c picks the port at start-up and tries the other one after 2 s
// without bus activity; that swap is not a failed start (soul_usb_next).
