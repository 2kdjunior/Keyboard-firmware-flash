/*
 * Soul AT32 HE installed through Witmod's own W669 updater (2E3C:2F00: AULA
 * WIN 60 / 68 HE standard, KP-TE153, Redragon K673 / K686 / K552-M), with
 * no case opening. The universal Soul AT32 (key finder) linked at 0x08004000
 * behind the 16 KB W669 bootloader, with its header at 0x08010000 and
 * 0x08021800-0x08021FFF left alone: fw/linker/at32f405-soul-w669.ld. The
 * safety net and the way back to the updater: include/soul_vendor.h.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

// Before soul_vendor.h, which declares the vendor-only calls
#define SOUL_AT32_VENDOR SOUL_VENDOR_W669
// The scan runs by itself (3.0, src/soul_at32.c "The chain")
#define SA_CHAIN 1
// Key filter 2 (matrix_filter2.h): the constants for this many us a scan
// until the scan's own time is known
#define MATRIX_FILTER2 600
// As keyboards/soul-at32-ml2: the report of a key read live goes out first,
// and the last live reading comes in just before the PC asks (round 9)
#define MATRIX_REPORT_FIRST 1
#define MATRIX_LIVE_POLL 1
#define SA_USB_LOCK 1
// Keys that are only held: one live reading a scan, so that the other keys come
// round 10 % later, not 40 (src/soul_at32.c)
#define SA_LIVE_GAP_HELD 8
// Live readings are checked against the scan's own (240 bytes of flash)
#define SA_LIVE_CHECK 1
// (No room in the flash for what holds the keys while every sensor moves at once)
#define MATRIX_NO_SHIFTS 1
#include "../soul-at32/config.h"
#include "soul_vendor.h"

// USB-C goes to the high-speed core's own PHY (PB14/PB15, 12 MHz crystal:
// levifrsn63/win68he-re, WIN 68 HE)
#define SOUL_AT32_USB_PORT 1

// Flash: the image must end before the stock IAP's last page (0x08021800),
// so no event log and no actuation / Rapid Trigger keys (2.25). (Quiet keys and
// live readings since round 9 made the room)
#undef SOUL_EVENTS
#define SOUL_EVENTS 0
#define SOUL_ONBOARD 0
